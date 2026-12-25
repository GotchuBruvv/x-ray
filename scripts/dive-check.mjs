// Starts this copy of X-RAY as on every day after OpenDive was switched on, opens every page of the menu, and then speaks to
// OpenDive through a made-up microphone, to a made-up model on this computer. Run after a build: node scripts/dive-check.mjs <folder for pictures> [pages|voice|keyboard|start|whole] [spoken text]
// "whole" uses a real model (CHECK_MODEL=claude-code), behind a page of our own that covers the only screen. Do not touch the mouse meanwhile.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url)), [pictures, what = "pages", spoken = "Open Notepad, then type hello from my voice."] = process.argv.slice(2);
const port = Number(process.env.CHECK_PORT ?? 9688), dir = mkdtempSync(join(tmpdir(), "xray-dive-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(pictures, { recursive: true }); mkdirSync(join(dir, "data", "opendive"), { recursive: true });
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
const asked = [], fake = what === "voice" ? createServer((q, a) => { let b = ""; q.on("data", (d) => { b += d; }); q.on("end", () => { asked.push(b.slice(0, 200000)); a.writeHead(200, { "content-type": "text/event-stream" }); const chunk = (delta, finish_reason = null) => a.write(`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", model: "made-up", choices: [{ index: 0, delta, finish_reason }] })}\n\n`); chunk({ role: "assistant", content: `This is answer ${asked.length}.` }); chunk({}, "stop"); a.end("data: [DONE]\n\n"); }); }).listen(0, "127.0.0.1") : null;
if (fake) await new Promise((r) => fake.once("listening", r));
const model = fake ? { kind: "http", url: `http://127.0.0.1:${fake.address().port}/v1`, model: "made-up", remote: false, app: "", appModel: "", effort: "", live: "gemini", lockedKey: "" } : process.env.CHECK_MODEL ? { kind: "app", app: process.env.CHECK_MODEL, appModel: process.env.CHECK_MODEL === "claude-code" ? "sonnet" : "", effort: "low", url: "", model: "", remote: false, live: "gemini", lockedKey: "" } : undefined;
writeFileSync(join(dir, "data", "opendive", "settings.json"), JSON.stringify({ accepted: 2, ...(model ? { model } : {}) }));
const args = [join(root, "openbot"), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`];
const [said, later] = spoken.split("|"), laterFile = join(dir, "later.wav");
const speak = (wav, text, before) => execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile($env:XRAY_WAV); $p = New-Object System.Speech.Synthesis.PromptBuilder; $p.AppendBreak([TimeSpan]::FromSeconds(${before})); $p.AppendText($env:XRAY_SAY); $p.AppendBreak([TimeSpan]::FromSeconds(12)); $s.Speak($p); $s.Dispose()`], { windowsHide: true, env: { ...process.env, XRAY_WAV: wav, XRAY_SAY: text } });
if (what === "voice" || what === "keyboard") {
  const wav = join(dir, "say.wav");
  // the pause lets the app be ready before somebody speaks, and the one after it ends the request
speak(wav, said, 1.5); if (later) speak(laterFile, later, 1.5);
  args.push("--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`);
}
const app = spawn(join(root, "openbot/node_modules/electron/dist/electron.exe"), args, { stdio: "ignore", cwd: join(root, "openbot") });
let failed = "";
try {
  let b, x;
  for (let i = 0; i < 80 && !x; i++) { await wait(500); b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 8000 }).catch(() => null); x = b?.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface=")); if (!x) await b?.close().catch(() => {}); }
  if (!x) throw new Error("The window did not open.");
  x.setDefaultTimeout(20000);
  const problems = []; x.on("pageerror", (e) => problems.push(e.message)); x.on("console", (m) => { if (m.type() === "error") problems.push(m.text().slice(0, 300)); });
  const shot = (name) => { try { execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/window-picture.ps1"), "-Id", String(app.pid), "-Out", join(pictures, name + ".png")], { windowsHide: true }); } catch { console.log("no picture of", name); } };
  await x.getByRole("button", { name: /start with free models/i }).first().click();
  const through = async (pictures) => { for (let i = 1; i < 9; i++) { await wait(pictures ? 2600 : 900); if (pictures) shot(`first-start-${i}`); const next = x.getByRole("button", { name: /^next$/i }).first(); if (await next.count()) await next.click(); else break; } await x.getByRole("button", { name: /open x-ray/i }).click(); };
  await through(what === "start");
  await x.locator(".window-rail-button").first().waitFor({ timeout: 60000 }); await wait(1500);
  const targets = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.url.startsWith("xray-app://"));
  let ws, id = 0; const waiting = new Map();
  const inside = async (expression) => {
    if (!ws) { let t; for (let i = 0; i < 20 && !t; i++) { t = (await targets())[0]; if (!t) await wait(300); } if (!t) throw new Error("X-RAY's own pages did not open."); ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description); }; }
    const n = ++id; ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); return Promise.race([new Promise((r) => waiting.set(n, r)), wait(10000)]);
  };
  if (what === "start") {
    const bots = await x.evaluate(async () => { const l = await window.openbot.agent.listAgents(); return (Array.isArray(l) ? l : l.agents ?? []).map((a) => a.id).join(); });
    await x.locator('.window-rail-button[aria-label="Home"]').first().click(); await wait(2500);
    await inside(`window.xray.hostPage("settings")`); await wait(1500); shot("settings");
    console.log("button:", await inside(`[...document.querySelectorAll("button")].find((b) => /show the first start again/i.test(b.innerText))?.innerText`));
    await inside(`[...document.querySelectorAll("button")].find((b) => /show the first start again/i.test(b.innerText)).click()`);
    await x.getByRole("button", { name: /start with free models/i }).first().waitFor({ timeout: 25000 }); console.log("the first start is there again"); ws = undefined;
    await x.getByRole("button", { name: /start with free models/i }).first().click(); await through(false);
    await x.locator(".window-rail-button").first().waitFor({ timeout: 60000 }); await wait(1500);
    console.log("bots before and after:", bots, await x.evaluate(async () => { const l = await window.openbot.agent.listAgents(); return (Array.isArray(l) ? l : l.agents ?? []).map((a) => a.id).join(); }));
    await x.locator('.window-rail-button[aria-label="OpenDive"]').first().click(); await wait(1500); console.log("OpenDive page after it:", (await inside(`document.querySelector(".view")?.innerText`))?.slice(0, 60).replace(/\s+/g, " "));
  } else if (what === "pages") {
    const names = await x.locator(".window-rail-button").evaluateAll((l) => l.map((e) => e.getAttribute("aria-label") ?? e.textContent));
    console.log("menu:", names.join(", "));
    const look = async (name) => {
      await wait(1300);
      const own = await x.evaluate(() => !!document.querySelector(".xray-frame[data-shown]"));
      const text = own ? await inside(`document.querySelector(".view, main")?.innerText ?? document.body.innerText`) : await x.evaluate(() => [...document.querySelectorAll(".conversation-panel, .window-page, main, [role=dialog]")].filter((e) => e.offsetParent && e.getAttribute("aria-hidden") !== "true").map((e) => e.innerText).join(" "));
      const trouble = await x.evaluate(() => [...document.querySelectorAll('.xray-frame-problem, [role="alert"]')].filter((e) => e.offsetParent).map((e) => e.innerText).join(" "));
      console.log((text ?? "").trim().length > 20 && !trouble ? "ok " : "BAD", name, own ? "(X-RAY)" : "(app)", JSON.stringify((text ?? "").trim().replace(/\s+/g, " ").slice(0, 90)), trouble); shot(name.toLowerCase().replace(/\W+/g, "-"));
      if ((text ?? "").trim().length <= 20 || trouble) failed ||= `${name} did not open`;
    };
    for (const name of names) {
      if (!name || /^more/i.test(name)) continue;
      const button = x.locator(".window-rail-button").nth(names.indexOf(name));
      if (!(await button.isVisible())) { console.log("hidden", name); continue; }
      await button.click().catch((e) => { failed ||= `${name}: ${e.message.split("\n")[0]}`; }); await look(name); await x.keyboard.press("Escape");
    }
    const more = x.locator('.window-rail-button[aria-label="More"], .window-rail-button[aria-haspopup]').first();
    await more.click(); await wait(500);
    const items = await x.locator('[role="menuitem"]').evaluateAll((l) => l.map((e) => e.textContent.trim())); console.log("more:", items.join(", ")); await x.keyboard.press("Escape");
    for (const item of items) { await more.click(); await wait(400); await x.locator('[role="menuitem"]', { hasText: item }).first().click(); await look("more " + item); await x.keyboard.press("Escape"); }
  } else if (what === "keyboard") {
    for (let i = 0; i < 60 && (await x.evaluate(() => window.xrayHost.dive("state"))).running !== "ready"; i++) await wait(300);
    await x.locator('.window-rail-button[aria-label="OpenDive"]').first().click(); await wait(1200); shot("opendive"); await inside(`window.xray.opendive("talk")`); await wait(1300);
    const all = (await chromium.connectOverCDP(`http://127.0.0.1:${port}`)).contexts().flatMap((c) => c.pages()).filter((p) => p.url().includes("surface=dynamic-island"));
    let island; for (const p of all) if (await p.locator(".dive-ear").count()) island = p;
    if (!island) throw new Error("The island did not open.");
    const size = () => island.evaluate(() => { const r = document.querySelector(".dynamic-island-shell").getBoundingClientRect(); return `${Math.round(r.width)} x ${Math.round(r.height)}: ${document.querySelector(".dive-ear")?.innerText.replace(/\s+/g, " ")}, field ${!!document.querySelector(".dive-island input")}`; });
    console.log("listening:", await size()); if (process.env.CHECK_BOXES) console.log(await island.evaluate(() => [...document.querySelectorAll(".dynamic-island-toggle, .dynamic-island-ear-trailing, .dynamic-island-ear-trailing *")].map((e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return `${String(e.className.baseVal ?? e.className).slice(0, 60)} x ${Math.round(r.left)}-${Math.round(r.right)} ${c.display} ${c.overflow} cols ${c.gridTemplateColumns} pad ${c.paddingLeft}/${c.paddingRight}`; }).join("\n"))); await island.screenshot({ path: join(pictures, "island-small.png") });
    // The look of every part of the island, to compare two builds with: CHECK_LOOK=<file>
    const look = (when) => { if (!process.env.CHECK_LOOK) return; return island.evaluate(() => [...document.querySelectorAll("html, body, .dynamic-island, .dynamic-island *")].flatMap((e) => [null, "::before", "::after"].map((part) => { const c = getComputedStyle(e, part); if (part && c.content === "none") return ""; return `${e.tagName}.${e.className.baseVal ?? e.className}${part ?? ""} ` + ["background-color", "background-image", "border", "border-radius", "box-shadow", "backdrop-filter", "color", "font", "padding", "margin", "mask", "clip-path", "filter", "opacity"].map((k) => `${k}:${c.getPropertyValue(k)}`).join(";"); }).filter(Boolean)).join("\n")).then((t) => writeFileSync(`${process.env.CHECK_LOOK}-${when}.txt`, t)); };
    await look("small");
    await island.locator(".dynamic-island-toggle").first().click(); await wait(900); console.log("after the keyboard:", await size()); await island.screenshot({ path: join(pictures, "island-typing.png") }); await look("open");
    await island.locator(".dive-island input").fill("volume up"); console.log("typed:", await island.locator(".dive-island input").inputValue());
  } else if (what === "whole") {
    const front = (...a) => { try { return execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/window-front.ps1"), ...a], { windowsHide: true }).toString().trim(); } catch { return "busy"; } };
    for (let i = 0; i < 60 && (await x.evaluate(() => window.xrayHost.dive("state"))).running !== "ready"; i++) await wait(300);
    if (front() !== "idle") throw new Error("Somebody is using the computer.");
    const chrome = await chromium.launch({ channel: "chrome", headless: false, args: ["--start-fullscreen", "--kiosk", "--no-first-run"], ignoreDefaultArgs: ["--enable-automation"] });
    try {
      const page = await (await chrome.newContext({ viewport: null })).newPage(); await page.setContent(`<title>OpenDive test page</title><body style="margin:0;height:100vh;box-sizing:border-box;background:#fff;color:#111;font:22px sans-serif;padding:120px 160px"><h2>Guest list</h2><p><input id=n aria-label=Name placeholder=Name style="font:inherit;padding:10px"> <button style="font:inherit;padding:10px 24px" onclick="if(n.value){l.innerHTML+='<li>'+n.value;did.push(n.value);n.value=''}">Add</button></p><ul id=l></ul><p><button style="font:inherit;padding:10px 24px" onclick="alert_.textContent='Printed'">Print list</button> <span id=alert_></span></p><script>window.did=[]</script>`);
      const cdp = await page.context().newCDPSession(page), { windowId } = await cdp.send("Browser.getWindowForTarget"); await cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "fullscreen" } });
      await page.bringToFront(); await wait(700); front("-Title", "OpenDive test page"); await wait(400);
      await createRequire(join(root, "apps/desktop/package.json"))("esbuild").build({ stdin: { contents: 'export { openEyes } from "./electron/diveDriver.ts";', resolveDir: join(root, "apps/desktop") }, bundle: true, platform: "node", format: "cjs", external: ["node-pty", "electron"], outfile: join(dir, "eyes.cjs"), logLevel: "error" });
      const home = join(dir, "data", "opendive", "engine"), eyes = createRequire(import.meta.url)(join(dir, "eyes.cjs")).openEyes({ command: process.env.XRAY_DIVE_EXE ?? join(root, "opendive/target/release/deskdive.exe"), args: ["--config", join(home, "deskdive.toml"), "mcp"], env: { OPENDIVE_HOME: home } }), look = await eyes.look(8000); eyes.stop();
      const win = await page.evaluate(() => [innerWidth * devicePixelRatio, innerHeight * devicePixelRatio]); if (!look?.bounds || Math.abs(win[0] - look.bounds.width) > 2 || Math.abs(win[1] - look.bounds.height) > 2) throw new Error("The test page does not cover the screen, so no model is asked.");
      const all = async () => (await chromium.connectOverCDP(`http://127.0.0.1:${port}`)).contexts().flatMap((c) => c.pages()), island = (await all()).find((p) => p.url().includes("surface=dynamic-island"));
      await island.evaluate(() => { window.heard = []; window.xrayHost.onDive((n) => { if (n.event) window.heard.push({ ...n.event, t: Math.round(performance.now()) }); }); });
      const small = async (name) => { await island.screenshot({ path: join(pictures, name + ".png") }).catch(() => {}); console.log(name + ":", await island.evaluate(() => { const r = document.querySelector(".dynamic-island-shell")?.getBoundingClientRect(); return `${Math.round(r?.width)} x ${Math.round(r?.height)} ${document.querySelector(".dive-ear")?.innerText.replace(/\s+/g, " ")} stop ${!!document.querySelector(".dive-stop")}`; })); };
      const say = async (goal, picture) => { const n = await island.evaluate(() => window.heard.filter((e) => e.ev === "task_done").length), t = performance.now(); await island.evaluate((goal) => window.xrayHost.dive("run", { goal }), goal); if (picture) { await wait(1500); await small(picture); } while (performance.now() - t < 40000 && await island.evaluate(() => window.heard.filter((e) => e.ev === "task_done").length) <= n) await wait(100); await wait(400); console.log(`${Math.round(performance.now() - t - 400)} ms:`, goal, "->", await island.evaluate(() => JSON.stringify(window.heard.at(-1)))); };
      const canvas = async (name) => { const c = (await all()).find((p) => p.url().startsWith("data:text/html")); if (!c) return console.log(name + ": no notes window"); await c.evaluate(() => { document.body.style.background = "#8fa3b8"; }); await c.screenshot({ path: join(pictures, name + ".png") }); await c.evaluate(() => { document.body.style.background = ""; }); console.log(name + ":", await c.evaluate(() => [...document.querySelectorAll(".say,.note,.label")].map((e) => `${e.className}: ${e.textContent}`).join(" | ") + ` | marks ${document.getElementById("marks").childElementCount}`)); };
      await say("Add Ada Lovelace, Alan Turing, Grace Hopper and Edsger Dijkstra to the guest list.", "island-working"); console.log("page:", await page.evaluate(() => did.join(", "))); if ((await page.evaluate(() => did.length)) !== 4) failed ||= "The list is not complete";
      await say("How do I print this list? Only show me."); await canvas("notes"); await say("How many guests are there? Tell me."); await canvas("answer"); await say("Clear your notes."); await canvas("cleared");
      // the stop square in the small island
      const t = performance.now(); await island.evaluate(() => window.xrayHost.dive("run", { goal: "Add the numbers from one to thirty to the list as words, one after the other." })); await wait(3500); await island.locator(".dive-stop").click({ timeout: 3000 }); await wait(600); const n = await page.evaluate(() => did.length); await wait(2500); const later = await page.evaluate(() => did.length); console.log("stopped after", n - 4, "more; later", later - 4, await island.evaluate(() => JSON.stringify(window.heard.at(-1)))); if (later !== n) failed ||= "It went on after the stop"; await small("island-after"); void t;
    } finally { await chrome.close().catch(() => {}); }
  } else {
    // The whole way of the voice, twice in one conversation, with a model that is made up and runs here: nothing leaves this computer.
    let state; for (let i = 0; i < 60; i++) { state = await x.evaluate(() => window.xrayHost.dive("state")); if (state.running === "ready") break; await wait(300); }
    console.log("OpenDive:", state.running, "| thinks:", state.model.name || "nobody");
    await x.locator('.window-rail-button[aria-label="OpenDive"]').first().click(); await wait(1000); await inside(`window.xray.opendive("talk")`); await wait(1200);
    const all = (await (await chromium.connectOverCDP(`http://127.0.0.1:${port}`)).contexts()).flatMap((c) => c.pages()).filter((p) => p.url().includes("surface=dynamic-island"));
    let island; for (const p of all) if (await p.locator(".dive-ear").count()) island = p;
    if (!island) throw new Error("The island did not open.");
    await island.evaluate(() => { window.heard = []; window.xrayHost.onDive((n) => { if (n.event) window.heard.push(n.event); }); });
    const load = island.getByRole("button", { name: /download and listen/i }); if (await load.count()) { console.log("speech files are missing: loading them"); await load.click(); }
    const ends = () => island.evaluate(() => window.heard.filter((e) => e.ev === "task_done").length), says = async () => (await island.locator(".dive-island, .dive-ear").first().innerText({ timeout: 500 }).catch(() => "closed")).replace(/\s+/g, " ").slice(0, 120);
    await island.screenshot({ path: join(pictures, "island-listening.png") });
    let seen = 0; const until = Date.now() + Number(process.env.CHECK_TIME ?? 60000);
    while (Date.now() < until && seen < 2) { await wait(400); const n = await ends(); if (n > seen) { seen = n; await wait(400); await island.screenshot({ path: join(pictures, `island-answer-${n}.png`) }); console.log(`answer ${n}:`, await says()); } }
    console.log("told:", (await island.evaluate(() => window.heard.map((e) => `${e.ev}${e.goal ? ` "${e.goal}"` : ""}${e.note ? ` -> ${e.note}` : ""}`))).join(" | ")); console.log("asked the model:", asked.length, "times; pictures in it:", asked.some((a) => /image/.test(a)));
    if (seen < 2) failed = "The conversation did not go on after the first answer: " + await says();
    // closed: the microphone is shut and nothing more is heard
    await island.evaluate(() => { window.open_ = 0; const m = navigator.mediaDevices, g = m.getUserMedia.bind(m); m.getUserMedia = (o) => { window.open_++; return g(o); }; });
    await x.evaluate(() => window.xrayHost.dive("stop")); await wait(500); if (!(await island.locator(".dive-island").count())) { await island.locator(".dynamic-island-toggle").first().click(); await wait(700); }
    await island.screenshot({ path: join(pictures, "island-open.png") }); const shut = island.getByRole("button", { name: "Close", exact: true }); // the microphone is open, so the next request may have begun
    for (let i = 0; i < 12 && await island.locator(".dive-island, .dive-ear").count(); i++) { await x.evaluate(() => window.xrayHost.dive("stop")); await wait(150); if (!(await island.locator(".dive-island").count())) await island.locator(".dynamic-island-toggle").first().click({ timeout: 2000 }).catch(() => {}); await shut.click({ timeout: 800 }).catch(() => {}); await wait(500); }
    await wait(300); const n = await ends(); await wait(5000);
    if (await island.evaluate(() => window.open_) > 1 || await ends() > n) failed ||= "It went on listening after it was closed"; else console.log("closed: it does not listen any more");
  }
  if (problems.length) console.log("console:", [...new Set(problems)].slice(0, 10).join("\n  "));
} catch (e) { failed = e.message.split("\n")[0]; }
const log = join(dir, "logs", "main", "main.log"); if (existsSync(log)) { const bad = readFileSync(log, "utf8").split("\n").filter((l) => / (ERROR|WARN) /.test(l)); console.log("log:", bad.length ? bad.map((l) => l.slice(0, 260)).slice(0, 12).join("\n  ") : "clean"); }
spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); await wait(1200);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows cleans the temp folder */ }
if (failed) { console.error("Failed: " + failed); process.exit(1); }
process.exit(0);
