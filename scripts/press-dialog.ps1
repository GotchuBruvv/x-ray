# Presses a button of a message box that belongs to one program, by its name. Used by the checks with a test copy of X-RAY.
param([int]$Id, [string]$Name)
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Dialogs {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static List<string> Of(uint id) { var all = new List<string>(); EnumWindows((h, p) => { uint own; GetWindowThreadProcessId(h, out own); if (own == id && IsWindowVisible(h)) { var c = new StringBuilder(99); var t = new StringBuilder(99); GetClassName(h, c, 99); GetWindowText(h, t, 99); all.Add(h.ToInt64() + "|" + c + "|" + t); } return true; }, IntPtr.Zero); return all; }
}
"@
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]; $seen = @()
for ($i = 0; $i -lt 40; $i++) {
  $seen = [Dialogs]::Of($Id)
  foreach ($w in $seen) {
    $h, $class, $title = $w -split "\|", 3
    if ($class -ne "#32770") { continue }
    $b = $A::FromHandle([IntPtr][long]$h).FindFirst([System.Windows.Automation.TreeScope]::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, $Name)))
    if ($b) { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); "pressed"; exit 0 }
    $seen += "in the dialog: " + (($A::FromHandle([IntPtr][long]$h).FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name }) -join " / ")
  }
  Start-Sleep -Milliseconds 250
}
[Console]::Error.WriteLine("not found: " + ($seen -join " ; ")); exit 1
