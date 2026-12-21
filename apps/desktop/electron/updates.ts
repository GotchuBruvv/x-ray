import { app } from "electron";
import { autoUpdater } from "electron-updater";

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
    autoUpdater.on("update-downloaded", () => this.set({ state: "ready", percent: 100 }));
    autoUpdater.on("error", () => { if (this.info.state !== "idle") this.set({ state: "error", problem: this.info.state === "downloading" ? "The download did not finish. Try again." : "Could not reach GitHub. Try again later." }); });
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
    this.set({ state: "downloading", percent: 0, problem: "" });
    await autoUpdater.downloadUpdate().catch(() => {});
  }

  /** Closes X-RAY, installs, and opens it again. */
  install() { if (this.info.state === "ready") autoUpdater.quitAndInstall(false, true); }
}
