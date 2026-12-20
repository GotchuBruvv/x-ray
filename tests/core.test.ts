import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEvent, redactString, makeEvent, isSensitivePath, providerForImage, type XEvent } from "@xray/schema";
import { reduce, Timeline, fingerprint, project, buildLanes, sessionStats, diffStates, ts } from "@xray/graph";
import {
  generateFixture, EventStore, Ingestor, inScope, parseClaudeHook, parseCodexLine, newCodexState,
  exportJson, exportHtml, previewClaudeHook, installClaudeHook, removeClaudeHook, isClaudeHookInstalled, ProcessSampler,
} from "@xray/engine";

const fx = generateFixture();

describe("schema", () => {
  it("fixture events are all valid and labeled fixture", () => {
    for (const e of fx) {
      const r = parseEvent(JSON.stringify(e));
      expect(r.ok, r.ok ? "" : r.error).toBe(true);
      expect(e.evidence.classification).toBe("fixture");
    }
  });
  it("rejects malformed and oversized input without throwing", () => {
    expect(parseEvent("{not json").ok).toBe(false);
    expect(parseEvent({ schema_version: 2 }).ok).toBe(false);
    expect(parseEvent("x".repeat(20_000)).ok).toBe(false);
    expect(parseEvent(null).ok).toBe(false);
  });
  it("redacts secrets", () => {
    const s = redactString("curl -H 'Authorization: Bearer abcdefghijk12345' https://x.io/?q=secret+search&token=zzz OPENAI_API_KEY=sk-proj-abcdefghijklmnop ghp_abcdefghijklmnopqrstuvwxyz0123 --password hunter2");
    expect(s).not.toMatch(/abcdefghijk12345|secret\+search|zzz|sk-proj-abcdefghijklmnop|ghp_abcdefghijklmnopqrstuvwxyz0123|hunter2/);
  });
  it("hides sensitive file paths", () => {
    expect(isSensitivePath("C:/proj/.env")).toBe(true);
    expect(isSensitivePath("/home/u/.ssh/id_rsa")).toBe(true);
    expect(isSensitivePath("C:/proj/src/env.ts")).toBe(false);
    const e = makeEvent({ kind: "file.read", source: "test", resource: { type: "file", id: "C:/proj/.env.local", display: ".env.local" }, evidence: { classification: "os-observed", confidence: "exact", reason: "t" } });
    expect(e.resource.display).toBe("[sensitive file]");
    expect(JSON.stringify(e)).not.toContain(".env.local");
  });
  it("maps executables to providers", () => {
    expect(providerForImage("C:\\x\\claude.exe")).toBe("claude-code");
    expect(providerForImage("Codex.exe")).toBe("codex");
    expect(providerForImage("agy.exe")).toBe("antigravity");
    expect(providerForImage("notepad.exe")).toBe(null);
  });
});

