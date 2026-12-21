import { app, net, shell } from "electron";
import { readFile } from "node:fs/promises";
import { isOurs } from "./updateKey.ts";
import { autoUpdater } from "electron-updater";

const SIGNATURES = "https://github.com/GotchuBruvv/x-ray/releases/download";

export interface UpdateInfo { state: "idle" | "checking" | "current" | "available" | "downloading" | "ready" | "error"; version: string; percent: number; checkedAt: number; problem: string }

/**
 * New versions come from X-RAY's GitHub releases. Looking for one sends nothing about this computer or its recordings.
 * Nothing is downloaded or installed until the user presses the button.
 */
export class Updates {
  info: UpdateInfo = { state: "idle", version: "", percent: 0, checkedAt: 0, problem: "" };
  private timer?: ReturnType<typeof setInterval>;

  constructor(private changed: () => void) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = true; // every release so far is a test release
    autoUpdater.logger = null;
    autoUpdater.on("update-available", (u) => this.set({ state: "available", version: u.version, checkedAt: Date.now(), problem: "" }));
    autoUpdater.on("update-not-available", () => this.set({ state: "current", version: "", checkedAt: Date.now(), problem: "" }));
    autoUpdater.on("download-progress", (p) => { const percent = Math.round(p.percent); if (percent !== this.info.percent) this.set({ percent }); });
    autoUpdater.on("update-downloaded", (u) => void this.verify(u.version, u.downloadedFile));
    autoUpdater.on("error", () => { if (this.info.state !== "idle") this.set({ state: "error", problem: this.info.state === "downloading" ? "The download did not finish. Try again." : "Could not reach GitHub. Try again later." }); });
  }

  private async verify(version: string, file: string) {
    const ok = await (async () => {
      const r = await net.fetch(`${SIGNATURES}/v${version}/X-RAY-${version}-win-x64.exe.sig`);
      return r.ok && isOurs(await readFile(file), version, (await r.text()).slice(0, 500));
    })().catch(() => false);
    this.set(ok ? { state: "ready", percent: 100 } : { state: "error", version: "", problem: "That update could not be confirmed as X-RAY\u2019s own, so it was not installed. You can get it from the website instead." });
  }

  private set(x: Partial<UpdateInfo>) { this.info = { ...this.info, ...x }; this.changed(); }

  automatic(on: boolean) {
    clearInterval(this.timer);
    this.timer = undefined;
    if (!on || !app.isPackaged) return;
    setTimeout(() => { if (this.timer) void this.check(); }, 8_000).unref();
    this.timer = setInterval(() => void this.check(), 6 * 3600_000);
    this.timer.unref();
  }

  async check() {
    if (["checking", "downloading", "ready"].includes(this.info.state)) return;
    if (!app.isPackaged) return this.set({ state: "error", problem: "This copy runs from its source code, so it is updated with Git." });
    this.set({ state: "checking", problem: "" });
    await autoUpdater.checkForUpdates().catch(() => {}); // the error event says what went wrong
  }

  async download() {
    if (this.info.state !== "available" && !(this.info.state === "error" && this.info.version)) return;
    // macOS only lets an app replace itself when Apple has verified its developer, so there the user downloads it
    if (process.platform === "darwin") return void shell.openExternal(`https://github.com/GotchuBruvv/x-ray/releases/tag/v${this.info.version}`);
    this.set({ state: "downloading", percent: 0, problem: "" });
    await autoUpdater.downloadUpdate().catch(() => {});
  }

  /** Closes X-RAY, installs, and opens it again. */
  install() { if (this.info.state === "ready") autoUpdater.quitAndInstall(false, true); }
}
