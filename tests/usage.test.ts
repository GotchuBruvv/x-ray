import { afterEach, beforeEach, expect, test } from "vitest";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readUsage } from "../packages/engine/src/usage.ts";

const since = new Date(2024, 4, 1, 12).getTime();
const time = (offset: number) => new Date(since + offset).toISOString();
let root: string, claudeDir: string, codexDir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "PRIVATE-"));
  claudeDir = join(root, "projects");
  codexDir = join(root, "sessions");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const read = (start = since) => readUsage({ claudeDir, codexDir, since: start, now: since + 100 });
function log(dir: string, name: string, ...rows: unknown[]) {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name + ".jsonl");
  writeFileSync(path, rows.map(r => typeof r === "string" ? r : JSON.stringify(r)).join("\n"));
  return path;
}
const assistant = (output: number, id = "PRIVATE-id", offset = 0, model = "opus") => ({
  type: "assistant", timestamp: time(offset), requestId: "PRIVATE-request", message: {
    id, model, content: "PRIVATE-message", usage: { input_tokens: 4, cache_creation_input_tokens: 2,
      cache_read_input_tokens: 3, output_tokens: output },
  },
});
const context = (model: string) => ({ type: "turn_context", payload: { model, prompt: "PRIVATE-prompt" } });
const tokens = (offset: number, input: number, cached: number, output: number, write = 0) => ({
  timestamp: time(offset), type: "event_msg", payload: { type: "token_count", info: {
    total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output, cache_write_input_tokens: write },
  } },
});

test("Claude keeps the largest output across files and skips old, synthetic and broken records", async () => {
  log(join(claudeDir, "PRIVATE-path"), "a", assistant(2), assistant(8), assistant(1), "PRIVATE-bad",
    assistant(100, "old", -1), assistant(100, "fake", 0, "<synthetic>"), '{"partial":"PRIVATE');
  log(claudeDir, "b", assistant(5), assistant(1, "other"));
  const old = log(claudeDir, "old", assistant(100, "stale"));
  utimesSync(old, 1, 1);
  const report = await read();
  expect(report.models).toEqual([{ provider: "claude-code", model: "opus", input: 8, cachedInput: 6,
    cacheWrite: 4, output: 9, requests: 2 }]);
  expect(report.days).toEqual([{ day: "2024-05-01", provider: "claude-code", tokens: 27 }]);
  expect(JSON.stringify(report)).not.toContain("PRIVATE");
});

test("Codex uses the pre-range baseline, ignores repeats and handles model changes and restarts", async () => {
  const path = log(join(codexDir, "2024", "05", "01"), "a", context("first"), tokens(-1, 10, 4, 5),
    tokens(0, 15, 6, 6, 1), tokens(1, 15, 6, 6, 1), context("second"), tokens(2, 25, 9, 9, 3), tokens(3, 4, 1, 2));
  const report = await read();
  expect(report.models).toEqual([
    { provider: "codex", model: "second", input: 10, cachedInput: 4, output: 5, cacheWrite: 2, requests: 2 },
    { provider: "codex", model: "first", input: 3, cachedInput: 2, output: 1, cacheWrite: 1, requests: 1 },
  ]);
  expect(report.days).toEqual([{ day: "2024-05-01", provider: "codex", tokens: 28 }]);
  expect(JSON.stringify(report)).not.toContain("PRIVATE");
  expect(await read()).toEqual(report);
  expect((await read(since + 3)).days[0].tokens).toBe(6);
  appendFileSync(path, "\n" + JSON.stringify(tokens(4, 5, 1, 2)));
  expect((await read()).days[0].tokens).toBe(29);
});

