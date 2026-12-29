// The terminal on the phone page, in Safari's engine and in Chrome, against a pretend computer: what it shows, writing, keys, tabs, the size, and losing the right.
// Run after apps/mobile/build-web.mjs: node scripts/phone-term-check.mjs <folder for pictures> [webkit|chromium ...]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { startHost } from "./phone-host.mjs";
const playwright = createRequire(new URL("../apps/extension/package.json", import.meta.url))("playwright-core"), [pictures = "phone-pictures", ...names] = process.argv.slice(2);
mkdirSync(pictures, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await Promise.resolve().then(test).catch(() => false)) return; throw new Error(`Never happened: ${what}`); };
let failed = 0;
async function run(name) {
  const host = await startHost(), browser = await playwright[name].launch(name === "chromium" ? { channel: "chrome" } : {}), say = (text) => console.log(`${name}: ${text}`);
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage(), errors = [];
  page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message));
  const shot = (what) => page.screenshot({ path: join(pictures, `${name}-${what}.png`) }), button = (n) => page.getByRole("button", { name: n, exact: true }), text = (t) => page.getByText(t, { exact: false });
  const step = async (what, test) => { try { await test(); say("ok   " + what); } catch (e) { failed++; say("FAIL " + what + ": " + e.message.split("\n")[0]); await shot("failed-" + failed).catch(() => {}); } };
  try {
    await page.goto(host.link()); await page.getByRole("tab", { name: "Build", exact: true }).tap(); await page.getByRole("button", { name: /^shop, / }).tap(); await shot("build");
    const box = page.getByLabel("Write to Claude Code");
    await step("the terminal opens at its end, with the size of the phone", async () => {
      await button("Open the terminal").tap(); await text("src/cart39.ts").waitFor(); await until("the size", () => host.shown.t1.sizes.length); await wait(700); await shot("terminal");
      const [cols, rows] = host.shown.t1.sizes.at(-1); if (cols < 35 || cols > 60 || rows < 15) throw new Error(`${cols} x ${rows}`);
      if (!await text("src/cart39.ts").evaluate((e) => { const b = e.getBoundingClientRect(); return b.top > 0 && b.bottom < innerHeight; })) throw new Error("the end is not in sight");
      const wide = await page.evaluate(() => document.documentElement.scrollWidth); if (wide > 390) throw new Error("the page is wider than the phone: " + wide);
    });
    await step("a full line of the terminal fits on the screen", async () => {
      host.claude("|" + "=".repeat(host.shown.t1.cols - 2) + "|"); const line = page.getByText(/^\|=+\|$/).last(); await line.waitFor();
      const { over, right } = await line.evaluate((e) => ({ over: e.scrollWidth - e.clientWidth, right: e.getBoundingClientRect().right })); if (over > 1 || right > 390) throw new Error(`${over} too wide, ends at ${right}`);
    });
    await step("words are pasted and sent with Enter, and the answer appears", async () => {
      await box.tap(); await page.keyboard.type("Make the cart faster"); await button("Send").tap(); await text("I am on it.").waitFor();
      if (host.typed.join("|") !== "\x1b[200~Make the cart faster\x1b[201~|\r") throw new Error(JSON.stringify(host.typed)); await until("an empty box", async () => await box.inputValue() === ""); await page.evaluate(() => document.activeElement.blur()); await wait(300); await shot("answered");
    });
    await step("keys arrive as keys", async () => { host.typed.length = 0; await button("Escape").tap(); await button("Up").tap(); await button("2").tap(); await until("three keys", () => host.typed.length === 3); if (JSON.stringify(host.typed) !== JSON.stringify(["\x1b", "\x1b[A", "2"])) throw new Error(JSON.stringify(host.typed)); });
    await step("who reads further up stays there, and one press leads back", async () => {
      await text("src/cart5.ts").first().scrollIntoViewIfNeeded(); await button("Go to the newest line").waitFor(); const top = await text("src/cart5.ts").first().boundingBox(); host.claude("Something new"); await text("Something new").waitFor(); await wait(300);
      const after = await text("src/cart5.ts").first().boundingBox(); if (Math.abs(after.y - top.y) > 2) throw new Error(`it moved from ${top.y} to ${after.y}`); await button("Go to the newest line").tap(); await until("the end", async () => !await button("Go to the newest line").count());
    });
    await step("a question is pointed out, and a password is left to the computer", async () => {
      host.asks(true); await text("Asks you something").first().waitFor(); host.asks(true, true); await text("Type that on your computer").waitFor(); if (await button("Send").isEnabled()) throw new Error("it can be sent"); await shot("password"); host.asks(false); await until("no message", async () => !await text("Type that on your computer").count());
    });
    await step("larger text gives fewer columns", async () => { const n = host.shown.t1.cols; await button("Larger text").tap(); await until("a new size", () => host.shown.t1.cols < n); await wait(500); await shot("larger"); await button("Smaller text").tap(); await until("the old size", () => host.shown.t1.cols === n); });
    await step("the other terminal is a tap away", async () => { await page.getByRole("tab", { name: /blog, ended/ }).tap(); await text("12 passed").waitFor(); await until("the size of the first one", () => host.shown.t1.sizes.at(-1) === "own"); await shot("ended-terminal"); await page.getByRole("tab", { name: /shop/ }).tap(); await text("src/cart39.ts").waitFor(); });
    await step("after a lost connection it goes on", async () => { host.cut(); await until("not connected", () => text("Not connected").count()); await until("connected", async () => !await text("Not connected").count(), 12000); await wait(600); host.claude("Back again"); await text("Back again").waitFor(); });
    await step("without the right it closes at once, and one press asks the computer", async () => { host.right("terminal", false); await button("Ask my computer").first().waitFor(); await until("its own size", () => host.shown.t1.sizes.at(-1) === "own"); await shot("ask"); await button("Ask my computer").first().tap(); await text("Now press Allow in X-RAY").first().waitFor(); await until("the computer is asked", () => host.wanted() === 1); await shot("asked"); });
    await step("a no ends the waiting, asking again at once is explained, and a yes opens the terminal", async () => { host.right("terminal", false); await until("no more waiting", async () => !await text("Now press Allow in X-RAY").count()); await button("Ask my computer").first().tap(); await text("asked a moment ago").first().waitFor(); await button("Ask my computer").first().tap(); await text("Now press Allow in X-RAY").first().waitFor(); host.right("terminal", true); await text("src/cart39.ts").waitFor(); await button("Back to the build").tap(); await button("Open the terminal").waitFor(); });
    await step("it also opens from the list of builds, and Back leads there", async () => { host.right("terminal", true); await page.getByRole("tab", { name: "Build", exact: true }).tap(); if (!await button("Terminals").count()) await button("Back to the build").tap(); await button("Terminals").scrollIntoViewIfNeeded(); await shot("list-of-builds"); await button("Terminals").tap(); await text("src/cart39.ts").waitFor(); await button("Back to the build").tap(); await button("Terminals").waitFor(); await until("its own size", () => host.shown.t1.sizes.at(-1) === "own"); });
    if (errors.length) { failed++; say("FAIL errors on the page: " + [...new Set(errors)].slice(0, 4).join(" | ")); }
  } catch (e) { failed++; say("FAIL " + e.message.split("\n").slice(0, 3).join(" ")); await shot("failed").catch(() => {}); }
  await browser.close(); await host.stop();
}
await Promise.all((names.length ? names : ["webkit", "chromium"]).map(run));
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("The terminal on the phone works."); process.exit(0);
