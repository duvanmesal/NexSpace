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
/// <c>system</c>, <c>clock</c>, <c>fullscreen</c>, <c>appbar</c>, <c>timeline</c>, <c>lyrics</c>, <c>ack</c>.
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
        // Visibility trail (stderr: a file in pilot sessions, discarded otherwise): active window, full screen, reveal.
        if (text.StartsWith("{\"t\":\"foreground\"") || text.StartsWith("{\"t\":\"reveal\"") || text.StartsWith("{\"t\":\"fullscreen\""))
            Console.Error.WriteLine($"{DateTimeOffset.UtcNow:O} out {text}");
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
            // A packaged app is known by its AppUserModelID (its path changes with every version): it can be pinned and started.
            var aumid = f.launchable ? null : PackagedId(f.hwnd);
            var app = aumid is null ? f.app : AppsFolder + aumid.ToLowerInvariant();
            appOf[f.hwnd] = app;
            var icon = IconFor(app, f.app, f.hwnd);
            list.Add(new Win(f.hwnd.ToInt64().ToString(), app, f.name, f.title, icon, f.min, f.hwnd == lastActive, f.launchable || aumid is not null));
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

    /// <summary>Prefix of a packaged app's identity (lower case), and the only such form accepted from the dock.</summary>
    const string AppsFolder = @"shell:appsfolder\";
    static bool IsPackaged(string? path) => path is not null && System.Text.RegularExpressions.Regex.IsMatch(path, @"^shell:appsfolder\\[\w.-]+![\w.-]+$", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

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
    static string? IconFor(string key, string app, IntPtr hwnd)
    {
        var aumid = key.StartsWith(AppsFolder, StringComparison.Ordinal) ? key[AppsFolder.Length..] : null;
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

    /// <summary>Cover for the dock: whole image (proportions kept), at most 512 px on its long side, as JPEG.</summary>
    internal static string? Cover(Stream source)
    {
        using var image = new Bitmap(source);
        var s = Math.Min(1f, 512f / Math.Max(image.Width, image.Height));
        using var scaled = new Bitmap(Math.Max(1, (int)(image.Width * s)), Math.Max(1, (int)(image.Height * s)), PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(scaled))
        {
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.DrawImage(image, 0, 0, scaled.Width, scaled.Height);
        }
        using var quality = new EncoderParameters(1);
        quality.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 84L);
        using var buffer = new MemoryStream();
        scaled.Save(buffer, ImageCodecInfo.GetImageEncoders().First(e => e.FormatID == ImageFormat.Jpeg.Guid), quality);
        return buffer.Length <= 262144 ? "data:image/jpeg;base64," + Convert.ToBase64String(buffer.ToArray()) : null;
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
                    if (IsPackaged(path)) { Process.Start(new ProcessStartInfo(path!) { UseShellExecute = true })?.Dispose(); break; }
                    if (path is null || !Path.IsPathFullyQualified(path) || !path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) { error = "missing"; break; }
                    Process.Start(new ProcessStartInfo(path) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(path)! })?.Dispose();
                    break;
                case "media": error = Media.Control((string?)c["action"]).GetAwaiter().GetResult(); break;
                case "start":
                    // The Windows key opens Start through the shell's own handler (documented SendInput path).
                    Native.KeyTap(0x5B);
                    break;
                case "shell":
                    // Documented Windows shortcuts: quick settings (Win+A), notifications (Win+N), notification area (Win+B).
                    var key = (string?)c["target"] switch { "quick" => 0x41, "notifications" => 0x4E, "tray" => 0x42, _ => 0 };
                    if (key == 0) error = "unsupported-operation"; else Native.KeyTap(0x5B, (ushort)key);
                    break;
                case "stats": ui?.Invoke(() => Usage.Run((double?)c["value"] == 1)); break;
                case "levels": ui?.Invoke(() => Levels.Run((double?)c["value"] == 1)); break;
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
                    if (IsPackaged(exe)) { var id = exe!.ToLowerInvariant(); ui?.Invoke(() => IconFor(id, id, IntPtr.Zero)); break; }
                    if (exe is null || !Path.IsPathFullyQualified(exe) || !exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !File.Exists(exe)) { error = "missing"; break; }
                    ui?.Invoke(() => IconFor(exe.ToLowerInvariant(), exe.ToLowerInvariant(), IntPtr.Zero));
                    break;
                case "volume": error = SystemStatus.Volume((string?)c["action"], (double?)c["value"]); break;
                case "appbar": ui?.Invoke(() => AppBar.Apply(c)); break;
                case "edge": Console.Error.WriteLine($"{DateTimeOffset.UtcNow:O} in {c.ToJsonString()}"); ui?.Invoke(() => Edge.Apply(c)); break;
                case "ping": ui?.Invoke(() => FullScreen.Check(Native.GetForegroundWindow())); break; // the host confirms «Aplicar» with this answer
                case "reveal-reset": Console.Error.WriteLine($"{DateTimeOffset.UtcNow:O} in reveal-reset"); ui?.BeginInvoke(Edge.Reset); break;
                case "refresh": lastWindows = ""; ui?.BeginInvoke(Scan); SystemStatus.Publish(); Media.Republish(); break;
                // reproductor-v4 · synced lyrics of the song on screen: a folder of .lrc files and, only when the user
                // chose «También en línea», LRCLIB. Answered at once; the result arrives as a «lyrics» message.
                case "lyrics": Lyrics.Request((string?)c["path"], (string?)c["action"] == "web"); break;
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
        public static void Check(IntPtr _)
        {
            // Always the window that is active NOW: an event can arrive late, about a window already left. The Alt+Tab
            // switcher covers the whole monitor and is not an application; taking it for a full-screen one left
            // NexDock hidden over ordinary windows until something else changed.
            var hwnd = Native.GetForegroundWindow();
            if (IsSwitcher(hwnd)) return;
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
            Foreground(hwnd);
            if (key == last) return;
            last = key;
            // The host decides: it only yields when the full-screen window is on NexDock's own monitor.
            Emit(new { t = "fullscreen", value = full, monitor });
        }

        static bool IsSwitcher(IntPtr hwnd)
        {
            var cls = new StringBuilder(64);
            if (hwnd != IntPtr.Zero) Native.GetClassNameW(hwnd, cls, 64);
            return IsSwitcher(cls.ToString());
        }
        internal static bool IsSwitcher(string className) =>
            className is "XamlExplorerHostIslandWindow" or "MultitaskingViewFrame" or "ForegroundStaging" or "TaskSwitcherWnd";

        static string lastForeground = "";
        /// <summary>
        /// 0.3.0-beta.2 · Visible frame (DWM extended frame bounds, physical px, no invisible borders or shadow) of the
        /// foreground application window, so the host can step NexDock behind a window that would otherwise sit under
        /// it (WhatsApp maximized, a chat field at the bottom). null: the desktop, the Windows taskbar, NexSpace itself
        /// or a minimized window, where NexDock covers nothing.
        /// </summary>
        static void Foreground(IntPtr _)
        {
            int[]? rect = null;
            try
            {
                // Always the window that is active now (the event may be about another one). When a NexSpace window
                // is active (the dock, its panels) nothing covers the bar: rect stays null and the dock stays on top.
                var active = Native.GetForegroundWindow();
                var root = active == IntPtr.Zero ? IntPtr.Zero : Native.GetAncestor(active, 3 /* GA_ROOTOWNER */);
                if (root == IntPtr.Zero) root = active;
                Native.GetWindowThreadProcessId(root, out var pid);
                var cls = new StringBuilder(64);
                if (root != IntPtr.Zero) Native.GetClassNameW(root, cls, 64);
                if (root != IntPtr.Zero && pid != hostPid && pid != Environment.ProcessId && Native.IsWindowVisible(root) && !Native.IsIconic(root)
                    && cls.ToString() is not ("Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd")
                    && Native.DwmGetWindowAttribute(root, 9 /* DWMWA_EXTENDED_FRAME_BOUNDS */, out Native.Rect r, Marshal.SizeOf<Native.Rect>()) == 0)
                    rect = [r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top];
            }
            catch { }
            var key = rect is null ? "-" : string.Join(",", rect);
            if (key == lastForeground) return;
            lastForeground = key;
            Emit(new { t = "foreground", rect });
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

    /// <summary>
    /// 0.3.0-beta.2 · While NexDock steps behind the active window, a 2 px strip along its screen edge brings it back:
    /// resting the pointer there ~300 ms emits <c>reveal</c>. While revealed, the pointer is followed (only then,
    /// 150 ms) and leaving NexDock for ~450 ms emits <c>reveal:false</c>. The strip never takes the focus.
    /// </summary>
    internal static class Edge
    {
        sealed class Strip : Form
        {
            public Strip()
            {
                ShowInTaskbar = false; FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual;
                BackColor = System.Drawing.Color.Black; Opacity = 0.01; // fully transparent windows get no mouse input
                TopMost = true;
            }
            protected override bool ShowWithoutActivation => true;
            protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x80 /* TOOLWINDOW */ | 0x08000000 /* NOACTIVATE */ | 0x08 /* TOPMOST */; return p; } }
        }
        static Strip? strip;
        static System.Windows.Forms.Timer? dwell, follow;
        static Rectangle dock;
        static bool revealed;
        static int outside, dwellTicks;

        public static void Apply(JsonObject c)
        {
            if ((bool?)c["enabled"] != true || c["strip"] is not JsonArray s || s.Count != 4 || c["dock"] is not JsonArray d || d.Count != 4)
            {
                strip?.Hide();
                dwell?.Stop();
                dwellTicks = 0;
                if (!revealed) follow?.Stop();
                return;
            }
            dock = new Rectangle((int)d[0]!, (int)d[1]!, (int)d[2]!, (int)d[3]!);
            if (strip is null)
            {
                strip = new Strip();
                // The pointer is read every 100 ms while the strip is shown (a near-transparent window does not get
                // MouseEnter reliably): 3 consecutive readings on the strip (~300 ms of rest) reveal the bar.
                dwell = new System.Windows.Forms.Timer { Interval = 100 };
                dwell.Tick += (_, _) =>
                {
                    if (revealed || !strip!.Visible) { dwellTicks = 0; return; }
                    dwellTicks = strip.Bounds.Contains(Cursor.Position) ? dwellTicks + 1 : 0;
                    if (dwellTicks >= 3) { dwellTicks = 0; Reveal(true); }
                };
                follow = new System.Windows.Forms.Timer { Interval = 150 };
                follow.Tick += (_, _) =>
                {
                    var near = Rectangle.Inflate(dock, 12, 12).Contains(Cursor.Position) || (strip!.Visible && strip.Bounds.Contains(Cursor.Position));
                    outside = near ? 0 : outside + 1;
                    if (outside >= 3) Reveal(false);
                };
            }
            strip.Bounds = new Rectangle((int)s[0]!, (int)s[1]!, Math.Max(2, (int)s[2]!), Math.Max(2, (int)s[3]!));
            if (!strip.Visible) strip.Show();
            dwell!.Start();
            Native.SetWindowPos(strip.Handle, new IntPtr(-1) /* HWND_TOPMOST */, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 /* NOSIZE|NOMOVE|NOACTIVATE */);
        }

        static void Reveal(bool value)
        {
            if (revealed == value) return;
            revealed = value;
            outside = 0;
            if (value) follow?.Start(); else follow?.Stop();
            Emit(new { t = "reveal", value });
        }

        /// <summary>The host ended the reveal itself (another window became active).</summary>
        public static void Reset() { if (revealed) { revealed = false; follow?.Stop(); } }
    }
}

