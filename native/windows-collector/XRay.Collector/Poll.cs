using Microsoft.Win32.SafeHandles;
using System.Diagnostics;
using System.ComponentModel;
using System.Net;
using System.Runtime.InteropServices;
using System.Buffers.Binary;

record Connection(int Pid, string Local, int LocalPort, string Remote, int Port, string? Key);

static class Poll
{
    [DllImport("kernel32.dll")]
    static extern SafeProcessHandle OpenProcess(uint access, bool inherit, int pid);

    [DllImport("ntdll.dll")]
    static extern int NtQueryInformationProcess(SafeProcessHandle handle, int infoClass,
        [Out] IntPtr[] data, int length, out int returned);

    [DllImport("iphlpapi.dll")]
    static extern uint GetExtendedTcpTable(byte[]? buffer, ref int size, bool sort,
        int family, int tableClass, int reserved);

    static IEnumerable<Connection> Table(Dictionary<int, Proc> processes)
    {
        foreach (var family in new[] { 2, 23 })
        {
            int size = 0;
            byte[]? data = null;
            uint code;
            while ((code = GetExtendedTcpTable(data, ref size, false, family, 4, 0)) == 122)
                data = new byte[size];
            if (code != 0 || data == null) throw new Win32Exception((int)code);
            // MIB_TCPROW_OWNER_PID begins with state. TCP6 places state just before PID.
            bool v6 = family == 23;
            int stride = v6 ? 56 : 24;
            int Port(int i) => BinaryPrimitives.ReadUInt16BigEndian(data.AsSpan(i));
            string Address(int i) => v6
                ? new IPAddress(data.AsSpan(i, 16), BitConverter.ToUInt32(data, i + 16)).ToString()
                : new IPAddress(data.AsSpan(i, 4)).ToString();
            int count = BitConverter.ToInt32(data);
            for (int i = 4; count-- > 0; i += stride)
            {
                int pid = BitConverter.ToInt32(data, i + stride - 4);
                if (pid <= 0 || BitConverter.ToInt32(data, i + (v6 ? 48 : 0)) != 5) continue;
                yield return new(pid, Address(i + (v6 ? 0 : 4)), Port(i + (v6 ? 20 : 8)),
                    Address(i + (v6 ? 24 : 12)), Port(i + (v6 ? 44 : 16)), processes.GetValueOrDefault(pid)?.Key);
            }
        }
    }

    public static Dictionary<int, Proc> Snapshot(Dictionary<int, Proc> old)
    {
        var result = new Dictionary<int, Proc>();
        foreach (var proc in Process.GetProcesses())
        {
            using (proc)
            try
            {
                long start = new DateTimeOffset(proc.StartTime).ToUnixTimeMilliseconds();
                if (old.TryGetValue(proc.Id, out var known) && known.Start == start)
                    result[proc.Id] = known;
                else
                {
                    var info = new IntPtr[6];
                    using var handle = OpenProcess(0x1000, false, proc.Id); // PROCESS_QUERY_LIMITED_INFORMATION
                    int parent = !handle.IsInvalid && NtQueryInformationProcess(handle, 0, info, IntPtr.Size * 6, out _) == 0
                        ? (int)info[5] : 0;
                    result[proc.Id] = new(proc.Id, parent, start, proc.ProcessName + ".exe");
                }
            }
            catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or NotSupportedException) { }
        }
        foreach (var p in result.Values) p.Resolve(result);
        return result;
    }

    static FileSystemWatcher Watch(string root, Events events)
    {
        var w = new FileSystemWatcher(root) { IncludeSubdirectories = true,
            NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite | NotifyFilters.Size };
        w.Created += (_, e) => events.FileEvent("fallback.fs", "create", e.FullPath);
        w.Changed += (_, e) => events.FileEvent("fallback.fs", "write", e.FullPath);
        w.Renamed += (_, e) => events.FileEvent("fallback.fs", "rename", e.FullPath, from: e.OldFullPath);
        w.Deleted += (_, e) => events.FileEvent("fallback.fs", "delete", e.FullPath);
        w.Error += (_, _) => events.Emit("fallback.fs", "capture.gap", "none", "watcher", error: true,
            detail: "FileSystemWatcher lost events");
        w.EnableRaisingEvents = true;
        return w;
    }

    public static void Run(Events events, string[] roots, CancellationToken stop)
    {
        var watchers = new List<FileSystemWatcher>();
        Dictionary<int, Proc> previous = new();
        HashSet<Connection> connections = new();
        var metrics = new Metrics(events);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        try
        {
            foreach (var root in roots) watchers.Add(Watch(root, events));
            int tick = 0;
            do
            {
                var current = Snapshot(previous);
                foreach (var p in previous.Values)
                    if (current.GetValueOrDefault(p.Pid)?.Key != p.Key)
                        events.Emit("fallback.process", "process.exit", "process", p.Key, p);
                foreach (var p in current.Values)
                    if (previous.GetValueOrDefault(p.Pid)?.Key != p.Key)
                        events.Emit("fallback.process", "process.start", "process", p.Key, p,
                            occurred: DateTimeOffset.FromUnixTimeMilliseconds(p.Start).UtcDateTime);

                var next = Table(current).ToHashSet();
                void Network(Connection c, string kind, Dictionary<int, Proc> snapshot) =>
                    events.Emit("fallback.net", kind, "host", $"[{c.Remote}]:{c.Port}",
                        snapshot.GetValueOrDefault(c.Pid), c.Pid, c.Remote, c.Port, c.LocalPort,
                        reason: "sampled TCP table; short-lived connections may be missed");
                foreach (var c in connections.Except(next)) Network(c, "network.close", previous);
                foreach (var c in next.Except(connections)) Network(c, "network.connect", current);
                previous = current;
                connections = next;
                if (tick++ % 2 == 0) metrics.Sample(current.Values);
            } while (timer.WaitForNextTickAsync(stop).AsTask().GetAwaiter().GetResult());
        }
        finally { foreach (var watcher in watchers) watcher.Dispose(); }
    }
}

class Metrics(Events events)
{
    Dictionary<string, (long stamp, double cpu)> previous = new();
    public void Sample(IEnumerable<Proc> processes)
    {
        var next = new Dictionary<string, (long, double)>();
        foreach (var p in processes.Where(p => p.Provider != null))
        {
            try
            {
                using var proc = Process.GetProcessById(p.Pid);
                if (new DateTimeOffset(proc.StartTime).ToUnixTimeMilliseconds() != p.Start) continue;
                var stamp = Stopwatch.GetTimestamp();
                var cpu = proc.TotalProcessorTime.TotalSeconds;
                next[p.Key] = (stamp, cpu);
                if (!previous.TryGetValue(p.Key, out var last)) continue;
                double percent = 100 * (cpu - last.cpu) / Stopwatch.GetElapsedTime(last.stamp, stamp).TotalSeconds
                    / Environment.ProcessorCount;
                events.Emit("resource", "resource.sample", "metric", "cpu-working-set", p,
                    bytes: proc.WorkingSet64, detail: FormattableString.Invariant($"cpu_percent={percent:F2}"));
            }
            catch (Exception e) when (e is Win32Exception or InvalidOperationException or ArgumentException) { }
        }
        previous = next;
    }
}
