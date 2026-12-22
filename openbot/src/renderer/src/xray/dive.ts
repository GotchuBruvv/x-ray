import type { DiveEvent } from "../../../xray-pages";

export interface DiveLine {
  text: string;
  state: "now" | "verified" | "unknown" | "failed";
  us: number;
}
export interface DiveTask {
  goal: string;
  lines: DiveLine[];
  ask: DiveEvent | null;
  end: DiveEvent | null;
}

/** What the island shows of a task, from what OpenDive tells one by one. */
export function follow(task: DiveTask | null, event: DiveEvent): DiveTask | null {
  if (event.ev === "task_started") return { goal: event.goal ?? "", lines: [], ask: null, end: null };
  if (!task) return task;
  const last = task.lines.at(-1);
  switch (event.ev) {
    case "acting":
      return { ...task, lines: [...task.lines, { text: event.text ?? "", state: "now", us: 0 }] };
    case "acted": {
      if (!last) return task;
      const state = event.verdict === "cancelled" ? "failed" : (event.verdict ?? "unknown");
      const us = (event.resolve_us ?? 0) + (event.dispatch_us ?? 0) + (event.verify_us ?? 0);
      return { ...task, ask: null, lines: [...task.lines.slice(0, -1), { ...last, state, us }] };
    }
    case "approval_needed":
      return { ...task, ask: event };
    case "task_done": {
      const rest = event.verdict === "verified" ? "verified" : "failed";
      return { ...task, ask: null, end: event, lines: task.lines.map((line) => (line.state === "now" ? { ...line, state: rest } : line)) };
    }
    default:
      return task;
  }
}

export function duration(us: number): string {
  if (us < 1000) return "< 1 ms";
  return us < 1_000_000 ? `${Math.round(us / 1000)} ms` : `${(us / 1_000_000).toFixed(1)} s`;
}

export function outcome(end: DiveEvent): string {
  const word = { verified: "Done", cancelled: "Stopped", failed: "That did not work", unknown: "Please check" }[end.verdict ?? "unknown"];
  const note = end.note && !/^(?:Done|Stopped)\.$/u.test(end.note) ? end.note : "";
  return note ? `${word}. ${note}` : `${word}.`;
}
