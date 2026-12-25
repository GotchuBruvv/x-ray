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

/** A limit for one model, such as "This week, Opus", only counts when that model was chosen. */
const counts = (x: Limit, model: string) => { const only = /^(?:This week, |(?!Gemini)(.+) Models: )(.*)/i.exec(x.name); return !only || (!!model && (only[1] ?? only[2]).toLowerCase().split(/\W+/).some((w) => w.length > 2 && model.toLowerCase().includes(w))); };
/** What counts for this agent and model right now. */
const windows = (l: Limits, agent: Builder, model: string, now: number) => l.list.filter((x) => x.agent === agent && counts(x, model) && (!x.resetsAt || x.resetsAt > now));

/** The highest use that would stop this agent. Null when it is not known. */
export function worst(l: Limits, agent: Builder, model = "", now = Date.now()): number | null {
  const mine = windows(l, agent, model, now);
  return mine.length ? Math.max(...mine.map((x) => x.used)) : null;
}

export const FULL = 95;
export interface Who { agent: Builder; model: string }
/**
 * True when a lead must stop. Only a number that its own app gave after the build began counts, and for apps that can be
 * asked at any time only a recent one: an old number must never end a healthy build.
 */
export function usedUp(l: Limits, who: Who, since: number, now = Date.now()): boolean {
  return windows(l, who.agent, who.model, now).some((x) => x.used >= FULL && x.seenAt >= since && (who.agent === "codex" || now - x.seenAt < 180_000));
}
/** Who carries on: the helper with the most left. Unknown counts as half used. Null when nobody has enough. */
export function nextLead(l: Limits, lead: Builder, helpers: Who[], now = Date.now()): Builder | null {
  return nextModel(l, helpers.filter(w => w.agent !== lead), now)?.agent ?? null;
}

export function nextModel(l: Limits, helpers: Who[], now = Date.now()): Who | null {
  const free = helpers.map((w) => ({ w, used: worst(l, w.agent, w.model, now) ?? 50 })).filter((x) => x.used < FULL - 3).sort((x, y) => x.used - y.used);
  return free[0]?.w ?? null;
}
/** When the first of them can work again. 0 when that is not known. */
export function freeAgain(l: Limits, all: Who[], now = Date.now()): number {
  const at = all.map((w) => Math.max(0, ...windows(l, w.agent, w.model, now).filter((x) => x.used >= FULL - 3).map((x) => x.resetsAt))).filter(Boolean);
  return at.length ? Math.min(...at) : 0;
}

/** Asking Claude Code starts it each time, which takes about two seconds of the processor. */
const CLOSE = 80, FAR_MS = 20_000;
/** Asks each app what is left, and only while somebody looks at it or a build needs it: about every 5 seconds, and for a build that
 *  nobody watches every 20 seconds as long as no limit is close. */
export class LimitWatch {
  now: Limits = { list: [], at: 0, checking: false, silent: [] };
  private wantedUntil = 0;
  private timer: ReturnType<typeof setInterval>;

  constructor(private changed: (l: Limits) => void, private needed: () => boolean, private fake?: () => Limit[]) {
    this.timer = setInterval(() => { if (Date.now() < this.wantedUntil || this.needed() && (this.close() || Date.now() - this.now.at >= FAR_MS)) void this.look(); }, 5_000);
  }
  stop() { clearInterval(this.timer); }
  private close() { return !this.now.list.length || this.now.list.some((l) => l.used >= CLOSE && (!l.resetsAt || l.resetsAt > Date.now())); }
  /** Called by a page that shows limits, again and again while it is open. */
  want() { this.wantedUntil = Date.now() + 90_000; void this.look(); return this.now; }

  private async look() {
    if (this.fake) { this.now = { list: this.fake(), at: Date.now(), checking: false, silent: [] }; return this.changed(this.now); }
    if (this.now.checking || Date.now() - this.now.at < 4_500) return;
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
