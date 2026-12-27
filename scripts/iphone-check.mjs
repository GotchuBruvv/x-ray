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
const simulator = (...a) => { try { return execFileSync("xcrun", ["simctl", ...a], { encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "ignore"] }); } catch { return ""; } };
// Safari opens the page before anything drives it: its first start takes long, and the driver gives up on its inspector after ten seconds.
simulator("spawn", phone.udid, "defaults", "write", "com.apple.mobilesafari", "WebKitDeveloperExtrasEnabled", "-bool", "true"); simulator("openurl", phone.udid, host.link().split("#")[0].split("?")[0]); await wait(15000); simulator("io", phone.udid, "screenshot", join(pictures, "safari.png")); since("Safari has the page");
const { sessionId } = await send("POST", "/session", { capabilities: { alwaysMatch: { platformName: "iOS", "appium:bundleId": "com.apple.mobilesafari", "appium:noReset": true, "appium:forceAppLaunch": false, "appium:shouldTerminateApp": false, "appium:webviewConnectTimeout": 60000, "appium:webviewConnectRetries": 30, "appium:includeSafariInWebviews": true, "appium:automationName": "XCUITest", "appium:udid": phone.udid, "appium:deviceName": phone.name, "appium:forceSimulatorSoftwareKeyboardPresence": true, "appium:connectHardwareKeyboard": false, "appium:wdaLaunchTimeout": 600000, "appium:wdaConnectionTimeout": 600000, "appium:simulatorStartupTimeout": 600000, "appium:newCommandTimeout": 600, ...ready } } }).catch((e) => { console.log("FAIL the driver: " + e.message.split("\n")[0]); simulator("io", phone.udid, "screenshot", join(pictures, "no-driver.png")); process.exit(1); }); since("the driver is up");
const s = `/session/${sessionId}`, key = "element-6066-11e4-a52e-4f735466cecf", run = (script, args = {}) => send("POST", s + "/execute/sync", { script, args: [args] });
const page = (script) => send("POST", s + "/execute/sync", { script: `return (${script})`, args: [] });
const context = (name) => send("POST", s + "/context", { name }), shot = async (name) => writeFileSync(join(pictures, name + ".png"), Buffer.from(await send("GET", s + "/screenshot"), "base64"));
const until = async (what, test, ms = 30000) => { let last; for (const end = Date.now() + ms; Date.now() < end; await wait(250)) { try { const v = await test(); if (v) return v; } catch (e) { last = e; } } throw new Error(`Never happened: ${what}${last ? ` (${last.message.slice(0, 160)})` : ""}`); };
const find = (value, using = "-ios predicate string") => send("POST", s + "/element", { using, value }).then((e) => e[key]), rect = (e) => send("GET", `${s}/element/${e}/rect`), click = (e) => send("POST", `${s}/element/${e}/click`, {});
const box = (label) => until(label, () => find(`(type == "XCUIElementTypeTextView" OR type == "XCUIElementTypeTextField") AND label CONTAINS "${label}"`)), button = (label) => until(label, () => find(`label BEGINSWITH "${label}" AND visible == 1 AND type != "XCUIElementTypeStaticText"`));
const board = () => find(`type == "XCUIElementTypeKeyboard"`).then(rect).catch(() => null);
/** presses the keys themselves, one after the other, at the place where each one is */
const keys = new Map(), type = async (text) => { for (const c of text) {
  if (!keys.has(c)) keys.set(c, await until("the key " + c, () => find(`(type == "XCUIElementTypeKey" OR type == "XCUIElementTypeButton") AND (name == "${c === " " ? "space" : c}" OR name == "${c === " " ? "space" : c.toUpperCase()}")`).then(rect)));
  const k = keys.get(c); await run("mobile: tap", { x: k.x + k.width / 2, y: k.y + k.height / 2 }); await wait(150);
} };
/** what the keyboard gave to the page, letter by letter: a key that never came is not the fault of the page */
const listen = () => inPage(`(window.given = [], window.hears || (document.addEventListener("beforeinput", (e) => window.given.push([e.inputType, e.data]), true), window.hears = true), 1)`), given = () => inPage("window.given");
const typed = async (whole, last) => { const v = await inPage("document.activeElement.value"), g = await given(), came = g.filter(([t]) => t === "insertText").map(([, d]) => d).join(""); console.log(`     the keyboard gave ${JSON.stringify(came)}, the box has ${JSON.stringify(v)}${g.some(([t]) => t !== "insertText") ? ", also " + JSON.stringify(g.filter(([t]) => t !== "insertText")) : ""}`);
  if (!v.toLowerCase().endsWith(came.toLowerCase())) throw new Error("the box lost what the keyboard gave"); if (came.split(" ").length !== last.split(" ").length) throw new Error("a space is missing"); if (came.length < last.length - 1) throw new Error(`only ${came.length} of ${last.length} keys came`); return v; };
