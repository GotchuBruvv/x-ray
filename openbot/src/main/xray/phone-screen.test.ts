import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import type { ScreenReply } from "../../../../packages/remote/src/screen";
import { RemoteScreenGateway, remoteControlDeclined } from "../remote-screen-gateway";
import { RemoteWorkflowError } from "../remote-service-effects";
import { createPhoneScreen } from "./phone-screen";

const root = "D:/GotchuBruvv/openbot/build/remote-desktop-runtime/win32/x64";
const runtimePaths = {
  sunshine: join(root, "sunshine.exe"),
  moonlightStreamer: join(root, "streamer.exe"),
  moonlightWebServer: join(root, "web-server.exe"),
};
const phone = { id: "device", name: "My phone", link: "connection" };
const id = () => randomBytes(16).toString("base64url");
function setup(runtimeStateDirectory: string, approve: boolean) {
  const confirmSession = vi.fn((_member: string) => approve ? Effect.void :
    Effect.fail(new RemoteWorkflowError({ cause: remoteControlDeclined() })));
  // Sunshine creates a config directory beside its executable on Windows.
  const paths = { ...runtimePaths };
  if (approve) {
    paths.sunshine = join(runtimeStateDirectory, "sunshine.exe");
    cpSync(runtimePaths.sunshine, paths.sunshine);
    cpSync(join(root, "assets"), join(runtimeStateDirectory, "assets"), { recursive: true });
  }
  const gateway = new RemoteScreenGateway({
    platform: "win32", unattended: false, runtimePaths: paths, runtimeStateDirectory, confirmSession,
    getRuntimeCredentials: () => Effect.succeed({ username: "openbot", password: randomBytes(32).toString("base64url") }),
    getIceServers: () => Effect.succeed([]),
    getDisplays: () => [{ id: "1", primary: true, width: 1920, height: 1080, label: "Display" }],
  });
  const bridge = createPhoneScreen(gateway);
  const replies: ScreenReply[] = [];
  const reply = async (message: ScreenReply) => { replies.push(message); };
  bridge.handle(phone, { t: "screen", do: "start", id: id() }, reply);
  return { gateway, bridge, replies, reply, confirmSession };
}

it("asks for the phone by default and releases the listener on refusal", async () => {
  const { bridge, replies, gateway, confirmSession } = setup("", false);
  try {
    expect(bridge.name("xray-phone:device")).toBe(phone.name);
    await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ state: "failed", code: "declined" }));
    expect(replies[0]).toMatchObject({ state: "asking" });
    expect(confirmSession).toHaveBeenCalledWith("xray-phone:device");
    expect(bridge.status().phone).toBeNull();
    expect(gateway.list()).toHaveLength(0);
  } finally { await Effect.runPromise(gateway.stop()); }
});

function processes() {
  const result = execFileSync("powershell.exe", ["-NoProfile", "-Command",
    "Get-Process -Name sunshine,streamer,web-server -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id; exit 0"],
    { encoding: "utf8", windowsHide: true });
  return result.trim().split(/\s+/).filter(Boolean);
}

it.skipIf(process.platform !== "win32" || !Object.values(runtimePaths).every(p => existsSync(p)))(
  "serves the real viewer and receives Moonlight signalling", async () => {
    const before = processes();
    const dir = mkdtempSync(join(tmpdir(), "xray-screen-"));
    const { bridge, replies, gateway, reply, confirmSession } = setup(dir, true);
    try {
      await vi.waitFor(() => expect(replies.some(r => r.is === "state" && ["ready", "failed"].includes(r.state))).toBe(true),
        { timeout: 90000 });
      expect(confirmSession).toHaveBeenCalledWith("xray-phone:device");
      expect(replies.at(-1)).toMatchObject({ state: "ready" });
      let viewer = "";
      for (const path of ["viewer", "moonlight/stream.html", "moonlight/stream.js", "moonlight/api/role"]) {
        const key = id();
        bridge.handle(phone, { t: "screen", do: "get", path, id: key }, reply);
        await vi.waitFor(() => expect(replies.some(r => r.is === "file" && r.id === key && r.last)).toBe(true), { timeout: 10000 });
        let parts = 0, size = 0;
        for (const r of replies) if (r.is === "file" && r.id === key) {
          expect(r.status).toBe(200);
          expect(r.part).toBe(parts++);
          const bytes = Buffer.byteLength(r.data, "base64");
          expect(bytes).toBeLessThanOrEqual(98304);
          if (path === "viewer") viewer += Buffer.from(r.data, "base64").toString();
          size += bytes;
        }
        expect(size).toBeGreaterThan(0);
        console.log(path, size, "bytes");
      }
      const session = gateway.list()[0];
      if (!session) throw Error("Missing session");
      const update = id();
      const data = Buffer.from(JSON.stringify({ source: "openbot-moonlight", type: "viewer-state",
        sessionId: session.id, state: "connecting" })).toString("base64");
      bridge.handle(phone, { t: "screen", do: "post", id: update, path: "viewer-state", type: "application/json", data }, reply);
      await vi.waitFor(() => expect(replies.some(r => r.is === "file" && r.id === update && r.status === 204)).toBe(true));
      bridge.handle(phone, { t: "screen", do: "open" }, reply);
      await vi.waitFor(() => expect(replies.some(r => r.is === "open")).toBe(true));
      const target = /hostId=(\d+)&appId=(\d+)/.exec(viewer);
      if (!target) throw Error("Viewer did not specify a stream");
      bridge.handle(phone, { t: "screen", do: "text", data: JSON.stringify({
        Init: { host_id: Number(target[1]), app_id: Number(target[2]), video_frame_queue_size: 3, audio_sample_queue_size: 20 },
      }) }, reply);
      await vi.waitFor(() => expect(replies.some(r => r.is === "text" || r.is === "bytes")).toBe(true), { timeout: 15000 });
      expect(replies.some(r => r.is === "text" && r.data.includes("FatalDescription"))).toBe(false);
      console.log("Received first signalling message");
      await bridge.control("stop");
      expect(gateway.list()).toHaveLength(0);
      await expect(fetch(session.viewerUrl)).rejects.toThrow();
    } finally {
      await bridge.control("stop");
      await Effect.runPromise(gateway.stop());
      expect(gateway.list()).toHaveLength(0);
      await vi.waitFor(() => expect(processes().filter(pid => !before.includes(pid))).toEqual([]), { timeout: 10000 });
      console.log("No new runtime processes left");
      rmSync(dir, { recursive: true, force: true });
    }
  }, 160000);
