using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;
using Windows.Media.Control;
using Windows.Networking.Connectivity;

/// <summary>
/// NexDock Taskbar 1.0 · native agent. A separate process started by the host only while NexDock works as a
/// taskbar companion: a failure here never takes the dock down, and closing stdin ends it (the host died).
///
/// Output (stdout, one JSON object per line): <c>windows</c>, <c>icon</c>, <c>media</c>, <c>art</c>,
/// <c>system</c>, <c>clock</c>, <c>fullscreen</c>, <c>appbar</c>, <c>ack</c>.
/// Input (stdin): commands from the host (activate, minimize, close, launch, media, start, settings, volume,
/// appbar). Window titles and media metadata only travel to the host; they are never written to a log.
///
/// Providers: windows are tracked with SetWinEventHook (create, destroy, show, hide, name, foreground,
/// minimize, cloak) and a debounced EnumWindows rescan, plus a 15 s reconciliation for lost events. Media uses
/// GlobalSystemMediaTransportControlsSessionManager events. Power and network use their system events; volume
/// uses the Core Audio endpoint callback. Nothing polls aggressively.
/// </summary>
static class TaskbarAgent
{
    static readonly object Gate = new();
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    static int hostPid;
    static bool demo;
    static Control? ui; // marshals work onto the hook thread
    static System.Windows.Forms.Timer? debounce;
    static string lastWindows = "";
    static IntPtr lastActive;
    static readonly Dictionary<IntPtr, string> appOf = new();
    static readonly Dictionary<string, string?> iconCache = new(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> iconSent = new(StringComparer.OrdinalIgnoreCase);
    static readonly List<IntPtr> hooks = new();
    static readonly Native.WinEventProc hookProc = OnWinEvent; // kept alive for the hooks' lifetime
    static readonly HashSet<string> DemoProcesses = new(StringComparer.OrdinalIgnoreCase) { "NexSpace.CorePilot", "charmap", "CalculatorApp", "NexSpace.TestApp" };

    public static void Run(string[] args)
    {
        // 0.3.0-beta.2: physical pixels on every monitor (the host and Tauri work in physical pixels too). Without it,
        // window and screen rectangles are virtualized on scaled monitors and full-screen detection misfires.
        try { Native.SetProcessDpiAwarenessContext(new IntPtr(-4) /* PER_MONITOR_AWARE_V2 */); } catch { }
        hostPid = args.Length > 1 && int.TryParse(args[1], out var p) ? p : 0;
        demo = args.Contains("--demo");
        Console.OutputEncoding = new UTF8Encoding(false);
        var thread = new Thread(UiThread) { IsBackground = true, Name = "taskbar-hooks" };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        _ = Task.Run(Media.Start);
        // The host owns this process: when it closes stdin, release everything and leave.
        while (Console.ReadLine() is { } line)
        {
            try { Command(JsonNode.Parse(line) as JsonObject ?? throw new FormatException()); }
            catch (Exception e) { Fail("command", e); }
        }
        Shutdown();
    }

    static void UiThread()
    {
        try
        {
            ui = new Control();
            ui.CreateControl();
            _ = ui.Handle;
            debounce = new System.Windows.Forms.Timer { Interval = 70 };
            debounce.Tick += (_, _) => { debounce.Stop(); Scan(); };
            var reconcile = new System.Windows.Forms.Timer { Interval = 15000 };
            reconcile.Tick += (_, _) => { Scan(); SystemStatus.Publish(); };
            reconcile.Start();
            foreach (var (min, max) in new (uint, uint)[] { (0x0003, 0x0003), (0x0016, 0x0017), (0x8000, 0x8003), (0x800B, 0x800C), (0x8017, 0x8018) })
            {
                var h = Native.SetWinEventHook(min, max, IntPtr.Zero, hookProc, 0, 0, 0x0000 /* OUTOFCONTEXT */ | 0x0002 /* SKIPOWNPROCESS */);
                if (h != IntPtr.Zero) hooks.Add(h);
            }
            SystemEvents.TimeChanged += (_, _) => Emit(new { t = "clock" });
            SystemEvents.UserPreferenceChanged += (_, e) => { if (e.Category == UserPreferenceCategory.Locale) Emit(new { t = "clock" }); };
            SystemEvents.PowerModeChanged += (_, _) => SystemStatus.Publish();
            SystemStatus.Start();
            AppBar.Init();
            Scan();
            Application.Run();
        }
        catch (Exception e) { Fail("hooks", e); }
    }

    static void Shutdown()
    {
        try
        {
            ui?.Invoke(() =>
            {
                AppBar.Remove();
                foreach (var h in hooks) Native.UnhookWinEvent(h);
                hooks.Clear();
                SystemStatus.Stop();
                Application.ExitThread();
            });
        }
        catch { }
        Environment.Exit(0);
    }

    static void OnWinEvent(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
    {
        if (idObject != 0 || idChild != 0 || hwnd == IntPtr.Zero) return; // only whole windows
        // Full screen follows the foreground window: when it changes, is minimized/restored, or changes size (F11,
        // a video going full screen). Location changes of every other window are ignored here.
        if (ev == 0x800B) { if (hwnd == Native.GetForegroundWindow()) FullScreen.Check(hwnd); return; }
        if (ev is 0x0003) FullScreen.Check(hwnd);
        else if (ev is 0x0016 or 0x0017) FullScreen.Check(Native.GetForegroundWindow());
        // Creation and destruction of unrelated child windows are very frequent: only top-level windows count.
        if (ev is 0x8000 or 0x8001 && Native.GetAncestor(hwnd, 1) != hwnd && !appOf.ContainsKey(hwnd)) return;
        debounce?.Stop();
        debounce?.Start();
    }

    internal static void Emit(object message)
    {
        var text = JsonSerializer.Serialize(message, Json);
        lock (Gate) { Console.Out.WriteLine(text); Console.Out.Flush(); }
    }
    internal static void Fail(string where, Exception e) =>
        Console.Error.WriteLine($"{DateTimeOffset.UtcNow:O} taskbar {where} {e.GetType().Name} 0x{e.HResult:X8}");

    // ───────── Windows ─────────

    sealed record Win(string Id, string App, string Name, string Title, string? Icon, bool Minimized, bool Active, bool Launchable);

    static void Scan()
    {
        var found = new List<(IntPtr hwnd, string app, string name, string title, bool min, bool launchable)>();
        var self = Environment.ProcessId;
        Native.EnumWindows((hwnd, _) =>
        {
            try { if (Eligible(hwnd, self, out var info)) found.Add((hwnd, info.app, info.name, info.title, info.min, info.launchable)); }
            catch { }
            return true;
        }, IntPtr.Zero);
        var fg = Native.GetForegroundWindow();
        if (found.Any(f => f.hwnd == fg)) lastActive = fg;
        else if (!found.Any(f => f.hwnd == lastActive)) lastActive = IntPtr.Zero;
        appOf.Clear();
        var list = new List<Win>();
        foreach (var f in found)
        {
            appOf[f.hwnd] = f.app;
            var icon = IconFor(f.app, f.hwnd);
            list.Add(new Win(f.hwnd.ToInt64().ToString(), f.app, f.name, f.title, icon, f.min, f.hwnd == lastActive, f.launchable));
        }
        var text = JsonSerializer.Serialize(list, Json);
        if (text == lastWindows) return;
        lastWindows = text;
        Emit(new { t = "windows", items = list, at = Environment.TickCount64 });
    }

    static bool Eligible(IntPtr hwnd, int self, out (string app, string name, string title, bool min, bool launchable) info)
    {
        info = default;
        if (!Native.IsWindowVisible(hwnd)) return false;
        var ex = Native.GetWindowLongPtrW(hwnd, -20).ToInt64();
        const long ToolWindow = 0x80, AppWindow = 0x40000, NoActivate = 0x08000000;
        if ((ex & AppWindow) == 0)
        {
            if ((ex & ToolWindow) != 0 || (ex & NoActivate) != 0) return false;
            if (Native.GetWindow(hwnd, 4 /* GW_OWNER */) != IntPtr.Zero) return false; // owned dialogs and helpers
        }
        if (Native.DwmGetWindowAttribute(hwnd, 14 /* DWMWA_CLOAKED */, out int cloaked, 4) == 0 && cloaked != 0) return false;
        var length = Native.GetWindowTextLengthW(hwnd);
        if (length == 0) return false;
        var cls = new StringBuilder(256);
        Native.GetClassNameW(hwnd, cls, 256);
        var className = cls.ToString();
        if (className is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd" or "Windows.UI.Core.CoreWindow" or "XamlExplorerHostIslandWindow") return false;
        var min = Native.IsIconic(hwnd);
        if (!min && Native.GetWindowRect(hwnd, out var r) && (r.Right - r.Left < 2 || r.Bottom - r.Top < 2)) return false;
        Native.GetWindowThreadProcessId(hwnd, out var pid);
        // Packaged apps are hosted by ApplicationFrameHost: the real process owns the CoreWindow child.
        if (className == "ApplicationFrameWindow")
        {
            var core = Native.FindWindowExW(hwnd, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
            if (core != IntPtr.Zero) Native.GetWindowThreadProcessId(core, out pid);
        }
        if (pid == self || pid == hostPid) return false;
        var path = ProcessPath(pid);
        if (path is null) return false;
        var exe = Path.GetFileNameWithoutExtension(path);
        if (demo && !DemoProcesses.Contains(exe)) return false;
        if (exe.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase) || exe.Equals("TextInputHost", StringComparison.OrdinalIgnoreCase)) return false;
        var title = new StringBuilder(length + 1);
        Native.GetWindowTextW(hwnd, title, length + 1);
        info = (path.ToLowerInvariant(), DisplayName(path), title.ToString(), min, !path.Contains(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase));
        return true;
    }

    static readonly Dictionary<uint, string?> pathCache = new();
    static string? ProcessPath(uint pid)
    {
        var h = Native.OpenProcess(0x1000 /* QUERY_LIMITED_INFORMATION */, false, pid);
        if (h == IntPtr.Zero) return null;
        try
        {
            var buffer = new StringBuilder(1024);
            var size = buffer.Capacity;
            return Native.QueryFullProcessImageNameW(h, 0, buffer, ref size) ? buffer.ToString() : null;
        }
        finally { Native.CloseHandle(h); }
    }

    static readonly Dictionary<string, string> names = new(StringComparer.OrdinalIgnoreCase);
    static string DisplayName(string path)
    {
        if (names.TryGetValue(path, out var n)) return n;
        try { n = FileVersionInfo.GetVersionInfo(path).FileDescription?.Trim(); } catch { n = null; }
        if (string.IsNullOrEmpty(n) || n.Length > 60) n = Path.GetFileNameWithoutExtension(path);
        return names[path] = n;
    }

    /// <summary>
    /// Icon key for the app; the image itself is sent once per key (cache in the host and the dock). 0.3.0-beta.2:
    /// packaged apps (Store/WinUI) use their package logo through their AppUserModelID (shell:AppsFolder); desktop
    /// programs use the Shell icon at 64 px (sharp at 150-200 %), then the executable's icon resource, then the
    /// window's own icon. Nothing is started to get an icon.
    /// </summary>
    static string? IconFor(string app, IntPtr hwnd)
    {
        var aumid = hwnd != IntPtr.Zero && app.Contains(@"\windowsapps\", StringComparison.OrdinalIgnoreCase) ? PackagedId(hwnd) : null;
        var key = aumid is null ? app : "aumid:" + aumid.ToLowerInvariant();
        if (!iconCache.TryGetValue(key, out var data))
        {
            data = null;
            if (aumid is not null) data = Png(ShellIcons.ReadAtSize(@"shell:AppsFolder\" + aumid, 64), 64);
            if (data is null && aumid is null) data = Png(ShellIcons.ReadAtSize(app, 64), 64);
            if (data is null)
            {
                try
                {
                    using var icon = Icon.ExtractIcon(app, 0, 64) ?? Icon.ExtractAssociatedIcon(app);
                    data = Png(icon?.ToBitmap(), 64);
                }
                catch { }
            }
            if (data is null && hwnd != IntPtr.Zero)
            {
                // Fallback: the window's own icon (WM_GETICON, then the class icon).
                var h = Native.SendMessageTimeoutW(hwnd, 0x7F, (IntPtr)1, IntPtr.Zero, 2, 100, out var big) != IntPtr.Zero && big != IntPtr.Zero ? big : Native.GetClassLongPtrW(hwnd, -14);
                if (h != IntPtr.Zero) { try { using var i = Icon.FromHandle(h); data = Png(i.ToBitmap()); } catch { } }
            }
            iconCache[key] = data;
            if (iconCache.Count > 256) iconCache.Remove(iconCache.Keys.First());
        }
        if (data is null) return null;
        if (iconSent.Add(key)) Emit(new { t = "icon", key, data });
        return key;
    }

    /// <summary>AppUserModelID of the packaged app behind a window (the CoreWindow's process for ApplicationFrameHost).</summary>
    static string? PackagedId(IntPtr hwnd)
    {
        var target = hwnd;
        var cls = new StringBuilder(64);
        Native.GetClassNameW(hwnd, cls, 64);
        if (cls.ToString() == "ApplicationFrameWindow")
        {
            var core = Native.FindWindowExW(hwnd, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
            if (core != IntPtr.Zero) target = core;
        }
        Native.GetWindowThreadProcessId(target, out var pid);
        var h = Native.OpenProcess(0x1000 /* QUERY_LIMITED_INFORMATION */, false, pid);
        if (h == IntPtr.Zero) return null;
        try
        {
            var length = 256u;
            var buffer = new StringBuilder((int)length);
            return Native.GetApplicationUserModelId(h, ref length, buffer) == 0 && buffer.Length > 0 ? buffer.ToString() : null;
        }
        finally { Native.CloseHandle(h); }
    }

    internal static string? Png(Bitmap? bitmap, int max = 48)
    {
        if (bitmap is null) return null;
        using (bitmap)
        {
            using var scaled = new Bitmap(max, max);
            using (var g = Graphics.FromImage(scaled))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                var s = Math.Min((float)max / bitmap.Width, (float)max / bitmap.Height);
                var w = bitmap.Width * s; var h = bitmap.Height * s;
                g.DrawImage(bitmap, (max - w) / 2, (max - h) / 2, w, h);
            }
            using var buffer = new MemoryStream();
            scaled.Save(buffer, ImageFormat.Png);
            return buffer.Length <= 65536 ? "data:image/png;base64," + Convert.ToBase64String(buffer.ToArray()) : null;
        }
    }

    // ───────── Commands ─────────

    static void Command(JsonObject c)
    {
        var op = (string?)c["op"];
        var seq = (long?)c["seq"] ?? 0;
        string? error = null;
        try
        {
            switch (op)
            {
                case "activate" or "minimize" or "close" when TryWindow(c, out var hwnd):
                    if (op == "activate")
                    {
                        if (Native.IsIconic(hwnd)) Native.ShowWindowAsync(hwnd, 9 /* SW_RESTORE */);
                        if (!Native.SetForegroundWindow(hwnd)) error = "focus-denied";
                        lastActive = hwnd;
                    }
                    else if (op == "minimize") Native.ShowWindowAsync(hwnd, 6 /* SW_MINIMIZE */);
                    else Native.PostMessageW(hwnd, 0x0010 /* WM_CLOSE */, IntPtr.Zero, IntPtr.Zero);
                    ui?.BeginInvoke(() => { debounce?.Stop(); debounce?.Start(); });
                    break;
                case "activate" or "minimize" or "close": error = "unknown-window"; break;
                case "launch":
                    var path = (string?)c["path"];
                    if (path is null || !Path.IsPathFullyQualified(path) || !path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) { error = "missing"; break; }
                    Process.Start(new ProcessStartInfo(path) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(path)! })?.Dispose();
                    break;
                case "media": error = Media.Control((string?)c["action"]).GetAwaiter().GetResult(); break;
                case "start":
                    // The Windows key opens Start through the shell's own handler (documented SendInput path).
                    Native.KeyTap(0x5B);
                    break;
                case "settings":
                    var uri = (string?)c["target"] switch
                    {
                        "sound" => "ms-settings:sound", "network" => "ms-settings:network-status", "power" => "ms-settings:powersleep",
                        "datetime" => "ms-settings:dateandtime", "volume" => "ms-settings:apps-volume", _ => null,
                    };
                    if (uri is null) { error = "unsupported-operation"; break; }
                    Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true })?.Dispose();
                    break;
                case "icon":
                    // Icon of a pinned program that has no open window (the dock shows its letter until it arrives).
                    var exe = (string?)c["path"];
                    if (exe is null || !Path.IsPathFullyQualified(exe) || !exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !File.Exists(exe)) { error = "missing"; break; }
                    ui?.Invoke(() => IconFor(exe.ToLowerInvariant(), IntPtr.Zero));
                    break;
                case "volume": error = SystemStatus.Volume((string?)c["action"], (double?)c["value"]); break;
                case "appbar": ui?.Invoke(() => AppBar.Apply(c)); break;
                case "refresh": lastWindows = ""; ui?.BeginInvoke(Scan); SystemStatus.Publish(); Media.Republish(); break;
                default: error = "unsupported-operation"; break;
            }
        }
        catch (Exception e) { Fail(op ?? "command", e); error ??= "platform-error"; }
        Emit(new { t = "ack", seq, error });
    }

    static bool TryWindow(JsonObject c, out IntPtr hwnd)
    {
        hwnd = long.TryParse((string?)c["id"], out var v) ? new IntPtr(v) : IntPtr.Zero;
        // Only windows the agent itself reported may be driven.
        return hwnd != IntPtr.Zero && appOf.ContainsKey(hwnd) && Native.IsWindow(hwnd);
    }

    // ───────── Full screen ─────────

    internal static class FullScreen
    {
        static string last = "";
        public static void Check(IntPtr hwnd)
        {
            bool full = false;
            int[]? monitor = null;
            try
            {
                Native.GetWindowThreadProcessId(hwnd, out var pid);
                if (hwnd != IntPtr.Zero && pid != hostPid && pid != Environment.ProcessId && Native.GetWindowRect(hwnd, out var r))
                {
                    var screen = Screen.FromHandle(hwnd).Bounds;
                    var cls = new StringBuilder(64);
                    Native.GetClassNameW(hwnd, cls, 64);
                    var style = Native.GetWindowLongPtrW(hwnd, -16 /* GWL_STYLE */).ToInt64();
                    full = Classify(r.Left, r.Top, r.Right, r.Bottom, screen, Native.IsZoomed(hwnd), (style & 0x00C00000) == 0x00C00000, cls.ToString());
                    if (full) monitor = [screen.X, screen.Y, screen.Width, screen.Height];
                }
            }
            catch { }
            var key = full ? string.Join(",", monitor!) : "-";
            if (key == last) return;
            last = key;
            // The host decides: it only yields when the full-screen window is on NexDock's own monitor.
            Emit(new { t = "fullscreen", value = full, monitor });
        }

        /// <summary>
        /// 0.3.0-beta.2 · A window is full screen when it covers its whole monitor and is not simply a maximized window
        /// with a title bar. With the Windows taskbar on auto-hide (work area = monitor), a maximized window also covers
        /// the monitor; the old rule took it for full screen and hid NexDock (on every monitor).
        /// </summary>
        internal static bool Classify(int left, int top, int right, int bottom, Rectangle screen, bool zoomed, bool caption, string className) =>
            className is not ("Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd")
            && left <= screen.Left && top <= screen.Top && right >= screen.Right && bottom >= screen.Bottom
            && !(zoomed && caption);
    }
}

/// <summary>Windows media sessions (GSMTC). Only metadata the session exposes; controls follow its capabilities.</summary>
static class Media
{
    static GlobalSystemMediaTransportControlsSessionManager? manager;
    static GlobalSystemMediaTransportControlsSession? session;
    static string lastArtKey = "";
    static string last = "";

    public static async Task Start()
    {
        try
        {
            manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
            manager.CurrentSessionChanged += (_, _) => _ = Attach();
            manager.SessionsChanged += (_, _) => _ = Attach();
            await Attach();
        }
        catch (Exception e)
        {
            TaskbarAgent.Fail("media", e);
            TaskbarAgent.Emit(new { t = "media", state = "unavailable" });
        }
    }

    static GlobalSystemMediaTransportControlsSession? Pick()
    {
        if (manager is null) return null;
        var sessions = manager.GetSessions().ToList();
        if (Environment.GetCommandLineArgs().Contains("--demo"))
            sessions = sessions.Where(s => s.SourceAppUserModelId.Contains("NexSpace", StringComparison.OrdinalIgnoreCase)).ToList();
        var current = manager.GetCurrentSession();
        return sessions.FirstOrDefault(s => current != null && s.SourceAppUserModelId == current.SourceAppUserModelId) ?? sessions.FirstOrDefault();
    }

    static async Task Attach()
    {
        try
        {
            var next = Pick();
            if (!ReferenceEquals(next, session))
            {
                session = next;
                if (session != null)
                {
                    session.MediaPropertiesChanged += (_, _) => _ = Publish();
                    session.PlaybackInfoChanged += (_, _) => _ = Publish();
                }
            }
            await Publish();
        }
        catch (Exception e) { TaskbarAgent.Fail("media-attach", e); }
    }

    public static void Republish() { last = ""; _ = Publish(); }

    static async Task Publish()
    {
        try
        {
            var s = session;
            if (s is null)
            {
                Send(new { t = "media", state = "none" });
                return;
            }
            var props = await s.TryGetMediaPropertiesAsync();
            var info = s.GetPlaybackInfo();
            var c = info.Controls;
            var status = info.PlaybackStatus switch
            {
                GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing => "playing",
                GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused => "paused",
                GlobalSystemMediaTransportControlsSessionPlaybackStatus.Stopped => "stopped",
                _ => "other",
            };
            var artKey = props.Title + "\u0001" + props.Artist + "\u0001" + s.SourceAppUserModelId;
            Send(new
            {
                t = "media", state = "session", status, title = props.Title, artist = props.Artist, album = props.AlbumTitle,
                source = Source(s.SourceAppUserModelId),
                can = new { play = c.IsPlayEnabled, pause = c.IsPauseEnabled, toggle = c.IsPlayPauseToggleEnabled, next = c.IsNextEnabled, previous = c.IsPreviousEnabled },
                art = props.Thumbnail != null ? artKey.GetHashCode().ToString("x8") : null,
            });
            if (props.Thumbnail != null && artKey != lastArtKey)
            {
                lastArtKey = artKey;
                using var stream = (await props.Thumbnail.OpenReadAsync()).AsStreamForRead();
                using var buffer = new MemoryStream();
                await stream.CopyToAsync(buffer);
                if (buffer.Length is > 0 and < 4_000_000)
                {
                    buffer.Position = 0;
                    using var image = new Bitmap(buffer);
                    TaskbarAgent.Emit(new { t = "art", key = artKey.GetHashCode().ToString("x8"), data = TaskbarAgent.Png(new Bitmap(image), 96) });
                }
            }
        }
        catch (Exception e) { TaskbarAgent.Fail("media-read", e); }
    }

    static string Source(string aumid)
    {
        var name = aumid.Split('!')[0].Split('\\').Last();
        name = name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? name[..^4] : name;
        var underscore = name.IndexOf('_');
        return underscore > 0 && name.Contains('.') ? name[..underscore].Split('.').Last() : name;
    }

    static void Send(object message)
    {
        var text = JsonSerializer.Serialize(message);
        if (text == last) return;
        last = text;
        TaskbarAgent.Emit(message);
    }

    public static async Task<string?> Control(string? action)
    {
        var s = session;
        if (s is null) return "no-session";
        var ok = action switch
        {
            "toggle" => await s.TryTogglePlayPauseAsync(),
            "next" => await s.TrySkipNextAsync(),
            "previous" => await s.TrySkipPreviousAsync(),
            _ => false,
        };
        return ok ? null : "not-supported";
    }
}

/// <summary>Battery, network and volume. Event driven; the 15 s reconciliation catches a changed audio device.</summary>
static class SystemStatus
{
    static Audio.IAudioEndpointVolume? endpoint;
    static Audio.VolumeCallback? callback;
    static string last = "";

    public static void Start()
    {
        try { NetworkInformation.NetworkStatusChanged += _ => Publish(); } catch (Exception e) { TaskbarAgent.Fail("network", e); }
        Bind();
        Publish();
    }
    public static void Stop()
    {
        try { if (endpoint != null && callback != null) endpoint.UnregisterControlChangeNotify(callback); } catch { }
        endpoint = null;
    }

    static void Bind()
    {
        try
        {
            Stop();
            var enumerator = (Audio.IMMDeviceEnumerator)new Audio.MMDeviceEnumerator();
            if (enumerator.GetDefaultAudioEndpoint(0 /* render */, 1 /* multimedia */, out var device) != 0 || device is null) return;
            var iid = typeof(Audio.IAudioEndpointVolume).GUID;
            device.Activate(ref iid, 1 /* INPROC */, IntPtr.Zero, out var obj);
            endpoint = (Audio.IAudioEndpointVolume)obj;
            callback = new Audio.VolumeCallback(Publish);
            endpoint.RegisterControlChangeNotify(callback);
        }
        catch (Exception e) { TaskbarAgent.Fail("audio", e); endpoint = null; }
    }

    public static void Publish()
    {
        object battery, network, volume;
        try
        {
            var p = SystemInformation.PowerStatus;
            var none = (p.BatteryChargeStatus & BatteryChargeStatus.NoSystemBattery) != 0 || p.BatteryChargeStatus == BatteryChargeStatus.Unknown && p.BatteryLifePercent >= 1f;
            battery = none
                ? new { present = false, plugged = p.PowerLineStatus == PowerLineStatus.Online, charging = false, percent = (int?)null }
                : new { present = true, plugged = p.PowerLineStatus == PowerLineStatus.Online, charging = (p.BatteryChargeStatus & BatteryChargeStatus.Charging) != 0, percent = (int?)Math.Round(p.BatteryLifePercent * 100) };
        }
        catch { battery = new { present = false, plugged = (bool?)null, charging = false, percent = (int?)null, error = true }; }
        try
        {
            var profile = NetworkInformation.GetInternetConnectionProfile();
            if (profile is null) network = new { state = "disconnected", kind = (string?)null, bars = (int?)null };
            else
            {
                var level = profile.GetNetworkConnectivityLevel();
                var kind = profile.IsWlanConnectionProfile ? "wifi" : profile.IsWwanConnectionProfile ? "cellular" : "ethernet";
                network = new
                {
                    state = level switch
                    {
                        NetworkConnectivityLevel.InternetAccess => "internet",
                        NetworkConnectivityLevel.ConstrainedInternetAccess => "constrained",
                        NetworkConnectivityLevel.LocalAccess => "local",
                        _ => "disconnected",
                    },
                    kind,
                    bars = (int?)profile.GetSignalBars(),
                };
            }
        }
        catch { network = new { state = "unknown", kind = (string?)null, bars = (int?)null }; }
        try
        {
            if (endpoint is null) Bind();
            if (endpoint is null) volume = new { available = false };
            else
            {
                endpoint.GetMasterVolumeLevelScalar(out var level);
                endpoint.GetMute(out var muted);
                volume = new { available = true, level = (int)Math.Round(level * 100), muted };
            }
        }
        catch { endpoint = null; volume = new { available = false }; }
        var message = new { t = "system", battery, network, volume };
        var text = JsonSerializer.Serialize(message);
        if (text == last) return;
        last = text;
        TaskbarAgent.Emit(message);
    }

    public static string? Volume(string? action, double? value)
    {
        if (endpoint is null) return "unavailable";
        var ctx = Guid.Empty;
        switch (action)
        {
            case "mute":
                endpoint.GetMute(out var m);
                endpoint.SetMute(!m, ref ctx);
                break;
            case "set" when value is >= 0 and <= 100:
                endpoint.SetMasterVolumeLevelScalar((float)(value.Value / 100), ref ctx);
                break;
            default: return "invalid-request";
        }
        Publish();
        return null;
    }
}

/// <summary>
/// Experimental: reserves the dock's screen edge with a Windows AppBar owned by a hidden window of this process.
/// Off by default. It only reserves space (it does not hide, move or change the Windows taskbar), and it is
/// removed when the option is turned off, when the host closes stdin and when this process exits.
/// </summary>
static class AppBar
{
    static Form? owner;
    static bool registered;
    const int CallbackMessage = 0x8000 + 0x4E; // WM_APP + 'N'

    sealed class Owner : Form
    {
        public Owner() { ShowInTaskbar = false; FormBorderStyle = FormBorderStyle.None; Opacity = 0; Size = new(1, 1); }
        protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x80 /* TOOLWINDOW */ | 0x08000000 /* NOACTIVATE */; return p; } }
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == CallbackMessage && m.WParam == (IntPtr)2 /* ABN_FULLSCREENAPP */)
                TaskbarAgent.Emit(new { t = "fullscreen", value = m.LParam != IntPtr.Zero, source = "appbar" });
            base.WndProc(ref m);
        }
    }

    public static void Init() => AppDomain.CurrentDomain.ProcessExit += (_, _) => Remove();

    public static void Apply(JsonObject c)
    {
        if ((bool?)c["enabled"] != true) { Remove(); TaskbarAgent.Emit(new { t = "appbar", state = "off" }); return; }
        owner ??= new Owner();
        _ = owner.Handle;
        var data = Native.AppBarData.Create(owner.Handle, CallbackMessage);
        if (!registered)
        {
            if (Native.SHAppBarMessage(0 /* ABM_NEW */, ref data) == 0) { TaskbarAgent.Emit(new { t = "appbar", state = "refused" }); return; }
            registered = true;
        }
        var edge = (string?)c["edge"] == "top" ? 1u : 3u; // ABE_TOP / ABE_BOTTOM
        var thickness = Math.Clamp((int?)c["thickness"] ?? 72, 32, 160);
        // 0.3.0-beta.2: the band is reserved on NexDock's own monitor (sent by the host), not always on the primary one.
        var screen = c["monitor"] is JsonArray m && m.Count == 4 && m.All(v => v is not null)
            ? new Rectangle((int)m[0]!, (int)m[1]!, (int)m[2]!, (int)m[3]!)
            : Screen.PrimaryScreen!.Bounds;
        data.uEdge = edge;
        data.rc = new Native.Rect { Left = screen.Left, Right = screen.Right, Top = edge == 1 ? screen.Top : screen.Bottom - thickness, Bottom = edge == 1 ? screen.Top + thickness : screen.Bottom };
        Native.SHAppBarMessage(2 /* ABM_QUERYPOS */, ref data);
        if (edge == 1) data.rc.Bottom = data.rc.Top + thickness; else data.rc.Top = data.rc.Bottom - thickness;
        Native.SHAppBarMessage(3 /* ABM_SETPOS */, ref data);
        TaskbarAgent.Emit(new { t = "appbar", state = "on", rect = new[] { data.rc.Left, data.rc.Top, data.rc.Right - data.rc.Left, data.rc.Bottom - data.rc.Top } });
    }

    public static void Remove()
    {
        if (!registered || owner is null) return;
        var data = Native.AppBarData.Create(owner.Handle, CallbackMessage);
        Native.SHAppBarMessage(1 /* ABM_REMOVE */, ref data);
        registered = false;
    }
}

