import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EventStore, generateFixture } from "@xray/engine";
import { makeEvent, type XEvent } from "@xray/schema";
import {
  createToolHandlers,
  openReadOnlyDb,
  parseArgs,
  ScopeError,
  NotFoundError,
  MAX_LIMIT,
} from "../packages/mcp-server/src/index.ts";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const BUILT_SERVER = join(REPO_ROOT, "packages", "mcp-server", "dist", "index.mjs");

// dist/ is not in Git: build it here so the CLI tests work (and test current code) on a clean checkout.
execFileSync(process.execPath, [join(REPO_ROOT, "packages", "mcp-server", "scripts", "build.mjs")], { stdio: "ignore" });

const CLAUDE_SESSION = "c1a7e2f0-demo";
const CODEX_SESSION = "0d3x-5e55-demo";
const AGY_SESSION = "a9-grav-demo";

let dir: string;
let dbPath: string;
let cap1: string;
let cap2: string;

function seedFixtureDb() {
  dir = mkdtempSync(join(tmpdir(), "xray-mcp-test-"));
  dbPath = join(dir, "xray.sqlite");
  const store = new EventStore(dbPath);
  cap1 = store.startCapture("fixture-main", "fixture");
  const fx = generateFixture();
  store.append(fx, cap1);
  store.endCapture();

  // Second capture with only Codex activity so scoped list_captures can be verified
  cap2 = store.startCapture("codex-only", "fixture");
  const extra: XEvent[] = [
    makeEvent({
      kind: "file.write",
      source: "codex.exec",
      source_event_id: "test:codex-only:1",
      occurred_at: "2026-12-21T02:00:00.000Z",
      actor: { provider: "codex", session_id: CODEX_SESSION, model: "gpt-6.3" },
      project_id: "acme-web",
      resource: { type: "file", id: "demo:src/only-codex.ts", display: "src/only-codex.ts" },
      operation: { status: "ok", lines_added: 5, lines_removed: 1 },
      evidence: { classification: "provider-reported", confidence: "exact", reason: "test event" },
    }),
  ];
  store.append(extra, cap2);
  store.endCapture();
  store.close();
}

beforeEach(() => {
  seedFixtureDb();
});

afterEach(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows WAL/handle cleanup
  }
});

describe("CLI args and startup guard", () => {
  it("refuses to start without --only-session or --allow-all", () => {
    expect(() => parseArgs(["--db", dbPath])).toThrow(/Refusing to start/i);
  });

  it("refuses both --only-session and --allow-all together", () => {
    expect(() => parseArgs(["--only-session", CLAUDE_SESSION, "--allow-all"])).toThrow(/not both/i);
  });

  it("parses --only-session and --db (both space and = forms)", () => {
    const a = parseArgs(["--db", dbPath, "--only-session", CLAUDE_SESSION]);
    expect(a.dbPath).toBe(resolve(dbPath));
    expect(a.onlySession).toBe(CLAUDE_SESSION);
    expect(a.allowAll).toBe(false);

    const b = parseArgs([`--db=${dbPath}`, `--only-session=${CODEX_SESSION}`]);
    expect(b.dbPath).toBe(resolve(dbPath));
    expect(b.onlySession).toBe(CODEX_SESSION);
  });

  it("built CLI exits non-zero when scope flag is omitted", () => {
    const res = spawnSync(process.execPath, [BUILT_SERVER, "--db", dbPath], { encoding: "utf8" });
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/Refusing to start/i);
  });

  it("built CLI prints help with --help", () => {
    const res = spawnSync(process.execPath, [BUILT_SERVER, "--help"], { encoding: "utf8" });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("--only-session");
    expect(res.stdout).toContain("--allow-all");
  });
});

describe("read-only enforcement", () => {
  it("throws when attempting any write on the opened DatabaseSync", () => {
    const db = openReadOnlyDb(dbPath);
    try {
      expect(() => db.exec("CREATE TABLE should_fail (id INTEGER)")).toThrow(/readonly|read-only/i);
      expect(() =>
        db.prepare("INSERT INTO captures (id, started_at, label, mode) VALUES ('x','2026-01-01T00:00:00Z','x','x')").run(),
      ).toThrow(/readonly|read-only/i);
      expect(() => db.prepare("DELETE FROM events").run()).toThrow(/readonly|read-only/i);
    } finally {
      db.close();
    }
  });
});

