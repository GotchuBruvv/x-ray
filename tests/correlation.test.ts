import { expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { makeEvent, type XEvent } from "@xray/schema";
import { FileCorrelator, FsWatchCollector, Ingestor } from "@xray/engine";
import { applyEvent, emptyState, fingerprint, reduce, sessionLinks, Timeline } from "@xray/graph";

const base = Date.parse("2026-12-21T00:00:00Z");
const at = (ms: number) => new Date(base + ms).toISOString();
const path = resolve("example.ts");
const resource = { type: "file" as const, id: path, display: "example.ts" };
const actor = { provider: "codex" as const, session_id: "s" };
const reported = { classification: "provider-reported", confidence: "exact", reason: "adapter" } as const;
const observed = { classification: "os-observed", confidence: "exact", reason: "root" } as const;
const write = makeEvent({ kind: "file.write", source: "codex.exec-json", actor, resource, captured_at: at(100), evidence: reported });
const watch = (ms: number) => makeEvent({ kind: "file.write", source: "fallback.fs", resource,
  captured_at: at(ms), evidence: { ...observed, confidence: "unknown" } });
const link = (e: XEvent, ms = 200) => makeEvent({ kind: "link.inferred", source: "fallback.fs", actor, resource,
  captured_at: at(ms), links: { path_from: e.event_id },
  evidence: { classification: "inferred", confidence: "probable", reason: "path" } });
const session = makeEvent({ kind: "session.start", source: "codex.exec-json", actor, captured_at: at(0), evidence: reported });
const root = (ms: number, key = "p") => makeEvent({ kind: "process.start", source: "fallback.process",
  actor: { ...actor, process_key: key, agent_id: key, session_id: "os:codex" },
  captured_at: at(ms), evidence: observed });
function live(...events: XEvent[]) {
  const s = emptyState();
  for (const e of events) applyEvent(s, e);
  return s;
}

it("moves one observation even beyond the evidence cap and removes the last empty edge", () => {
  const w = watch(0);
  const l = link(w);
  const original = JSON.stringify(w);
  const rest = Array.from({ length: 45 }, (_, i) => watch(i + 1));
  const s = live(w, ...rest, write, l);
  expect([...s.edges.values()].find(e => e.from === "unattributed")).toMatchObject({
    count: 45, firstAt: base + 1, confidence: "unknown",
  });
  expect([...s.edges.values()].find(e => e.from === "agent:codex:s")).toMatchObject({
    count: 2, confidence: "probable", evidence: [w.event_id, write.event_id],
  });
  const done = live(w, write, l);
  expect(done.edges.size).toBe(1);
  expect(done.nodes.has("unattributed")).toBe(false);
  expect(done.nodes.get("agent:codex:s")?.count).toBe(2);
  expect(fingerprint(live(l, write, w))).toBe(fingerprint(done));
  expect(JSON.stringify(w)).toBe(original);
});

it("emits a scoped link once at 3 seconds and expires older observations", () => {
  vi.useFakeTimers();
  const events: XEvent[] = [];
  const fc = new FileCorrelator();
  const watcher = new FsWatchCollector([], e => events.push(e), fc);
  try {
    watcher.start();
    watcher["onChange"](process.cwd(), "example.ts", "change");
    vi.advanceTimersByTime(121);
    watcher["onChange"](process.cwd(), "example.ts", "change");
    vi.advanceTimersByTime(3120);
    fc.remember(write);
    fc.remember(write);
    expect(events).toHaveLength(3);
    const inferred = events[2];
    expect(inferred).toMatchObject({ kind: "link.inferred", links: { path_from: events[1].event_id },
      operation: { detail: `watcher event ${events[1].event_id} attributed to codex ${write.event_id}` },
      evidence: { classification: "inferred", confidence: "probable" } });
    const ingest = new Ingestor({ roots: [process.cwd()] });
    expect(ingest.push(inferred)).toBe(true);
    expect(ingest.push({ ...inferred, links: { path_from: "../outside" } })).toBe(false);
    expect(new Ingestor({ roots: [] }).push(inferred)).toBe(false);
  } finally {
    watcher.stop();
    vi.useRealTimers();
  }
});

it.each([-10000, 2000])("links one root at %i ms in either order", ms => {
  const p = root(ms);
  const s = live(session, p);
  expect(fingerprint(s)).toBe(fingerprint(live(p, session)));
  expect(sessionLinks(s)).toMatchObject([{ from: "proc:p", to: "agent:codex:s", verb: "OBSERVED_IN",
    confidence: "probable", reason: "launch-time proximity" }]);
  expect(s.nodes.get("proc:p")?.meta.linked_session).toBe("s");
});

it("recognizes a Claude root with a shell parent and rejects weak evidence", () => {
  const p = root(-100);
  const claude = { ...p, actor: { ...p.actor, provider: "claude-code", session_id: "os:claude-code" },
    links: { parent_process_key: "shell" } } satisfies XEvent;
  const start = { ...session, actor: { ...session.actor, provider: "claude-code" } } satisfies XEvent;
  expect(sessionLinks(live(claude, start))).toMatchObject([{ to: "agent:claude-code:s" }]);
  expect(sessionLinks(live(claude, { ...start, evidence: { ...reported, confidence: "unknown" } }))).toEqual([]);
});

it("retracts a tentative match when another candidate appears", () => {
  const s = live(root(-10), session, root(10, "q"));
  expect(sessionLinks(s)).toEqual([]);
  for (const id of ["proc:p", "proc:q", "agent:codex:s"]) {
    expect(s.nodes.get(id)?.meta.link_confidence).toBe("ambiguous");
    expect(s.nodes.get(id)?.meta.linked_session).toBeUndefined();
  }
});

it("excludes stale, future, descendant, different-provider and claimed processes", () => {
  const child = root(1);
  const other = root(2, "other");
  expect(sessionLinks(reduce([session, root(-10001, "old"), root(2001, "future"),
    root(0, `local:123:${base - 60000}`),
    { ...child, actor: { ...child.actor, agent_id: "parent" } },
    { ...other, actor: { ...other.actor, provider: "claude-code" } }]))).toEqual([]);
  const next = makeEvent({ kind: "session.start", source: session.source, evidence: reported,
    actor: { ...actor, session_id: "next" }, captured_at: at(1) });
  expect(sessionLinks(live(next, session, root(0))).map(e => e.to)).toEqual(["agent:codex:s"]);
});

it("replays pending links and launch ambiguity across checkpoints", () => {
  const w = watch(50);
  const events = [root(-50), session, link(w, 10), w, write, root(500, "q"), watch(3000)];
  const timeline = new Timeline(3);
  for (const e of [...events].reverse()) timeline.add([e]);
  for (const ms of [10, 50, 100, 500, 50, 3000]) {
    const replay = timeline.stateAt(base + ms);
    const fresh = reduce(events, base + ms);
    expect(fingerprint(replay)).toBe(fingerprint(fresh));
    expect(replay.edges).toEqual(fresh.edges);
    expect(replay.nodes).toEqual(fresh.nodes);
  }
});
