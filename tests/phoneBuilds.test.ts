import { expect, it, vi } from "vitest";
import type { XEvent } from "@xray/schema";
import { cleanBuilds, cleanTeams, withTeams } from "../packages/remote/src/builds";
import { BuildWatch } from "../apps/desktop/electron/buildWatch.ts";
import { phoneBuilds, phoneTeams, throttleBuilds } from "../apps/desktop/electron/phoneBuilds.ts";
import type { TermInfo } from "../apps/desktop/electron/terminals.ts";

it("only exports build status, counting all items before clipping", () => {
  const item = { text: "Test", state: "done", who: "Lead", note: "private" };
  const term = {
    id: "t1", folder: "C:\\private\\demo", title: "Lead", exit: null, waitUntil: null,
    plan: { auto: true, prompt: "private", accounts: ["private"] }, text: "private", asked: ["private"],
    progress: { ask: "plan", notes: "private", now: "Testing", goals: Array(90).fill(item),
      tasks: Array(30).fill({ ...item, state: "todo" }) },
  } as unknown as TermInfo;
  const data = phoneBuilds([{ ...term, plan: null }, term], []);
  expect(data.builds).toHaveLength(1);
  const lead = { ...term, plan: { ...term.plan, lead: { agent: "codex" } } } as TermInfo;
  expect(phoneBuilds([lead], [], new Set(["t1"])).builds[0]).toMatchObject({ paused: true, agent: "codex" });
  expect(data.builds[0]).toMatchObject({ project: "demo", running: true, asking: true, auto: true, share: 75 });
  expect(data.builds[0].goals).toHaveLength(60);
  expect(JSON.stringify(data)).not.toContain("private");
  expect(phoneBuilds([], []).builds).toEqual([]);
  // no notes, what waits for the lead, and what is being done before what is finished
  const row = (id: string, state: string) => ({ id, text: id, state, who: "", note: `note ${id}` });
  const list = phoneBuilds([{ ...term, name: "Shop", asked: [{ ...row("U1", "todo"), note: "task" }], progress: { ...term.progress!, goals: [], tasks: [row("T1", "done"), row("T2", "blocked"), row("T3", "doing")] } } as unknown as TermInfo], []).builds[0];
  expect(list).toMatchObject({ name: "Shop", edit: true });
  expect(list.tasks.map((x) => x.id)).toEqual(["U1", "T3", "T2", "T1"]);
  expect(list.tasks[0].waits).toBe(true);
  expect(JSON.stringify(list)).not.toContain("note");
});

