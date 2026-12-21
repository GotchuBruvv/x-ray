using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Session;
using static Microsoft.Diagnostics.Tracing.Parsers.KernelTraceEventParser;

/// <summary>
/// Windows' own activity feed (ETW). Needs administrator rights. Counts are added up here and read once a second, so the
/// hundreds of thousands of file and network events per minute never leave this process one by one.
/// </summary>
sealed class Trace : IDisposable
{
    const string Prefix = "XRay-Pc-";
    static readonly Guid DnsClient = new Guid("1C95126E-7EEA-49A9-A3FE-A378B03DDB4D");
    static readonly Regex Address = new Regex(@"(?:^|;)\s*([0-9a-fA-F:.]{3,45})(?=;|$)", RegexOptions.Compiled);

    public struct Bytes { public long In, Out; }
    readonly object gate = new object();
    Dictionary<(int pid, bool udp, IPAddress ip, int port), Bytes> net = new();
    Dictionary<(int pid, string path), Bytes> files = new();
    List<(int pid, string name, string[] ips)> names = new();
    List<(bool started, long at, int pid, int parent, string image, int exit)> procs = new();
    HashSet<IPAddress> own = new();
    readonly TraceEventSession kernel, dns;
    public volatile bool Broken;

    public Trace()
    {
        // A crashed helper can leave its session behind: end those whose process is gone.
        foreach (var s in TraceEventSession.GetActiveSessionNames().Where(n => n.StartsWith(Prefix)))
            if (int.TryParse(s.Substring(Prefix.Length).Split('-')[0], out var pid) && !Alive(pid)) try { TraceEventSession.GetActiveSession(s)?.Stop(true); } catch { }
        RefreshOwn();
        var me = Prefix + Process.GetCurrentProcess().Id;
        kernel = new TraceEventSession(me + "-kernel") { StopOnDispose = true, BufferSizeMB = 64 };
        dns = new TraceEventSession(me + "-dns") { StopOnDispose = true };
        try
        {
            kernel.EnableKernelProvider(Keywords.Process | Keywords.NetworkTCPIP | Keywords.FileIOInit | Keywords.FileIO | Keywords.DiskFileIO);
            dns.EnableProvider(DnsClient, TraceEventLevel.Informational);
            Listen();
        }
        catch { Dispose(); throw; }
    }

    void Listen()
    {
        var k = kernel.Source.Kernel;
        k.ProcessStart += e => { lock (gate) if (procs.Count < 5000) procs.Add((true, Ms(e.TimeStamp), e.ProcessID, e.ParentID, e.ImageFileName, 0)); };
        k.ProcessStop += e => { lock (gate) if (procs.Count < 5000) procs.Add((false, Ms(e.TimeStamp), e.ProcessID, e.ParentID, e.ImageFileName, e.ExitStatus)); };
        k.TcpIpSend += e => Net(e.ProcessID, false, e.saddr, e.sport, e.daddr, e.dport, 0, e.size);
        k.TcpIpRecv += e => Net(e.ProcessID, false, e.saddr, e.sport, e.daddr, e.dport, e.size, 0);
        k.TcpIpSendIPV6 += e => Net(e.ProcessID, false, e.saddr, e.sport, e.daddr, e.dport, 0, e.size);
        k.TcpIpRecvIPV6 += e => Net(e.ProcessID, false, e.saddr, e.sport, e.daddr, e.dport, e.size, 0);
        k.UdpIpSend += e => Net(e.ProcessID, true, e.saddr, e.sport, e.daddr, e.dport, 0, e.size);
        k.UdpIpRecv += e => Net(e.ProcessID, true, e.saddr, e.sport, e.daddr, e.dport, e.size, 0);
        k.UdpIpSendIPV6 += e => Net(e.ProcessID, true, e.saddr, e.sport, e.daddr, e.dport, 0, e.size);
        k.UdpIpRecvIPV6 += e => Net(e.ProcessID, true, e.saddr, e.sport, e.daddr, e.dport, e.size, 0);
        k.FileIORead += e => File(e.ProcessID, e.FileName, e.IoSize, 0);
        k.FileIOWrite += e => File(e.ProcessID, e.FileName, 0, e.IoSize);
        dns.Source.Dynamic.All += e =>
        {
            if ((int)e.ID != 3008) return; // a name was looked up
            var name = e.PayloadByName("QueryName") as string;
            var found = e.PayloadByName("QueryResults") as string;
            if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(found)) return;
            var ips = Address.Matches(found!).Cast<Match>().Select(m => IPAddress.TryParse(m.Groups[1].Value, out var ip) ? Plain(ip).ToString() : "").Where(x => x != "").Distinct().Take(16).ToArray();
            if (ips.Length > 0) lock (gate) if (names.Count < 2000) names.Add((e.ProcessID, name!.TrimEnd('.'), ips));
        };
        foreach (var s in new[] { kernel, dns }) new Thread(() => { try { s.Source.Process(); } catch { } if (!disposed) Broken = true; }) { IsBackground = true }.Start();
        NetworkChange.NetworkAddressChanged += Moved;
    }

    public static IPAddress Plain(IPAddress ip) => ip.IsIPv4MappedToIPv6 ? ip.MapToIPv4() : ip;
    static long Ms(DateTime t) => new DateTimeOffset(t).ToUnixTimeMilliseconds();
    static bool Alive(int pid) { try { using var p = Process.GetProcessById(pid); return true; } catch { return false; } }
    void Moved(object sender, EventArgs e) => RefreshOwn();
    volatile bool disposed;
    void RefreshOwn()
    {
        try
        {
            var all = NetworkInterface.GetAllNetworkInterfaces().SelectMany(n => n.GetIPProperties().UnicastAddresses).Select(a => { var ip = a.Address; return new IPAddress(ip.GetAddressBytes()); });
            var set = new HashSet<IPAddress>(all) { IPAddress.Loopback, IPAddress.IPv6Loopback };
            lock (gate) own = set;
        }
        catch { }
    }

    void Net(int pid, bool udp, IPAddress a, int aPort, IPAddress b, int bPort, int bytesIn, int bytesOut)
    {
        a = Plain(a); b = Plain(b);
        lock (gate)
        {
            // Windows names the two ends differently per event, so the far end is the one that is not this computer.
            var far = own.Contains(b) && !own.Contains(a) ? (a, aPort) : (b, bPort);
            var key = (pid, udp, far.Item1, far.Item2);
            net.TryGetValue(key, out var x);
            if (net.Count > 20000 && x.In + x.Out == 0) return;
            x.In += bytesIn; x.Out += bytesOut; net[key] = x;
        }
    }

    void File(int pid, string path, int read, int written)
    {
        if (string.IsNullOrEmpty(path)) return;
        lock (gate)
        {
            files.TryGetValue((pid, path), out var x);
            if (files.Count > 20000 && x.In + x.Out == 0) return;
            x.In += read; x.Out += written; files[(pid, path)] = x;
        }
    }

    /// <summary>Everything since the last call.</summary>
    public (Dictionary<(int pid, bool udp, IPAddress ip, int port), Bytes> net, Dictionary<(int pid, string path), Bytes> files, List<(int pid, string name, string[] ips)> names, List<(bool started, long at, int pid, int parent, string image, int exit)> procs, int lost) Drain()
    {
        lock (gate)
        {
            var all = (net, files, names, procs, kernel.EventsLost);
            net = new(); files = new(); names = new(); procs = new();
            return all;
        }
    }

    public void Dispose() { disposed = true; NetworkChange.NetworkAddressChanged -= Moved; try { kernel?.Dispose(); } catch { } try { dns?.Dispose(); } catch { } }
}
