import { EventEmitter } from "node:events";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { UpdateService } from "../update-service";

vi.mock("electron", () => ({ net: { fetch: vi.fn() }, app: { getPath: () => "" } }));

const FILE = "X-RAY-2.0.0-win-x64.exe";

class FakeUpdater extends EventEmitter {
  allowPrerelease = false;
  autoDownload = false;
  autoInstallOnAppQuit = false;
  installs = 0;
  checkForUpdates = async () => ({
    isUpdateAvailable: true,
    updateInfo: { version: "2.0.0" },
    cancellationToken: { cancelled: false, cancel: () => undefined },
  });
  downloadUpdate = async () => {
    this.emit("update-downloaded", { version: "2.0.0", downloadedFile: FILE });
    return [FILE];
  };
  quitAndInstall = () => {
    this.installs += 1;
  };
}

async function downloaded(check: () => Promise<string | null>, mayInstall = async () => true) {
  const updater = new FakeUpdater();
  const beforeInstall = vi.fn(async () => undefined);
  const service = new UpdateService(updater, {
    currentVersion: "1.0.0",
    enabled: true,
    autoDownload: false,
    platform: "win32",
    beforeInstall,
    checkSignature: check,
    mayInstall,
  });
  service.start(false);
  await Effect.runPromise(service.checkForUpdates());
  await Effect.runPromise(service.downloadUpdate());
  await vi.waitFor(() => expect(service.getStatus().phase).not.toBe("downloading"));
  const install = () =>
    Effect.runPromise(service.installUpdate()).then(
      () => true,
      () => false,
    );
  return { updater, service, beforeInstall, install };
}

it("installs an update with X-RAY's signature", async () => {
  const { updater, service, install } = await downloaded(async () => null);
  expect(service.getStatus().phase).toBe("ready");
  expect(await install()).toBe(true);
  expect(updater.installs).toBe(1);
});

it.each([
  ["a wrong signature", async () => "This update is not signed by X-RAY."],
  ["a check that fails", async () => Promise.reject(new Error("offline"))],
])("never installs after %s", async (_name, check) => {
  const { updater, service, install } = await downloaded(check);
  expect(service.getStatus()).toMatchObject({ phase: "error", errorCode: "download_failed" });
  expect(await install()).toBe(false);
  expect(updater.installs).toBe(0);
});

it("keeps the update ready and prepares nothing while a build runs", async () => {
  const { updater, service, beforeInstall, install } = await downloaded(
    async () => null,
    async () => false,
  );
  expect(await install()).toBe(false);
  expect(beforeInstall).not.toHaveBeenCalled();
  expect(updater.installs).toBe(0);
  expect(service.getStatus().phase).toBe("ready");
});