it("coalesces changes for one second", () => {
  vi.useFakeTimers();
  try {
    const send = vi.fn(), change = throttleBuilds(send);
    change();
    vi.advanceTimersByTime(999);
    change();
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(1);
    change();
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("marks a text that was hidden or shortened, on both sides, so that it is never written back", () => {
  const of = (text: string) => { const once = cleanBuilds({ builds: [{ id: "t1", title: "Lead", tasks: [{ id: "T1", text, state: "todo" }] }] }); return [once, cleanBuilds(once)].map((b) => b.builds[0].tasks[0].cut); };
  expect(of("Make the title bigger")).toEqual([undefined, undefined]);
  expect(of("Read /home/me/notes.txt")).toEqual([true, true]);
  expect(of("x".repeat(401))).toEqual([true, true]);
  for (const path of ["/srv/customer/project", "/data/customer/private", "/projects/alice/internal", "/run/user/1000/private", "`/app/customer/acme/private.key`", "[/data/x/y]", "at:/data/x/y"]) expect(of(`Look into ${path}`)).toEqual([true, true]);
  for (const web of ["Repair /api/login", "Move /health", "Test read/write and 1/2", "See https://example.com/a/b"]) expect(of(web)).toEqual([undefined, undefined]);
  const name = (n: string) => { const once = cleanBuilds({ builds: [{ id: "t1", title: "Lead", name: n }] }); return [once, cleanBuilds(once)].map((b) => b.builds[0].nameCut); };
  expect(name("Shop")).toEqual([undefined, undefined]);
  expect(name("Release /home/me/shop")).toEqual([true, true]);
  // an id that is a path stays here, and its item cannot be changed from the phone
  expect(cleanBuilds({ builds: [{ id: "t1", title: "Lead", tasks: [{ id: "/home/alice", text: "x", state: "todo" }] }] }).builds[0].tasks[0].id).toBeUndefined();
});

let n = 0;
const event = (kind: string, resource: string, more: { tool?: boolean; added?: number } = {}) => ({ kind, event_id: `e${++n}`, source_event_id: `s${n}`, source: "hook", occurred_at: new Date(5000 + n).toISOString(), captured_at: new Date(5000 + n).toISOString(),
  actor: { provider: "codex", session_id: "one" }, resource: { type: "file", id: resource, display: resource }, operation: { status: "ok", ...(more.added ? { lines_added: more.added } : {}) }, evidence: { classification: "provider-reported", confidence: "exact", reason: "" }, privacy: { redacted: true, content_retained: false } }) as unknown as XEvent;
const build = { id: "t1", folder: "C:\\work\\shop", title: "Lead", exit: null, waitUntil: null, asking: false, startedAt: 1, plan: { auto: true, lead: { agent: "claude-code", model: "" }, workers: [{ agent: "codex", model: "gpt-6.1", job: "any" }] },
  progress: { ask: "", notes: "", now: "", goals: [], tasks: [{ id: "T1", text: "Fix the cart", state: "doing", who: "Codex", note: "private" }] } } as unknown as TermInfo;

it("tells the phone who works, on what and with which files, without any folder", () => {
  const watch = new BuildWatch();
  expect(watch.ingest([event("file.write", "C:/work/shop/src/cart.ts", { added: 4 })], false)).toBe(false); // nothing builds
  expect(watch.state.nodes.size).toBe(0);
  expect(watch.ingest([event("file.write", "C:/work/shop/src/cart.ts", { added: 4 }), event("tool.start", "Bash")], true)).toBe(true);
  expect(watch.ingest([event("resource.sample", "x"), event("network.connect", "x")], true)).toBe(false);
  const made = phoneBuilds([build], [], new Set(), [], watch.state), team = cleanBuilds(cleanBuilds(made)).builds[0].team!;
  expect(team).toMatchObject([{ agent: "claude-code", lead: true, state: "working", doing: [] }, { agent: "codex", state: "working", tool: "Bash", models: ["gpt-6.1"], doing: ["Fix the cart"], done: 0, total: 1, files: 1, changes: [{ name: "cart.ts", added: 4 }] }]);
  expect(JSON.stringify(team)).not.toMatch(/work[\\/]|src|private/);
  const states = (t: object, paused = new Set<string>()) => phoneTeams([{ ...build, ...t } as TermInfo], paused, null).builds[0]?.team.map((w) => w.state);
  expect(states({ asking: true })).toEqual(["asks", "working"]);
  expect(states({ waitUntil: -1 })).toEqual(["waiting", "waiting"]);
  expect(states({}, new Set(["t1"]))).toEqual(["paused", "paused"]);
  expect(states({ exit: 0 })).toBeUndefined();
  // only the teams are new, everything else of the list stays
  const next = withTeams(made, cleanTeams({ builds: [{ id: "t1", team: [{ ...team[1], tool: "Edit" }] }, { id: "gone", team: [] }] }));
  expect(next.builds).toHaveLength(1);
  expect(next.builds[0]).toMatchObject({ title: "Lead", team: [{ tool: "Edit" }] });
  watch.ingest([], false);
  expect(watch.state.nodes.size).toBe(0);
});

it("stays small in a long build and keeps what was counted", () => {
  const watch = new BuildWatch();
  for (let i = 0; i < 21; i++) watch.ingest(Array.from({ length: 1000 }, () => event("file.write", "C:/work/shop/a.ts", { added: 1 })), true);
  expect(watch.state.seen.size).toBeLessThan(2000);
  expect(watch.state.mutations.size).toBeLessThanOrEqual(1);
  expect(phoneTeams([build], new Set(), watch.state).builds[0].team[1].changes).toEqual([{ name: "a.ts", added: 21000, removed: undefined }]);
});

it("forgets the oldest of very many files, and still learns who made a change just before it tidied up", () => {
  const watch = new BuildWatch(), at = (e: XEvent, more: object) => ({ ...e, ...more }) as XEvent;
  watch.ingest(Array.from({ length: 20_000 }, (_, i) => event("file.write", `C:/work/shop/f${i}.ts`)), true);
  const seen = at(event("file.write", "C:/work/shop/late.ts"), { source: "fallback.fs", actor: {}, evidence: { classification: "os-observed", confidence: "exact", reason: "" } });
  watch.ingest([event("file.write", "C:/work/shop/new.ts"), seen], true);
  expect(watch.state.edges.size).toBeLessThanOrEqual(4001);
  expect(watch.state.nodes.size).toBeLessThan(4010);
  watch.ingest([at(event("link.inferred", "C:/work/shop/late.ts"), { links: { path_from: seen.event_id }, evidence: { classification: "inferred", confidence: "probable", reason: "" } })], true);
  const from = Date.now(), changes = phoneTeams([build], new Set(), watch.state).builds[0].team[1].changes;
  expect(changes.slice(0, 2).map((c) => c.name)).toEqual(["new.ts", "late.ts"]);
  expect(Date.now() - from).toBeLessThan(1000);
});

it("does not grow with sessions, or with one file that always has an unclaimed change", () => {
  const watch = new BuildWatch(), of = (e: XEvent, more: object) => ({ ...e, ...more }) as XEvent;
  const unclaimed = () => of(event("file.write", "C:/work/shop/a.ts"), { source: "fallback.fs", actor: {}, evidence: { classification: "os-observed", confidence: "exact", reason: "" } });
  for (let i = 0; i < 6; i++) { // far apart in time, so that only the last ones can still be claimed
    const later = (e: XEvent, j: number) => of(e, { occurred_at: new Date(1e9 + i * 1e6 + j).toISOString() });
    watch.ingest(Array.from({ length: 20_001 }, (_, j) => later(j === 20_000 ? unclaimed() : j % 2 ? event("file.write", "C:/work/shop/a.ts") : of(event("session.start", ""), { actor: { provider: "codex", session_id: `s${i}-${j}` } }), j < 19_990 ? j / 10 : 100_000 + j)), true);
  }
  let long = 0; for (let m = watch.state.mutations.get("file:C:/work/shop/a.ts"); m; m = m.previous) long++;
  expect(long).toBeGreaterThan(0); expect(long).toBeLessThan(20);
  expect(watch.state.nodes.size).toBeLessThan(210); expect(watch.state.sessions.size).toBeLessThan(210);
});

it("keeps hostile teams inside one frame", () => {
  const long = "\u4e00".repeat(500), w = { agent: "codex", state: "working", models: Array(9).fill(long), doing: Array(9).fill(long), tool: long, profile: long, changes: Array(9).fill({ name: long, added: -1, removed: 1e30 }), done: "3", total: Infinity, files: 2, secret: "private" };
  const teams = cleanTeams({ builds: Array(20).fill({ id: "t1", team: Array(40).fill(w) }) }), all = cleanBuilds({ builds: Array(20).fill({ id: "t1", title: "x", team: Array(40).fill(w), goals: Array(90).fill({ text: long, state: "todo" }) }) });
  for (const x of [teams, all]) { expect(Buffer.byteLength(JSON.stringify(x))).toBeLessThan(190001); expect(JSON.stringify(x)).not.toContain("private"); }
  expect(cleanTeams({ builds: [{ id: "t1", team: [{ agent: "someone", state: "working" }, { agent: "codex", state: "dancing" }, null] }] }).builds[0].team).toEqual([]);
});
