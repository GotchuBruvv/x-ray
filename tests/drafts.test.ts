import { beforeEach, expect, it } from "vitest";
import { dropDraft, hasText, keepDraft, readDraft, type Draft } from "../apps/desktop/src/lib/draft";

const box = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const draft = (folder: string, goal = ""): Draft => ({ folder, goal, goals: [], tasks: [], sessions: [], lead: { agent: "codex" }, workers: [] });
let s = box();
beforeEach(() => { s = box(); });

it("keeps a form for each project, and knows which one was changed last", () => {
  expect(readDraft(undefined, s)).toBeNull();
  keepDraft(draft("/a", "a shop"), s); keepDraft(draft("/b", "a game"), s);
  expect(readDraft(undefined, s)?.goal).toBe("a game");
  expect(readDraft("/a", s)?.goal).toBe("a shop");
  expect(readDraft("/c", s)).toBeNull();
  keepDraft(draft("/a", "a larger shop"), s);
  expect(readDraft(undefined, s)?.goal).toBe("a larger shop");
});

it("forgets a form once its build started, and leaves the others", () => {
  keepDraft(draft("/a", "a shop"), s); keepDraft(draft("/b", "a game"), s); dropDraft("/b", s);
  expect(readDraft(undefined, s)).toBeNull(); expect(readDraft("/b", s)).toBeNull();
  expect(readDraft("/a", s)?.goal).toBe("a shop");
});

it("forgets the copy too when a text went along to another project", () => {
  keepDraft(draft("/a", "a shop"), s); keepDraft(draft("/b", "a shop"), s); keepDraft(draft("/c", "a game"), s); dropDraft("/b", s);
  expect(readDraft("/a", s)).toBeNull(); expect(readDraft("/c", s)?.goal).toBe("a game");
});

it("holds no more than twelve, and survives what is broken or cannot be written", () => {
  for (let i = 0; i < 20; i++) keepDraft(draft(`/${i}`), s);
  expect(readDraft("/19", s)).not.toBeNull(); expect(readDraft("/8", s)).not.toBeNull(); expect(readDraft("/7", s)).toBeNull();
  for (const bad of ["{", "[]", '{"by":[["/a",{"folder":"/a"}],7,["/b"]]}', '{"by":[["/a",{"folder":"/a","goal":"x","goals":[1],"tasks":[],"sessions":[],"lead":{},"workers":[]}]]}']) { s.setItem("build.drafts.v1", bad); expect(readDraft("/a", s)).toBeNull(); }
  expect(() => keepDraft(draft("/a"), { getItem: () => null, setItem: () => { throw new Error("full"); } })).not.toThrow();
});

it("tells text from a few switches", () => {
  expect(hasText(draft("/a", "  "))).toBe(false); expect(hasText({ ...draft("/a"), tasks: ["", "one"] })).toBe(true); expect(hasText({ ...draft("/a"), sessions: ["s"] })).toBe(true);
});
