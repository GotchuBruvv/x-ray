# `@xray/mcp-server`

Local, **read-only** stdio MCP server (`xray`) that lets a user-authorized agent session query X-RAY's saved, already-redacted metadata. X-RAY no longer saves live activity, so that means imports and recordings made by alpha.11 or older.

## Security & scoping guarantees

- **Strictly read-only SQLite:** opens the database with `new DatabaseSync(path, { readOnly: true })`. Never creates files, never changes journal mode, never writes, and never touches the network.
- **Explicit scope required:** the server **refuses to start** unless you pass either:
  - `--only-session <session-id>` (recommended) — restricts every tool to that single session ID (or agent node ID). Child-process events attributed to that session by the graph reducer are included; other sessions' events are excluded, capture counts are scoped to that session, and other agents in `overlaps` are masked as `[other-session]`.
  - `--allow-all` — explicit opt-in to allow querying all recorded sessions.
  - Passing both flags is rejected.
- **Redacted, bounded metadata:** returns plain JSON text content with Zod-validated inputs, item limits (`<= 200`), and a `64 KiB` serialized JSON response cap (`truncated: true` when trimmed). Raw command details, links, and reasons are omitted from activity listings, and `redactString` is reapplied defensively.

See [docs/PRIVACY.md](../../docs/PRIVACY.md) for what X-RAY records and omits.

## Build

```sh
pnpm --filter @xray/mcp-server build
```

This bundles `src/index.ts` to `dist/index.mjs` using `esbuild` (keeping `@modelcontextprotocol/sdk`, `zod`, and `node:*` external).

> **Why build before running with `node`?** `@xray/graph` uses a TypeScript parameter property (`constructor(public checkpointEvery = 400)`), which Node's strip-only TypeScript mode rejects (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`). Running `dist/index.mjs` works directly on Node 22+ (with `node:sqlite`).

## CLI usage

```sh
# Scoped to a single session (recommended)
node <repo>/packages/mcp-server/dist/index.mjs --only-session <session-id> [--db <path>]

# Explicitly allow all sessions
node <repo>/packages/mcp-server/dist/index.mjs --allow-all [--db <path>]

# Show help
node <repo>/packages/mcp-server/dist/index.mjs --help
```

Default `--db` path:
- Windows: `%APPDATA%\X-RAY\data\xray.sqlite`
- macOS: `~/Library/Application Support/X-RAY/data/xray.sqlite`
- Linux: `${XDG_CONFIG_HOME:-~/.config}/X-RAY/data/xray.sqlite`

## Tools

All tools are annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.

| Tool | Arguments | Purpose |
| --- | --- | --- |
| `list_captures` | `{ limit? <= 200 }` | List recorded captures and event counts (scoped when `--only-session` is set). |
| `list_sessions` | `{ capture_id? }` | Return `sessionStats` from the reduced activity graph (up to 100 file names per session). |
| `session_activity` | `{ session_id, limit? <= 200, capture_id? }` | Events for one actor: `kind`, `occurred_at`, `resource_display`, `status`, `classification`, `confidence`, `attributed_via`. Most recent events in chronological order. |
| `file_history` | `{ path_substring, limit? <= 200, capture_id? }` | File metadata events matching `path_substring` (case-insensitive, normalized slashes). Most recent events in chronological order. |
| `overlaps` | `{ capture_id? }` | Concurrent write overlaps detected by the graph reducer. In `--only-session` mode, only overlaps involving that session are returned and other agents are masked as `[other-session]`. |

## Client setup

### Claude Code

Verified with `claude mcp add --help` (`claude mcp add [options] <name> <commandOrUrl> [args...]`):

```sh
# Scoped to one session (recommended)
claude mcp add xray -- node <path>/packages/mcp-server/dist/index.mjs --only-session <session-id>

# With an explicit DB path
claude mcp add xray -- node <path>/packages/mcp-server/dist/index.mjs --db <path-to-xray.sqlite> --only-session <session-id>

# All sessions (explicit opt-in)
claude mcp add xray -- node <path>/packages/mcp-server/dist/index.mjs --allow-all
```

Pass `-s user` or `-s project` before `--` to choose the Claude Code configuration scope (default is `local`).

### Codex

Add an entry to `~/.codex/config.toml`:

```toml
[mcp_servers.xray]
command = "node"
args = ["<path>/packages/mcp-server/dist/index.mjs", "--only-session", "<session-id>"]
```

To point at a non-default database file, include `"--db", "<path-to-xray.sqlite>"` in `args`. To explicitly allow all sessions instead of scoping to one, replace `"--only-session", "<session-id>"` with `"--allow-all"`.

## Privacy: what leaves your computer

The server itself makes no network calls. But whatever a tool returns goes to the agent that asked, and a cloud agent sends it on to its model provider. That includes file names, tool names, hosts and timestamps from your recordings. Use `--only-session` so an agent sees only its own activity, and use `--allow-all` only with agents you trust with every recorded session.
