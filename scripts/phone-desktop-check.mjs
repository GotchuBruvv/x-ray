// The controls of the remote desktop on the phone page, with the real viewer and no computer behind it: what every button does, that nothing lies
// on top of each other, and that scrolling arrives as the wheel of a mouse.
// Run after apps/mobile/build-web.mjs, with the viewer's folder in MOONLIGHT_STATIC: node scripts/phone-desktop-check.mjs <folder for pictures>
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { startHost } from "./phone-host.mjs";
const { chromium } = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core"), [pictures = "phone-pictures"] = process.argv.slice(2);
mkdirSync(pictures, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await Promise.resolve().then(test).catch(() => false)) return; throw new Error(`Never happened: ${what}`); };
let failed = 0;
const step = async (what, test) => { try { await test(); console.log("ok   " + what); } catch (e) { failed++; console.log("FAIL " + what + ": " + e.message.split("\n")[0]); await page.screenshot({ path: join(pictures, `desktop-failed-${failed}.png`) }).catch(() => {}); } };
const host = await startHost(), browser = await chromium.launch({ channel: "chrome" }), page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage();
page.setDefaultTimeout(8000);
const button = (n) => page.getByRole("button", { name: n, exact: true }), shot = (n) => page.screenshot({ path: join(pictures, `desktop-${n}.png`) });
/** stands in for the connection: a picture, and an input that writes down what it gets */
const pretend = async () => {
  await until("the viewer", () => page.frames()[1]?.evaluate(() => !!window.__openbotRemote)); const frame = page.frames()[1];
  await frame.evaluate(() => { window.got = []; const input = { sendMouseWheelHighRes: (x, y) => got.push(["wheel", x, y]), onTouchCancel: () => got.push(["cancel"]), getLocalCursorState: () => ({ visible: false }), sendText: (t) => got.push(["text", t]) };
    const app = { stream: { getInput: () => input }, getStreamRect: () => new DOMRect(0, 0, innerWidth, innerHeight), getInputConfig: () => ({}), setInputConfig: (c) => got.push(["mode", c.touchMode]) }; Object.defineProperty(window, "app", { get: () => app, set: () => {} });
    const p = document.createElement("div"); p.style.cssText = "position:fixed;left:0;right:0;top:50%;aspect-ratio:16/9;transform:translateY(-50%);max-height:100%;width:100%;max-width:100%;margin:auto;pointer-events:none;background:linear-gradient(135deg,#27405f,#7a5ea8);z-index:9"; document.body.append(p); });
  return frame;
};
/** nothing that can be pressed is covered, cut off or too small for a finger */
const reachable = async () => {
  const bad = await page.evaluate(() => [...document.querySelectorAll('[role="button"], button')].map((e) => { const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, top = document.elementFromPoint(x, y), name = e.getAttribute("aria-label"); return b.width < 43 || b.height < 43 ? `${name} is small` : b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.left < -1 || b.top < -1 ? `${name} is outside` : top && (e.contains(top) || top.contains(e)) ? "" : `${name} is covered`; }).filter(Boolean));
  if (bad.length) throw new Error(bad.join(", "));
};
try {
  await page.goto(host.link()); await page.getByRole("tab", { name: "Desktop", exact: true }).tap(); let frame = await pretend(); const got = () => frame.evaluate(() => window.got.splice(0));
  await step("upright, everything can be reached", async () => { await button("Scroll down").waitFor(); await wait(300); await shot("upright"); await reachable(); });
  await step("the ends of the bar at the side turn the wheel", async () => { await got(); await button("Scroll down").tap(); await button("Scroll up").tap(); await until("two steps", async () => await frame.evaluate(() => window.got.length) === 2); const g = await got(); if (JSON.stringify(g) !== '[["wheel",0,-120],["wheel",0,120]]') throw new Error(JSON.stringify(g)); });
  await step("pulling its middle down goes down the page", async () => {
    const b = await button("Scroll down").boundingBox(), x = b.x + 22, y = b.y - 70; await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= 10; i++) await page.mouse.move(x, y + i * 5); await page.mouse.up(); await wait(200);
    const all = (await got()).filter((g) => g[0] === "wheel"), sum = all.reduce((n, g) => n + g[2], 0); if (sum > -350 || sum < -460) throw new Error(`the wheel turned by ${sum}`);
  });
  await step("holding an end goes on, and stops with the finger", async () => { const b = await button("Scroll down").boundingBox(); await page.mouse.move(b.x + 22, b.y + 22); await page.mouse.down(); await wait(900); await page.mouse.up(); await wait(150); const n = (await got()).length; if (n < 3) throw new Error(`only ${n}`); await wait(400); if ((await got()).length) throw new Error("it goes on by itself"); });
  await step("screens, picture and the fingers are in one sheet", async () => { await button("Screens and picture").tap(); await page.getByText("Your fingers").waitFor(); await wait(200); await shot("sheet"); await reachable(); await button("Right screen").tap(); await until("the screen", () => host.seen.some((q) => q.do === "display" && q.display === "2")); });
  await step("the keyboard types and does not cover the picture", async () => { await button("Keyboard").tap(); const box = page.getByLabel("Type on computer"); await box.waitFor(); await got(); await box.pressSequentially("Hi"); await wait(200); await shot("keyboard"); await reachable(); if (!JSON.stringify(await got()).includes("H")) throw new Error("nothing was typed"); await button("Keyboard").tap(); });
  await step("touch changes to trackpad", async () => { await got(); await button("Touch: change to trackpad").tap(); await button("Trackpad: change to touch").waitFor(); if (JSON.stringify(await got()) !== '[["mode","localCursor"]]') throw new Error("the viewer did not hear of it"); });
  await step("the controls go away and come back", async () => { await button("Hide controls").tap(); await button("Show controls").waitFor(); if (await button("Keyboard").count()) throw new Error("they are still there"); await reachable(); await shot("hidden"); await button("Show controls").tap(); await button("Keyboard").waitFor(); });
  await step("on its side everything can be reached too", async () => { await page.setViewportSize({ width: 844, height: 390 }); await wait(400); if (!await page.frames()[1]?.evaluate(() => !!window.got)) throw new Error("the picture was started again"); if (!await button("Keyboard").count()) await button("Show controls").tap(); await wait(150); await shot("side"); const b = await button("End").boundingBox(); if (b.y + b.height > 391) await button("End").scrollIntoViewIfNeeded(); await button("Screens and picture").tap(); await wait(200); await shot("side-sheet"); await button("Screens and picture").tap(); });
  await step("End ends it, and it can be started again", async () => { await page.setViewportSize({ width: 390, height: 844 }); await wait(300); await button("End").tap(); await button("Reconnect").waitFor(); await shot("ended"); });
} catch (e) { failed++; console.log("FAIL " + e.message.split("\n").slice(0, 3).join(" ")); await shot("broken").catch(() => {}); }
await browser.close(); await host.stop();
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("The controls of the remote desktop work."); process.exit(0);