describe("graph reducer", () => {
  it("fixture ground truth: 3 agents, unattributed lane, overlap, gap, unknown model", () => {
    const s = reduce(fx);
    const agents = [...s.nodes.values()].filter((n) => n.type === "agent");
    expect(agents.map((a) => a.provider).sort()).toEqual(["antigravity", "claude-code", "codex"]);
    expect(agents.find((a) => a.provider === "antigravity")!.model ?? null).toBe(null);
    expect(s.nodes.has("unattributed")).toBe(true);
    expect(s.conflicts.some((c) => c.label === "Graph.tsx" && c.agents.length === 2)).toBe(true);
    expect(s.gaps.length).toBe(1);
    expect([...s.nodes.values()].some((n) => n.type === "host" && n.label.includes("loopback"))).toBe(true);
  });
  it("OS events from a child process inherit the spawning agent (process_key, not pid)", () => {
    const s = reduce(fx);
    const e = [...s.edges.values()].find((x) => x.verb === "CONNECTS_TO" && x.to.includes("registry.npmjs.org"));
    expect(e?.from).toMatch(/^agent:codex:/);
  });
  it("is deterministic regardless of input order and dedups source ids", () => {
    const shuffled = [...fx].reverse();
    const dup = fx.slice(0, 50).map((e) => ({ ...e, event_id: e.event_id + "_dup" }));
    expect(fingerprint(reduce(shuffled.concat(dup)))).toBe(fingerprint(reduce(fx)));
  });
  it("timeline seek reconstructs the same graph as a fresh reduce at that time", () => {
    const tl = new Timeline(37);
    // feed in chunks, out of order
    const chunks = [fx.slice(200), fx.slice(0, 200)];
    for (const c of chunks) tl.add(c);
    for (const frac of [0, 0.1, 0.33, 0.5, 0.77, 1]) {
      const t = tl.start + (tl.end - tl.start) * frac;
      expect(fingerprint(tl.stateAt(t))).toBe(fingerprint(reduce(fx, t)));
    }
  });
  it("projection layout is stable and respects node caps & collapse", () => {
    const s = reduce(fx);
    const a = project(s, { maxNodes: 400 });
    const b = project(s, { maxNodes: 400 });
    expect(a.nodes.map((n) => `${n.id}@${n.x},${n.y}`)).toEqual(b.nodes.map((n) => `${n.id}@${n.x},${n.y}`));
    const capped = project(s, { maxNodes: 10 });
    expect(capped.nodes.length).toBeLessThanOrEqual(10);
    expect(capped.hidden).toBeGreaterThan(0);
    const collapsed = project(s, { collapseThreshold: 3 });
    expect(collapsed.nodes.some((n) => n.type === "directory")).toBe(true);
  });
  it("filters by agent and confidence", () => {
    const s = reduce(fx);
    const codex = [...s.nodes.values()].find((n) => n.provider === "codex" && n.type === "agent")!;
    const p = project(s, { providers: new Set([codex.id]) });
    expect(p.nodes.filter((n) => n.type === "agent").map((n) => n.id)).toEqual([codex.id]);
    const exact = project(s, { minConfidence: "exact" });
    expect(exact.edges.every((e) => e.confidence === "exact")).toBe(true);
  });
  it("lanes, stats and diffs", () => {
    const lanes = buildLanes(fx);
    expect(lanes.map((l) => l.id)).toContain("__gaps");
    expect(lanes.length).toBeGreaterThanOrEqual(5);
    const stats = sessionStats(reduce(fx));
    const claude = stats.find((x) => x.label.startsWith("Claude"))!;
    expect(claude.writes).toBeGreaterThan(0);
    expect(claude.toolErrors).toBe(1);
    const mid = ts(fx[0]) + 20_000;
    const d = diffStates(reduce(fx, mid), reduce(fx));
    expect(d.addedEdges.length).toBeGreaterThan(0);
    expect(d.removedEdges.length).toBe(0);
  });
});

describe("store", () => {
  it("persists, dedups, replays and applies retention", () => {
    const st = new EventStore(":memory:");
    expect(st.version).toBe(1);
    const cap = st.startCapture("test", "fixture");
    expect(st.append(fx)).toBe(fx.length);
    expect(st.append(fx.slice(0, 10))).toBe(0);
    const back = st.eventsForCapture(cap);
    expect(back.length).toBe(fx.length);
    expect(fingerprint(reduce(back))).toBe(fingerprint(reduce(fx)));
    expect(st.captures()[0].event_count).toBe(fx.length);
    expect(st.recoverUnclosed()).toEqual([cap]);
    expect(st.applyRetention(7, 10_000)).toBeGreaterThan(0); // size budget enforced (fixture is dated "old" too)
    st.purgeAll();
    expect(st.count()).toBe(0);
    st.close();
  });
});

