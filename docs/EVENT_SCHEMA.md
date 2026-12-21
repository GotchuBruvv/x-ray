# X-RAY normalized event envelope (schema_version 1)

Every collector, adapter and importer emits newline-delimited JSON (NDJSON), one envelope per line, UTF-8.
Unknown raw provider payloads are never forwarded: map to these fields or drop.

```json
{
  "schema_version": 1,
  "event_id": "evt_<ulid-or-uuid>",
  "source_event_id": "<source>:<stable id for dedup>",
  "captured_at": "ISO-8601 UTC",
  "occurred_at": "ISO-8601 UTC",
  "source": "fixture | etw | fallback.process | fallback.fs | fallback.net | claude-code.hook | codex.exec-json | antigravity.import | git | resource | xray",
  "source_version": "string",
  "device_id": "string",
  "kind": "<see list>",
  "actor": {
    "provider": "claude-code | codex | antigravity | gemini-cli | opencode | cursor | copilot | ollama | lmstudio | unknown | null",
    "session_id": "string | null",
    "agent_id": "string | null",
    "process_key": "<device>:<pid>:<process start time ms> | null",
    "model": "string | null"
  },
  "project_id": "string | null",
  "resource": { "type": "file | directory | process | host | tool | command | session | artifact | repo | metric | none", "id": "string", "display": "string" },
  "operation": { "status": "attempted | observed | ok | error | reported", "bytes": 0, "exit_code": 0, "duration_ms": 0, "detail": "short redacted string" },
  "evidence": { "classification": "provider-reported | os-observed | browser-observed | inferred | unavailable | fixture", "confidence": "exact | probable | ambiguous | unknown", "reason": "plain text" },
  "privacy": { "redacted": true, "content_retained": false },
  "links": { "parent_process_key": "string|null", "tool_use_id": "string|null", "pid": 0, "ppid": 0, "image": "exe name only", "remote_addr": "ip", "remote_port": 0, "local_port": 0, "path_from": "string|null" }
}
```

All fields except `links` and optional numeric fields in `operation` are required (use `null` where unknown).

## kinds
process.start, process.exit, file.open, file.read, file.write, file.create, file.rename, file.delete,
network.connect, network.close, network.bytes, tool.start, tool.end, tool.error, session.start, session.end,
plan.reported, search.reported, web.visit.reported, web.result.reported, artifact.reported, context.reported, usage.reported,
git.status, git.diff_summary, resource.sample, capture.gap, adapter.status, link.inferred

## Correlation

When a provider reports a mutation on the same path within 3 seconds after a
watcher change, the watcher appends one `link.inferred` per unmatched observation.
It retains the last 5,000 unmatched changes by default. The link carries the
provider actor, the scoped watcher file and `inferred` / `probable` evidence.
For this kind alone, `links.path_from` holds the watcher event ID. The detail is
`watcher event <id> attributed to <provider> <event id>`. Replay moves the
observation to the provider edge without counting the link as another file change.
When the provider arrives first, the watcher records the inference directly.

For Claude Code and Codex, the graph derives a probable `OBSERVED_IN` edge
from an unclaimed OS root to a session on the same device and provider when
the process launched from 10 seconds before through 2 seconds after session start.
The process records the session ID in `meta.linked_session`. Multiple candidates
set `meta.link_confidence` to `ambiguous` on the session and candidate processes
and produce no edge. The graph retains separate OS and provider actors.

## Web references

`search.reported` is a query. `web.result.reported` is a page the search returned (`links.query` names the search, `operation.detail`
holds the provider's short excerpt). `web.visit.reported` is a page the agent opened. A result is never shown as opened. `links.title` is the
page title and `links.asked` is what the agent asked the page. Addresses keep only scheme, host and path. Pages found in shell commands
(`curl`, `wget`, `Invoke-WebRequest`) are `probable`: the command shows the request, not the response.

## Rules
- Never key processes on PID alone: process_key = device:pid:start-time.
- Paths: only inside authorized roots; otherwise drop the event. Never read file contents.
- Never emit env vars, cookies, auth headers, command-line secrets (redact `--token=...`, `KEY=...`, `Bearer ...`, `sk-...`, `ghp_...`).
- `fixture` classification is only for synthetic data.
