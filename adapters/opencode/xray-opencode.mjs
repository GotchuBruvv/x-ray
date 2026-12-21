#!/usr/bin/env node
// node adapters/opencode/xray-opencode.mjs run [options] <message>
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { createInterface } from "node:readline";

function entry() {
  const bin = process.env.XRAY_OPENCODE_BIN || "opencode";
  if (/\.[cm]?js$/i.test(bin)) return [process.execPath, resolve(bin)];
  if (process.platform !== "win32") return [bin];
  if (/\.exe$/i.test(bin)) return [bin];
  const dirs = bin === "opencode" ? process.env.PATH.split(delimiter) : [dirname(bin)];
  for (const dir of dirs.filter(Boolean)) {
    // npm global and local .bin layouts. Never execute a cmd shim.
    const direct = join(dir, "opencode.exe");
    if (existsSync(direct)) return [direct];
    for (const root of [join(dir, "node_modules"), join(dir, "..")]) {
      const v2 = join(root, "@opencode", "cli", "bin", "opencode.exe"); // OpenCode 2.x
      if (existsSync(v2)) return [v2];
      const launcher = join(root, "opencode-ai", "bin", "opencode"); // OpenCode 1.x
      if (existsSync(launcher + ".exe")) return [launcher + ".exe"];
      if (existsSync(launcher)) return [process.execPath, launcher];
    }
  }
  console.error("[xray] OpenCode executable unavailable");
  process.exit(127);
}

function bridgeInfo() {
  const base = process.env.APPDATA ?? join(homedir(), ".config");
  for (const dir of [process.env.XRAY_DATA_DIR, join(base, "@xray", "desktop", "data"), join(base, "X-RAY", "data")].filter(Boolean)) {
    try {
      const info = JSON.parse(readFileSync(join(dir, "bridge.json"), "utf8"));
      if (Number.isInteger(info.port) && typeof info.token === "string") return info;
    } catch {}
  }
}

const args = process.argv.slice(2);
if (args[0] !== "run") {
  console.error("usage: xray-opencode run [options] <message>");
  process.exit(2);
}
const options = args.slice(1, args.includes("--") ? args.indexOf("--") : undefined);
function option(key) {
  const i = options.findIndex(a => a === key || a.startsWith(key + "="));
  if (i >= 0) return options[i] === key ? options[i + 1] : options[i].slice(key.length + 1);
}
const format = option("--format");
const info = bridgeInfo();
let parser;
if (info && (!format || format === "json") && !options.some(a => ["-i", "--interactive"].includes(a))) {
  try { parser = await import("../../packages/engine/src/adapters.ts"); }
  catch { console.error("[xray] parser unavailable, forwarding disabled"); }
}
if (parser && !format) args.splice(1, 0, "--format", "json");
const [file, ...prefix] = entry();
const child = spawn(file, [...prefix, ...args], { shell: false, windowsHide: true, stdio: parser ? ["inherit", "pipe", "inherit"] : "inherit" });
child.on("error", () => { console.error("[xray] could not start OpenCode"); process.exitCode = 127; });
child.on("close", code => { process.exitCode ??= code ?? 1; });

if (parser) {
  const state = parser.newOpenCodeState(resolve(option("--dir") || "."));
  let forwarding = true;
  let pending = Promise.resolve();
  if (format === "json") child.stdout.pipe(process.stdout);
  for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
    if (!format) {
      // Display the answer to the caller only. Never enqueue it for the bridge.
      try {
        const row = JSON.parse(line);
        if (row.type === "text" && typeof row.part?.text === "string") console.log(row.part.text);
        if (row.type === "error") console.error("[opencode] run failed");
      } catch {}
    }
    if (!forwarding) continue;
    const events = parser.parseOpenCodeLine(line, state);
    if (!events.length) continue;
    pending = pending.then(async () => {
      if (!forwarding) return;
      try {
        const response = await fetch("http://127.0.0.1:" + info.port + "/events", {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(1000),
          headers: { "content-type": "application/json", "x-xray-token": info.token },
          body: JSON.stringify(events),
        });
        await response.body?.cancel();
        forwarding = response.ok;
      } catch { forwarding = false; }
    });
  }
  await pending;
}
