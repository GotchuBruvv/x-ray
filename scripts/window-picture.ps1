# A picture of one window as Windows draws it, and of nothing else on the screen. Used by look.mjs.
param([int]$Id, [string]$Out)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Win {
  public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out R r);
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
  // The island is a window of the same program, so the largest one is meant.
  public static IntPtr Largest(int id) { IntPtr best = IntPtr.Zero; long most = 0; EnumWindows((h, p) => { uint o; R r; GetWindowThreadProcessId(h, out o); if (o == id && IsWindowVisible(h) && GetClientRect(h, out r) && (long)r.Rt * r.B > most) { most = (long)r.Rt * r.B; best = h; } return true; }, IntPtr.Zero); return best; }
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
}
"@
[void][Win]::SetProcessDPIAware()
$h = [Win]::Largest($Id)
$r = New-Object Win+R; [void][Win]::GetClientRect($h, [ref]$r)
$b = New-Object System.Drawing.Bitmap $r.Rt, $r.B
$g = [System.Drawing.Graphics]::FromImage($b); $dc = $g.GetHdc()
[void][Win]::PrintWindow($h, $dc, 3) # only the inside, with what the graphics card draws
$g.ReleaseHdc($dc); $b.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
