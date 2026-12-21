import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEvent, makeEvent, isSensitivePath, type XEvent } from "@xray/schema";
import { Ingestor, inScope, FileCorrelator, ProcessSampler, HookBridge, bridgeConfigPath } from "@xray/engine";

const cleanupDirs: string[] = [];
function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  cleanupDirs.push(d);
  return d;
}

afterEach(() => {
  while (cleanupDirs.length) {
    const d = cleanupDirs.pop()!;
    try { rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe("review regression: schema", () => {
  it("accepts explicit null fields in links as emitted by the C# Windows collector", () => {
    const csharpEnvelope = {
      schema_version: 1,
      event_id: "evt_00000000-0000-0000-0000-000000000001",
      source_event_id: "fallback.fs:00000000-0000-0000-0000-000000000001",
      captured_at: "2026-12-21T00:00:00.000Z",
      occurred_at: "2026-12-21T00:00:00.000Z",
      source: "fallback.fs",
      source_version: "1",
      device_id: "DEVBOX",
      kind: "file.create",
      actor: { provider: null, session_id: null, agent_id: null, process_key: null, model: null },
      project_id: null,
      resource: { type: "file", id: "C:\\proj\\a.txt", display: "C:\\proj\\a.txt" },
      operation: { status: "observed", detail: "" },
      evidence: { classification: "os-observed", confidence: "unknown", reason: "watcher" },
      privacy: { redacted: true, content_retained: false },
      links: {
        parent_process_key: null,
        tool_use_id: null,
        pid: null,
        ppid: null,
        image: null,
        remote_addr: null,
        remote_port: null,
        local_port: null,
        path_from: null,
      },
    };
    const r = parseEvent(csharpEnvelope);
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
  });

  it("redacts secrets and masks sensitive paths in links.path_from", () => {
    const e1 = makeEvent({
      kind: "file.rename",
      source: "etw",
      resource: { type: "file", id: "C:/proj/renamed.txt", display: "renamed.txt" },
      evidence: { classification: "os-observed", confidence: "probable", reason: "t" },
      links: { path_from: "C:/proj/.env.local" },
    });
    expect(e1.links?.path_from).toMatch(/^sensitive:/);
    expect(JSON.stringify(e1)).not.toContain(".env.local");

    const e2 = makeEvent({
      kind: "file.rename",
      source: "etw",
      resource: { type: "file", id: "C:/proj/out.txt", display: "out.txt" },
      evidence: { classification: "os-observed", confidence: "probable", reason: "t" },
      links: { path_from: "C:/proj/sk-proj-abcdefghijklmnop.txt" },
    });
    expect(e2.links?.path_from).not.toContain("sk-proj-abcdefghijklmnop");
  });

  it("SENSITIVE_PATH does not falsely match nested segments under a .key directory", () => {
    expect(isSensitivePath("C:/proj/tls.key")).toBe(true);
    expect(isSensitivePath("C:/proj/tls.key/readme.txt")).toBe(true);
    expect(isSensitivePath("C:/proj/certs/sub/app.pem")).toBe(true);
    expect(isSensitivePath("C:/proj/src/key.ts")).toBe(false);
    expect(isSensitivePath("C:/proj/src/a.keyfile/b.ts")).toBe(false);
  });
});

describe("review regression: ingest & scope", () => {
  it("rejects relative paths even when process.cwd() is an authorized root", () => {
    expect(inScope("foo.ts", [process.cwd()])).toBe(false);
    expect(inScope("sensitive:abc123", [process.cwd()])).toBe(false);
  });

  it("rejects symlink/junction escapes outside authorized roots (including non-existent targets)", () => {
    const root = tempDir("xray-root-");
    const outside = tempDir("xray-outside-");
    const link = join(root, "escape");
    symlinkSync(outside, link, process.platform === "win32" ? "junction" : "dir");
    expect(inScope(join(link, "secret.txt"), [root])).toBe(false);
    expect(inScope(join(link, "deep", "new.txt"), [root])).toBe(false);
    expect(inScope(join(root, "inside.txt"), [root])).toBe(true);
  });

  it("rejects sensitive file events even when process.cwd() is in scope", () => {
    const ing = new Ingestor({ roots: [process.cwd()] });
    const ev = makeEvent({
      kind: "file.read",
      source: "fallback.fs",
      resource: { type: "file", id: "C:/outside/.env", display: ".env" },
      evidence: { classification: "os-observed", confidence: "unknown", reason: "t" },
    });
    expect(ing.push(ev)).toBe(false);
    expect(ing.stats.rejectedScope).toBe(1);
    expect(ing.stats.accepted).toBe(0);
  });

  it("rejects out-of-scope and sensitive links.path_from on rename events", () => {
    const root = tempDir("xray-rename-root-");
    const outside = tempDir("xray-rename-out-");
    const ing = new Ingestor({ roots: [root] });

    const outFrom = makeEvent({
      kind: "file.rename",
      source: "etw",
      resource: { type: "file", id: join(root, "moved.txt"), display: "moved.txt" },
      evidence: { classification: "os-observed", confidence: "probable", reason: "t" },
      links: { path_from: join(outside, "secret.txt") },
    });
    expect(ing.push(outFrom)).toBe(false);

    const sensFrom = makeEvent({
      kind: "file.rename",
      source: "etw",
      resource: { type: "file", id: join(root, "moved2.txt"), display: "moved2.txt" },
      evidence: { classification: "os-observed", confidence: "probable", reason: "t" },
      links: { path_from: join(root, ".env") },
    });
    expect(ing.push(sensFrom)).toBe(false);
    expect(ing.stats.rejectedScope).toBe(2);
    expect(ing.stats.accepted).toBe(0);
  });

  it("does not let untrusted events bypass scope by spoofing source: fixture", () => {
    const root = tempDir("xray-fixture-root-");
    const outside = tempDir("xray-fixture-out-");
    const spoofed = makeEvent({
      kind: "file.write",
      source: "fixture",
      resource: { type: "file", id: join(outside, "secret.ts"), display: "secret.ts" },
      evidence: { classification: "fixture", confidence: "exact", reason: "spoof" },
    });

    const strictIng = new Ingestor({ roots: [root] });
    expect(strictIng.push(spoofed)).toBe(false);
    expect(strictIng.stats.rejectedScope).toBe(1);

    const fixtureIng = new Ingestor({ roots: [root], allowFixture: true });
    expect(fixtureIng.push(spoofed)).toBe(true);
    expect(fixtureIng.stats.accepted).toBe(1);
  });
});

describe("review regression: collectors", () => {
  it("FileCorrelator ignores file.read/file.open and enforces maxEntries bound", () => {
    const fc = new FileCorrelator(3000, 3);
    const readEv = makeEvent({
      kind: "file.read",
      source: "claude-code.hook",
      actor: { provider: "claude-code" },
      resource: { type: "file", id: "C:/proj/a.ts", display: "a.ts" },
      evidence: { classification: "provider-reported", confidence: "exact", reason: "r" },
    });
    fc.remember(readEv);
    expect(fc.match("C:/proj/a.ts")).toBe(null);

    for (let i = 0; i < 6; i++) {
      fc.remember(makeEvent({
        kind: "file.write",
        source: "claude-code.hook",
        actor: { provider: "claude-code" },
        resource: { type: "file", id: `C:/proj/f${i}.ts`, display: `f${i}.ts` },
        evidence: { classification: "provider-reported", confidence: "exact", reason: "w" },
      }));
    }
    expect(fc.match("C:/proj/f0.ts")).toBe(null);
    expect(fc.match("C:/proj/f5.ts")).not.toBe(null);
  });

  it("ProcessSampler.onSnapshot survives null snapshots and non-finite CreationDate timestamps", () => {
    const out: XEvent[] = [];
    const sampler = new ProcessSampler((e) => out.push(e), "dev");
    expect(() => sampler.onSnapshot("null")).not.toThrow();
    expect(() => sampler.onSnapshot(JSON.stringify({
      procs: [
        { ProcessId: 10, ParentProcessId: 1, Name: "claude.exe", t: null },
        { ProcessId: 20, ParentProcessId: 1, Name: "codex.exe", t: 1000 },
      ],
      tcp: [],
    }))).not.toThrow();
    expect(out.length).toBe(1);
    expect(out[0].links?.image).toBe("codex.exe");
  });

  it("HookBridge validates & redacts /events, prevents partial emits, returns 404 on unknown routes, and deletes bridge.json on stop", async () => {
    const dir = tempDir("xray-bridge-");
    mkdirSync(dir, { recursive: true });
    const received: XEvent[] = [];
    const bridge = new HookBridge(dir, (e) => received.push(e), undefined, "dev");
    const info = await bridge.start();
    const url = (path: string) => `http://127.0.0.1:${info.port}${path}`;
    const headers = { "content-type": "application/json", "x-xray-token": info.token };

    try {
      // Unknown route -> 404 (not 204)
      const r404 = await fetch(url("/events-evil"), { method: "POST", headers, body: "{}" });
      expect(r404.status).toBe(404);

      // Invalid second element in batch -> 400 and ZERO emitted
      const validEv = makeEvent({
        kind: "tool.start",
        source: "test",
        resource: { type: "tool", id: "bash", display: "bash" },
        operation: { status: "observed", detail: "Bearer secret_token_123456" },
        evidence: { classification: "provider-reported", confidence: "exact", reason: "t" },
      });
      const rBad = await fetch(url("/events"), { method: "POST", headers, body: JSON.stringify([validEv, { bad: true }]) });
      expect(rBad.status).toBe(400);
      expect(received.length).toBe(0);

      // Valid event with raw secret (bypassing makeEvent by constructing directly) is redacted by parseEvent
      const rawUnredacted = {
        ...validEv,
        operation: { status: "observed", detail: "Bearer my_super_secret_token_xyz" },
      };
      const rOk = await fetch(url("/events"), { method: "POST", headers, body: JSON.stringify(rawUnredacted) });
      expect(rOk.status).toBe(204);
      expect(received.length).toBe(1);
      expect(received[0].operation.detail).not.toContain("my_super_secret_token_xyz");
    } finally {
      bridge.stop();
    }
    expect(existsSync(bridgeConfigPath(dir))).toBe(false);
  });
});
