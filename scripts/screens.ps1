# The free area of every screen in real pixels, as JSON. Used by windows-check.mjs.
Add-Type @'
using System.Runtime.InteropServices; public class D { [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(System.IntPtr v); }
'@
[void][D]::SetProcessDpiAwarenessContext([IntPtr]-4)
Add-Type -AssemblyName System.Windows.Forms
ConvertTo-Json -Compress @([Windows.Forms.Screen]::AllScreens | Sort-Object Primary -Descending | ForEach-Object { @{ x=$_.WorkingArea.X; y=$_.WorkingArea.Y; w=$_.WorkingArea.Width; h=$_.WorkingArea.Height } })
