import { afterEach, describe, expect, it, vi } from "vitest";
import { connectXray, reportXrayItem, runXrayTool, type XrayBots, type XrayBotStep, xrayStep } from "./xray-link";

const findBot = (id: string) => (id === "b2" ? { ...bot, id, name: "Bob", avatarSeed: "bob" } : undefined);
const file = process.platform === "win32" ? "C:\\work\\a.ts" : "/work/a.ts";
const bot = { id: "b1", name: "Ada", provider: "claude", model: "opus", avatarSeed: "ada", avatarHue: null, avatarColor: null, workspacePath: null } as const;

function link(overrides: Partial<XrayBots> = {}) {
  const steps: XrayBotStep[] = [];
  const bots: XrayBots = {
    projects: async () => [{ folder: "C:\\work", name: "work", changed: 0, building: false, browser: "p1" }],
    startBuild: async () => ({ started: [{ id: "t1", folder: "C:\\work" }], failed: [] }),
    builds: () => [],
    step: (step) => steps.push(step),
    ...overrides,
  };
  connectXray(bots);
  return steps;
}
const text = async (response: ReturnType<typeof runXrayTool>) => JSON.stringify(await response);

afterEach(() => {
  connectXray(null);
  vi.useRealTimers();
});

describe("steps for the live map", () => {
  it("tells which files changed, and never what was written", () => {
    const item = { type: "toolCall", id: "i1", name: "Edit", status: "completed", arguments: { new_string: "private words" } };
    const step = xrayStep(item, true, [file], findBot);
    expect(step).toMatchObject({ what: "done", tool: "Change files", wrote: [file] });
    expect(JSON.stringify(step)).not.toContain("private words");
  });
  it("shows a message to another bot as a line between them, without its text", () => {
    const item = { type: "toolCall", id: "i2", name: "mcp__openbot__send_message", arguments: { recipientAgentIds: ["b2"], text: "hush" } };
    const step = xrayStep(item, false, [], findBot);
    expect(step?.to).toMatchObject({ id: "b2", name: "Bob", provider: "claude", look: { shape: expect.any(String) } });
    expect(JSON.stringify(step)).not.toContain("hush");
  });
  it("remembers what was searched when the end of the step leaves it out", () => {
    xrayStep({ type: "toolCall", id: "i7", name: "WebSearch", arguments: { query: "solid js" } }, false, [], findBot);
    expect(xrayStep({ type: "toolCall", id: "i7", name: "WebSearch" }, true, [], findBot)).toMatchObject({ query: "solid js" });
  });
  it("leaves out answers and housekeeping", () => {
    expect(xrayStep({ type: "agentMessage", id: "i3", text: "hello" }, true, [], findBot)).toBeNull();
    expect(xrayStep({ type: "toolCall", id: "i4", name: "ToolSearch" }, true, [], findBot)).toBeNull();
  });
  it("never disturbs a bot when the map fails", () => {
    link({
      step: () => {
        throw new Error("gone");
      },
    });
    expect(() => reportXrayItem(bot, { type: "webSearch", id: "i5", query: "q" }, true, [], findBot)).not.toThrow();
  });
  it("reports a search with the bot's name", () => {
    const steps = link();
    reportXrayItem(bot, { type: "webSearch", id: "i6", query: "solid js" }, true, [], findBot);
    expect(steps[0]).toMatchObject({ bot: { id: "b1", name: "Ada", look: { color: expect.stringMatching(/^#[0-9a-f]{6}$/i), phase: expect.any(Number) } }, query: "solid js" });
  });
});

describe("the tools for X-RAY's Build", () => {
  it("lists projects without the browser profile", async () => {
    link();
    const listed = await text(runXrayTool("list_projects", {}, false));
    expect(listed).toContain("work");
    expect(listed).not.toContain("p1");
  });
  it("starts a build, and passes on a no and a problem", async () => {
    link();
    expect(await text(runXrayTool("start_build", { request: "Add a page" }, false))).toContain("started");
    link({ startBuild: async () => null });
    expect(await text(runXrayTool("start_build", { request: "Add a page" }, false))).toContain("declined");
    link({ startBuild: () => Promise.reject(new Error("It is not clear which project you mean.")) });
    expect(await runXrayTool("start_build", { request: "Add a page" }, false)).toMatchObject({ success: false });
  });
  it("does not wait forever for the person", async () => {
    vi.useFakeTimers();
    link({ startBuild: () => new Promise(() => undefined) });
    const answer = text(runXrayTool("start_build", { request: "Add a page" }, false));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await answer).toContain("waiting_for_user");
  });
  it("refuses chats from outside, bad input, and a missing link", async () => {
    const startBuild = vi.fn(async () => null);
    link({ startBuild });
    expect(await runXrayTool("start_build", { request: "x" }, true)).toMatchObject({ success: false });
    expect(await runXrayTool("start_build", { request: "" }, false)).toMatchObject({ success: false });
    expect(startBuild).not.toHaveBeenCalled();
    connectXray(null);
    expect(await runXrayTool("list_projects", {}, false)).toMatchObject({ success: false });
  });
});
