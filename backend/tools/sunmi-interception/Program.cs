using System.Net.Http.Json;
using System.Runtime.InteropServices;
using System.Text;

internal static class Program
{
    private const int MaxKeyboards = 10;
    private const ushort KeyUp = 0x01;
    private const ushort Enter = 0x1C;
    private const ushort LeftShift = 0x2A;
    private const ushort RightShift = 0x36;

    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(3) };
    private static readonly string ApiUrl = Environment.GetEnvironmentVariable("SUNMI_SCANNER_API_URL")
        ?? "http://127.0.0.1:4000/api/v1/scanner-events";
    private static readonly StringBuilder Scan = new();
    private static readonly Predicate KeyboardPredicate = IsKeyboard;
    private static bool shift;
    private static string? scannerHardwareId;

    [STAThread]
    private static void Main(string[] args)
    {
        var context = interception_create_context();
        if (context == IntPtr.Zero)
        {
            Console.Error.WriteLine("Interception driver is not installed or unavailable.");
            Environment.ExitCode = 2;
            return;
        }

        try
        {
            SetKeyboardFilter(context);
        var devices = GetKeyboardDevices(context);
        if (args.Contains("--list", StringComparer.OrdinalIgnoreCase))
        {
            foreach (var device in devices) Console.WriteLine($"device={device.Id} hardwareId={device.HardwareId}");
            return;
        }

        if (args.Contains("--probe", StringComparer.OrdinalIgnoreCase))
        {
            Console.WriteLine("Probe active; scan once and read the device number. Keystrokes are forwarded.");
            while (true)
            {
                var probeDevice = interception_wait(context);
                if (probeDevice < 1 || probeDevice > MaxKeyboards) continue;
                var probeStrokes = new KeyStroke[32];
                var probeReceived = interception_receive(context, probeDevice, probeStrokes, (uint)probeStrokes.Length);
                if (probeReceived <= 0) continue;
                foreach (var probeStroke in probeStrokes.Take(probeReceived))
                    Console.WriteLine($"probe_device={probeDevice} code=0x{probeStroke.Code:X2} state=0x{probeStroke.State:X2}");
                interception_send(context, probeDevice, probeStrokes, (uint)probeReceived);
            }
        }

        scannerHardwareId = Environment.GetEnvironmentVariable("SUNMI_INTERCEPTION_HARDWARE_ID");
        if (string.IsNullOrWhiteSpace(scannerHardwareId))
        {
            Console.Error.WriteLine("Set SUNMI_INTERCEPTION_HARDWARE_ID to the scanner hardware ID, then run again.");
            Console.Error.WriteLine("Use --list to discover device IDs. No device will be suppressed without this setting.");
            return;
        }

        var scanner = devices.FirstOrDefault(d => d.HardwareId.Contains(scannerHardwareId, StringComparison.OrdinalIgnoreCase));
        if (scanner is null)
        {
            Console.Error.WriteLine($"Scanner hardware ID not found: {scannerHardwareId}");
            return;
        }

        Console.WriteLine($"Interception active; consuming only device {scanner.Id}: {scanner.HardwareId}");
        while (true)
        {
            var device = interception_wait(context);
            if (device < 1 || device > MaxKeyboards) continue;
            var strokes = new KeyStroke[32];
            var received = interception_receive(context, device, strokes, (uint)strokes.Length);
            if (received <= 0) continue;

            if (device != scanner.Id)
            {
                // The real keyboard is forwarded byte-for-byte and remains normal.
                interception_send(context, device, strokes, (uint)received);
                continue;
            }

            foreach (var stroke in strokes.Take(received)) ConsumeScannerStroke(stroke);
            // Scanner strokes are deliberately not sent to Windows.
        }
        }
        finally
        {
            interception_destroy_context(context);
        }
    }

    private static void SetKeyboardFilter(IntPtr context)
    {
        interception_set_filter(context, KeyboardPredicate, 0xFFFF);
    }

    private static bool IsKeyboard(int device) => device >= 1 && device <= MaxKeyboards;

    private static List<DeviceInfo> GetKeyboardDevices(IntPtr context)
    {
        var result = new List<DeviceInfo>();
        for (var id = 1; id <= MaxKeyboards; id++)
        {
            var buffer = new byte[512];
            var length = interception_get_hardware_id(context, id, buffer, (uint)buffer.Length);
            if (length == 0) continue;
            var hardwareId = Encoding.Unicode.GetString(buffer, 0, (int)length).TrimEnd('\0');
            result.Add(new DeviceInfo(id, hardwareId));
        }
        return result;
    }

    private static void ConsumeScannerStroke(KeyStroke stroke)
    {
        var isUp = (stroke.State & KeyUp) != 0;
        if (stroke.Code is LeftShift or RightShift)
        {
            shift = !isUp;
            return;
        }
        if (isUp) return;
        if (stroke.Code == Enter)
        {
            var value = Scan.ToString();
            Scan.Clear();
            if (value.Length > 0) _ = PublishAsync(value);
            return;
        }
        var character = ScanCodeToAscii(stroke.Code, shift);
        if (character != '\0') Scan.Append(character);
    }

    private static char ScanCodeToAscii(ushort code, bool uppercase)
    {
        const string digits = "1234567890";
        const string top = "qwertyuiop";
        const string home = "asdfghjkl";
        const string bottom = "zxcvbnm";

        if (code is >= 0x02 and <= 0x0B) return digits[code - 0x02];
        if (code is >= 0x10 and <= 0x19) return ApplyCase(top[code - 0x10], uppercase);
        if (code is >= 0x1E and <= 0x26) return ApplyCase(home[code - 0x1E], uppercase);
        if (code is >= 0x2C and <= 0x32) return ApplyCase(bottom[code - 0x2C], uppercase);
        return code switch
        {
            0x0C => uppercase ? '_' : '-',
            0x4A => '-',
            0x35 => uppercase ? '?' : '/',
            0x39 => ' ',
            _ => '\0',
        };
    }

    private static char ApplyCase(char value, bool uppercase) => uppercase ? char.ToUpperInvariant(value) : value;

    private static async Task PublishAsync(string value)
    {
        try
        {
            using var response = await Http.PostAsJsonAsync(ApiUrl, new { value, source = "windows-interception-sunmi" });
            Console.WriteLine($"scan={value} api={(int)response.StatusCode}");
        }
        catch (Exception error) { Console.Error.WriteLine($"api_error={error.Message}"); }
    }

    private sealed record DeviceInfo(int Id, string HardwareId);
    private delegate bool Predicate(int device);
    [StructLayout(LayoutKind.Sequential)] private struct KeyStroke { public ushort Code, State; public uint Information; }

    [DllImport("interception.dll", CallingConvention = CallingConvention.Cdecl)] private static extern IntPtr interception_create_context();
    [DllImport("interception.dll", CallingConvention = CallingConvention.Cdecl)] private static extern void interception_destroy_context(IntPtr context);
    [DllImport("interception.dll", CallingConvention = CallingConvention.Cdecl)] private static extern void interception_set_filter(IntPtr context, Predicate predicate, ushort filter);
    [DllImport("interception.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int interception_wait(IntPtr context);
    [DllImport("interception.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int interception_receive(IntPtr context, int device, [Out] KeyStroke[] strokes, uint count);
    [DllImport("interception.dll", CallingConvention = CallingConvention.Cdecl)] private static extern int interception_send(IntPtr context, int device, [In] KeyStroke[] strokes, uint count);
    [DllImport("interception.dll", CallingConvention = CallingConvention.Cdecl)] private static extern uint interception_get_hardware_id(IntPtr context, int device, [Out] byte[] buffer, uint size);
}
