import { expect, it, vi } from "vitest";
import { colour, phoneTerms } from "../apps/desktop/electron/phoneTerms";
import type { TermInfo } from "../apps/desktop/electron/terminals";

const key = (c: string) => c.repeat(22);
function pretend(text = "") {
  const t = { id: "t1", title: "Claude Code", agent: "claude-code", folder: "C:/Users/me/shop", exit: null, asking: false } as unknown as TermInfo;
  const keeper = {
    all: [t], shown: text, secret: false,
    list: () => keeper.all, text: () => ({ text: keeper.shown, end: keeper.shown.length }), size: () => keeper.now, write: vi.fn(), touches: 0, touched: () => keeper.touches, release: vi.fn(() => { t.phone = undefined; keeper.now = { cols: 80, rows: 10 }; }), hold: vi.fn((_: string, cols: number, rows: number) => { t.phone = true; keeper.now = { cols, rows }; }), now: { cols: 80, rows: 10 }, privatePrompt: () => keeper.secret,
  };
  const changed = vi.fn(), hear = vi.fn(async () => ({ text: " Go on with the tests " })), phone = phoneTerms({ terms: keeper, changed, hear });
  const say = (s: string) => { keeper.shown += s; phone.data("t1", s, keeper.shown.length); };
  return { t, keeper, phone, changed, say, open: (cols = 40, rows = 10) => phone.ask({ what: "term", cols, rows }, "p", () => true) };
}
const words = (lines: unknown[]) => lines.map((l) => (l as (string | [string])[]).map((r) => typeof r === "string" ? r : r[0]).join(""));

