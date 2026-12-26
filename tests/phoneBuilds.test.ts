import { expect, it, vi } from "vitest";
import { cleanBuilds } from "../packages/remote/src/builds";
import { phoneBuilds, throttleBuilds } from "../apps/desktop/electron/phoneBuilds.ts";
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
