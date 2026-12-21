import { expect, it, vi } from "vitest";
import { brief, checkPlan, leadCommand, checkServer, hubUrl, profileNames, matchesToken, nextRun, providerRows, providerEnv, providerSettings, registryApp, type Schedule } from "@xray/engine";
import { hider } from "../apps/desktop/electron/terminals.ts";
import { scheduleRunner } from "../apps/desktop/electron/hubSchedules.ts";

it("masks credentials split across a long terminal pause", () => {
  vi.useFakeTimers();
  try {
    let text = "";
    const append = hider(["sample-secret", "tiny"], s => { text += s; });
    append("sam"); vi.advanceTimersByTime(500); append("ple-secret tiny");
    expect(text).not.toContain("sample-secret");
    expect(text).not.toContain("tiny");
  } finally { vi.useRealTimers(); }
});

const raw = { folder: "/project", goal: "Build a clock", lead: { agent: "codex", model: "", effort: "" }, workers: (["codex", "claude-code"] as const).map(agent => ({ agent, job: "any" as const, model: "" })), atOnce: 2, freedom: "ask" };
const parts = { programs: {}, codexWrapper: null, claudeSettings: null, browser: "/path with spaces/hutch-mcp", profiles: ["chrome-profile-9"] };
it("defaults older plans and workers to Hutch and respects opt-out", () => {
  const plan = checkPlan(raw);
  expect(plan.browser).toBe(true);
  const text = brief(plan, parts);
  expect(text).toContain("mcp_servers.hutch.command");
  expect(text).toContain("--mcp-config");
  expect(text).toContain("chrome-profile-9");
  expect(text).toContain("hutch_handoff");
  expect(leadCommand({ ...plan, browser: false }, parts).args.join(" ")).not.toContain("hutch");
});
it("keeps secrets out of the brief, public rows and args for both leads", () => {
  const key = "private-example-123";
  const servers = [
    checkServer({ name: "example", kind: "http", url: "https://example.org/mcp", secrets: { Authorization: key } }, "s1"),
    checkServer({ name: "local", kind: "stdio", command: "uvx", args: ["pkg"], secrets: { KEY: key } }, "s2"),
  ];
  for (const agent of ["claude-code", "codex"] as const) {
    const p = checkPlan({ ...raw, lead: { ...raw.lead, agent } });
    const command = leadCommand(p, { ...parts, servers });
    expect(JSON.stringify([servers, command, brief(p, { ...parts, servers })])).not.toContain(key);
    expect(command.args.join(" ")).toContain("XRAY_MCP_S1_0");
    expect(command.args.join(" ")).toContain("XRAY_MCP_S2_0");
  }
});
it("rejects ambiguous URLs, duplicate ids, invalid variables and command credentials", () => {
  for (const u of ["http://example.org", "http://127.1", "https://a:b@test.com", "https://test.com\n", "file:///file", "https://test.com/?key=value"]) expect(() => hubUrl(u)).toThrow();
  expect(hubUrl("http://localhost:8000")).toBeTruthy();
  const input = { name: "local", kind: "stdio" as const, command: "tool" }, row = checkServer(input, "s1");
  expect(() => checkServer(input, "s1", [row])).toThrow();
  expect(() => checkServer(input, "s2", Array(40).fill(row))).toThrow();
  expect(() => checkServer({ ...input, secrets: { "a.b": "value" } }, "s1")).toThrow();
  expect(() => checkServer({ ...input, args: ["value"], secrets: { KEY: "value" } }, "s1")).toThrow();
});
it("reads names only and accepts only full service-specific tokens", () => {
  expect(profileNames(JSON.stringify({ profile: { info_cache: { Default: { name: "My name", user_name: "me", ignored: 1 }, "../other": {} } } }))).toEqual([{ dir: "Default", name: "My name", account: "me" }]);
  const token = "ghp_" + "a".repeat(36);
  expect(matchesToken("github", token)).toBe(true);
  for (const s of [token + "\n", "prefix" + token, token.slice(1)]) expect(matchesToken("github", s)).toBe(false);
  expect(matchesToken("openai", token)).toBe(false);
});
it("offers the OpenBot order with opt-in keys and fixed destinations", () => {
  expect(providerRows.slice(0, 6).map(p => p.id)).toEqual(["openai", "anthropic", "google", "xai", "openrouter", "openai-compatible"]);
  expect(providerRows).toHaveLength(11);
  const p = providerRows[0], row = providerSettings({ id: p.id, key: "secret" }, p);
  expect(providerEnv(row, "secret")).toEqual({});
  expect(providerEnv({ ...row, builds: true }, "secret")).toMatchObject({ OPENAI_API_KEY: "secret" });
  expect(() => providerSettings({ id: p.id, baseUrl: "https://different.example" }, row)).toThrow();
});
it("accepts pinned packages and rejects executable registry text", () => {
  const pkg = (identifier: string, registryType = "npm") => registryApp({ server: { name: "org.test/tool", packages: [{ identifier, registryType, version: "1.2.3", environmentVariables: [{ name: "KEY" }] }] } });
  expect(pkg("@test/tool")?.install?.args).toEqual(["-y", "@test/tool@1.2.3"]);
  expect(pkg("test", "pypi")?.install?.args).toEqual(["test==1.2.3"]);
  expect(pkg("test")?.asks[0].name).toBe("KEY");
  for (const id of ["--help", "tool && bad", "https://bad", "../bad"]) expect(pkg(id)?.install).toBeNull();
});
it("computes the next local occurrence for every schedule type", () => {
  const now = new Date(2026, 0, 30, 10, 20);
  expect(nextRun({ every: "once", at: now.toISOString() }, now)).toBeNull();
  expect(nextRun({ every: "hour", minute: 20 }, now)).toBe(new Date(2026, 0, 30, 11, 20).toISOString());
  expect(nextRun({ every: "day", time: "10:19" }, now)).toBe(new Date(2026, 0, 31, 10, 19).toISOString());
  expect(nextRun({ every: "weekdays", time: "09:00" }, now)).toBe(new Date(2026, 1, 2, 9).toISOString());
  expect(nextRun({ every: "week", days: [0], time: "09:00" }, now)).toBe(new Date(2026, 1, 1, 9).toISOString());
  expect(nextRun({ every: "month", day: 31, time: "09:00" }, new Date(2026, 1, 2))).toBe(new Date(2026, 2, 31, 9).toISOString());
  expect(() => nextRun({ every: "day", time: "24:00" })).toThrow();
});
it("skips stale runs and keeps twenty runs", async () => {
  vi.useFakeTimers();
  const launch = vi.fn(async () => "id"), rows: Schedule[] = [];
  const runner = scheduleRunner(rows, () => {}, checkPlan, launch);
  try {
    await runner.api.scheduleSave({ ...raw, name: "run", lead: "codex", leadModel: "one", shareEqually: true, when: { every: "once", at: new Date(Date.now() + 1000).toISOString() }, on: true });
    vi.setSystemTime(Date.now() + 620000);
    await vi.advanceTimersByTimeAsync(15000);
    expect(rows[0].runs[0].state).toBe("missed");
    expect(launch).not.toHaveBeenCalled();
    for (let i = 0; i < 21; i++) await runner.api.scheduleRun(rows[0].id);
    expect(rows[0].runs).toHaveLength(20);
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ auto: true, shareEqually: true, atOnce: 2, workers: raw.workers, lead: { agent: "codex", model: "one", effort: "" } }));
  } finally { runner.stop(); vi.useRealTimers(); }
});
