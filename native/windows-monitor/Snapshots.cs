using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Management;
using System.Net;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;

/// <summary>One line of JSON a second. The field order of each list is documented in packages/engine/src/monitor.ts.</summary>
sealed class Snapshots
{
    readonly Trace? trace;
    readonly Dictionary<(int pid, long start), Native.Proc> last = new();
    readonly HashSet<(int pid, long start)> described = new();
    readonly Dictionary<string, string> titles = new(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string, string> told = new(); // ip -> name already sent
    readonly Stopwatch clock = Stopwatch.StartNew();
    double before;
    long lastIn = -1, lastOut;
    int round;
    Task<List<(string, string)>>? cache;
    Task<string>? services;

    public Snapshots(Trace? trace) { this.trace = trace; }

    public string Take()
    {
        var now = clock.Elapsed.TotalSeconds; var span = Math.Max(0.05, now - before); before = now;
        var b = new StringBuilder(1 << 16);
        var ic = CultureInfo.InvariantCulture;
        var procs = Native.Processes();
        var cores = Environment.ProcessorCount;
        double busy = 0, idle = 0;
        b.Append("{\"span\":").Append(span.ToString("0.000", ic)).Append(",\"t\":").Append(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Append(",\"cores\":").Append(cores).Append(",\"procs\":[");
        var first = true;
        var seen = new HashSet<(int, long)>();
        var info = new List<string>();
        foreach (var p in procs)
        {
            var key = (p.Pid, p.Start); seen.Add(key);
            double cpu = 0; long r = 0, w = 0;
            if (last.TryGetValue(key, out var o)) { cpu = (p.Cpu - o.Cpu) / 1e7 / span / cores * 100; r = (long)((p.Read - o.Read) / span); w = (long)((p.Written - o.Written) / span); }
            last[key] = p;
            if (p.Pid == 0) { idle = cpu; continue; }
            busy += cpu;
            if (!first) b.Append(','); first = false;
            b.Append('[').Append(p.Pid).Append(',').Append(p.Parent).Append(',').Append(Json.Str(p.Name)).Append(',').Append(p.Start).Append(',')
             .Append(Math.Max(0, cpu).ToString("0.0", ic)).Append(',').Append(p.Memory).Append(',').Append(Math.Max(0, r)).Append(',').Append(Math.Max(0, w)).Append(',').Append(p.Paused ? 1 : 0).Append(']');
            if (described.Add(key)) { var (path, title) = Describe(p); if (title != "" || path != "") info.Add($"[{p.Pid},{Json.Str(path)},{Json.Str(title)}]"); }
        }
        foreach (var gone in last.Keys.Where(k => !seen.Contains(k)).ToList()) { last.Remove(gone); described.Remove(gone); }
        b.Append("],\"info\":[").Append(string.Join(",", info)).Append(']');
        var (used, total) = Native.Memory();
        b.Append(",\"cpu\":").Append(Math.Min(100, idle > 0 ? 100 - idle : busy).ToString("0.0", ic)).Append(",\"memUsed\":").Append(used).Append(",\"memTotal\":").Append(total);
        long inn = 0, outt = 0;
        foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
            if (n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel)
                try { var s = n.GetIPStatistics(); inn += s.BytesReceived; outt += s.BytesSent; } catch { }
        b.Append(",\"netIn\":").Append(lastIn < 0 ? 0 : (long)Math.Max(0, (inn - lastIn) / span)).Append(",\"netOut\":").Append(lastIn < 0 ? 0 : (long)Math.Max(0, (outt - lastOut) / span));
        lastIn = inn; lastOut = outt;

        // [pid, "tcp"|"udp", address, port, state, bytes in, bytes out]
        b.Append(",\"conns\":[");
        var d = trace?.Drain();
        var moved = d?.net ?? new();
        first = true;
        void Row(int pid, string proto, IPAddress ip, int port, string state, long i, long o)
        { if (!first) b.Append(','); first = false; b.Append('[').Append(pid).Append(",\"").Append(proto).Append("\",\"").Append(ip).Append("\",").Append(port).Append(",\"").Append(state).Append("\",").Append(i).Append(',').Append(o).Append(']'); }
        foreach (var g in Native.Tcp().GroupBy(c => (c.Pid, c.Ip, c.Port)))
        {
            var key = (g.Key.Pid, false, g.Key.Ip, g.Key.Port);
            moved.TryGetValue(key, out var x); moved.Remove(key);
            Row(g.Key.Pid, "tcp", g.Key.Ip, g.Key.Port, g.Any(c => c.Open) ? "open" : "closing", x.In, x.Out);
        }
        foreach (var m in moved.OrderByDescending(m => m.Value.In + m.Value.Out).Take(3000)) Row(m.Key.pid, m.Key.udp ? "udp" : "tcp", m.Key.ip, m.Key.port, "moved", m.Value.In, m.Value.Out);
        b.Append(']');

        // [address, name, pid]: which site an address was looked up for, and by whom (0: Windows' own list, which does not say)
        if (round % 10 == 0 && cache == null) cache = Task.Run(DnsCache);
        var names = new List<(string ip, string name, int pid)>();
        if (cache is { IsCompleted: true }) { if (cache.Status == TaskStatus.RanToCompletion) names.AddRange(cache.Result.Select(x => (x.Item1, x.Item2, 0))); cache = null; }
        if (d != null) foreach (var n in d.Value.names) foreach (var ip in n.ips) names.Add((ip, n.name, n.pid));
        b.Append(",\"names\":[").Append(string.Join(",", names.Where(n => !told.TryGetValue(n.pid + "|" + n.ip, out var was) || was != n.name).Select(n => { told[n.pid + "|" + n.ip] = n.name; return "[" + Json.Str(n.ip) + "," + Json.Str(n.name) + "," + n.pid + "]"; }))).Append(']');
        if (told.Count > 20000) told.Clear();

        if (d != null)
        {
            // [pid, path, bytes read, bytes written], busiest first
            b.Append(",\"files\":[").Append(string.Join(",", d.Value.files.OrderByDescending(f => f.Value.In + f.Value.Out).Take(150).Select(f => $"[{f.Key.pid},{Json.Str(f.Key.path)},{f.Value.In},{f.Value.Out}]"))).Append(']');
            // [1 started / 0 closed, time, pid, parent, program, exit code]
            b.Append(",\"events\":[").Append(string.Join(",", d.Value.procs.Select(p => $"[{(p.started ? 1 : 0)},{p.at},{p.pid},{p.parent},{Json.Str(Path.GetFileName(p.image))},{p.exit}]"))).Append("],\"lost\":").Append(d.Value.lost);
        }

        // [name, title, state, pid, start type, 1 when it did not come with Windows]
        if (round % 5 == 0 && services == null) services = Task.Run(Services);
        if (services is { IsCompleted: true }) { if (services.Status == TaskStatus.RanToCompletion) b.Append(",\"services\":[").Append(services.Result).Append(']'); services = null; }
        round++;
        return b.Append('}').ToString();
    }

    (string path, string title) Describe(Native.Proc p)
    {
        var path = Native.PathOf(p.Pid);
        if (path == "") return ("", "");
        if (!titles.TryGetValue(path, out var t))
        {
            if (titles.Count > 5000) titles.Clear();
            // Never reach out to another computer just to learn a program's title.
            try { t = path.StartsWith(@"\\") || new DriveInfo(path.Substring(0, 1)).DriveType == DriveType.Network ? "" : FileVersionInfo.GetVersionInfo(path).FileDescription?.Trim() ?? ""; } catch { t = ""; }
            titles[path] = t;
        }
        return (path, t);
    }

    static List<(string, string)> DnsCache()
    {
        var o = new List<(string, string)>();
        using var q = new ManagementObjectSearcher(@"root\StandardCimv2", "SELECT Entry, Data, Type FROM MSFT_DNSClientCache");
        foreach (ManagementObject m in q.Get())
            using (m)
            {
                var type = Convert.ToInt32(m["Type"] ?? 0);
                if ((type == 1 || type == 28) && IPAddress.TryParse(m["Data"] as string ?? "", out var ip) && m["Entry"] is string name) o.Add((Trace.Plain(ip).ToString(), name.TrimEnd('.')));
            }
        return o;
    }

    static string Services()
    {
        var rows = new List<string>();
        using var q = new ManagementObjectSearcher("SELECT Name, DisplayName, State, ProcessId, StartMode, PathName, ServiceType FROM Win32_Service");
        foreach (ManagementObject m in q.Get())
            using (m) rows.Add($"[{Json.Str((string)m["Name"])},{Json.Str(m["DisplayName"] as string ?? "")},{Json.Str(m["State"] as string ?? "")},{Convert.ToInt32(m["ProcessId"] ?? 0)},{Json.Str(m["StartMode"] as string ?? "")},{(ServiceActions.Added(m["PathName"] as string, m["ServiceType"] as string) ? 1 : 0)}]");
        return string.Join(",", rows);
    }
}
