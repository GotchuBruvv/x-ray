// Opens a built X-RAY with an empty profile and uses it with the mouse, as a person would. A click only counts when the page
// under it gets it: alpha.12 was published with pages that looked right and did not react.
// Run: node scripts/smoke-app.mjs <X-RAY.exe>, or <electron.exe> <openbot folder> for a copy that is not packed
// On a Mac: <X-RAY.app>/Contents/MacOS/X-RAY. With XRAY_SHOTS=<folder> it takes a picture of every page.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const [exe, source] = process.argv.slice(2), port = 9666, dir = mkdtempSync(join(tmpdir(), "xray-smoke-")), project = join(dir, "project");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(join(dir, "data"), { recursive: true }); mkdirSync(project);
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [project], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
const app = spawn(exe, [...(source ? [source] : []), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" }), problems = [];
let said = "", ended = ""; // told when the app does not open
for (const s of [app.stdout, app.stderr]) s.on("data", (d) => { said = (said + d).slice(-4000); });
app.on("error", (e) => { ended = e.message; }); app.on("exit", (code, signal) => { ended = `it ended with ${signal ?? code}`; });
const stop = async () => { if (process.platform === "win32") spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); else try { process.kill(-app.pid, "SIGKILL"); } catch { /* it has ended */ } await wait(2000); try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* the temp folder is cleaned by Windows */ } };
try {
  let browser, x;
  for (let i = 0; i < 60 && !x; i++) {
    await wait(1000);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
    x = browser?.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface="));
    if (!x) await browser?.close().catch(() => {});
  }
  if (!x) throw new Error(`The window did not open. ${ended} ${said}`.replace(/\s*\n\s*/g, " | "));
  const shots = process.env.XRAY_SHOTS; if (shots) mkdirSync(shots, { recursive: true });
  const shot = async (name) => { if (shots) await x.screenshot({ path: join(shots, `${name.toLowerCase().replaceAll(" ", "-")}.png`) }).catch((e) => console.warn(`no picture of ${name}: ${e.message.split("\n")[0]}`)); };
  x.setDefaultTimeout(15000); x.on("pageerror", (e) => { if (!/Transition was skipped/.test(e.message)) problems.push(e.message); });
  const press = async (name) => { await x.getByRole("button", { name }).first().click(); await wait(1500); };
  await wait(4000); await shot("first start");
  await press(/start with free models/i);
  for (let i = 0; i < 5 && !(await x.getByRole("button", { name: /open x-ray/i }).isVisible().catch(() => false)); i++) await press(/^next$/i);
  await x.getByRole("button", { name: /open x-ray/i }).click();
  await x.locator(".window-rail-button").first().waitFor({ timeout: 120000 }); await wait(3000);

  await x.locator('.window-rail-button[aria-label="Home"]').first().click(); await wait(5000); // the frame of X-RAY's pages opens with the first of them
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith("xray-app://"));
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value); };
  const inside = (expression) => { const n = ++id; ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true } })); return Promise.race([new Promise((r) => waiting.set(n, r)), wait(10000)]); };
  const open = async (page) => { await x.locator(`.window-rail-button[aria-label="${page}"]`).first().click(); await wait(1500); };
  const check = async (page) => {
    const at = await inside(`(() => { const e = [...document.querySelectorAll("button")].find((e) => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 10 && r.top >= 0 && r.bottom < innerHeight && !e.disabled; }); if (!e) return null; const r = e.getBoundingClientRect(); window.__hit = false; addEventListener("pointerdown", (v) => { window.__hit = e.contains(v.target); }, { once: true, capture: true }); addEventListener("click", (v) => { v.preventDefault(); v.stopImmediatePropagation(); }, { once: true, capture: true }); return { x: r.x + r.width / 2, y: r.y + r.height / 2, name: e.innerText }; })()`);
    if (!at) return problems.push(`${page}: no button to press`);
    const frame = await x.locator("webview").boundingBox();
    await x.mouse.click(frame.x + at.x, frame.y + at.y); await wait(400);
    if (await inside("window.__hit") !== true) problems.push(`${page}: "${at.name}" did not get the click (the page was ${await inside("`${document.visibilityState}, ${document.hasFocus() ? 'in front' : 'not in front'}`")})`); else console.log(`  ${page}: ok`);
  };
  // Clicks of a test go straight to the page. Those of a person go through Windows, which keeps every one on a place to drag the
  // window by: alpha.18 had such places left over above "Visual map" and "IDE mode". So Windows is asked about each button.
  const reach = async (page) => {
    if (process.platform !== "win32") return;
    const frame = await x.locator("webview").boundingBox(), l = JSON.parse(await inside(`JSON.stringify([...document.querySelectorAll("button, select, input, a")].map((e) => { const r = e.getBoundingClientRect(); return [(e.innerText || e.getAttribute("aria-label") || e.tagName).replace(/[^\\w ]/g, "").slice(0, 30), r.x + r.width / 2, r.y + r.height / 2, r.width]; }).filter(([, a, b, w]) => w > 8 && b > 0 && b < Math.min(innerHeight, 400) && a > 0 && a < innerWidth).slice(0, 40).map(([n, a, b]) => [n, a, b]))`));
    if (!l.length) return;
    const said = execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", fileURLToPath(new URL("./window-hit.ps1", import.meta.url)), "-Id", String(app.pid), "-Points", l.map(([n, a, b]) => `${n},${a + frame.x},${b + frame.y}`).join(";")], { windowsHide: true }).toString().trim();
    for (const line of said.split(/\r?\n/)) if (line && !line.endsWith("| 1")) problems.push(`${page}: Windows keeps the click on ${line}`);
  };
  // The whole strip at the top moves the window. In alpha.26 a chat behind a page took most of it away, so something is put in its way here.
  const strip = async (page) => {
    if (process.platform !== "win32") return;
    const free = await x.evaluate(() => { document.getElementById("smoke-in-the-way") ?? document.body.append(Object.assign(document.createElement("div"), { id: "smoke-in-the-way", style: "position:absolute;left:30%;top:0;width:40%;height:30px;pointer-events:none;-webkit-app-region:no-drag" })); return navigator.windowControlsOverlay?.getTitlebarAreaRect().width || innerWidth - 150; });
    await wait(700);
    const own = await x.evaluate(() => { const r = document.querySelector(".xray-own-window").getBoundingClientRect(); return { left: r.left, right: r.right }; });
    const at = [...Array.from({ length: 24 }, (_, i) => 12 + i * (free - 24) / 23).filter((a) => a < own.left || a > own.right), own.left - 6].flatMap((a) => [14, 30].map((b) => `${Math.round(a)}/${b},${a},${b}`));
    at.push(`own window,${(own.left + own.right) / 2},18`); // the one button in the strip
    const said = execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", fileURLToPath(new URL("./window-hit.ps1", import.meta.url)), "-Id", String(app.pid), "-Points", at.join(";")], { windowsHide: true }).toString().trim().split(/\r?\n/);
    if (!said.pop()?.endsWith("| 1")) problems.push(`${page}: Windows does not give the click to the button for a window of its own`); at.pop();
    const stuck = said.filter((l) => !l.endsWith("| 2")); if (said.length !== at.length || stuck.length) problems.push(`${page}: the title bar does not move the window at ${stuck.join(", ") || "any place"}`); else console.log(`  ${page}: the title bar moves the window everywhere`);
  };
  const more = async (name) => { await x.locator('.window-rail-button[aria-label="More"], .window-rail-button[aria-haspopup]').first().click(); await wait(600); await x.getByRole("menuitem", { name }).first().click(); await wait(1500); };
  for (const page of ["Home", "OpenDive", "Build", "Accounts", "Usage", "Phone"]) {
    await open(page); await shot(page);
    if (page === "OpenDive" && process.platform !== "win32") { if (!/works in the X-RAY app on Windows/.test(await inside("document.body.innerText"))) problems.push("OpenDive: does not say that it is for Windows"); continue; }
    await check(page); await reach(page);
  }
  for (const page of ["Build", "Agents"]) { await open(page); await strip(page); }
  // what fills the whole window has buttons at its top and must begin below the strip
  if (process.platform === "win32") for (const name of await x.evaluate(() => ["ui-dialog-content image-lightbox", "remote-desktop-workspace", "browser-full-view", "wrapped-dialog", "chat-visual-box", "media-generation-player"].filter((c) => { const e = document.createElement("div"); e.className = c; const pop = /visual|player/.test(c); if (pop) e.popover = "manual"; document.body.append(e); if (pop) e.showPopover(); const bad = e.offsetTop < 30 || Math.abs(e.offsetTop + e.offsetHeight - innerHeight) > 1; /* not the rectangle, which moves while a dialog opens */ e.remove(); return bad; }))) problems.push(`${name} lies under the title bar`);
  await more("Agents map"); await shot("agents map"); await check("Agents map");
  await more("Schedule"); await x.getByRole("button", { name: "Schedule a build" }).click(); await wait(1500); await check("Schedule a build");
} catch (e) { problems.push(e.message.split("\n")[0]); }
await stop();
if (problems.length) { console.error("The app does not work:\n- " + [...new Set(problems)].join("\n- ")); process.exit(1); }
console.log("The app opens and every page of X-RAY gets the mouse."); process.exit(0);
