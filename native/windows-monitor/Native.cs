using System;
using System.Collections.Generic;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;

/// <summary>The Windows calls behind the snapshots. They list every program, not only the user's own, without extra rights.</summary>
static class Native
{
    public struct Proc { public int Pid, Parent; public string Name; public long Start, Cpu, Memory, Read, Written; public bool Paused; }
    public struct Conn { public int Pid, Port; public IPAddress Ip; public bool Open; }

    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int cls, IntPtr buf, int len, out int need);
    [DllImport("iphlpapi.dll")] static extern uint GetExtendedTcpTable(IntPtr buf, ref int size, bool sort, int family, int cls, int reserved);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);
    [StructLayout(LayoutKind.Sequential)] struct MemoryStatus { public uint Length, Load; public ulong Total, Free, TotalPage, FreePage, TotalVirtual, FreeVirtual, Extended; }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref MemoryStatus m);

    static int size = 1 << 20;

    public static List<Proc> Processes()
    {
        while (true)
        {
            var buf = Marshal.AllocHGlobal(size);
            try
            {
                var r = NtQuerySystemInformation(5, buf, size, out var need);
                if (r == unchecked((int)0xC0000004)) { size = Math.Max(need, size) + (1 << 18); continue; }
                if (r != 0) throw new InvalidOperationException("process list 0x" + r.ToString("x"));
                var list = new List<Proc>(400);
                for (var at = buf; ; )
                {
                    // SYSTEM_PROCESS_INFORMATION, 64-bit
                    var threads = Marshal.ReadInt32(at, 4);
                    int len = Marshal.ReadInt16(at, 56);
                    var name = Marshal.ReadIntPtr(at, 64);
                    var pid = (int)Marshal.ReadInt64(at, 80);
                    var created = Marshal.ReadInt64(at, 32);
                    var paused = threads > 0 && pid > 4;
                    for (var i = 0; paused && i < threads; i++) // SYSTEM_THREAD_INFORMATION: state 5 = waiting, reason 5 = suspended
                        paused = Marshal.ReadInt32(at, 256 + i * 80 + 68) == 5 && Marshal.ReadInt32(at, 256 + i * 80 + 72) == 5;
                    list.Add(new Proc
                    {
                        Pid = pid, Parent = (int)Marshal.ReadInt64(at, 88), Name = len > 0 && name != IntPtr.Zero ? Marshal.PtrToStringUni(name, len / 2) : pid == 0 ? "Idle" : "System",
                        Start = created > 0 ? DateTimeOffset.FromFileTime(created).ToUnixTimeMilliseconds() : 0,
                        Cpu = Marshal.ReadInt64(at, 40) + Marshal.ReadInt64(at, 48), Memory = Marshal.ReadInt64(at, 8),
                        Read = Marshal.ReadInt64(at, 232), Written = Marshal.ReadInt64(at, 240), Paused = paused,
                    });
                    var next = Marshal.ReadInt32(at, 0);
                    if (next == 0) return list;
                    at = IntPtr.Add(at, next);
                }
            }
            finally { Marshal.FreeHGlobal(buf); }
        }
    }

    public static List<Conn> Tcp()
    {
        var list = new List<Conn>();
        foreach (var v6 in new[] { false, true })
        {
            int len = 1 << 16;
            for (var tries = 0; tries < 4; tries++)
            {
                var buf = Marshal.AllocHGlobal(len);
                try
                {
                    var r = GetExtendedTcpTable(buf, ref len, false, v6 ? 23 : 2, 5, 0);
                    if (r == 122) { len += 1 << 14; continue; }
                    if (r != 0) break;
                    int n = Marshal.ReadInt32(buf), row = v6 ? 56 : 24;
                    for (var i = 0; i < n; i++)
                    {
                        var p = IntPtr.Add(buf, 4 + i * row);
                        var state = Marshal.ReadInt32(p, v6 ? 48 : 0);
                        if (state == 2) continue; // only waiting for someone to connect
                        IPAddress ip;
                        if (v6) { var a = new byte[16]; Marshal.Copy(IntPtr.Add(p, 24), a, 0, 16); ip = Trace.Plain(new IPAddress(a)); }
                        else ip = new IPAddress((uint)Marshal.ReadInt32(p, 12) & 0xFFFFFFFF);
                        var port = Marshal.ReadInt32(p, v6 ? 44 : 16) & 0xFFFF;
                        list.Add(new Conn { Ip = ip, Port = (port & 0xFF) << 8 | port >> 8, Pid = Marshal.ReadInt32(p, v6 ? 52 : 20), Open = state == 5 });
                    }
                    break;
                }
                finally { Marshal.FreeHGlobal(buf); }
            }
        }
        return list;
    }

    public static (long used, long total) Memory()
    {
        var m = new MemoryStatus { Length = (uint)Marshal.SizeOf(typeof(MemoryStatus)) };
        return GlobalMemoryStatusEx(ref m) ? ((long)(m.Total - m.Free), (long)m.Total) : (0, 0);
    }

    public static string PathOf(int pid)
    {
        var h = OpenProcess(0x1000, false, pid);
        if (h == IntPtr.Zero) return "";
        try { var s = new StringBuilder(1024); var n = s.Capacity; return QueryFullProcessImageName(h, 0, s, ref n) ? s.ToString() : ""; }
        finally { CloseHandle(h); }
    }
}
