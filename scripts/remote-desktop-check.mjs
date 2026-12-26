// Opens this copy of X-RAY with an empty profile, pairs a second Chrome as the phone, and checks that the phone shows moving
// video of this screen and that the session ends without leaving a program behind. It answers X-RAY's own questions with yes.
// Run after a build: node scripts/remote-desktop-check.mjs [folder for pictures]
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), pictures = process.argv[2], port = 9667;
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), "xray-remote-")), yes = join(dir, "yes.cjs");
mkdirSync(join(dir, "data"), { recursive: true });
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
// Only this test copy answers by itself: "Allow" is the first button of X-RAY's permission question and is found by name in OpenBot's.
writeFileSync(yes, `const { dialog } = require("electron"); dialog.showMessageBox = async (...a) => { const o = a.at(-1); console.log("ASKED " + o.message); return { response: Math.max(0, (o.buttons ?? []).findIndex((b) => /^(allow|yes)/i.test(b))), checkboxChecked: false }; };`);
const programs = () => execFileSync("powershell.exe", ["-NoProfile", "-Command", "Get-Process sunshine,streamer,web-server -ErrorAction SilentlyContinue | ForEach-Object Id; exit 0"], { encoding: "utf8" }).split(/\s+/).filter(Boolean);
const before = programs();
const app = spawn(join(root, "openbot/node_modules/electron/dist/electron.exe"), ["-r", yes, join(root, "openbot"), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, XRAY_REMOTE_PORT: "47626" } });
let log = ""; for (const s of [app.stdout, app.stderr]) s.on("data", (d) => { log += d; });
let phone, failed = "";
const until = async (what, test, ms = 30000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(400)) { const v = await test().catch(() => null); if (v) return v; } throw new Error("Never happened: " + what); };
const shot = async (page, name) => { if (pictures) await page.screenshot({ path: join(pictures, name + ".png") }).catch(() => {}); };
try {
  let browser;
  const x = await until("the window", async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); // again each time: windows that open later are not always told
    const found = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface="));
    if (!found) await browser.close().catch(() => {});
    return found;
  }, 60000);
  x.setDefaultTimeout(20000);
  await wait(4000);
  await x.getByRole("button", { name: /start with free models/i }).first().click(); await wait(1500);
  for (let i = 0; i < 6 && !(await x.getByRole("button", { name: /open x-ray/i }).isVisible().catch(() => false)); i++) { await x.getByRole("button", { name: /^next$/i }).first().click(); await wait(1200); }
  await x.getByRole("button", { name: /open x-ray/i }).click();
  await x.locator(".window-rail-button").first().waitFor({ timeout: 90000 }); await wait(2500);
  await x.locator('.window-rail-button[aria-label="Phone"]').first().click(); await wait(4000);
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith("xray-app://"));
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description); };
  const inside = (expression) => { const n = ++id; ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); return Promise.race([new Promise((r) => waiting.set(n, r)), wait(20000)]); };
  // as a person does it: X-RAY takes a phone only while its own pairing window is open
  const tap = (label) => inside(`(() => { const e = [...document.querySelectorAll("button")].find((e) => ${label}.test(e.innerText) && !e.disabled); e?.click(); return !!e; })()`);
  await until("the button to pair a phone", () => tap("/connect a phone/i"));
  const link = await until("the pairing link", () => inside(`document.querySelector(".pair-link")?.textContent.trim() || null`));
  if (!/^http:\/\/[\d.]+:\d+\/phone\//.test(link)) throw new Error("No link for the phone.");
  console.log("offer ok");

  phone = await chromium.launch({ executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const page = await (await phone.newContext({ viewport: { width: 440, height: 956 }, hasTouch: true, isMobile: true })).newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  await page.goto(link); await wait(2500); await shot(page, "phone-pair");
  const device = await until("the paired phone", async () => (await inside("window.xray.remoteDevices()"))?.[0]);
  console.log("paired");
  // nobody pressed anything on the computer: the scan alone gave the phone every right
  if (!["bots", "start", "screen", "control", "dive"].every((w) => device[w] === true)) throw new Error("The phone did not get every right: " + JSON.stringify(device));
  if (/ASKED/.test(log)) throw new Error("The computer asked something while the phone connected.");
  await wait(2000); await shot(page, "phone-home");
  for (const tab of ["Bots", "Build"]) { const t = page.getByRole("tab", { name: new RegExp("^" + tab) }).first(); if (await t.isVisible().catch(() => false)) { await t.click(); await wait(1500); await shot(page, "phone-" + tab.replace(/ /g, "-").toLowerCase()); } }
  await page.getByRole("tab", { name: "More" }).click(); await wait(800); await shot(page, "phone-more");
  for (const other of ["Usage", "Accounts"]) { await page.getByRole("button", { name: new RegExp("^" + other) }).last().click(); await wait(2500); await shot(page, "phone-" + other.toLowerCase()); await page.getByRole("tab", { name: "More" }).click(); await wait(600); }
  await page.getByRole("tab", { name: "Desktop" }).click();
  const video = await until("moving video", async () => {
    for (const f of page.frames()) { const v = await f.evaluate(() => { const e = document.querySelector("video"); return e && e.videoWidth ? { width: e.videoWidth, height: e.videoHeight, frames: e.getVideoPlaybackQuality().totalVideoFrames } : null; }).catch(() => null); if (v?.frames > 20) return v; }
    return null;
  }, 60000).catch(async (e) => { await shot(page, "phone-desktop-failed"); throw e; });
  console.log("video", JSON.stringify(video)); await wait(1000); await shot(page, "phone-desktop");
  if (/ASKED/.test(log)) throw new Error("The computer asked before the remote desktop.");
  await page.setViewportSize({ width: 956, height: 440 }); await wait(2500); await shot(page, "phone-desktop-landscape");
  const wide = await page.evaluate(() => { const r = document.querySelector("iframe").getBoundingClientRect(); return { w: r.width, h: r.height, x: r.x, y: r.y }; });
  if (wide.w < 950 || wide.h < 435 || wide.x > 1 || wide.y > 1) throw new Error("The desktop does not fill the turned phone: " + JSON.stringify(wide));
  console.log("desktop says", JSON.stringify(await inside("window.xray.phoneScreen()")));
  await inside(`window.xray.remoteControl(${JSON.stringify(device.id)}, false, "screen")`); // taken away while it runs
  await until("the end of the session", async () => (await inside("window.xray.phoneScreen()"))?.phone === null, 15000);
  await until("the end of its programs", async () => !programs().some((p) => !before.includes(p)), 20000);
  await wait(500); await shot(page, "phone-desktop-ended");
  console.log("ended when the permission was taken away, nothing left running");
  if (errors.length) console.log("page messages:", [...new Set(errors)].slice(0, 8));
  if (pictures) {
    for (const [name, label] of [["home", "Home"], ["opendive", "OpenDive"], ["build", "Build"], ["accounts", "Accounts"], ["phone-page", "Phone"]]) { await x.locator(`.window-rail-button[aria-label="${label}"]`).first().click(); await wait(3000); await shot(x, name); }
  }
} catch (e) { failed = e.message.split("\n")[0]; }
await phone?.close().catch(() => {});
spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); await wait(2500);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* the temp folder is cleaned by Windows */ }
if (failed) { console.error("Failed: " + failed); console.error(log.split("\n").filter((l) => /ASKED|remote|sunshine|moonlight|error/i.test(l)).slice(-15).join("\n").slice(0, 3000)); process.exit(1); }
console.log("Remote desktop works from the phone page to the end of the session."); process.exit(0);
