#!/usr/bin/env node
// X-RAY Codex wrapper: `node xray-codex.mjs exec [codex args...] "<prompt>"`
// Runs the documented `codex exec --json` stream, forwards normalized events to the local X-RAY bridge,
// and preserves Codex's own exit code. With --json passed by the user, raw JSONL is echoed to stdout too;
// otherwise a short human-readable progress line is printed per command/file change.
// Observer only: never alters Codex behaviour beyond adding --json.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { homedir } from "node:os";

const args = process.argv.slice(2);
if (args[0] !== "exec") {
  console.error("usage: xray-codex exec [codex exec options] <prompt>\n(interactive codex sessions expose no supported event stream; only `codex exec` is wrapped)");
  process.exit(2);
}
// X-RAY passes the full path of the real program; on its own this wrapper uses the one on PATH.
let own = ["codex"];
try { const o = JSON.parse(process.env.XRAY_CODEX ?? ""); if (Array.isArray(o) && o.length && o.every((x) => typeof x === "string")) own = o; } catch {}
const userWantsJson = args.includes("--json");
const codexArgs = userWantsJson ? args : ["exec", "--json", ...args.slice(1)];
const cwdIdx = codexArgs.findIndex((a) => a === "-C" || a === "--cd");
const cwd = cwdIdx >= 0 ? codexArgs[cwdIdx + 1] : process.cwd();

function bridgeInfo() {
  const base = process.env.APPDATA ?? join(homedir(), ".config");
  for (const d of [process.env.XRAY_DATA_DIR, join(base, "@xray", "desktop", "data"), join(base, "X-RAY", "data")].filter(Boolean)) {
    try { return JSON.parse(readFileSync(join(d, "bridge.json"), "utf8")); } catch {}
  }
  return null;
}
const info = bridgeInfo();
if (!info) console.error("[xray] X-RAY is not running; codex runs normally without observation.");

// Lazy-load the parser from the X-RAY engine sources (TypeScript via Node type stripping) or the bundled copy.
let parseCodexLine, newCodexState;
try {
  const bundled = new URL("./parser.mjs", import.meta.url);
  ({ parseCodexLine, newCodexState } = await import((existsSync(bundled) ? bundled : new URL("../../packages/engine/src/adapters.ts", import.meta.url)).href));
} catch (e) {
  console.error("[xray] parser unavailable (" + e.message + "); forwarding disabled");
}
const st = newCodexState ? newCodexState(cwd) : null;
const queue = [];
let inflight = Promise.resolve();
const send = (events) => {
  if (!info || !events.length) return;
  const body = Buffer.from(JSON.stringify(events));
  inflight = inflight.then(() => new Promise((res) => {
    const req = request({ host: "127.0.0.1", port: info.port, path: "/events", method: "POST", timeout: 1000, headers: { "content-type": "application/json", "content-length": body.length, "x-xray-token": info.token } }, (r) => { r.resume(); r.on("end", res); });
    req.on("error", res); req.on("timeout", () => { req.destroy(); res(); });
    req.end(body);
  }));
};

// Never use a shell: arguments (including the prompt) are passed verbatim, no concatenation/injection.
const child = spawn(process.env.XRAY_CODEX_BIN || own[0], [...own.slice(1), ...codexArgs], { stdio: ["inherit", "pipe", "inherit"], shell: false, windowsHide: true });
child.on("error", (e) => { console.error(`[xray] could not start codex: ${e.message}`); process.exit(127); });
let buf = "";
child.stdout.setEncoding("utf8");
child.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (userWantsJson) process.stdout.write(line + "\n");
    if (!st) continue;
    const evs = parseCodexLine(line, st);
    for (const e of evs) {
      if (!userWantsJson && (e.kind.startsWith("tool") || e.kind.startsWith("file"))) process.stdout.write(`[xray] ${e.kind} ${e.resource.display} ${e.operation.detail ?? ""}\n`);
    }
    queue.push(...evs);
    if (queue.length) send(queue.splice(0));
  }
});
child.on("exit", async (code) => { if (queue.length) send(queue.splice(0)); await inflight; process.exit(code ?? 1); });
