using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Session;
using System.Net;
using static Microsoft.Diagnostics.Tracing.Parsers.KernelTraceEventParser;

static class Etw
{
    public static void Run(Events events, CancellationToken stop)
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10)) throw new PlatformNotSupportedException();
        var name = $"XRay-Collector-{Environment.ProcessId}";
        var session = new TraceEventSession(name, TraceEventSessionOptions.NoRestartOnCreate)
            { StopOnDispose = false };
        var gate = new object();
        bool disposed = false;
        void Cleanup(object? sender, EventArgs args)
        {
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
                session.StopOnDispose = session.IsActive;
                session.Dispose();
            }
        }

        AppDomain.CurrentDomain.ProcessExit += Cleanup;
        try
        {
            lock (gate)
            {
                if (disposed || stop.IsCancellationRequested) return;
                session.EnableKernelProvider(Keywords.Process | Keywords.FileIO | Keywords.FileIOInit | Keywords.NetworkTCPIP);
            }
            var source = session.Source;
            var k = source.Kernel;
            var all = Poll.Snapshot(new());
            Proc? Find(int pid) => all.GetValueOrDefault(pid);
            k.ProcessStart += e =>
            {
                long start = new DateTimeOffset(e.TimeStamp).ToUnixTimeMilliseconds();
                try
                {
                    using var proc = System.Diagnostics.Process.GetProcessById(e.ProcessID);
                    var actual = new DateTimeOffset(proc.StartTime).ToUnixTimeMilliseconds();
                    if (actual <= start) start = actual;
                }
                catch (Exception ex) when (ex is ArgumentException or System.ComponentModel.Win32Exception or InvalidOperationException) { }
                var p = new Proc(e.ProcessID, e.ParentID, start, Path.GetFileName(e.ImageFileName));
                all[p.Pid] = p;
                p.Resolve(all);
                events.Emit("etw", "process.start", "process", p.Key, p, occurred: e.TimeStamp);
            };
            k.ProcessStop += e =>
            {
                if (all.Remove(e.ProcessID, out var p))
                    events.Emit("etw", "process.exit", "process", p.Key, p, exit: e.ExitStatus, occurred: e.TimeStamp);
            };
            void FileOp(string kind, int pid, string path, long? bytes = null) =>
                events.FileEvent("etw", kind, path, Find(pid), pid, bytes: bytes);
            k.FileIOCreate += e => FileOp((int)e.CreateDisposition is 1 or 4 ? "open" : "create", e.ProcessID, e.FileName);
            k.FileIORead += e => FileOp("read", e.ProcessID, e.FileName, e.IoSize);
            k.FileIOWrite += e => FileOp("write", e.ProcessID, e.FileName, e.IoSize);
            k.FileIORename += e => FileOp("rename", e.ProcessID, e.FileName);
            k.FileIODelete += e => FileOp("delete", e.ProcessID, e.FileName);

            void Tcp(string kind, int pid, IPAddress address, int remote, int local, long? bytes = null) =>
                events.Emit("etw", "network." + kind, "host", $"[{address}]:{remote}", Find(pid),
                    pid, address.ToString(), remote, local, bytes);
            k.TcpIpConnect += e => Tcp("connect", e.ProcessID, e.daddr, e.dport, e.sport);
            k.TcpIpAccept += e => Tcp("connect", e.ProcessID, e.saddr, e.sport, e.dport);
            k.TcpIpDisconnect += e => Tcp("close", e.ProcessID, e.daddr, e.dport, e.sport);
            k.TcpIpSend += e => Tcp("bytes", e.ProcessID, e.daddr, e.dport, e.sport, e.size);
            k.TcpIpRecv += e => Tcp("bytes", e.ProcessID, e.saddr, e.sport, e.dport, e.size);
            k.TcpIpConnectIPV6 += e => Tcp("connect", e.ProcessID, e.daddr, e.dport, e.sport);
            k.TcpIpAcceptIPV6 += e => Tcp("connect", e.ProcessID, e.saddr, e.sport, e.dport);
            k.TcpIpDisconnectIPV6 += e => Tcp("close", e.ProcessID, e.daddr, e.dport, e.sport);
            k.TcpIpSendIPV6 += e => Tcp("bytes", e.ProcessID, e.daddr, e.dport, e.sport, e.size);
            k.TcpIpRecvIPV6 += e => Tcp("bytes", e.ProcessID, e.saddr, e.sport, e.dport, e.size);

            using var cancel = stop.Register(() => source.StopProcessing());
            source.Process();
        }
        finally
        {
            Cleanup(null, EventArgs.Empty);
            AppDomain.CurrentDomain.ProcessExit -= Cleanup;
        }
    }
}
