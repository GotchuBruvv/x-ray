using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;

/// <summary>
/// Shows X-RAY what this computer is doing. Read-only while watching: the only thing it accepts from the app is the end of
/// the pipe, which makes it exit. Nothing is written to disk and nothing leaves the computer.
///   watch --pipe NAME --token TOKEN --parent PID   (runs with or without administrator rights)
///   once                                           (one snapshot on stdout, for tests)
///   who PID STARTED                                (its name and place)
///   stop|pause|resume|slow|normal PID STARTED --keep PID  (one action on one program, never elevated by X-RAY)
///   apps / installed PATH / uninstall ID           (installed programs; the one a file belongs to; starts its own uninstaller)
///   service stop|disable|enable|delete NAME        (needs administrator rights; refuses what came with Windows)
/// </summary>
static class Program
{
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetNamedPipeServerProcessId(IntPtr pipe, out uint pid);

    static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        try
        {
            switch (args.Length > 0 ? args[0] : "")
            {
                case "watch": return Watch(Arg(args, "--pipe"), Arg(args, "--token"), uint.Parse(Arg(args, "--parent")));
                case "once":
                    var one = new Snapshots(null);
                    one.Take(); Thread.Sleep(600);
                    Console.WriteLine(one.Take());
                    return 0;
                case "stop": case "pause": case "resume": case "slow": case "normal":
                    Console.WriteLine(Actions.Run(args[0], int.Parse(args[1]), long.Parse(args[2]), int.Parse(Arg(args, "--keep"))));
                    return 0;
                case "list":
                    // pid, parent, program, started, memory, paused
                    Console.WriteLine("[" + string.Join(",", System.Linq.Enumerable.Select(Native.Processes(), p => $"[{p.Pid},{p.Parent},{Json.Str(p.Name)},{p.Start},{p.Memory},{(p.Paused ? 1 : 0)}]")) + "]");
                    return 0;
                case "installed":
                    Console.WriteLine(Programs.Find(args[1])?.ToJson() ?? "null");
                    return 0;
                case "apps": Console.WriteLine("[" + string.Join(",", System.Linq.Enumerable.Select(Programs.All(), x => x.ToJson())) + "]"); return 0;
                case "uninstall": Console.WriteLine(Programs.Uninstall(args[1])); return 0;
                case "service": return ServiceActions.Run(args[1], args[2]);
                case "who": Console.WriteLine(Actions.Who(int.Parse(args[1]), long.Parse(args[2]))); return 0;
                default: Console.Error.WriteLine("See Program.cs for usage."); return 2;
            }
        }
        catch (Exception e) { Console.Error.WriteLine(e.GetType().Name + ": " + e.Message); return 1; }
    }

    static string Arg(string[] args, string name)
    {
        var i = Array.IndexOf(args, name);
        return i > 0 && i + 1 < args.Length ? args[i + 1] : throw new ArgumentException("missing " + name);
    }

    static int Watch(string name, string token, uint parent)
    {
        using var pipe = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous, TokenImpersonationLevel.Identification);
        pipe.Connect(10_000);
        // Another program could have taken the pipe name: only talk to the app that started this helper.
        if (!GetNamedPipeServerProcessId(pipe.SafePipeHandle.DangerousGetHandle(), out var server) || server != parent) return 4;
        var done = new ManualResetEventSlim();
        var reader = new Thread(() =>
        {
            var b = new byte[64];
            try { while (pipe.Read(b, 0, b.Length) > 0) { } } catch { }
            done.Set(); // the app closed the pipe or went away
        }) { IsBackground = true };
        reader.Start();

        using var admin = WindowsIdentity.GetCurrent();
        var elevated = new WindowsPrincipal(admin).IsInRole(WindowsBuiltInRole.Administrator);
        var writer = new StreamWriter(pipe, new UTF8Encoding(false), 1 << 16) { NewLine = "\n" };
        Trace? trace = null;
        string problem = "";
        if (elevated) try { trace = new Trace(); } catch (Exception e) { problem = e.Message; }
        try
        {
            writer.WriteLine("{\"hello\":1,\"token\":" + Json.Str(token) + ",\"admin\":" + (elevated ? "true" : "false") + ",\"trace\":" + (trace != null ? "true" : "false") + ",\"problem\":" + Json.Str(problem) + "}");
            writer.Flush();
            var snaps = new Snapshots(trace);
            while (!done.Wait(1000) && (trace == null || !trace.Broken)) { writer.WriteLine(snaps.Take()); writer.Flush(); }
        }
        catch (IOException) { /* the app went away */ }
        finally { trace?.Dispose(); }
        return 0;
    }
}

static class Json
{
    public static string Str(string s)
    {
        var b = new StringBuilder(s.Length + 2).Append('"');
        foreach (var c in s)
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c < 0x20 || c >= 0xD800 && c <= 0xDFFF || c == 0x2028 || c == 0x2029) b.Append("\\u").Append(((int)c).ToString("x4"));
            else b.Append(c);
        return b.Append('"').ToString();
    }
}
