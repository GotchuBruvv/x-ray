import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { removeItem } from "@xray/engine";
import { Terminals } from "../apps/desktop/electron/terminals";
import { BuildTab } from "../apps/desktop/src/components/BuildPane";

vi.mock("../apps/desktop/src/lib/api", () => ({ api: {}, hasBridge: false }));
const desktop = createRequire(new URL("../apps/desktop/package.json", import.meta.url));
const { createElement } = desktop("react"), { renderToStaticMarkup } = desktop("react-dom/server");

it("gives every tab a cross and shows the name the person chose", () => {
  const show = (t: object) => renderToStaticMarkup(createElement(BuildTab, { t: { id: "t1", title: "Claude Code", folder: "/site", exit: null, ...t }, on: true, say: vi.fn(), onOpen: vi.fn() })) as string;
  expect(show({})).toMatch(/Claude Code.*aria-label="Close Claude Code"/);
  expect(show({ name: "Shop" })).toMatch(/Shop.*aria-label="Close Shop"/);
  expect(show({ name: "Shop" })).not.toContain("Claude Code");
});

it.skipIf(process.platform === "linux")("keeps a name until it is emptied, and takes an ended terminal off the list", async () => {
  const t = new Terminals(() => {}, () => {}), id = t.open({ title: "Terminal", agent: null, folder: process.cwd(), file: process.execPath, args: ["-e", "0"] });
  t.rename(id, "  My\n shop\u202e "); expect(t.list()[0]).toMatchObject({ title: "Terminal", name: "My shop" });
  t.rename(id, "x".repeat(200)); expect(t.list()[0]!.name).toHaveLength(60);
  t.rename(id, " "); expect(t.list()[0]!.name).toBeUndefined();
  for (let i = 0; i < 100 && t.list()[0]!.exit === null; i++) await new Promise((r) => setTimeout(r, 100));
  t.close(id); expect(t.list()).toEqual([]);
}, 20_000);

/** A lead that repeats what it gets, and asks something when it is told to. */
const lead = (auto = true) => {
  const t = new Terminals(() => {}, () => {}), folder = mkdtempSync(join(tmpdir(), "xray-lead-"));
  const id = t.open({ title: "Lead", agent: "codex", folder, plan: { auto } as never, file: process.execPath, args: ["-e", `process.stdin.setRawMode(true); console.log("ready"); process.stdin.on("data", (d) => { const s = String(d); if (s.includes("QUESTION")) console.log("Do you want to proceed? (y/n)"); if (s.includes("\\r")) console.log("ENTER"); });`] });
  const until = async (word: string) => { for (let i = 0; i < 100 && !t.text(id).text.includes(word); i++) await new Promise((r) => setTimeout(r, 50)); expect(t.text(id).text).toContain(word); };
  const over = async () => { t.kill(id); for (let i = 0; i < 100 && t.list()[0]!.exit === null; i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 2100)); rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); };
  return { t, id, folder, until, over };
};
it.skipIf(process.platform === "linux")("presses Enter for the phone only where it cannot answer or send something else", async () => {
  const a = lead(), b = lead(), c = lead(), d = lead(false);
  await Promise.all([a, b, c, d].map((x) => x.until("ready")));
  await Promise.all([
    (async () => { a.t.tell(a.id, "Read the list"); expect(await a.t.press(a.id)).toBe(true); await a.until("ENTER"); })(),
    (async () => { const p = b.t.press(b.id); b.t.write(b.id, "\x1b[A"); expect(await p).toBe(false); const q = b.t.press(b.id); b.t.write(b.id, "\x1b[12;40R"); expect(await q).toBe(true); b.t.write(b.id, "my own words"); expect(b.t.occupied(b.id)).toBe("writes"); })(), // the person was faster
    (async () => { c.t.write(c.id, "QUESTION\r"); const p = c.t.press(c.id); await c.until("proceed"); expect(await p).toBe(false); expect(c.t.occupied(c.id)).toBe("asks"); })(),
    (async () => { d.t.tell(d.id, "Read the list"); expect(await d.t.press(d.id)).toBe(false); })(),
  ]);
  await Promise.all([a, b, c, d].map((x) => x.over()));
}, 30_000);
it.skipIf(process.platform === "linux")("forgets what it asked for once the lead has it in its list", async () => {
  const a = lead(); await a.until("ready");
  a.t.add(a.id, "task", "Make the title bigger"); const item = a.t.list()[0]!.asked[0]!.id; expect(item).toBe("U1");
  mkdirSync(join(a.folder, ".xray"), { recursive: true }); writeFileSync(join(a.folder, ".xray", "progress.json"), JSON.stringify({ now: "", goals: [], tasks: [{ id: item, text: "Make the title bigger", state: "todo" }] }));
  for (let i = 0; i < 100 && !a.t.list()[0]!.progress; i++) await new Promise((r) => setTimeout(r, 100));
  expect(a.t.list()[0]!.progress?.tasks[0]?.id).toBe(item); expect(a.t.unask(a.id, item)).toBe(false);
  // taken out by the person, and written back by the lead from an older copy of its list
  const file = join(a.folder, ".xray", "progress.json"), old = readFileSync(file, "utf8"), list = a.t.list()[0]!.progress!;
  a.t.keepOut(a.id, "task", list.tasks[0]!); expect(removeItem(a.folder, "task", item)?.tasks).toEqual([]);
  await new Promise((r) => setTimeout(r, 1200)); writeFileSync(file, old);
  await new Promise((r) => setTimeout(r, 1500)); expect(JSON.parse(readFileSync(file, "utf8")).tasks).toEqual([]); expect(a.t.list()[0]!.progress?.tasks).toEqual([]);
  await a.over();
}, 30_000);
