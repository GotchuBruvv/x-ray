// Opens this copy of X-RAY with an empty profile, gives its window the sizes that common screens have, and checks on every page
// that each button, field and link can be reached: seen at once, or by scrolling. Run after a build, on Windows:
// node scripts/scale-check.mjs <folder for pictures> [names of pages, with commas, or ""] [numbers of sizes, such as 0,1]
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url)), [pictures, only, some] = process.argv.slice(2), port = 9673 + (Number.parseInt(some) || 0), dir = mkdtempSync(join(tmpdir(), "xray-scale-"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** width and height of a window that fills such a screen */
const SIZES = [[1280, 680, "1920x1080 at 150%"], [1093, 575, "1366x768 at 125%"], [911, 485, "1366x768 at 150%"], [683, 728, "half of 1366x768"], [480, 640, "a small window"]].filter((_, i) => !some || some.split(",").includes(String(i)));
mkdirSync(pictures, { recursive: true }); mkdirSync(join(dir, "data"), { recursive: true });
const project = join(dir, "project"); mkdirSync(project); execFileSync("git", ["init", "-q", project]);
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [project], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
const app = spawn(join(root, "openbot/node_modules/electron/dist/electron.exe"), [join(root, "openbot"), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: "ignore" });
const problems = [];

/** Runs in the page: names what nobody can get to. */
const lost = () => {
  const W = innerWidth, H = innerHeight, out = [];
  for (const e of document.querySelectorAll("button, input, select, textarea, a[href], [role=button], [role=switch], [role=tab]")) {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest("[aria-hidden=true], [inert], .sr-only, .xterm")) continue;
    let r = e.getBoundingClientRect(), box = { l: r.left, t: r.top, r: r.right, b: r.bottom }, why = "";
    if (r.width < 3 || r.height < 3) continue;
    const share = (l, t, rr, b) => Math.max(0, Math.min(box.r, rr) - Math.max(box.l, l)) * Math.max(0, Math.min(box.b, b) - Math.max(box.t, t)) / Math.max(1, (box.r - box.l) * (box.b - box.t));
    let fixed = false;
    for (let n = e; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (n !== e && !fixed) {
        const p = n.getBoundingClientRect(), x = s.overflowX, y = s.overflowY;
        if (x !== "visible" || y !== "visible") {
          const goX = /auto|scroll/.test(x) && n.scrollWidth > n.clientWidth, goY = /auto|scroll/.test(y) && n.scrollHeight > n.clientHeight;
          if (share(goX ? -1e6 : p.left - 1, goY ? -1e6 : p.top - 1, goX ? 1e6 : p.right + 1, goY ? 1e6 : p.bottom + 1) < .7) { why = `cut by ${n.className || n.tagName}`; break; }
          if (goX || goY) { if (p.height < 40 && goY || p.width < 40) { why = `${n.className || n.tagName} is only ${Math.round(p.width)}x${Math.round(p.height)}`; break; } box = { l: Math.max(p.left, goX ? p.left : box.l), t: goY ? p.top : box.t, r: goX ? p.right : box.r, b: goY ? p.bottom : box.b }; }
        }
      }
      if (s.position === "fixed") fixed = true;
    }
    if (!why && share(-1, -1, W + 1, H + 1) < .7) why = `outside the window ${Math.round(box.l)},${Math.round(box.t)} to ${Math.round(box.r)},${Math.round(box.b)}`;
    if (why) out.push(`${(e.getAttribute("aria-label") || e.innerText || e.placeholder || e.tagName).trim().slice(0, 34).replaceAll("\n", " ")}: ${why}`);
  }
  return { W, H, out: [...new Set(out)] };
};
try {
  let x;
  for (let i = 0; i < 60 && !x; i++) { await wait(700); const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null); x = b?.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface=")); if (!x) await b?.close().catch(() => {}); }
  if (!x) throw new Error("The window did not open.");
  x.setDefaultTimeout(15000);
  await wait(2500);
  await x.getByRole("button", { name: /start with free models/i }).first().click(); await wait(2000);
  for (let i = 0; i < 4; i++) { await x.getByRole("button", { name: /^next$/i }).first().click(); await wait(700); }
  await x.getByRole("button", { name: /open x-ray/i }).click();
  await x.locator(".window-rail-button").first().waitFor({ timeout: 90000 }); await wait(2500);
  await x.evaluate(() => document.querySelectorAll("[data-sonner-toast] [data-close-button]").forEach((b) => b.click()));
  const size = (w, h) => +execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/window-size.ps1"), "-Id", String(app.pid), "-Wide", String(w), "-High", String(h)], { encoding: "utf8" });
  const shot = (name) => { try { execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/window-picture.ps1"), "-Id", String(app.pid), "-Out", join(pictures, name + ".png")], { windowsHide: true }); } catch { console.log("no picture of", name); } };
  let ws, id = 0; const waiting = new Map();
  const inside = async (expression) => {
    if (!ws) { const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith("xray-app://")); if (!t) return null; ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value); }; }
    const n = ++id; ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); return Promise.race([new Promise((r) => waiting.set(n, r)), wait(8000)]);
  };
  const open = async (name) => {
    const own = x.locator(`.window-rail-button[aria-label^="${name}"]`).first();
    if (await own.count()) return own.click({ timeout: 3000 });
    await x.locator('.window-rail-button[aria-label="More"]').click({ timeout: 3000 }); await wait(300); await x.getByRole("menuitem", { name, exact: true }).click({ timeout: 3000 });
  };
  const own = ["Home", "OpenDive", "Build", "Accounts", "Usage", "Dashboard", "Machines", "Phone", "Agents map"], pages = ((only || undefined)?.split(",") ?? [...own, "Agents", "Schedule", "Library", "Connectors", "Providers", "Settings"]);
  // every page is opened once at each size, so that the window is only resized six times
  for (const [w, h, screen] of SIZES) {
    size(w, h); await wait(500);
    for (const name of pages) {
      try { await open(name); } catch (e) { problems.push(`${screen}, ${name}: could not be opened`); await x.keyboard.press("Escape"); continue; }
      await wait(320);
      const frame = own.includes(name), outer = await x.evaluate(lost), inner = frame ? await inside(`(${lost})()`) : null, place = frame ? await x.evaluate(() => { const p = document.querySelector(".xray-frame-place"), r = p.getBoundingClientRect(), v = p.firstElementChild.getBoundingClientRect(); return { w: p.clientWidth, h: p.clientHeight, cut: r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || v.width > r.width + 1 || v.height > r.height + 1 }; }) : null,
        cut = place && inner && (place.cut || Math.abs(place.w - inner.W) > 3 || Math.abs(place.h - inner.H) > 3) ? [`the page is ${inner.W}x${inner.H}, its place ${place.w}x${place.h}`] : [], all = [...cut, ...outer.out, ...(inner?.out ?? []).map((t) => "inside, " + t)];
      if (all.length || process.env.PICTURES) shot(`${name.toLowerCase().replaceAll(" ", "-")}-${w}`);
      console.log(all.length ? "BAD " : "ok  ", `${screen}, ${name}: ${outer.W}x${outer.H}${inner ? `, page ${inner.W}x${inner.H}` : ""}`); for (const t of all.slice(0, 12)) console.log("       " + t);
      if (all.length) problems.push(`${screen}, ${name}: ${all.length}`);
    }
  }
} catch (e) { problems.push(String(e)); console.log("BAD ", e); }
spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); await wait(1500);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Windows cleans the temp folder */ }
console.log(problems.length ? `${problems.length} problems` : "everything can be reached at every size"); process.exit(problems.length ? 1 : 0);
