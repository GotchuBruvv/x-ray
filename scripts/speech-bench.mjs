// How well and how fast the speech models of the app write down what is said, on this computer.
//   node scripts/speech-bench.mjs <folder with audio/list.json> <folder with the runtime> <name=model folder>... [--threads 6] [--most 40] [--sets indian,commands]
// list.json: [{ "set": "indian", "file": "audio/indian-0.wav", "text": "what was said" }]. Prints one line for each model and set:
// word errors in per cent, and the time for one recording (middle and slowest twentieth) in milliseconds.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2), t = args.indexOf("--threads"), numThreads = t >= 0 ? +args.splice(t, 2)[1] : 6;
const m = args.indexOf("--most"), most = m >= 0 ? +args.splice(m, 2)[1] : 40, seen = {}; // so many recordings of each set, spread over all of it
const w = args.indexOf("--sets"), only = w >= 0 ? args.splice(w, 2)[1].split(",") : null;
const [home, runtime, ...models] = args, every = JSON.parse(readFileSync(join(home, "audio/list.json"), "utf8")).filter((l) => !only || only.includes(l.set)), size = (x) => every.filter((l) => l.set === x).length;
const list = every.filter((l) => { const i = seen[l.set] = (seen[l.set] ?? -1) + 1, n = size(l.set); return Math.floor(i * most / n) !== Math.floor((i - 1) * most / n) || n <= most; });
const addon = { exports: {} }; process.dlopen(addon, join(resolve(runtime), "sherpa-onnx.node")); const s = addon.exports;
const where = Object.fromEntries(models.map((m) => { const i = m.indexOf("="); return [m.slice(0, i), resolve(m.slice(i + 1))]; }));
process.chdir(runtime);
const provider = existsSync("no-arena.cfg") ? "cpu:no-arena.cfg" : "cpu";

