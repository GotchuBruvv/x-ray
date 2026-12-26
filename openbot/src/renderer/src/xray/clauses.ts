import { meansStop, SHORT_COMMAND } from "@openbot/contracts/spoken-languages";

const BORDER = /(?:[,，।。]|\.(?=\s|$)|(?<![\p{L}\p{M}\p{N}])(?:and|then|aur|phir|और|फिर)(?![\p{L}\p{M}\p{N}]))/giu;
const OPEN = /(?:,|(?:^|\s)(?:and|then|aur|phir|और|फिर|to|the|a|an|in|into|on|for|with|of|open|type|write|click|press|go|search|my|or|called|named|um|uh))$/iu;
const CHANGE = /\b(?:if|when|unless|every time|don['’]?t|do not|not|no|sorry|actually|i mean|nahi|matlab|instead|but|except|wait)\b|नहीं|मतलब|अगर|जब/iu;
const RISK = /\b(?:send|delete|remove|pay|buy|purchase|order|close|type|write|enter|submit|confirm|approve|accept|post|publish|erase|backspace|bhejo|hatao|band karo)\b|भेज|हटा|बंद|खरीद|लिख/iu;
const clean = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const parts = (s: string) => s.split(BORDER).map((x) => x.trim()).filter(Boolean);
const lastClause = (s: string) => parts(s.replace(/[,，।。.!]+\s*$/u, "")).at(-1) ?? "";
const bare = (s: string) => s.trim().replace(/[.…!।]+$/u, "").trim();

export function pauseAfter(words: string, all = false): number {
  const text = bare(words);
  if (!text) return 800;
  if (all && SHORT_COMMAND.test(text)) return 300;
  return OPEN.test(text) ? 1500 : 380;
}

function safe(text: string) {
  if (OPEN.test(text) || RISK.test(text) || CHANGE.test(text) || /[?…]|\.\./u.test(text)) return false;
  const t = clean(text).replace(/^(?:please|can you|could you) /, "");
  return /^(?:(?:open|launch|start|visit|go to|search(?: for)?|play|switch to|find) (?!it$|this$|that$).+|switch (?:tabs?|windows?)|(?:scroll|page) (?:up|down)(?: .+)?|scroll to .+|(?:next|previous|new) tab|go (?:back|forward)|reload|refresh|zoom (?:in|out)|reset zoom|undo|redo|press (?:escape|tab|left|right|up|down)|.+ (?:kholo|चलाओ|खोलो|chalao))$/iu.test(t);
}

// The final pass often joins names, adds "please" or moves a comma.
const key = (s: string) => clean(s).replace(/^open up /, "open ").replace(/\b(?:please|the|a)\b|[^\p{L}\p{M}\p{N}]/gu, "");
function remaining(text: string, done: string[]) {
  if (!done.length) return text;
  let rest = text.trim();
  for (const clause of done) {
    const first = parts(rest)[0] ?? "", target = key(clause);
    if (!first) return "";
    const words = first.split(/\s+/);
    let length = 0;
    for (let i = 1; i <= Math.min(words.length, 32); i++) {
      const prefix = words.slice(0, i).join(" ");
      if (key(prefix) === target) { length = prefix.length; break; }
    }
    if (!length) {
      const a = key(first), b = target;
      let same = 0;
      while (same < Math.min(a.length, b.length) && a[same] === b[same]) same++;
      let tail = 0;
      while (tail + same < Math.min(a.length, b.length) && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
      if (same < 2 || same + tail < Math.max(6, Math.max(a.length, b.length) * .8)) break;
      length = first.length;
    }
    rest = rest.slice(rest.indexOf(first) + length).trim().replace(/^(?:(?:[,，।。.!]|\b(?:and|then|aur|phir)\b|और|फिर)\s*)+/iu, "");
  }
  return rest;
}

/** One recording. Only a border heard twice lets a complete request through. */
export function createClauses(hand: (text: string) => void) {
  const done: string[] = [];
  let previous = "", stopped = false;
  function stop(text: string) {
    const last = lastClause(text);
    if (!meansStop(last) || /(?:^|\s)(?:and|then|aur|phir|और|फिर)[,.!\s]*$/iu.test(text)) return false;
    if (!stopped) { stopped = true; hand(last); }
    return true;
  }
  return {
    quiet(ms: number) { if (ms >= 150) stop(previous); },
    preview(text: string, quiet = 0, allow = true) {
      const old = previous, last = lastClause(text);
      previous = text;
      if (stopped || (quiet >= 150 || clean(lastClause(old)) === clean(last)) && stop(text)) return "";
      if (allow && !text.includes("...") && !CHANGE.test(text) && !meansStop(last)) {
        const a = remaining(old, done), b = remaining(text, done);
        const borders = [...b.matchAll(BORDER)], oldBorders = [...a.matchAll(BORDER)];
        let start = 0;
        for (const m of borders) {
          const end = m.index + m[0].length, clause = b.slice(start, m.index).trim();
          start = end;
          if (!clause) continue;
          const agreed = oldBorders.some((x) => clean(a.slice(0, x.index + x[0].length)) === clean(b.slice(0, end)));
          if (!agreed || !safe(clause)) break;
          const next = parts(b.slice(end))[0] ?? "";
          if (next && clean(next).split(" ")[0] === clean(clause).split(" ")[0] && /[,，]/u.test(m[0])) break;
          done.push(clause);
          if (key(done.at(-2) ?? "") !== key(clause)) hand(clause);
        }
      }
      return remaining(text, done);
    },
    final(text: string) {
      if (stopped) return "";
      if (meansStop(lastClause(text)) && stop(text)) return "";
      const rest = remaining(text, done);
      return done.length && key(rest) === key(done.at(-1)!) ? "" : rest;
    },
  };
}
