using System;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Text;
using System.Windows.Forms;

namespace Zk9500Poc;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        Console.OutputEncoding = Encoding.UTF8;
        Console.WriteLine("ZK9500 Console PoC starting...");
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new PocHostForm());
    }
}

internal sealed class PocHostForm : Form
{
    private readonly AxZKFPEngXControl.AxZKFPEngX _sensor = new();
    private readonly System.Windows.Forms.Timer _timeoutTimer = new();
    private readonly string _logPath = Path.Combine(AppContext.BaseDirectory, "zk9500-poc.log");
    private readonly string? _captureImagePath = Environment.GetEnvironmentVariable("ZK9500_CAPTURE_IMAGE_PATH");
    private readonly string? _identifyTemplatesPath = Environment.GetEnvironmentVariable("ZK9500_IDENTIFY_TEMPLATES_PATH");
    private readonly bool _continuousMode = Environment.GetEnvironmentVariable("ZK9500_CONTINUOUS") == "1";
    private int _fpCacheHandle;
    private bool _engineOpened;
    private bool _captureComplete;
    private bool _enrollMode;
    private int _lastQuality;
    private string? _lastImagePath;
    /// <summary>True after we already beeped for the current finger-on-sensor attempt.</summary>
    private bool _fingerDetectBeeped;

    public PocHostForm()
    {
        Text = "ZK9500 Console PoC Host";
        FormBorderStyle = FormBorderStyle.FixedToolWindow;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        Location = new System.Drawing.Point(-2000, -2000);
        Size = new System.Drawing.Size(1, 1);
        Opacity = 0;

        ((ISupportInitialize)_sensor).BeginInit();
        Controls.Add(_sensor);
        ((ISupportInitialize)_sensor).EndInit();

        _sensor.Visible = false;
        _sensor.Dock = DockStyle.Fill;
        _sensor.OnFeatureInfo += Sensor_OnFeatureInfo;
        _sensor.OnCapture += Sensor_OnCapture;
        _sensor.OnEnroll += Sensor_OnEnroll;
        _sensor.OnImageReceived += Sensor_OnImageReceived;

        _timeoutTimer.Interval = 90_000;
        _timeoutTimer.Tick += (_, _) =>
        {
            _timeoutTimer.Stop();
            if (!_captureComplete)
            {
                WriteLine("RESULT|status=timeout|message=No fingerprint captured within 90 seconds");
                FinishAndClose();
            }
        };

        Load += (_, _) => BeginInvoke(new Action(StartPoc));
        FormClosed += (_, _) => Cleanup();
    }

