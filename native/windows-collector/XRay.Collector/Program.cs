using System.Security.Principal;
using System.Text;
using System.Text.Json;

Console.OutputEncoding = new UTF8Encoding(false);
const string usage = "xray-collector --mode etw|poll --roots <dir;dir> [--pid-filter <pid,...>] [--duration <sec>]";
using var stop = new CancellationTokenSource();
try
{
    var options = new Dictionary<string, string>();
    for (int i = 0; i < args.Length; i += 2)
    {
        if (i + 1 == args.Length || args[i] is not ("--mode" or "--roots" or "--pid-filter" or "--duration")
            || !options.TryAdd(args[i], args[i + 1])) throw new ArgumentException();
    }
    var mode = options.GetValueOrDefault("--mode");
    var roots = (options.GetValueOrDefault("--roots") ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries)
        .Select(r => Path.TrimEndingDirectorySeparator(Path.GetFullPath(r))).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
    if (mode is not ("etw" or "poll") || roots.Length == 0 || !roots.All(Directory.Exists))
        throw new ArgumentException();
    int Positive(string s) => int.TryParse(s, out int n) && n > 0 ? n : throw new ArgumentException();
    var filter = options.GetValueOrDefault("--pid-filter")?.Split(',').Select(Positive).ToHashSet();
    if (options.TryGetValue("--duration", out var seconds)) stop.CancelAfter(TimeSpan.FromSeconds(Positive(seconds)));
    var events = new Events(roots, filter, Console.Out);
    using var identity = WindowsIdentity.GetCurrent();
    if (mode == "etw" && !new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator))
    {
        events.Emit("etw", "adapter.status", "none", "etw", error: true,
            detail: "permission_required: ETW kernel session needs elevation");
        return 3;
    }

    Console.CancelKeyPress += (_, e) => { e.Cancel = true; stop.Cancel(); };
    _ = Task.Run(() =>
    {
        try
        {
            while (Console.ReadLine() is string line)
            {
                try
                {
                    using var doc = JsonDocument.Parse(line);
                    if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                        doc.RootElement.TryGetProperty("cmd", out var cmd) && cmd.ValueEquals("stop")) break;
                }
                catch (JsonException) { }
            }
        }
        finally { stop.Cancel(); }
    });
    if (mode == "poll") Poll.Run(events, roots, stop.Token);
    else Etw.Run(events, stop.Token);
}
catch (OperationCanceledException) when (stop.IsCancellationRequested) { }
catch (ArgumentException) { Console.Error.WriteLine(usage); return 2; }
catch (Exception e) { Console.Error.WriteLine($"Collector failed ({e.GetType().Name}, {e.HResult:X8})"); return 1; }
return 0;
