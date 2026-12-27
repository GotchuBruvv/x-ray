import { readUsage, type AiProfile, type Builder, type UsageLimit } from "@xray/engine";
import { antigravityLimits, askClaude } from "./terminals.ts";

export interface Limit { agent: Builder; /** a second sign-in of that app */ profile?: string; name: string; used: number; resetsAt: number; seenAt: number }
export interface Limits { list: Limit[]; at: number; checking: boolean; /** apps that gave no answer */ silent: Builder[]; /** the second sign-ins that are on this computer, also those that gave no answer */ profiles?: { agent: Builder; name: string }[] }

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
const windows = (l: Limits, { agent, profile, model }: Who, now: number) => l.list.filter((x) => x.agent === agent && (x.profile ?? "") === (profile ?? "") && counts(x, model) && (!x.resetsAt || x.resetsAt > now));

/** The highest use that would stop this agent. Null when it is not known. */
export function worst(l: Limits, who: Builder | Who, now = Date.now()): number | null {
  const mine = windows(l, typeof who === "string" ? { agent: who, model: "" } : who, now);
  return mine.length ? Math.max(...mine.map((x) => x.used)) : null;
}

export const FULL = 95;
export interface Who { agent: Builder; model: string; profile?: string }
/**
 * True when a lead must stop. Only a number that its own app gave after the build began counts, and for apps that can be
 * asked at any time only a recent one: an old number must never end a healthy build.
 */
export function usedUp(l: Limits, who: Who, since: number, now = Date.now()): boolean {
  return windows(l, who, now).some((x) => x.used >= FULL && x.seenAt >= since && (who.agent === "codex" || now - x.seenAt < 180_000));
}
/** Who carries on: the helper with the most left. Unknown counts as half used. Null when nobody has enough. */
export function nextLead(l: Limits, lead: Builder, helpers: Who[], now = Date.now()): Builder | null {
  return nextModel(l, helpers.filter(w => w.agent !== lead), now)?.agent ?? null;
}

export function nextModel(l: Limits, helpers: Who[], now = Date.now()): Who | null {
  const free = helpers.map((w) => ({ w, used: worst(l, w, now) ?? 50 })).filter((x) => x.used < FULL - 3).sort((x, y) => x.used - y.used);
  return free[0]?.w ?? null;
}
/** When the first of them can work again. 0 when that is not known. */
export function freeAgain(l: Limits, all: Who[], now = Date.now()): number {
  const at = all.map((w) => Math.max(0, ...windows(l, w, now).filter((x) => x.used >= FULL - 3).map((x) => x.resetsAt))).filter(Boolean);
  return at.length ? Math.min(...at) : 0;
}

/** Asking Claude Code starts it each time, which takes about two seconds of the processor. */
const CLOSE = 80, FAR_MS = 20_000;
const codexNames = (list: UsageLimit[]) => list.map((l) => ({ agent: "codex" as const, name: l.windowMinutes >= 10080 ? "This week" : `${Math.round(l.windowMinutes / 60)} hours`, used: l.usedPercent, resetsAt: l.resetsAt, seenAt: l.seenAt }));
/** Asks each app what is left, and only while somebody looks at it or a build needs it: about every 5 seconds, and for a build that
 *  nobody watches every 20 seconds as long as no limit is close. */
export class LimitWatch {
  now: Limits = { list: [], at: 0, checking: false, silent: [] };
  private wantedUntil = 0;
  private timer: ReturnType<typeof setInterval>;

  constructor(private changed: (l: Limits) => void, private needed: () => boolean, private fake?: () => Limit[], private profiles: () => AiProfile[] = () => []) {
    this.timer = setInterval(() => { if (Date.now() < this.wantedUntil || this.needed() && (this.close() || Date.now() - this.now.at >= FAR_MS)) void this.look(); }, 5_000);
  }
  stop() { clearInterval(this.timer); }
  private close() { return this.now.list.some((l) => l.used >= CLOSE && (!l.resetsAt || l.resetsAt > Date.now())); }
  /** Called by a page that shows limits, again and again while it is open. */
  want() { this.wantedUntil = Date.now() + 90_000; void this.look(); return this.now; }

