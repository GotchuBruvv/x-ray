// OpenDive from the phone, in this copy of X-RAY: pairs a second Chrome as the phone, sends a typed and a spoken request, and checks the steps,
// the pictures of the screen, Stop and what happens when the permission is taken away. The model is made up and runs here; it only moves the mouse a little.
// Run after a build: node scripts/phone-dive-check.mjs <folder for pictures> <recording.wav, 16 kHz mono> <word that has to be in what was heard; names can be spelled in more than one way>
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url)), [pictures, recording, word] = process.argv.slice(2), port = Number(process.env.CHECK_PORT ?? 9743), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), "xray-phonedive-")); mkdirSync(pictures, { recursive: true }); mkdirSync(join(dir, "data", "opendive"), { recursive: true });
const asked = []; let slow = false;
const model = createServer((q, a) => { let b = ""; q.on("data", (d) => { b += d; }); q.on("end", async () => {
  asked.push(b); a.writeHead(200, { "content-type": "text/event-stream" });
  const say = (delta, finish_reason = null) => a.write(`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", model: "made-up", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  if (slow) for (let i = 0; i < 40 && !a.destroyed; i++) { say({ content: "status Still at it\n" }); await wait(500); }
  say({ role: "assistant", content: asked.length % 2 ? "status Trying it\nmove 480 480\nmove 520 520\n" : "say It works from the phone.\ndone\n" }); say({}, "stop"); a.end("data: [DONE]\n\n");
}); }).listen(0, "127.0.0.1");
await new Promise((r) => model.once("listening", r));
writeFileSync(join(dir, "data", "settings.json"), JSON.stringify({ firstRunDone: true, roots: [], retentionDays: 7, retentionMB: 500, launchAtLogin: false, captureOnLaunch: false, hookProjects: [], remoteEnabled: false, browserEnabled: false, autoUpdate: false }));
writeFileSync(join(dir, "data", "opendive", "settings.json"), JSON.stringify({ accepted: 2, model: { kind: "http", url: `http://127.0.0.1:${model.address().port}/v1`, model: "made-up", remote: false, app: "", appModel: "", effort: "", live: "gemini", lockedKey: "" } }));
// a pause before and after what is said, as a person makes it
const wav = readFileSync(recording), at = wav.indexOf("data") + 8, quiet = Buffer.alloc(48000), sound = Buffer.concat([wav.subarray(0, at), quiet, wav.subarray(at), quiet, quiet, quiet]);
sound.writeUInt32LE(sound.length - at, at - 4); sound.writeUInt32LE(sound.length - 8, 4); writeFileSync(join(dir, "say.wav"), sound);
const app = spawn(join(root, "openbot/node_modules/electron/dist/electron.exe"), [join(root, "openbot"), `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`], { stdio: ["ignore", "pipe", "pipe"], cwd: join(root, "openbot"), env: { ...process.env, XRAY_REMOTE_PORT: "47691" } });
let log = "", phone, failed = ""; for (const s of [app.stdout, app.stderr]) s.on("data", (d) => { log += d; });
const until = async (what, test, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(200)) { const v = await test().catch(() => null); if (v) return v; } throw new Error("Never happened: " + what); };
try {
  const x = await until("the window", async () => { const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`), f = b.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes("index.html") && !p.url().includes("surface=")); if (!f) await b.close(); return f; }, 60000);
  x.setDefaultTimeout(20000);
  await x.getByRole("button", { name: /start with free models/i }).first().click(); await wait(900);
  for (let i = 0; i < 8; i++) { const next = x.getByRole("button", { name: /^next$/i }).first(); if (!await next.count()) break; await next.click(); await wait(900); }
  const open = x.getByRole("button", { name: /open x-ray/i }); if (await open.count()) await open.click();
  await x.locator(".window-rail-button").first().waitFor({ timeout: 60000 }); await wait(1500);
  await x.locator('.window-rail-button[aria-label="Phone"]').first().click();
  const target = await until("X-RAY's page", async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith("xray-app://")));
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description); };
  const inside = (expression) => { const n = ++id; ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } })); return Promise.race([new Promise((r) => waiting.set(n, r)), wait(20000)]); };
  await until("the button to pair a phone", () => inside(`(() => { const e = [...document.querySelectorAll("button")].find((e) => /connect a phone/i.test(e.innerText) && !e.disabled); e?.click(); return !!e; })()`));
  const link = await until("the pairing link", () => inside(`document.querySelector(".pair-link")?.textContent.trim() || null`));
  await until("OpenDive", async () => (await inside("window.xray.opendive('state')"))?.running === "ready", 40000);
  phone = await chromium.launch({ channel: "chrome", headless: true, args: [`--unsafely-treat-insecure-origin-as-secure=${new URL(link).origin}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${join(dir, "say.wav")}%noloop`] });
  const page = await (await phone.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  const shot = (name) => page.screenshot({ path: join(pictures, name + ".png") }).catch(() => {}), text = () => page.locator("body").innerText();
  await page.goto(link); const device = await until("the paired phone", async () => (await inside("window.xray.remoteDevices()"))?.[0]);
  if (!["bots", "start", "screen", "control", "dive"].every((w) => device[w] === true)) throw new Error("The phone did not get every right: " + JSON.stringify(device));
  await page.getByRole("tab", { name: "OpenDive" }).click(); await page.getByLabel("What should it do?").waitFor(); await wait(500); await shot("phone-dive"); console.log("open");
  const typed = Date.now(); await page.getByLabel("What should it do?").fill("Move the mouse a little"); await page.getByRole("button", { name: "Go", exact: true }).click();
  await until("the first step", async () => /Trying it|Moving/.test(await text())); console.log("first step on the phone after", Date.now() - typed, "ms"); await shot("phone-dive-working");
  await until("the end", async () => /It works from the phone/.test(await text())); await until("a picture", () => page.locator("img").first().evaluate((i) => i.naturalWidth > 300)); await wait(600); await shot("phone-dive-done");
  console.log("typed:", (await text()).replace(/\s+/g, " ").slice(0, 400), "| pictures", await page.locator("img").count());
  if (/image_url/.test(asked[0]) !== true) console.log("note: no picture was in the first request to the model");
  await page.getByRole("button", { name: "New" }).click(); await until("an empty page", async () => !/It works from the phone/.test(await text()));
  if (recording) {
    const began = Date.now(); await page.getByRole("button", { name: "Speak" }).click(); await wait(2200); await shot("phone-dive-listening");
    const heard = await until("what was heard", async () => page.getByRole("heading").last().innerText().then((t) => /opendive/i.test(t) ? "" : t), 45000); console.log("spoken:", heard, `(${Date.now() - began} ms with the talking)`);
    if (word && !heard.toLowerCase().includes(word.toLowerCase())) failed = "It understood something else";
    await until("the end of the spoken request", async () => /It works from the phone/.test(await text())); await wait(500); await shot("phone-dive-spoken"); await page.getByRole("button", { name: "New" }).click(); await wait(500);
  }
  slow = true; await page.getByLabel("What should it do?").fill("Work for a while"); await page.getByRole("button", { name: "Go", exact: true }).click(); await until("Stop", () => page.getByRole("button", { name: "Stop" }).isVisible()); await wait(1200);
  await page.getByRole("button", { name: "Stop" }).click(); await until("the stop", async () => /Stopped/.test(await text())); console.log("stopped from the phone");
  await inside(`window.xray.remoteControl(${JSON.stringify(device.id)}, false, "dive")`); await until("the note", async () => /OpenDive.*(off|not|turn|tick|allow)/is.test(await text()) && !await page.getByLabel("What should it do?").isVisible()); await wait(300); await shot("phone-dive-off"); console.log("closed when the permission was taken away");
  if (errors.length) console.log("page messages:", [...new Set(errors)].slice(0, 6));
  if (process.env.CHECK_PAGES) {
    const { execFileSync: run } = await import("node:child_process"), window = (name) => run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts/window-picture.ps1"), "-Id", String(app.pid), "-Out", join(pictures, name + ".png")], { windowsHide: true });
    window("desk-phone"); await x.locator('.window-rail-button[aria-label="OpenDive"]').first().click(); await wait(2500); window("desk-opendive");
    console.log("speech:", JSON.stringify(await inside("window.xray.speech('state')")).slice(0, 700)); console.log("usage:", JSON.stringify(await inside("window.xray.botUsage(7, null)")).slice(0, 700));
  }
} catch (e) { failed = e.message.split("\n")[0]; await phone?.contexts()[0]?.pages()[0]?.screenshot({ path: join(pictures, "phone-failed.png") }).catch(() => {}); }
await phone?.close().catch(() => {}); model.closeAllConnections?.(); model.close();
try { execFileSync("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* it has ended */ } await wait(1500);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows cleans the temp folder */ }
if (failed) { console.error("Failed: " + failed); console.error(log.split("\n").filter((l) => /error|voice|dive/i.test(l)).slice(-12).join("\n").slice(0, 2500)); process.exit(1); }
console.log("OpenDive works from the phone."); process.exit(0);
