// A whole conversation of OpenDive with a real model, on a page of our own that covers the screen: the model gets to see nothing else.
// Run: node scripts/dive-live.mjs <deskdive.exe> [claude-code|codex|opencode] [model] [effort]     Do not touch the mouse meanwhile (under a minute).
import { execFileSync, spawn } from "node:child_process"; import { mkdtempSync, rmSync, writeFileSync } from "node:fs"; import { createRequire } from "node:module"; import { tmpdir } from "node:os"; import { join, resolve } from "node:path"; import { createInterface } from "node:readline";
const root = resolve(import.meta.dirname, ".."), [exe, app = "claude-code", model = "", effort = "low"] = process.argv.slice(2);
const { chromium } = createRequire(join(root, "apps/extension/package.json"))("playwright-core");
const dir = mkdtempSync(join(tmpdir(), "dive-live-"));
await createRequire(join(root, "apps/desktop/package.json"))("esbuild").build({ stdin: { contents: 'export { openDriver } from "./electron/diveDriver.ts"; export { findProgram } from "./electron/terminals.ts";', resolveDir: join(root, "apps/desktop") }, bundle: true, platform: "node", format: "cjs", external: ["node-pty", "electron"], outfile: join(dir, "driver.cjs"), logLevel: "error" });
const { openDriver, findProgram } = createRequire(import.meta.url)(join(dir, "driver.cjs"));
const cfg = join(dir, "deskdive.toml"), wait = (ms) => new Promise((r) => setTimeout(r, ms)), t0 = performance.now(), log = (...a) => console.log(`${((performance.now() - t0) / 1000).toFixed(1)}s`, ...a);
writeFileSync(cfg, 'version = 1\n[ui]\nhud_style = "tray-only"\nlocale = "en"\n[control]\npacing = "fast"\n'); let failed = "", engine, driver;
const ps = (...a) => { try { return execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/window-front.ps1"), ...a], { windowsHide: true }).toString().trim(); } catch { return "busy"; } };
if (ps() !== "idle") { console.error("Somebody is using the computer. Try again later."); process.exit(2); }
const browser = await chromium.launch({ channel: "chrome", headless: false, args: ["--start-fullscreen", "--kiosk", "--no-first-run"], ignoreDefaultArgs: ["--enable-automation"] });
try {
  const page = await (await browser.newContext({ viewport: null })).newPage();
  await page.setContent(`<title>OpenDive test page</title><body style="margin:0;height:100vh;background:#fff;font:28px sans-serif;display:grid;place-content:center;gap:40px"><p>OpenDive test page</p><button onclick="add('red')" style="font:inherit;padding:30px 80px;background:#e33;color:#fff">Red</button><button onclick="add('blue')" style="font:inherit;padding:30px 80px;background:#33e;color:#fff">Blue</button><input aria-label="Name" placeholder="Name" oninput="last('name:'+value)" style="font:inherit;padding:20px"><p id=o></p><script>window.did=[];const show=()=>o.textContent=did.join(', ');function add(x){did.push(x);show()}function last(x){if((did.at(-1)||'').startsWith('name:'))did.pop();did.push(x);show()}</script>`);
  await page.bringToFront(); await wait(900); log("cover in front:", ps("-Title", "OpenDive test page")); await wait(500);
  const env = { ...process.env, OPENDIVE_HOME: dir, OPENDIVE_ISLAND: "1" };
  engine = spawn(exe, ["--config", cfg, "daemon", "run"], { env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  let ready; const up = new Promise((r) => { ready = r; }); createInterface({ input: engine.stdout }).on("line", (l) => { if (l.includes('"ready"') && l.includes('"ev"')) ready(); if (!l.includes('"step') ) log("engine", l.slice(0, 160)); }); await Promise.race([up, wait(15000)]);
  // nothing goes to a model unless our own page is what stands in front, on the only screen
  const mcp = spawn(exe, ["--config", cfg, "mcp"], { env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true }); const seen = await new Promise((r) => { createInterface({ input: mcp.stdout }).on("line", (l) => { const m = JSON.parse(l); if (m.id === 2) r(JSON.parse(m.result.content[0].text)); }); for (const [id, method, params] of [[1, "initialize", {}], [2, "tools/call", { name: "desktop_observe", arguments: {} }]]) mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); setTimeout(() => r({}), 8000); }); mcp.kill();
  log("in front:", seen.active_window?.title, "| screens:", seen.monitors?.length);
  if (!/OpenDive test page/.test(seen.active_window?.title ?? "") || seen.monitors?.length !== 1) throw new Error("The test page does not cover the only screen, so no model is asked.");
  let over; const turns = []; driver = openDriver({ app, program: findProgram({ "claude-code": "claude", codex: "codex", opencode: "opencode" }[app]), model, effort, dir: join(dir, "work"), tools: { command: exe, args: ["--config", cfg, "mcp"], env: { OPENDIVE_HOME: dir } }, tell: (n) => { if (n.is !== "text") log(n.is, n.text ?? n.note ?? n.ok); if (n.is === "done" || n.is === "gone") { turns.push(n); over?.(n); } } });
  const turn = (ms) => Promise.race([new Promise((r) => { over = r; }), wait(ms).then(() => null)]), did = () => page.evaluate(() => window.did.join());
  log("say 1"); let t = performance.now(); driver.say("Click the red button on this page."); while (!(await did()).includes("red") && performance.now() - t < 45000 && !turns.length) await wait(100);
  log("red after", Math.round(performance.now() - t), "ms; now a change while it works"); driver.say("Also type hello into the name field."); await turn(45000); if (!(await did()).includes("name:hello")) await turn(20000);
  log("page:", await did()); t = performance.now(); log("say 3 (same conversation)"); driver.say("Now the other button."); await turn(40000); log("page:", await did(), "after", Math.round(performance.now() - t), "ms");
  if (!/red.*name:hello.*blue/.test(await did())) failed = "It did not do all three";
} catch (e) { failed = e.message.split("\n")[0]; }
driver?.stop(); engine?.stdin.end(); await wait(700); await browser.close().catch(() => {}); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* the temp folder */ }
if (failed) { console.error("Failed: " + failed); process.exit(1); } console.log("The conversation worked."); process.exit(0);