  private names() { return this.profiles().map(({ agent, name }) => ({ agent, name })); }
  /** What the other profiles of Claude Code said last. They are asked less often: each question starts the app once more. */
  private asked = new Map<string, { at: number; list: Limit[] }>();
  private busy = new Set<string>();
  private others(): Limit[] {
    return this.profiles().filter((p) => p.agent === "claude-code").flatMap((p) => (this.asked.get(p.folder)?.list ?? []).filter((l) => l.seenAt > Date.now() - 15 * 60_000).map((l) => ({ ...l, profile: p.name })));
  }
  /** Asks beside the usual ones, three at once, so that a profile that does not answer holds up nobody else. */
  private askOthers() {
    const mine = this.profiles().filter((p) => p.agent === "claude-code");
    for (const folder of this.asked.keys()) if (!mine.some((p) => p.folder === folder)) this.asked.delete(folder);
    const due = mine.filter((p) => { const old = this.asked.get(p.folder); return !this.busy.has(p.folder) && (!old || Date.now() - old.at >= (old.list.some((l) => l.used >= CLOSE) ? 10_000 : 60_000)); });
    for (const p of due.sort((a, b) => (this.asked.get(a.folder)?.at ?? 0) - (this.asked.get(b.folder)?.at ?? 0)).slice(0, Math.max(0, 3 - this.busy.size))) {
      this.busy.add(p.folder);
      void askClaude(p.folder).catch(() => "").then((text) => {
        const list = parseClaudeUsage(text);
        this.asked.set(p.folder, { at: Date.now(), list: list.length ? list : this.asked.get(p.folder)?.list ?? [] });
        this.busy.delete(p.folder);
        // while the usual ones are being asked, their answer takes this one along
        if (list.length && this.now.at && !this.now.checking) { this.now = { ...this.now, list: [...this.now.list.filter((l) => l.agent !== "claude-code" || !l.profile), ...this.others()] }; this.changed(this.now); }
      });
    }
  }

  private async look() {
    if (this.fake) { this.now = { list: this.fake(), at: Date.now(), checking: false, silent: [], profiles: this.names() }; return this.changed(this.now); }
    if (this.now.checking || Date.now() - this.now.at < 4_500) return;
    this.now = { ...this.now, checking: true };
    this.changed(this.now);
    const seenAt = Date.now(), old = this.now.list, silent: Builder[] = [];
    const part = async (agent: Builder, ask: Promise<Limit[]>) => { const r = await ask.catch(() => []); if (r.length) return r; silent.push(agent); return old.filter((x) => x.agent === agent && !x.profile && x.seenAt > seenAt - 15 * 60_000); };
    this.askOthers();
    const codex = readUsage({ since: new Date().setHours(0, 0, 0, 0), profiles: this.profiles().filter((p) => p.agent === "codex") });
    const parts = await Promise.all<Limit[]>([
      part("claude-code", askClaude().then((t) => parseClaudeUsage(t))),
      part("codex", codex.then((r) => codexNames(r.codexLimits))),
      part("antigravity", antigravityLimits().then((r) => r.map((l) => ({ agent: "antigravity" as const, name: l.name.replace(/^Gemini Models: /, "").replace(/^Weekly$/i, "This week").replace(/^Five Hour$/i, "5 hours"), used: 100 - l.left, resetsAt: l.resetsAt, seenAt })))),
      codex.then((r) => Object.entries(r.profileLimits).flatMap(([profile, list]) => codexNames(list).map((l) => ({ ...l, profile })))).catch(() => []),
    ]);
    this.now = { list: [...parts.flat(), ...this.others()], at: Date.now(), checking: false, silent, profiles: this.names() };
    this.changed(this.now);
  }
}