/** a button of the page's own bar: Safari has a "More" of its own below it */
const lowest = async (label) => { const all = await Promise.all((await send("POST", s + "/elements", { using: "-ios predicate string", value: `label == "${label}" AND visible == 1 AND type != "XCUIElementTypeStaticText"` })).map(async (e) => [e[key], await rect(e[key])])); const mine = all.filter(([, r]) => r.y > 400).sort((a, b) => a[1].y - b[1].y)[0]; if (!mine) throw new Error("not there"); return mine[0]; };
let failed = 0, web;
const step = async (what, test) => { try { await test(); console.log("ok   " + what); } catch (e) { failed++; console.log(`FAIL ${what}: ${e.message.split("\n")[0]}`); await shot("failed-" + failed).catch(() => {}); } };
const inPage = async (script) => { await context(web); try { return await page(script); } finally { await context("NATIVE_APP"); } };
/** the sizes Safari gives: innerHeight is not always the height without the keyboard */
const sizes = async (when) => console.log(`     ${when}: ` + JSON.stringify(await inPage("({ inner: innerHeight, client: document.documentElement.clientHeight, seen: Math.round(visualViewport.height), top: Math.round(visualViewport.offsetTop), scrolled: Math.round(scrollY), bar: !!document.querySelector('[role=tablist]') })")));
/** the whole text box is in sight: above the keyboard and inside what Safari shows, and the bar has given way */
const above = async (label) => {
  const k = await until("the keyboard", board), b = await rect(await box(label)); if (b.y < 40 || b.y + b.height > k.y + 2) throw new Error(`${label} at ${b.y} to ${b.y + b.height}, the keyboard begins at ${k.y}`);
  const p = await inPage("(() => { const b = document.activeElement.getBoundingClientRect(), v = visualViewport; return { name: document.activeElement.getAttribute('aria-label') ?? '', top: Math.round(b.top - v.offsetTop), bottom: Math.round(b.bottom - v.offsetTop), seen: Math.round(v.height), bar: !!document.querySelector('[role=tablist]') }; })()");
  if (!p.name.includes(label)) throw new Error(`the cursor is in ${JSON.stringify(p.name)}`);
  if (p.top < -1 || p.bottom > p.seen + 1) throw new Error(`${label} is at ${p.top} to ${p.bottom} of ${p.seen} that can be seen`); if (p.bar) throw new Error("the bar is there while typing");
};
/** the bar is back and at the bottom of the page */
const back = async () => { const [bottom, page] = await inPage("[document.querySelector('[role=tablist]')?.getBoundingClientRect().bottom ?? -1, visualViewport.offsetTop + visualViewport.height]"); if (Math.abs(bottom - page) > 40) throw new Error(`the bar ends at ${bottom} of ${page}`); };
try {
  await shot("driver"); web = await until("Safari's page", async () => (await send("GET", s + "/contexts")).find((c) => /^WEBVIEW/.test(c)), 180000); since("the inspector is there");
  // Only now the link to pair: it holds for two minutes, and the first start of Safari can take longer.
  await until("the page without a pairing", () => inPage(`document.body.innerText.includes("PAIR") || document.body.innerText.includes("Pair")`), 300000); since("the page is there");
  const link = host.link(); await inPage(`(setTimeout(() => { history.replaceState(null, "", ${JSON.stringify(link)}); location.reload(); }, 50), 1)`); await wait(3000);
  await until("the page", () => inPage(`!!document.querySelector('[role=tab][aria-label=Build]')`), 90000);
  await shot("open"); await click(await button("Build"));
  await step("the keyboard opens and the text box is in sight", async () => { await sizes("before"); await click(await box("What should be built")); await wait(1500); await shot("keyboard"); await sizes("typing"); await above("What should be built"); });
  await step("the space bar types spaces and the keyboard stays", async () => {
    await listen(); await type("add a dark mode "); await shot("spaces-0"); await wait(3000); await shot("spaces-3"); await wait(12000); await shot("spaces-15"); await typed("", "add a dark mode "); await above("What should be built");
  });
  await step("a lost connection does not close the keyboard", async () => { await listen(); host.cut(); await type("for the "); await wait(3500); await type("shop"); const v = await typed("", "for the shop"); if (!/^ad+ a dark mode /i.test(v)) throw new Error("what was typed before is gone"); await shot("after-cut"); await above("What should be built"); });
  await step("the bar is away while typing and at the bottom afterwards, and answers the first touch", async () => {
    if (await inPage("!!document.querySelector('[role=tablist]')")) throw new Error("the bar is there while typing"); await inPage("document.activeElement.blur()"); await until("no keyboard", async () => !await board()); await wait(600); await shot("closed"); await wait(6000); await shot("closed-6");
    await back();
    for (const t of ["Home", "Bots", "More", "Build"]) { await click(await until(t, () => lowest(t))); await until(t + " is open", () => inPage(`document.querySelector('[role=tab][aria-selected=true]')?.getAttribute('aria-label') === '${t}'`), 5000); }
  });
  await step("a task is added to a build", async () => {
    await inPage(`document.querySelector('[role=button][aria-label^="shop, "]').scrollIntoView({ block: "center" })`); const name = await inPage(`document.querySelector('[role=button][aria-label^="shop, "]').getAttribute("aria-label")`); await click(await until(name, () => find(`label == "${name}" AND type != "XCUIElementTypeStaticText"`))); await until("the list", () => inPage(`!!document.querySelector('[aria-label="New task"]')`));
    await inPage(`document.querySelector('[aria-label="New task"]').scrollIntoView({ block: "center" })`); await click(await box("New task")); await wait(1500); await shot("task"); await sizes("typing"); await above("New task"); await listen(); await type("bigger title"); await typed("", "bigger title"); await shot("task-typed"); await above("New task");
    await click(await until("Add", () => find(`label == "Add" AND visible == 1 AND type == "XCUIElementTypeButton" AND enabled == 1`))); await until("the task at the computer", () => host.seen.some((a) => a.what === "add" && /^big+er title$/i.test(a.text)), 8000); await wait(500); await shot("task-added"); if (!await board()) throw new Error("the keyboard closed");
  });
  await step("the keyboard opens again and again, and each time the box is above it and the bar is away", async () => {
    for (let i = 1; i <= 4; i++) {
      await inPage("document.activeElement.blur()"); await until("no keyboard", async () => !await board()); await wait(700); await sizes(`closed ${i}`); await back();
      await inPage(`document.querySelector('[aria-label="New task"]').scrollIntoView({ block: "${i % 2 ? "end" : "center"}" })`); await click(await box("New task")); await wait(1500); await shot(`again-${i}`); await sizes(`typing ${i}`); await above("New task");
    }
  });
} catch (e) { failed++; console.log("FAIL " + e.message.split("\n")[0]); await shot("failed").catch(() => {}); }
await send("DELETE", s).catch(() => {}); await host.stop();
console.log(failed ? `${failed} failed` : "The phone page works on this iPhone."); process.exit(failed ? 1 : 0);
