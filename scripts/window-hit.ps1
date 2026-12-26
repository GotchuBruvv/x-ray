# Asks Windows what a click at places of a window does: 1 is a click for the page, 2 drags the window. Used by smoke-app.mjs.
param([int]$Id,[string]$Points)
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public class H {
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
 public delegate bool P(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
 [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
 public struct RECT { public int L, T, R, B; }
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
 public struct POINT { public int X, Y; }
 public static List<IntPtr> Of(uint pid){ var l=new List<IntPtr>(); EnumWindows((h,x)=>{uint p;GetWindowThreadProcessId(h,out p);if(p==pid&&IsWindowVisible(h)&&(GetWindowLong(h,-20)&0x20)==0)l.Add(h);return true;},IntPtr.Zero);return l;}
}
'@
[void][H]::SetProcessDpiAwarenessContext([IntPtr]-4)
$best=$null; $most=0; foreach($w in [H]::Of($Id)){ $c=New-Object H+RECT; [void][H]::GetClientRect($w,[ref]$c); if($c.R*$c.B -gt $most){ $most=$c.R*$c.B; $best=$w } }
foreach($h in @($best)){ $s=New-Object Text.StringBuilder 200; [void][H]::GetWindowText($h,$s,200); $z=[H]::GetDpiForWindow($h)/96
 foreach($q in $Points.Split(';')){ $a=$q.Split(','); $p=New-Object H+POINT; $p.X=[int]([double]$a[1]*$z); $p.Y=[int]([double]$a[2]*$z); [void][H]::ClientToScreen($h,[ref]$p)
  $r=[IntPtr]::Zero; $l=[IntPtr](($p.Y -shl 16) -bor ($p.X -band 0xffff)); [void][H]::SendMessageTimeout($h,0x84,[IntPtr]::Zero,$l,2,2000,[ref]$r); "$($a[0]) | $r" } }
