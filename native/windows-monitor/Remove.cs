using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

/// <summary>Removing a program always runs its own uninstaller, as Windows Settings does. X-RAY deletes no files itself.</summary>
static class Programs
{
    public class Entry
    {
        /// <summary>Stands for this exact registration and command: a changed one gets another Id and is no longer accepted.</summary>
        public string Id = "", Name = "", Publisher = "", Version = "", Command = "", Date = "", Place = "", Icon = "";
        public long Bytes;
        public string ToJson() => $"{{\"id\":{Json.Str(Id)},\"name\":{Json.Str(Name)},\"publisher\":{Json.Str(Publisher)},\"version\":{Json.Str(Version)},\"date\":{Json.Str(Date)},\"bytes\":{Bytes}}}";
    }

    public static List<Entry> All()
    {
        const string at = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
        var list = new List<Entry>();
        foreach (var (hive, view) in new[] { (RegistryHive.LocalMachine, RegistryView.Registry64), (RegistryHive.LocalMachine, RegistryView.Registry32), (RegistryHive.CurrentUser, RegistryView.Registry64) })
        {
            using var root = RegistryKey.OpenBaseKey(hive, view).OpenSubKey(at);
            if (root == null) continue;
            foreach (var id in root.GetSubKeyNames())
            {
                using var k = root.OpenSubKey(id);
                if (k == null) continue;
                string Get(string n) => (k.GetValue(n) as string ?? "").Trim();
                long Num(string n) => k.GetValue(n) is int i ? i : 0;
                // the same things that Windows Settings leaves out: parts of Windows, updates, and what cannot be removed
                if (Num("SystemComponent") == 1 || Num("NoRemove") == 1 || Get("ParentKeyName") != "" || Get("ReleaseType") != "" || Get("DisplayName") == "" || Get("UninstallString") == "") continue;
                var e = new Entry { Name = Get("DisplayName"), Publisher = Get("Publisher"), Version = Get("DisplayVersion"), Command = Get("UninstallString"), Date = Get("InstallDate"), Bytes = Num("EstimatedSize") * 1024, Place = Get("InstallLocation").Trim('"').TrimEnd('\\'), Icon = Get("DisplayIcon").Trim('"').Split(',')[0].Trim('"') };
                using var sha = SHA256.Create();
                e.Id = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes($"{hive}|{view}|{id}|{e.Name}|{e.Command}")), 0, 16).Replace("-", "").ToLowerInvariant();
                list.Add(e);
            }
        }
        return list.GroupBy(e => e.Name + "|" + e.Command).Select(g => g.First()).OrderBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    /// <summary>The installed program that a file belongs to, or null when that is not certain.</summary>
    public static Entry? Find(string file)
    {
        var win = Environment.GetFolderPath(Environment.SpecialFolder.Windows) + "\\";
        if (file.StartsWith(win, StringComparison.OrdinalIgnoreCase)) return null;
        var shared = new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolder.ApplicationData, Environment.SpecialFolder.UserProfile, Environment.SpecialFolder.CommonProgramFiles, Environment.SpecialFolder.CommonProgramFilesX86, Environment.SpecialFolder.CommonApplicationData }.Select(Environment.GetFolderPath).ToList();
        bool Own(string dir) => dir.Length > 3 && !shared.Any(s => s.Equals(dir, StringComparison.OrdinalIgnoreCase)) && !dir.EndsWith(@"\Programs", StringComparison.OrdinalIgnoreCase);
        // The folder it was installed in decides. The registered icon only counts for a program that names no folder.
        var hits = All().Select(e => (e, score: Own(e.Place) ? file.StartsWith(e.Place + "\\", StringComparison.OrdinalIgnoreCase) ? e.Place.Length : 0 : e.Icon.Equals(file, StringComparison.OrdinalIgnoreCase) ? 1 : 0))
            .Where(x => x.score > 0).OrderByDescending(x => x.score).ToList();
        return hits.Count == 0 || hits.Count > 1 && hits[0].score == hits[1].score ? null : hits[0].e;
    }

    /// <summary>Splits a command line from the registry into a program that exists and the rest. Null when that is not certain.</summary>
    static (string exe, string args)? Split(string command)
    {
        string exe, args;
        if (command.StartsWith("\"")) { var end = command.IndexOf('"', 1); if (end < 0) return null; exe = command.Substring(1, end - 1); args = command.Substring(end + 1).Trim(); }
        else
        {
            // Without quotes the path ends at the first ".exe" that is really a file.
            var m = Regex.Matches(command, @"\.exe(?=\s|$)", RegexOptions.IgnoreCase).Cast<Match>().FirstOrDefault(x => File.Exists(command.Substring(0, x.Index + 4)));
            if (m == null) return null;
            exe = command.Substring(0, m.Index + 4); args = command.Substring(m.Index + 4).Trim();
        }
        return exe.IndexOfAny(Path.GetInvalidPathChars()) < 0 && Path.IsPathRooted(exe) && File.Exists(exe) ? (exe, args) : null;
    }

    public static string Uninstall(string id)
    {
        var e = All().FirstOrDefault(x => x.Id == id);
        if (e == null) return "unknown";
        var msi = Regex.Match(e.Command, @"^""?(?:[^""]*\\)?msiexec(?:\.exe)?""?\s+/[IX]\s*(\{[0-9A-F-]{36}\})\s*$", RegexOptions.IgnoreCase);
        var run = msi.Success ? (Path.Combine(Environment.SystemDirectory, "msiexec.exe"), "/x" + msi.Groups[1].Value) : Split(Environment.ExpandEnvironmentVariables(e.Command));
        if (run == null) return "unknown";
        var (exe, args) = run.Value;
        try { Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(exe) })?.Dispose(); return "ok"; }
        catch (Win32Exception x) when (x.NativeErrorCode == 1223) { return "cancelled"; }
    }
}

