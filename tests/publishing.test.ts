import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { parsePublishing, readPublishing } from "../packages/engine/src/publishing.ts";
import { choose, count, daily, day, PublishingBoard } from "../apps/desktop/src/components/PublishingPage";

vi.mock("../apps/desktop/src/lib/api", () => ({ api: {}, hasBridge: false }));
const desktop = createRequire(new URL("../apps/desktop/package.json", import.meta.url));
const { createElement } = desktop("react"), { renderToStaticMarkup } = desktop("react-dom/server");
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const folder = () => { const d = mkdtempSync(join(tmpdir(), "xray-publishing-")); dirs.push(d); return d; };
const raw = {
  note: "Eight a day", platforms: [{ id: "youtube", name: "YouTube", account: "@x", url: "https://youtube.com/@x" }, { id: "x", name: "X" }, { id: "youtube", name: "twice" }, { id: "__proto__" }],
  items: [
    { id: "a", title: "First film", kind: "Short", on: { youtube: { state: "posted", at: "2026-12-27 15:04", url: "https://youtu.be/a" }, x: { state: "scheduled", at: "2026-12-28 15:39" } } },
    { id: "a", title: "Second film", on: { youtube: { state: "uploaded?", at: "soon", url: "javascript:alert(1)" }, x: { state: "blocked", note: "Removed by the site" } } },
    { id: "c", title: "Old film", on: { youtube: { state: "skipped" } } }, { title: "" }, 7, null,
  ],
};
const board = () => parsePublishing(JSON.stringify(raw), 5)!;

it("keeps what makes sense, and never calls an unknown state uploaded", () => {
  const b = board();
  expect(b.platforms.map((p) => p.id)).toEqual(["youtube", "x"]);
  expect(b.items.map((i) => i.title)).toEqual(["First film", "Second film", "Old film"]);
  expect(new Set(b.items.map((i) => i.id)).size).toBe(3);
  expect(b.items[1].on.youtube).toEqual({ state: "later", at: "", url: "", note: "" });
  expect(b.items[2].on.x).toBeUndefined();
  for (const bad of ["", "{", "[]", "null", '{"items":[]}']) expect(parsePublishing(bad)).toBeNull();
});
it("lets only plain https addresses through", () => {
  for (const url of ["http://a.b", "javascript:1", "file:///c:/x", "https://u:p@a.b", 4]) expect(parsePublishing(JSON.stringify({ platforms: [{ id: "x", url }], items: [] }))!.platforms[0].url).toBe("");
});
it("takes no half address, no day that does not exist and no name that every object has", () => {
  const one = (post: object, id = "x") => parsePublishing(JSON.stringify({ platforms: [{ id }], items: [{ title: "t", on: { [id]: { state: "posted", ...post } } }] }))!;
  const long = `https://a.b/?s=${"y".repeat(900)}`;
  expect(one({ url: long }).items[0].on.x.url).toBe(long); expect(one({ url: long + "y".repeat(2000) }).items[0].on.x.url).toBe("");
  for (const at of ["2026-02-30", "2026-12-28T15:39:00Z", "2026-12-28 25:00", "2026-13-01"]) expect(one({ at }).items[0].on.x.at).toBe("");
  expect(one({ at: "2026-12-28T15:39" }).items[0].on.x.at).toBe("2026-12-28 15:39");
  expect(one({}, "constructor").platforms).toEqual([]);
  const same = parsePublishing(JSON.stringify({ platforms: [], items: ["a", "a-3", "a"].map((id) => ({ id, title: id })) }))!.items.map((i) => i.id);
  expect(new Set(same).size).toBe(3);
  expect(parsePublishing(JSON.stringify({ platforms: [], items: Array(2001).fill({ title: "t" }) }))!.note).toMatch(/first 2000 of 2001/);
});
it("leaves a file alone that is too big", () => {
  const d = folder(); mkdirSync(join(d, ".xray")); writeFileSync(join(d, ".xray", "publishing.json"), JSON.stringify({ ...raw, fill: "z".repeat(2 * 1024 * 1024) })); expect(readPublishing(d)).toBeNull();
});
it("counts, without what is left out on purpose, and filters by state and platform", () => {
  const b = board();
  expect(count(b, "youtube")).toEqual({ posted: 1, scheduled: 0, later: 1, blocked: 0, skipped: 1, total: 2 });
  expect(choose(b, "posted", "").map((i) => i.id)).toEqual(["a"]);
  expect(choose(b, "posted", "x")).toEqual([]);
  expect(choose(b, "all", "x")).toHaveLength(2);
  expect(day("2026-12-28")).not.toMatch(/:/); expect(day("2026-12-28 15:39")).toMatch(/28/); expect(day("")).toBe("");
});
it("reads the file of a project, and no link in its place", () => {
  const d = folder(); expect(readPublishing(d)).toBeNull();
  mkdirSync(join(d, ".xray")); writeFileSync(join(d, ".xray", "publishing.json"), "\uFEFF" + JSON.stringify(raw));
  expect(readPublishing(d)?.items).toHaveLength(3); expect(readPublishing(d)!.at).toBeGreaterThan(0);
  const other = folder(); symlinkSync(join(d, ".xray"), join(other, ".xray"), "junction"); expect(readPublishing(other)).toBeNull();
});
it("shows totals, dates, reasons and links", () => {
  const html = renderToStaticMarkup(createElement(PublishingBoard, { board: board(), open: vi.fn() })) as string;
  for (const text of ["First film", "Uploaded", "Scheduled", "Removed by the site", 'aria-label="Open First film on YouTube"', "</b> uploaded"]) expect(html).toContain(text);
  expect(html).not.toContain("javascript:"); expect(html).not.toContain("Open Second film");
});
it("counts only today's activity and sorts the selected platform", () => {
  const items = ["posted", "scheduled", "later", "", "skipped", "scheduled", "posted"].map((state, i) => ({
    title: String(i), kind: i === 3 ? "Short" : "Other",
    on: state ? { x: { state, at: "2026-12-2" + i } } : {},
  }));
  const b = parsePublishing(JSON.stringify({ platforms: raw.platforms, items }))!;
  expect(daily(b, "x", "2026-12-26").posted).toBe(1);
  expect(daily(b, "x", "2026-12-25").scheduled).toBe(1);
  expect(choose(b, "all", "", "", "2026-12-25").map(i => i.title)).toEqual(["5", "1", "2", "3", "6", "0", "4"]);
  expect(choose(b, "unplanned", "", "Short")).toHaveLength(1);
  expect(choose(b, "unplanned", "youtube")).toHaveLength(7);
});
