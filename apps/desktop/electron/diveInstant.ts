/** Short commands that need no model: "scroll down", "next tab", "open notepad", "again". They are carried out as soon as they are
 *  said. Anything longer or less clear ("scroll down to the comments", "open notepad and write a list") goes to the model as before.
 *
 *  The list of phrases and its rules come from Open Skydive, src/instant.rs, https://github.com/Rikinshah787/open-skydive
 *  MIT License, Copyright (c) 2026 The Open Skydive contributors. The licence text is in opendive/THIRD_PARTY_LICENSES. */

/** So long "again" and "more" mean the last short command. */
export const AGAIN_FOR = 15_000;
/** So long after an arrow key a direction alone is the next one. */
const PLAYING = 60_000;
/** turns of the wheel */
const STEP = 5, LITTLE = 2, LOT = 16, PAGE = 8;
export interface Last { line: string; at: number }

const BROWSERS = /^(?:chrome|msedge|firefox|brave|opera|vivaldi|arc|zen|librewolf|chromium|comet|dia)(?:\.exe)?$/i;
export const isBrowser = (app: string) => BROWSERS.test(app.split(/[\\/]/).at(-1) ?? "");
const ANYWHERE: [RegExp, string][] = [
  [/^(?:zoom in)$/, "ctrl+="], [/^(?:zoom out)$/, "ctrl+-"], [/^(?:reset zoom|actual size)$/, "ctrl+0"], [/^undo(?: that| it)?$/, "ctrl+z"], [/^redo(?: that| it)?$/, "ctrl+y"],
];
const IN_BROWSER: [RegExp, string][] = [
  [/^(?:(?:go|switch) to the )?next tab$/, "ctrl+tab"], [/^(?:(?:go|switch) to the )?prev(?:ious)? tab$/, "ctrl+shift+tab"],
  [/^(?:back|go back|go back a page|previous page)$/, "alt+left"], [/^(?:go forward|forward a page)$/, "alt+right"],
  [/^(?:reload|refresh)(?: (?:the|this) page)?$/, "ctrl+r"], [/^(?:open a |open )?new tab$/, "ctrl+t"], [/^close (?:(?:this|the) )?tab$/, "ctrl+w"],
  [/^(?:reopen (?:the )?(?:closed |last )?tab|bring back the tab)$/, "ctrl+shift+t"], [/^(?:(?:go to|focus|select) the )?address bar$/, "ctrl+l"],
  [/^(?:scroll to the top|go to the top|top of the page|back to the top)$/, "ctrl+home"], [/^(?:scroll to the bottom|go to the bottom|bottom of the page)$/, "ctrl+end"],
];
const NUMBERS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }, UNIT = /^(?:page|screen)s?$/;
const count = (w: string) => { const n = NUMBERS[w] ?? (/^\d{1,2}$/.test(w) ? +w : 0); return n >= 1 && n <= 20 ? n : 0; };

