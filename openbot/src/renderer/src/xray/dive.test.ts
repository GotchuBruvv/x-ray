import { expect, it } from "vitest";
import type { DiveEvent } from "../../../xray-pages";
import { type DiveTask, duration, follow, outcome } from "./dive";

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
