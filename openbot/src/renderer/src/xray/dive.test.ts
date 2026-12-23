import { expect, it } from "vitest";
import type { DiveEvent } from "../../../xray-pages";
import { afterFirst, type DiveTask, duration, firstStep, follow, outcome, wantsToLearn } from "./dive";

it("shows the steps as they happen, and ends what was open", () => {
  const events: DiveEvent[] = [
    { ev: "acting", text: "too early" },
    { ev: "task_started", goal: "g" },
    { ev: "acting", text: "Click A" },
    { ev: "acted", verdict: "verified", resolve_us: 1000, dispatch_us: 500, verify_us: 500 },
    { ev: "acting", text: "Click Send" },
    { ev: "approval_needed", approval: "a" },
  ];
  const task = events.reduce<DiveTask | null>(follow, null);
  expect(task?.lines.map((line) => [line.state, line.us])).toEqual([["verified", 2000], ["now", 0]]);
  expect(task?.ask).toBeTruthy();
  const end = follow(task, { ev: "task_done", verdict: "cancelled", note: "Stopped.", ms: 5 });
  expect([end?.ask, end?.lines[1]?.state]).toEqual([null, "failed"]);
  expect(outcome(end?.end ?? { ev: "" })).toBe("Stopped.");
  expect([duration(3), duration(3400), duration(2_500_000)]).toEqual(["< 1 ms", "3 ms", "2.5 s"]);
});

it("starts with the first step while the rest is still being said", () => {
  expect(firstStep("Open Calculator, then press")).toBe("Open Calculator");
  expect(firstStep("Hey, can you open Visual Studio Code and make")).toBe("open Visual Studio Code");
  for (const text of ["Go to youtube.com and play", "Open", "Open Calculator", "Open the report, then", "open a new tab and go", "Delete Notes, then", "Click Send, then open Mail"]) expect(firstStep(text), text).toBeNull();
  expect(afterFirst("Hey, open Calculator, then press seven.", "open Calculator")).toBe("press seven.");
  expect(afterFirst("Open Calculator.", "Open Calculator")).toBe("");
  expect(afterFirst("Open Calculator Plus, then add", "Open Calculator")).toBeNull();
  expect(afterFirst("Close the window", "Open Calculator")).toBeNull();
});

it("knows a wish to be shown from a wish to have it done", () => {
  for (const text of ["Teach me how to use layer masks", "Can you show me how to print?", "How do I turn on Bluetooth", "Where is the volume"]) expect(wantsToLearn(text), text).toBe(true);
  for (const text of ["Show me something nice", "Open Settings", "How cold is it"]) expect(wantsToLearn(text), text).toBe(false);
});
