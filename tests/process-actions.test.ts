import { existsSync } from "node:fs";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { PcMonitor, type Snapshot } from "@xray/engine";

// Needs the built helper (native/windows-monitor), and only ever touches a ping that this test starts itself.
const exe = fileURLToPath(new URL("../native/windows-monitor/bin/Release/net48/xray-monitor.exe", import.meta.url));
let ping: ChildProcess | undefined;
afterAll(() => { ping?.kill(); });

it.skipIf(process.platform !== "win32" || !existsSync(exe))("pauses, resumes and stops exactly the program it was asked to", async () => {
  ping = spawn("ping.exe", ["-n", "120", "127.0.0.1"], { stdio: "ignore", windowsHide: true });
  const pid = ping.pid!;
  const find = () => (JSON.parse(execFileSync(exe, ["once"], { encoding: "utf8", maxBuffer: 64e6 })) as Snapshot).procs.find((p) => p[0] === pid);
  const start = find()![3];
  const monitor = new PcMonitor(exe, () => {});
  expect(await monitor.act("pause", pid, start)).toBe("ok");
  expect(find()![8]).toBe(1);
  expect(await monitor.act("resume", pid, start)).toBe("ok");
  expect(find()![8]).toBe(0);
  expect(await monitor.act("slow", pid, start)).toBe("ok");
  expect(await monitor.act("stop", pid, start - 60_000)).toBe("gone"); // same number, different program
  expect(find()).toBeDefined();
  expect(await monitor.act("stop", pid, start)).toBe("ok");
  for (let i = 0; i < 20 && find(); i++) await new Promise((r) => setTimeout(r, 250)); // Windows ends it a moment later on a busy computer
  expect(find()).toBeUndefined();
}, 60_000);