describe("tool handlers (--allow-all)", () => {
  it("list_captures returns all captures with event counts", () => {
    const db = openReadOnlyDb(dbPath);
    try {
      const h = createToolHandlers({ db, onlySession: null });
      const res = h.list_captures();
      expect(res.scoped_session).toBe(null);
      expect(res.total).toBe(2);
      expect(res.captures.map((c) => c.id)).toContain(cap1);
      expect(res.captures.map((c) => c.id)).toContain(cap2);
      expect(res.captures.find((c) => c.id === cap2)!.event_count).toBe(1);
    } finally {
      db.close();
    }
  });

  it("list_sessions returns sessionStats for all 3 fixture agents plus unattributed", () => {
    const db = openReadOnlyDb(dbPath);
    try {
      const h = createToolHandlers({ db, onlySession: null });
      const res = h.list_sessions({ capture_id: cap1 });
      expect(res.capture_id).toBe(cap1);
      const providers = res.sessions.map((s) => s.provider).filter(Boolean).sort();
      expect(providers).toEqual(["antigravity", "claude-code", "codex"]);
      const claude = res.sessions.find((s) => s.provider === "claude-code")!;
      expect(claude.session_id).toBe(CLAUDE_SESSION);
      expect(claude.writes).toBeGreaterThan(0);
      expect(claude.tool_errors).toBe(1);
    } finally {
      db.close();
    }
  });

  it("session_activity returns redacted metadata fields and enforces limit <= 200", () => {
    const db = openReadOnlyDb(dbPath);
    try {
      const h = createToolHandlers({ db, onlySession: null });
      const res = h.session_activity({ session_id: CLAUDE_SESSION, limit: 5 });
      expect(res.events.length).toBe(5);
      expect(res.total).toBeGreaterThan(5);
      expect(res.truncated).toBe(true);
      for (const ev of res.events) {
        expect(ev).toHaveProperty("kind");
        expect(ev).toHaveProperty("occurred_at");
        expect(ev).toHaveProperty("resource_display");
        expect(ev).toHaveProperty("status");
        expect(ev).toHaveProperty("classification");
        expect(ev).toHaveProperty("confidence");
        // Detail/links must not be leaked
        expect(ev).not.toHaveProperty("detail");
        expect(ev).not.toHaveProperty("links");
      }

      // Includes child-process OS event attributed via process tree for Codex
      const codexAll = h.session_activity({ session_id: CODEX_SESSION, limit: 200 });
      expect(codexAll.events.some((e) => e.resource_display === "registry.npmjs.org")).toBe(true);

      // Zod rejects invalid limits and empty strings
      expect(() => h.session_activity({ session_id: CLAUDE_SESSION, limit: MAX_LIMIT + 1 })).toThrow();
      expect(() => h.session_activity({ session_id: CLAUDE_SESSION, limit: 0 })).toThrow();
      expect(() => h.session_activity({ session_id: "" })).toThrow();
    } finally {
      db.close();
    }
  });

  it("file_history matches case-insensitively and normalizes slashes", () => {
    const db = openReadOnlyDb(dbPath);
    try {
      const h = createToolHandlers({ db, onlySession: null });
      const res = h.file_history({ path_substring: "COMPONENTS\\GRAPH.TSX", limit: 20 });
      expect(res.events.length).toBeGreaterThanOrEqual(3);
      expect(res.events.every((e) => e.resource_display.toLowerCase().includes("graph.tsx"))).toBe(true);
      const writers = new Set(res.events.filter((e) => e.kind === "file.write").map((e) => e.provider));
      expect(writers).toEqual(new Set(["claude-code", "codex"]));

      expect(() => h.file_history({ path_substring: "" })).toThrow();
      expect(() => h.file_history({ path_substring: "Graph.tsx", limit: 201 })).toThrow();
    } finally {
      db.close();
    }
  });

  it("overlaps returns the fixture write overlap on Graph.tsx", () => {
    const db = openReadOnlyDb(dbPath);
    try {
      const h = createToolHandlers({ db, onlySession: null });
      const res = h.overlaps({ capture_id: cap1 });
      expect(res.overlaps.length).toBeGreaterThanOrEqual(1);
      const graphOverlap = res.overlaps.find((c) => c.label === "Graph.tsx")!;
      expect(graphOverlap).toBeDefined();
      expect(graphOverlap.agent_count).toBe(2);
      expect(graphOverlap.agents.some((a) => a.includes("claude-code"))).toBe(true);
      expect(graphOverlap.agents.some((a) => a.includes("codex"))).toBe(true);
    } finally {
      db.close();
    }
  });

  it("caps response bytes cleanly when maxResponseBytes is small", () => {
    const db = openReadOnlyDb(dbPath);
    try {
      const h = createToolHandlers({ db, onlySession: null, maxResponseBytes: 1200 });
      const res = h.session_activity({ session_id: CLAUDE_SESSION, limit: 200 });
      expect(res.truncated).toBe(true);
      expect(res.events.length).toBeLessThan(res.total);
      expect(Buffer.byteLength(JSON.stringify(res), "utf8")).toBeLessThanOrEqual(1200);
    } finally {
      db.close();
    }
  });
});

