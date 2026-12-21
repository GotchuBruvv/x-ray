#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defaultDbPath, openReadOnlyDb } from "./db.ts";
import { registerTools } from "./tools.ts";

export {
  createToolHandlers,
  registerTools,
  listCaptures,
  listSessions,
  sessionActivity,
  fileHistory,
  overlaps,
  ListCapturesInput,
  ListSessionsInput,
  SessionActivityInput,
  FileHistoryInput,
  OverlapsInput,
  ScopeError,
  NotFoundError,
  MAX_LIMIT,
  DEFAULT_LIMIT,
  MAX_RESPONSE_BYTES,
  MAX_FILES_PER_SESSION,
  type ToolContext,
  type ListCapturesArgs,
  type ListSessionsArgs,
  type SessionActivityArgs,
  type FileHistoryArgs,
  type OverlapsArgs,
} from "./tools.ts";

export { defaultDbPath, openReadOnlyDb, queryCaptures, queryEvents, captureExists } from "./db.ts";

export interface CliConfig {
  dbPath: string;
  onlySession: string | null;
  allowAll: boolean;
  help: boolean;
}

export function usage(): string {
  return [
    "X-RAY local read-only MCP server (stdio)",
    "",
    "Usage:",
    "  node packages/mcp-server/dist/index.mjs --only-session <session-id> [--db <path>]",
    "  node packages/mcp-server/dist/index.mjs --allow-all [--db <path>]",
    "",
    "Options:",
    "  --db <path>          Path to X-RAY SQLite database (default: %APPDATA%/X-RAY/data/xray.sqlite)",
    "  --only-session <id>  Restrict every tool to this single session id (recommended)",
    "  --allow-all          Explicitly allow querying all recorded sessions",
    "  -h, --help           Show this help text",
    "",
    "Security:",
    "  Opens SQLite strictly read-only ({ readOnly: true }). Never writes or uses the network.",
    "  Refuses to start unless either --only-session <id> or --allow-all is provided.",
  ].join("\n");
}

export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): CliConfig {
  let dbPath = defaultDbPath(env);
  let onlySession: string | null = null;
  let allowAll = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "--allow-all") {
      allowAll = true;
    } else if (arg === "--db") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) throw new Error("--db requires a file path");
      dbPath = val;
    } else if (arg.startsWith("--db=")) {
      const val = arg.slice("--db=".length);
      if (!val) throw new Error("--db requires a file path");
      dbPath = val;
    } else if (arg === "--only-session") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) throw new Error("--only-session requires a session id");
      onlySession = val;
    } else if (arg.startsWith("--only-session=")) {
      const val = arg.slice("--only-session=".length);
      if (!val) throw new Error("--only-session requires a session id");
      onlySession = val;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!help) {
    if (onlySession && allowAll) {
      throw new Error("Specify either --only-session <id> or --allow-all, not both.");
    }
    if (!onlySession && !allowAll) {
      throw new Error("Refusing to start without scope: pass --only-session <id> or explicitly opt in with --allow-all.");
    }
  }

  return { dbPath: resolve(dbPath), onlySession, allowAll, help };
}

export function createServer(dbPath: string, onlySession: string | null) {
  const db = openReadOnlyDb(dbPath);
  const server = new McpServer({
    name: "xray",
    version: "0.1.0",
  });
  registerTools(server, { db, onlySession });
  return { server, db };
}

async function main() {
  let config: CliConfig;
  try {
    config = parseArgs(process.argv.slice(2));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${msg}\n\n${usage()}\n`);
    process.exit(1);
  }

  if (config.help) {
    process.stdout.write(`${usage()}\n`);
    process.exit(0);
  }

  if (!existsSync(config.dbPath)) {
    process.stderr.write(`Error: Database file not found: ${config.dbPath}\n`);
    process.exit(1);
  }

  const { server, db } = createServer(config.dbPath, config.onlySession);
  const transport = new StdioServerTransport();

  const shutdown = async () => {
    try {
      await server.close();
    } catch {
      // ignore close errors on exit
    }
    try {
      db.close();
    } catch {
      // ignore close errors on exit
    }
  };

  process.once("SIGINT", () => { void shutdown().finally(() => process.exit(0)); });
  process.once("SIGTERM", () => { void shutdown().finally(() => process.exit(0)); });

  await server.connect(transport);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((err) => {
    process.stderr.write(`Fatal: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
