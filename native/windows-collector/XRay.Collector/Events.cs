using System.Text.Json;
using System.Text.RegularExpressions;

record Proc(int Pid, int Parent, long Start, string Image)
{
    public string Key => $"{Environment.MachineName}:{Pid}:{Start}";
    public string? Provider { get; private set; } = Identify(Image);
    public string? ParentKey { get; private set; }
    public string? Inherited { get; private set; }

    public static string? Identify(string image) => Path.GetFileNameWithoutExtension(image).ToLowerInvariant() switch
    {
        "claude" => "claude-code", "codex" => "codex", "agy" or "antigravity" => "antigravity",
        "gemini" => "gemini-cli", "opencode" => "opencode", "cursor" => "cursor",
        "ollama" => "ollama", "lm studio" => "lmstudio", _ => null
    };

    public void Resolve(Dictionary<int, Proc> all)
    {
        var current = this;
        var seen = new HashSet<int> { Pid };
        while (all.TryGetValue(current.Parent, out var parent) && seen.Add(parent.Pid)
            && parent.Start <= current.Start)
        {
            if (current == this) ParentKey = parent.Key;
            if (Provider != null) return;
            if (parent.Provider != null)
            {
                Provider = parent.Provider;
                Inherited = $"descendant of {parent.Image} pid {parent.Pid}";
                return;
            }
            current = parent;
        }
    }
}

class Events(string[] roots, HashSet<int>? filter, TextWriter output)
{
    static readonly Regex Secrets = new(
        @"(?i)\bBearer\s+\S+|(?:sk-|ghp_)[\w.-]+|(?:--token|\b\w*KEY)\s*=\s*(?:""[^""]*""|'[^']*'|\S+)",
        RegexOptions.NonBacktracking);

    public static string Redact(string value) => Secrets.Replace(value, "[redacted]");
    public bool Allowed(string path)
    {
        if (!Path.IsPathFullyQualified(path)) return false;
        var full = Path.GetFullPath(path);
        return roots.Any(root => full.Equals(root, StringComparison.OrdinalIgnoreCase)
            || full.StartsWith(Path.TrimEndingDirectorySeparator(root).TrimEnd('\\') + "\\",
                StringComparison.OrdinalIgnoreCase));
    }

    public void FileEvent(string source, string kind, string path, Proc? p = null, int? pid = null,
        string? from = null, long? bytes = null)
    {
        if (!Allowed(path)) return;
        Emit(source, "file." + kind, "file", Path.GetFullPath(path), p, pid, bytes: bytes,
            from: from != null && Allowed(from) ? Path.GetFullPath(from) : null,
            reason: source == "fallback.fs" ? "FileSystemWatcher reports changes without process identity" : null);
    }

    public void Emit(string source, string kind, string type, string id, Proc? p = null,
        int? pid = null, string? remote = null, int? port = null, int? local = null,
        long? bytes = null, string? from = null, string? reason = null, string detail = "",
        int? exit = null, bool error = false, DateTime? occurred = null)
    {
        pid ??= p?.Pid;
        if (pid != null && filter != null && !filter.Contains(pid.Value)) return;
        var now = DateTime.UtcNow;
        var uuid = Guid.NewGuid();
        var operation = new Dictionary<string, object> {
            ["status"] = error ? "error" : "observed", ["detail"] = Redact(detail)
        };
        if (bytes.HasValue) operation["bytes"] = bytes.Value;
        if (exit.HasValue) operation["exit_code"] = exit.Value;
        var line = JsonSerializer.Serialize(new {
            schema_version = 1, event_id = $"evt_{uuid}", source_event_id = $"{source}:{uuid}",
            captured_at = now, occurred_at = occurred?.ToUniversalTime() ?? now, source,
            source_version = "1", device_id = Environment.MachineName, kind,
            actor = new { provider = p?.Provider, session_id = (string?)null, agent_id = (string?)null,
                process_key = p?.Key, model = (string?)null },
            project_id = (string?)null,
            resource = new { type, id, display = type == "process" ? p?.Image ?? id : id },
            operation,
            evidence = new { classification = error ? "unavailable" : "os-observed",
                confidence = p?.Provider == null ? "unknown" : p.Inherited != null ? "probable" : "exact",
                reason = reason ?? p?.Inherited ?? (p?.Provider == null ? "No identified provider" : "Matched image name") },
            privacy = new { redacted = true, content_retained = false },
            links = new { parent_process_key = p?.ParentKey, tool_use_id = (string?)null, pid,
                ppid = p?.Parent, image = p?.Image, remote_addr = remote, remote_port = port,
                local_port = local, path_from = from }
        });
        lock (output) { output.WriteLine(line); output.Flush(); }
    }
}
