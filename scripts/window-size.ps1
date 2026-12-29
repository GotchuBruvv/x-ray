# Gives the largest window of a program a size in units of the screen's own scale, and puts it into the top left corner. Prints the scale. Used by scale-check.mjs.
param([int]$Id,[int]$Wide,[int]$High)
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Collections.Generic;
public class S {
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
 public delegate bool P(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
 [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
 public static List<IntPtr> Of(uint pid){ var l=new List<IntPtr>(); EnumWindows((h,x)=>{uint p;GetWindowThreadProcessId(h,out p);if(p==pid&&IsWindowVisible(h)&&(GetWindowLong(h,-20)&0x20)==0)l.Add(h);return true;},IntPtr.Zero); return l; }
}
'@
[void][S]::SetProcessDpiAwarenessContext([IntPtr]-4)
$best=[IntPtr]::Zero; $most=0; $r=New-Object S+RECT
foreach($w in [S]::Of($Id)){ [void][S]::GetWindowRect($w,[ref]$r); $a=($r.R-$r.L)*($r.B-$r.T); if($a -gt $most){ $most=$a; $best=$w } }
$k=[S]::GetDpiForWindow($best)/96
[void][S]::SetWindowPos($best,[IntPtr]::Zero,0,0,[int]($Wide*$k),[int]($High*$k),0x14)
$k