describe("ingest & scope", () => {
  const root = mkdtempSync(join(tmpdir(), "xray-scope-"));
  it("inScope blocks traversal and outside paths", () => {
    expect(inScope(join(root, "a.ts"), [root])).toBe(true);
    expect(inScope(join(root, "..", "x.ts"), [root])).toBe(false);
    expect(inScope(root + "-other/x.ts", [root])).toBe(false);
    expect(inScope("C:/Windows/system32/x", [root])).toBe(false);
  });
  it("excluded data is never queued; invalid counted; overflow produces visible gap", () => {
    const ing = new Ingestor({ roots: [root] }, { maxQueue: 3 });
    const got: XEvent[] = [];
    ing.onBatch((b) => got.push(...b));
    const mk = (p: string) => makeEvent({ kind: "file.write", source: "fallback.fs", resource: { type: "file", id: p, display: p }, evidence: { classification: "os-observed", confidence: "unknown", reason: "t" } });
    expect(ing.push(mk("C:/outside/secret.ts"))).toBe(false);
    expect(ing.push(mk(join(root, ".env")))).toBe(false);
    expect(ing.push("garbage")).toBe(false);
    for (let i = 0; i < 5; i++) ing.push(mk(join(root, `f${i}.ts`)));
    ing.flush();
    expect(ing.stats.rejectedScope).toBe(2);
    expect(ing.stats.rejectedInvalid).toBe(1);
    expect(ing.stats.dropped).toBe(2);
    expect(got.some((e) => e.kind === "capture.gap")).toBe(true);
    expect(got.filter((e) => e.kind === "file.write").length).toBe(3);
  });
});

describe("Claude Code hook adapter", () => {
  it("maps documented payloads, never stores prompt text", () => {
    const base = { session_id: "s-1", cwd: "D:/proj", transcript_path: "C:/Users/u/.claude/x.jsonl" };
    const evs = [
      ...parseClaudeHook({ ...base, hook_event_name: "SessionStart", source: "startup" }),
      ...parseClaudeHook({ ...base, hook_event_name: "UserPromptSubmit", prompt: "my secret plan sk-ant-abcdefghijklmnopq" }),
      ...parseClaudeHook({ ...base, hook_event_name: "PreToolUse", tool_name: "Edit", tool_use_id: "t1", tool_input: { file_path: "D:/proj/src/a.ts", old_string: "a\nb", new_string: "a\nb\nc" } }),
      ...parseClaudeHook({ ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_use_id: "t1", tool_input: { file_path: "D:/proj/src/a.ts", old_string: "a\nb", new_string: "a\nb\nc" }, tool_response: { success: true } }),
      ...parseClaudeHook({ ...base, hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "t2", tool_input: { command: "npm test --token=abc123" }, tool_response: { is_error: true } }),
      ...parseClaudeHook({ ...base, hook_event_name: "PostToolUse", tool_name: "WebFetch", tool_use_id: "t3", tool_input: { url: "https://docs.example.com/a?key=zzz" } }),
      ...parseClaudeHook({ ...base, hook_event_name: "Unknown" }),
      ...parseClaudeHook({} as any),
    ];
    for (const e of evs) expect(parseEvent(e).ok).toBe(true);
    const kinds = evs.map((e) => e.kind);
    expect(kinds).toEqual(["session.start", "context.reported", "tool.start", "tool.end", "file.write", "tool.error", "tool.end", "web.visit.reported"]);
    const all = JSON.stringify(evs);
    expect(all).not.toContain("my secret plan");
    expect(all).not.toContain("abc123");
    expect(all).not.toContain("key=zzz");
    expect(evs.find((e) => e.kind === "file.write")!.operation.lines_added).toBe(3);
    expect(evs.every((e) => e.evidence.classification === "provider-reported")).toBe(true);
  });
});

describe("Codex exec --json adapter", () => {
  it("parses the real recorded 0.177.4 stream shape", () => {
    const lines = [
      `{"type":"thread.started","thread_id":"th-1"}`,
      `{"type":"turn.started"}`,
      `{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"hidden text"}}`,
      `{"type":"item.started","item":{"id":"item_1","type":"command_execution","command":"powershell -Command echo done","aggregated_output":"","exit_code":null,"status":"in_progress"}}`,
      `{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"powershell -Command echo done","aggregated_output":"done","exit_code":0,"status":"completed"}}`,
      `{"type":"item.completed","item":{"id":"item_2","type":"file_change","changes":[{"path":"out.txt","kind":"add"},{"path":"src/a.ts","kind":"update"}],"status":"completed"}}`,
      `{"type":"item.completed","item":{"id":"item_3","type":"web_search","query":"vitest config"}}`,
      `{"type":"turn.completed","usage":{"input_tokens":26908,"cached_input_tokens":23103,"output_tokens":114}}`,
      `not json`,
    ];
    const st = newCodexState("D:/work/proj");
    const evs = lines.flatMap((l) => parseCodexLine(l, st));
    expect(evs.map((e) => e.kind)).toEqual(["session.start", "tool.start", "tool.end", "file.create", "file.write", "search.reported", "usage.reported"]);
    expect(evs.every((e) => e.actor.session_id === "th-1")).toBe(true);
    expect(JSON.stringify(evs)).not.toContain("hidden text");
    expect(evs.find((e) => e.kind === "usage.reported")!.operation.detail).toContain("26,908");
    for (const e of evs) expect(parseEvent(e).ok).toBe(true);
  });
});

