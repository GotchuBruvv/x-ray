import { describe, it, expect, afterEach } from "vitest";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { createServer, createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEvent, makeEvent, providerForImage, type XEvent } from "@xray/schema";
import { reduce, Timeline, fingerprint, ts } from "@xray/graph";
import {
  HookBridge,
  FsWatchCollector,
  FileCorrelator,
  ProcessSampler,
  Ingestor,
  EventStore,
  generateFixture,
} from "@xray/engine";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const HOOK_SCRIPT = join(REPO_ROOT, "adapters", "claude-code", "xray-hook.mjs");
const DOTNET_EXE = "D:\\xray-tools\\dotnet\\dotnet.exe";
const COLLECTOR_CSPROJ = join(REPO_ROOT, "native", "windows-collector", "XRay.Collector", "XRay.Collector.csproj");
const COLLECTOR_DLL = join(REPO_ROOT, "native", "windows-collector", "XRay.Collector", "bin", "Release", "net8.0-windows", "xray-collector.dll");

const tempDirs: string[] = [];
function makeTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows handles may still be releasing briefly
    }
  }
});

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(pred: () => boolean, timeoutMs: number, intervalMs = 50): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pred()) return true;
    await sleep(intervalMs);
  }
  return pred();
}

function runHook(payload: string, envOverrides: Record<string, string | undefined>): Promise<{
  code: number | null;
  stdout: string;
  stderr: string;
  elapsedMs: number;
}> {
  return new Promise((resolvePromise, rejectPromise) => {
    const start = Date.now();
    const env: NodeJS.ProcessEnv = { ...process.env, ...envOverrides };
    const child = spawn(process.execPath, [HOOK_SCRIPT], {
      env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", rejectPromise);
    child.on("close", (code) => {
      resolvePromise({ code, stdout, stderr, elapsedMs: Date.now() - start });
    });
    child.stdin.end(payload);
  });
}

describe("E2E 1: HookBridge round-trip (real data path)", () => {
  it("forwards a Claude Code PostToolUse Write payload, exits 0 silently within 2s, and emits provider-reported tool.end + file.write", async () => {
    const dataDir = makeTemp("xray-e2e-hook-");
    const workDir = makeTemp("xray-e2e-work-");
    const targetFile = join(workDir, "src", "hello.ts");
    const emitted: XEvent[] = [];
    const bridge = new HookBridge(dataDir, (e) => emitted.push(e), undefined, "e2e-device");
    await bridge.start();
    try {
      const payload = JSON.stringify({
        hook_event_name: "PostToolUse",
        session_id: "e2e-session-001",
        cwd: workDir,
        tool_name: "Write",
        tool_use_id: "toolu_e2e_write_1",
        model: "claude-sonnet-4",
        tool_input: {
          file_path: targetFile,
          content: "export const greeting = 'hello';\n",
        },
        tool_response: {
          success: true,
        },
      });
      const res = await runHook(payload, { XRAY_DATA_DIR: dataDir });
      expect(res.code).toBe(0);
      expect(res.stdout).toBe("");
      expect(res.elapsedMs).toBeLessThan(2000);

      const got = await waitFor(() => emitted.length >= 2, 1000);
      expect(got).toBe(true);
      expect(emitted.map((e) => e.kind)).toEqual(["tool.end", "file.write"]);
      for (const e of emitted) {
        expect(e.evidence.classification).toBe("provider-reported");
        expect(e.actor.provider).toBe("claude-code");
        expect(e.actor.session_id).toBe("e2e-session-001");
        const parsed = parseEvent(e);
        expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
      }
      const fw = emitted.find((e) => e.kind === "file.write")!;
      expect(fw.resource.type).toBe("file");
      expect(fw.resource.id).toBe(targetFile);
      expect(fw.links?.tool_use_id).toBe("toolu_e2e_write_1");
    } finally {
      bridge.stop();
    }
  });

  it("fails open quickly with no stdout when NO bridge is running", async () => {
    const emptyDir = makeTemp("xray-e2e-nobridge-");
    const res = await runHook(
      JSON.stringify({ hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: "a.ts" } }),
      { XRAY_DATA_DIR: emptyDir, APPDATA: emptyDir, HOME: emptyDir, USERPROFILE: emptyDir },
    );
    expect(res.code).toBe(0);
    expect(res.stdout).toBe("");
    expect(res.elapsedMs).toBeLessThan(2000);
  });

  it("fails open quickly with no stdout and emits 0 events when bridge token is wrong", async () => {
    const realDir = makeTemp("xray-e2e-real-");
    const badDir = makeTemp("xray-e2e-badtok-");
    const emitted: XEvent[] = [];
    const bridge = new HookBridge(realDir, (e) => emitted.push(e), undefined, "e2e-device");
    const info = await bridge.start();
    try {
      writeFileSync(join(badDir, "bridge.json"), JSON.stringify({ port: info.port, token: "wrong-token-value", pid: info.pid }));
      const res = await runHook(
        JSON.stringify({
          hook_event_name: "PostToolUse",
          session_id: "e2e-badtok",
          tool_name: "Write",
          tool_input: { file_path: join(badDir, "nope.ts"), content: "x" },
          tool_response: { success: true },
        }),
        { XRAY_DATA_DIR: badDir },
      );
      expect(res.code).toBe(0);
      expect(res.stdout).toBe("");
      expect(res.elapsedMs).toBeLessThan(2000);
      await sleep(100);
      expect(emitted.length).toBe(0);
    } finally {
      bridge.stop();
    }
  });
});

describe("E2E 2: FsWatchCollector + FileCorrelator (real filesystem)", () => {
  it("observes helper child process create/write/rename/delete and correlates a remembered provider write", async () => {
    const root = makeTemp("xray-e2e-fswatch-");
    const emitted: XEvent[] = [];
    const correlator = new FileCorrelator(3000);
    const watcher = new FsWatchCollector([root], (e) => emitted.push(e), correlator);
    watcher.start();
    expect(watcher.status.state).toBe("limited");

    try {
      // Allow fs.watch to arm on Windows
      await sleep(200);

      const helperScript = `
        const fs = require("node:fs");
        const path = require("node:path");
        const root = process.argv[1];
        const a = path.join(root, "alpha.txt");
        const b = path.join(root, "beta.txt");
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        (async () => {
          fs.writeFileSync(a, "v1");
          await sleep(300);
          fs.appendFileSync(a, "\\nv2");
          await sleep(300);
          fs.renameSync(a, b);
          await sleep(300);
          fs.unlinkSync(b);
          await sleep(300);
        })();
      `;
      await new Promise<void>((res, rej) => {
        const child = spawn(process.execPath, ["-e", helperScript, root], { stdio: "ignore", windowsHide: true });
        child.on("error", rej);
        child.on("exit", (code) => (code === 0 ? res() : rej(new Error(`helper exited ${code}`))));
      });

      const ok = await waitFor(
        () =>
          emitted.some((e) => e.kind === "file.create" || e.kind === "file.write") &&
          emitted.some((e) => e.kind === "file.delete"),
        3000,
      );
      expect(ok, `observed kinds: ${emitted.map((e) => `${e.kind}:${e.resource.display}`).join(", ")}`).toBe(true);
      for (const e of emitted) {
        expect(parseEvent(e).ok).toBe(true);
      }

      // Now remember a provider-reported file.write for path X and touch X within 3s
      const targetX = join(root, "correlated.ts");
      const providerEvent = makeEvent({
        kind: "file.write",
        source: "claude-code.hook",
        actor: { provider: "claude-code", session_id: "corr-session-1", agent_id: null, model: "claude-sonnet-4" },
        resource: { type: "file", id: targetX, display: "correlated.ts" },
        operation: { status: "reported" },
        evidence: { classification: "provider-reported", confidence: "exact", reason: "Claude Code Write hook" },
      });
      correlator.remember(providerEvent);
      emitted.length = 0;

      await new Promise<void>((res, rej) => {
        const child = spawn(
          process.execPath,
          ["-e", `require("node:fs").writeFileSync(process.argv[1], "touched by helper")`, targetX],
          { stdio: "ignore", windowsHide: true },
        );
        child.on("error", rej);
        child.on("exit", (code) => (code === 0 ? res() : rej(new Error(`touch helper exited ${code}`))));
      });

      const gotCorr = await waitFor(
        () => emitted.some((e) => e.resource.display.toLowerCase().includes("correlated.ts")),
        3000,
      );
      expect(gotCorr, `emitted after touch: ${emitted.map((e) => `${e.kind}:${e.resource.display}`).join(", ")}`).toBe(true);
      const corrEv = emitted.find((e) => e.resource.display.toLowerCase().includes("correlated.ts"))!;
      expect(corrEv.evidence.classification).toBe("inferred");
      expect(corrEv.evidence.confidence).toBe("probable");
      expect(corrEv.actor.provider).toBe("claude-code");
      expect(corrEv.actor.session_id).toBe("corr-session-1");
    } finally {
      watcher.stop();
    }
  }, 15_000);
});

describe.runIf(process.platform === "win32")("E2E 3: ProcessSampler real snapshot (Windows only)", () => {
  it("starts, receives real PowerShell snapshots without crashing, emits valid events, excludes unrelated OS processes, and handles missing TCP data gracefully", async () => {
    const emitted: XEvent[] = [];
    const rawLines: string[] = [];
    const sampler = new ProcessSampler((e) => emitted.push(e), "e2e-win", 1500);

    const origOnSnapshot = sampler.onSnapshot.bind(sampler);
    sampler.onSnapshot = (line: string) => {
      rawLines.push(line);
      origOnSnapshot(line);
    };

    sampler.start();
    expect(sampler.status.state).toBe("limited");

    try {
      // Wait ~6s to allow PowerShell CIM/TCP cold-start and multiple snapshots
      const deadline = Date.now() + 6000;
      while (Date.now() < deadline) {
        await sleep(250);
      }
      // If PowerShell cold-start is still finishing its first snapshot, give up to 30 more seconds: hosted machines can be slow
      await waitFor(() => rawLines.length >= 1, 30_000, 200);

      expect(sampler.status.state).toBe("limited");
      expect(rawLines.length).toBeGreaterThanOrEqual(1);

      let sawNonAiProcessInRaw = false;
      const systemImages = new Set(["system", "smss.exe", "csrss.exe", "wininit.exe", "services.exe", "lsass.exe", "svchost.exe", "explorer.exe"]);
      const recordedSystemPids = new Set<number>();

      for (const line of rawLines) {
        const snap = JSON.parse(line) as { procs?: ({ ProcessId: number; ParentProcessId: number; Name: string; t: number } | null)[]; tcp?: unknown; perf?: unknown };
        expect(Array.isArray(snap.procs)).toBe(true);
        for (const p of snap.procs ?? []) {
          if (p && typeof p.Name === "string" && systemImages.has(p.Name.toLowerCase())) {
            sawNonAiProcessInRaw = true;
            recordedSystemPids.add(p.ProcessId);
          }
        }
      }
      expect(sawNonAiProcessInRaw).toBe(true);

      for (const e of emitted) {
        const parsed = parseEvent(e);
        expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
        if (e.kind === "process.start" && e.links?.image) {
          // Known unrelated OS system processes must never be recorded as AI trees
          expect(systemImages.has(e.links.image.toLowerCase())).toBe(false);
          if (e.links.pid != null) {
            expect(recordedSystemPids.has(e.links.pid)).toBe(false);
          }
          // Every root process must map to a known AI provider
          if (!e.links.parent_process_key || e.evidence.confidence === "exact") {
            expect(providerForImage(e.links.image)).not.toBe(null);
          }
        }
      }

      // Graceful behavior when Get-NetTCPConnection is unavailable (tcp missing / null)
      expect(() =>
        origOnSnapshot(
          JSON.stringify({
            procs: [
              { ProcessId: 999901, ParentProcessId: 1, Name: "unrelated-notepad.exe", t: 1000 },
            ],
            tcp: null,
            perf: null,
          }),
        ),
      ).not.toThrow();
      expect(emitted.some((e) => e.links?.image === "unrelated-notepad.exe")).toBe(false);
    } finally {
      sampler.stop();
    }
    expect(sampler.status.state).toBe("stopped");
  }, 60_000);
});

const hasDotnet = process.platform === "win32" && existsSync(DOTNET_EXE);

describe.skipIf(!hasDotnet)("E2E 4: Windows collector NDJSON -> Ingestor", () => {
  it("builds Release, runs --mode poll --duration 6 with real file & loopback TCP activity, and validates every line against parseEvent", async () => {
    // Build Release if not already built
    if (!existsSync(COLLECTOR_DLL)) {
      await new Promise<void>((res, rej) => {
        const b = spawn(DOTNET_EXE, ["build", COLLECTOR_CSPROJ, "-c", "Release"], {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
        let errOut = "";
        b.stderr.on("data", (d) => { errOut += d.toString(); });
        b.on("error", rej);
        b.on("close", (code) => (code === 0 ? res() : rej(new Error(`dotnet build failed (${code}): ${errOut}`))));
      });
    }
    expect(existsSync(COLLECTOR_DLL)).toBe(true);

    const watchRoot = makeTemp("xray-e2e-collector-");
    const ing = new Ingestor({ roots: [watchRoot] }, { maxQueue: 50_000, flushMs: 50 });
    const ingested: XEvent[] = [];
    ing.onBatch((b) => ingested.push(...b));
    ing.start();

    const rawLines: string[] = [];
    const schemaFailures: { lineNo: number; error: string; sample: string }[] = [];
    let collectorStderr = "";
    let collectorCode: number | null = null;

    // Start a loopback TCP server so the helper establishes a real loopback connection
    const tcpServer = createServer((socket) => {
      socket.on("error", () => {});
      setTimeout(() => socket.end(), 2500);
    });
    await new Promise<void>((res) => tcpServer.listen(0, "127.0.0.1", () => res()));
    const serverPort = (tcpServer.address() as { port: number }).port;

    const collector = spawn(
      DOTNET_EXE,
      [COLLECTOR_DLL, "--mode", "poll", "--roots", watchRoot, "--duration", "6"],
      {
        stdio: ["pipe", "pipe", "pipe"], // keep stdin open so collector runs for full duration
        windowsHide: true,
      },
    );

    let buf = "";
    collector.stdout.setEncoding("utf8");
    collector.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let idx: number;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        rawLines.push(line);
        const parsed = parseEvent(line);
        if (!parsed.ok) {
          schemaFailures.push({ lineNo: rawLines.length, error: parsed.error, sample: line.slice(0, 300) });
        }
        ing.push(line);
      }
    });
    collector.stderr.setEncoding("utf8");
    collector.stderr.on("data", (chunk: string) => { collectorStderr += chunk; });

    const collectorDone = new Promise<number | null>((res, rej) => {
      collector.on("error", rej);
      collector.on("close", (code) => res(code));
    });

    // Wait briefly for collector watchers to initialize, then generate real file + loopback TCP activity
    await sleep(1000);
    const f1 = join(watchRoot, "collector-a.txt");
    const f2 = join(watchRoot, "collector-b.txt");
    const sock = createConnection({ host: "127.0.0.1", port: serverPort });
    sock.on("error", () => {});

    try {
      writeFileSync(f1, "hello collector");
      await sleep(350);
      writeFileSync(f1, "hello collector updated");
      await sleep(350);
      const { renameSync, unlinkSync } = await import("node:fs");
      renameSync(f1, f2);
      await sleep(350);
      unlinkSync(f2);

      collectorCode = await collectorDone;
    } finally {
      sock.destroy();
      tcpServer.close();
      ing.stop();
    }

    // Flush any trailing line without newline
    if (buf.trim()) {
      const line = buf.trim();
      rawLines.push(line);
      const parsed = parseEvent(line);
      if (!parsed.ok) {
        schemaFailures.push({ lineNo: rawLines.length, error: parsed.error, sample: line.slice(0, 300) });
      }
      ing.push(line);
      ing.flush();
    }

    expect(collectorCode, `stderr: ${collectorStderr}`).toBe(0);
    expect(rawLines.length).toBeGreaterThan(0);
    expect(schemaFailures, JSON.stringify(schemaFailures.slice(0, 5), null, 2)).toEqual([]);

    const fileEvents = ingested.filter((e) => e.kind.startsWith("file."));
    expect(fileEvents.length, `total ingested=${ingested.length}, kinds=${[...new Set(ingested.map((e) => e.kind))].join(",")}`).toBeGreaterThanOrEqual(1);
    expect(ing.stats.rejectedInvalid).toBe(0);
  }, 60_000);
});

