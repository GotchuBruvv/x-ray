using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Security.Principal;
using System.Text.Json;
using Xunit;

public class Tests
{
    [Theory]
    [InlineData("Claude.exe", "claude-code")]
    [InlineData("codex.exe", "codex")]
    [InlineData("agy.exe", "antigravity")]
    [InlineData("Antigravity.exe", "antigravity")]
    [InlineData("gemini", "gemini-cli")]
    [InlineData("opencode", "opencode")]
    [InlineData("Cursor.exe", "cursor")]
    [InlineData("ollama.exe", "ollama")]
    [InlineData("LM Studio.exe", "lmstudio")]
    [InlineData("other.exe", null)]
    public void Provider(string name, string? expected) => Assert.Equal(expected, Proc.Identify(name));

    [Fact]
    public void Reuse()
    {
        var first = new Proc(12, 1, 100, "codex.exe");
        var second = new Proc(12, 1, 200, "cmd.exe");
        Assert.NotEqual(first.Key, second.Key);
        var child = new Proc(13, 12, 150, "cmd.exe");
        child.Resolve(new() { [12] = second });
        Assert.Null(child.ParentKey);
        child.Resolve(new() { [12] = first });
        Assert.Equal("codex", child.Provider);
        Assert.Equal("descendant of codex.exe pid 12", child.Inherited);
    }

    [Fact]
    public void Redaction() => Assert.Equal("safe " + string.Join(" ", Enumerable.Repeat("[redacted]", 6)),
        Events.Redact("safe sk-abc ghp_123 Bearer abc.def KEY=value --token=\"a b\" API_KEY=secret"));

    [Fact]
    public void Paths()
    {
        var e = new Events([@"C:\root"], null, TextWriter.Null);
        Assert.True(e.Allowed(@"C:\ROOT\a\..\b"));
        Assert.False(e.Allowed(@"C:\root\..\hidden"));
        Assert.False(e.Allowed(@"C:\root2\x"));
        Assert.False(e.Allowed("relative"));
    }

    [Fact]
    public void Envelope()
    {
        var buffer = new StringWriter();
        new Events([], null, buffer).Emit("etw", "process.exit", "process", "test",
            new Proc(22, 1, 120, "codex.exe"), exit: 0, detail: "KEY=secret");
        var obj = JsonSerializer.Deserialize<JsonElement>(buffer.ToString());
        void Fields(JsonElement element, string names) => Assert.Equal(names.Split(' ').Order(),
            element.EnumerateObject().Select(x => x.Name).Order());
        Fields(obj, "schema_version event_id source_event_id captured_at occurred_at source source_version device_id kind actor project_id resource operation evidence privacy links");
        Fields(obj.GetProperty("actor"), "provider session_id agent_id process_key model");
        Fields(obj.GetProperty("resource"), "type id display");
        Fields(obj.GetProperty("operation"), "status exit_code detail");
        Fields(obj.GetProperty("evidence"), "classification confidence reason");
        Fields(obj.GetProperty("privacy"), "redacted content_retained");
        Fields(obj.GetProperty("links"), "parent_process_key tool_use_id pid ppid image remote_addr remote_port local_port path_from");
        Assert.Equal(1, obj.GetProperty("schema_version").GetInt32());
        Assert.DoesNotContain("secret", buffer.ToString());
    }

