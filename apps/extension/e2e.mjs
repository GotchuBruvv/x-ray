// Drives the real desktop app and the real extension in a separate Chromium. Page requests are answered locally: no real site is contacted.
// Run: pnpm --filter @xray/extension build && pnpm --filter @xray/desktop build && pnpm --filter @xray/extension e2e
// Needs a Chromium: `npx playwright-core install chromium`, or set CHROMIUM to a chrome.exe that still allows --load-extension.
import { _electron, chromium } from "playwright-core";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const R = fileURLToPath(new URL("..", import.meta.url)), T = mkdtempSync(join(tmpdir(), "xray-ext-e2e-"));
mkdirSync(`${T}/xray/data`, { recursive: true }); mkdirSync(`${T}/proj`);
writeFileSync(`${T}/xray/data/settings.json`, JSON.stringify({ firstRunDone: true, roots: [join(T, "proj")], captureOnLaunch: true }));
let failed = 0;
const log = (n, v) => { if (v === false) failed++; console.log(n.padEnd(34), v); };
const app = await _electron.launch({ executablePath: createRequire(`${R}/desktop/package.json`)("electron"), args: ["."], cwd: `${R}/desktop`, env: { ...process.env, XRAY_USER_DATA: `${T}/xray` } });
const x = await app.firstWindow(); await x.evaluate(() => { window.__seen = []; window.xray.onEvents((b) => window.__seen.push(...b)); }); await x.setViewportSize({ width: 1560, height: 920 }).catch(() => {});
await x.getByRole("button", { name: "Settings", exact: true }).click();
await x.getByRole("switch", { name: "Browser extension" }).click();
await x.getByRole("button", { name: "Pair a browser" }).click();
const code = (await x.locator(".remote-code").textContent()).trim(); log("code shown in X-RAY", /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code));

// test copy: the optional "tabs" permission is pre-granted, because its browser prompt cannot be clicked by automation
cpSync(`${R}/extension/dist`, `${T}/ext`, { recursive: true });
const m = JSON.parse(readFileSync(`${T}/ext/manifest.json`)); m.permissions.push("tabs", "webNavigation"); delete m.optional_permissions; writeFileSync(`${T}/ext/manifest.json`, JSON.stringify(m));
const ctx = await chromium.launchPersistentContext(`${T}/chrome`, { headless: false, executablePath: process.env.CHROMIUM || chromium.executablePath(), args: ["--headless=new", `--disable-extensions-except=${T}/ext`, `--load-extension=${T}/ext`] });
await ctx.route(/^https:/, (r) => { const u = new URL(r.request().url()); return r.fulfill({ contentType: "text/html", body: `<title>${u.pathname === "/personal" ? "Inbox alice@example.org" : `${u.hostname} ${u.pathname}`}</title><a id=n target=_blank rel=opener href="https://sqlite.org/wal.html?ref=1">x</a>` }); });
const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker"); const id = new URL(sw.url()).host;
const page = await ctx.newPage(); await page.goto("https://nodejs.org/before-watching");
const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://nodejs.org/*" }))[0].id);
const pop = await ctx.newPage(); await pop.setViewportSize({ width: 340, height: 520 }); await pop.goto(`chrome-extension://${id}/popup.html?tab=${tabId}`);
await pop.fill("#code", "AAAA-AAAA"); await pop.click("#pair-form button"); await pop.waitForFunction(() => document.querySelector("#pair-error").textContent); log("wrong code", await pop.textContent("#pair-error"));
await pop.fill("#code", code.toLowerCase()); await pop.click("#pair-form button"); await pop.waitForSelector("#watch:not([hidden])"); log("paired, state", await pop.textContent("#link"));
await pop.click("text=Codex / ChatGPT"); await pop.click("#tab"); await pop.waitForFunction(() => document.querySelector("#title").textContent === "Watching this tab");
await page.waitForTimeout(1500);
for (const u of ["https://nodejs.org/api/sqlite.html?token=SECRETVALUE", "https://mail.google.com/mail/u/0/", "https://example.org/personal", "https://github.com/login", "https://www.google.com/search?q=sqlite+wal+mode&ei=TRACKING"]) { await page.goto(u); await page.waitForTimeout(1500); }
await page.evaluate(() => { document.title = "Pushed page"; history.pushState({}, "", "/maps/pushed"); }); await page.waitForTimeout(1500);
await page.bringToFront(); const [child] = await Promise.all([ctx.waitForEvent("page"), page.click("#n")]); await child.waitForTimeout(2000);
await page.bringToFront(); const other = await ctx.newPage(); log("new tab claims watched opener", await sw.evaluate(async (id) => (await chrome.tabs.query({})).some((t) => t.openerTabId === id && !t.url.includes("sqlite")), tabId)); await other.goto("https://unwatched.example.org/secret"); await other.waitForTimeout(1500);
await pop.reload(); await pop.waitForSelector("#watch:not([hidden])"); await pop.waitForTimeout(400);  log("popup says", await pop.textContent("#explain"));
await pop.click("#stop"); await pop.waitForFunction(() => /^Not/.test(document.querySelector("#title").textContent)); await page.goto("https://nodejs.org/after-stopping"); await page.waitForTimeout(1500);
await x.waitForTimeout(1500); await x.getByRole("button", { name: "Web & programs", exact: true }).click(); await x.waitForTimeout(600); 
const caps = await x.evaluate(() => window.__seen.filter((e) => e.source === "browser.extension"));
for (const e of caps) console.log("  ", e.kind, "|", e.actor.provider, "|", e.resource.id, "|", e.links?.title ?? "");
log("link in new tab recorded", caps.some((e) => e.resource.id === "https://sqlite.org/wal.html"));
const raw = JSON.stringify(caps); log("nothing private recorded", !/SECRETVALUE|alice|TRACKING|mail\.google|login|unwatched|after-stopping/.test(raw));
await x.getByRole("button", { name: "Settings", exact: true }).click(); await x.getByRole("button", { name: "Remove" }).first().click(); await x.waitForTimeout(500); await pop.reload(); await pop.waitForSelector("#pair:not([hidden])"); log("removed in X-RAY, popup says", await pop.textContent("#link"));
await ctx.close(); await app.close(); rmSync(T, { recursive: true, force: true, maxRetries: 5 });
console.log(failed ? `${failed} FAILED` : "ALL OK"); process.exit(failed ? 1 : 0);