it("shows a terminal with its colours at the size of the phone and gives the size back", async () => {
  const { keeper, phone, open } = pretend("\x1b[1;31mred\x1b[0m plain\r\n\x1b[38;2;1;2;3mown\x1b[0m\r\n");
  const { term } = await open();
  expect(term!.lines.slice(0, 2)).toEqual([[["red", colour(1), "", 1], " plain"], [["own", "#010203"]]]);
  expect(term!.cursor).toEqual([2, 0]); expect(term!.cols).toBe(40);
  expect(term!.tabs).toEqual([{ id: "t1", title: "Claude Code", project: "shop", agent: "claude-code", running: true, asks: false }]);
  expect(keeper.hold).toHaveBeenCalledWith("t1", 40, 10);
  phone.left("t1", "p"); expect(keeper.release).toHaveBeenCalledWith("t1"); expect(phone.view("t1")).toBeNull();
});
it("takes each new piece once, also one that was there already", async () => {
  const { keeper, phone, changed, say, open } = pretend("one");
  await open(); changed.mockClear();
  phone.data("t1", "one", 3); say(" two"); keeper.shown += " three"; phone.data("t1", "two three", keeper.shown.length);
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
  expect(words(phone.view("t1")!.lines)).toEqual(["one two three"]);
});
it("hides the cursor when the program does, and keys over several lines", async () => {
  const { phone, say, open } = pretend(); await open();
  say("\x1b[?25l" + "API_KEY=" + "abcdefghij".repeat(6) + "\r\nafter");
  await vi.waitFor(() => expect(phone.view("t1")!.lines.length).toBe(3));
  const v = phone.view("t1")!;
  expect(v.cursor).toBeUndefined(); expect(words(v.lines)).toEqual(["API_KEY=[REDACTED]", "", "after"]);
});
it("types words as pasted text, then Enter, and never twice", async () => {
  const { keeper, phone, say, open } = pretend(); await open(); say("\x1b[?2004h");
  await vi.waitFor(() => expect(phone.view("t1")).toBeTruthy()); await new Promise((r) => setTimeout(r, 20));
  const ask = { what: "termType", build: "t1", text: "go\x1b[201~ on\nplease", enter: true, key: key("a") } as const;
  await Promise.all([phone.ask(ask, "p", () => true), phone.ask(ask, "p", () => true)]);
  expect(keeper.write.mock.calls.map((c) => c[1])).toEqual(["\x1b[200~go [201~ on\nplease\x1b[201~", "\r"]);
});
it("types no passwords, nothing into an ended terminal and nothing without the right", async () => {
  const { t, keeper, phone, open } = pretend(); await open();
  const type = { what: "termType", build: "t1", text: "secret", enter: true, key: key("b") } as const;
  keeper.secret = true;
  await expect(phone.ask(type, "p", () => true)).rejects.toThrow("password");
  await expect(phone.ask({ what: "termKey", build: "t1", press: "1" }, "p", () => true)).rejects.toThrow("password");
  await expect(phone.ask({ what: "termKey", build: "t1", press: "Enter" }, "p", () => true)).rejects.toThrow("password"); // it would count as the answer
  await phone.ask({ what: "termKey", build: "t1", press: "CtrlC" }, "p", () => true);
  keeper.secret = false; keeper.write.mockClear();
  await expect(phone.ask({ ...type, key: key("c") }, "p", () => false)).rejects.toThrow("may not");
  let asked = 0; await expect(phone.ask({ ...type, key: key("d") }, "p", () => !asked++)).rejects.toThrow("may not"); // the right went away before Enter
  expect(keeper.write.mock.calls.map((c) => c[1])).toEqual(["secret"]);
  (t as { exit: number | null }).exit = 0;
  await expect(phone.ask({ ...type, key: key("e") }, "p", () => true)).rejects.toThrow("ended");
});
it("keeps a big screen small enough for one message", async () => {
  const { phone, open } = pretend(Array.from({ length: 900 }, (_, i) => Array.from({ length: 100 }, (_, x) => `\x1b[38;5;${(i + x) % 255}m${x % 10}`).join("")).join("\r\n"));
  const { term } = await open(200, 40);
  expect(JSON.stringify(term).length).toBeLessThan(130_000); expect(term!.lines.length).toBeGreaterThan(30);
  expect(phone.view("t1")!.lines.length).toBe(term!.lines.length);
});
it("writes down what was said without typing it", async () => {
  const { keeper, phone } = pretend(), data = Buffer.alloc(8000, 127).toString("base64");
  expect(await phone.ask({ what: "termSound", sound: key("s"), part: 0, last: true, data }, "p", () => true)).toEqual({ heard: "Go on with the tests" });
  expect(keeper.write).not.toHaveBeenCalled();
});
it("never sends what the program hides, also beside a key", async () => {
  const { open } = pretend("--token=abcdefghijkl \x1b[8mhunter2\x1b[0m x\r\n\x1b[8mhunter2\x1b[0m y");
  expect(words((await open()).term!.lines)).toEqual(["--token=[REDACTED]         x", "        y"]);
});
it("draws for the smallest phone, and for the other one when that leaves", async () => {
  const { keeper, phone, changed, open } = pretend("hello"); await open(60, 30);
  changed.mockClear(); await phone.ask({ what: "term", cols: 40, rows: 40 }, "q", () => true);
  expect(keeper.now).toEqual({ cols: 40, rows: 30 }); expect(changed).toHaveBeenCalledWith("t1"); // the first one has to hear of it
  phone.left("t1", "q"); expect(keeper.now).toEqual({ cols: 60, rows: 30 }); expect(keeper.release).not.toHaveBeenCalled();
  phone.left("t1", "p"); expect(keeper.release).toHaveBeenCalledOnce();
});
it("changes nothing for a phone that left while the terminal was opened", async () => {
  const { keeper, phone } = pretend("hello");
  await expect(phone.ask({ what: "term", cols: 40, rows: 20 }, "p", () => false)).rejects.toThrow("may not");
  expect(keeper.hold).not.toHaveBeenCalled(); expect(phone.view("t1")).toBeNull();
});
it("keeps two phones apart while they write, and leaves Enter away when somebody types at the computer", async () => {
  const { keeper, phone, open } = pretend(); await open(); await phone.ask({ what: "term", cols: 40, rows: 10 }, "q", () => true);
  const type = (text: string, c: string, from: string) => phone.ask({ what: "termType", build: "t1", text, enter: true, key: key(c) }, from, () => true);
  await Promise.all([type("one", "a", "p"), type("two", "b", "q"), phone.ask({ what: "termKey", build: "t1", press: "Up" }, "q", () => true)]);
  expect(keeper.write.mock.calls.map((c) => c[1])).toEqual(["one", "\r", "two", "\r", "\x1b[A"]);
  keeper.write.mockClear(); const late = type("three", "c", "p"); setTimeout(() => keeper.touches++, 60);
  await expect(late).rejects.toThrow("not sent"); await expect(type("three", "c", "p")).rejects.toThrow("already"); expect(keeper.write.mock.calls.map((c) => c[1])).toEqual(["three"]);
});
it("says that a closed terminal is closed", async () => {
  const { keeper, phone, changed, open } = pretend("hello"); await open(); changed.mockClear();
  keeper.all = []; phone.listed(); expect(changed).toHaveBeenCalledWith("t1"); expect(phone.view("t1")).toBeNull();
  await expect(phone.ask({ what: "term", build: "t1", cols: 40, rows: 10 }, "p", () => true)).rejects.toThrow("closed");
});
it("keeps the order also when the phone left and came back in between", async () => {
  const { keeper, phone, open } = pretend(); await open();
  const first = phone.ask({ what: "termType", build: "t1", text: "one", enter: true, key: key("d") }, "p", () => true); await new Promise((r) => setTimeout(r, 40));
  phone.left("t1", "p"); await open(); await phone.ask({ what: "termKey", build: "t1", press: "Up" }, "p", () => true); await first;
  expect(keeper.write.mock.calls.map((c) => c[1])).toEqual(["one", "\r", "\x1b[A"]);
});
it("shows nothing of a line whose beginning is gone", async () => {
  const { open } = pretend("x".repeat(80 * 1520) + "\r\nafter");
  expect(words((await open()).term!.lines)).toEqual(["after"]);
});
it("holds two connections of one phone apart", async () => {
  const { keeper, phone } = pretend("hello");
  await phone.ask({ what: "term", cols: 40, rows: 20 }, "p", () => true, "first"); await phone.ask({ what: "term", cols: 60, rows: 30 }, "p", () => true, "second");
  phone.left("t1", "first"); expect(keeper.now).toEqual({ cols: 60, rows: 30 });
});
it("sends at most 24 tabs, always with the one that is open", async () => {
  const { keeper, open } = pretend("hello"); const one = keeper.all[0];
  keeper.all = [{ ...one, exit: 0, startedAt: 0 }, ...Array.from({ length: 40 }, (_, i) => ({ ...one, id: `t${i + 2}`, startedAt: i + 2 }))];
  const { term } = await open(); expect(term!.tabs).toHaveLength(24); expect(term!.tabs[0].id).toBe(term!.id);
});
