# Moves the largest window of a program to another place and tells its size before and after, with the free area of that screen.
# -Drag sends what Windows sends when a person drags it, without taking the mouse. Used by windows-check.mjs.
param([int]$Id,[int]$X,[int]$Y,[switch]$Drag)
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Collections.Generic;
public class M {
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
 [StructLayout(LayoutKind.Sequential)] public struct MI { public int Size; public RECT All; public RECT Work; public int F; }
 public delegate bool P(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
 [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
 [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MI i);
 [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, ref RECT l);
 [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
 public static List<IntPtr> Of(uint pid){ var l=new List<IntPtr>(); EnumWindows((h,x)=>{uint p;GetWindowThreadProcessId(h,out p);if(p==pid&&IsWindowVisible(h)&&(GetWindowLong(h,-20)&0x20)==0)l.Add(h);return true;},IntPtr.Zero); return l; }
}
'@
[void][M]::SetProcessDpiAwarenessContext([IntPtr]-4)
$best=[IntPtr]::Zero; $most=0; $r=New-Object M+RECT
foreach($w in [M]::Of($Id)){ [void][M]::GetWindowRect($w,[ref]$r); $a=($r.R-$r.L)*($r.B-$r.T); if($a -gt $most){ $most=$a; $best=$w } }
function Tell($when){ $r=New-Object M+RECT; [void][M]::GetWindowRect($best,[ref]$r); $i=New-Object M+MI; $i.Size=[Runtime.InteropServices.Marshal]::SizeOf($i); [void][M]::GetMonitorInfo([M]::MonitorFromWindow($best,2),[ref]$i)
 "$when,$($r.L),$($r.T),$($r.R),$($r.B),$([M]::GetDpiForWindow($best)),$($i.Work.L),$($i.Work.T),$($i.Work.R),$($i.Work.B)" }
Tell before
if($Drag){ [void][M]::SendMessage($best,0x231,[IntPtr]::Zero,[IntPtr]::Zero); [void][M]::GetWindowRect($best,[ref]$r); [void][M]::SendMessage($best,0x216,[IntPtr]::Zero,[ref]$r) }
[void][M]::SetWindowPos($best,[IntPtr]::Zero,$X,$Y,0,0,0x15)
if($Drag){ Start-Sleep -Milliseconds 400; Tell held; [void][M]::SendMessage($best,0x232,[IntPtr]::Zero,[IntPtr]::Zero) }
Start-Sleep -Milliseconds 900
Tell after
