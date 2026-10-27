using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new BridgeContext());
    }
}

internal sealed class BridgeContext : ApplicationContext
{
    private readonly RawInputWindow window;
    public BridgeContext()
    {
        window = new RawInputWindow();
        window.ScanCompleted += OnScanCompleted;
    }

    private static async void OnScanCompleted(object? sender, string value)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
            var body = JsonSerializer.Serialize(new { value, source = "windows-sunmi-raw-input" });
            using var content = new StringContent(body, Encoding.UTF8, "application/json");
            var response = await client.PostAsync("http://127.0.0.1:4000/api/v1/scanner-events", content);
            Console.WriteLine($"scan={value} api={(int)response.StatusCode}");
        }
        catch (Exception error)
        {
            Console.WriteLine($"bridge_api_error={error.Message}");
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) window.Dispose();
        base.Dispose(disposing);
    }
}

internal sealed class RawInputWindow : NativeWindow, IDisposable
{
    private const int WM_INPUT = 0x00FF;
    private const int RIM_TYPEKEYBOARD = 1;
    private const uint RID_INPUT = 0x10000003;
    private const uint RIDEV_INPUTSINK = 0x00000100;
    private const uint RIDI_DEVICENAME = 0x20000007;
    private const int VK_RETURN = 0x0D;
    private readonly StringBuilder buffer = new();
    private long lastKeyAt;
    public event EventHandler<string>? ScanCompleted;

    public RawInputWindow()
    {
        CreateHandle(new CreateParams { Caption = "Fitness Sunmi Bridge" });
        var devices = new RAWINPUTDEVICE[1];
        devices[0].UsagePage = 0x01;
        devices[0].Usage = 0x06;
        devices[0].Flags = RIDEV_INPUTSINK;
        devices[0].Target = Handle;
        if (!RegisterRawInputDevices(devices, 1, (uint)Marshal.SizeOf<RAWINPUTDEVICE>()))
            throw new System.ComponentModel.Win32Exception();
        Console.WriteLine("Sunmi HID bridge listening in background");
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_INPUT) ProcessInput(m.LParam);
        base.WndProc(ref m);
    }

    private void ProcessInput(IntPtr handle)
    {
        uint size = 0;
        GetRawInputData(handle, RID_INPUT, IntPtr.Zero, ref size, (uint)Marshal.SizeOf<RAWINPUTHEADER>());
        if (size == 0) return;
        IntPtr data = Marshal.AllocHGlobal((int)size);
        try
        {
            if (GetRawInputData(handle, RID_INPUT, data, ref size, (uint)Marshal.SizeOf<RAWINPUTHEADER>()) == uint.MaxValue) return;
            var header = Marshal.PtrToStructure<RAWINPUTHEADER>(data);
            if (header.Type != RIM_TYPEKEYBOARD) return;
            var keyboard = Marshal.PtrToStructure<RAWKEYBOARD>(data + Marshal.SizeOf<RAWINPUTHEADER>());
            if ((keyboard.Flags & 1) != 0) return;
            long now = Environment.TickCount64;
            if (now - lastKeyAt > 120) buffer.Clear();
            lastKeyAt = now;
            if (keyboard.VKey == VK_RETURN)
            {
                if (buffer.Length > 0)
                {
                    var scan = buffer.ToString();
                    buffer.Clear();
                    ScanCompleted?.Invoke(this, scan);
                }
                return;
            }
            var text = TranslateKey(keyboard.VKey);
            if (text.Length == 1 && !char.IsControl(text[0])) buffer.Append(text);
        }
        finally { Marshal.FreeHGlobal(data); }
    }

    private static string TranslateKey(ushort virtualKey)
    {
        var state = new byte[256];
        if (!GetKeyboardState(state)) return string.Empty;
        uint scanCode = MapVirtualKey(virtualKey, 0);
        var result = new StringBuilder(4);
        int count = ToUnicode(virtualKey, scanCode, state, result, result.Capacity, 0);
        return count > 0 ? result.ToString() : string.Empty;
    }

    public void Dispose() => DestroyHandle();

    [DllImport("user32.dll", SetLastError = true)] private static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] devices, uint count, uint size);
    [DllImport("user32.dll", SetLastError = true)] private static extern uint GetRawInputData(IntPtr input, uint command, IntPtr data, ref uint size, uint headerSize);
    [DllImport("user32.dll")] private static extern bool GetKeyboardState(byte[] state);
    [DllImport("user32.dll")] private static extern uint MapVirtualKey(uint code, uint mapType);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int ToUnicode(uint virtualKey, uint scanCode, byte[] keyState, StringBuilder receivingBuffer, int bufferSize, uint flags);

    [StructLayout(LayoutKind.Sequential)] private struct RAWINPUTDEVICE { public ushort UsagePage, Usage; public uint Flags; public IntPtr Target; }
    [StructLayout(LayoutKind.Sequential)] private struct RAWINPUTHEADER { public uint Type, Size; public IntPtr Device, WParam; }
    [StructLayout(LayoutKind.Sequential)] private struct RAWKEYBOARD { public ushort MakeCode, Flags, Reserved, VKey; public uint Message; public uint ExtraInformation; }
}
