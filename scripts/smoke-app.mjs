// Opens a built X-RAY with an empty profile and uses it with the mouse, as a person would. A click only counts when the page
// under it gets it: alpha.12 was published with pages that looked right and did not react.
// Run: node scripts/smoke-app.mjs <X-RAY.exe>
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const exe = process.argv[2], port = 9666, dir = mkdtempSync(join(tmpdir(), "xray-smoke-")), project = join(dir, "project");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(join(dir, "data"), { recursive: true }); mkdirSync(project);
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [project], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
const app = spawn(exe, [`--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: "ignore" }), problems = [];
const stop = async () => { spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); await wait(2000); try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* the temp folder is cleaned by Windows */ } };
try {
  let browser, x;
  for (let i = 0; i < 60 && !x; i++) {
    await wait(1000);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
    x = browser?.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("app/index.html") && !p.url().includes("surface="));
    if (!x) await browser?.close().catch(() => {});
  }
  if (!x) throw new Error("The window did not open.");
  x.setDefaultTimeout(15000); x.on("pageerror", (e) => { if (!/Transition was skipped/.test(e.message)) problems.push(e.message); });
  const press = async (name) => { await x.getByRole("button", { name }).first().click(); await wait(1500); };
  await wait(4000);
  const next = x.getByRole("button", { name: /^(continue|next)$/i }).first();
  if (await next.isVisible().catch(() => false)) { await next.click(); await wait(1000); }
  await press(/continue without/i); await press(/use free models/i);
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
    if (await inside("window.__hit") !== true) problems.push(`${page}: "${at.name}" did not get the click`); else console.log(`  ${page}: ok`);
  };
  for (const page of ["Home", "Build", "Usage", "Whole PC"]) { await open(page); await check(page); }
  await open("Connectors");
  for (const name of ["Accounts", "Automatic setup", "Browser profiles", "Browser automation"]) { await open("Connectors"); await x.locator(".marketplace-nav-item", { hasText: name }).first().click(); await wait(1500); await check(name); }
  await open("Schedule"); await x.getByRole("button", { name: "Schedule a build" }).click(); await wait(1500); await check("Schedule a build");
} catch (e) { problems.push(e.message.split("\n")[0]); }
await stop();
if (problems.length) { console.error("The app does not work:\n- " + [...new Set(problems)].join("\n- ")); process.exit(1); }
console.log("The app opens and every page of X-RAY gets the mouse."); process.exit(0);
