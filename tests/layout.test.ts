import { afterEach, expect, test, vi } from "vitest";
import { DEFAULT_LAYOUT, loadLayout, movePanel, PAGES } from "../apps/desktop/src/lib/layout";

afterEach(() => vi.unstubAllGlobals());
const load = (raw: unknown) => { vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(raw) }); return loadLayout(); };

test("panels move one place and stay inside the list", () => {
  const order = DEFAULT_LAYOUT.homeOrder;
  expect(movePanel(order, "limits", -1).slice(0, 3)).toEqual(["actions", "limits", "activeBuilds"]);
  expect(movePanel(order, "actions", -1)).toEqual(order);
  expect(movePanel(order, "watching", 1)).toEqual(order);
});
test("an older or damaged choice still shows every panel once, and Home and Settings cannot be hidden", () => {
  expect(load({}).homeOrder).toEqual(DEFAULT_LAYOUT.homeOrder);
  const l = load({ homeOrder: ["limits", "limits", "nothing", 4], hiddenPages: ["pc", "home", "settings", 7] });
  expect(l.homeOrder[0]).toBe("limits");
  expect([...l.homeOrder].sort()).toEqual([...DEFAULT_LAYOUT.homeOrder].sort());
  expect(l.hiddenPages).toEqual(["pc"]);
  expect(PAGES.map(([id]) => id)).toContain("connectors");
});
