// A pretend computer for the phone page: the real server and the real list of a build, with made-up builds in a temporary folder.
// Used by phone-check.mjs and by the test in an iPhone simulator. Run after apps/mobile/build-web.mjs: node scripts/phone-host.mjs [port]
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
let hosts = 0;
export async function startHost(port = 0) {
  const { build } = createRequire(import.meta.url)("../node_modules/.pnpm/node_modules/esbuild"), dir = mkdtempSync(join(tmpdir(), "xray-phone-"));
  // "ws" stays outside, so the bundle sits where it can be found
  const file = join(root, "packages/remote", `.phone-host-${process.pid}-${++hosts}.mjs`);
  await build({ stdin: { contents: `export { RemoteServer, MemoryTrustedDeviceStore, keyPair, ALL_RIGHTS } from "./src/index.ts"; export { startProgress, editItem, moveItem, removeItem, readProgress } from "../engine/src/progress.ts"; export { phoneBuilds, phoneTeams } from "../../apps/desktop/electron/phoneBuilds.ts"; export { phoneTerms } from "../../apps/desktop/electron/phoneTerms.ts"; export { emptyState } from "../graph/src/index.ts";`, resolveDir: join(root, "packages/remote"), loader: "ts" },
    bundle: true, format: "esm", platform: "node", outfile: file, external: ["ws", "node:*"], banner: { js: `import { createRequire as __ownRequire } from "node:module"; const require = __ownRequire(import.meta.url);` }, logLevel: "error", alias: { "@xray/schema": join(root, "packages/schema/src/index.ts"), "@xray/graph": join(root, "packages/graph/src/index.ts"), "@xray/engine": join(root, "packages/engine/src/progress.ts") } });
  let x; try { x = await import(pathToFileURL(file).href); } finally { rmSync(file, { force: true }); }
  const folder = join(dir, "shop");
  x.startProgress(folder, ["Open the shop", "Sell the first plant"], ["Make the title bigger", "Fix the cart", "Read /home/me/secret.txt", ...Array.from({ length: 12 }, (_, i) => `Small task ${i + 1}`)]);
  x.editItem(folder, "task", "T2", { state: "doing", who: "Codex" }); for (let i = 5; i < 13; i++) x.editItem(folder, "task", `T${i}`, { state: "done" });
  const terms = [
    { id: "t1", folder, title: "Claude Code", exit: null, asked: [], startedAt: 1, plan: { auto: true, lead: { agent: "claude-code", model: "" }, workers: [{ agent: "codex", model: "gpt-6.1-terra", job: "any" }, { agent: "claude-code", profile: "claude2", model: "", job: "any" }] }, waitUntil: null, asking: false },
    { id: "t2", folder: join(dir, "blog"), title: "Codex", exit: 0, asked: [], plan: { auto: false, lead: { agent: "codex" }, workers: [] }, waitUntil: null, asking: false, progress: { now: "", ask: "", goals: [{ id: "G1", text: "Fix the sign-in", state: "blocked", who: "", note: "Needs the password of the mail account" }], tasks: [] } },
  ];
  const seen = [], bots = [{ id: "b1", name: "Ada", title: "", about: "Writes your mails", provider: "free", model: "free/model", look: { shape: "cube", color: "#5EA0FF", expression: "happy", phase: 0 }, busy: false, doing: "", asks: false, unread: 0, preview: "Hello", at: new Date().toISOString() }];
  /** what the computer sees live: Codex uses a tool and changes files of the shop */
  const live = x.emptyState(), work = (tool, name, added) => {
    const id = `file:${join(folder, "src", name)}`, now = Date.now();
    live.nodes.set("codex", { id: "codex", type: "agent", label: "Codex", provider: "codex", status: "running", firstAt: 2, lastAt: now, count: 1, meta: { current_tool: tool } });
    live.nodes.set(id, { id, type: "file", label: name, provider: null, firstAt: 2, lastAt: now, count: 1, meta: {} });
    live.edges.set(id, { id, from: "codex", to: id, verb: "WRITES", count: 1, firstAt: 2, lastAt: now, linesAdded: added, linesRemoved: 2, evidence: [] });
  };
  work("Edit", "cart.ts", 14);
  /** two pretend terminals: Claude Code, which draws a box at the bottom as wide as it may, and a plain one */
  const shown = { t1: { text: "", cols: 100, rows: 30, secret: false, sizes: [] }, t2: { text: "PS C:\\blog> npm test\r\n\x1b[32m12 passed\x1b[0m\r\n", cols: 100, rows: 30, secret: false, sizes: [] } }, typed = [];
  const put = (id, text) => { const t = shown[id]; t.text += text; t.end = t.text.length; terminal.data(id, text, t.end); };
  const box = (words = "") => { const w = shown.t1.cols; return `\x1b[38;5;244m${"\u2500".repeat(w)}\x1b[0m\r\n> ${words}\r\n\x1b[38;5;244m${"\u2500".repeat(w)}\x1b[0m\r\n\x1b[2m  accept edits on (shift+tab to cycle)\x1b[0m\x1b[2A\r\x1b[${2 + words.length}C`; };
  const claude = (line) => put("t1", `\r\x1b[1A\x1b[J${line}\r\n\r\n${box()}`);
  const terminal = x.phoneTerms({
    terms: { list: () => terms.map((t) => ({ name: t.name, title: t.title, folder: t.folder, agent: t.plan.lead.agent, exit: t.exit, asking: t.asking, id: t.id })), text: (id) => ({ text: shown[id].text, end: shown[id].text.length }), size: (id) => ({ cols: shown[id].cols, rows: shown[id].rows }), privatePrompt: (id) => shown[id].secret, touched: () => 0,
      hold: (id, cols, rows) => { Object.assign(shown[id], { cols, rows }); shown[id].sizes.push([cols, rows]); }, release: (id) => { Object.assign(shown[id], { cols: 100, rows: 30 }); shown[id].sizes.push("own"); },
      write: (id, data) => { typed.push(data); const words = /\x1b\[200~([^]*)\x1b\[201~/.exec(data)?.[1]; if (words) { shown.t1.said = words; put("t1", `\r\x1b[2K> ${words.split("\n")[0].slice(0, shown.t1.cols - 4)}`); } else if (data === "\r" && shown.t1.said) { claude(`\x1b[48;5;237m> ${shown.t1.said}\x1b[0m\r\n\r\n\x1b[37m\u25cf\x1b[0m I am on it.`); shown.t1.said = ""; } } },
    changed: (id) => server.termChanged(id), hear: async () => ({ text: "run the tests again" }),
  });
  put("t1", `\x1b[?2004h\x1b[38;5;174m \u2590\u259b\u2588\u2588\u2588\u259c\u258c\x1b[0m   \x1b[1mClaude Code\x1b[0m\r\n\x1b[38;5;174m\u259d\u259c\u2588\u2588\u2588\u2588\u2588\u259b\u2598\x1b[0m  Opus\r\n\r\n${Array.from({ length: 40 }, (_, i) => `\x1b[32m\u25cf\x1b[0m \x1b[1mUpdate\x1b[0m(src/cart${i}.ts)\r\n  \u23bf  \x1b[2mAdded ${i + 2} lines\x1b[0m\r\n     \x1b[48;2;20;60;40m + total = sum(${i}) \x1b[0m\r\n`).join("\r\n")}\r\n${box()}`);
  let asks = 0, deaf = false, phone = "";
  let wanted = 0;
  const server = new x.RemoteServer({
    wantTerm: () => ++wanted !== 2,
    keys: x.keyPair(), host: "127.0.0.1", port, store: new x.MemoryTrustedDeviceStore(), web: join(root, "apps/desktop/dist-phone"), log: () => {},
    builds: () => x.phoneBuilds(terms.map((t) => t.id === "t1" ? { ...t, progress: x.readProgress(folder) } : t), [{ agent: "codex", name: "5 hours", used: 40, resetsAt: Date.now() + 3600e3 }], new Set(), [{ id: "0123456789abcdef", name: "shop", building: true }, { id: "fedcba9876543210", name: "garden", building: false }], live),
    act: async (device, a) => {
      phone = device.pk; seen.push(a); const t = terms.find((y) => y.id === a.build);
      if (a.what === "add") t.asked.push({ id: `U${++asks}`, text: a.text, state: "todo", who: "", note: a.kind });
      else if (a.what === "edit") x.editItem(folder, a.kind, a.item, { text: a.text, state: a.state });
      else if (a.what === "move") x.moveItem(folder, a.kind, a.item);
      else if (a.what === "remove") { const at = t.asked.findIndex((y) => y.id === a.item); if (at >= 0) t.asked.splice(at, 1); else x.removeItem(folder, a.kind, a.item); }
      else if (a.what === "rename") t.name = a.text;
      else if (a.what === "close") terms.splice(terms.indexOf(t), 1);
      setTimeout(() => server.publishBuilds(), 50);
      if (deaf) { deaf = false; for (const ws of server.server?.clients ?? []) ws.terminate(); } // done, but the answer never arrives
      return { ok: true, message: "Saved, and the lead knows." };
    },
    // the remote desktop: the real viewer, from a folder in MOONLIGHT_STATIC, without a computer behind it
    screen: (_, q, reply) => {
      const state = (more) => reply({ t: "screen", is: "state", state: "ready", displays: [{ id: "1", name: "Left screen" }, { id: "2", name: "Right screen" }], display: "1", ...more });
      seen.push(q);
      if (q.do === "start") void state(); else if (q.do === "display") void state({ display: q.display }); else if (q.do === "open") void reply({ t: "screen", is: "open" }); else if (q.do === "close") void reply({ t: "screen", is: "close", code: 1000 });
      else if (q.do === "get" || q.do === "post") void (async () => {
        const { get } = await import("../apps/mobile/remote-desktop/smoke.mjs"), own = /^(viewer-state|moonlight\/api\/.*)$/.test(q.path), file = own ? { status: 200, type: "application/json", bytes: Buffer.from('{"role":{"default_settings":{},"permissions":[]}}') } : await get(q.path), size = 90 * 1024;
        for (let part = 0, at = 0; at === 0 || at < file.bytes.length; part++, at += size) await reply({ t: "screen", is: "file", id: q.id, status: file.status, type: file.type, part, last: at + size >= file.bytes.length, data: file.bytes.subarray(at, at + size).toString("base64") });
      })();
    },
    start: async (_, b) => { seen.push(b); return { ok: true, message: "Building in garden." }; },
    term: (id) => terminal.view(id), termLeft: (id, viewer) => terminal.left(id, viewer),
    ask: async (device, q, still, viewer) => { phone = device.pk; seen.push(q); return q.what.startsWith("term") ? terminal.ask(q, device.pk, still, viewer) : q.what === "bots" ? { bots } : q.what === "chat" ? { chat: { bot: "b1", messages: [{ id: "m1", from: "bot", text: "Hello. What shall I write?", at: new Date().toISOString(), state: "completed" }], asks: [], busy: false, doing: "", older: null } } : q.what === "builders" ? { builders: [{ agent: "claude-code", models: [{ id: "opus", name: "Opus" }] }] } : {}; },
  });
  server.on("pairRequest", ({ id }) => server.approve(id, x.ALL_RIGHTS));
  await server.start();
  const link = () => { const o = server.createPairingOffer(), at = `http://127.0.0.1:${o.offer.port}`; return `${at}/phone/#${o.qrPayload}`; };
  return { /** Codex goes on, and only the teams go out */ work: (...what) => { work(...what); server.publishTeams(() => x.phoneTeams(terms.map((t) => t.id === "t1" ? { ...t, progress: x.readProgress(folder) } : t), new Set(), live)); }, link, seen, server, typed, shown, /** Claude writes a line */ claude, wanted: () => wanted, /** it asks something, or for a password */ asks: (on, secret = false) => { terms[0].asking = on; shown.t1.secret = secret; terminal.listed(); }, progress: () => x.readProgress(folder), /** cuts every connection, as a phone in a lift would see it */ cut: () => { for (const ws of server.server?.clients ?? []) ws.terminate(); }, /** the next change is done, and the connection breaks before the answer */ loseAnswer: () => { deaf = true; }, right: (name, on) => server.setControl(phone, on, name), stop: async () => { await server.stop(); rmSync(dir, { recursive: true, force: true }); } };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const host = await startHost(Number(process.argv[2] ?? 47811)), control = createServer((q, a) => {
    if (q.url === "/cut") host.cut();
    a.end(JSON.stringify(q.url === "/link" ? { link: host.link() } : { seen: host.seen.filter((x) => x.t || x.what === "say"), progress: host.progress() }));
  }).listen(Number(process.argv[2] ?? 47811) + 1, "127.0.0.1");
  console.log(host.link()); process.on("SIGTERM", async () => { control.close(); await host.stop(); process.exit(0); });
}
