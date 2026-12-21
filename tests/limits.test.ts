import { describe, expect, it } from "vitest";
import { nextLead, parseClaudeUsage, resetTime, worst, type Limit, type Limits } from "../apps/desktop/electron/limits";

const now = new Date(2026, 11, 21, 19, 30).getTime();
const all = (...l: [Limit["agent"], number, number?][]): Limits => ({ at: now, checking: false, silent: [], list: l.map(([agent, used, resetsAt = Date.now() + 1e6]) => ({ agent, used, resetsAt, name: "x", seenAt: now })) });

describe("limits", () => {
  it("reads Claude Code's own answer and nothing else in it", () => {
    const l = parseClaudeUsage("You are currently using your subscription\n\nCurrent session: 20% used · resets Dec 22, 12:20am (Asia/Kolkata)\nCurrent week (all models): 48% used · day 2 of 7 · resets Dec 27, 12:30pm (Asia/Kolkata)\nCurrent week (Opus): 7.5% used\n\nLast 24h · 716 requests\n  94%  Start fresh", now);
    expect(l.map((x) => [x.name, x.used, x.resetsAt])).toEqual([["5 hours", 20, new Date(2026, 11, 22, 0, 20).getTime()], ["This week", 48, new Date(2026, 11, 27, 12, 30).getTime()], ["This week, Opus", 7.5, 0]]);
    expect(parseClaudeUsage("Not logged in")).toEqual([]);
  });
  it("reads times", () => {
    expect(resetTime("9pm", now)).toBe(new Date(2026, 11, 21, 21).getTime());
    expect(resetTime("6:15am", now)).toBe(new Date(2026, 11, 22, 6, 15).getTime());
    expect(resetTime("Jan 2, 3am", now)).toBe(new Date(2027, 0, 2, 3).getTime());
    expect(resetTime("soon", now)).toBe(0);
  });
  it("picks the helper with the most left, and nobody who is nearly out", () => {
    const l = all(["claude-code", 99], ["codex", 60], ["codex", 20], ["antigravity", 14]);
    expect(worst(l, "codex")).toBe(60);
    expect(nextLead(l, "claude-code", ["codex", "antigravity"])).toBe("antigravity");
    expect(nextLead(all(["claude-code", 99], ["codex", 97]), "claude-code", ["codex"])).toBeNull();
    expect(nextLead(all(["claude-code", 99]), "claude-code", ["codex"])).toBe("codex"); // not known is not the same as used up
    expect(nextLead(l, "claude-code", [])).toBeNull();
    expect(worst(all(["codex", 100, Date.now() - 1]), "codex")).toBeNull(); // that limit has started again
  });
});
