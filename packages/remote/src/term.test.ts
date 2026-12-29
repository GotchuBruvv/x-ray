import { expect, it } from "vitest";
import { applyTerm, parseAsk, termChange, type TermLine, type TermView } from "./protocol";

const view = (lines: (string | TermLine)[], more: Partial<TermView> = {}): TermView => ({ id: "t1", seq: 0, cols: 40, running: true, private: false, tabs: [], lines: lines.map((l) => typeof l === "string" ? l ? [l] : [] : l), ...more });
const through = (had: TermView, now: TermView) => { const c = termChange(had, now); return c ? { c, got: applyTerm(had, { ...c, seq: had.seq + 1 }) } : null; };

it("sends only the lines that changed, also when the screen moved up", () => {
  const had = view(Array.from({ length: 300 }, (_, i) => `line ${i}`)), now = view([...Array.from({ length: 298 }, (_, i) => `line ${i + 2}`), "new", [["red", "#ff0000"], " rest"]]);
  const { c, got } = through(had, now)!;
  expect(c.drop).toBe(2); expect(c.set.map(([i]) => i)).toEqual([298, 299]);
  expect(got).toEqual({ ...now, seq: 1 });
});
it("puts any change together exactly", () => {
  let seed = 7; const r = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  let had = view(["a"]);
  for (let round = 0; round < 400; round++) {
    const lines = had.lines.slice(r(4)).map((l) => r(9) ? l : r(3) ? [`x${r(50)}`] : []) as TermLine[];
    for (let i = r(5); i > 0; i--) lines.push(r(4) ? [`n${r(20)}`] : []);
    const now = view(lines.slice(0, 40), { cols: 40 + r(2), private: !r(9), running: !!r(9), ...(r(3) ? { cursor: [r(5), r(9)] as [number, number] } : {}) });
    const next = through(had, now);
    if (next) { expect(next.got).toEqual({ ...now, seq: had.seq + 1 }); had = next.got!; } else expect({ ...now, seq: had.seq }).toEqual(had);
  }
});
it("notices a gap, another terminal and nothing new", () => {
  const had = view(["a", "b"]), now = view(["a", "c"]), c = termChange(had, now)!;
  expect(applyTerm(had, { ...c, seq: 2 })).toBeNull();
  expect(applyTerm({ ...had, id: "t2" }, { ...c, seq: 1 })).toBeNull();
  expect(applyTerm(had, { ...c, seq: 1, count: 9 })).toBeNull();
  expect(termChange(had, view(["a", "b"]))).toBeNull();
});
it("lets only known keys, sizes and fields through", () => {
  const key = "a".repeat(22);
  expect(parseAsk({ what: "term", cols: 44, rows: 30 })).toBeTruthy();
  expect(parseAsk({ what: "term", build: "t1", cols: 5000, rows: 30 })).toBeNull();
  expect(parseAsk({ what: "termKey", build: "t1", press: "CtrlC" })).toBeTruthy();
  expect(parseAsk({ what: "termKey", build: "t1", press: "\x1b[A" })).toBeNull();
  expect(parseAsk({ what: "termType", build: "t1", text: "go on", enter: true, key })).toBeTruthy();
  expect(parseAsk({ what: "termType", build: "t1", text: "go on", enter: true })).toBeNull();
  expect(parseAsk({ what: "termType", build: "t1", text: "go on", enter: true, key, folder: "x" })).toBeNull();
});
