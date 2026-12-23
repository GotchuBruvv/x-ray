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

/** Something said while it works changes the request: what is done already can be seen on the screen. */
export function steer(goal: string, change: string): string {
  return `${goal}\n(While you worked I said: ${change}. Do what is still needed now.)`.slice(0, 4000);
}

/**
 * The first step of a request that is still being said, once it is surely whole: "open Calculator, then ...".
 * Only opening a program: it does no harm when the rest turns out different.
 */
export function firstStep(text: string): string | null {
  const found = /^(?:(?:hey|okay|ok|please|now|so|um|uh|can you|could you)[ ,]+)*((?:open|launch|start|switch to) (?!(?:the|a|an|my|new|it|that|this)\b)[\p{L}\p{N}+-]+(?: [\p{L}\p{N}+-]+){0,2}?)(?:[.,]? (?:and then|then|and)|[,.]) +\S+/iu.exec(text.trim());
  return found?.[1]?.replace(/[.,]$/u, "") ?? null;
}

/** What is left to do of a request whose first step was done already. Null when it was meant differently after all. */
export function afterFirst(text: string, first: string): string | null {
  const bare = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "");
  const at = text.toLowerCase().indexOf(first.toLowerCase());
  if (at < 0 || at > 40 || !bare(text).includes(bare(first))) return null;
  const rest = text.slice(at + first.length);
  // "open Visual" was heard first, and "open Visual Studio" was meant
  if (!/^(?:[.,;!?]|\s+(?:and|then)\b|\s*$)/iu.test(rest)) return null;
  return rest.replace(/^(?:[\s.,;!?]|\b(?:and|then)\b)+/iu, "").trim();
}

/** "Teach me how to..." is a wish to be shown, and not to have it done. */
export function wantsToLearn(text: string): boolean {
  return /^(?:please |can you |could you |hey |okay )*(?:teach me|show me how|show me where|guide me|walk me through|help me learn|how (?:do|can|would) i|where (?:do|can) i|where is)\b/iu.test(text.trim());
}

/** An answer to a question goes on from the request it belongs to. */
export function reply(goal: string, question: string, answer: string): string {
  return `${goal}\n(You asked: ${question})\n(My answer: ${answer})`.slice(0, 4000);
}

export function duration(us: number): string {
  if (us < 1000) return "< 1 ms";
  return us < 1_000_000 ? `${Math.round(us / 1000)} ms` : `${(us / 1_000_000).toFixed(1)} s`;
}

export function outcome(end: DiveEvent): string {
  const word = { verified: "Done", cancelled: "Stopped", failed: "That did not work", unknown: "Please check" }[end.verdict ?? "unknown"];
  if (end.verdict === "verified" && end.note && end.note !== "Done.") return end.note; // it was asked something
  const note = end.note && !/^(?:Done|Stopped)\.$/u.test(end.note) ? end.note : "";
  return note ? `${word}. ${note}` : `${word}.`;
}
