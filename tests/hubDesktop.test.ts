import { expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkPlan } from "@xray/engine";
import { createHub } from "../apps/desktop/electron/hub.ts";
import { browserHub } from "../apps/desktop/electron/hubProfiles.ts";
import type { Connectors } from "../apps/desktop/electron/connectors.ts";

const mocks = vi.hoisted(() => ({ readText: vi.fn(), clear: vi.fn(), confirm: vi.fn(), open: vi.fn() }));
vi.mock("../apps/desktop/node_modules/electron/index.js", () => ({
  app: {},
  dialog: { showMessageBox: mocks.confirm },
  clipboard: { readText: mocks.readText, clear: mocks.clear },
}));
vi.mock("../apps/desktop/electron/terminals.ts", () => ({ findProgram: () => null }));
vi.mock("node:child_process", async importOriginal => ({ ...await importOriginal<typeof import("node:child_process")>(), spawn: mocks.open }));

it("keeps the Hutch row, checks the lock and passes secrets only in the terminal environment", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hub-"));
  let stop: (() => Promise<unknown>) | undefined;
  try {
    let on = false;
    const safe = { on: () => on, lock: (s: string) => Buffer.from(s).toString("base64"), open: (s: string) => Buffer.from(s, "base64").toString() };
    const handlers = new Map<string, (...args: any[]) => any>();
    const hub = createHub(dir, safe, {} as Connectors, () => {}, (n, fn) => handlers.set(n, fn), checkPlan, async () => {}, false);
    stop = hub.stop;
    const call = (name: string, ...args: any[]) => handlers.get("xray:hub:" + name)!(...args);
    expect(handlers.size).toBe(21);
    expect((await call("mcpList"))[0].from).toBe("hutch");
    await expect(call("mcpRemove", "hutch")).rejects.toThrow();
    await expect(call("hutchUse", 1)).rejects.toThrow();
    await call("hutchUse", false);
    const key = "example-token-001", input = { name: "Server", kind: "http", url: "https://example.test/mcp", secrets: { Authorization: key } };
    await expect(call("mcpAdd", input)).rejects.toThrow();
    on = true;
    const rows = await call("mcpAdd", input);
    expect(rows[0].on).toBe(false);
    expect(JSON.stringify(rows)).not.toContain(key);
    expect(readFileSync(join(dir, "hub.json"), "utf8")).not.toContain(key);
    const plan = checkPlan({ folder: "test", goal: "test", lead: { agent: "codex", model: "", effort: "" }, workers: [], atOnce: 1, freedom: "ask" });
    expect(Object.values(hub.environment(plan).env)).toEqual([key]);
    await call("mcpSet", rows[1].id, false);
    expect(hub.environment(plan).env).toEqual({});
    await call("mcpAdd", { ...input, secrets: { Authorization: "Bearer " + key } });
    expect(hub.parts().bearerIds).toHaveLength(1);
    expect(Object.values(hub.environment(plan).env)).toEqual([key]);
    expect(Object.values(hub.environment({ ...plan, lead: { ...plan.lead, agent: "claude-code" } }).env)).toEqual(["Bearer " + key]);
    mocks.confirm.mockResolvedValue({ response: 1 });
    expect(await call("mcpAdd", { kind: "stdio", name: "Node", command: process.execPath, args: ["--version"] })).toHaveLength(3);
    expect(mocks.confirm.mock.calls[0][0].detail).toContain("--version");
  } finally { await stop?.(); rmSync(dir, { recursive: true, force: true }); }
});

it("ignores an in-flight clipboard read after stop and clears a fresh matched token only", async () => {
  vi.useFakeTimers();
  try {
    mocks.open.mockReturnValue({ once: vi.fn(), unref: vi.fn() });
    const capture = vi.fn(async () => true);
    const hub = browserHub([], () => "encrypted", () => {}, () => {}, capture, () => [{ browser: "safari", dir: "Default", name: "Default", account: "", file: "/usr/bin/open" }]).api;
    const id = "safari-default", key = "ghp_" + "x".repeat(36);
    await hub.profilesLink([id]);
    let finish!: (text: string) => void;
    mocks.readText.mockResolvedValueOnce("").mockReturnValueOnce(new Promise<string>(res => { finish = res; }));
    await hub.tokenMake(id, "github");
    await vi.advanceTimersByTimeAsync(1000);
    await hub.tokenStop(); finish(key);
    await vi.advanceTimersByTimeAsync(2000);
    expect(capture).not.toHaveBeenCalled();
    mocks.readText.mockResolvedValueOnce(key).mockResolvedValueOnce(key).mockResolvedValueOnce("other").mockResolvedValue("ghp_" + "y".repeat(36));
    await hub.tokenMake(id, "github");
    await vi.advanceTimersByTimeAsync(3000);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(mocks.clear).toHaveBeenCalledOnce();
    expect((await hub.profiles()).waiting?.state).toBe("saved");
  } finally { vi.useRealTimers(); }
});
