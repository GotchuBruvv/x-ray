// Types with the real keyboard of an iPhone simulator into the phone page in Safari: the space bar, a lost connection while typing,
// the bar at the bottom, and a new task. Runs on a Mac with Xcode, with Appium on port 4723: node scripts/iphone-check.mjs <folder for pictures>
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { startHost } from "./phone-host.mjs";
const pictures = process.argv[2] ?? "iphone-pictures", wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(pictures, { recursive: true });
const all = JSON.parse(execFileSync("xcrun", ["simctl", "list", "devices", "available", "-j"], { encoding: "utf8" })).devices;
const phones = Object.entries(all).filter(([k]) => /iOS/.test(k)).sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true })).flatMap(([os, l]) => l.filter((d) => /^iPhone \d+$/.test(d.name)).map((d) => ({ ...d, os }))), phone = phones[0];
if (!phone) throw new Error("There is no iPhone simulator here.");
console.log("phone:", phone.name, phone.os.split(".").pop());
const host = await startHost(), base = "http://127.0.0.1:4723";
// fetch gives up after five minutes, and the first start of a simulator can take longer
const send = (method, path, body) => new Promise((done, fail) => {
  const text = body ? JSON.stringify(body) : "", q = request(base + path, { method, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(text) }, timeout: 1200_000 }, (a) => { let d = ""; a.on("data", (x) => { d += x; }); a.on("end", () => { try { const v = JSON.parse(d).value; a.statusCode < 400 ? done(v) : fail(new Error(v?.message ?? String(a.statusCode))); } catch (e) { fail(e); } }); });
  q.on("error", fail); q.on("timeout", () => q.destroy(new Error(`No answer to ${path}`))); q.end(text);
});
const clock = Date.now(), since = (what) => console.log(`${what} after ${Math.round((Date.now() - clock) / 1000)} s`);
try { execFileSync("xcrun", ["simctl", "boot", phone.udid]); } catch { /* it runs already */ }
execFileSync("xcrun", ["simctl", "bootstatus", phone.udid], { stdio: "ignore", timeout: 900_000 }); since("the simulator is up");
const ready = process.env.WDA && existsSync(process.env.WDA) ? { "appium:usePreinstalledWDA": true, "appium:prebuiltWDAPath": process.env.WDA } : {};
const { sessionId } = await send("POST", "/session", { capabilities: { alwaysMatch: { platformName: "iOS", browserName: "Safari", "appium:automationName": "XCUITest", "appium:udid": phone.udid, "appium:deviceName": phone.name, "appium:forceSimulatorSoftwareKeyboardPresence": true, "appium:connectHardwareKeyboard": false, "appium:wdaLaunchTimeout": 600000, "appium:wdaConnectionTimeout": 600000, "appium:simulatorStartupTimeout": 600000, "appium:newCommandTimeout": 600, "appium:nativeWebTap": true, ...ready } } }); since("Safari is up");
const s = `/session/${sessionId}`, key = "element-6066-11e4-a52e-4f735466cecf", run = (script, args = {}) => send("POST", s + "/execute/sync", { script, args: [args] });
const page = (script) => send("POST", s + "/execute/sync", { script: `return (${script})`, args: [] });
const context = (name) => send("POST", s + "/context", { name }), shot = async (name) => writeFileSync(join(pictures, name + ".png"), Buffer.from(await send("GET", s + "/screenshot"), "base64"));
const until = async (what, test, ms = 30000) => { let last; for (const end = Date.now() + ms; Date.now() < end; await wait(250)) { try { const v = await test(); if (v) return v; } catch (e) { last = e; } } throw new Error(`Never happened: ${what}${last ? ` (${last.message.slice(0, 160)})` : ""}`); };
const find = (value, using = "-ios predicate string") => send("POST", s + "/element", { using, value }).then((e) => e[key]), rect = (e) => send("GET", `${s}/element/${e}/rect`), click = (e) => send("POST", `${s}/element/${e}/click`, {});
const box = (label) => until(label, () => find(`(type == "XCUIElementTypeTextView" OR type == "XCUIElementTypeTextField") AND label CONTAINS "${label}"`)), button = (label) => until(label, () => find(`label BEGINSWITH "${label}" AND visible == 1 AND type != "XCUIElementTypeStaticText"`));
const board = () => find(`type == "XCUIElementTypeKeyboard"`).then(rect).catch(() => null);
/** presses the keys themselves, one after the other */
const type = async (text) => { for (const c of text) { const e = await until("the key " + c, () => find(`(type == "XCUIElementTypeKey" OR type == "XCUIElementTypeButton") AND (name == "${c === " " ? "space" : c}" OR name == "${c === " " ? "space" : c.toUpperCase()}")`)); await click(e); } };
let failed = 0, web;
const step = async (what, test) => { try { await test(); console.log("ok   " + what); } catch (e) { failed++; console.log(`FAIL ${what}: ${e.message.split("\n")[0]}`); await shot("failed-" + failed).catch(() => {}); } };
const inPage = async (script) => { await context(web); try { return await page(script); } finally { await context("NATIVE_APP"); } };
/** the text box is in sight and above the keyboard */
const above = async (label) => { const k = await until("the keyboard", board), b = await rect(await box(label)); if (b.y < 40 || b.y + Math.min(b.height, 46) > k.y + 2) throw new Error(`${label} at ${b.y} to ${b.y + b.height}, the keyboard begins at ${k.y}`); };
try {
  web = await send("GET", s + "/context"); await send("POST", s + "/url", { url: host.link() }); await until("the page", () => page(`!!document.querySelector('[role=tab][aria-label=Build]')`), 60000); await context("NATIVE_APP");
  await shot("open"); await click(await button("Build"));
  await step("the keyboard opens and the text box is in sight", async () => { await click(await box("What should be built")); await wait(1500); await shot("keyboard"); await above("What should be built"); });
  await step("the space bar types spaces and the keyboard stays", async () => {
    await type("add a dark mode "); await wait(500); await shot("spaces"); const v = await inPage("document.activeElement.value"); if (!/^add a dark mode $/i.test(v)) throw new Error(JSON.stringify(v)); await above("What should be built");
  });
  await step("a lost connection does not close the keyboard", async () => { host.cut(); await type("for the "); await wait(3500); await type("shop"); const v = await inPage("document.activeElement.value"); if (!/^add a dark mode for the shop$/i.test(v)) throw new Error(JSON.stringify(v)); await above("What should be built"); });
  await step("the bar is away while typing and at the bottom afterwards, and answers the first touch", async () => {
    if (await inPage("!!document.querySelector('[role=tablist]')")) throw new Error("the bar is there while typing"); await inPage("document.activeElement.blur()"); await until("no keyboard", async () => !await board()); await wait(600); await shot("closed");
    const [bottom, page] = await inPage("[document.querySelector('[role=tablist]').getBoundingClientRect().bottom, innerHeight]"); if (Math.abs(bottom - page) > 40) throw new Error(`the bar ends at ${bottom} of ${page}`);
    for (const t of ["Home", "Bots", "More", "Build"]) { await click(await until(t, () => find(`label == "${t}" AND visible == 1 AND type != "XCUIElementTypeStaticText"`))); await until(t + " is open", () => inPage(`document.querySelector('[role=tab][aria-selected=true]')?.getAttribute('aria-label') === '${t}'`), 5000); }
  });
  await step("a task is added to a build", async () => {
    await inPage(`document.querySelector('[aria-label^="shop, "]').scrollIntoView({ block: "center" })`); await click(await button("shop, ")); await until("the list", () => inPage(`!!document.querySelector('[aria-label="New task"]')`));
    await inPage(`document.querySelector('[aria-label="New task"]').scrollIntoView({ block: "center" })`); await click(await box("New task")); await wait(1500); await shot("task"); await above("New task"); await type("bigger title"); await shot("task-typed"); await above("New task");
    await click(await until("Add", () => find(`label == "Add" AND visible == 1 AND type == "XCUIElementTypeButton" AND enabled == 1`))); await until("the task at the computer", () => host.seen.some((a) => a.what === "add" && /^bigger title$/i.test(a.text)), 8000); await wait(500); await shot("task-added"); if (!await board()) throw new Error("the keyboard closed");
  });
} catch (e) { failed++; console.log("FAIL " + e.message.split("\n")[0]); await shot("failed").catch(() => {}); }
await send("DELETE", s).catch(() => {}); await host.stop();
console.log(failed ? `${failed} failed` : "The phone page works on this iPhone."); process.exit(failed ? 1 : 0);
