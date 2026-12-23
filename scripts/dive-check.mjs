// Starts this copy of X-RAY as on every day after OpenDive was switched on, opens every page of the menu, and then speaks to
// OpenDive through a made-up microphone. Run after a build: node scripts/dive-check.mjs <folder for pictures> [pages|voice|<request to type>] [spoken text]
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url)), [pictures, what = "pages", spoken = "Open Notepad, then type hello from my voice."] = process.argv.slice(2);
const port = Number(process.env.CHECK_PORT ?? 9671), dir = mkdtempSync(join(tmpdir(), "xray-dive-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(pictures, { recursive: true }); mkdirSync(join(dir, "data", "opendive"), { recursive: true });
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
const model = process.env.CHECK_MODEL ? { kind: "app", app: process.env.CHECK_MODEL, appModel: process.env.CHECK_MODEL === "claude-code" ? "sonnet" : "", effort: "low", url: "", model: "", remote: false, live: "gemini", lockedKey: "" } : undefined;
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
    await island.locator(".dynamic-island-toggle").first().click(); await wait(900); console.log("after the keyboard:", await size()); await island.screenshot({ path: join(pictures, "island-typing.png") });
    await island.locator(".dive-island input").fill("volume up"); console.log("typed:", await island.locator(".dive-island input").inputValue());
  } else {
    // A model gets to read the window in front. That must be an empty calculator and never something of the person's own.
    if (process.env.CHECK_MODEL) { execFileSync("cmd", ["/c", "start", "", "calc.exe"], { windowsHide: true }); await wait(2500); const front = execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type 'using System; using System.Text; using System.Runtime.InteropServices; public class F { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); }'; $s = New-Object Text.StringBuilder 200; [void][F]::GetWindowText([F]::GetForegroundWindow(), $s, 200); $s.ToString()`], { windowsHide: true }).toString().trim(); if (!/calculator/i.test(front)) throw new Error("Calculator is not in front, so no model is asked."); }
    let state; for (let i = 0; i < 100; i++) { state = await x.evaluate(() => window.xrayHost.dive("state")); if (state.running === "ready" && (!model || state.model.name)) break; await wait(300); }
    console.log("OpenDive:", state.running, "| model:", state.model.name || "none");
    await x.locator('.window-rail-button[aria-label="OpenDive"]').first().click(); await wait(1500); shot("opendive");
    await inside(what === "voice" ? `window.xray.opendive("talk")` : `window.xray.opendive("open", ${JSON.stringify(what)})`); await wait(900);
    const all = (await (await chromium.connectOverCDP(`http://127.0.0.1:${port}`)).contexts()).flatMap((c) => c.pages()).filter((p) => p.url().includes("surface=dynamic-island"));
    let island; for (const p of all) if (await p.locator(".dive-island, .dive-ear").count()) island = p;
    if (!island) throw new Error("The island did not open.");
    const cdp = await island.context().newCDPSession(island); await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false }); // the island closes when another window gets the keyboard, as it does for a person
    await island.evaluate((until) => { window.heard = []; window.until = until; window.sizes = []; setInterval(() => { const e = document.querySelector(".dynamic-island-shell"), r = e?.getBoundingClientRect(); const now = JSON.stringify([innerHeight, Math.round(r?.width ?? 0), Math.round(r?.height ?? 0), document.hasFocus()]); if (window.sizes.at(-1)?.[1] !== now) window.sizes.push([Math.round(performance.now()), now]); }, 100); window.xrayHost.onDive((n) => { if (n.event) window.heard.push(JSON.stringify(n.event)); }); }, process.env.CHECK_UNTIL ?? "");
    // The made-up microphone begins again each time it is opened, so what is said while OpenDive works comes from here. Without a second text it is silent.
    if (what === "voice") await island.evaluate((wav) => {
      const media = navigator.mediaDevices, first = media.getUserMedia.bind(media); let n = 0;
      media.getUserMedia = async (o) => { if (n++ === 0 && document.querySelector(".dive-island-question")) return first(o); const c = new AudioContext(), out = c.createMediaStreamDestination(); if (wav) { const s = c.createBufferSource(); s.buffer = await c.decodeAudioData(Uint8Array.from(atob(wav), (x) => x.charCodeAt(0)).buffer); s.connect(out); s.start(); } return out.stream; };
    }, later ? readFileSync(laterFile).toString("base64") : "");
    await island.screenshot({ path: join(pictures, "island-open.png") });
    if (what === "voice") {
      const load = island.getByRole("button", { name: /download and listen/i });
      if (await load.count()) { console.log("speech files are missing: loading them"); await load.click(); }
      for (let i = 0; i < 900 && !(await island.evaluate(() => window.heard.some((e) => e.includes("task_started")))); i++) { await wait(300); if (i % 30 === 3) console.log("  ", (await island.locator(".dive-island, .dive-ear").first().innerText({ timeout: 500 }).catch(() => "closed")).replace(/\n+/g, " | ").slice(0, 160)); if (i === 5) await island.screenshot({ path: join(pictures, "island-listening.png") }); const wrong = await island.locator('.dive-island [role="alert"]').allInnerTexts().catch(() => []); if (wrong.length) throw new Error("Island: " + wrong.join(" ")); }
    } else {
      if (process.env.CHECK_SHOW) await island.getByRole("button", { name: /show me/i }).click();
      await island.locator(".dive-island button[type=submit]").click();
    }
    if (process.env.CHECK_MID) { await wait(Number(process.env.CHECK_MID)); await island.screenshot({ path: join(pictures, "island-work.png") }); }
    if (process.env.CHECK_ANSWER) { const b = island.getByRole("button", { name: process.env.CHECK_ANSWER }); await b.waitFor({ timeout: 15000 }); await wait(900); await island.screenshot({ path: join(pictures, "island-asks.png") }); console.log("question:", (await island.locator(".dive-island").innerText()).replace(/\n+/g, " | "), "| window", await island.evaluate(() => innerHeight)); await b.click(); }
    for (let i = 0; i < 150 && !(await island.evaluate(() => window.heard.some((e) => e.includes("task_done") && (!window.until || e.includes(window.until))))); i++) await wait(200);
    await wait(300); await island.screenshot({ path: join(pictures, "island-done.png") });
    console.log("from the last sound to the request:", await island.evaluate(() => document.documentElement.dataset.heardMs ?? "typed"), "ms"); console.log("small island:", await island.evaluate(() => JSON.stringify([...document.querySelectorAll(".dive-ear, .dive-island, .dynamic-island-shell")].map((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); let o = 1; for (let p = e; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; return [e.className.slice(0, 60), Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), s.visibility, o, e.innerText.slice(0, 60)]; }))));
    const heard = await island.evaluate(() => window.heard); console.log(heard.filter((e) => !e.includes('"observed"')).join("\n"));
    if (process.env.CHECK_AFTER) { await wait(Number(process.env.CHECK_AFTER)); await island.screenshot({ path: join(pictures, "island-after.png") }); }
    if (process.env.CHECK_SIZES) console.log("window height, island width and height, focus:", (await island.evaluate(() => window.sizes)).map((x) => x.join(" ")).join("\n  "));
    if (!heard.some((e) => e.includes('"task_done"') && e.includes('"verified"'))) failed = "OpenDive did not reach a proven end";
  }
  if (problems.length) console.log("console:", [...new Set(problems)].slice(0, 10).join("\n  "));
} catch (e) { failed = e.message.split("\n")[0]; }
const log = join(dir, "logs", "main", "main.log"); if (existsSync(log)) { const bad = readFileSync(log, "utf8").split("\n").filter((l) => / (ERROR|WARN) /.test(l)); console.log("log:", bad.length ? bad.map((l) => l.slice(0, 260)).slice(0, 12).join("\n  ") : "clean"); }
spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); await wait(1200);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows cleans the temp folder */ }
if (failed) { console.error("Failed: " + failed); process.exit(1); }
process.exit(0);
