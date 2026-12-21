using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;

/// <summary>Stop, pause or slow down one program and everything it started. Runs with the user's own rights.</summary>
static class Actions
{
    [DllImport("ntdll.dll")] static extern int NtSuspendProcess(IntPtr h);
    [DllImport("ntdll.dll")] static extern int NtResumeProcess(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr h, uint code);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetPriorityClass(IntPtr h, uint cls);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool IsProcessCritical(IntPtr h, out bool critical);

    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessTimes(IntPtr h, out long created, out long exited, out long kernel, out long user);

    static readonly HashSet<string> Never = new(StringComparer.OrdinalIgnoreCase)
    { "System", "Registry", "Memory Compression", "smss.exe", "csrss.exe", "wininit.exe", "winlogon.exe", "services.exe", "lsass.exe", "svchost.exe", "dwm.exe", "fontdrvhost.exe", "explorer.exe", "sihost.exe", "ShellExperienceHost.exe", "StartMenuExperienceHost.exe", "TextInputHost.exe", "LsaIso.exe", "Secure System", "ctfmon.exe", "RuntimeBroker.exe", "userinit.exe", "LogonUI.exe", "xray-monitor.exe", "MsMpEng.exe", "SecurityHealthService.exe" };

    /// <summary>What a program is called and where it is, so the question the user answers never relies on the page that asked.</summary>
    public static string Who(int pid, long started)
    {
        foreach (var p in Native.Processes()) if (p.Pid == pid && p.Start == started) return "{\"name\":" + Json.Str(p.Name) + ",\"path\":" + Json.Str(Native.PathOf(pid)) + "}";
        return "gone";
    }

    /// <param name="keep">X-RAY's own main process: it, its windows and whatever started it are never touched.</param>
    public static string Run(string what, int pid, long started, int keep)
    {
        var all = Native.Processes().ToDictionary(p => p.Pid);
        // Windows reuses process numbers: the start time proves it is still the same program.
        if (!all.TryGetValue(pid, out var root) || root.Start != started) return "gone";
        if (pid <= 4 || Never.Contains(root.Name)) return "refused";
        var mine = new HashSet<int>(); // never act on X-RAY itself or on whatever started it
        foreach (var self in new[] { System.Diagnostics.Process.GetCurrentProcess().Id, keep })
            for (var p = self; all.TryGetValue(p, out var me); p = me.Parent)
            {
                mine.Add(p);
                if (!all.TryGetValue(me.Parent, out var up) || up.Start > me.Start || mine.Contains(me.Parent)) break;
            }
        var home = Native.PathOf(keep);
        foreach (var p in all.Values) if (home != "" && p.Parent == keep && Native.PathOf(p.Pid) == home) mine.Add(p.Pid); // its windows and helpers
        var tree = new List<Native.Proc> { root };
        for (var i = 0; i < tree.Count; i++)
            tree.AddRange(all.Values.Where(c => c.Parent == tree[i].Pid && c.Start >= tree[i].Start && c.Pid != tree[i].Pid && tree.All(t => t.Pid != c.Pid)));
        if (tree.Any(t => mine.Contains(t.Pid))) return "refused";
        int ok = 0, failed = 0;
        foreach (var p in what == "resume" ? tree.AsEnumerable().Reverse() : tree)
        {
            if (Never.Contains(p.Name)) continue;
            var h = Native.OpenProcess(what == "stop" ? 0x1001u : what is "pause" or "resume" ? 0x1800u : 0x1200u, false, p.Pid);
            if (h == IntPtr.Zero) { failed++; continue; }
            try
            {
                // The number may have been given to another program since the list was made: check the one actually opened.
                if (!GetProcessTimes(h, out var created, out _, out _, out _) || DateTimeOffset.FromFileTime(created).ToUnixTimeMilliseconds() != p.Start) continue;
                if (!IsProcessCritical(h, out var critical) || critical) { failed++; continue; }
                var done = what switch
                {
                    "stop" => TerminateProcess(h, 1),
                    "pause" => NtSuspendProcess(h) == 0,
                    "resume" => NtResumeProcess(h) == 0,
                    "slow" => SetPriorityClass(h, 0x40), // idle priority: runs when nothing else needs the processor
                    _ => SetPriorityClass(h, 0x20),
                };
                if (done) ok++; else failed++;
            }
            finally { Native.CloseHandle(h); }
        }
        return ok == 0 ? "denied" : failed > 0 ? "partly" : "ok";
    }
}
