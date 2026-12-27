// The phone page in Safari's engine and in Chrome, against a pretend computer: typing with an open keyboard, a lost connection while typing,
// the bar at the bottom, and adding, changing and removing goals and tasks. The keyboard itself is only imitated here (see iphone-check.mjs for a real one).
// Run after apps/mobile/build-web.mjs: node scripts/phone-check.mjs <folder for pictures> [webkit|chromium ...]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { startHost } from "./phone-host.mjs";
const playwright = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core"), [pictures = "phone-pictures", ...names] = process.argv.slice(2);
mkdirSync(pictures, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 8000) => { let last; for (const end = Date.now() + ms; Date.now() < end; await wait(60)) { try { const v = await test(); if (v) return v; } catch (e) { last = e; } } throw new Error(`Never happened: ${what}${last ? ` (${last.message.split("\n")[0]})` : ""}`); };
/** an iPhone keyboard: the visible part gets shorter and Safari pushes the page up; the page itself keeps its height */
const keyboard = () => {
  const v = new EventTarget(); let open = 0, up = 0;
  Object.defineProperties(v, { width: { get: () => innerWidth }, height: { get: () => whole.call(window) - open }, offsetTop: { get: () => up }, offsetLeft: { value: 0 }, pageTop: { get: () => up }, scale: { value: 1.0000001 } });
  Object.defineProperty(window, "visualViewport", { configurable: true, value: v });
  const whole = Object.getOwnPropertyDescriptor(window, "innerHeight").get; let short = 0; Object.defineProperty(window, "innerHeight", { configurable: true, get: () => whole.call(window) - short });
  /** short: Safari makes innerHeight as short as the visible part, which it sometimes does when the keyboard opens again */
  window.keys = (height, pushed = 0, shorter = false, silent = false) => { open = height; up = pushed; short = shorter ? height : 0; if (silent) return; v.dispatchEvent(new Event("resize")); v.dispatchEvent(new Event("scroll")); };
  addEventListener("focusout", () => setTimeout(() => { if (open && !document.activeElement?.matches("input, textarea")) window.keys(0); }, 60));
};
let failed = 0;
async function run(name) {
  const host = await startHost(), browser = await playwright[name].launch(name === "chromium" ? { channel: "chrome" } : {}), say = (text) => console.log(`${name}: ${text}`);
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage(), errors = [];
  page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message));
  const shot = (what) => page.screenshot({ path: join(pictures, `${name}-${what}.png`) }), bar = page.getByRole("tablist"), tab = (t) => page.getByRole("tab", { name: t, exact: true });
  const inside = (box, top, bottom) => box && box.y >= top - 1 && box.y + box.height <= bottom + 1;
  const step = async (what, test) => { try { await test(); say("ok   " + what); } catch (e) { failed++; say("FAIL " + what + ": " + e.message.split("\n")[0]); await shot("failed-" + failed).catch(() => {}); } };
  try {
    await page.addInitScript(keyboard); await page.goto(host.link()); await tab("Build").tap(); await page.getByLabel("What should be built").waitFor();
    const text = page.getByLabel("What should be built");
    await step("a space, two spaces and a word stay as typed", async () => { await text.tap(); await page.keyboard.type("add  a dark mode "); if (await text.inputValue() !== "add  a dark mode ") throw new Error(JSON.stringify(await text.inputValue())); });
    await step("with the keyboard open the page sits in the visible part, and the bar gives way", async () => {
      await page.evaluate(() => keys(380, 120)); await until("the bar to go", async () => !await bar.count()); await wait(100);
      if (!inside(await text.boundingBox(), 120, 120 + 844 - 380)) throw new Error("the text box is outside: " + JSON.stringify(await text.boundingBox())); await shot("typing");
    });
    await step("a lost connection keeps the text, the cursor and the keyboard", async () => {
      await page.evaluate(() => { window.field = document.activeElement; }); host.cut(); await until("offline", () => page.getByText("OFFLINE", { exact: true }).count());
      await page.keyboard.type("for the "); await until("live again", () => page.getByText("LIVE", { exact: true }).count(), 12000); await page.keyboard.type("shop");
      if (await text.inputValue() !== "add  a dark mode for the shop" || !await page.evaluate(() => window.field === document.activeElement && field.isConnected)) throw new Error("typing was interrupted: " + await text.inputValue());
    });
    await step("a tap beside the text closes the keyboard, and the bar comes back and works", async () => {
      await page.evaluate(() => document.activeElement.blur()); await until("the bar", () => bar.count()); const box = await bar.boundingBox(); if (Math.round(box.y + box.height) !== 844) throw new Error("the bar is not at the bottom: " + JSON.stringify(box));
      for (const t of ["Home", "Bots", "More", "Build"]) { await tab(t).tap(); await until(t, async () => await tab(t).getAttribute("aria-selected") === "true"); }
      if (await text.inputValue() !== "add  a dark mode for the shop") throw new Error("the text was lost on another page");
    });
    await step("a button beside the open keyboard is hit", async () => {
      await text.tap(); await page.evaluate(() => keys(380)); await until("the bar to go", async () => !await bar.count());
      const go = page.getByRole("button", { name: "Start building" }); await go.scrollIntoViewIfNeeded(); await go.tap(); await until("the build", () => host.seen.some((x) => x.t === "build" && x.request === "add  a dark mode for the shop"));
    });
    await tab("Build").tap(); await page.getByRole("button", { name: /^shop, / }).tap(); await page.getByText("Sell the first plant").waitFor(); await shot("list");
    const task = page.getByLabel("New task");
    await step("a task is added with the keyboard open, and the keyboard stays", async () => {
      await task.tap(); await page.evaluate(() => keys(380, 60)); await wait(150); if (!inside(await task.boundingBox(), 60, 60 + 464)) throw new Error("the box is behind the keyboard: " + JSON.stringify(await task.boundingBox()));
      await page.keyboard.type("Write the opening hours"); await shot("adding"); await page.getByRole("button", { name: "Add", exact: true }).last().tap();
      await until("the task", () => page.getByText("Waiting for the lead to pick it up").count()); if (await task.inputValue() !== "") throw new Error("the box was not emptied");
      if (!await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "New task")) throw new Error("the keyboard closed"); await page.evaluate(() => document.activeElement.blur()); await until("the bar", () => bar.count());
    });
    await step("the keyboard opens again and Safari gives a short page: the box is in sight and the bar is away", async () => {
      await task.tap(); await page.evaluate(() => keys(380, 0, true)); await until("the bar to go", async () => !await bar.count()); await wait(100); if (!inside(await task.boundingBox(), 0, 464)) throw new Error("the box is behind the keyboard: " + JSON.stringify(await task.boundingBox()));
      await page.evaluate(() => document.activeElement.blur()); await until("the bar", () => bar.count()); const box = await bar.boundingBox(); if (Math.round(box.y + box.height) !== 844) throw new Error("the bar is not at the bottom");
    });
    const writing = () => task.evaluate((e) => e === document.activeElement);
    await step("a change of the size that Safari does not tell is noticed", async () => {
      await task.tap(); await wait(100); await page.evaluate(() => keys(380, 0, true, true)); await until("the bar to go", async () => !await bar.count(), 2000); await wait(100); if (!inside(await task.boundingBox(), 0, 464)) throw new Error("the box is behind the keyboard");
    });
    await step("turned round with the keyboard open, the page stays in the visible part", async () => {
      await wait(1600); await page.setViewportSize({ width: 844, height: 390 }); await page.evaluate(() => keys(-74)); await wait(300); await page.evaluate(() => keys(200, 0, true)); await wait(1300); if (await bar.count()) throw new Error("the bar is there while typing"); if (!inside(await task.boundingBox(), 0, 190)) throw new Error("the box is behind the keyboard: " + JSON.stringify(await task.boundingBox()));
      await page.evaluate(() => keys(0)); await until("the bar, with the cursor still in the box", () => bar.count()); if (!await writing()) throw new Error("the cursor is gone");
      await page.evaluate(() => document.activeElement.blur()); await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => keys(0)); await wait(300);
    });
    await step("a lower window with a real keyboard keeps the bar", async () => {
      await page.setViewportSize({ width: 390, height: 650 }); await page.evaluate(() => keys(0)); await task.tap(); await wait(1300); if (!await writing()) throw new Error("the cursor is not in the box"); if (!await bar.count()) throw new Error("the bar went away without a keyboard on the screen");
      await page.evaluate(() => document.activeElement.blur()); await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => keys(0)); await wait(1200);
    });
    await step("a window made lower with the mouse while typing keeps the bar", async () => {
      const p = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); p.setDefaultTimeout(8000); await p.addInitScript(keyboard); await p.goto(host.link()); await p.getByRole("tab", { name: "Build", exact: true }).click(); await p.getByLabel("What should be built").click();
      await p.setViewportSize({ width: 390, height: 650 }); await p.evaluate(() => keys(0)); await wait(1200); const box = await p.getByRole("tablist").boundingBox({ timeout: 1000 }); if (Math.round(box.y + box.height) !== 650) throw new Error("the bar is not at the bottom"); await p.context().close();
    });
    await step("a task whose answer was lost is not added twice", async () => {
      host.loseAnswer(); await task.fill("Only once"); await page.getByRole("button", { name: "Add", exact: true }).last().tap(); await until("the first try", () => host.seen.some((a) => a.text === "Only once")); await until("the message", () => page.getByText("The connection was lost. Try again.").count());
      await until("live again", () => page.getByText("LIVE", { exact: true }).count(), 12000); if (await task.inputValue() !== "Only once") throw new Error("the text was lost"); await page.getByRole("button", { name: "Add", exact: true }).last().tap(); await until("the empty box", async () => await task.inputValue() === "");
      if (host.seen.filter((a) => a.text === "Only once").length !== 1) throw new Error("it was added twice"); await page.evaluate(() => document.activeElement.blur());
    });
    await step("without the right to start builds the list can only be read", async () => {
      host.right("start", false); await until("no box", async () => !await task.count()); if (await page.getByRole("button", { name: /Change it$/ }).count()) throw new Error("items can still be changed"); if (!await page.getByRole("button", { name: "Rename" }).count()) throw new Error("the name cannot be changed");
      host.right("start", true); await task.waitFor();
    });
    await step("words and state of a task are changed", async () => {
      await page.getByRole("button", { name: /^Make the title bigger/ }).tap(); const words = page.getByLabel("Words of this task"); await words.fill("Make the title much bigger"); await page.getByRole("radio", { name: "Doing" }).tap(); await shot("editing");
      await page.getByRole("button", { name: "Save", exact: true }).tap(); await until("the file", () => host.progress().tasks.some((t) => t.text === "Make the title much bigger" && t.state === "doing")); await until("the list", () => page.getByRole("button", { name: /^Make the title much bigger, being done/ }).count());
    });
    await step("a text with a hidden part cannot be overwritten, its state can be changed", async () => {
      await page.getByRole("button", { name: /^Read \[path\]/ }).tap(); if (await page.getByLabel("Words of this task").count()) throw new Error("the words can be changed"); await page.getByRole("radio", { name: "Done" }).tap(); await page.getByRole("button", { name: "Save", exact: true }).tap();
      await until("the file", () => host.progress().tasks.some((t) => t.text === "Read /home/me/secret.txt" && t.state === "done"));
    });
    await step("a task is removed only after a second tap", async () => {
      await page.getByRole("button", { name: /^Fix the cart/ }).tap(); await page.getByRole("button", { name: "Remove", exact: true }).tap(); await wait(200); if (!host.progress().tasks.some((t) => t.text === "Fix the cart")) throw new Error("one tap removed it");
      await page.getByRole("button", { name: "Tap again to remove" }).tap(); await until("the file", () => !host.progress().tasks.some((t) => t.text === "Fix the cart"));
    });
    await step("who works on the build, on what and with which files is seen, and follows by itself", async () => {
      const seen = (text) => page.getByText(text, { exact: false }).first().waitFor();
      await page.getByText("Who is working", { exact: true }).scrollIntoViewIfNeeded(); for (const text of ["Using Edit", "Claude Code claude2", "cart.ts", "+14"]) await seen(text); await shot("team");
      host.work("Bash", "prices.ts", 31); for (const text of ["Using Bash", "prices.ts", "+31"]) await seen(text);
      if (/[\\/]src|shop[\\/]/.test(await page.locator("body").innerText())) throw new Error("a folder of the computer is shown");
      await tab("Home").tap(); await page.getByRole("button", { name: /^shop, \d+% done, working: .*Codex/ }).waitFor(); await shot("home"); await tab("Build").tap(); await page.getByRole("button", { name: /^shop, /i }).tap();
    });
    await step("the map and the files are a tap away, and Build goes back to the list", async () => { await page.getByRole("radio", { name: "Files" }).tap(); await wait(200); await shot("files"); await page.getByRole("radio", { name: "Goals and tasks" }).tap(); await tab("Build").tap(); await page.getByRole("button", { name: /^blog, / }).waitFor(); });
    await step("an ended build says why it is stuck, gets a name and leaves the list", async () => {
      await page.getByRole("button", { name: /^blog, / }).tap(); await page.getByText("Stuck. The reason is on your computer.").waitFor(); if (await page.getByText("password of the mail").count()) throw new Error("a private note reached the phone"); if (await page.getByLabel("New goal").count()) throw new Error("an ended build takes new goals");
      await page.getByRole("button", { name: "Rename" }).tap(); await page.getByLabel("Name of this build").fill("My blog"); await page.getByRole("button", { name: "Save", exact: true }).tap(); await page.getByRole("heading", { name: "My blog" }).waitFor(); await shot("ended");
      await page.getByRole("button", { name: "Remove from the list" }).tap(); await page.getByRole("button", { name: /^Tap again to take/ }).tap(); await until("the list without it", async () => await page.getByLabel("What should be built").count() && !await page.getByRole("button", { name: /^My blog, / }).count());
    });
    await step("a chat keeps the keyboard when a message is sent", async () => {
      await tab("Bots").tap(); await page.getByText("Ada").first().tap(); const box = page.getByLabel("Message to Ada"); await box.tap(); await page.evaluate(() => keys(380, 90)); await wait(150); if (!inside(await box.boundingBox(), 90, 90 + 464)) throw new Error("the box is outside");
      await page.keyboard.type("Hello Ada, how are you"); await shot("chat"); await page.getByRole("button", { name: "Send" }).tap(); await until("the message", () => host.seen.some((q) => q.what === "say" && q.text === "Hello Ada, how are you")); if (!await box.evaluate((e) => e === document.activeElement)) throw new Error("the keyboard closed");
    });
    if (errors.length) { failed++; say("FAIL errors on the page: " + [...new Set(errors)].slice(0, 4).join(" | ")); }
  } catch (e) { failed++; say("FAIL " + e.message.split("\n").slice(0, 3).join(" ")); await shot("failed").catch(() => {}); }
  await browser.close(); await host.stop();
}
await Promise.all((names.length ? names : ["webkit", "chromium"]).map(run));
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("The phone page works."); process.exit(0);
