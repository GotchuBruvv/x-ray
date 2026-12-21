import { restoreAppearance, saveAppearance } from "../apps/desktop/src/lib/appearance";
import { describe, expect, it } from "vitest";
import { reduce, Timeline, ts } from "@xray/graph";
import { exportJson, generateFixture, hookCommand } from "@xray/engine";
import { agentColor, PROVIDER_COLOR } from "../apps/desktop/src/lib/colors";

it("appearance choices survive a restart and ignore invalid values", () => {
  const saved = new Map<string, string>();
  const store = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) };
  saveAppearance("contrast", "high", {}, store);
  saveAppearance("theme", "nonsense", {}, store);
  saved.set("appearance.motion", "<bad>");
  const restarted: Record<string, string | undefined> = {};
  restoreAppearance(restarted, store);
  expect(restarted).toEqual({ contrast: "high" });
});

describe("session colours", () => {
  it("depend only on the session, not on what was shown first", () => {
    const a = agentColor("agent:codex:s1", "codex");
    for (let i = 0; i < 50; i++) agentColor(`agent:codex:other${i}`, "codex");
    expect(agentColor("agent:codex:s1", "codex")).toBe(a);
    expect(agentColor("agent:codex:os:codex", "codex")).toBe(PROVIDER_COLOR.codex);
    expect(new Set(Array.from({ length: 60 }, (_, i) => agentColor(`agent:codex:x${i}`, "codex"))).size).toBeGreaterThan(8);
  });
});

it("hookCommand refuses paths that could break out of the quotes", () => {
  expect(hookCommand("C:\\Program Files\\X-RAY\\hook.mjs")).toBe('node "C:/Program Files/X-RAY/hook.mjs"');
  for (const bad of ['C:/a" & calc "', "C:/$(calc)", "C:/`calc`", "C:/%PATH%", "C:/a\nb"]) expect(() => hookCommand(bad)).toThrow();
});

it("public-demo exports hide web searches, page titles and questions", () => {
  const text = exportJson(generateFixture(), { publicDemo: true });
  for (const secret of ["jwtVerify", "npmjs.com", "clock difference", "panva"]) expect(text).not.toContain(secret);
});

it("Timeline.upTo matches a plain filter, reuses its answer, and notices late events", () => {
  const all = generateFixture().sort((a, b) => ts(a) - ts(b));
  const tl = new Timeline(50);
  tl.add(all.filter((_, i) => i !== 40));
  for (const t of [0, tl.start - 1, tl.start, ts(all[90]), ts(all[90]) + 0.5, tl.end, Infinity]) expect(tl.upTo(t)).toEqual(tl.events.filter((e) => ts(e) <= t));
  const mid = ts(all[90]);
  expect(tl.upTo(mid)).toBe(tl.upTo(mid));
  const before = tl.upTo(mid).length;
  tl.add([all[40]]);
  expect(tl.upTo(mid).length).toBe(before + 1);
  expect(tl.stateAt(mid).eventCount).toBe(reduce(all, mid).eventCount);
});