static class Audio
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] internal class MMDeviceEnumerator;

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int mask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        void Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioEndpointVolume
    {
        void RegisterControlChangeNotify(IAudioEndpointVolumeCallback notify);
        void UnregisterControlChangeNotify(IAudioEndpointVolumeCallback notify);
        void GetChannelCount(out uint count);
        void SetMasterVolumeLevel(float levelDb, ref Guid context);
        void SetMasterVolumeLevelScalar(float level, ref Guid context);
        void GetMasterVolumeLevel(out float levelDb);
        void GetMasterVolumeLevelScalar(out float level);
        void SetChannelVolumeLevel(uint channel, float levelDb, ref Guid context);
        void SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
        void GetChannelVolumeLevel(uint channel, out float levelDb);
        void GetChannelVolumeLevelScalar(uint channel, out float level);
        void SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
        void GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    [ComImport, Guid("657804FA-D6AD-4496-8A60-352752AF4F89"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioEndpointVolumeCallback
    {
        [PreserveSig] int OnNotify(IntPtr data);
    }

    [ComVisible(true)]
    internal sealed class VolumeCallback(Action changed) : IAudioEndpointVolumeCallback
    {
        public int OnNotify(IntPtr data) { ThreadPool.QueueUserWorkItem(_ => changed()); return 0; }
    }
}

static class Native
{
    public delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);
    public delegate bool EnumProc(IntPtr hwnd, IntPtr param);

    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct AppBarData
    {
        public uint cbSize; public IntPtr hWnd; public uint uCallbackMessage; public uint uEdge; public Rect rc; public IntPtr lParam;
        public static AppBarData Create(IntPtr hwnd, int message) => new() { cbSize = (uint)Marshal.SizeOf<AppBarData>(), hWnd = hwnd, uCallbackMessage = (uint)message };
    }

    [StructLayout(LayoutKind.Sequential)]
    struct Input { public uint type; public KeyboardInput ki; public long pad; }
    [StructLayout(LayoutKind.Sequential)]
    struct KeyboardInput { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    public static void KeyTap(ushort vk)
    {
        var inputs = new[] { new Input { type = 1, ki = new KeyboardInput { wVk = vk } }, new Input { type = 1, ki = new KeyboardInput { wVk = vk, dwFlags = 2 } } };
        SendInput(2, inputs, Marshal.SizeOf<Input>());
    }

    [DllImport("user32")] public static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module, WinEventProc proc, uint pid, uint thread, uint flags);
    [DllImport("user32")] public static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32")] public static extern bool EnumWindows(EnumProc proc, IntPtr param);
    [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32")] public static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32")] public static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32")] public static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] public static extern int GetApplicationUserModelId(IntPtr process, ref uint length, StringBuilder id);
    [DllImport("user32")] public static extern IntPtr GetWindowLongPtrW(IntPtr hwnd, int index);
    [DllImport("user32")] public static extern IntPtr GetClassLongPtrW(IntPtr hwnd, int index);
    [DllImport("user32")] public static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
    [DllImport("user32")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32")] public static extern bool ShowWindowAsync(IntPtr hwnd, int cmd);
    [DllImport("user32")] public static extern bool PostMessageW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32")] public static extern IntPtr SendMessageTimeoutW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32")] public static extern int GetWindowTextLengthW(IntPtr hwnd);
    [DllImport("user32", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string cls, string? title);
    [DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32")] public static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32")] static extern uint SendInput(uint count, Input[] inputs, int size);
    [DllImport("dwmapi")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);
    [DllImport("kernel32")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32")] public static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref int size);
    [DllImport("shell32")] public static extern uint SHAppBarMessage(uint message, ref AppBarData data);
}

