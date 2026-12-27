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
  await build({ stdin: { contents: `export { RemoteServer, MemoryTrustedDeviceStore, keyPair, ALL_RIGHTS } from "./src/index.ts"; export { startProgress, editItem, moveItem, removeItem, readProgress } from "../engine/src/progress.ts"; export { phoneBuilds } from "../../apps/desktop/electron/phoneBuilds.ts";`, resolveDir: join(root, "packages/remote"), loader: "ts" },
    bundle: true, format: "esm", platform: "node", outfile: file, external: ["ws", "node:*"], banner: { js: `import { createRequire as __ownRequire } from "node:module"; const require = __ownRequire(import.meta.url);` }, logLevel: "error", alias: { "@xray/schema": join(root, "packages/schema/src/index.ts"), "@xray/engine": join(root, "packages/engine/src/progress.ts") } });
  let x; try { x = await import(pathToFileURL(file).href); } finally { rmSync(file, { force: true }); }
  const folder = join(dir, "shop");
  x.startProgress(folder, ["Open the shop", "Sell the first plant"], ["Make the title bigger", "Fix the cart", "Read /home/me/secret.txt", ...Array.from({ length: 12 }, (_, i) => `Small task ${i + 1}`)]);
  x.editItem(folder, "task", "T2", { state: "doing", who: "Codex" }); for (let i = 5; i < 13; i++) x.editItem(folder, "task", `T${i}`, { state: "done" });
  const terms = [
    { id: "t1", folder, title: "Claude Code", exit: null, asked: [], plan: { auto: true, lead: { agent: "claude-code" }, workers: [{ agent: "codex" }] }, waitUntil: null, asking: false },
    { id: "t2", folder: join(dir, "blog"), title: "Codex", exit: 0, asked: [], plan: { auto: false, lead: { agent: "codex" }, workers: [] }, waitUntil: null, asking: false, progress: { now: "", ask: "", goals: [{ id: "G1", text: "Fix the sign-in", state: "blocked", who: "", note: "Needs the password of the mail account" }], tasks: [] } },
  ];
  const seen = [], bots = [{ id: "b1", name: "Ada", title: "", about: "Writes your mails", provider: "free", model: "free/model", look: { shape: "cube", color: "#5EA0FF", expression: "happy", phase: 0 }, busy: false, doing: "", asks: false, unread: 0, preview: "Hello", at: new Date().toISOString() }];
  let asks = 0, deaf = false, phone = "";
  const server = new x.RemoteServer({
    keys: x.keyPair(), host: "127.0.0.1", port, store: new x.MemoryTrustedDeviceStore(), web: join(root, "apps/desktop/dist-phone"), log: () => {},
    builds: () => x.phoneBuilds(terms.map((t) => t.id === "t1" ? { ...t, progress: x.readProgress(folder) } : t), [{ agent: "codex", name: "5 hours", used: 40, resetsAt: Date.now() + 3600e3 }], new Set(), [{ id: "0123456789abcdef", name: "shop", building: true }, { id: "fedcba9876543210", name: "garden", building: false }]),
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
    start: async (_, b) => { seen.push(b); return { ok: true, message: "Building in garden." }; },
    ask: async (_, q) => { seen.push(q); return q.what === "bots" ? { bots } : q.what === "chat" ? { chat: { bot: "b1", messages: [{ id: "m1", from: "bot", text: "Hello. What shall I write?", at: new Date().toISOString(), state: "completed" }], asks: [], busy: false, doing: "", older: null } } : q.what === "builders" ? { builders: [{ agent: "claude-code", models: [{ id: "opus", name: "Opus" }] }] } : {}; },
  });
  server.on("pairRequest", ({ id }) => server.approve(id, x.ALL_RIGHTS));
  await server.start();
  const link = () => { const o = server.createPairingOffer(), at = `http://127.0.0.1:${o.offer.port}`; return `${at}/phone/#${o.qrPayload}`; };
  return { link, seen, server, progress: () => x.readProgress(folder), /** cuts every connection, as a phone in a lift would see it */ cut: () => { for (const ws of server.server?.clients ?? []) ws.terminate(); }, /** the next change is done, and the connection breaks before the answer */ loseAnswer: () => { deaf = true; }, right: (name, on) => server.setControl(phone, on, name), stop: async () => { await server.stop(); rmSync(dir, { recursive: true, force: true }); } };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const host = await startHost(Number(process.argv[2] ?? 47811)), control = createServer((q, a) => {
    if (q.url === "/cut") host.cut();
    a.end(JSON.stringify(q.url === "/link" ? { link: host.link() } : { seen: host.seen.filter((x) => x.t || x.what === "say"), progress: host.progress() }));
  }).listen(Number(process.argv[2] ?? 47811) + 1, "127.0.0.1");
  console.log(host.link()); process.on("SIGTERM", async () => { control.close(); await host.stop(); process.exit(0); });
}
