import { expect, it } from "vitest";
import { connectCommand } from "../apps/desktop/electron/aiApps.ts";
import { openCodeUsual } from "../apps/desktop/electron/terminals.ts";
import { newerVersion } from "../apps/desktop/src/lib/version.ts";
import { openCodeUsage } from "@xray/engine";

it("compares versions by number", () => {
  expect([newerVersion("2.6.7", "2.4.2"), newerVersion("2.10.0", "2.9.9"), newerVersion("2.4.2", "2.4.2"), newerVersion("1.9.9", "2.0.0")]).toEqual([true, true, false, false]);
});
it("starts only what is in the list", () => {
  for (const [what, id] of [["install", "opencode && calc"], ["service", "../x"], ["service", "opencode"], ["remove", "codex"], [null, null], ["install", "antigravity"]]) expect(() => connectCommand(what, id)).toThrow();
});
it("adds up OpenCode's own numbers for each service", () => {
  const row = (providerID: string, id: string, variant: string, input: number, cost: number) => ({ model: { providerID, id, variant }, steps: 1, tokens: { input, output: 5, reasoning: 1, cache: { read: 2, write: 0 } }, cost });
  const got = openCodeUsage("note\n" + JSON.stringify({ models: [row("deepseek", "v4", "high", 10, 0.5), row("deepseek", "v4", "max", 20, 0.25), row("opencode", "free", "x", 1, 0), { model: {} }] }));
  expect(got).toEqual([{ provider: "opencode", model: "deepseek/v4", input: 30, cachedInput: 4, cacheWrite: 0, output: 12, requests: 2, cost: 0.75 }, { provider: "opencode", model: "free", input: 1, cachedInput: 2, cacheWrite: 0, output: 6, requests: 1, cost: 0 }]);
  expect(openCodeUsage("nothing")).toEqual([]);
});

it("chooses a free model of OpenCode that is offered now, never a paid one while a free one is there", () => {
  const ids = (...l: string[]) => l.map((id) => ({ id }));
  expect(openCodeUsual(ids("deepseek/pro", "opencode/a", "opencode/b-free", "opencode/deepseek-x-free"))).toBe("opencode/deepseek-x-free");
  expect(openCodeUsual(ids("openrouter/x", "opencode/a", "opencode/b-free"))).toBe("opencode/b-free");
  expect(openCodeUsual(ids("deepseek/pro", "opencode/deepseek-pro", "openrouter/x-free"))).toBe("");
  expect(openCodeUsual([])).toBe("");
});