/** Small letters, without what is only polite and without the dot at the end. */
function clean(text: string): string {
  let t = text.toLowerCase().replace(/[,’]/g, " ").replace(/[.!?\s]+$/, "").replace(/\s+/g, " ").trim();
  for (let before = ""; before !== t;) { before = t; t = t.replace(/^(?:please|can you|could you|okay|ok|now) /, "").replace(/ (?:please|now|for me)$/, ""); }
  return t;
}
function scroll(t: string): number {
  if (t === "page down") return -PAGE; if (t === "page up") return PAGE;
  const m = /^(scroll|go|move) (up|down)(?: (.+))?$/.exec(t); if (!m) return 0;
  const sign = m[2] === "down" ? -1 : 1, rest = (m[3] ?? "").replace(/^by /, ""), w = rest.split(" ");
  if (m[1] !== "scroll" && !w.some((x) => UNIT.test(x))) return 0; // "go up" alone can mean a folder
  if (!rest || rest === "more") return sign * STEP;
  if (/^(?:a little|a bit|a little bit|slightly)$/.test(rest)) return sign * LITTLE;
  if (rest === "a lot") return sign * LOT;
  if (/^half (?:a )?(?:page|screen)$/.test(rest)) return sign * PAGE / 2;
  const n = count(w[0]!); if (!n) return 0;
  if (w.length === 1 && w[0] !== "a" || w.length === 2 && /^(?:times?|steps?|notch(?:es)?)$/.test(w[1]!)) return sign * Math.min(40, n * 2);
  return w.length === 2 && UNIT.test(w[1]!) || w.length === 3 && /^(?:full|whole)$/.test(w[1]!) && UNIT.test(w[2]!) ? sign * Math.min(40, n * PAGE) : 0;
}
const KEY = /^(?:enter|return|escape|esc|tab|space|spacebar|backspace|up|down|left|right|home|end|page ?up|page ?down|f(?:[1-9]|1[0-2]))$/;
/** Words that mean something on the screen or in a program, not the name of a program: the model looks what is meant. */
const NO_PROGRAM = /^(?:an?|the|it|that|this|these|those|my|your|his|her|our|their|new|all|files?|folders?|tabs?|windows?|links?|pages?|menu|settings|options|e?mails?|messages?|inbox|drafts?|chats?|profile|account|downloads?|documents?|pictures?|photos?|videos?|results?|slides?|timer|call|meeting|recording|game|one|first|second|third|last|next|previous|latest|newest|recent|unread|up|down|over|again|back|here|there|now)$|^(?:and|then|to|in|on|for|with|from|of|at|by)$/;

/** Whether these words can be carried out at once. `app`: the program in front, `last`: the short command before this one. */
export function instant(text: string, app: string, last?: Last, now = Date.now(), /** when an arrow key was pressed last, as in a game: then "left" alone means that key */ arrows = 0): string | null {
  if (/[\r\n]/.test(text) || text.length > 240) return null;
  const t = clean(text), recent = last && now - last.at <= AGAIN_FOR ? last.line : "", turns = /^scroll 500 500 (-?\d+)$/.exec(recent); if (!t) return null;
  const roll = (n: number) => `scroll 500 500 ${n}`;
  // what was a tab of the browser would be a document somewhere else
  if (/^(?:again|do (?:that|it) again|once more|one more time|same again)$/.test(t)) return recent && (isBrowser(app) || !IN_BROWSER.some(([, keys]) => recent === `key ${keys}`)) ? recent : null;
  if (/^(?:a )?(?:little|bit|little bit) more$/.test(t)) return turns ? roll(Math.sign(+turns[1]!) * Math.max(1, Math.round(Math.abs(+turns[1]!) / 2))) : null;
  if (/^(?:more|keep going|keep scrolling|further)$/.test(t)) return turns ? recent : null;
  if (arrows && now - arrows <= PLAYING && /^(?:go |move )?(?:left|right|up|down)$/.test(t)) return `key ${t.split(" ").at(-1)}`;
  const n = scroll(t); if (n) return roll(n);
  const key = [...ANYWHERE, ...(isBrowser(app) ? IN_BROWSER : [])].find(([phrase]) => phrase.test(t)); if (key) return `key ${key[1]}`;
  const press = /^(?:press|hit) (?:the )?(.+?)(?: key)?$/.exec(t); if (press) return KEY.test(press[1]!) ? `key ${press[1]!.replace(/^page /, "page")}` : null;
  // the capital letters of a path count, so an address is taken from what was said
  const site = /^\s*(?:please\s+)?(?:open|go to|visit|navigate to|load)\s+((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*?)?)[.!?\s]*$/i.exec(text);
  if (site && /^(?:https?:\/\/|www\.)|\.(?:com|org|net|io|dev|ai|app|co|in|uk|de|eu|gov|edu)(?:\/|$)/i.test(site[1]!)) return `open ${/^https?:/i.test(site[1]!) ? "" : "https://"}${site[1]}`;
  const open = /^(?:open|launch|start) (.+)$/.exec(t)?.[1], words = open?.split(" ") ?? [];
  return open && words.length <= 3 && /^[a-z0-9][a-z0-9 +&-]*$/.test(open) && !words.some((w) => NO_PROGRAM.test(w)) ? `open ${open}` : null;
}
