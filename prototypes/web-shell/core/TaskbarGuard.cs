using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

/// <summary>
/// Practice of the taskbar replacement (the real one stays blocked). It proves, with a window of its own, the recovery
/// that hiding the Windows taskbar would need: what it hid comes back when NexSpace closes, fails or stops answering,
/// with the emergency shortcut, on request and after a time limit. <b>It never looks for, hides or changes the Windows
/// taskbar, Explorer or any setting.</b>
///
/// Separate process: NexSpace sends a "beat" line every second from its window thread and closing stdin means it is
/// gone. The journal names what is hidden while it is hidden; finding one at startup means both processes died.
/// Output (stdout, JSON lines): hidden {hotkey}, restored {reason}, refused {reason}.
/// </summary>
static class TaskbarGuard
{
    static readonly TimeSpan Limit = TimeSpan.FromSeconds(30), Silence = TimeSpan.FromSeconds(5), Farewell = TimeSpan.FromSeconds(4);
    const int HotkeyId = 0x4E58, WM_HOTKEY = 0x312;

    [DllImport("user32")] static extern bool RegisterHotKey(IntPtr hwnd, int id, uint modifiers, uint key);
    [DllImport("user32")] static extern bool UnregisterHotKey(IntPtr hwnd, int id);

    /// <summary>Why the hidden bar must come back now, if it must. Pure: the only rule of the guard.</summary>
    internal static string? Due(bool hostGone, TimeSpan sinceBeat, TimeSpan hidden) =>
        hostGone ? "host" : sinceBeat > Silence ? "silence" : hidden > Limit ? "limit" : null;

    /// <summary>Stand-in for the Windows taskbar: a labelled window that this process owns.</summary>
    sealed class PracticeBar : Form
    {
        readonly Label text = new() { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, ForeColor = Color.White, Font = new Font("Segoe UI", 11) };
        public event Action? Emergency;
        public PracticeBar()
        {
            Text = "Barra de práctica de NexSpace";
            AccessibleName = Text;
            ShowInTaskbar = false;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(32, 40, 56);
            var area = Screen.PrimaryScreen!.WorkingArea;
            Bounds = new Rectangle(area.Left + area.Width / 2 - 310, area.Top + area.Height / 3, 620, 56);
            Controls.Add(text);
            TopMost = true;
        }
        protected override bool ShowWithoutActivation => true;
        protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x80 /* TOOLWINDOW */ | 0x08000000 /* NOACTIVATE */ | 0x08 /* TOPMOST */; return p; } }
        public void Say(string message) => text.Text = message;
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_HOTKEY && m.WParam == (IntPtr)HotkeyId) Emergency?.Invoke();
            base.WndProc(ref m);
        }
    }

    static void Emit(object message)
    {
        try { Console.Out.WriteLine(JsonSerializer.Serialize(message)); Console.Out.Flush(); }
        catch { } // nobody listens any more: restoring matters more than telling
    }

    public static void Run(string journal)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        var gate = new object();
        var beat = DateTime.UtcNow;
        bool hostGone = false, asked = false;
        new Thread(() =>
        {
            try
            {
                while (Console.ReadLine() is { } line)
                {
                    lock (gate) beat = DateTime.UtcNow;
                    if (line == "restore") asked = true;
                }
            }
            catch { }
            hostGone = true;
        }) { IsBackground = true }.Start();

        ApplicationConfiguration.Initialize();
        using var bar = new PracticeBar();
        var handle = bar.Handle;
        // Without the emergency shortcut nothing is hidden: it is the one way back that does not depend on NexSpace.
        if (!RegisterHotKey(handle, HotkeyId, 0x0001 | 0x0002 | 0x0004 | 0x4000 /* ALT | CONTROL | SHIFT | NOREPEAT */, 0x52 /* R */))
        {
            Emit(new { t = "guard", state = "refused", reason = "hotkey" });
            return;
        }
        var started = DateTime.UtcNow;
        DateTime? hiddenAt = null, restoredAt = null;

        void Restore(string reason)
        {
            if (restoredAt is not null) return;
            restoredAt = DateTime.UtcNow;
            bar.Say(reason switch
            {
                "host" => "Barra de práctica restaurada: NexSpace se cerró",
                "silence" => "Barra de práctica restaurada: NexSpace dejó de responder",
                "hotkey" => "Barra de práctica restaurada con Ctrl+Alt+Mayús+R",
                "limit" => "Barra de práctica restaurada: pasaron 30 segundos",
                _ => "Barra de práctica restaurada",
            });
            bar.Show();
            try { File.Delete(journal); } catch { }
            Emit(new { t = "guard", state = "restored", reason });
        }
        bar.Emergency += () => Restore("hotkey");
        bar.Say("Barra de práctica de NexSpace · se ocultará en unos segundos");
        bar.Show();

        using var clock = new System.Windows.Forms.Timer { Interval = 200 };
        clock.Tick += (_, _) =>
        {
            var now = DateTime.UtcNow;
            if (restoredAt is { } done) { if (now - done > Farewell) bar.Close(); return; }
            TimeSpan quiet;
            lock (gate) quiet = now - beat;
            if (hiddenAt is null)
            {
                if (hostGone || asked) { Restore(asked ? "asked" : "host"); return; }
                if (now - started < TimeSpan.FromSeconds(2)) return;
                // The journal goes first: if this process dies in between, the next start still knows.
                try { File.WriteAllText(journal, JsonSerializer.Serialize(new { practice = true, hiddenAt = now })); }
                catch { Emit(new { t = "guard", state = "refused", reason = "journal" }); bar.Close(); return; }
                bar.Hide();
                hiddenAt = now;
                Emit(new { t = "guard", state = "hidden", limit = (int)Limit.TotalSeconds });
                return;
            }
            if (asked) Restore("asked");
            else if (Due(hostGone, quiet, now - hiddenAt.Value) is { } reason) Restore(reason);
        };
        clock.Start();
        bar.FormClosed += (_, _) => Application.ExitThread();
        try { Application.Run(); }
        finally { UnregisterHotKey(handle, HotkeyId); }
    }
}
