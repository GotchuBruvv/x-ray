import { expect, it, vi } from "vitest";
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
