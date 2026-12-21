import { readUsage, type Builder } from "@xray/engine";
import { antigravityLimits, askClaude } from "./terminals.ts";

export interface Limit { agent: Builder; name: string; used: number; resetsAt: number; seenAt: number }
export interface Limits { list: Limit[]; at: number; checking: boolean; /** apps that gave no answer */ silent: Builder[] }

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec 22, 12:20am" or "9pm", in this computer's time. 0 when it cannot be read. */
export function resetTime(text: string, now = Date.now()): number {
  const m = /^(?:([A-Za-z]{3})[a-z]* (\d{1,2})(?:, \d{4})?,? (?:at )?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(text.trim());
  if (!m) return 0;
  const d = new Date(now), hour = (Number(m[3]) % 12) + (m[5].toLowerCase() === "pm" ? 12 : 0);
  if (m[1]) {
    const month = MONTHS.indexOf(m[1].toLowerCase());
    if (month < 0) return 0;
    d.setMonth(month, Number(m[2]));
    if (d.getTime() < now - 180 * 864e5) d.setFullYear(d.getFullYear() + 1);
  }
  d.setHours(hour, Number(m[4] ?? 0), 0, 0);
  if (!m[1] && d.getTime() < now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** What `claude -p "/usage"` says about the plan. It costs no tokens. Only these lines are used; the rest is dropped. */
export function parseClaudeUsage(text: string, now = Date.now()): Limit[] {
  return [...text.matchAll(/^Current (session|week[^:\n]*): (\d+(?:\.\d+)?)% used(?:[^\n]*?resets ([^\n(]+))?/gim)].map((m) => ({
    agent: "claude-code", name: /^session/i.test(m[1]) ? "5 hours" : /all models/i.test(m[1]) || /^week$/i.test(m[1].trim()) ? "This week" : m[1].replace(/^week \((.*)\)$/i, "This week, $1"), used: Number(m[2]), resetsAt: m[3] ? resetTime(m[3], now) : 0, seenAt: now,
  }));
}

/** The highest use that would stop this agent. Null when it is not known. */
export function worst(l: Limits, agent: Builder, now = Date.now()): number | null {
  const mine = l.list.filter((x) => x.agent === agent && (!x.resetsAt || x.resetsAt > now));
  return mine.length ? Math.max(...mine.map((x) => x.used)) : null;
}

export const FULL = 99;
/** Who carries on when the lead has used up its limit: the helper with the most left. Unknown counts as half used. */
export function nextLead(l: Limits, lead: Builder, helpers: Builder[]): Builder | null {
  const free = helpers.filter((a) => a !== lead).map((a) => ({ a, used: worst(l, a) ?? 50 })).filter((x) => x.used < 95).sort((x, y) => x.used - y.used);
  return free[0]?.a ?? null;
}

/** Asks each app what is left: at most once a minute, and only while somebody looks at it or a build needs it. */
export class LimitWatch {
  now: Limits = { list: [], at: 0, checking: false, silent: [] };
  private wantedUntil = 0;
  private timer: ReturnType<typeof setInterval>;

  constructor(private changed: (l: Limits) => void, private needed: () => boolean) {
    this.timer = setInterval(() => { if (Date.now() < this.wantedUntil || this.needed()) void this.look(); }, 5_000);
  }
  stop() { clearInterval(this.timer); }
  /** Called by a page that shows limits, again and again while it is open. */
  want() { this.wantedUntil = Date.now() + 90_000; void this.look(); return this.now; }

  private async look() {
    if (this.now.checking || Date.now() - this.now.at < 58_000) return;
    this.now = { ...this.now, checking: true };
    this.changed(this.now);
    const seenAt = Date.now(), old = this.now.list, silent: Builder[] = [];
    const part = async (agent: Builder, ask: Promise<Limit[]>) => { const r = await ask.catch(() => []); if (r.length) return r; silent.push(agent); return old.filter((x) => x.agent === agent && x.seenAt > seenAt - 15 * 60_000); };
    const parts = await Promise.all([
      part("claude-code", askClaude().then((t) => parseClaudeUsage(t))),
      part("codex", readUsage({ since: new Date().setHours(0, 0, 0, 0) }).then((r) => r.codexLimits.map((l) => ({ agent: "codex" as const, name: l.windowMinutes >= 10080 ? "This week" : `${Math.round(l.windowMinutes / 60)} hours`, used: l.usedPercent, resetsAt: l.resetsAt, seenAt: l.seenAt })))),
      part("antigravity", antigravityLimits().then((r) => r.map((l) => ({ agent: "antigravity" as const, name: l.name.replace(/^Gemini Models: /, "").replace(/^Weekly$/i, "This week").replace(/^Five Hour$/i, "5 hours"), used: 100 - l.left, resetsAt: l.resetsAt, seenAt })))),
    ]);
    this.now = { list: parts.flat(), at: Date.now(), checking: false, silent };
    this.changed(this.now);
  }
}
