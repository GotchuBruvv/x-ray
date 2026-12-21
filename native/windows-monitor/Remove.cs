using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Text.RegularExpressions;
using Microsoft.Win32;

/// <summary>Removing a program always runs its own uninstaller, as Windows Settings does. X-RAY deletes no files itself.</summary>
static class Programs
{
    public class Entry { public string Name = "", Publisher = "", Command = ""; }

    static IEnumerable<(string name, string publisher, string place, string icon, string command)> All()
    {
        const string at = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
        foreach (var (hive, view) in new[] { (RegistryHive.LocalMachine, RegistryView.Registry64), (RegistryHive.LocalMachine, RegistryView.Registry32), (RegistryHive.CurrentUser, RegistryView.Registry64) })
        {
            using var root = RegistryKey.OpenBaseKey(hive, view).OpenSubKey(at);
            if (root == null) continue;
            foreach (var id in root.GetSubKeyNames())
            {
                using var k = root.OpenSubKey(id);
                string Get(string n) => (k?.GetValue(n) as string ?? "").Trim();
                if (k == null || Convert.ToInt32(k.GetValue("SystemComponent") ?? 0) == 1 || Convert.ToInt32(k.GetValue("NoRemove") ?? 0) == 1 || Get("DisplayName") == "" || Get("UninstallString") == "") continue;
                yield return (Get("DisplayName"), Get("Publisher"), Get("InstallLocation").Trim('"').TrimEnd('\\'), Get("DisplayIcon").Trim('"').Split(',')[0].Trim('"'), Get("UninstallString"));
            }
        }
    }

    /// <summary>The installed program that a file belongs to, or null when that is not certain.</summary>
    public static Entry? Find(string file)
    {
        var win = Environment.GetFolderPath(Environment.SpecialFolder.Windows) + "\\";
        if (file.StartsWith(win, StringComparison.OrdinalIgnoreCase)) return null;
        var shared = new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolder.UserProfile, Environment.SpecialFolder.CommonProgramFiles }.Select(Environment.GetFolderPath).ToList();
        bool Own(string dir) => dir.Length > 3 && !shared.Any(s => s.Equals(dir, StringComparison.OrdinalIgnoreCase)) && !dir.EndsWith(@"\Programs", StringComparison.OrdinalIgnoreCase);
        var hits = All().Select(e =>
        {
            var place = Own(e.place) ? e.place : "";
            var score = e.icon.Equals(file, StringComparison.OrdinalIgnoreCase) ? 1000 : place != "" && file.StartsWith(place + "\\", StringComparison.OrdinalIgnoreCase) ? place.Length : 0;
            return (e, score);
        }).Where(x => x.score > 0).OrderByDescending(x => x.score).ToList();
        if (hits.Count == 0 || hits.Count > 1 && hits[0].score == hits[1].score && hits[0].e.name != hits[1].e.name) return null;
        var h = hits[0].e;
        return new Entry { Name = h.name, Publisher = h.publisher, Command = h.command };
    }

    public static string Uninstall(string file)
    {
        var e = Find(file);
        if (e == null) return "unknown";
        string exe, args;
        var msi = Regex.Match(e.Command, @"^""?(?:.*\\)?msiexec(?:\.exe)?""?\s+/[IX]\s*(\{[0-9A-F-]{36}\})\s*$", RegexOptions.IgnoreCase);
        if (msi.Success) { exe = Path.Combine(Environment.SystemDirectory, "msiexec.exe"); args = "/x" + msi.Groups[1].Value; }
        else if (e.Command.StartsWith("\"")) { var end = e.Command.IndexOf('"', 1); if (end < 0) return "unknown"; exe = e.Command.Substring(1, end - 1); args = e.Command.Substring(end + 1).Trim(); }
        else
        {
            // Without quotes the path ends at the first ".exe" that is really a file.
            var m = Regex.Matches(e.Command, @"\.exe(?=\s|$)", RegexOptions.IgnoreCase).Cast<Match>().FirstOrDefault(x => File.Exists(e.Command.Substring(0, x.Index + 4)));
            if (m == null) return "unknown";
            exe = e.Command.Substring(0, m.Index + 4); args = e.Command.Substring(m.Index + 4).Trim();
        }
        if (!Path.IsPathRooted(exe) || !File.Exists(exe)) return "unknown";
        try { Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(exe) })?.Dispose(); return "ok"; }
        catch (Win32Exception x) when (x.NativeErrorCode == 1223) { return "cancelled"; }
    }
}

/// <summary>Changes to one Windows service. Needs administrator rights, and never touches what belongs to Windows.</summary>
static class ServiceActions
{
    /// <summary>True for services that did not come with Windows: only those may be changed.</summary>
    public static bool Added(string? pathName, string? type)
    {
        var p = Environment.ExpandEnvironmentVariables(pathName ?? "").Trim().Trim('"');
        if (p == "" || (type ?? "").IndexOf("Driver", StringComparison.OrdinalIgnoreCase) >= 0) return false;
        if (p.StartsWith(@"\??\")) p = p.Substring(4);
        var win = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        if (!Path.IsPathRooted(p) || p.StartsWith(win, StringComparison.OrdinalIgnoreCase) || p.StartsWith(@"\")) return false;
        return p.IndexOf(@"\Windows Defender", StringComparison.OrdinalIgnoreCase) < 0 && p.IndexOf(@"\Microsoft\EdgeUpdate", StringComparison.OrdinalIgnoreCase) < 0;
    }

    /// <returns>0 done, 10 refused, 11 not found, 12 Windows said no, 13 bad request</returns>
    public static int Run(string what, string name)
    {
        if (!Regex.IsMatch(name, @"^[\w .$@()+{}-]{1,256}$")) return 13;
        using var q = new ManagementObjectSearcher("SELECT * FROM Win32_Service WHERE Name = '" + name + "'");
        using var s = q.Get().Cast<ManagementObject>().FirstOrDefault();
        if (s == null) return 11;
        if (!Added(s["PathName"] as string, s["ServiceType"] as string)) return 10;
        uint Call(string method, params object[] a) => Convert.ToUInt32(s.InvokeMethod(method, a));
        uint r;
        switch (what)
        {
            case "stop": r = Call("StopService"); break;
            case "disable": r = Call("ChangeStartMode", "Disabled"); break;
            case "enable": r = Call("ChangeStartMode", "Manual"); break;
            case "delete": if ((s["State"] as string) == "Running") { r = Call("StopService"); if (r != 0 && r != 5) break; } r = Call("Delete"); break;
            default: return 13;
        }
        return r == 0 || what == "stop" && r is 5 or 6 ? 0 : 12;
    }
}