test("newest limits across files survive null info and the time filter", async () => {
  const limits = (offset: number) => ({ timestamp: time(offset), type: "event_msg", payload: {
    type: "token_count", info: null, rate_limits: { account_id: "PRIVATE-account",
      primary: { used_percent: 20 + offset, window_minutes: 300, resets_at: 123 },
      secondary: { used_percent: 42, window_minutes: 10080, resets_at: 456 } },
  } });
  log(codexDir, "a", limits(-3), limits(-1), tokens(-1, 1, 0, 1));
  log(codexDir, "b", limits(-2));
  const report = await read();
  expect(report.models).toEqual([]);
  expect(report.codexLimits).toEqual([
    { usedPercent: 19, windowMinutes: 300, resetsAt: 123000, seenAt: since - 1 },
    { usedPercent: 42, windowMinutes: 10080, resetsAt: 456000, seenAt: since - 1 },
  ]);
  expect(JSON.stringify(report)).not.toContain("PRIVATE");
});

test("other profiles are counted apart, and a reply that stands in two of them once", async () => {
  const second = join(root, ".claude-second"), work = join(root, ".codex-work");
  log(claudeDir, "a", assistant(8, "both"));
  log(join(second, "projects", "p"), "b", assistant(8, "both"), assistant(3, "own"));
  log(join(work, "sessions", "2024", "05", "01"), "c", context("first"), { ...tokens(1, 10, 4, 5), payload: { ...tokens(1, 10, 4, 5).payload, rate_limits: { primary: { used_percent: 40, window_minutes: 300, resets_at: 9 } } } });
  const r = await readUsage({ claudeDir, codexDir, since, now: since + 100, profiles: [{ agent: "claude-code", name: "claude2", folder: second }, { agent: "codex", name: "work", folder: work }] });
  expect(r.models.map((m) => [m.provider, m.profile, m.requests])).toEqual(expect.arrayContaining([["claude-code", undefined, 1], ["claude-code", "claude2", 1], ["codex", "work", 1]]));
  expect(r.codexLimits).toEqual([]);
  expect(r.profileLimits.work?.[0]).toMatchObject({ usedPercent: 40 });
  expect(r.notes).toEqual(["No Codex logs found"]);
});

test("a copied Codex folder counts once, and new work in it for the profile", async () => {
  const work = join(root, ".codex-work"), day = ["2024", "05", "01"];
  log(join(codexDir, ...day), "s", context("m"), tokens(1, 10, 0, 5));
  log(join(work, "sessions", ...day), "s", context("m"), tokens(1, 10, 0, 5), tokens(2, 30, 0, 9));
  const r = await readUsage({ claudeDir, codexDir, since, now: since + 100, profiles: [{ agent: "codex", name: "work", folder: work }] });
  expect(r.models.map((m) => [m.profile ?? "", m.input, m.output]).sort()).toEqual([["", 10, 5], ["work", 20, 4]]);
});

test("limits that came along with a copy stay with the original, and each account keeps its own when both go on", async () => {
  const work = join(root, ".codex-work"), day = ["2024", "05", "01"];
  const says = (at: number, used: number) => ({ ...tokens(at, 10, 0, 5), payload: { ...tokens(at, 10, 0, 5).payload, rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: 9 } } } });
  log(join(codexDir, ...day), "s", says(1, 98), says(9, 40));
  log(join(work, "sessions", ...day), "s", says(1, 98));
  const look = () => readUsage({ claudeDir, codexDir, since, now: since + 100, profiles: [{ agent: "codex", name: "work", folder: work }] });
  expect((await look()).profileLimits.work).toBeUndefined();
  log(join(work, "sessions", ...day), "s", says(1, 98), says(5, 97));
  const r = await look();
  expect(r.codexLimits[0]?.usedPercent).toBe(40);
  expect(r.profileLimits.work?.[0]?.usedPercent).toBe(97);
});

test("missing directories give plain notes", async () => {
  expect(await read()).toEqual({ since, at: since + 100, models: [], days: [], codexLimits: [],
    profileLimits: {}, notes: ["No Claude Code logs found", "No Codex logs found"] });
});

test("skips oversized records and resumes on the next line", async () => {
  const path = log(claudeDir, "large", JSON.stringify(assistant(99)).slice(0, -1) + ',"content":"');
  const block = Buffer.alloc(1024 * 1024, 65);
  for (let i = 0; i < 32; i++) appendFileSync(path, block);
  appendFileSync(path, '"}\n' + JSON.stringify(assistant(2)));
  expect((await read()).models[0].output).toBe(2);
});
