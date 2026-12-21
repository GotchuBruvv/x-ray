# Local Read-Only MCP Server (ROADMAP #8)

X-RAY ships an optional stdio MCP server (`@xray/mcp-server`, server name `xray`) that lets a user-authorized agent session inspect saved, already-redacted metadata read-only.

> X-RAY no longer saves live activity. This server therefore finds only imports and recordings made by alpha.11 or older. It cannot see what the live view shows.

See [packages/mcp-server/README.md](../packages/mcp-server/README.md) for build steps, tool definitions, and Claude Code / Codex configuration.

## Design choices

1. **Read-only SQLite access:** opens `xray.sqlite` via `new DatabaseSync(path, { readOnly: true })`. Write statements (`CREATE`, `INSERT`, `UPDATE`, `DELETE`) fail at the SQLite layer.
2. **Fail-closed scoping:** the CLI refuses to start without either `--only-session <id>` or an explicit `--allow-all` flag. In `--only-session` mode:
   - `list_captures` omits captures with no events for that session and reports only the scoped event count.
   - `list_sessions` returns only that session's stats.
   - `session_activity` rejects requests for any other session ID.
   - `file_history` filters out events belonging to other sessions.
   - `overlaps` returns only conflicts involving that session and replaces other agents' identifiers with `[other-session]`.
3. **Bounded metadata output:** inputs are validated with Zod (`limit <= 200`), and JSON responses are capped at 64 KiB (`truncated: true` when trimmed). Activity responses omit raw `detail`, `links`, and `reason` strings.
4. **No network, no mutation:** stdio transport only; the server never opens sockets or modifies X-RAY state.

See [PRIVACY.md](PRIVACY.md) for capture-side redaction limits and retention.

## Privacy: what leaves your computer

The server itself makes no network calls. But whatever a tool returns goes to the agent that asked, and a cloud agent sends it on to its model provider. That includes file names, tool names, hosts and timestamps from your recordings. Use `--only-session` so an agent sees only its own activity, and use `--allow-all` only with agents you trust with every recorded session.
