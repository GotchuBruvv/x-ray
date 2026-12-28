// The Dashboard inside the real app: opens a copy with an empty profile and a small made-up project, and looks whether the films show their pictures.
// Run after a build: node scripts/dashboard-check.mjs <folder for pictures> <a picture to use as thumbnail>
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url)), [pictures, thumbnail] = process.argv.slice(2), port = 9671, dir = mkdtempSync(join(tmpdir(), "xray-dash-")), project = join(dir, "projects", "shop"), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(pictures, { recursive: true }); mkdirSync(join(dir, "data"), { recursive: true });
for (const name of ["one", "two"]) { const film = join(project, "videos", "shorts", name); mkdirSync(film, { recursive: true }); writeFileSync(join(film, "cut.mp4"), "x"); if (name === "one") copyFileSync(thumbnail, join(film, "thumbnail-A.jpg")); }
writeFileSync(join(project, "package.json"), "{}"); execFileSync("git", ["init", "-q", project]);
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [project], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
const app = spawn(join(root, "openbot/node_modules/electron/dist/electron.exe"), [join(root, "openbot"), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: "ignore", cwd: join(root, "openbot") });
let failed = "";
try {
  let x; for (let i = 0; i < 60 && !x; i++) { await wait(500); const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 8000 }).catch(() => null); x = b?.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface=")); if (!x) await b?.close().catch(() => {}); }
  if (!x) throw new Error("The window did not open.");
  x.setDefaultTimeout(20000); await x.getByRole("button", { name: /start with free models/i }).first().click();
  for (let i = 0; i < 9; i++) { await wait(900); const n = x.getByRole("button", { name: /^next$/i }).first(); if (await n.count()) await n.click(); else break; }
  await x.getByRole("button", { name: /open x-ray/i }).click(); await x.locator(".window-rail-button").first().waitFor({ timeout: 60000 }); await wait(800);
  await x.locator('.window-rail-button[aria-label="Build"]').first().click(); await wait(2000);
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith("xray-app://")), ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const asked = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); asked.get(m.id)?.(m.result); };
  const send = (method, params) => { const n = ++id; ws.send(JSON.stringify({ id: n, method, params })); return Promise.race([new Promise((r) => asked.set(n, r)), wait(15000)]); };
  const inside = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }))?.result?.value;
  const picture = (file) => inside(`window.xray.filmPicture(${JSON.stringify(project)}, ${JSON.stringify(file)}).then((x) => x.slice(0, 23) + " " + x.length, (e) => "refused: " + e.message)`);
  const good = await picture("videos/shorts/one/cut.mp4"), none = await picture("videos/shorts/two/cut.mp4"), out = await picture("videos/../../../secret/cut.mp4"), other = await inside(`window.xray.filmPicture("C:/Windows", "videos/shorts/one/cut.mp4").then(() => "given", () => "refused")`);
  console.log(JSON.stringify({ good, none, out, other }));
  if (!/^data:image\/jpeg;base64, \d{4,}$/.test(good) || none !== " 0" || out !== " 0" || other !== "refused") throw new Error("the pictures of films are not given as they should be");
  const open = x.locator('.window-rail-button[aria-label="Dashboard"]').first();
  if (await open.count()) await open.click(); else { await x.locator('.window-rail-button[aria-label="More"], .window-rail-button[aria-haspopup]').first().click(); await wait(600); await x.getByRole("menuitem", { name: /dashboard/i }).first().click(); }
  let seen = 0; for (let i = 0; i < 40 && !seen; i++) { await wait(400); seen = await inside(`[...document.querySelectorAll(".film-picture")].map((e) => (e.scrollIntoView(), e.querySelector("img")?.naturalWidth ?? 0)).filter(Boolean).length`) ?? 0; }
  await inside(`document.querySelector(".publishing").scrollIntoView()`); await wait(700);
  writeFileSync(join(pictures, "dashboard-app.png"), Buffer.from((await send("Page.captureScreenshot", {})).data, "base64"));
  if (seen !== 1) throw new Error(`the Dashboard shows ${seen} pictures instead of 1`);
} catch (e) { failed = String(e.message).split("\n")[0]; }
try { execFileSync("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* it has ended */ } await wait(1500);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows cleans the temp folder */ }
if (failed) { console.error("Failed: " + failed); process.exit(1); } console.log("The Dashboard works in the app."); process.exit(0);
