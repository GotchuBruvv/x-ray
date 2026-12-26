import { createRoot, flush } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DiveEvent, DiveNews } from "../../../xray-pages";
import { createDive } from "./DiveIsland";

const state = {
  available: true,
  accepted: true,
  running: "ready",
  model: { name: "x" },
  listen: true,
  speak: false,
  click: true,
  free: false,
  ears: "app",
  color: "#ffb84d",
} as const;
let tell: (news: DiveNews) => void = () => undefined;
let end: () => void = () => undefined;
const act = vi.fn(async (_action: string, _input?: unknown) => state);
const listen = (listener: typeof tell) => {
  tell = listener;
  return () => undefined;
};
const island = { open: vi.fn(), small: vi.fn(), expand: vi.fn(), close: vi.fn() };
let dive: ReturnType<typeof createDive>;
const event = (ev: string, more: Partial<DiveEvent> = {}) => {
  tell({ event: { ev, ...more } });
  flush();
};

beforeEach(() => {
  vi.useFakeTimers();
  act.mockClear();
  for (const one of Object.values(island)) one.mockClear();
  Object.defineProperty(window, "xrayHost", {
    configurable: true,
    value: { dive: act, onDive: listen },
  });
  createRoot((dispose) => {
    end = dispose;
    dive = createDive(island);
  });
  flush();
  tell({ state });
  tell({ open: "" });
  flush();
});
afterEach(() => {
  end();
  vi.useRealTimers();
  Reflect.deleteProperty(window, "xrayHost");
});

it("says Stopped for a moment, and is the small island again", () => {
  event("task_started", { goal: "g" });
  event("clear");
  expect(dive.busy()).toBe(true); // the end comes right behind it
  event("task_done", { verdict: "cancelled", note: "Stopped." });
  expect(dive.task()?.end?.verdict).toBe("cancelled");
  vi.advanceTimersByTime(1_200);
  flush();
  expect([dive.task(), dive.asking()]).toEqual([null, true]);
  expect(island.small).toHaveBeenCalledOnce();
});

it("does not stay open with a pause that was stopped, nor open for one when nothing worked", () => {
  event("paused", { why: "Paused." });
  expect(island.expand).not.toHaveBeenCalled();
  event("task_started", { goal: "g" });
  event("task_done", { verdict: "unknown", note: "Paused." });
  event("paused", { why: "Paused." });
  expect(dive.task()?.paused).toBe("Paused.");
  event("clear");
  expect(dive.task()).toBeNull();
  expect(island.small).toHaveBeenCalledOnce();
});

it("stops the work when it is closed, also with Esc", () => {
  for (const close of [() => dive.close(), () => dive.leave(true)]) {
    tell({ open: "" });
    event("task_started", { goal: "g" });
    act.mockClear();
    close();
    flush();
    expect(act).toHaveBeenCalledWith("stop");
    expect(dive.shown()).toBe(false);
  }
});
