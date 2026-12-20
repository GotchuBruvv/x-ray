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
  "evidence": { "classification": "provider-reported | os-observed | inferred | unavailable | fixture", "confidence": "exact | probable | ambiguous | unknown", "reason": "plain text" },
  "privacy": { "redacted": true, "content_retained": false },
  "links": { "parent_process_key": "string|null", "tool_use_id": "string|null", "pid": 0, "ppid": 0, "image": "exe name only", "remote_addr": "ip", "remote_port": 0, "local_port": 0, "path_from": "string|null" }
}
```

All fields except `links` and optional numeric fields in `operation` are required (use `null` where unknown).

## kinds
process.start, process.exit, file.open, file.read, file.write, file.create, file.rename, file.delete,
network.connect, network.close, network.bytes, tool.start, tool.end, tool.error, session.start, session.end,
plan.reported, search.reported, web.visit.reported, artifact.reported, context.reported, usage.reported,
git.status, git.diff_summary, resource.sample, capture.gap, adapter.status

## Rules
- Never key processes on PID alone: process_key = device:pid:start-time.
- Paths: only inside authorized roots; otherwise drop the event. Never read file contents.
- Never emit env vars, cookies, auth headers, command-line secrets (redact `--token=...`, `KEY=...`, `Bearer ...`, `sk-...`, `ghp_...`).
- `fixture` classification is only for synthetic data.
