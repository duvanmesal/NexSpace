param([string]$Script,[string]$Dir)
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @"
using System.Runtime.InteropServices;
public static class In { [DllImport("user32")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32")] public static extern void mouse_event(int f,int dx,int dy,int d,int e);
 [DllImport("user32")] public static extern int GetSystemMetrics(int i); }
"@
foreach($step in $Script -split ';'){
  $k,$v=$step -split ':',2
  switch($k){
    'click'{ $x,$y=$v -split ','; [In]::SetCursorPos([int]$x,[int]$y); Start-Sleep -Milliseconds 120; [In]::mouse_event(2,0,0,0,0); Start-Sleep -Milliseconds 60; [In]::mouse_event(4,0,0,0,0) }
    'move'{ $x,$y=$v -split ','; [In]::SetCursorPos([int]$x,[int]$y) }
    'down'{ [In]::mouse_event(2,0,0,0,0) }
    'up'{ [In]::mouse_event(4,0,0,0,0) }
    'path'{ $pts=$v -split '>'; foreach($q in $pts){ $x,$y=$q -split ','; [In]::mouse_event(0x8001,[int]([int]$x*65535/1919),[int]([int]$y*65535/1079),0,0); Start-Sleep -Milliseconds 70 } }
    'rel'{ $dx,$dy,$n=$v -split ','; for($i=0;$i -lt [int]$n;$i++){ [In]::mouse_event(1,[int]$dx,[int]$dy,0,0); Start-Sleep -Milliseconds 20 } }
    'keys'{ [Windows.Forms.SendKeys]::SendWait($v) }
    'wait'{ Start-Sleep -Milliseconds ([int]$v) }
    'grab'{ $n,$x,$y,$w,$h=$v -split ','; $b=[Drawing.Bitmap]::new([int]$w,[int]$h); $g=[Drawing.Graphics]::FromImage($b); $g.CopyFromScreen([int]$x,[int]$y,0,0,$b.Size); $b.Save("$Dir/$n.png"); $g.Dispose(); $b.Dispose() }
  }
}
