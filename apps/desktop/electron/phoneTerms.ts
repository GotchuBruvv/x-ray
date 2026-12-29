import { basename } from "node:path";
import headless from "@xterm/headless";
import { redactString } from "@xray/schema";
import { type Answer, type Ask, type TermKey, type TermLine, type TermRun, type TermView } from "@xray/remote";
import { phoneSounds, type Hear } from "./phoneSound.ts";
import type { Terminals } from "./terminals.ts";

/** The terminals of X-RAY on a paired phone. The screen is kept here, only while a phone looks, and goes out as lines of text.
 *  While a phone looks at a terminal, the program in it draws for the size of the phone; afterwards it gets its own size back.
 *  Passwords are never typed from a phone, and the known kinds of keys and tokens are blanked out. */
const LINES = 300, MOST = 120_000;
type TermAsk = Extract<Ask, { what: "term" | `term${string}` }>;
type Screen = { term: InstanceType<typeof headless.Terminal>; end: number; cursor: boolean; /** the phones that look at it, each with its size, by connection */ phones: Map<string, { cols: number; rows: number }>; /** openings on their way */ waits: number };
type Keeper = Pick<Terminals, "list" | "text" | "size" | "write" | "hold" | "release" | "privatePrompt" | "touched">;
export interface PhoneTermsSetup {
  terms: Keeper;
  /** something new is to be seen in this terminal */
  changed(id: string): void;
  hear?: Hear | undefined;
}

// the first sixteen colours as they look on X-RAY's dark ground, then the usual cube and greys
const BASIC = ["#4a4d55", "#ff6b57", "#5ee0a0", "#ffb84d", "#5ea0ff", "#c792ea", "#4fd6e0", "#d8d8d2", "#7b7f8a", "#ff8f80", "#8af0be", "#ffd08a", "#8fbcff", "#dcb3f5", "#86e8ef", "#ffffff"];
const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
const step = (n: number) => n ? 55 + n * 40 : 0;
export const colour = (n: number) => n < 16 ? BASIC[n] : n < 232 ? hex(step(Math.floor((n - 16) / 36)) << 16 | step(Math.floor((n - 16) / 6) % 6) << 8 | step((n - 16) % 6)) : hex((8 + (n - 232) * 10) * 0x10101);

const SEND: Record<TermKey, string> = {
  Enter: "\r", Esc: "\x1b", Up: "\x1b[A", Down: "\x1b[B", Right: "\x1b[C", Left: "\x1b[D", Tab: "\t", ShiftTab: "\x1b[Z", Backspace: "\x7f",
  CtrlC: "\x03", CtrlD: "\x04", CtrlO: "\x0f", CtrlR: "\x12", PageUp: "\x1b[5~", PageDown: "\x1b[6~", Space: " ", 1: "1", 2: "2", 3: "3", 4: "4", y: "y", n: "n",
};
/** all that may be pressed while it asks for a password */
const AWAY = new Set<TermKey>(["Esc", "CtrlC"]);

type Row = { length: number; getCell(x: number): Cell | undefined };
/** The words of a line without what the program hides on purpose. */
function wordsOf(line: Row, cols: number) {
  let out = "";
  for (let x = 0; x < Math.min(cols, line.length); x++) { const c = line.getCell(x); if (c && c.getWidth()) out += c.isInvisible() ? " " : c.getChars() || " "; }
  return out;
}
/** One line of the screen as pieces of text that look the same. Empty space at its end is left out. */
function lineOf(line: Row, cols: number): TermLine {
  const runs: [string, string, string, number][] = [];
  for (let x = 0; x < Math.min(cols, line.length); x++) {
    const c = line.getCell(x);
    if (!c || c.getWidth() === 0) continue; // the second half of a wide character
    const ink = c.isFgRGB() ? hex(c.getFgColor()) : c.isFgPalette() ? colour(c.getFgColor()) : "", ground = c.isBgRGB() ? hex(c.getBgColor()) : c.isBgPalette() ? colour(c.getBgColor()) : "";
    const turned = !!c.isInverse(), text = c.isInvisible() ? " " : c.getChars() || " ";
    const color = turned ? ground || "#050505" : ink, back = turned ? ink || "#f2f2ee" : ground;
    const style = (c.isBold() ? 1 : 0) | (c.isDim() ? 2 : 0) | (c.isItalic() ? 4 : 0) | (c.isUnderline() ? 8 : 0), last = runs.at(-1);
    if (last && last[1] === color && last[2] === back && last[3] === style) last[0] += text; else runs.push([text, color, back, style]);
  }
  for (let last = runs.at(-1); last && !last[2] && !(last[3] & 8); last = runs.at(-1)) { last[0] = last[0].trimEnd(); if (last[0]) break; runs.pop(); }
  return runs.map(([text, color, back, style]): TermRun => style ? [text, color, back, style] : back ? [text, color, back] : color ? [text, color] : text);
}
type Cell = NonNullable<ReturnType<NonNullable<ReturnType<Screen["term"]["buffer"]["active"]["getLine"]>>["getCell"]>>;

