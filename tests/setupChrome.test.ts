import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { expect, test, vi } from "vitest";
import { chromePrompt, chromeStop, claudeInChrome, setupGuide } from "../apps/desktop/electron/setupGuide";
import { RECIPES } from "../apps/desktop/electron/setupSteps";

test("Claude chooses a browser and creates its own tab before acting", () => {
  const profile = { name: "Work", account: "owner@example.org", several: true };
  const prompt = chromePrompt(RECIPES.github, profile);
  expect(prompt).toMatch(/list_connected_browsers[^]*select_browser[^]*tabs_context_mcp[^]*createIfEmpty: true[^]*tabs_create_mcp/);
  for (const text of [profile.account, RECIPES.github.url, "wrong-account", "CAPTCHAs", "Never put the token"]) expect(prompt).toContain(text);
  expect(chromePrompt(RECIPES.github, { ...profile, account: "" })).not.toContain("Profile account:");
  expect(chromeStop("DONE\nSTOPPED:no-browser")).toContain("Chrome Web Store");
  expect(chromeStop("not DONE")).toBeTruthy();
  expect(chromeStop("progress\r\nDONE\r\n")).toBe("");
  expect(chromeStop("STOPPED:unexpected")).not.toContain("unexpected");
});

test("a stopped child leaves the next service free to run", async () => {
  const order: string[] = [];
  const launch = vi.fn(() => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
    child.stdin.on("finish", () => {
      child.stdout.write(order.length === 1 ? "STOPPED:wrong-account" : "DONE");
      child.emit("close", 0);
      order.push("closed");
    });
    return child;
  });
  const guide = setupGuide({
    dir: ".", command: () => "", sessions: () => ({ work: "Work" }), roots: () => [], change: vi.fn(),
    vault: { check: async () => {}, safeToStore: () => true, who: () => null, adopt: vi.fn() } as never,
    chrome: (recipe, profile, model, signal) => claudeInChrome(recipe, profile, model, signal, { file: "fake", before: [] }, launch as never),
    byHand: async (_, service, _url, _fits, _signal, automate) => {
      order.push(service);
      await automate!("Work", "");
      return { ok: true, note: "" };
    },
  });
  await guide("start", { agent: "claude-code", model: "", services: ["github", "vercel"], profiles: ["work"], way: "chrome", find: false, mail: false });
  await vi.waitFor(async () => expect((await guide("state", null)).running).toBe(false));
  expect(order).toEqual(["github", "closed", "vercel", "closed"]);
  expect((await guide("state", null)).lines.map(l => l.state)).toEqual(["failed", "done"]);
});

test("finds the Claude extension in the chosen profile, and otherwise waits for the person to add it", async () => {
  const { mkdtempSync, mkdirSync, rmSync } = await import("node:fs"), { join } = await import("node:path"), { tmpdir } = await import("node:os");
  const { browserHub, EXTENSION } = await import("../apps/desktop/electron/hubProfiles");
  const data = mkdtempSync(join(tmpdir(), "chrome-profile-")), signal = new AbortController().signal;
  try {
    // process.execPath stands for the browser: it is started with an address it cannot use and ends at once
    const hub = browserHub([], (s) => s, () => {}, () => {}, async () => true, () => [{ browser: "chrome", dir: "Profile 1", name: "Work", account: "", file: process.execPath, data }] as never);
    const ask = vi.fn();
    expect(await hub.extension("chrome-other", signal, ask, 5, 20)).toBe(false);
    expect(await hub.extension("chrome-profile-1", signal, ask, 5, 20)).toBe(false);
    expect(ask).toHaveBeenCalledOnce();
    setTimeout(() => mkdirSync(join(data, "Extensions", EXTENSION, "1.0.2_0"), { recursive: true }), 40);
    expect(await hub.extension("chrome-profile-1", signal, ask, 5, 2000)).toBe(true);
    expect(await hub.extension("chrome-profile-1", signal, ask, 5, 2000)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  } finally { rmSync(data, { recursive: true, force: true }); }
}, 30_000); // it waits for things to happen, and a busy Mac needs longer
