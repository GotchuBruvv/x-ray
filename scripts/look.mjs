// Opens this copy of X-RAY with an empty profile, goes through the first start and takes a picture of every page.
// Run after a build: node scripts/look.mjs <folder for pictures> [request for OpenDive]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url)), [pictures, request] = process.argv.slice(2), port = 9668, dir = mkdtempSync(join(tmpdir(), "xray-look-"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(pictures, { recursive: true }); mkdirSync(join(dir, "data"), { recursive: true });
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
const app = spawn(join(root, "openbot/node_modules/electron/dist/electron.exe"), [join(root, "openbot"), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: "ignore" });
let failed = "";
try {
  let x;
  for (let i = 0; i < 60 && !x; i++) { await wait(700); const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null); x = b?.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface=")); if (!x) await b?.close().catch(() => {}); }
  if (!x) throw new Error("The window did not open.");
  x.setDefaultTimeout(20000);
  const shot = (name) => x.screenshot({ path: join(pictures, name + ".png") }).catch(() => {});
  await wait(3500); await shot("start-1");
  await x.getByRole("button", { name: /start with free models/i }).first().click(); await wait(3500); await shot("start-2");
  await x.getByRole("button", { name: /^next$/i }).first().click(); await wait(3500); await shot("start-3");
  await x.getByRole("button", { name: /open x-ray/i }).click();
  await x.locator(".window-rail-button").first().waitFor({ timeout: 90000 }); await wait(2000); await shot("bots");
  if (process.env.LOOK_FAST) pictures && console.log("quick"); for (const page of process.env.LOOK_FAST ? [] : ["Home", "OpenDive", "Accounts", "Phone", "Build"]) { await x.locator(`.window-rail-button[aria-label="${page}"]`).first().click(); await wait(page === "Home" ? 3500 : 1800); await shot(page.toLowerCase()); }
  if (process.env.LOOK_FAST) { await x.locator('.window-rail-button[aria-label="Home"]').first().click(); await wait(3500); }
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith("xray-app://"));
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const pageShot = async (name) => { const n = ++id, r = await new Promise((done) => { raw.set(n, done); ws.send(JSON.stringify({ id: n, method: "Page.captureScreenshot", params: {} })); }); writeFileSync(join(pictures, name + "-page.png"), Buffer.from(r.data, "base64")); }, raw = new Map(); const waiting = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); raw.get(m.id)?.(m.result); waiting.get(m.id)?.(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description); };
  const inside = (expression) => { const n = ++id; ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); return Promise.race([new Promise((r) => waiting.set(n, r)), wait(15000)]); };
  const wide = async (when) => console.log(when, "page", await inside("innerWidth"), "place", await x.evaluate(() => document.querySelector(".xray-frame-place").clientWidth));
  await wide("before");
  console.log("right edges:", await inside(`JSON.stringify([...document.querySelectorAll(".home-doors button, .remote-card, .center")].map((e) => Math.round(e.getBoundingClientRect().right)))`));
 await pageShot("home"); for (const p of ["Accounts", "Phone", "Build", "OpenDive"]) { await x.locator(`.window-rail-button[aria-label="${p}"]`).first().click(); await wait(1500); await pageShot(p.toLowerCase()); } await wide("after a picture");
  console.log("page", await inside("innerWidth"), "window", await x.evaluate(() => { const r = (s) => { const e = document.querySelector(s)?.getBoundingClientRect(); return e && [e.x, e.width]; }; return JSON.stringify({ inner: innerWidth, rail: r(".window-rail"), frame: r(".xray-frame"), place: r(".xray-frame-place"), view: r("webview"), cols: getComputedStyle(document.querySelector(".xray-frame").parentElement).gridTemplateColumns }); }));
  await x.locator('.window-rail-button[aria-label="More"], .window-rail-button[aria-haspopup]').first().click(); await wait(700); await shot("more"); await x.keyboard.press("Escape");
  if (request) {
    await x.locator('.window-rail-button[aria-label="OpenDive"]').first().click(); await wait(800);
    await inside("window.xray.opendive('accept')"); await wait(3500); await shot("opendive-on");
    const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`), islands = b.contexts().flatMap((c) => c.pages()).filter((p) => p.url().includes("surface=dynamic-island"));
    if (!islands.length) throw new Error("There is no island.");
    await inside(`window.xray.opendive("open", ${JSON.stringify(request)})`); await wait(1200);
    let island; for (const p of islands) if (await p.locator(".dive-island input").count()) island = p;
    if (!island) throw new Error("The island did not open.");
    await island.screenshot({ path: join(pictures, "island-ask.png") });
    await island.evaluate(() => { window.heard = []; window.xrayHost.onDive((n) => window.heard.push(JSON.stringify(n))); });
    await island.locator(".dive-island button[type=submit]").click(); await wait(250);
    await island.screenshot({ path: join(pictures, "island-work.png") });
    await island.locator(".dive-island p", { hasText: /^(Done|Stopped|Please|That)/ }).first().waitFor({ timeout: 20000 }).catch(() => {}); await wait(500);
    await island.screenshot({ path: join(pictures, "island-done.png") });
    console.log("heard:", (await island.evaluate(() => window.heard)).join("\n  "));
    console.log("island:", (await island.locator(".dive-island").innerText()).replace(/\n+/g, " | "));
  }
} catch (e) { failed = e.message.split("\n")[0]; }
spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); await wait(1500);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows cleans the temp folder */ }
if (failed) { console.error("Failed: " + failed); process.exit(1); }
process.exit(0);
