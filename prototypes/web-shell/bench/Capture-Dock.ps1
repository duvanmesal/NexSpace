# Captura REAL (pantalla, GDI) de NexDock sobre un fondo propio, claro u oscuro, colocado justo detrás de la barra.
# El fondo tapa lo que hubiera en el escritorio: la captura solo contiene NexDock y ese fondo. No toma el foco.
#   Capture-Dock.ps1 -HostPid <pid del piloto> -Out <png> [-Background claro|oscuro]
param([int]$HostPid, [string]$Out, [ValidateSet('claro', 'oscuro')][string]$Background = 'claro')
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Drawing2D; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Backing : Form {
  public Backing() { ShowInTaskbar = false; FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None; }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x80 | 0x08000000; return p; } }
}
public static class W {
  public delegate bool E(IntPtr h, IntPtr l);
  public struct R { public int L, T, Rt, B; }
  [DllImport("user32")] public static extern bool EnumWindows(E e, IntPtr l);
  [DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr h, out int p);
  [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
  [DllImport("user32")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  public static IntPtr Dock(int pid, out R rect) {
    IntPtr found = IntPtr.Zero; R fr = new R();
    EnumWindows((h, l) => { int p; GetWindowThreadProcessId(h, out p); R r;
      if (p == pid && IsWindowVisible(h) && GetWindowRect(h, out r) && r.Rt - r.L > 240 && r.B - r.T < 140) { found = h; fr = r; } return true; }, IntPtr.Zero);
    rect = fr; return found;
  }
  public static Bitmap Paint(int w, int h, bool light) {
    var b = new Bitmap(w, h); using (var g = Graphics.FromImage(b)) {
      g.SmoothingMode = SmoothingMode.AntiAlias;
      using (var br = new LinearGradientBrush(new Rectangle(0, 0, w, h), Color.Black, Color.Black, 12f)) {
        var mix = new ColorBlend(5); mix.Positions = new[] { 0f, .28f, .52f, .76f, 1f };
        mix.Colors = light
          ? new[] { Color.FromArgb(255, 240, 224), Color.FromArgb(206, 228, 255), Color.FromArgb(104, 172, 246), Color.FromArgb(236, 244, 255), Color.FromArgb(150, 202, 255) }
          : new[] { Color.FromArgb(3, 5, 16), Color.FromArgb(8, 26, 84), Color.FromArgb(4, 8, 26), Color.FromArgb(20, 64, 190), Color.FromArgb(3, 6, 20) };
        br.InterpolationColors = mix; g.FillRectangle(br, 0, 0, w, h);
      }
      for (int i = -h; i < w; i += 120) using (var p = new Pen(light ? Color.FromArgb(150, 255, 255, 255) : Color.FromArgb(120, 70, 140, 255), 3)) g.DrawLine(p, i, h, i + h, 0);
    }
    return b;
  }
}
'@
[void][W]::SetProcessDpiAwarenessContext([IntPtr](-4))
$r = New-Object W+R
$dock = [W]::Dock($HostPid, [ref]$r)
if ($dock -eq [IntPtr]::Zero) { throw 'No hay ninguna ventana de NexDock visible en ese proceso.' }
$x = $r.L - 60; $y = [Math]::Max(0, $r.T - 40); $w = $r.Rt - $r.L + 120; $h = $r.B - $r.T + 80
$form = New-Object Backing
$form.Bounds = New-Object Drawing.Rectangle $x, $y, $w, $h
$form.BackgroundImage = [W]::Paint($w, $h, $Background -eq 'claro')
$form.Show()
$end = (Get-Date).AddSeconds(2.2)
while ((Get-Date) -lt $end) {
  # SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE: en la capa superior y, dentro de ella, justo debajo de NexDock.
  [void][W]::SetWindowPos($form.Handle, [IntPtr](-1), 0, 0, 0, 0, 0x13)
  [void][W]::SetWindowPos($dock, [IntPtr](-1), 0, 0, 0, 0, 0x13)
  [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 150
}
$shot = New-Object Drawing.Bitmap $w, $h
$g = [Drawing.Graphics]::FromImage($shot); $g.CopyFromScreen($x, $y, 0, 0, $shot.Size); $g.Dispose()
$shot.Save($Out, [Drawing.Imaging.ImageFormat]::Png); $shot.Dispose(); $form.Dispose()
"$Out ${w}x$h"
