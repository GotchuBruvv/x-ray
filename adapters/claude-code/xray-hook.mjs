#!/usr/bin/env node
// X-RAY Claude Code hook (observer only). Installed via X-RAY → Integrations → Preview setup.
// - Reads the documented hook JSON from stdin and forwards it to the local X-RAY bridge (127.0.0.1 only).
// - FAILS OPEN: never blocks, approves or denies anything; always exits 0 with no stdout.
// - No remote calls. Short timeout. If X-RAY is not running, does nothing.
// Marker used by the installer to find/remove this hook: xray-hook
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { homedir } from "node:os";

const done = () => process.exit(0);
setTimeout(done, 1500).unref();

function bridgeInfo() {
  const dirs = [
    process.env.XRAY_DATA_DIR,
    join(process.env.APPDATA ?? join(homedir(), ".config"), "@xray", "desktop", "data"),
    join(process.env.APPDATA ?? join(homedir(), ".config"), "X-RAY", "data"),
    join(process.env.APPDATA ?? join(homedir(), ".config"), "xray-ai"),
  ].filter(Boolean);
  for (const d of dirs) {
    try { return JSON.parse(readFileSync(join(d, "bridge.json"), "utf8")); } catch {}
  }
  return null;
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { input += c; if (input.length > 512 * 1024) done(); });
process.stdin.on("end", () => {
  const info = bridgeInfo();
  if (!info || !info.port || !info.token) return done();
  const body = Buffer.from(input || "{}");
  const req = request({ host: "127.0.0.1", port: info.port, path: "/claude-hook", method: "POST", timeout: 800, headers: { "content-type": "application/json", "content-length": body.length, "x-xray-token": info.token } }, (res) => { res.resume(); res.on("end", done); });
  req.on("error", done);
  req.on("timeout", () => { req.destroy(); done(); });
  req.end(body);
});
process.stdin.on("error", done);