export function phoneTerms(o: PhoneTermsSetup) {
  const screens = new Map<string, Screen>(), sounds = phoneSounds(o.hear), typed = new Map<string, Promise<void>>(), /** what is typed goes in one after the other, also when the phone left and came back */ lines = new Map<string, Promise<unknown>>();
  const info = (id: string) => o.terms.list().find((t) => t.id === id);
  const tabs = (id: string) => { const all = o.terms.list(); return all.filter((t) => t.id === id || t.exit === null).concat(all.filter((t) => t.id !== id && t.exit !== null).reverse()).slice(0, 24).sort((a, b) => a.startedAt - b.startedAt); };
  const tabList = (id: string) => tabs(id).map((t) => ({ id: t.id, title: redactString(t.name ?? t.title).slice(0, 60), project: redactString(basename(t.folder)).slice(0, 60), agent: t.agent, running: t.exit === null, asks: t.asking }));

  function open(id: string): Screen {
    const had = screens.get(id); if (had) return had;
    const { cols, rows } = o.terms.size(id), term = new headless.Terminal({ cols, rows, scrollback: 1500, allowProposedApi: true, logLevel: "off" }), screen: Screen = { term, end: 0, cursor: true, phones: new Map(), waits: 0 };
    for (const [final, on] of [["h", true], ["l", false]] as const) term.parser.registerCsiHandler({ prefix: "?", final }, (p) => { if (p.includes(25)) screen.cursor = on; return false; });
    screens.set(id, screen);
    const { text, end } = o.terms.text(id);
    screen.end = end; term.write(text);
    return screen;
  }
  const settled = (s: Screen) => new Promise<void>((done) => s.term.write("", done));

  /** The last lines of the screen. */
  function view(id: string): Omit<TermView, "seq"> | null {
    const s = screens.get(id), t = info(id);
    if (!s || !t) return null;
    const b = s.term.buffer.active, cols = s.term.cols, cursorAt = b.baseY + b.cursorY;
    let end = b.length;
    while (end > cursorAt + 1 && !b.getLine(end - 1)?.translateToString(true)) end--;
    let start = Math.max(0, end - LINES);
    while (start < end && b.getLine(start)?.isWrapped) start++; // half a line could hide what a key looks like
    const lines: TermLine[] = [];
    for (let y = start; y < end;) {
      const from = y, group: TermLine[] = []; let words = "";
      do { const line = b.getLine(y)!; group.push(lineOf(line, cols)); words += wordsOf(line, cols); y++; } while (y < end && b.getLine(y)?.isWrapped);
      words = words.trimEnd(); const safe = redactString(words);
      // A line with a key in it goes out without its colours, over as many lines as before, so that nothing else moves.
      if (safe === words) lines.push(...group); else for (let i = 0; i < y - from; i++) { const part = safe.slice(i * cols, (i + 1) * cols).trimEnd(); lines.push(part ? [part] : []); }
    }
    const list = tabList(id); let size = Buffer.byteLength(JSON.stringify(list)), first = lines.length;
    while (first > 0 && (size += Buffer.byteLength(JSON.stringify(lines[first - 1])) + 1) < MOST) first--;
    const kept = lines.slice(first), row = cursorAt - start - first;
    return { id, cols, lines: kept, ...(s.cursor && t.exit === null && row >= 0 && row < kept.length ? { cursor: [row, Math.min(b.cursorX, cols - 1)] as [number, number] } : {}), running: t.exit === null, private: o.terms.privatePrompt(id), tabs: list };
  }

  /** The program draws for the smallest of the phones that look, so that every line fits on each of them. */
  function fit(id: string) {
    const s = screens.get(id); if (!s?.phones.size) return;
    const all = [...s.phones.values()], cols = Math.min(...all.map((p) => p.cols)), rows = Math.min(...all.map((p) => p.rows)), held = o.terms.size(id);
    if (s.term.cols !== cols || s.term.rows !== rows) { s.term.resize(cols, rows); o.changed(id); }
    if (info(id)?.exit === null && (held.cols !== cols || held.rows !== rows || !info(id)?.phone)) o.terms.hold(id, cols, rows);
  }
  function close(id: string) { const s = screens.get(id); if (!s || s.phones.size || s.waits) return; screens.delete(id); s.term.dispose(); o.terms.release(id); }
  const alive = (id: string) => { const t = info(id); if (!t) throw new Error("That terminal was closed."); if (t.exit !== null) throw new Error("That terminal has ended."); return t; };
  /** Two phones never type into each other's words: one after the other. */
  function queue(id: string, act: () => Promise<void>): Promise<void> {
    alive(id);
    const mine = (lines.get(id) ?? Promise.resolve()).then(act), last = mine.catch(() => {}).then(() => { if (lines.get(id) === last) lines.delete(id); });
    lines.set(id, last); return mine;
  }
  const plain = (id: string) => { if (o.terms.privatePrompt(id)) throw new Error("It asks for a password. Type that on your computer."); };
  return {
    view,
    /** What a terminal showed just now. */
    data(id: string, data: string, end: number) {
      const s = screens.get(id); if (!s) return;
      const fresh = data.slice(Math.max(0, s.end - (end - data.length))); // a part of it was there already when the phone came
      s.end = Math.max(s.end, end);
      if (fresh) s.term.write(fresh, () => o.changed(id));
    },
    /** The list of terminals, or what is known about one, changed. */
    listed() { for (const id of screens.keys()) o.changed(id); },
    /** This connection of a phone does not look at it any more. */
    left(id: string, viewer: string) { sounds.drop(viewer); const s = screens.get(id); if (!s?.phones.delete(viewer)) return; if (s.phones.size) fit(id); else close(id); },
    /** `still`: the phone is connected and may use the terminals, asked again before anything is typed */
    async ask(ask: TermAsk, from: string, still: () => boolean, viewer = from): Promise<Answer> {
      const allowed = () => { if (!still()) throw new Error("This phone may not use the terminals any more."); };
      switch (ask.what) {
        case "term": {
          const list = o.terms.list(), t = ask.build ? list.find((x) => x.id === ask.build) : list.find((x) => x.agent && x.exit === null) ?? list.find((x) => x.exit === null) ?? list.at(-1);
          if (!t) throw new Error(ask.build ? "That terminal was closed." : "No terminal is open on your computer. Start a build first.");
          const s = open(t.id); s.waits++;
          try { await settled(s); /* what was there was drawn for the old size */ allowed(); if (!info(t.id)) throw new Error("That terminal was closed."); s.phones.set(viewer, { cols: ask.cols, rows: ask.rows }); }
          finally { s.waits--; if (!s.phones.size) close(t.id); }
          fit(t.id);
          return { term: { ...view(t.id)!, seq: 0 } };
        }
        case "termType": {
          const again = typed.get(`${from} ${ask.key}`); if (again) { try { await again; } catch { throw new Error("Your words are in the terminal already. Press Enter there to send them."); } return {}; }
          let there = false; const id = ask.build, doing = queue(id, async () => {
            alive(id); plain(id); allowed();
            // Nothing that a program could take for a key: only words, and new lines where it understands pasted text.
            const pasted = screens.get(id)?.term.modes.bracketedPasteMode === true, words = ask.text.replace(/\r\n?/g, "\n").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]+/g, " "), text = pasted ? words : words.replace(/\n+/g, " ");
            there = true; o.terms.write(id, pasted ? `\x1b[200~${text}\x1b[201~` : text);
            if (!ask.enter) return;
            const touched = o.terms.touched(id);
            await new Promise((r) => setTimeout(r, 180)); // Enter straight after pasted text would only be a new line in it
            allowed(); alive(id); plain(id);
            if (o.terms.touched(id) !== touched) throw new Error("Somebody types at the computer at the same moment. Your words are there, but they were not sent.");
            o.terms.write(id, "\r");
          });
          typed.set(`${from} ${ask.key}`, doing); if (typed.size > 64) typed.delete(typed.keys().next().value!);
          try { await doing; } catch (e) { if (!there) typed.delete(`${from} ${ask.key}`); throw e; } // nothing was typed, so it can be tried again
          return {};
        }
        case "termKey": {
          const id = ask.build;
          await queue(id, async () => {
            alive(id); if (!AWAY.has(ask.press)) plain(id);
            const moved = screens.get(id)?.term.modes.applicationCursorKeysMode && /^(Up|Down|Left|Right)$/.test(ask.press);
            allowed(); o.terms.write(id, moved ? SEND[ask.press].replace("[", "O") : SEND[ask.press]);
          });
          return {};
        }
        case "termSound": { const heard = await sounds(ask, viewer); return heard ? { heard: heard.text.trim().slice(0, 4000) } : {}; }
        case "termLeave": return {};
      }
    },
  };
}
