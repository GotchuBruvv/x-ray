import { beforeEach, expect, it } from "vitest";
import { draftGone, dropDraft, hasText, keepDraft, readDraft, type Draft } from "../apps/desktop/src/lib/draft";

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
  keepDraft(draft("/a", "a shop"), s); keepDraft({ ...draft("/b", "a shop"), from: "/a" }, s); keepDraft(draft("/c", "a shop"), s); dropDraft("/b", s);
  expect(readDraft("/a", s)).toBeNull(); expect(readDraft("/c", s)?.goal).toBe("a shop"); // written there on its own
});

it("holds a limited number, and survives what is broken or cannot be written", () => {
  for (let i = 0; i < 70; i++) keepDraft(draft(`/${i}`), s);
  expect(readDraft("/69", s)).not.toBeNull(); expect(readDraft("/10", s)).not.toBeNull(); expect(readDraft("/9", s)).toBeNull();
  for (const bad of ["{", "[]", '{"by":[["/a",{"folder":"/a"}],7,["/b"]]}', '{"by":[["/a",{"folder":"/a","goal":"x","goals":[1],"tasks":[],"sessions":[],"lead":{},"workers":[]}]]}']) { s.setItem("build.drafts.v1", bad); expect(readDraft("/a", s)).toBeNull(); }
  expect(() => keepDraft(draft("/a"), { getItem: () => null, setItem: () => { throw new Error("full"); } })).not.toThrow();
});

it("leaves what was written after the start", () => {
  keepDraft(draft("/a", "the next thing"), s); dropDraft("/a", s, draft("/a", "a shop")); expect(readDraft("/a", s)?.goal).toBe("the next thing");
  dropDraft("/a", s, draft("/a", "the next thing")); expect(readDraft("/a", s)).toBeNull();
});

it("never keeps the right to work without questions", () => {
  keepDraft({ ...draft("/a", "x"), fullPermissions: true } as Draft, s);
  expect(readDraft("/a", s)).not.toHaveProperty("fullPermissions");
});

it("notices that another window started the same build, and nothing else", () => {
  keepDraft(draft("/a", "a shop"), s); const oldValue = s.getItem("build.drafts.v1"); dropDraft("/a", s); const newValue = s.getItem("build.drafts.v1"), e = { key: "build.drafts.v1", oldValue, newValue };
  expect(draftGone(e, "/a", draft("/a", "a shop"))).toBe(true); expect(draftGone(e, "/a", draft("/a", "changed since"))).toBe(false);
  expect(draftGone({ ...e, newValue: oldValue }, "/a", draft("/a", "a shop"))).toBe(false); expect(draftGone({ ...e, key: "other" }, "/a", draft("/a", "a shop"))).toBe(false);
});

it("tells text from a few switches", () => {
  expect(hasText(draft("/a", "  "))).toBe(false); expect(hasText({ ...draft("/a"), tasks: ["", "one"] })).toBe(true); expect(hasText({ ...draft("/a"), sessions: ["s"] })).toBe(true);
});
