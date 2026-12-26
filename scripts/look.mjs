// Opens this copy of X-RAY with an empty profile, goes through the first start and takes a picture of every page.
// Run after a build: node scripts/look.mjs <folder for pictures> [request for OpenDive]   (LOOK_APP=<another copy that is built>)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const root = process.env.LOOK_APP ?? fileURLToPath(new URL("..", import.meta.url)), [pictures, request] = process.argv.slice(2), port = 9668, dir = mkdtempSync(join(tmpdir(), "xray-look-"));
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
  // Playwright's own picture of the window draws the page inside it at a wrong size, so Windows takes it.
  const shot = async (name) => { try { execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/window-picture.ps1"), "-Id", String(app.pid), "-Out", join(pictures, name + ".png")], { windowsHide: true }); } catch (e) { console.log("no picture of", name, e.message.split("\n")[0]); } };
  await wait(6500); await shot("start-1");
  await x.getByRole("button", { name: /start with free models/i }).first().click(); await wait(3500); await shot("start-2");
  for (const step of [3, 4, 5, 6]) { await x.getByRole("button", { name: /^next$/i }).first().click(); await wait(3500); await shot("start-" + step); }
  await x.getByRole("button", { name: /open x-ray/i }).click();
  await x.locator(".window-rail-button").first().waitFor({ timeout: 90000 }); await wait(4000);
  await x.evaluate(() => document.querySelectorAll("[data-sonner-toast] [data-close-button]").forEach((b) => b.click())); await wait(700); await shot("bots"); // a shortcut that another X-RAY holds is no part of the picture
  if (process.env.LOOK_FAST) pictures && console.log("quick"); for (const page of process.env.LOOK_FAST ? [] : ["Home", "OpenDive", "Accounts", "Usage", "Phone", "Build"]) { await x.locator(`.window-rail-button[aria-label="${page}"]`).first().click(); await wait(page === "Home" ? 3500 : 1800); await shot(page.toLowerCase()); }
  if (process.env.LOOK_FAST) { await x.locator('.window-rail-button[aria-label="Home"]').first().click(); await wait(3500); }
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith("xray-app://"));
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const pageShot = async (name) => { const n = ++id, r = await new Promise((done) => { raw.set(n, done); ws.send(JSON.stringify({ id: n, method: "Page.captureScreenshot", params: {} })); }); writeFileSync(join(pictures, name + "-page.png"), Buffer.from(r.data, "base64")); }, raw = new Map(); const waiting = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); raw.get(m.id)?.(m.result); waiting.get(m.id)?.(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description); };
  const inside = (expression) => { const n = ++id; ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); return Promise.race([new Promise((r) => waiting.set(n, r)), wait(15000)]); };
  const send = (method, params) => { const n = ++id; ws.send(JSON.stringify({ id: n, method, params })); return new Promise((done) => raw.set(n, done)); };
  const wide = async (when) => console.log(when, "page", await inside("innerWidth"), "place", await x.evaluate(() => document.querySelector(".xray-frame-place").clientWidth));
  await wide("before");
  console.log("right edges:", await inside(`JSON.stringify([...document.querySelectorAll(".home-doors button, .remote-card, .center")].map((e) => Math.round(e.getBoundingClientRect().right)))`));
 const problems = [], fits = async (name) => { for (const width of [420, 760, 1149, 1690, 2329, 3600]) { await send("Emulation.setDeviceMetricsOverride", { width, height: Math.round(width * .6), deviceScaleFactor: 1, scale: Math.min(1, 1149 / width), mobile: false }); await wait(350);
   const at = JSON.parse(await inside(`JSON.stringify((() => { const v = document.querySelector(".view"); if (!v) return null; const p = getComputedStyle(v), z = +p.zoom || 1, w = v.getBoundingClientRect().width / innerWidth; return { over: v.scrollWidth - v.clientWidth, share: w, content: (v.clientWidth - parseFloat(p.paddingLeft) - parseFloat(p.paddingRight)) * z / innerWidth }; })())`));
   if (at && (at.over > 1 || at.share < .95 || at.content < .7)) problems.push(`${name} at ${width}: ${JSON.stringify(at)}`);
   if (width !== 1690) await pageShot(`${name}-${width}`); } await send("Emulation.clearDeviceMetricsOverride", {}); };
 if (process.env.LOOK_SIZES) { for (const p of ["Home", "Accounts", "Usage", "Phone", "OpenDive"]) { await x.locator(`.window-rail-button[aria-label="${p}"]`).first().click(); await wait(1500); await fits(p.toLowerCase()); }
   await inside("window.xray.opendive('accept')"); await wait(2500); await fits("opendive-on"); await inside(`[...document.querySelectorAll(".dive-card button")].find((b) => /connect a model|change/i.test(b.innerText)).click()`); await wait(1500); await fits("opendive-model");
   if (problems.length) throw new Error("Pages do not fit: " + problems.join(" | ")); console.log("every page fits at every size"); }
 await pageShot("home"); for (const p of ["Accounts", "Usage", "Phone", "Build", "OpenDive"]) { await x.locator(`.window-rail-button[aria-label="${p}"]`).first().click(); await wait(1500); await pageShot(p.toLowerCase()); } await wide("after a picture");
  console.log("page", await inside("innerWidth"), "window", await x.evaluate(() => { const r = (s) => { const e = document.querySelector(s)?.getBoundingClientRect(); return e && [e.x, e.width]; }; return JSON.stringify({ inner: innerWidth, rail: r(".window-rail"), frame: r(".xray-frame"), place: r(".xray-frame-place"), view: r("webview"), cols: getComputedStyle(document.querySelector(".xray-frame").parentElement).gridTemplateColumns }); }));
  if (!process.env.LOOK_FAST) { // the map with the made-up example
    await x.locator('.window-rail-button[aria-label="Build"]').first().click(); await wait(1200);
    const press = async (name) => { if (!await inside(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.innerText.trim().toLowerCase() === "${name}"); b?.click(); return !!b; })()`)) throw new Error(`Build has no button "${name}".`); };
    await press("try the demo"); await wait(4500); await press("fit"); await wait(1500); await shot("map");
  }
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
