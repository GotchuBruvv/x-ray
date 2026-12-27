// Opens this copy of X-RAY with an empty profile and checks its windows: they fit every screen they are put on,
// every page opens in a window of its own (from the top and by right click), and pages behind the three dots can be pinned.
// Run after a build, on Windows: node scripts/windows-check.mjs <folder for pictures>
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url)), pictures = process.argv[2], port = 9671, dir = mkdtempSync(join(tmpdir(), "xray-windows-"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(pictures, { recursive: true }); mkdirSync(join(dir, "data"), { recursive: true });
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false }));
const app = spawn(join(root, "openbot/node_modules/electron/dist/electron.exe"), [join(root, "openbot"), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: "ignore" });
const problems = [], check = (good, what) => { console.log(good ? "ok  " : "BAD ", what); if (!good) problems.push(what); };
const ps = (file, ...args) => execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts", file), ...args], { encoding: "utf8" });
const targets = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
const until = async (find, ms = 12000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(250)) { const got = await find(); if (got) return got; } return null; };
/** a line of its own to one window: Playwright does not follow windows of another session */
const inside = async (target, expression, method = "Runtime.evaluate") => {
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  const answer = await new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data)); ws.send(JSON.stringify({ id: 1, method, params: method === "Runtime.evaluate" ? { expression, returnByValue: true, awaitPromise: true } : {} })); setTimeout(() => r({}), 8000); });
  ws.close(); return method === "Runtime.evaluate" ? answer.result?.result?.value : answer.result;
};
const shot = async (target, name) => { const r = await inside(target, "", "Page.captureScreenshot"); if (r?.data) writeFileSync(join(pictures, name + ".png"), Buffer.from(r.data, "base64")); };
try {
  let x;
  for (let i = 0; i < 60 && !x; i++) { await wait(700); const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null); x = b?.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface=")); }
  if (!x) throw new Error("The window did not open.");
  x.setDefaultTimeout(20000);
  await wait(5000);
  await x.getByRole("button", { name: /start with free models/i }).first().click(); await wait(2500);
  for (let i = 0; i < 4; i++) { await x.getByRole("button", { name: /^next$/i }).first().click(); await wait(1800); }
  await x.getByRole("button", { name: /open x-ray/i }).click();
  await x.locator(".window-rail-button").first().waitFor({ timeout: 90000 }); await wait(3000);
  await x.evaluate(() => document.querySelectorAll("[data-sonner-toast] [data-close-button]").forEach((b) => b.click()));

  // 1. the screens
  const screens = JSON.parse(ps("screens.ps1"));
  console.log(screens.length, "screens");
  for (const drag of [false, true]) for (const s of [...screens, screens[0]]) {
    const lines = ps("window-move.ps1", "-Id", String(app.pid), "-X", String(s.x + 60), "-Y", String(s.y + 40), ...(drag ? ["-Drag"] : [])).trim().split(/\r?\n/);
    const [when, l, t, r, b, dpi, wl, wt, wr, wb] = lines.at(-1).split(",").map((v, i) => (i ? +v : v)), edge = 12;
    check(l >= wl - edge && t >= wt - edge && r <= wr + edge && b <= wb + edge, `${drag ? "dragged" : "moved"} to ${s.x},${s.y}: ${r - l}x${b - t} at ${dpi} dpi inside ${wr - wl}x${wb - wt} (${when}, before ${lines[0].split(",").slice(1, 5)})`);
    const place = await x.evaluate(() => { const p = document.querySelector(".xray-frame-place"); return p && [p.clientWidth, innerWidth]; });
    if (place) check(place[0] <= place[1], "the page inside is not wider than the window");
  }

  // 2. windows of their own
  const known = new Set((await targets()).map((t) => t.id));
  const opened = async (what, url) => {
    const t = await until(async () => (await targets()).find((t) => !known.has(t.id) && t.url.includes(url)));
    check(!!t, `${what} opens in a window of its own`); if (!t) return;
    known.add(t.id); await wait(2600);
    const text = await inside(t, "document.body.innerText.length"), title = await inside(t, "document.title");
    check(text > 20, `${what}: it shows something (${title})`);
    check(!(await inside(t, `[...document.querySelectorAll(".window-rail, .xray-own-window")].some((e) => e.checkVisibility())`)), `${what}: no menu and no second button in it`);
    await shot(t, what.toLowerCase().replaceAll(/\W+/g, "-")); await inside(t, "window.close()");
  };
  const rail = (name) => x.locator(`.window-rail-button[aria-label^="${name}"]`).first();
  const pages = [["Home", "only=home"], ["OpenDive", "only=opendive"], ["Build", "only=build"], ["Usage", "only=usage"], ["Accounts", "only=accounts"], ["Phone", "only=phone"]];
  for (const [name, url] of pages) {
    if (!(await rail(name).count())) { console.log("not in the menu:", name); continue; }
    await rail(name).click(); await wait(700);
    await x.locator(".xray-own-window").click(); await opened(name + " (top)", url);
  }
  const hit = ps("window-hit.ps1", "-Id", String(app.pid), "-Points", await x.evaluate(() => { const r = document.querySelector(".xray-own-window").getBoundingClientRect(); return `button,${r.x + r.width / 2},${r.y + r.height / 2};strip,${r.x - 40},${r.y + 12}`; })).trim().split(/\r?\n/);
  check(/button \| 1$/.test(hit[0]) && /strip \| 2$/.test(hit[1]), `Windows gives a click on the button to the page and drags beside it (${hit})`);
  for (const [name, url] of [["Home", "only=home"], ["Agents", "window=chat"], ["Schedule", "page=schedule"], ["Settings", "only=settings"], ["Settings", "page=settings"]]) {
    if (!(await rail(name).count())) { console.log("not in the menu:", name); continue; }
    await rail(name).click({ button: "right" }); await wait(500);
    const item = x.getByRole("menuitem", { name: "Open in new window" });
    if (!(await item.count())) { check(false, `${name}: right click has no such entry`); await x.keyboard.press("Escape"); continue; }
    await item.first().click();
    if (name === "Settings") { const t = await until(async () => (await targets()).find((t) => !known.has(t.id) && /page=settings|only=settings/.test(t.url))); if (t) { await opened("Settings", t.url.includes("only=") ? "only=settings" : "page=settings"); break; } }
    await opened(name + " (right click)", url);
  }

  // the ones behind the three dots, from the top
  for (const [name, url] of [["Agents map", "only=bots"], ["Schedule", "page=schedule"], ["Library", "page=library"], ["Connectors", "page=marketplace"], ["Providers", "page=providers"], ["Members", "section=members"]]) {
    if (name === "Members") await x.locator("nav, aside, .settings-page").getByText(name, { exact: true }).first().click(); // a part of the settings that stands open
    else { await x.locator('.window-rail-button[aria-label="More"]').click(); await wait(500); await x.getByRole("menuitem", { name, exact: true }).click(); }
    await wait(900);
    await x.locator(".xray-own-window").click(); await opened(name + " (top)", url);
  }

  { // the window of the schedule went on to another page: the button opens the schedule again, beside it
    const schedule = async () => { await x.locator('.window-rail-button[aria-label="More"]').click(); await wait(500); await x.getByRole("menuitem", { name: "Schedule", exact: true }).click(); await wait(700); await x.locator(".xray-own-window").click(); return until(async () => (await targets()).find((t) => !known.has(t.id) && t.url.includes("page=schedule")), 7000); };
    const first = await schedule(); if (first) known.add(first.id); await wait(2500);
    check(!(await schedule()), "a window that still shows its page comes forward instead of a second one");
    await inside(first, `window.history.replaceState(history.state, "", location.pathname + location.search + "#elsewhere")`); await wait(400);
    const second = await schedule(); check(!!second, "a window that went on stays, and the page opens in a new one");
    for (const t of [first, second]) if (t) { known.add(t.id); await inside(t, "window.close()"); }
  }

  // 3. pins
  const more = async () => { await x.locator('.window-rail-button[aria-label="More"]').click(); await wait(600); };
  await more(); await x.screenshot({ path: join(pictures, "more.png") });
  for (const name of ["Agents map", "Connectors"]) {
    const pin = x.getByRole("menuitemcheckbox", { name: `Pin ${name} to the rail` });
    check((await pin.count()) === 1, `${name} has a pin`);
    if (await pin.count()) { await pin.click({ force: true }); await wait(400); }
    check((await x.locator(`.window-rail-button[aria-label="${name}"]`).count()) === 1, `${name} stands in the menu when pinned`);
  }
  await x.keyboard.press("Escape"); await wait(500); await x.screenshot({ path: join(pictures, "pinned.png") });
  await x.locator('.window-rail-button[aria-label="Agents map"]').click({ button: "right" }); await wait(500);
  await x.getByRole("menuitem", { name: "Unpin" }).click(); await wait(500);
  check((await x.locator('.window-rail-button[aria-label="Agents map"]').count()) === 0, "Agents map leaves the menu with Unpin");
} catch (e) { problems.push(String(e)); console.log("BAD ", e); } finally {
  app.kill(); await wait(1500); try { execFileSync("taskkill", ["/pid", String(app.pid), "/t", "/f"], { stdio: "ignore" }); } catch { /* gone already */ }
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { /* Windows still holds a file */ }
}
console.log(problems.length ? `${problems.length} problems` : "all right"); process.exit(problems.length ? 1 : 0);
