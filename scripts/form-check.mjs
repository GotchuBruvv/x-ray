// The form of a new build keeps what was written while the person looks at other pages, for each project, and after X-RAY was closed.
// Also: the Add AI panel as a page of the settings, with a logo for everything. No build is started.
// Run after a build, on Windows: node scripts/form-check.mjs <folder for pictures>
import { execFileSync, spawn } from "node:child_process"; import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"; import { createRequire } from "node:module"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core"), root = fileURLToPath(new URL("..", import.meta.url)), pictures = process.argv[2], port = 9694, dir = mkdtempSync(join(tmpdir(), "xray-form-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const [shop, game] = ["shop", "game"].map((n) => { const p = join(dir, n); mkdirSync(p); writeFileSync(join(p, "README.md"), n); execFileSync("git", ["init", "-q", p]); return p; });
mkdirSync(pictures, { recursive: true }); mkdirSync(join(dir, "data"), { recursive: true });
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [shop, game], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
const problems = [], check = (good, what) => { console.log(good ? "ok  " : "BAD ", what); if (!good) problems.push(what); };
let app, x, inside;
const start = async (first) => {
  app = spawn(join(root, "openbot/node_modules/electron/dist/electron.exe"), [join(root, "openbot"), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: "ignore", cwd: join(root, "openbot") }); x = undefined;
  for (let i = 0; i < 60 && !x; i++) { await wait(500); const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 8000 }).catch(() => null); x = b?.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface=")); if (!x) await b?.close().catch(() => {}); }
  x.setDefaultTimeout(20000);
  if (first) { await x.getByRole("button", { name: /start with free models/i }).first().click(); for (let i = 0; i < 9; i++) { await wait(900); const n = x.getByRole("button", { name: /^next$/i }).first(); if (await n.count()) await n.click(); else break; } await x.getByRole("button", { name: /open x-ray/i }).click(); }
  await x.locator(".window-rail-button").first().waitFor({ timeout: 60000 }); await wait(1000); await go("Build"); await wait(2500);
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith("xray-app://")), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); let id = 0; const w = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description); };
  inside = (expression) => new Promise((r) => { w.set(++id, r); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); setTimeout(() => r("no answer"), 15000); });
};
const stop = async () => { try { execFileSync("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* gone already */ } await wait(1500); };
/** The way the person closes it, so that the browser part writes what it still holds. */
const quit = async () => { const c = await x.context().browser().newBrowserCDPSession(); void c.send("Browser.close").catch(() => {}); for (let i = 0; i < 40 && app.exitCode === null; i++) await wait(250); console.log("closed by itself:", app.exitCode !== null); await stop(); };
const go = (name) => x.locator(`.window-rail-button[aria-label="${name}"]`).first().click();
const shot = (n) => { try { execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/window-picture.ps1"), "-Id", String(app.pid), "-Out", join(pictures, n + ".png")], { windowsHide: true }); } catch { console.log("no picture of", n); } };
const form = () => inside(`JSON.stringify({ folder: document.querySelector(".build-form select.grow")?.value, texts: [...document.querySelectorAll(".build-form textarea")].map((e) => e.value), yes: document.querySelector('.build-form [aria-label="Yes mode"]')?.getAttribute("aria-checked") })`).then(JSON.parse);
const type = async (at, text) => { await inside(`(() => { const e = document.querySelectorAll(".build-form textarea")[${at}]; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(e, ${JSON.stringify(text)}); e.dispatchEvent(new Event("input", { bubbles: true })); })()`); await wait(150); };
const folder = async (to) => { await inside(`(() => { const e = document.querySelector(".build-form select.grow"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, ${JSON.stringify(to)}); e.dispatchEvent(new Event("change", { bubbles: true })); })()`); await wait(900); };
const away = async (page) => { await go(page); await wait(700); await go("Build"); await wait(1500); };
try {
  await start(true);
  await inside(`[...document.querySelectorAll(".side-tabs button")].find((b) => /build/i.test(b.innerText))?.click()`); await wait(800);
  await folder(shop); await type(0, "A shop for plants"); await type(1, "All tests pass\nIt is fast"); await type(2, "Draw the logo"); await inside(`document.querySelector('.build-form [aria-label="Yes mode"]').click()`); await wait(200);
  const wanted = JSON.stringify(await form()); console.log(wanted); shot("form");
  for (const page of ["Usage", "Home", "Agents"]) { await away(page); const now = JSON.stringify(await form()); check(now === wanted, `the form is the same after a look at ${page}${now === wanted ? "" : ": " + now}`); }
  await folder(game); let f = await form(); check(f.folder === game && f.texts[0] === "A shop for plants", "the text goes along to another project");
  await type(0, "A game about cats"); await folder(shop); f = await form(); check(f.texts[0] === "A shop for plants", "the first project still has its own text");
  await type(0, "Plants again"); await folder(game); f = await form(); const g = f.texts[0]; await folder(shop); f = await form(); check(f.texts[0] === "Plants again" && g === "A game about cats", `each project keeps its own text (${g} | ${f.texts[0]})`);
  const last = JSON.stringify(f); await quit(); await start(false);
  await inside(`[...document.querySelectorAll(".side-tabs button")].find((b) => /build/i.test(b.innerText))?.click()`); await wait(1000);
  const again = JSON.stringify(await form()); check(again === last, `the form is the same after X-RAY was closed${again === last ? "" : `: ${again} instead of ${last}`}`);
  await inside(`[...document.querySelectorAll(".build-form button")].find((b) => b.innerText.trim().toLowerCase() === "clear")?.click()`); await wait(300); f = await form(); check(f.texts.every((t) => t === "") && f.folder === shop, "Clear empties it"); await away("Usage"); f = await form(); check(f.texts.every((t) => t === ""), "and it stays empty");
  // every service that is connected in OpenCode on this computer can lead, with a model of its own
  const cards = () => inside(`JSON.stringify([...document.querySelectorAll(".build-form .choice button:not(.add-ai)")].map((b) => ({ name: b.querySelector(":scope > span:last-child").firstChild.textContent, about: b.querySelector("small:last-child")?.textContent, on: b.getAttribute("aria-pressed") === "true", off: b.disabled })))`).then(JSON.parse);
  const services = JSON.parse(await inside(`xray.buildModels("opencode").then((l) => JSON.stringify([...new Set(l.map((m) => m.id.split("/")[0]))].filter((s) => s !== "opencode")))`)); let all = await cards(); console.log(services, JSON.stringify(all));
  for (const [id, name] of [["deepinfra", "DeepInfra"], ["commandcode", "Command Code"]]) if (services.includes(id)) {
    check(all.some((c) => c.name === name && !c.off), `${name} can be chosen under Who leads`);
    await inside(`[...document.querySelectorAll(".build-form .choice button")].find((b) => b.innerText.startsWith(${JSON.stringify(name)}))?.click()`); await wait(400); all = await cards();
    const model = JSON.parse(await inside(`(() => { const e = document.querySelector(".build-form select.model-select"); e.scrollIntoView({ block: "center" }); return JSON.stringify({ value: e.value, all: [...e.options].map((o) => o.value) }); })()`));
    check(all.filter((c) => c.on).map((c) => c.name).join() === name && model.value.startsWith(id + "/") && model.all.every((m) => m.startsWith(id + "/")), `${name} leads with ${model.value}, one of its ${model.all.length} models`); shot("leads-" + id);
  }
  await inside(`[...document.querySelectorAll(".build-form button")].find((b) => b.innerText.trim().toLowerCase() === "clear")?.click()`); await wait(300);
  // the panel in the settings
  await inside(`[...document.querySelectorAll(".build-form .add-ai")][0].click()`); await wait(1500); shot("add-ai"); check(await inside(`!!document.querySelector("dialog[open] .add-ai-services")`), "Add AI opens in Build");
  await inside(`[...document.querySelectorAll("dialog[open] header button")].find((b) => /settings/i.test(b.innerText)).click()`); await wait(1500); shot("ai-page");
  const page = JSON.parse(await inside(`JSON.stringify({ title: document.querySelector(".ai-page h2")?.innerText, services: [...document.querySelectorAll(".ai-page .add-ai-services b")].map((e) => e.innerText), noLogo: [...document.querySelectorAll(".ai-page .icon-tile")].filter((e) => !e.querySelector("img")).length })`));
  check(/services/i.test(page.title ?? ""), "its settings button opens the page"); for (const s of ["DeepInfra", "Command Code"]) check(page.services?.includes(s), `${s} is offered`); check(page.noLogo === 0, "everything has a logo");
  await go("Settings"); await wait(1200); const entry = x.getByText("AI apps & services", { exact: true }).first(); check((await entry.count()) === 1, "the settings list the page"); shot("settings"); if (await entry.count()) { await go("Home"); await wait(500); await go("Settings"); await wait(900); await x.getByText("AI apps & services", { exact: true }).first().click(); await wait(1000); check(await inside(`!!document.querySelector(".ai-page")`), "and open it"); shot("settings-ai"); }
  await go("Build"); await wait(1500); const select = JSON.parse(await inside(`(() => { const e = document.querySelector(".build-form select.model-select"); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2, getComputedStyle(e, "::before").backgroundImage.slice(0, 20), getComputedStyle(e).appearance]); })()`)), frame = await x.locator("webview").boundingBox(); console.log(select);
  check(/^url/.test(select[2]) && select[3] === "base-select", "a list of models shows the logo"); await x.mouse.click(frame.x + select[0], frame.y + select[1]); await wait(900); shot("models");
} catch (e) { problems.push(String(e)); console.log("BAD ", e); }
await stop(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* the temp folder */ }
console.log(problems.length ? `${problems.length} problems` : "all right"); process.exit(problems.length ? 1 : 0);