    private void StartPoc()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_logPath)!);
            File.WriteAllText(_logPath, string.Empty, Encoding.UTF8);

            WriteLine($"INFO|log={_logPath}");
            WriteLine("INFO|step=1|action=initialize-engine");

            _sensor.FakeFunOn = 0;

            var initRet = -1;
            for (var attempt = 1; attempt <= 3; attempt++)
            {
                initRet = _sensor.InitEngine();
                if (initRet == 0)
                {
                    break;
                }

                WriteLine($"WARN|step=initialize-engine|attempt={attempt}|ret={initRet}");
                if (attempt < 3)
                {
                    System.Threading.Thread.Sleep(500);
                }
            }

            if (initRet != 0)
            {
                WriteLine($"RESULT|status=fail|step=initialize-engine|ret={initRet}");
                try { _sensor.EndEngine(); } catch { /* Best effort cleanup. */ }
                Application.Exit();
                return;
            }

            _engineOpened = true;
            _sensor.FPEngineVersion = "10";
            _fpCacheHandle = 0;
            if (!string.IsNullOrWhiteSpace(_identifyTemplatesPath) && File.Exists(_identifyTemplatesPath))
            {
                _fpCacheHandle = _sensor.CreateFPCacheDBEx();
                foreach (var line in File.ReadAllLines(_identifyTemplatesPath, Encoding.UTF8))
                {
                    var separator = line.IndexOf('\t');
                    if (separator <= 0) continue;
                    if (!int.TryParse(line[..separator], out var fid)) continue;
                    var template = line[(separator + 1)..];
                    _sensor.AddRegTemplateStrToFPCacheDBEx(_fpCacheHandle, fid, template, template);
                }
            }
            WriteLine("RESULT|status=ok|step=initialize-engine|message=Engine initialized");
            WriteLine($"INFO|sensorCount={SafeRead(() => _sensor.SensorCount)}|sensorIndex={SafeRead(() => _sensor.SensorIndex)}|sensorSN={SafeReadString(() => _sensor.SensorSN)}|imageWidth={SafeRead(() => _sensor.ImageWidth)}|imageHeight={SafeRead(() => _sensor.ImageHeight)}|captureImagePath={Escape(GetCaptureImagePath())}");

            // Offline duplicate check: identify a captured template string against cache, no second finger press.
            var probeTemplatePath = Environment.GetEnvironmentVariable("ZK9500_PROBE_TEMPLATE_PATH");
            if (!string.IsNullOrWhiteSpace(probeTemplatePath))
            {
                if (_fpCacheHandle == 0)
                {
                    WriteLine("RESULT|status=fail|step=identify-only|message=No identify template cache loaded");
                    FinishAndClose();
                    return;
                }

                if (!File.Exists(probeTemplatePath))
                {
                    WriteLine("RESULT|status=fail|step=identify-only|message=Probe template file not found");
                    FinishAndClose();
                    return;
                }

                var probeTemplate = File.ReadAllText(probeTemplatePath, Encoding.UTF8).Trim();
                var score = 3;
                var processed = 0;
                var identifiedId = _sensor.IdentificationInFPCacheDB(_fpCacheHandle, probeTemplate, ref score, ref processed);
                WriteLine($"RESULT|status=ok|step=identify|fid={identifiedId}|score={score}|processed={processed}|source=probe-template");
                WriteLine("RESULT|status=ok|step=identify-only|message=Probe identify finished");
                FinishAndClose();
                return;
            }

            WriteLine("INFO|step=2|action=open-device|result=via-init-engine");
            var enrollCount = int.TryParse(Environment.GetEnvironmentVariable("ZK9500_ENROLL_COUNT"), out var configuredCount)
                ? Math.Clamp(configuredCount, 1, 10)
                : 1;
            _enrollMode = enrollCount > 1;
            if (_enrollMode)
            {
                _sensor.EnrollCount = enrollCount;
                _sensor.BeginEnroll();
            }
            else
            {
                _sensor.BeginCapture();
            }
            // Avoid idle green flash: /customer-checkin restarts capture every few seconds.
            // Green only on finger/success unless ZK9500_IDLE_GREEN=1.
            if (Environment.GetEnvironmentVariable("ZK9500_IDLE_GREEN") == "1")
            {
                TurnOnGreenLight();
            }
            WriteLine($"INFO|step=3|action={(_enrollMode ? "enroll" : "capture")}|count={enrollCount}|state=waiting-for-finger");
            WriteLine($"PROMPT|Place one finger on the ZK9500 {_enrollMode switch { true => "for enrollment", false => "now" }}");
            // Do NOT ready-beep here: /customer-checkin loops scan every few seconds.
            // Beeping on every restart makes the device "fire itself" while idle.
            // Optional: set ZK9500_READY_BEEP=1 for a one-shot enrollment PC only.
            if (Environment.GetEnvironmentVariable("ZK9500_READY_BEEP") == "1")
            {
                BeepDevice(pulseMs: 25);
                try { Console.Beep(1200, 35); } catch { /* best-effort */ }
                WriteLine("INFO|step=beep|reason=ready");
            }
            _timeoutTimer.Start();
        }
        catch (Exception ex)
        {
            WriteLine($"RESULT|status=fail|step=startup|error={Escape(ex.Message)}");
            Cleanup();
            Close();
        }
    }

    private void Sensor_OnFeatureInfo(object sender, AxZKFPEngXControl.IZKFPEngXEvents_OnFeatureInfoEvent e)
    {
        var lastQuality = SafeRead(() => _sensor.LastQuality) ?? 0;
        _lastQuality = lastQuality;
        // FeatureInfo often arrives slightly after image; beep here if image path missed it.
        BeepOnFingerDetected();
        WriteLine($"QUALITY|event={e.aQuality}|lastQuality={lastQuality}");
    }

    private void Sensor_OnCapture(object sender, AxZKFPEngXControl.IZKFPEngXEvents_OnCaptureEvent e)
    {
        _lastQuality = SafeRead(() => _sensor.LastQuality) ?? 0;
        _lastImagePath = SaveCurrentFingerprintImage();
        BeepOnFingerDetected();
        BeepSuccess();

        if (_enrollMode)
        {
            // Identify against existing templates during enrollment as well.
            // This prevents registering the same finger to another member.
            if (_fpCacheHandle != 0)
            {
                var duplicateScore = 3;
                var duplicateProcessed = 0;
                var duplicateId = _sensor.IdentificationInFPCacheDB(_fpCacheHandle, e.aTemplate, ref duplicateScore, ref duplicateProcessed);
                WriteLine($"RESULT|status=ok|step=identify|fid={duplicateId}|score={duplicateScore}|processed={duplicateProcessed}");
            }
            WriteLine($"INFO|step=enroll-capture|quality={_lastQuality}|imagePath={Escape(_lastImagePath ?? GetCaptureImagePath())}");
            // Allow next enroll sample to beep again when finger returns.
            _fingerDetectBeeped = false;
            return;
        }

        _captureComplete = true;
        var templateSize = GetTemplateSize(e.aTemplate);
        var template10 = _sensor.GetTemplateAsStringEx("10");
        if (_fpCacheHandle != 0)
        {
            var score = 3;
            var processed = 0;
            var identifiedId = _sensor.IdentificationInFPCacheDB(_fpCacheHandle, e.aTemplate, ref score, ref processed);
            WriteLine($"RESULT|status=ok|step=identify|fid={identifiedId}|score={score}|processed={processed}");
        }
        WriteCaptureResult(template10, templateSize, _lastImagePath, e.aTemplate);
        _timeoutTimer.Stop();
        if (_continuousMode)
        {
            _captureComplete = false;
            _lastImagePath = null;
            _fingerDetectBeeped = false;
            BeginInvoke(new Action(() =>
            {
                try
                {
                    _sensor.BeginCapture();
                    WriteLine("INFO|step=capture|state=waiting-for-next-finger");
                }
                catch (Exception ex)
                {
                    WriteLine($"RESULT|status=fail|step=continuous-restart|message={Escape(ex.Message)}");
                    FinishAndClose();
                }
            }));
            return;
        }
        TurnOffGreenLight();
        FinishAndClose();
    }

    private void Sensor_OnEnroll(object sender, AxZKFPEngXControl.IZKFPEngXEvents_OnEnrollEvent e)
    {
        if (!_enrollMode || !e.actionResult)
        {
            if (_enrollMode)
            {
                WriteLine("RESULT|status=fail|step=enroll|message=Fingerprint enrollment failed");
                FinishAndClose();
            }
            return;
        }

        _captureComplete = true;
        var template10 = _sensor.GetTemplateAsStringEx("10");
        var enrollmentImagePath = EnsureFingerprintImage();
        if (enrollmentImagePath is null)
        {
            WriteLine("RESULT|status=fail|step=enroll|message=Fingerprint image could not be saved");
            FinishAndClose();
            return;
        }

        // Final merged enroll template must be checked against existing members.
        // Intermediate OnCapture identifies are unreliable in BeginEnroll mode.
        if (_fpCacheHandle != 0)
        {
            var score = 3;
            var processed = 0;
            object identifyTemplate = e.aTemplate ?? (object?)template10 ?? string.Empty;
            var identifiedId = _sensor.IdentificationInFPCacheDB(_fpCacheHandle, identifyTemplate, ref score, ref processed);
            WriteLine($"RESULT|status=ok|step=identify|fid={identifiedId}|score={score}|processed={processed}|source=enroll-final");
        }

        WriteCaptureResult(template10, template10?.Length ?? 0, enrollmentImagePath, template10);
        _timeoutTimer.Stop();
        TurnOffGreenLight();
        FinishAndClose();
    }

    private void WriteCaptureResult(string? template10, int templateSize, string? imagePath, object? template)
    {
        var templateData = Convert.ToBase64String(Encoding.UTF8.GetBytes(template10 ?? string.Empty));
        WriteLine($"RESULT|status=ok|step=capture|quality={_lastQuality}|templateSize={templateSize}|templateType={GetTemplateType(template)}|templateData={templateData}|imagePath={Escape(imagePath ?? GetCaptureImagePath())}");
    }

    private static string GetTemplateType(object? template)
    {
        return template switch
        {
            null => "null",
            byte[] => "byte[]",
            Array => template.GetType().Name,
            _ => template.GetType().FullName ?? template.GetType().Name,
        };
    }

    private static int GetTemplateSize(object? template)
    {
        return template switch
        {
            null => 0,
            byte[] bytes => bytes.Length,
            Array array => array.Length,
            string text => text.Length,
            _ => Convert.ToString(template)?.Length ?? 0,
        };
    }

    private void Sensor_OnImageReceived(object sender, AxZKFPEngXControl.IZKFPEngXEvents_OnImageReceivedEvent e)
    {
        // Earliest hardware event when a finger is on the sensor — beep immediately.
        BeepOnFingerDetected();
    }

    /// <summary>Device buzzer via ZK ControlSensor(13). Debounced once per finger attempt.</summary>
    private void BeepOnFingerDetected()
    {
        if (_fingerDetectBeeped || _captureComplete)
        {
            return;
        }

        _fingerDetectBeeped = true;
        // Brief green + buzzer as soon as finger hits the sensor.
        TurnOnGreenLight();
        BeepDevice(pulseMs: 40);
        try
        {
            // Local PC speaker backup so feedback is instant even if USB buzzer lags.
            Console.Beep(1800, 50);
        }
        catch
        {
            // Console may not support Beep in some hosts.
        }
        WriteLine("INFO|step=beep|reason=finger-detected");
    }

    private void BeepSuccess()
    {
        TurnOnGreenLight();
        BeepDevice(pulseMs: 60);
        try
        {
            Console.Beep(2400, 70);
        }
        catch
        {
            // Best-effort.
        }
        WriteLine("INFO|step=beep|reason=capture-ok");
    }

    private void BeepDevice(int pulseMs = 40)
    {
        try
        {
            // Sample demo: ControlSensor(13,1) on, sleep, ControlSensor(13,0) off.
            _sensor.ControlSensor(13, 1);
            System.Threading.Thread.Sleep(Math.Clamp(pulseMs, 20, 120));
            _sensor.ControlSensor(13, 0);
        }
        catch (Exception ex)
        {
            WriteLine($"WARN|step=beep|error={Escape(ex.Message)}");
        }
    }

    private string GetCaptureImagePath()
    {
        if (!string.IsNullOrWhiteSpace(_captureImagePath))
        {
            return _captureImagePath;
        }

        return Path.Combine(AppContext.BaseDirectory, "fingerprint-capture.png");
    }

    private string? EnsureFingerprintImage()
    {
        if (!string.IsNullOrWhiteSpace(_lastImagePath) && File.Exists(_lastImagePath))
        {
            return _lastImagePath;
        }

        for (var attempt = 0; attempt < 3; attempt++)
        {
            var imagePath = SaveCurrentFingerprintImage();
            if (!string.IsNullOrWhiteSpace(imagePath) && File.Exists(imagePath))
            {
                _lastImagePath = imagePath;
                return imagePath;
            }

            System.Threading.Thread.Sleep(150);
        }

        return null;
    }

    private string? SaveCurrentFingerprintImage()
    {
        try
        {
            var imagePath = GetCaptureImagePath();
            Directory.CreateDirectory(Path.GetDirectoryName(imagePath)!);

            var width = Math.Max(1, SafeRead(() => _sensor.ImageWidth) ?? 300);
            var height = Math.Max(1, SafeRead(() => _sensor.ImageHeight) ?? 400);

            using var bitmap = new Bitmap(width, height);
            using var graphics = Graphics.FromImage(bitmap);
            var hdc = graphics.GetHdc();
            try
            {
                _sensor.PrintImageAt(hdc.ToInt32(), 0, 0, width, height);
            }
            finally
            {
                graphics.ReleaseHdc(hdc);
            }

            bitmap.Save(imagePath, ImageFormat.Png);
            if (!File.Exists(imagePath))
            {
                throw new IOException($"SDK image save returned without creating {imagePath}");
            }

            WriteLine($"INFO|step=save-image|path={Escape(imagePath)}");
            return imagePath;
        }
        catch (Exception ex)
        {
            WriteLine($"WARN|step=save-image|error={Escape(ex.Message)}");
            return null;
        }
    }

    private void TurnOnGreenLight()
    {
        try
        {
            _sensor.ControlSensor(11, 1);
            // Short pulse only — long sleep delayed first capture feedback.
            System.Threading.Thread.Sleep(30);
            WriteLine("INFO|step=control-sensor|green=on");
        }
        catch (Exception ex)
        {
            WriteLine($"WARN|step=control-sensor|green={Escape(ex.Message)}");
        }
    }

    private void TurnOffGreenLight()
    {
        try
        {
            _sensor.ControlSensor(11, 0);
            WriteLine("INFO|step=control-sensor|green=off");
        }
        catch
        {
            // Best-effort only.
        }
    }

    private void FinishAndClose()
    {
        try
        {
            if (_engineOpened)
            {
                _sensor.EndEngine();
                _engineOpened = false;
                WriteLine("INFO|step=cleanup|device=closed");
            }
        }
        catch (Exception ex)
        {
            WriteLine($"WARN|step=cleanup|error={Escape(ex.Message)}");
        }
        finally
        {
            Close();
        }
    }

    private void Cleanup()
    {
        try
        {
            _timeoutTimer.Stop();
            if (_engineOpened)
            {
                TurnOffGreenLight();
                _sensor.EndEngine();
                _engineOpened = false;
            }
        }
        catch
        {
            // Best-effort cleanup.
        }
    }

    private static int? SafeRead(Func<int> getter)
    {
        try { return getter(); }
        catch { return null; }
    }

    private static string? SafeReadString(Func<string> getter)
    {
        try { return getter(); }
        catch { return null; }
    }

    private static string Escape(string text)
        => text.Replace("\r", " ").Replace("\n", " ");

    private static void WriteLine(string message)
    {
        var line = $"[{DateTime.Now:HH:mm:ss}] {message}";
        Console.WriteLine(line);

        try
        {
            File.AppendAllText(Path.Combine(AppContext.BaseDirectory, "zk9500-poc.log"), line + Environment.NewLine, Encoding.UTF8);
        }
        catch
        {
            // Best effort logging only.
        }
    }
}
