import { clearSide, leaveSide, putTask, readProgress, readSide, type Item } from "@xray/engine";
import { plainText, type Terminals } from "./terminals.ts";

interface Side { term: string; folder: string; item: Item; /** an AI says itself how far it is */ ai: boolean; /** the person said what it is for */ told: boolean; report: string; end: number; wroteAt: number; again: number }
/** How "who" ends for the task of such a terminal. */
export const BESIDE = /, another terminal$/;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Terminals that the person opens beside a build. Each has a task of its own in the list of that build. X-RAY keeps it there: the AI in
 * the terminal says how far it is in a small file of its own, so that it and the lead never write the same file, and the lead can read
 * what the terminal shows.
 */
export class Beside {
  private all: Side[] = [];
  /** The last number in each folder: an older terminal may still write its file, so none is used twice. */
  private last = new Map<string, number>();
  private timer?: ReturnType<typeof setInterval>;
  constructor(private terms: Pick<Terminals, "get" | "openText" | "alone">, private redact: (s: string) => string, /** work that was not finished is back in the list */ private returned: (folder: string) => void = () => {}) {}

  /** Before the terminal opens: its task, with an id that nothing else has. */
  task(folder: string, who: string, text: string): Item {
    const p = readProgress(folder); if (!p) throw new Error("The list of this build cannot be read right now. Try again in a moment.");
    if (p.tasks.length >= 300) throw new Error("The list of tasks is full. Take some out first.");
    const used = new Set([...p.goals, ...p.tasks, ...this.all.filter((s) => same(s.folder, folder)).map((s) => s.item)].map((x) => x.id)); let n = (this.last.get(folder.toLowerCase()) ?? 0) + 1; while (used.has(`S${n}`)) n++;
    this.last.set(folder.toLowerCase(), n);
    clearSide(folder, `S${n}`);
    return { id: `S${n}`, text: text || "Work in another terminal", state: "doing", who: `${who}, another terminal`, note: `The person opened it beside the lead. What it shows: .xray/side-S${n}.txt` };
  }
  /** False: the list could not be written now. It is tried again. */
  follow(term: string, folder: string, item: Item, ai: boolean, told: boolean): boolean {
    this.all.push({ term, folder, item, ai, told, report: "", end: -1, wroteAt: 0, again: 0 });
    this.timer ??= setInterval(() => this.look(), 2000); this.timer.unref?.();
    return this.put(folder, item);
  }
  /** Whether a task belongs to a terminal that is open now: the lead is not asked to finish it. */
  has(folder: string, id: string) { return this.all.some((s) => same(s.folder, folder) && s.item.id === id); }
  /** The person took its task off the list, or made a goal of it. */
  forget(folder: string, id: string) { this.all = this.all.filter((s) => !(same(s.folder, folder) && s.item.id === id)); this.rest(); }
  /** A new build begins in this folder: the terminals stay open, on their own. */
  leave(folder: string) { for (const s of this.all) if (same(s.folder, folder)) this.terms.alone(s.term); this.all = this.all.filter((s) => !same(s.folder, folder)); this.rest(); }
  /** What X-RAY writes for these terminals is no sign of life from the lead. */
  private own = new Map<string, number>();
  leadWrote(folder: string, at: number) { return this.own.get(`${at} ${folder.toLowerCase()}`) ?? at; }
  private put(folder: string, item: Item) {
    const was = readProgress(folder), now = was && putTask(folder, item); if (!was || !now) return false;
    this.own.set(`${now.at} ${folder.toLowerCase()}`, this.leadWrote(folder, was.at));
    if (this.own.size > 100) this.own.delete(this.own.keys().next().value!); // the oldest
    return true;
  }
  private rest() { if (!this.all.length) { clearInterval(this.timer); this.timer = undefined; } }

  look(closing = false) { for (const s of [...this.all]) try { this.one(s, closing); } catch { /* the folder is busy or gone: the next look tries again */ } this.rest(); }
  private one(s: Side, closing: boolean) {
    const t = this.terms.get(s.term), over = closing || !t || t.exit !== null, p = readProgress(s.folder);
    const shows = t && this.terms.openText(s.term);
    if (shows) {
      const { text, end } = shows;
      if (end !== s.end && (over || Date.now() - s.wroteAt > 5000)) { leaveSide(s.folder, s.item.id, this.redact(plainText(text)).slice(-8000)); s.end = end; s.wroteAt = Date.now(); }
    }
    if (!p) return; // half-written: the next look has it
    const now = p.tasks.find((x) => x.id === s.item.id);
    // What the person or the lead changed counts. When the lead wrote an older list over it, the task comes back.
    let next: Item = now ? { ...now } : { ...s.item };
    const said = s.ai ? readSide(s.folder, s.item.id) : null, key = JSON.stringify(said);
    if (said && (key !== s.report || (said.state === "done" || said.state === "blocked") && now?.state === "doing" && s.again++ < 3)) {
      next = { ...next, state: said.state, ...(said.note ? { note: said.note } : {}), ...(said.text && !s.told ? { text: said.text } : {}) };
    }
    if (over && next.state === "doing") next = s.ai || s.told
      ? { ...next, state: "todo", note: `Its terminal was closed before this was done. What it showed: .xray/side-${s.item.id}.txt` }
      : { ...next, state: "done", note: "The terminal was closed" };
    if (!now || JSON.stringify(now) !== JSON.stringify(next)) { if (!this.put(s.folder, next)) return; }
    s.item = next; s.report = key;
    if (over) { this.all = this.all.filter((x) => x !== s); if (!closing && next.state !== "done") this.returned(s.folder); }
  }
}
