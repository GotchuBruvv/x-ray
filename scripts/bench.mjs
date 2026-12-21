#!/usr/bin/env node
// X-RAY end-to-end performance benchmark (real code paths, local temp SQLite only).
// Usage: node scripts/bench.mjs
import { registerHooks } from "node:module";
import { readFileSync, mkdtempSync, rmSync, statSync, existsSync } from "node:fs";
import { tmpdir, cpus, totalmem, platform, release, arch } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import ts from "typescript";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

const WORKSPACE_MAP = {
  "@xray/schema": join(REPO_ROOT, "packages", "schema", "src", "index.ts"),
  "@xray/graph": join(REPO_ROOT, "packages", "graph", "src", "index.ts"),
  "@xray/engine": join(REPO_ROOT, "packages", "engine", "src", "index.ts"),
};

// Synchronously transpile workspace .ts files (supports parameter properties on Node 26 strip-only mode).
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (WORKSPACE_MAP[specifier]) {
      return { url: pathToFileURL(WORKSPACE_MAP[specifier]).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file://") && url.endsWith(".ts")) {
      const filePath = fileURLToPath(url);
      const src = readFileSync(filePath, "utf8");
      const out = ts.transpileModule(src, {
        fileName: filePath,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          verbatimModuleSyntax: false,
          esModuleInterop: true,
        },
      });
      return { format: "module", source: out.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { generateFixture, Ingestor, EventStore } = await import("@xray/engine");
const { emptyState, applyEvent, Timeline, project, ts: eventTs } = await import("@xray/graph");

// ---------------------------------------------------------------- helpers

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarize(values) {
  const s = [...values].sort((a, b) => a - b);
  const mean = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
  return {
    count: s.length,
    mean,
    min: s[0] ?? 0,
    p50: percentile(s, 50),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
    max: s[s.length - 1] ?? 0,
  };
}

function fmt(n, d = 2) {
  return Number.isFinite(n) ? n.toFixed(d) : "n/a";
}

function fileSizeSafe(p) {
  return existsSync(p) ? statSync(p).size : 0;
}

function totalDbBytes(dbPath) {
  return fileSizeSafe(dbPath) + fileSizeSafe(dbPath + "-wal") + fileSizeSafe(dbPath + "-shm");
}

function makeShiftedEvents(count, rootDir, prefix = "bench", includeSecrets = false) {
  const base = generateFixture({ start: "2026-12-21T01:00:00.000Z", seed: 42 });
  const baseStart = eventTs(base[0]);
  const baseSpan = Math.max(1, eventTs(base[base.length - 1]) - baseStart + 1000);
  const events = [];
  let batchIdx = 0;
  while (events.length < count) {
    const shiftMs = batchIdx * baseSpan;
    for (let i = 0; i < base.length && events.length < count; i++) {
      const src = base[i];
      const idx = events.length;
      const isFile = src.resource.type === "file" || src.resource.type === "directory";
      const filePath = isFile ? join(rootDir, `d${idx % 40}`, `f${idx % 12}.ts`) : src.resource.id;
      const detail =
        includeSecrets && idx % 10 === 0
          ? "curl --token=super_secret_bench_token_12345 -H 'Authorization: Bearer abcdefghijklmnop'"
          : src.operation.detail;
      events.push({
        ...src,
        event_id: `evt_${prefix}_${String(idx).padStart(6, "0")}`,
        source_event_id: `bench:${prefix}:${idx}`,
        source: isFile ? "fallback.fs" : src.source,
        occurred_at: new Date(Date.parse(src.occurred_at) + shiftMs).toISOString(),
        captured_at: new Date(Date.parse(src.captured_at) + shiftMs).toISOString(),
        resource: isFile ? { ...src.resource, id: filePath, display: `d${idx % 40}/f${idx % 12}.ts` } : { ...src.resource },
        operation: detail !== undefined ? { ...src.operation, detail } : { ...src.operation },
        evidence: { ...src.evidence },
        actor: { ...src.actor },
        privacy: { ...src.privacy },
      });
    }
    batchIdx++;
  }
  return events;
}

function makeRich400NodeEvents(rootDir) {
  // Build events spanning 40 directories x 10 files = 400 files + 3 agents + tools/hosts/procs
  // so that with collapseThreshold=1000, project(state, { maxNodes: 400 }) returns exactly 400 visible nodes.
  const base = generateFixture({ start: "2026-12-21T01:00:00.000Z", seed: 7 });
  const t0 = eventTs(base[0]);
  const events = [];
  const providers = [
    { provider: "claude-code", session: "bench-s1", model: "claude-opus-5-5" },
    { provider: "codex", session: "bench-s2", model: "gpt-6.3" },
    { provider: "antigravity", session: "bench-s3", model: null },
  ];
  for (let i = 0; i < 420; i++) {
    const p = providers[i % providers.length];
    const dirIdx = i % 40;
    const fileIdx = Math.floor(i / 40);
    const id = join(rootDir, `dir_${dirIdx}`, `mod_${fileIdx}.ts`);
    events.push({
      schema_version: 1,
      event_id: `evt_p400_${i}`,
      source_event_id: `bench:p400:${i}`,
      captured_at: new Date(t0 + i * 100 + 10).toISOString(),
      occurred_at: new Date(t0 + i * 100).toISOString(),
      source: "claude-code.hook",
      source_version: "1",
      device_id: "bench-device",
      kind: i % 3 === 0 ? "file.write" : "file.read",
      actor: { provider: p.provider, session_id: p.session, agent_id: null, process_key: null, model: p.model },
      project_id: "bench-proj",
      resource: { type: "file", id, display: `dir_${dirIdx}/mod_${fileIdx}.ts` },
      operation: { status: "observed", bytes: 1024 },
      evidence: { classification: "provider-reported", confidence: "exact", reason: "bench" },
      privacy: { redacted: true, content_retained: false },
    });
  }
  return events;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runPacedPipeline({ label, ratePerSec, durationSec, rootDir, dbPath }) {
  const totalEvents = ratePerSec * durationSec;
  const events = makeShiftedEvents(totalEvents, rootDir, label.replace(/\W+/g, "_"), true);
  const rawLines = events.map((e) => JSON.stringify(e));
  const nowIso = new Date().toISOString();

  // Keep occurred_at monotonically advancing in real time around now for realistic store ordering
  const pushedAt = new Map();
  const latenciesMs = [];
  const commitLatenciesMs = [];

  const store = new EventStore(dbPath);
  const capId = store.startCapture(label, "bench");
  const timeline = new Timeline(400);
  const ing = new Ingestor({ roots: [rootDir] }, { maxQueue: 20_000, flushMs: 150 });

  let batchCount = 0;
  let storedCount = 0;
  let gapCount = 0;
  ing.onBatch((batch) => {
    const tBatch = performance.now();
    batchCount++;
    for (const e of batch) {
      if (e.kind === "capture.gap") {
        gapCount++;
        continue;
      }
      const t0 = pushedAt.get(e.event_id);
      if (t0 !== undefined) latenciesMs.push(tBatch - t0);
    }
    storedCount += store.append(batch, capId);
    timeline.add(batch);
    const tAfter = performance.now();
    for (const e of batch) {
      const t0 = pushedAt.get(e.event_id);
      if (t0 !== undefined) commitLatenciesMs.push(tAfter - t0);
    }
  });

  ing.start();
  const wallStart = performance.now();
  const tickMs = 10;
  let sent = 0;

  while (sent < totalEvents) {
    const elapsedSec = (performance.now() - wallStart) / 1000;
    const target = Math.min(totalEvents, Math.floor((elapsedSec + tickMs / 1000) * ratePerSec));
    while (sent < target) {
      const id = events[sent].event_id;
      pushedAt.set(id, performance.now());
      ing.push(rawLines[sent]);
      sent++;
    }
    if (sent < totalEvents) await sleep(tickMs);
  }
  const wallElapsedMs = performance.now() - wallStart;
  ing.stop(); // final flush
  store.endCapture();

  const beforeCkptBytes = totalDbBytes(dbPath);
  store.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  const afterCkptBytes = fileSizeSafe(dbPath);
  const dbEventCount = store.count();
  store.close();

  const lat = summarize(latenciesMs);
  const commitLat = summarize(commitLatenciesMs);
  return {
    label,
    ratePerSec,
    durationSec,
    sent,
    accepted: ing.stats.accepted,
    rejectedInvalid: ing.stats.rejectedInvalid,
    rejectedScope: ing.stats.rejectedScope,
    duplicates: ing.stats.duplicates,
    dropped: ing.stats.dropped,
    gapCount,
    storedCount,
    dbEventCount,
    batches: batchCount,
    wallElapsedMs,
    actualRate: sent / (wallElapsedMs / 1000),
    latencyPushToBatchMs: lat,
    latencyPushToCommitMs: commitLat,
    beforeCkptBytes,
    afterCkptBytes,
    bytesPerEventAfterCkpt: dbEventCount ? afterCkptBytes / dbEventCount : 0,
    bytesPerEventWithWal: dbEventCount ? beforeCkptBytes / dbEventCount : 0,
    unusedIso: nowIso,
  };
}

// ---------------------------------------------------------------- run benchmarks

const tempDir = mkdtempSync(join(tmpdir(), "xray-bench-"));
const rootDir = join(tempDir, "workspace");

try {
  const cpuList = cpus();
  const machine = {
    cpuModel: cpuList[0]?.model?.trim() ?? "unknown",
    cores: cpuList.length,
    ramBytes: totalmem(),
    ramGiB: totalmem() / 1024 ** 3,
    platform: platform(),
    release: release(),
    arch: arch(),
    nodeVersion: process.version,
    timestamp: new Date().toISOString(),
  };

  console.log("=== X-RAY Performance Benchmark ===");
  console.log(`CPU:   ${machine.cpuModel} (${machine.cores} logical cores)`);
  console.log(`RAM:   ${fmt(machine.ramGiB, 2)} GiB`);
  console.log(`OS:    ${machine.platform} ${machine.release} (${machine.arch})`);
  console.log(`Node:  ${machine.nodeVersion}`);
  console.log(`Date:  ${machine.timestamp}`);
  console.log("");

  // 1. Ingest + validate + redact throughput (20,000 raw NDJSON lines, ~10% containing secrets)
  const THROUGHPUT_N = 20_000;
  const tpEvents = makeShiftedEvents(THROUGHPUT_N, rootDir, "tp", true);
  const tpLines = tpEvents.map((e) => JSON.stringify(e));
  const tpIng = new Ingestor({ roots: [rootDir] }, { maxQueue: THROUGHPUT_N + 100, flushMs: 60_000 });
  const tTp0 = performance.now();
  for (let i = 0; i < THROUGHPUT_N; i++) tpIng.push(tpLines[i]);
  const tTpMs = performance.now() - tTp0;
  const tpRate = THROUGHPUT_N / (tTpMs / 1000);
  console.log(
    `1. Ingest+validate+redact: ${THROUGHPUT_N} events in ${fmt(tTpMs)} ms = ${fmt(tpRate, 0)} ev/s ` +
      `(accepted=${tpIng.stats.accepted}, invalid=${tpIng.stats.rejectedInvalid}, scope=${tpIng.stats.rejectedScope})`,
  );

  // 2. Sustained 200 ev/s for 10s
  console.log("2. Running sustained 200 ev/s for 10s...");
  const sustained = await runPacedPipeline({
    label: "sustained-200-10s",
    ratePerSec: 200,
    durationSec: 10,
    rootDir,
    dbPath: join(tempDir, "sustained.db"),
  });
  console.log(
    `   sent=${sustained.sent}, accepted=${sustained.accepted}, stored=${sustained.storedCount}, dropped=${sustained.dropped}, gaps=${sustained.gapCount}, ` +
      `actual=${fmt(sustained.actualRate, 1)} ev/s`,
  );
  console.log(
    `   push→batch latency: p50=${fmt(sustained.latencyPushToBatchMs.p50)} ms, p95=${fmt(sustained.latencyPushToBatchMs.p95)} ms, max=${fmt(sustained.latencyPushToBatchMs.max)} ms`,
  );
  console.log(
    `   push→store+timeline: p50=${fmt(sustained.latencyPushToCommitMs.p50)} ms, p95=${fmt(sustained.latencyPushToCommitMs.p95)} ms, max=${fmt(sustained.latencyPushToCommitMs.max)} ms`,
  );
  console.log(
    `   SQLite size: ${sustained.afterCkptBytes} bytes after checkpoint (${fmt(sustained.bytesPerEventAfterCkpt, 1)} bytes/event), ${sustained.beforeCkptBytes} bytes incl. WAL (${fmt(sustained.bytesPerEventWithWal, 1)} bytes/event)`,
  );

  // 3. Burst 1000 ev/s for 3s
  console.log("3. Running burst 1000 ev/s for 3s...");
  const burst = await runPacedPipeline({
    label: "burst-1000-3s",
    ratePerSec: 1000,
    durationSec: 3,
    rootDir,
    dbPath: join(tempDir, "burst.db"),
  });
  console.log(
    `   sent=${burst.sent}, accepted=${burst.accepted}, stored=${burst.storedCount}, dropped=${burst.dropped}, gaps=${burst.gapCount}, ` +
      `actual=${fmt(burst.actualRate, 1)} ev/s`,
  );
  console.log(
    `   push→batch latency: p50=${fmt(burst.latencyPushToBatchMs.p50)} ms, p95=${fmt(burst.latencyPushToBatchMs.p95)} ms, max=${fmt(burst.latencyPushToBatchMs.max)} ms`,
  );
  console.log(
    `   push→store+timeline: p50=${fmt(burst.latencyPushToCommitMs.p50)} ms, p95=${fmt(burst.latencyPushToCommitMs.p95)} ms, max=${fmt(burst.latencyPushToCommitMs.max)} ms`,
  );
  console.log(
    `   SQLite size: ${burst.afterCkptBytes} bytes after checkpoint (${fmt(burst.bytesPerEventAfterCkpt, 1)} bytes/event), ${burst.beforeCkptBytes} bytes incl. WAL (${fmt(burst.bytesPerEventWithWal, 1)} bytes/event)`,
  );

  // 4. Reducer applyEvent time per event (50k events)
  const FIFTY_K = 50_000;
  const events50k = makeShiftedEvents(FIFTY_K, rootDir, "red50k", false);
  const redState = emptyState();
  const tRed0 = performance.now();
  for (let i = 0; i < FIFTY_K; i++) applyEvent(redState, events50k[i]);
  const tRedMs = performance.now() - tRed0;
  const redUsPerEvent = (tRedMs * 1000) / FIFTY_K;
  const redRate = FIFTY_K / (tRedMs / 1000);
  console.log(
    `4. Reducer applyEvent (50k events): ${fmt(tRedMs)} ms total = ${fmt(redUsPerEvent, 2)} µs/event (${fmt(redRate, 0)} ev/s)`,
  );

  // 5. project() time for 400 visible nodes
  const richEvents = makeRich400NodeEvents(rootDir);
  const richState = emptyState();
  for (const e of richEvents) applyEvent(richState, e);
  const filterOpts = { maxNodes: 400, collapseThreshold: 1000 };
  // Warmup
  const sampleProj = project(richState, filterOpts);
  for (let i = 0; i < 5; i++) project(richState, filterOpts);
  const projTimes = [];
  for (let i = 0; i < 50; i++) {
    const t0 = performance.now();
    project(richState, filterOpts);
    projTimes.push(performance.now() - t0);
  }
  const projSum = summarize(projTimes);
  console.log(
    `5. project() (${sampleProj.nodes.length} visible nodes, ${sampleProj.edges.length} edges, hidden=${sampleProj.hidden}, 50 runs): ` +
      `mean=${fmt(projSum.mean)} ms, p50=${fmt(projSum.p50)} ms, p95=${fmt(projSum.p95)} ms, max=${fmt(projSum.max)} ms`,
  );

  // 6. Timeline.stateAt seek time at 50k events
  const tl = new Timeline(400);
  const tLoad0 = performance.now();
  for (let i = 0; i < FIFTY_K; i += 500) tl.add(events50k.slice(i, i + 500));
  const tLoadMs = performance.now() - tLoad0;

  let seed = 2026;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const span = tl.end - tl.start;
  const seekTimes = [];
  for (let i = 0; i < 50; i++) {
    const t = Math.round(tl.start + rnd() * span);
    const t0 = performance.now();
    tl.stateAt(t);
    seekTimes.push(performance.now() - t0);
  }
  const seekSum = summarize(seekTimes);
  console.log(
    `6. Timeline.stateAt at 50k events (checkpointEvery=400, load=${fmt(tLoadMs)} ms, 50 random seeks): ` +
      `mean=${fmt(seekSum.mean)} ms, p50=${fmt(seekSum.p50)} ms, p95=${fmt(seekSum.p95)} ms, max=${fmt(seekSum.max)} ms`,
  );

  // Emit JSON summary line for exact capture if needed
  if (process.argv.includes("--json")) {
    console.log("\nJSON_RESULT=" + JSON.stringify({
      machine,
      throughput: { events: THROUGHPUT_N, elapsedMs: tTpMs, eventsPerSec: tpRate, stats: tpIng.stats },
      sustained,
      burst,
      reducer: { events: FIFTY_K, elapsedMs: tRedMs, usPerEvent: redUsPerEvent, eventsPerSec: redRate },
      project400: { visibleNodes: sampleProj.nodes.length, edges: sampleProj.edges.length, hidden: sampleProj.hidden, totalNodes: richState.nodes.size, ...projSum },
      timelineSeek50k: { events: FIFTY_K, checkpointEvery: 400, loadMs: tLoadMs, ...seekSum },
    }));
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
