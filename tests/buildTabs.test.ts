import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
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