describe("session scoping (--only-session)", () => {
  it("restricts every tool to the scoped session and hides other sessions", () => {
    const db = openReadOnlyDb(dbPath);
    try {
      const h = createToolHandlers({ db, onlySession: CLAUDE_SESSION });

      // list_captures excludes codex-only capture and reports only Claude's event count
      const caps = h.list_captures();
      expect(caps.scoped_session).toBe(CLAUDE_SESSION);
      expect(caps.captures.map((c) => c.id)).toEqual([cap1]);
      expect(caps.captures[0].event_count).toBeLessThan(generateFixture().length);

      // list_sessions only returns Claude
      const sessions = h.list_sessions({ capture_id: cap1 });
      expect(sessions.sessions.length).toBe(1);
      expect(sessions.sessions[0].session_id).toBe(CLAUDE_SESSION);

      // list_sessions on codex-only capture throws NotFoundError
      expect(() => h.list_sessions({ capture_id: cap2 })).toThrow(NotFoundError);

      // session_activity allows own session and rejects another session
      const own = h.session_activity({ session_id: CLAUDE_SESSION, limit: 10 });
      expect(own.events.length).toBe(10);
      expect(() => h.session_activity({ session_id: CODEX_SESSION })).toThrow(ScopeError);
      expect(() => h.session_activity({ session_id: AGY_SESSION })).toThrow(ScopeError);

      // file_history only returns Claude's touches, never Codex's or Antigravity's
      const fh = h.file_history({ path_substring: "Graph.tsx", limit: 50 });
      expect(fh.events.length).toBeGreaterThan(0);
      expect(fh.events.every((e) => e.session_id === CLAUDE_SESSION || e.provider === "claude-code")).toBe(true);
      const codexOnlyFile = h.file_history({ path_substring: "only-codex.ts" });
      expect(codexOnlyFile.events).toEqual([]);

      // overlaps returns only overlaps involving Claude and masks the other agent id
      const ov = h.overlaps({ capture_id: cap1 });
      expect(ov.overlaps.length).toBeGreaterThanOrEqual(1);
      const graphOverlap = ov.overlaps.find((c) => c.label === "Graph.tsx")!;
      expect(graphOverlap.agents.some((a) => a.includes(CLAUDE_SESSION))).toBe(true);
      expect(graphOverlap.agents).toContain("[other-session]");
      expect(JSON.stringify(ov)).not.toContain(CODEX_SESSION);

      // Antigravity has no write overlap with Claude or Codex
      const agyH = createToolHandlers({ db, onlySession: AGY_SESSION });
      expect(agyH.overlaps({ capture_id: cap1 }).overlaps).toEqual([]);
    } finally {
      db.close();
    }
  });
});

describe("MCP stdio protocol end-to-end", () => {
  it("serves all 5 read-only tools over stdio JSON-RPC and returns plain JSON text content", async () => {
    const child = spawn(
      process.execPath,
      [BUILT_SERVER, "--db", dbPath, "--only-session", CLAUDE_SESSION],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );

    let buf = "";
    let stderr = "";
    const pending = new Map<number, (msg: any) => void>();
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => { stderr += d; });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let idx: number;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        const resolver = pending.get(msg.id);
        if (resolver) {
          pending.delete(msg.id);
          resolver(msg);
        }
      }
    });

    const rpc = (id: number, method: string, params: Record<string, unknown> = {}) =>
      new Promise<any>((resolveMsg, rejectMsg) => {
        const timer = setTimeout(() => rejectMsg(new Error(`RPC timeout for ${method}. stderr: ${stderr}`)), 5000);
        pending.set(id, (msg) => {
          clearTimeout(timer);
          resolveMsg(msg);
        });
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      });

    try {
      const init = await rpc(1, "initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "xray-test-client", version: "1.0.0" },
      });
      expect(init.result?.serverInfo?.name).toBe("xray");
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

      const list = await rpc(2, "tools/list");
      const tools = list.result?.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[];
      expect(tools.map((t) => t.name).sort()).toEqual([
        "file_history",
        "list_captures",
        "list_sessions",
        "overlaps",
        "session_activity",
      ]);
      for (const t of tools) {
        expect(t.annotations?.readOnlyHint).toBe(true);
      }

      const call = await rpc(3, "tools/call", { name: "list_sessions", arguments: {} });
      const textBlock = call.result.content[0];
      expect(textBlock.type).toBe("text");
      const parsed = JSON.parse(textBlock.text);
      expect(parsed.sessions).toHaveLength(1);
      expect(parsed.sessions[0].session_id).toBe(CLAUDE_SESSION);

      const denied = await rpc(4, "tools/call", {
        name: "session_activity",
        arguments: { session_id: CODEX_SESSION },
      });
      expect(denied.result.isError).toBe(true);
    } finally {
      child.kill();
    }
  });
});
