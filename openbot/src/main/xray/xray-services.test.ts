import type { HostAnalytics } from "@openbot/contracts/ipc";
import { expect, it } from "vitest";
import { botUsage, settingsFor } from "./xray-services";

const row = (tokens: number, cached: number, turns: number, cost: number | null) => ({
  uncachedInput: tokens - cached - 10, cachedInput: cached, cacheCreation: 0, output: 10, processedTokens: tokens, estimatedCostUsd: cost, sessions: 1, userMessages: 1, assistantMessages: 1, turns, missingUsageTurns: 0, unpricedRecords: 0, incompleteRecords: 0,
});

it("adds up what the bots used, for each AI and each bot", () => {
  const report = {
    startDate: "2026-12-20", endDate: "2026-12-26", timeZone: "UTC", totals: row(1600, 400, 6, 0.3), daily: [{ date: "2026-12-26", ...row(1600, 400, 6, 0.3) }], providerDaily: [],
    models: [{ provider: "claude", model: "sonnet", share: 0.6, ...row(900, 300, 3, 0.2) }, { provider: "claude", model: "haiku", share: 0.1, ...row(100, 0, 1, 0.1) }, { provider: "antigravity", model: "gemini", share: 0.3, ...row(600, 100, 2, null) }],
    agents: [{ agentId: "a", share: 0.7, ...row(1000, 300, 4, 0.3) }, { agentId: "gone", share: 0.3, ...row(600, 100, 2, null) }],
  } as unknown as HostAnalytics;
  const usage = botUsage(report, report, new Map([["a", "Ada"]]));
  expect(usage).toMatchObject({ total: 1600, requests: 6, days: [{ day: "2026-12-26", tokens: 1600 }] });
  expect(usage.providers).toMatchObject([{ provider: "claude", tokens: 1000, cachedInput: 300, output: 20, requests: 4 }, { provider: "antigravity", tokens: 600, cost: null }]);
  expect(usage.bots).toMatchObject([{ name: "Ada", tokens: 1000 }, { name: "A bot that was deleted", tokens: 600 }]);
});

it("turns a choice of languages into settings, and always hears English too", () => {
  expect(settingsFor(["hi"])).toMatchObject({ language: "automatic", preferredLanguages: ["hi", "en"] });
  expect(settingsFor(["en"])).toMatchObject({ language: "en", preferredLanguages: null });
  expect(() => settingsFor(["xx"])).toThrow();
});
