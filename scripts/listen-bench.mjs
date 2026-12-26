// node scripts/listen-bench.mjs. Virtual milliseconds from the clause's last sound.
// Assume the transcript is ready during the pause. No model, microphone or desktop.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "..");
const { build } = createRequire(resolve(root, "apps/desktop/package.json"))("esbuild");
const result = await build({
  stdin: { contents: 'export {createClauses, pauseAfter} from "./openbot/src/renderer/src/xray/clauses.ts"; export {openMind, BRAINS} from "./apps/desktop/electron/diveMind.ts"; export {meansStop} from "./openbot/packages/contracts/src/spoken-languages.ts";', resolveDir: root },
  alias: { "@openbot/contracts/spoken-languages": resolve(root, "openbot/packages/contracts/src/spoken-languages.ts") },
  platform: "node", bundle: true, format: "cjs", write: false, external: ["electron", "node-pty"],
});
const bundle = { exports: {} };
new Function("module", "require", result.outputFiles[0].text)(bundle, createRequire(import.meta.url));
const { createClauses, pauseAfter, openMind, BRAINS, meansStop } = bundle.exports;
BRAINS.http = () => ({ send() { throw Error("Unexpected model request"); }, cancel() {}, stop() {} });
const block = (ms) => Math.ceil(ms / 64) * 64; // 1024 samples at 16 kHz
async function play(name, end, previews, final, count, oldPause = 480) {
  let time = 0;
  const steps = [];
  const mind = openMind({ app: "http", dir: tmpdir(), tell() {}, hands: {
    settled: async () => ({ data: "screen", front: "1", app: "chrome" }),
    act: async () => { steps.push(time); return { ok: true }; },
  } });
  const hand = (text) => {
    if (meansStop(text)) { mind.interrupt(); steps.push(time); }
    else if (text) mind.say(text);
  };
  const line = createClauses(hand);
  for (const [at, text] of previews) {
    time = at;
    if (text) line.preview(text); else line.quiet(at - end);
    await new Promise(setImmediate);
  }
  time = end + block(pauseAfter(final, true));
  hand(line.final(final));
  await new Promise(setImmediate);
  await mind.stop();
  assert.equal(steps.length, count, name);
  if (name === "Close waits for final words") assert.equal(steps[0], time);
  console.log(name.padEnd(28), String(end + block(oldPause)).padStart(6), String(steps[0]).padStart(6));
}
console.log("Last sound to first step (ms) Before  After");
await play("Open then scroll", 1400, [[200, "open Chrome and"], [550, "open Chrome and then scroll"]], "Open Chrome, then scroll down", 2);
await play("Change the app", 0, [[-300, "open Chrome, no"], [50, "open Chrome, no, open Spotify"]], "open Chrome, no, open Spotify", 1);
await play("Repeat scroll", 0, [[-300, "scroll down scroll"], [50, "scroll down scroll down"]], "scroll down scroll down", 1);
await play("Stop after a clause", 0, [[50, "scroll down, ruk jao"], [block(150)]], "scroll down, ruk jao", 1);
await play("Close waits for final words", 0, [[-300, "close tab."], [50, "close tab."]], "close tab", 1, 300);
await play("Short command", 0, [[50, "scroll down"]], "scroll down", 1, 300);