function wav(file) {
  const b = readFileSync(file); let at = 12, rate = 16000, bits = 16, kind = 1, channels = 1;
  while (at < b.length) { const id = b.toString("latin1", at, at + 4), size = b.readUInt32LE(at + 4), d = at + 8;
    if (id === "fmt ") { kind = b.readUInt16LE(d); channels = b.readUInt16LE(d + 2); rate = b.readUInt32LE(d + 4); bits = b.readUInt16LE(d + 14); }
    if (id === "data") { const step = bits / 8 * channels, n = Math.floor(Math.min(size, b.length - d) / step), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = bits === 32 ? (kind === 3 ? b.readFloatLE(d + i * step) : b.readInt32LE(d + i * step) / 2 ** 31) : b.readInt16LE(d + i * step) / 32768;
      if (rate === 16000) return x; const y = new Float32Array(Math.floor(n * 16000 / rate)); for (let i = 0; i < y.length; i++) { const p = i * rate / 16000, j = Math.floor(p); y[i] = x[j] + ((x[j + 1] ?? x[j]) - x[j]) * (p - j); } return y; }
    at = d + size + size % 2; }
  throw new Error("no sound in " + file);
}
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" "), TENS = ["", "", ..."twenty thirty forty fifty sixty seventy eighty ninety".split(" ")];
const say = (n) => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "") : n < 1000 ? ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + say(n % 100) : "") : n < 1e6 ? say(Math.floor(n / 1000)) + " thousand" + (n % 1000 ? " " + say(n % 1000) : "") : String(n);
const plain = (x) => x.toLowerCase().replace(/<[^>]*>/g, " ").replace(/(\d),(\d{3})/g, "$1$2").replace(/%/g, " percent ").replace(/\b(\d{1,6})\b/g, (_, n) => ` ${say(+n)} `).replace(/[’']/g, "").replace(/\b(?:uh|um|uhm|hmm|mm|mhm|ah|eh|er|erm)\b/g, " ").replace(/\bokay\b/g, "ok").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
function wrong(a, b) { let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length]; }

function config(name, dir) {
  const f = (n) => join(dir, n), common = { numThreads, provider, debug: 0 };
  if (name.startsWith("qwen")) return { featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { qwen3Asr: { convFrontend: f("conv_frontend.onnx"), encoder: f("encoder.int8.onnx"), decoder: f("decoder.int8.onnx"), tokenizer: dir, maxTotalLen: 512, maxNewTokens: 256, temperature: 1e-6, topP: 0.8, seed: 42, hotwords: "" }, ...common, provider: "cpu" } };
  if (name.startsWith("sense")) return { featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { senseVoice: { model: f("model.int8.onnx"), language: "", useInverseTextNormalization: 1 }, tokens: f("tokens.txt"), ...common } };
  if (name.startsWith("cohere")) return { featConfig: { sampleRate: 16000, featureDim: 128 }, modelConfig: { cohereTranscribe: { encoder: f(existsSync(f("encoder.onnx")) ? "encoder.onnx" : "encoder.int8.onnx"), decoder: f(existsSync(f("decoder.onnx")) ? "decoder.onnx" : "decoder.int8.onnx"), language: "en", usePunct: 1, useItn: 1 }, tokens: f("tokens.txt"), ...common, provider: "cpu" } };
  return { featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { transducer: { encoder: f("encoder.int8.onnx"), decoder: f("decoder.int8.onnx"), joiner: f("joiner.int8.onnx") }, tokens: f("tokens.txt"), ...common, modelType: "nemo_transducer" } };
}
const sound = list.map((l) => ({ ...l, x: wav(join(home, l.file)) })).filter((l) => plain(l.text).length);
const all = {};
for (const [name, dir] of Object.entries(where)) {
  const live = name.startsWith("nemotron"), began = performance.now(), r = live ? s.createOnlineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { transducer: { encoder: join(dir, "encoder.int8.onnx"), decoder: join(dir, "decoder.int8.onnx"), joiner: join(dir, "joiner.int8.onnx") }, tokens: join(dir, "tokens.txt"), numThreads, provider, debug: 0 } }) : await s.createOfflineRecognizerAsync(config(name, dir)), loaded = Math.round(performance.now() - began);
  // a live model hears tenths of a second as they come; here the whole recording is worked through at once
  const hear = async (samples, language = "en") => {
    if (live) { const st = s.createOnlineStream(r); s.acceptWaveformOnline(st, { samples, sampleRate: 16000 }); s.acceptWaveformOnline(st, { samples: new Float32Array(9600), sampleRate: 16000 }); s.inputFinished(st); while (s.isOnlineStreamReady(r, st)) s.decodeOnlineStream(r, st); return JSON.parse(s.getOnlineStreamResultAsJson(r, st)).text.trim(); }
    const st = s.createOfflineStream(r); if (name.startsWith("cohere")) s.offlineStreamSetOption(st, "language", language); s.acceptWaveformOffline(st, { samples, sampleRate: 16000 }); await s.decodeOfflineStreamAsync(r, st); return JSON.parse(s.getOfflineStreamResultAsJson(st)).text.trim(); };
  await hear(sound[0].x); const sets = {}, out = all[name] = [];
  for (const l of sound) { const t0 = performance.now(), text = await hear(l.x, /^fleurs-(?:de|es)/.exec(l.set)?.[0].slice(7)), ms = performance.now() - t0, a = plain(l.text), e = (sets[l.set] ??= { e: 0, n: 0, ms: [], sec: 0 }); e.e += wrong(a, plain(text)); e.n += a.length; e.ms.push(ms); e.sec += l.x.length / 16000; out.push({ file: l.file, want: l.text, got: text, ms: Math.round(ms) }); }
  // what counts for a command: two seconds of speech, twenty times
  const two = sound[0].x.slice(0, 32000), short = []; for (let i = 0; i < 20; i++) { const t0 = performance.now(); await hear(two); short.push(performance.now() - t0); } short.sort((a, b) => a - b);
  console.log(`${name}: loads in ${loaded} ms, a command of 2 s in ${Math.round(short[10])} ms`);
  for (const [set, e] of Object.entries(sets)) { e.ms.sort((a, b) => a - b); console.log(`  ${set.padEnd(14)} ${(e.e / e.n * 100).toFixed(1).padStart(5)} % wrong of ${e.n} words, ${Math.round(e.ms[e.ms.length >> 1])} ms (${Math.round(e.ms[Math.floor(e.ms.length * 0.95)])}) for ${(e.sec / e.ms.length).toFixed(1)} s`); }
}
writeFileSync(join(home, "texts.json"), JSON.stringify(all, null, 1));