    static Process Start(string mode, string root)
    {
        var start = new ProcessStartInfo(Path.Combine(Environment.GetEnvironmentVariable("DOTNET_ROOT") ??
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "dotnet"), "dotnet.exe"))
        {
            UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true,
            ArgumentList = { typeof(Events).Assembly.Location, "--mode", mode, "--roots", root, "--duration", "25" }
        };
        return Process.Start(start)!;
    }

    public class NonAdminFact : FactAttribute
    {
        public NonAdminFact()
        {
            using var identity = WindowsIdentity.GetCurrent();
            if (new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator)) Skip = "Elevated";
        }
    }

    [NonAdminFact]
    public async Task Permission()
    {
        using var collector = Start("etw", Path.GetTempPath());
        var line = await collector.StandardOutput.ReadToEndAsync();
        await collector.WaitForExitAsync();
        Assert.Equal(3, collector.ExitCode);
        var e = JsonSerializer.Deserialize<JsonElement>(line);
        Assert.Equal("adapter.status", e.GetProperty("kind").GetString());
        Assert.Equal("error", e.GetProperty("operation").GetProperty("status").GetString());
        Assert.Equal("permission_required: ETW kernel session needs elevation",
            e.GetProperty("operation").GetProperty("detail").GetString());
    }

    [Fact]
    public void SamplesOnlyIdentifiedProcesses()
    {
        using var self = Process.GetCurrentProcess();
        var start = new DateTimeOffset(self.StartTime).ToUnixTimeMilliseconds();
        var buffer = new StringWriter();
        var metrics = new Metrics(new Events([], null, buffer));
        Proc[] processes = [new(self.Id, 1, start, "codex.exe"), new(self.Id, 1, start, "other.exe")];
        metrics.Sample(processes);
        metrics.Sample(processes);
        var e = JsonSerializer.Deserialize<JsonElement>(buffer.ToString());
        Assert.Equal("resource.sample", e.GetProperty("kind").GetString());
        Assert.True(e.GetProperty("operation").GetProperty("bytes").GetInt64() > 0);
        Assert.StartsWith("cpu_percent=", e.GetProperty("operation").GetProperty("detail").GetString());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PollLifecycle(bool ipv6)
    {
        var root = Directory.CreateTempSubdirectory();
        using var collector = Start("poll", root.FullName);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(18));
        var seen = new List<JsonElement>();
        async Task<JsonElement> Expect(string kind, Func<JsonElement, bool> match)
        {
            while (true)
            {
                foreach (var item in seen)
                    if (item.GetProperty("kind").GetString() == kind && match(item)) return item;
                string? line;
                try { line = await collector.StandardOutput.ReadLineAsync(timeout.Token); }
                catch (OperationCanceledException) { throw new Exception("Timed out waiting for " + kind); }
                Assert.NotNull(line);
                seen.Add(JsonSerializer.Deserialize<JsonElement>(line));
            }
        }
        bool Pid(JsonElement e, int pid) => e.GetProperty("links").GetProperty("pid").GetInt32() == pid;
        try
        {
            await Expect("process.start", e => Pid(e, collector.Id));
            using var helper = Process.Start(new ProcessStartInfo("cmd.exe", "/d /c ping -n 5 127.0.0.1 >nul")
                { UseShellExecute = false, CreateNoWindow = true })!;
            var a = Path.Combine(root.FullName, "a.txt");
            var b = Path.Combine(root.FullName, "b.txt");
            File.WriteAllText(a, "test");
            File.AppendAllText(a, "more");
            File.Move(a, b);
            File.Delete(b);
            var address = ipv6 ? IPAddress.IPv6Loopback : IPAddress.Loopback;
            using var listener = new TcpListener(address, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            using var client = new TcpClient(address.AddressFamily);
            await client.ConnectAsync(address, port);
            using var server = await listener.AcceptTcpClientAsync();
            bool Socket(JsonElement e) => Pid(e, Environment.ProcessId)
                && e.GetProperty("links").GetProperty("remote_port").GetInt32() == port;
            var connection = await Expect("network.connect", Socket);
            Assert.Equal(address.ToString(), connection.GetProperty("links").GetProperty("remote_addr").GetString());
            client.Close();
            server.Close();
            var start = await Expect("process.start", e => Pid(e, helper.Id));
            Assert.Equal(Environment.ProcessId, start.GetProperty("links").GetProperty("ppid").GetInt32());
            foreach (var kind in new[] { "create", "write", "rename", "delete" })
            {
                var file = await Expect("file." + kind, e => e.GetProperty("resource").GetProperty("id").GetString()
                    == (kind is "create" or "write" ? a : b));
                Assert.Equal(JsonValueKind.Null, file.GetProperty("actor").GetProperty("provider").ValueKind);
                if (kind == "rename") Assert.Equal(a, file.GetProperty("links").GetProperty("path_from").GetString());
            }
            await Expect("network.close", Socket);
            var end = await Expect("process.exit", e => Pid(e, helper.Id));
            Assert.Equal(start.GetProperty("actor").GetProperty("process_key").GetString(),
                end.GetProperty("actor").GetProperty("process_key").GetString());
            if (ipv6) collector.StandardInput.Close();
            else await collector.StandardInput.WriteLineAsync("{\"cmd\":\"stop\"}");
            await collector.StandardOutput.ReadToEndAsync(timeout.Token);
            await collector.WaitForExitAsync(timeout.Token);
            Assert.Equal(0, collector.ExitCode);
        }
        finally
        {
            if (!collector.HasExited) collector.Kill();
            root.Delete(true);
        }
    }
}
