/** A terminal of the computer on a phone. The computer keeps the screen and sends whole lines, so the phone only has to draw them. */

/** Text, colour, background and style (1 bold, 2 faint, 4 italic, 8 underlined). Plain text is only the text. */
export type TermRun = string | [text: string, color?: string, back?: string, style?: number];
export type TermLine = TermRun[];
export interface TermTab { id: string; title: string; project: string; /** the AI in it, or null for a plain terminal */ agent: string | null; running: boolean; /** it waits for an answer */ asks: boolean }
export interface TermView {
  id: string; /** counts up with every change, so that a gap is noticed */ seq: number; cols: number; lines: TermLine[];
  /** line and column of the cursor, when it is to be seen */ cursor?: [line: number, column: number];
  running: boolean; /** it asks for a password, which is only typed at the computer */ private: boolean; tabs: TermTab[];
}
/** What changed: so many lines left at the top, so many are there now, and these are new. */
export interface TermChange extends Omit<TermView, "lines" | "tabs"> { drop: number; count: number; set: [line: number, content: TermLine][]; tabs?: TermTab[] }

/** The keys a phone may press. Nothing else gets through as a key. */
export const TERM_KEYS = ["Enter", "Esc", "Up", "Down", "Left", "Right", "Tab", "ShiftTab", "Backspace", "CtrlC", "CtrlD", "CtrlO", "CtrlR", "PageUp", "PageDown", "Space", "1", "2", "3", "4", "y", "n"] as const;
export type TermKey = typeof TERM_KEYS[number];
export const TERM_ASKS = ["term", "termLeave", "termType", "termKey", "termSound"] as const;
export const isTermAsk = (what: string | undefined): boolean => (TERM_ASKS as readonly string[]).includes(what ?? "");
/** the smallest and the largest screen a phone may ask for */
export const TERM_SIZE = { cols: [20, 200], rows: [8, 80] } as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The difference between what a phone has and what there is now. Null when nothing changed. */
export function termChange(had: TermView, now: TermView): Omit<TermChange, "seq"> | null {
  const old = had.lines.map((l) => JSON.stringify(l)), next = now.lines.map((l) => JSON.stringify(l));
  const fits = (drop: number) => { let n = 0; for (let i = 0; i < next.length && i + drop < old.length; i++) if (next[i] === old[i + drop] && next[i] !== "[]") n++; return n; };
  // A screen that moved up is the same lines further up. Mostly nothing moved, or by a few lines.
  let drop = 0, best = fits(0);
  const filled = next.filter((l) => l !== "[]").length;
  for (let d = 1; d < old.length && best < filled; d++) { const n = fits(d); if (n > best) { best = n; drop = d; } }
  const set: TermChange["set"] = [];
  next.forEach((l, i) => { if (l !== old[i + drop]) set.push([i, now.lines[i]]); });
  const tabs = same(had.tabs, now.tabs) ? undefined : now.tabs;
  if (!set.length && !drop && !tabs && old.length === next.length && had.cols === now.cols && had.running === now.running && had.private === now.private && same(had.cursor, now.cursor)) return null;
  return { id: now.id, cols: now.cols, running: now.running, private: now.private, ...(now.cursor ? { cursor: now.cursor } : {}), drop, count: next.length, set, ...(tabs ? { tabs } : {}) };
}
/** Puts a change into the view; null when something in between is missing, then the phone asks for all of it again. */
export function applyTerm(view: TermView, change: TermChange): TermView | null {
  if (view.id !== change.id || change.seq !== view.seq + 1) return null;
  const lines: TermLine[] = view.lines.slice(change.drop, change.drop + change.count);
  for (const [i, line] of change.set) lines[i] = line;
  if (lines.length !== change.count || Object.keys(lines).length !== change.count) return null;
  const { drop: _, count: __, set: ___, tabs, ...rest } = change;
  return { ...rest, lines, tabs: tabs ?? view.tabs };
}
