// Opens a finished X-RAY with an empty profile, walks through its pages and takes pictures. Fails when a page breaks.
// node apps/desktop/scripts/check-packed.mjs <program> <folder for pictures>
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "../../extension/node_modules/playwright-core/index.mjs";
const [exe, out] = process.argv.slice(2);
const app = spawn(exe, [`--user-data-dir=${mkdtempSync(join(tmpdir(), "xray-check-"))}`, "--remote-debugging-port=9333"], { stdio: ["ignore", "inherit", "inherit"] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let b, bad = 0;
for (let i = 0; i < 60 && !b; i++) { await wait(500); b = await chromium.connectOverCDP("http://127.0.0.1:9333").catch(() => null); }
if (!b) { console.error("X-RAY did not open"); app.kill(); process.exit(1); }
try {
  let p; for (let i = 0; i < 40 && !p; i++) { p = b.contexts()[0].pages()[0]; await wait(250); }
  p.on("pageerror", (e) => { bad++; console.error("PAGE ERROR", e.message); });
  await wait(3000); await p.screenshot({ path: `${out}/0-first.png` });
  p.setDefaultTimeout(10_000);
  const demo = p.locator(".setup").getByRole("button", { name: /demo/i });
  if (await demo.isVisible().catch(() => false)) { await demo.click(); await wait(3000); await p.screenshot({ path: `${out}/1-demo.png` }); }
  await p.waitForSelector(".nav-item");
  let n = 2;
  for (const page of ["Build", "Whole PC", "Usage", "Settings"]) {
    await p.locator(".nav-item", { hasText: page }).click(); await wait(2500);
    const on = p.getByRole("button", { name: /^Turn on/ }).first();
    if (page === "Whole PC" && await on.isVisible().catch(() => false)) { await on.click(); await wait(6000); }
    await p.screenshot({ path: `${out}/${n++}-${page.replace(" ", "-").toLowerCase()}.png` });
    console.log(`${page}: ${(await p.locator(".center, .main").first().innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)}`);
  }
} catch (e) { bad++; console.error(e.message); } finally { app.kill(); }
await wait(1500); process.exit(bad ? 1 : 0);