describe("E2E 5: EventStore replay determinism under load (20k events)", () => {
  it("persists 20k synthetic events to SQLite (:memory:), replays identically to direct reduce, and Timeline.stateAt matches reduce at 25 random times", () => {
    const base = generateFixture({ start: "2026-12-21T01:00:00.000Z", seed: 42 });
    const baseStart = ts(base[0]);
    const baseSpan = Math.max(1, ts(base[base.length - 1]) - baseStart + 1000);

    const TARGET = 20_000;
    const events: XEvent[] = [];
    let batchIdx = 0;
    while (events.length < TARGET) {
      const shiftMs = batchIdx * baseSpan;
      for (let i = 0; i < base.length && events.length < TARGET; i++) {
        const src = base[i];
        const idx = events.length;
        events.push({
          ...src,
          event_id: `evt_load_${String(idx).padStart(6, "0")}`,
          source_event_id: `fixture:load:${batchIdx}:${i}`,
          occurred_at: new Date(Date.parse(src.occurred_at) + shiftMs).toISOString(),
          captured_at: new Date(Date.parse(src.captured_at) + shiftMs).toISOString(),
        });
      }
      batchIdx++;
    }
    expect(events.length).toBe(TARGET);

    const store = new EventStore(":memory:");
    const capId = store.startCapture("load-20k", "fixture");
    // Insert in realistic batches of 500
    let inserted = 0;
    for (let i = 0; i < events.length; i += 500) {
      inserted += store.append(events.slice(i, i + 500), capId);
    }
    store.endCapture();
    expect(inserted).toBe(TARGET);
    expect(store.count()).toBe(TARGET);

    const replayed = store.eventsForCapture(capId);
    store.close();
    expect(replayed.length).toBe(TARGET);

    expect(fingerprint(reduce(replayed))).toBe(fingerprint(reduce(events)));

    const timeline = new Timeline(400);
    for (let i = 0; i < replayed.length; i += 500) {
      timeline.add(replayed.slice(i, i + 500));
    }

    // Deterministic PRNG for 25 random timestamps across [start, end]
    let seed = 1337;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const minT = timeline.start;
    const maxT = timeline.end;
    const span = maxT - minT;

    for (let i = 0; i < 25; i++) {
      const t = Math.round(minT + rnd() * span);
      expect(fingerprint(timeline.stateAt(t))).toBe(fingerprint(reduce(events, t)));
    }
  }, 60_000);
});
