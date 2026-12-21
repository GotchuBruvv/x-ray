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
  ].filter(Boolean);
  for (const d of dirs) {
    try { return JSON.parse(readFileSync(join(d, "bridge.json"), "utf8")); } catch {}
  }
  return null;
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { input += c; if (input.length > 32 * 1024 * 1024) done(); });
process.stdin.on("end", () => {
  const info = bridgeInfo();
  if (!info || !info.port || !info.token) return done();
  // Forward only what X-RAY uses. Page text, command output and file contents never leave this process.
  let p;
  try { p = JSON.parse(input || "{}"); } catch { return done(); }
  const r = p.tool_response;
  if (r && typeof r === "object") p.tool_response = { is_error: r.is_error, success: r.success, error: r.error ? "error" : undefined, results: p.tool_name === "WebSearch" ? r.results : undefined };
  else delete p.tool_response;
  if (typeof p.prompt === "string") p.prompt = "x".repeat(p.prompt.length); // only the length is recorded
  delete p.last_assistant_message;
  const body = Buffer.from(JSON.stringify(p));
  const req = request({ host: "127.0.0.1", port: info.port, path: "/claude-hook", method: "POST", timeout: 800, headers: { "content-type": "application/json", "content-length": body.length, "x-xray-token": info.token } }, (res) => { res.resume(); res.on("end", done); });
  req.on("error", done);
  req.on("timeout", () => { req.destroy(); done(); });
  req.end(body);
});
process.stdin.on("error", done);