/// <summary>Windows media sessions (GSMTC). Only metadata the session exposes; controls follow its capabilities.</summary>
static class Media
{
    static GlobalSystemMediaTransportControlsSessionManager? manager;
    static GlobalSystemMediaTransportControlsSession? session;
    static string? artKey;
    static string last = "";
    static readonly SemaphoreSlim Reading = new(1, 1);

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
                if (session != null)
                {
                    session.MediaPropertiesChanged -= OnProperties;
                    session.PlaybackInfoChanged -= OnPlayback;
                    session.TimelinePropertiesChanged -= OnTimeline;
                }
                session = next;
                if (session != null)
                {
                    session.MediaPropertiesChanged += OnProperties;
                    session.PlaybackInfoChanged += OnPlayback;
                    session.TimelinePropertiesChanged += OnTimeline;
                }
            }
            await Publish();
            if (session is { } current) Timeline(current);
        }
        catch (Exception e) { TaskbarAgent.Fail("media-attach", e); }
    }

    static void OnProperties(GlobalSystemMediaTransportControlsSession s, MediaPropertiesChangedEventArgs e) => _ = Publish();
    static void OnPlayback(GlobalSystemMediaTransportControlsSession s, PlaybackInfoChangedEventArgs e) { _ = Publish(); Timeline(s); }
    static void OnTimeline(GlobalSystemMediaTransportControlsSession s, TimelinePropertiesChangedEventArgs e) => Timeline(s);

    public static void Republish() { last = ""; lastTimeline = ""; artKey = null; _ = Publish(); if (session is { } s) Timeline(s); }

    /// <summary>Title, artist, album and length (s) of the song on screen, for the lyrics; null without a session.</summary>
    public static async Task<(string title, string artist, string album, double length)?> Current()
    {
        var s = session;
        if (s is null) return null;
        var props = await s.TryGetMediaPropertiesAsync();
        var t = s.GetTimelineProperties();
        return (props.Title ?? "", props.Artist ?? "", props.AlbumTitle ?? "", Math.Max(0, (t.EndTime - t.StartTime).TotalSeconds));
    }

    static string lastTimeline = "";
    /// <summary>
    /// reproductor-v4 · where the song is (s), how long it is and when Windows last said so (Unix ms), plus the speed.
    /// Players only report it now and then (on play, pause and seek): the widget moves the position on by itself.
    /// </summary>
    static void Timeline(GlobalSystemMediaTransportControlsSession s)
    {
        try
        {
            var t = s.GetTimelineProperties();
            var info = s.GetPlaybackInfo();
            var message = new
            {
                t = "timeline",
                position = Math.Round((t.Position - t.StartTime).TotalSeconds, 3),
                length = Math.Round((t.EndTime - t.StartTime).TotalSeconds, 3),
                at = t.LastUpdatedTime.ToUnixTimeMilliseconds(),
                rate = info.PlaybackRate ?? 1.0,
                playing = info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing,
            };
            var text = JsonSerializer.Serialize(message);
            if (text == lastTimeline) return;
            lastTimeline = text;
            TaskbarAgent.Emit(message);
        }
        catch (Exception e) { TaskbarAgent.Fail("media-timeline", e); }
    }

    /// <summary>
    /// The cover is known by its own bytes, not by the title: players change the title first and the image a moment
    /// later, so naming it after the song kept the cover of the previous one. Readings run one at a time, in order.
    /// </summary>
    static async Task<(string key, byte[] bytes)?> ReadCover(GlobalSystemMediaTransportControlsSessionMediaProperties props)
    {
        if (props.Thumbnail is null) return null;
        try
        {
            using var stream = (await props.Thumbnail.OpenReadAsync()).AsStreamForRead();
            using var buffer = new MemoryStream();
            await stream.CopyToAsync(buffer);
            if (buffer.Length is 0 or >= 8_000_000) return null;
            var bytes = buffer.ToArray();
            return (Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes), 0, 8), bytes);
        }
        catch (Exception e) { TaskbarAgent.Fail("media-art", e); return null; } // the song is shown without it
    }

    static async Task Publish()
    {
        await Reading.WaitAsync();
        try
        {
            var s = session;
            if (s is null)
            {
                artKey = null;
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
            var cover = await ReadCover(props);
            if (cover is null) artKey = null;
            else if (cover.Value.key != artKey)
            {
                string? data = null;
                try { using var source = new MemoryStream(cover.Value.bytes); data = TaskbarAgent.Cover(source); }
                catch (Exception e) { TaskbarAgent.Fail("media-art", e); }
                artKey = data is null ? null : cover.Value.key;
                if (data != null) TaskbarAgent.Emit(new { t = "art", key = artKey, data }); // before the song that uses it
            }
            Send(new
            {
                t = "media", state = "session", status, title = props.Title, artist = props.Artist, album = props.AlbumTitle,
                source = Source(s.SourceAppUserModelId),
                can = new { play = c.IsPlayEnabled, pause = c.IsPauseEnabled, toggle = c.IsPlayPauseToggleEnabled, next = c.IsNextEnabled, previous = c.IsPreviousEnabled },
                art = artKey,
            });
        }
        catch (Exception e) { TaskbarAgent.Fail("media-read", e); }
        finally { Reading.Release(); }
    }

    /// <summary>Program of the session on screen (as Windows names it, e.g. «Spotify» or «msedge»), for the level meter.</summary>
    public static string? SourceApp => session is { } s ? Source(s.SourceAppUserModelId) : null;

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

/// <summary>
/// What Windows reports about the battery (GetSystemPowerStatus). "none": Windows says there is no system battery
/// (a desktop PC); "unknown": Windows cannot tell; "present": a battery with a real percentage; "error": the query
/// itself failed. A desktop is never inferred from the chassis type, only from what Windows reports.
/// </summary>
static class Battery
{
    public static object Failed => new { state = "error", present = false, plugged = (bool?)null, charging = false, percent = (int?)null, error = true };

    public static object Classify(PowerLineStatus line, BatteryChargeStatus status, float life)
    {
        bool? plugged = line switch { PowerLineStatus.Online => true, PowerLineStatus.Offline => false, _ => null };
        if ((status & BatteryChargeStatus.NoSystemBattery) != 0)
            return new { state = "none", present = false, plugged, charging = false, percent = (int?)null };
        // 255 (shown as 2.55) means "unknown percentage"; Unknown status with no usable percentage is not a battery we can describe.
        bool usable = life is >= 0f and <= 1f;
        if (status == BatteryChargeStatus.Unknown || !usable)
            return new { state = "unknown", present = false, plugged, charging = false, percent = (int?)null };
        return new { state = "present", present = true, plugged, charging = (status & BatteryChargeStatus.Charging) != 0, percent = (int?)Math.Round(life * 100) };
    }
}

/// <summary>Use of the processor and memory for the optional widget. Nothing runs while the widget is off.</summary>
static class Usage
{
    static System.Windows.Forms.Timer? timer;
    static ulong idle, total;
    static string last = "";

    public static void Run(bool on)
    {
        if (!on) { timer?.Stop(); return; }
        if (timer is null)
        {
            timer = new System.Windows.Forms.Timer { Interval = 2000 };
            timer.Tick += (_, _) => Publish();
        }
        last = "";
        Publish();
        timer.Start();
    }

    static void Publish()
    {
        if (!Native.GetSystemTimes(out var i, out var k, out var u)) return;
        var (wasIdle, wasTotal) = (idle, total);
        idle = (ulong)i; total = (ulong)k + (ulong)u; // kernel time includes the idle time
        var memory = new Native.MemoryStatus { Length = (uint)Marshal.SizeOf<Native.MemoryStatus>() };
        if (wasTotal == 0 || total <= wasTotal || !Native.GlobalMemoryStatusEx(ref memory)) return;
        var cpu = (int)Math.Round(100.0 * (1 - (double)(idle - wasIdle) / (total - wasTotal)));
        var message = new { t = "stats", cpu = Math.Clamp(cpu, 0, 100), memory = (int)memory.Load, usedGb = Math.Round((memory.Total - memory.Available) / 1073741824.0, 1), totalGb = Math.Round(memory.Total / 1073741824.0, 1) };
        var text = JsonSerializer.Serialize(message);
        if (text == last) return;
        last = text;
        TaskbarAgent.Emit(message);
    }
}

/// <summary>
/// 0.3.0-beta.3 · Loudness of what is playing, for the waves of NexDock: the peak meter Windows already keeps for each
/// audio session (the one the volume mixer shows), read about 30 times a second only while the bar asks for it. The
/// session of the program that owns the media session is preferred; if it cannot be matched, the meter of the default
/// output device is used. Approved 2026-12-12 (reproductor-v3): the same readings also carry three bands (bass, mids,
/// highs) from <see cref="Spectrum"/>, which listens to the mix in memory. Nothing is recorded, stored or sent: only
/// four numbers between 0 and 1 leave this process.
/// </summary>
static class Levels
{
    static System.Windows.Forms.Timer? timer;
    static Audio.IAudioMeterInformation? meter;
    static long boundAt;
    static string? boundFor;
    static int quiet;

    public static void Run(bool on)
    {
        if (!on) { timer?.Stop(); meter = null; Spectrum.Stop(); return; }
        if (timer is { Enabled: true }) return; // already measuring (the bar asks again when no reading arrives)
        Spectrum.Start();
        if (timer is null)
        {
            timer = new System.Windows.Forms.Timer { Interval = 33 };
            timer.Tick += (_, _) => Tick();
        }
        boundAt = 0;
        timer.Start();
    }

    static void Tick()
    {
        var app = Media.SourceApp;
        if (meter is null || app != boundFor || Environment.TickCount64 - boundAt > 4000) Bind(app);
        float peak = 0;
        try { if (meter != null && meter.GetPeakValue(out peak) != 0) peak = 0; }
        catch (Exception e) { TaskbarAgent.Fail("levels", e); meter = null; }
        // Silence is sent a few times and then no more, so a paused song costs nothing on the way.
        quiet = peak < 0.002f ? quiet + 1 : 0;
        if (quiet > 6) return;
        var bands = Spectrum.Read();
        if (bands is { } b)
            TaskbarAgent.Emit(new { t = "levels", peak = Math.Round(Math.Clamp(peak, 0f, 1f), 3), bass = Math.Round(b.Bass, 3), mid = Math.Round(b.Mid, 3), high = Math.Round(b.High, 3) });
        else
            TaskbarAgent.Emit(new { t = "levels", peak = Math.Round(Math.Clamp(peak, 0f, 1f), 3) });
    }

    static void Bind(string? app)
    {
        boundAt = Environment.TickCount64;
        boundFor = app;
        meter = null;
        try
        {
            var enumerator = (Audio.IMMDeviceEnumerator)new Audio.MMDeviceEnumerator();
            if (enumerator.GetDefaultAudioEndpoint(0 /* render */, 1 /* multimedia */, out var device) != 0 || device is null) return;
            if (app != null)
            {
                var iid = typeof(Audio.IAudioSessionManager2).GUID;
                device.Activate(ref iid, 1 /* INPROC */, IntPtr.Zero, out var obj);
                var sessions = (Audio.IAudioSessionManager2)obj;
                if (sessions.GetSessionEnumerator(out var list) == 0 && list.GetCount(out var count) == 0)
                {
                    Audio.IAudioMeterInformation? fallback = null;
                    for (var i = 0; i < count && meter is null; i++)
                    {
                        if (list.GetSession(i, out var control) != 0 || control is null) continue;
                        if (control.GetProcessId(out var pid) != 0 || pid == 0) continue;
                        string name;
                        try { using var p = Process.GetProcessById((int)pid); name = p.ProcessName; } catch { continue; }
                        if (!name.Equals(app, StringComparison.OrdinalIgnoreCase) && !name.StartsWith(app, StringComparison.OrdinalIgnoreCase)) continue;
                        var m = (Audio.IAudioMeterInformation)control;
                        if (control.GetState(out var state) == 0 && state == 1 /* active */) meter = m; else fallback ??= m;
                    }
                    meter ??= fallback;
                }
            }
            if (meter is null)
            {
                var iid = typeof(Audio.IAudioMeterInformation).GUID;
                device.Activate(ref iid, 1 /* INPROC */, IntPtr.Zero, out var obj);
                meter = (Audio.IAudioMeterInformation)obj;
            }
        }
        catch (Exception e) { TaskbarAgent.Fail("levels-bind", e); meter = null; }
        Console.Error.WriteLine($"{DateTimeOffset.UtcNow:O} levels {(meter is null ? "none" : boundFor is null ? "device" : "bound")} {boundFor}");
    }
}

/// <summary>
/// Approved 2026-12-12 (docs/reports/mockups-reproductor/reproductor-v3.html, ADR-028): bass, mids and highs of what
/// sounds, so the waves of NexDock follow the song (big waves on the bass, ripples on the highs). The mix of the default
/// output device is read with WASAPI loopback on a background thread into a short ring (about 40 ms, in memory) and an
/// FFT of the last 2048 samples gives three bands. Nothing is written, kept or sent: the samples are overwritten as
/// they come, and only three numbers between 0 and 1 leave <see cref="Read"/>. It runs only while the bar asks for
/// levels (a song plays); any failure leaves the bands out and the waves use the peak meter as before.
/// </summary>
static class Spectrum
{
    const int N = 2048;
    static readonly object Gate = new();
    static readonly float[] ring = new float[N];
    static int head;
    static long lastAt;
    static Thread? thread;
    static volatile bool running;
    static int rate = 48000;
    static readonly float[] re = new float[N], im = new float[N], window = MakeWindow();

    public readonly record struct Bands(double Bass, double Mid, double High);

    static float[] MakeWindow()
    {
        var w = new float[N];
        for (var i = 0; i < N; i++) w[i] = (float)(0.5 - 0.5 * Math.Cos(2 * Math.PI * i / (N - 1)));
        return w;
    }

    public static void Start()
    {
        if (running) return;
        running = true;
        if (thread is { IsAlive: true }) return; // still winding down from a stop: it simply keeps listening
        thread = new Thread(Capture) { IsBackground = true, Name = "nexdock-spectrum" };
        thread.SetApartmentState(ApartmentState.MTA);
        thread.Start();
    }

    public static void Stop()
    {
        running = false;
        lock (Gate) { Array.Clear(ring); lastAt = 0; }
    }

    /// <summary>Bands of the last ~43 ms, or null when nothing was heard lately (silence, no device, failure).</summary>
    public static Bands? Read()
    {
        int sr;
        lock (Gate)
        {
            if (lastAt == 0 || Environment.TickCount64 - lastAt > 250) return null;
            for (var i = 0; i < N; i++) { re[i] = ring[(head + i) % N] * window[i]; im[i] = 0; }
            sr = rate;
        }
        Fft(re, im);
        double Band(double lo, double hi)
        {
            int a = Math.Max(1, (int)(lo * N / sr)), z = Math.Min(N / 2 - 1, (int)Math.Ceiling(hi * N / sr));
            double sum = 0;
            for (var k = a; k <= z; k++) sum += Math.Sqrt(re[k] * re[k] + im[k] * im[k]);
            return sum / Math.Max(1, z - a + 1);
        }
        // Magnitudes of a full-scale sine are ~N/4 after the Hann window: scale to 0..1 with a soft curve.
        static double Scale(double m) => Math.Clamp(Math.Sqrt(m / (N / 4.0)) * 1.6, 0, 1);
        return new Bands(Scale(Band(30, 150)), Scale(Band(150, 2000)), Scale(Band(4000, 12000) * 3));
    }

    static void Capture()
    {
        while (running)
        {
            try { Listen(); }
            catch (Exception e) { TaskbarAgent.Fail("spectrum", e); }
            // A changed or lost device: try again a little later (the host stops asking when the song stops).
            for (var i = 0; i < 20 && running; i++) Thread.Sleep(100);
        }
    }

    static void Listen()
    {
        var enumerator = (Audio.IMMDeviceEnumerator)new Audio.MMDeviceEnumerator();
        if (enumerator.GetDefaultAudioEndpoint(0 /* render */, 1 /* multimedia */, out var device) != 0 || device is null) return;
        var iid = typeof(Audio.IAudioClient).GUID;
        device.Activate(ref iid, 1 /* INPROC */, IntPtr.Zero, out var obj);
        var client = (Audio.IAudioClient)obj;
        Marshal.ThrowExceptionForHR(client.GetMixFormat(out var format));
        try
        {
            var tag = (ushort)Marshal.ReadInt16(format, 0);
            int channels = Marshal.ReadInt16(format, 2), sampleRate = Marshal.ReadInt32(format, 4), bits = Marshal.ReadInt16(format, 14);
            var isFloat = tag == 3 || tag == 0xFFFE && Marshal.PtrToStructure<Guid>(format + 24) == new Guid("00000003-0000-0010-8000-00aa00389b71");
            var isPcm16 = !isFloat && bits == 16 && (tag == 1 || tag == 0xFFFE);
            if (!(isFloat && bits == 32) && !isPcm16 || channels < 1) return;
            lock (Gate) rate = sampleRate;
            // Shared mode, loopback of the mix, a 100 ms buffer.
            Marshal.ThrowExceptionForHR(client.Initialize(0, 0x00020000 /* LOOPBACK */, 1_000_000, 0, format, IntPtr.Zero));
            var cid = typeof(Audio.IAudioCaptureClient).GUID;
            Marshal.ThrowExceptionForHR(client.GetService(ref cid, out var cobj));
            var capture = (Audio.IAudioCaptureClient)cobj;
            Marshal.ThrowExceptionForHR(client.Start());
            try
            {
                while (running)
                {
                    Thread.Sleep(15);
                    while (running)
                    {
                        Marshal.ThrowExceptionForHR(capture.GetNextPacketSize(out var size));
                        if (size == 0) break;
                        Marshal.ThrowExceptionForHR(capture.GetBuffer(out var data, out var frames, out var flags, out _, out _));
                        lock (Gate)
                        {
                            var silent = (flags & 0x2) != 0;
                            for (var f = 0; f < frames; f++)
                            {
                                float v = 0;
                                if (!silent)
                                {
                                    for (var c = 0; c < channels; c++)
                                    {
                                        var at = (f * channels + c) * (isFloat ? 4 : 2);
                                        v += isFloat ? BitConverter.Int32BitsToSingle(Marshal.ReadInt32(data, at)) : Marshal.ReadInt16(data, at) / 32768f;
                                    }
                                    v /= channels;
                                }
                                ring[head] = v;
                                head = (head + 1) % N;
                            }
                            if (frames > 0) lastAt = Environment.TickCount64;
                        }
                        capture.ReleaseBuffer(frames);
                    }
                }
            }
            finally { client.Stop(); }
        }
        finally { Marshal.FreeCoTaskMem(format); }
    }

    /// <summary>In-place radix-2 FFT.</summary>
    static void Fft(float[] x, float[] y)
    {
        int n = x.Length;
        for (int i = 1, j = 0; i < n; i++)
        {
            int bit = n >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) { (x[i], x[j]) = (x[j], x[i]); (y[i], y[j]) = (y[j], y[i]); }
        }
        for (var len = 2; len <= n; len <<= 1)
        {
            var ang = -2 * Math.PI / len;
            float wr = (float)Math.Cos(ang), wi = (float)Math.Sin(ang);
            for (var i = 0; i < n; i += len)
            {
                float cr = 1, ci = 0;
                for (var k = 0; k < len / 2; k++)
                {
                    int a = i + k, b = a + len / 2;
                    float tr = x[b] * cr - y[b] * ci, ti = x[b] * ci + y[b] * cr;
                    x[b] = x[a] - tr; y[b] = y[a] - ti; x[a] += tr; y[a] += ti;
                    var nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
                }
            }
        }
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
            battery = Battery.Classify(p.PowerLineStatus, p.BatteryChargeStatus, p.BatteryLifePercent);
        }
        catch (Exception e) { TaskbarAgent.Fail("power", e); battery = Battery.Failed; }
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
                TaskbarAgent.FullScreen.Check(IntPtr.Zero); // same rule as every other full-screen change (with its monitor)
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

    [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioClient
    {
        [PreserveSig] int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint frames);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr handle);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out IntPtr data, out int frames, out int flags, out ulong devicePosition, out ulong qpcPosition);
        [PreserveSig] int ReleaseBuffer(int frames);
        [PreserveSig] int GetNextPacketSize(out int frames);
    }

    [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioMeterInformation
    {
        [PreserveSig] int GetPeakValue(out float peak);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionManager2
    {
        [PreserveSig] int GetAudioSessionControl(IntPtr session, int flags, out IntPtr control);
        [PreserveSig] int GetSimpleAudioVolume(IntPtr session, int flags, out IntPtr volume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionEnumerator
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, out IAudioSessionControl2 session);
    }

    /// <summary>IAudioSessionControl followed by IAudioSessionControl2, in vtable order; only the state and the process are read.</summary>
    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionControl2
    {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName(out IntPtr name);
        [PreserveSig] int SetDisplayName(IntPtr name, IntPtr context);
        [PreserveSig] int GetIconPath(out IntPtr path);
        [PreserveSig] int SetIconPath(IntPtr path, IntPtr context);
        [PreserveSig] int GetGroupingParam(out Guid grouping);
        [PreserveSig] int SetGroupingParam(IntPtr grouping, IntPtr context);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr client);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr client);
        [PreserveSig] int GetSessionIdentifier(out IntPtr id);
        [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
        [PreserveSig] int GetProcessId(out uint pid);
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

    /// <summary>Presses the keys in order and releases them in the opposite one.</summary>
    public static void KeyTap(params ushort[] keys)
    {
        var inputs = keys.Select(vk => new Input { type = 1, ki = new KeyboardInput { wVk = vk } })
            .Concat(keys.Reverse().Select(vk => new Input { type = 1, ki = new KeyboardInput { wVk = vk, dwFlags = 2 } })).ToArray();
        SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<Input>());
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MemoryStatus { public uint Length, Load; public ulong Total, Available, PageTotal, PageAvailable, VirtualTotal, VirtualAvailable, Extended; }
    [DllImport("kernel32")] public static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [DllImport("kernel32")] public static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);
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
    [DllImport("dwmapi")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out Rect value, int size);
    [DllImport("user32")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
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
        // 0.3.0-beta.2 · «--chat»: maximized, with a message field and a send button along the bottom edge, like a
        // chat application (the NexDock Companion test: those controls must not end up under the bar).
        if (args.Contains("--chat"))
        {
            var bar = new Panel { Dock = DockStyle.Bottom, Height = 56, Padding = new Padding(12, 10, 12, 10), BackColor = Color.FromArgb(240, 242, 245) };
            var send = new Button { Text = "Enviar", Dock = DockStyle.Right, Width = 96, Name = "nx-test-send", AccessibleName = "Enviar" };
            var field = new TextBox { Dock = DockStyle.Fill, Font = new Font("Segoe UI", 12), Name = "nx-test-field", AccessibleName = "Campo de mensaje", PlaceholderText = "Escribe un mensaje" };
            bar.Controls.Add(field);
            bar.Controls.Add(send);
            form.Controls.Add(bar);
            form.WindowState = FormWindowState.Maximized;
        }
        Windows.Media.Playback.MediaPlayer? player = null;
        if (args.Contains("--media"))
        {
            player = new Windows.Media.Playback.MediaPlayer();
            player.CommandManager.IsEnabled = false;
            var smtc = player.SystemMediaTransportControls;
            smtc.IsEnabled = smtc.IsPlayEnabled = smtc.IsPauseEnabled = smtc.IsNextEnabled = smtc.IsPreviousEnabled = true;
            var track = 1;
            // «--covers»: song 1 and 2 have their own cover, 3 a white one with a very long title, 4 has none and no "next".
            var covers = args.Contains("--covers");
            void Show()
            {
                var d = smtc.DisplayUpdater;
                d.ClearAll();
                d.Type = Windows.Media.MediaPlaybackType.Music;
                d.MusicProperties.Title = covers && track == 3 ? "Título de demostración muy largo para comprobar que no se corta ningún control · DEMO" : $"Pista de demostración {track} · DEMO";
                d.MusicProperties.Artist = "NexSpace (sesión de prueba)";
                if (covers && track < 4) d.Thumbnail = DemoCover(track);
                smtc.IsNextEnabled = !covers || track < 4;
                d.Update();
                // As real players do: the title first, the image a moment later.
                if (covers && track == 2) { d.Thumbnail = DemoCover(1); d.Update(); Task.Delay(700).ContinueWith(_ => { if (track == 2) { d.Thumbnail = DemoCover(2); d.Update(); } }); }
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

    /// <summary>Invented cover, drawn here and kept in memory: 1 sunset, 2 green waves, 3 plain white (worst case for light text).</summary>
    static Windows.Storage.Streams.RandomAccessStreamReference DemoCover(int track)
    {
        using var b = new Bitmap(600, 600);
        using (var g = Graphics.FromImage(b))
        {
            var (top, bottom) = track switch { 1 => (Color.FromArgb(76, 38, 130), Color.FromArgb(255, 140, 92)), 2 => (Color.FromArgb(4, 60, 64), Color.FromArgb(96, 214, 150)), _ => (Color.White, Color.White) };
            using var sky = new LinearGradientBrush(new Rectangle(0, 0, 600, 600), top, bottom, 90f);
            g.FillRectangle(sky, 0, 0, 600, 600);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            if (track == 1) { g.FillEllipse(Brushes.PapayaWhip, 250, 270, 110, 110); g.FillPolygon(new SolidBrush(Color.FromArgb(46, 22, 78)), new Point[] { new(0, 600), new(0, 430), new(170, 330), new(330, 440), new(470, 350), new(600, 420), new(600, 600) }); }
            if (track == 2) for (var i = 0; i < 6; i++) g.DrawBezier(new Pen(Color.FromArgb(120, 220, 255, 235), 14), 0, 120 + i * 80, 200, i * 80, 400, 260 + i * 80, 600, 120 + i * 80);
        }
        using var memory = new MemoryStream();
        b.Save(memory, ImageFormat.Png);
        // Other processes read it: it has to be a system stream, not a .NET one.
        var stream = new Windows.Storage.Streams.InMemoryRandomAccessStream();
        using (var output = stream.GetOutputStreamAt(0))
        using (var writer = new Windows.Storage.Streams.DataWriter(output))
        {
            writer.WriteBytes(memory.ToArray());
            writer.StoreAsync().AsTask().GetAwaiter().GetResult();
            writer.DetachStream();
        }
        return Windows.Storage.Streams.RandomAccessStreamReference.CreateFromStream(stream);
    }
}

/// <summary>
/// reproductor-v4 (approved 2026-12-13) · Synced lyrics of the song on screen. First a folder of .lrc files the user
/// chose (read only; nothing is written, moved or copied). Then, only if the user turned on «También en línea»,
/// LRCLIB (https://lrclib.net): title, artist, album and length of the song are sent, nothing else. Results are kept
/// in memory for this session only. Lyrics are never written to a log.
/// </summary>
static class Lyrics
{
    static readonly Dictionary<string, object> Cache = new();
    static readonly SemaphoreSlim One = new(1, 1);
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(6) };
    static int ticket;

    static Lyrics() => Http.DefaultRequestHeaders.UserAgent.ParseAdd("NexSpace/0.3 (lyrics opt-in)");

    public static void Request(string? folder, bool web) => _ = Find(folder, web, Interlocked.Increment(ref ticket));

    static async Task Find(string? folder, bool web, int mine)
    {
        await One.WaitAsync();
        try
        {
            if (mine != ticket) return; // a newer song already asked
            var song = await Media.Current();
            if (song is null) { TaskbarAgent.Emit(new { t = "lyrics", key = "", state = "none" }); return; }
            var (title, artist, album, length) = song.Value;
            var key = title + "\u0001" + artist;
            var cacheKey = key + "\u0001" + (folder ?? "") + "\u0001" + web;
            if (!Cache.TryGetValue(cacheKey, out var found))
            {
                found = FromFolder(folder, title, artist) ?? (web ? await FromWeb(title, artist, album, length) : null) ?? new { state = "none" };
                if (Cache.Count > 64) Cache.Clear();
                if (!JsonSerializer.Serialize(found).Contains("\"state\":\"error\"")) Cache[cacheKey] = found; // a failed lookup is retried later
            }
            TaskbarAgent.Emit(Merge(new { t = "lyrics", key }, found));
        }
        catch (Exception e) { TaskbarAgent.Fail("lyrics", e); }
        finally { One.Release(); }
    }

    static JsonObject Merge(object head, object body)
    {
        var a = JsonSerializer.SerializeToNode(head)!.AsObject();
        foreach (var (k, v) in JsonSerializer.SerializeToNode(body)!.AsObject()) a[k] = v?.DeepClone();
        return a;
    }

    static string Clean(string s) => new string(s.Where(ch => !Path.GetInvalidFileNameChars().Contains(ch)).ToArray()).Trim().ToLowerInvariant();

    static object? FromFolder(string? folder, string title, string artist)
    {
        if (string.IsNullOrWhiteSpace(folder) || !Path.IsPathFullyQualified(folder) || !Directory.Exists(folder) || title.Length == 0) return null;
        var t = Clean(title);
        var a = Clean(artist);
        var wanted = new[] { $"{a} - {t}", $"{t} - {a}", t };
        try
        {
            string? best = null;
            var rank = int.MaxValue;
            var seen = 0;
            foreach (var file in Directory.EnumerateFiles(folder, "*.lrc", new EnumerationOptions { RecurseSubdirectories = true, MaxRecursionDepth = 2, IgnoreInaccessible = true }))
            {
                if (++seen > 5000) break;
                var name = Path.GetFileNameWithoutExtension(file).Trim().ToLowerInvariant();
                var i = Array.IndexOf(wanted, name);
                if (i >= 0 && i < rank) { rank = i; best = file; if (i == 0) break; }
            }
            if (best is null || new FileInfo(best).Length > 512 * 1024) return null;
            var lines = Parse(File.ReadAllText(best));
            return lines.Count == 0 ? null : new { state = "synced", source = "lrc", lines };
        }
        catch (Exception e) { TaskbarAgent.Fail("lyrics-folder", e); return null; }
    }

    static async Task<object?> FromWeb(string title, string artist, string album, double length)
    {
        if (title.Length == 0 || artist.Length == 0) return null;
        try
        {
            var q = $"track_name={Uri.EscapeDataString(title)}&artist_name={Uri.EscapeDataString(artist)}";
            var url = $"https://lrclib.net/api/get?{q}" + (album.Length > 0 ? $"&album_name={Uri.EscapeDataString(album)}" : "") + (length > 0 ? $"&duration={Math.Round(length)}" : "");
            using var res = await Http.GetAsync(url);
            JsonNode? hit = null;
            if (res.IsSuccessStatusCode) hit = JsonNode.Parse(await res.Content.ReadAsStringAsync());
            else if ((int)res.StatusCode == 404)
            {
                using var search = await Http.GetAsync($"https://lrclib.net/api/search?{q}");
                if (search.IsSuccessStatusCode && JsonNode.Parse(await search.Content.ReadAsStringAsync()) is JsonArray list)
                    hit = list.FirstOrDefault(x => x?["syncedLyrics"] is JsonValue) ?? list.FirstOrDefault();
            }
            else return new { state = "error", source = "lrclib" };
            if (hit is null) return null;
            if (hit["instrumental"]?.GetValue<bool>() == true) return new { state = "instrumental", source = "lrclib" };
            if (hit["syncedLyrics"]?.GetValue<string>() is { } synced && Parse(synced) is { Count: > 0 } lines) return new { state = "synced", source = "lrclib", lines };
            if (hit["plainLyrics"]?.GetValue<string>() is { } plain && plain.Trim().Length > 0)
                return new { state = "plain", source = "lrclib", text = plain.Length > 20000 ? plain[..20000] : plain };
            return null;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return new { state = "error", source = "lrclib" }; }
    }

    /// <summary>[mm:ss.xx]line → (seconds, text), in time order. Tags like [ar:…] and the enhanced word stamps are dropped.</summary>
    public static List<object[]> Parse(string text)
    {
        var stamp = new System.Text.RegularExpressions.Regex(@"\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]");
        var words = new System.Text.RegularExpressions.Regex(@"<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>");
        var lines = new List<(double t, string x)>();
        foreach (var raw in text.Split('\n'))
        {
            var row = raw.TrimEnd('\r');
            var marks = stamp.Matches(row);
            if (marks.Count == 0) continue;
            var x = words.Replace(row[(marks[^1].Index + marks[^1].Length)..], "").Trim();
            if (x.Length > 300) x = x[..300];
            foreach (System.Text.RegularExpressions.Match m in marks)
                if (double.TryParse(m.Groups[2].Value.Replace(':', '.'), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var sec))
                    lines.Add((int.Parse(m.Groups[1].Value) * 60 + sec, x));
            if (lines.Count > 2000) break;
        }
        return lines.OrderBy(l => l.t).Select(l => new object[] { Math.Round(l.t, 2), l.x }).ToList();
    }
}
