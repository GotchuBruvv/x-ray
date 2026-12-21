import { expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { EmbeddedXray } from "../apps/desktop/electron/embed";

const desktop = resolve(import.meta.dirname, "../apps/desktop");
const bundle = join(desktop, "dist-electron/embed.cjs");

function guest() {
  return Object.assign(new EventEmitter(), {
    mainFrame: {}, send: vi.fn(), isDestroyed: () => false, setWindowOpenHandler: vi.fn(),
  });
}

it("loads the embed bundle lazily and keeps IPC and page changes on the bound main frame", async () => {
  execFileSync(process.execPath, ["scripts/build-main.mjs"], { cwd: desktop, stdio: "pipe" });
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>();
  const electron = {
    app: { isPackaged: true, getVersion: () => "1" },
    ipcMain: {
      handle: (name: string, fn: Parameters<typeof handlers.set>[1]) => handlers.set(name, fn),
      removeHandler: (name: string) => handlers.delete(name),
    },
    shell: { openExternal: vi.fn() },
    safeStorage: { isEncryptionAvailable: () => false },
  };
  const load = createRequire(bundle);
  const requireMock = vi.fn((id: string) => id === "electron" ? electron : load(id));
  const mod = { exports: {} as typeof import("../apps/desktop/electron/embed") };
  // Evaluate the exact CommonJS output without patching Node's loader for other tests.
  new Function("module", "exports", "require", "__dirname", "__filename", readFileSync(bundle, "utf8"))(
    mod, mod.exports, requireMock, dirname(bundle), bundle);
  expect(requireMock).not.toHaveBeenCalled();
  const dataDir = mkdtempSync(join(dirname(bundle), "test-data-"));
  const onNavigate = vi.fn();
  let xray: EmbeddedXray | undefined;
  try {
    xray = await mod.exports.startXray({ parent: () => null, dataDir, resources: null, onNavigate });
    expect(xray.preload).toBe(join(dirname(bundle), "preload.cjs"));
    expect(fileURLToPath(xray.url)).toBe(join(desktop, "dist/index.html"));
    expect(new URL(xray.url).search).toBe("?embed=1");
    expect([...handlers.keys()].every(name => name.startsWith("xray:"))).toBe(true);
    expect(handlers.has("xray:setStartup")).toBe(false);
    const first = guest(), next = guest();
    const bind = (wc: typeof first) => xray!.bind(wc as unknown as Parameters<EmbeddedXray["bind"]>[0]);
    const navigate = (sender: typeof first, senderFrame: object | null = sender.mainFrame) =>
      handlers.get("xray:hostPage")!({ sender, senderFrame }, "schedule");
    xray.openPage("accounts");
    bind(first);
    expect(first.send).toHaveBeenCalledWith("xray:page", "accounts");
    await expect(navigate(next)).rejects.toThrow("sender");
    await expect(navigate(first, {})).rejects.toThrow("frame");
    await expect(navigate(first, null)).rejects.toThrow("frame");
    expect(onNavigate).not.toHaveBeenCalled();
    await navigate(first);
    expect(onNavigate).toHaveBeenCalledWith("schedule");
    xray.openPage("build");
    bind(next);
    bind(next);
    next.send.mockClear();
    next.emit("did-finish-load");
    expect(next.send).toHaveBeenCalledExactlyOnceWith("xray:page", "build");
    await expect(navigate(first)).rejects.toThrow("sender");
    for (const event of ["will-navigate", "will-redirect", "will-attach-webview"]) {
      const preventDefault = vi.fn();
      next.emit(event, { preventDefault });
      expect(preventDefault).toHaveBeenCalledOnce();
    }
    const open = next.setWindowOpenHandler.mock.calls[0][0];
    expect(open({ url: "file:///private" })).toEqual({ action: "deny" });
    expect(open({ url: "https://example.org/" })).toEqual({ action: "deny" });
    expect(electron.shell.openExternal).toHaveBeenCalledExactlyOnceWith("https://example.org/");
    expect(await xray.canClose()).toBe(true);
    await Promise.all([xray.stop(), xray.stop()]);
    expect(handlers.size).toBe(0);
  } finally {
    await xray?.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
}, 60000);