/// <summary>Changes to one Windows service. Needs administrator rights, and never touches what belongs to Windows.</summary>
static class ServiceActions
{
    static readonly ConcurrentDictionary<string, bool> Known = new ConcurrentDictionary<string, bool>();

    /// <summary>True for services that did not come with Windows: only those may be changed. When in doubt it is false.</summary>
    public static bool Added(string? pathName, string? type)
    {
        if (string.IsNullOrWhiteSpace(pathName) || (type ?? "").IndexOf("Driver", StringComparison.OrdinalIgnoreCase) >= 0) return false;
        return Known.GetOrAdd(pathName!, p => { try { return Look(p); } catch { return false; } });
    }

    static bool Look(string command)
    {
        var c = Environment.ExpandEnvironmentVariables(command).Trim();
        if (c.StartsWith(@"\??\")) c = c.Substring(4);
        string exe;
        if (c.StartsWith("\"")) { var end = c.IndexOf('"', 1); if (end < 0) return false; exe = c.Substring(1, end - 1); }
        else { var m = Regex.Match(c, @"^.*?\.exe(?=\s|$)", RegexOptions.IgnoreCase); exe = m.Success ? m.Value : c; }
        if (!Regex.IsMatch(exe, @"^[A-Za-z]:\\")) return false;
        exe = Path.GetFullPath(exe);
        if (File.Exists(exe))
        {
            exe = Final(exe) ?? throw new IOException(); // where it really is, behind any link
            var v = FileVersionInfo.GetVersionInfo(exe);
            if (Regex.IsMatch(v.ProductName ?? "", @"Windows\W{0,3}\s*Operating System", RegexOptions.IgnoreCase)) return false;
        }
        var win = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        return !exe.StartsWith(win, StringComparison.OrdinalIgnoreCase)
            // parts of Windows that live elsewhere: Defender, Media Player, Edge and its updates
            && !Regex.IsMatch(exe, @"^[A-Z]:\\(Program Files( \(x86\))?|ProgramData)\\(Windows |WindowsPowerShell|Microsoft\\(Edge|Windows|Temp))", RegexOptions.IgnoreCase);
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint GetFinalPathNameByHandleW(Microsoft.Win32.SafeHandles.SafeFileHandle file, StringBuilder path, uint size, uint flags);
    static string? Final(string path)
    {
        using var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        var b = new StringBuilder(1024);
        var n = GetFinalPathNameByHandleW(f.SafeFileHandle, b, 1024, 0);
        return n == 0 || n >= 1024 ? null : b.ToString().Replace(@"\\?\", "");
    }

    /// <returns>0 done, 10 refused, 11 not found, 12 Windows said no, 13 bad request, 14 other running services need it</returns>
    public static int Run(string what, string name)
    {
        if (!Regex.IsMatch(name, @"^[\w .$@()+{}-]{1,256}$")) return 13;
        using var q = new ManagementObjectSearcher("SELECT * FROM Win32_Service WHERE Name = '" + name + "'");
        using var s = q.Get().Cast<ManagementObject>().FirstOrDefault();
        if (s == null) return 11;
        if (!Added(s["PathName"] as string, s["ServiceType"] as string)) return 10;
        uint Call(string method, params object[] a) => Convert.ToUInt32(s.InvokeMethod(method, a));
        // Only this service is ever stopped: when others that run need it, nothing happens. Done means that Windows says it has stopped.
        int Stop()
        {
            using var c = new ServiceController(name);
            if (c.Status == ServiceControllerStatus.Stopped) return 0;
            if (c.DependentServices.Any(d => d.Status != ServiceControllerStatus.Stopped)) return 14;
            var r = c.Status == ServiceControllerStatus.StopPending ? 0 : Call("StopService");
            if (r != 0) return r == 3 ? 14 : 12;
            try { c.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(20)); return 0; }
            catch (System.ServiceProcess.TimeoutException) { return 12; }
        }
        switch (what)
        {
            case "stop": return Stop();
            case "disable": return Call("ChangeStartMode", "Disabled") == 0 ? 0 : 12;
            case "enable": return Call("ChangeStartMode", "Manual") == 0 ? 0 : 12;
            case "delete": var stopped = Stop(); return stopped != 0 ? stopped : Call("Delete") == 0 ? 0 : 12;
            default: return 13;
        }
    }
}