/// <summary>
/// Test application for the pilot (never part of a user flow): a plain window with a title, and optionally a
/// demonstration media session (Windows SMTC, no audio) whose metadata says DEMO, so captures never show
/// personal windows or real playback.
/// </summary>
static class TestWindow
{
    public static void Run(string[] args)
    {
        var title = args.Length > 1 ? args[1] : "Ventana de prueba";
        ApplicationConfiguration.Initialize();
        using var form = new Form { Text = title, Width = 520, Height = 320, StartPosition = FormStartPosition.Manual, Left = 600, Top = 240 };
        form.Controls.Add(new Label { Text = title + "\n\nVentana de prueba aislada de NexSpace.", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 14) });
        Windows.Media.Playback.MediaPlayer? player = null;
        if (args.Contains("--media"))
        {
            player = new Windows.Media.Playback.MediaPlayer();
            player.CommandManager.IsEnabled = false;
            var smtc = player.SystemMediaTransportControls;
            smtc.IsEnabled = smtc.IsPlayEnabled = smtc.IsPauseEnabled = smtc.IsNextEnabled = smtc.IsPreviousEnabled = true;
            var track = 1;
            void Show()
            {
                smtc.DisplayUpdater.Type = Windows.Media.MediaPlaybackType.Music;
                smtc.DisplayUpdater.MusicProperties.Title = $"Pista de demostración {track} · DEMO";
                smtc.DisplayUpdater.MusicProperties.Artist = "NexSpace (sesión de prueba)";
                smtc.DisplayUpdater.Update();
            }
            smtc.PlaybackStatus = Windows.Media.MediaPlaybackStatus.Playing;
            Show();
            smtc.ButtonPressed += (s, e) =>
            {
                switch (e.Button)
                {
                    case Windows.Media.SystemMediaTransportControlsButton.Play: s.PlaybackStatus = Windows.Media.MediaPlaybackStatus.Playing; break;
                    case Windows.Media.SystemMediaTransportControlsButton.Pause: s.PlaybackStatus = Windows.Media.MediaPlaybackStatus.Paused; break;
                    case Windows.Media.SystemMediaTransportControlsButton.Next: track++; Show(); break;
                    case Windows.Media.SystemMediaTransportControlsButton.Previous: track = Math.Max(1, track - 1); Show(); break;
                }
            };
        }
        Application.Run(form);
        player?.Dispose();
    }
}