describe("hook setup", () => {
  it("preview/install/remove never clobbers existing hooks", () => {
    const dir = mkdtempSync(join(tmpdir(), "xray-hook-"));
    const f = join(dir, ".claude", "settings.json");
    installClaudeHook(f, "C:/x/xray-hook.mjs");
    expect(isClaudeHookInstalled(f)).toBe(true);
    rmSync(f);
    const existing = { model: "opus", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "my-guard" }] }] } };
    writeFileSync(f, JSON.stringify(existing));
    const pv = previewClaudeHook(f, "C:/x/xray-hook.mjs");
    expect(JSON.parse(pv.after).hooks.PreToolUse.length).toBe(2);
    expect(readFileSync(f, "utf8")).toBe(JSON.stringify(existing)); // preview writes nothing
    const { backup } = installClaudeHook(f, "C:/x/xray-hook.mjs");
    expect(backup).toBeTruthy();
    expect(installClaudeHook(f, "C:/x/xray-hook.mjs").backup).toBe(null); // idempotent
    expect(removeClaudeHook(f)).toBe(true);
    expect(JSON.parse(readFileSync(f, "utf8"))).toEqual(existing);
    rmSync(dir, { recursive: true });
  });
});

describe("process sampler (snapshot logic)", () => {
  it("tracks AI trees only, uses start-time keys, survives PID reuse", () => {
    const out: XEvent[] = [];
    const s = new ProcessSampler((e) => out.push(e), "dev");
    const snap = (procs: any[], tcp: any[] = []) => s.onSnapshot(JSON.stringify({ procs, tcp }));
    snap([
      { ProcessId: 10, ParentProcessId: 1, Name: "explorer.exe", t: 100 },
      { ProcessId: 20, ParentProcessId: 10, Name: "claude.exe", t: 200 },
      { ProcessId: 30, ParentProcessId: 20, Name: "node.exe", t: 300 },
      { ProcessId: 40, ParentProcessId: 10, Name: "notepad.exe", t: 400 },
    ], [{ p: 30, ra: "127.0.0.1", rp: 5432, lp: 50000 }, { p: 40, ra: "1.2.3.4", rp: 443, lp: 50001 }]);
    expect(out.filter((e) => e.kind === "process.start").map((e) => e.links?.image)).toEqual(["claude.exe", "node.exe"]);
    expect(out.filter((e) => e.kind === "network.connect").length).toBe(1);
    out.length = 0;
    // pid 30 exits and is reused by an unrelated process started later under explorer
    snap([
      { ProcessId: 10, ParentProcessId: 1, Name: "explorer.exe", t: 100 },
      { ProcessId: 20, ParentProcessId: 10, Name: "claude.exe", t: 200 },
      { ProcessId: 30, ParentProcessId: 10, Name: "node.exe", t: 900 },
    ]);
    expect(out.map((e) => e.kind).sort()).toEqual(["network.close", "process.exit"]);
  });
});

describe("export", () => {
  it("public demo export strips paths, sessions, hosts and free text; HTML has no scripts", () => {
    const j = exportJson(fx, { publicDemo: true });
    for (const bad of ["c1a7e2f0-demo", "registry.npmjs.org", "src/components/Graph.tsx", "acme-web", "jose jwtVerify", "demo-device:4242"]) expect(j).not.toContain(bad);
    const h = exportHtml(fx, { publicDemo: true });
    expect(h).not.toMatch(/<script/i);
    expect(h).toContain("DEMO DATA");
  });
});
