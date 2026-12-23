# For tests that use the real screen: waits until nobody has touched the computer for a while, then puts one window above all others.
param([string]$Title, [int]$Idle = 40, [int]$Wait = 900)
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class Front {
  public struct L { public uint Size, Time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref L l);
  [DllImport("kernel32.dll")] static extern uint GetTickCount();
  public static double Idle() { L l = new L(); l.Size = 8; GetLastInputInfo(ref l); return unchecked(GetTickCount() - l.Time) / 1000.0; }
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  public static bool Raise(string title) { IntPtr found = IntPtr.Zero; EnumWindows((h, p) => { var s = new StringBuilder(300); if (IsWindowVisible(h)) { GetWindowText(h, s, 300); if (s.ToString().StartsWith(title)) found = h; } return true; }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false; SetWindowPos(found, new IntPtr(-1), 0, 0, 0, 0, 3); uint a = GetCurrentThreadId(), b = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero); AttachThreadInput(a, b, true); keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero); SetForegroundWindow(found); AttachThreadInput(a, b, false); System.Threading.Thread.Sleep(150); return GetForegroundWindow() == found; }
}
"@
if (-not $Title) { $until = (Get-Date).AddSeconds($Wait); while ([Front]::Idle() -lt $Idle) { if ((Get-Date) -gt $until) { "busy"; exit 1 }; Start-Sleep -Milliseconds 1000 }; "idle"; exit 0 }
[Front]::Raise($Title)
