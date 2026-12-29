import { EventEmitter } from "node:events";
import { WebSocketServer, WebSocket } from "ws";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { parseEvent, phoneText, MAX_EVENT_BYTES, type XEvent } from "@xray/schema";
import {
  Channel,
  agents,
  decode,
  type Action,
  type ActionResult,
  type BuildRequest,
  PROJECT_ID,
  ITEM_ID,
  isEdit,
  type Edit,
  MODEL,
  cleanBuilds,
  cleanTeams,
  type Teams,
  type Builds,
  encode,
  token,
  validMac,
  fingerprint,
  type Keys,
  type Offer,
  type Request,
  type Reply,
  type Status,
  type Notice,
  type Answer,
  type Ask,
  type AskRequest,
  type Chat,
  chatChange,
  isDiveAsk,
  isTermAsk,
  termChange,
  type TermView,
  parseAsk,
} from "./protocol";
import { createHash } from "node:crypto";
import { parseScreen, type ScreenHandler, type ScreenRequest, type ScreenReply } from "./screen";
import { Parts, RELAY, Room } from "./relay";
import { MemoryTrustedDeviceStore, type TrustedDevice, type TrustedDeviceStore } from "./store";
export * from "./protocol";
export * from "./store";
export { RELAY, Room, Parts, relaySocket } from "./relay";

type Query = Extract<Request, { t: "snapshot_request" | "replay_request" }>;
export type RemoteServerOptions = {
  /** a room on the relay, for phones that are not on this network */
  room?: string;
  relay?: typeof RELAY;
  /** address of the phone app on the internet, used for the QR code when there is a room */
  site?: string;
  /** folder of the phone app to hand out over plain HTTP on the same port */
  web?: string;
  keys: Keys;
  host?: string;
  advertiseHost?: string;
  port?: number;
  store?: TrustedDeviceStore;
  device?: string;
  builds?: () => Builds;
  act?: (device: TrustedDevice, action: Action) => Promise<ActionResult>;
  start?: (device: TrustedDevice, request: BuildRequest) => Promise<ActionResult>;
  /** bots and project files, for phones that may use them */
  ask?: (device: TrustedDevice, ask: Ask, /** the phone is connected and still may */ still: () => boolean, /** this connection of the phone */ viewer: string) => Promise<Answer>;
  /** a phone asks for the right to the terminals: the person decides at the computer. False: it was asked a moment ago */
  wantTerm?: (device: TrustedDevice) => boolean;
  /** the last phone that looked at OpenDive is gone */
  diveLeft?: () => void;
  /** a terminal as it is now, for the phones that look at it */
  term?: (id: string) => Omit<TermView, "seq"> | null;
  /** this connection of a phone does not look at this terminal any more */
  termLeft?: (id: string, viewer: string) => void;
  screen?: ScreenHandler;
  snapshot?: (query: Query) => XEvent[];
  log?: (reason: string) => void;
};
type ScreenLink = { end(): void; reply(message: ScreenReply): Promise<void>; files: Set<string> };
type Peer = { /** this connection: one phone can have two */ who: string; screen?: ScreenLink; viewer?: object; pk: string; channel: Channel; subscribed: boolean; builds: Set<string>; /** has the list of bots open */ list?: string; /** has OpenDive open: what was sent last */ dive?: string; /** has a terminal open: what it has */ term?: { id: string; had: TermView }; /** counts openings and leavings, so that a late answer opens nothing again */ terms?: number; chat?: { bot: string; had: Chat | null; busy: boolean; again: boolean } };
function clean(events: XEvent[]) {
  const out: XEvent[] = [];
  for (const event of events.slice(-5000)) {
    if (!event.privacy?.redacted || event.privacy.content_retained) continue;
    const r = parseEvent(event);
    if (r.ok && Buffer.byteLength(JSON.stringify(r.event)) <= MAX_EVENT_BYTES)
      out.push(r.event);
  }
  return out;
}
// Yield one bounded frame at a time so big captures don't monopolize Electron.
function* chunks(events: XEvent[]) {
  let page: XEvent[] = [];
  let size = 0;
  for (const event of events) {
    const n = Buffer.byteLength(JSON.stringify(event)) + 1;
    if (size + n > 180000) {
      yield page;
      page = [];
      size = 0;
    }
    page.push(event);
    size += n;
  }
  yield page;
}
function parseEdit(m: Record<string, unknown>, only: (...fields: string[]) => boolean): Edit | null {
  const { what, text } = m, kind = m.kind === "goal" || m.kind === "task" ? m.kind : null, item = typeof m.item === "string" && ITEM_ID.test(m.item) ? m.item : null;
  const words = (x: unknown, max: number): x is string => typeof x === "string" && !!x.trim() && x.length <= max && !/[\x00-\x1f\x7f]/.test(x);
  if (what === "close" && only("id", "build", "what")) return { what };
  if (what === "rename" && only("id", "build", "what", "text") && (text === "" || words(text, 60))) return { what, text };
  if (!kind) return null;
  if (what === "add" && only("id", "build", "what", "kind", "text") && words(text, 400)) return { what, kind, text };
  if (!item) return null;
  if ((what === "move" || what === "remove") && only("id", "build", "what", "kind", "item")) return { what, kind, item };
  const state = (["todo", "doing", "done", "blocked"] as const).find((s) => s === m.state);
  if (what !== "edit" || !only("id", "build", "what", "kind", "item", "text", "state") || (text !== undefined && !words(text, 400)) || (m.state !== undefined && !state) || (text === undefined && !state)) return null;
  return { what, kind, item, ...(text !== undefined ? { text: text as string } : {}), ...(state ? { state } : {}) };
}
function request(m: Record<string, unknown>): Request {
  if (m.t === "screen") { const screen = parseScreen(m); if (!screen) throw Error("Invalid screen request"); return screen; }
  const only = (...fields: string[]) =>
    Object.keys(m).every((k) => k === "t" || fields.includes(k));
  if (m.t === "watchDesktop" && only("on") && typeof m.on === "boolean") return { t: m.t, on: m.on };
  if ((m.t === "subscribe" || m.t === "ping") && only()) return { t: m.t };
  if (m.t === "act") {
    const { id, build, what } = m;
    if (typeof id !== "string" || id.length !== 22 || typeof build !== "string" ||
        build.length > 64 || !/^t\d+$/.test(build)) throw Error("invalid action");
    decode(id, 16);
    if (only("id", "build", "what") && (what === "pause" || what === "resume" || what === "stop"))
      return { t: "act", id, build, what };
    const agent = agents.find(a => a === m.agent);
    if (only("id", "build", "what", "agent") && what === "handover" && agent)
      return { t: "act", id, build, what, agent };
    const edit = parseEdit(m, only);
    if (edit) return { t: "act", id, build, ...edit };
  }
  if (m.t === "ask" && only("id", "ask")) {
    const ask = parseAsk(m.ask);
    if (typeof m.id !== "string" || m.id.length !== 22 || !ask) throw Error("invalid question");
    decode(m.id, 16);
    return { t: "ask", id: m.id, ask };
  }
  if (m.t === "build" && only("id", "request", "projects", "agent", "model", "helpers")) {
    const { id, request, projects } = m, agent = agents.find(a => a === m.agent);
    if (m.agent !== undefined && !agent) throw Error("invalid request");
    const model = typeof m.model === "string" && MODEL.test(m.model) ? m.model : undefined;
    if (m.model !== undefined && (model === undefined || !agent)) throw Error("invalid request");
    if (m.helpers !== undefined && (!Array.isArray(m.helpers) || m.helpers.length > 12)) throw Error("invalid request");
    const helpers = (m.helpers as unknown[] | undefined)?.map((h) => {
      const x = (h ?? {}) as Record<string, unknown>, by = agents.find(a => a === x.agent);
      if (!by || typeof x.model !== "string" || !MODEL.test(x.model) || Object.keys(x).length !== 2) throw Error("invalid request");
      return { agent: by, model: x.model };
    });
    if (typeof id !== "string" || id.length !== 22 || typeof request !== "string" || !request.trim() || request.length > 4000 ||
        !Array.isArray(projects) || projects.length > 6 || !projects.every((p): p is string => typeof p === "string" && PROJECT_ID.test(p)))
      throw Error("invalid request");
    decode(id, 16);
    return { t: "build", id, request, projects, ...(agent ? { agent } : {}), ...(model ? { model } : {}), ...(helpers?.length ? { helpers } : {}) };
  }
  if (m.t === "snapshot_request" && only("live", "captureId")) {
    if (m.captureId === undefined && (m.live === true || m.live === undefined))
      return { t: m.t, live: true };
    if (
      m.live === undefined &&
      typeof m.captureId === "string" &&
      /^[\w-]{1,128}$/.test(m.captureId)
    )
      return { t: m.t, captureId: m.captureId };
  }
  if (
    m.t === "replay_request" &&
    only("from", "to") &&
    typeof m.from === "number" &&
    typeof m.to === "number" &&
    Number.isSafeInteger(m.from) &&
    Number.isSafeInteger(m.to) &&
    m.from <= m.to
  )
    return { t: m.t, from: m.from, to: m.to };
  throw Error("disallowed");
}
export type PairRequest = {
  id: string;
  deviceName: string;
  fingerprint: string;
  pk: string;
};
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".ttf": "font/ttf", ".ico": "image/x-icon" };

/** The phone app itself, and the page without an origin that shows the remote desktop. vercel.json has the same two rules. */
export const PAGE_RULES = "default-src 'none'; script-src 'self'; frame-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; manifest-src 'self'; connect-src ws: 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const VIEWER_RULES = "sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

/** Hands out the phone app and nothing else: only plain file names below its own folder, only for reading. */
async function servePhone(dir: string | undefined, q: IncomingMessage, a: ServerResponse) {
  const no = (code: number) => { a.writeHead(code, { "content-type": "text/plain", "x-content-type-options": "nosniff" }); a.end(); };
  if (!dir) return no(404);
  if (q.method !== "GET" && q.method !== "HEAD") return no(405);
  let path: string;
  try { path = decodeURIComponent((q.url ?? "/").split("?")[0]); } catch { return no(400); }
  if (path === "/") { a.writeHead(302, { location: "/phone/" }); return void a.end(); }
  if (!path.startsWith("/phone/")) return no(404);
  path = path.slice(6);
  if (path === "/") path = "/index.html";
  const parts = path.split("/").slice(1), type = TYPES[extname(path).toLowerCase()];
  if (!type || parts.length > 20 || !parts.every((x) => /^[\w@+][\w@+. -]*$/.test(x))) return no(404);
  try {
    const body = await readFile(join(dir, ...parts));
    const viewer = path === "/viewer.html";
    a.writeHead(200, { "content-type": type, "content-length": body.length, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": viewer ? "SAMEORIGIN" : "DENY",
      "cache-control": /\.(js|ttf|png)$/.test(path) ? "public, max-age=86400" : "no-cache",
      "content-security-policy": viewer ? VIEWER_RULES : PAGE_RULES });
    a.end(q.method === "HEAD" ? undefined : body);
  } catch { no(404); }
}

/** A phone that came in through the relay, in the shape of a socket so that the same checks apply to it. */
class FarSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN;
  get bufferedAmount() { return this.room.bufferedAmount; }
  private parts = new Parts();
  constructor(private c: string, private room: Room, private gone: () => void) { super(); }
  take(n: { x?: 1; k?: 1 | 2; d?: string }) {
    if (n.x) return this.end();
    if (n.k === 2) return void this.emit("pong");
    if (n.d === undefined) return;
    const text = this.parts.add(n as Parameters<Parts["add"]>[0]);
    if (text === null || (text?.length ?? 0) > 256 * 1024) return this.terminate();
    if (text !== undefined) this.emit("message", text, false);
  }
  send(text: string, done?: (err?: Error) => void) { this.room.text(this.c, text); if (done) setTimeout(done, 40); } // big answers go out page by page
  ping() { this.room.note({ c: this.c, k: 1 }); }
  close() { this.terminate(); }
  terminate() { if (this.readyState === WebSocket.OPEN) this.room.note({ c: this.c, x: 1 }); this.end(); }
  end() { if (this.readyState !== WebSocket.OPEN) return; this.readyState = WebSocket.CLOSED; this.gone(); this.emit("close"); }
}

/** What a paired phone may do, each switched apart from the others. */
export type Right = "control" | "start" | "bots" | "screen" | "dive" | "terminal";
export const ALL_RIGHTS: Record<Right, boolean> = { control: true, start: true, bots: true, screen: true, dive: true, terminal: true };
export class RemoteServer extends EventEmitter<{ pairRequest: [PairRequest] }> {
  private server?: WebSocketServer;
  private http?: HttpServer;
  private room?: Room;
  private far = new Map<string, FarSocket>();
  /** whether the relay can be reached right now */
  get away() { return this.room?.joined ?? false; }
  private timer?: NodeJS.Timeout;
  private store: TrustedDeviceStore;
  private offer?: Offer;
  private peers = new Map<WebSocket, Peer>();
  private actions = new Map<string, { ids: Set<string>; dispatched: Set<string>; times: number[]; edits: number[]; /** what became of the last changes to a list, or will */ said: Map<string, Promise<{ ok: boolean; message: string }>> }>();
  private pending = new Map<string, (rights: Partial<Record<Right, boolean>> | null) => void>();
  private history: XEvent[] = [];
  private queue: XEvent[] = [];
  private status?: Status;
  constructor(private options: RemoteServerOptions) {
    super();
    this.store = options.store ?? new MemoryTrustedDeviceStore();
  }
  async start() {
    if (this.server) throw Error("already started");
    const http = (this.http = createServer((q, a) => servePhone(this.options.web, q, a)));
    http.headersTimeout = http.requestTimeout = 10_000;
    http.maxConnections = 64;
    const s = (this.server = new WebSocketServer({
      server: http,
      path: "/xray",
      maxPayload: 256 * 1024,
      perMessageDeflate: false,
    }));
    s.on("error", () => {}); // listening problems are reported below
    s.on("connection", (ws) => this.accept(ws));
    const listen = (port: number) =>
      new Promise<void>((resolve, reject) => {
        http.once("error", reject);
        http.listen(port, this.options.host ?? "0.0.0.0", () => { http.off("error", reject); resolve(); });
      });
    // The same port every time keeps a phone's home screen icon working. Any free one will do when it is taken.
    try { await listen(this.options.port ?? 0); }
    catch (e) { if (!this.options.port || (e as NodeJS.ErrnoException).code !== "EADDRINUSE") { this.server = this.http = undefined; throw e; } await listen(0); }
    http.on("error", () => {});
    if (this.options.room) {
      const room = (this.room = new Room(this.options.room, "pc", (url) => new WebSocket(url) as unknown as globalThis.WebSocket, true, this.options.relay));
      room.onLost = () => { for (const f of [...this.far.values()]) f.end(); };
      room.onNote = (n) => {
        const f = this.far.get(n.c);
        if (n.o && !f) {
          if (this.far.size >= 5) return room.note({ c: n.c, x: 1 });
          const socket = new FarSocket(n.c, room, () => this.far.delete(n.c));
          this.far.set(n.c, socket);
          this.accept(socket as unknown as WebSocket);
        } else f?.take(n);
      };
      room.start();
    }
    this.timer = setInterval(() => {
      if (this.queue.length) {
        const batch = chunks(this.queue).next().value!;
        this.queue.splice(0, batch.length);
        this.publish({ t: "events", batch }, true);
      }
    }, 250);
  }
  async stop() {
    clearInterval(this.timer);
    clearTimeout(this.listTimer);
    clearTimeout(this.diveTimer);
    this.listTimer = this.diveTimer = undefined;
    clearTimeout(this.termTimer); this.termTimer = undefined;
    this.offer = undefined;
    for (const f of [...this.far.values()]) f.terminate();
    this.room?.stop();
    this.room = undefined;
    this.pending.clear();
    for (const peer of this.peers.values()) peer.screen?.end();
    this.peers.clear();
    this.termLeft();
    this.history = [];
    this.queue = [];
    this.status = undefined;
    const s = this.server;
    if (!s) return;
    for (const ws of s.clients) ws.terminate();
    await new Promise<void>((resolve) => s.close(() => resolve()));
    this.http?.closeAllConnections();
    await new Promise<void>((resolve) => this.http ? this.http.close(() => resolve()) : resolve());
    this.server = this.http = undefined;
  }
  createPairingOffer() {
    const addr = this.http?.address();
    const host = this.options.advertiseHost ?? this.options.host;
    if (
      !addr ||
      typeof addr === "string" ||
      !host ||
      host === "0.0.0.0" ||
      !/^[\w.-]+$/.test(host)
    )
      throw Error("Start with a reachable advertiseHost");
    const offer = {
      host,
      port: addr.port,
      pk: encode(this.options.keys.publicKey),
      code: token(),
      expires: Date.now() + 120000,
    };
    this.offer = { ...offer };
    const link =
        "xray://pair?h=" +
        host +
        "&p=" +
        addr.port +
        "&k=" +
        offer.pk +
        "&c=" +
        offer.code +
        "&e=" +
        offer.expires +
        (this.options.room ? "&r=" + this.options.room : "");
    // Everything after # stays on the phone: browsers never send it over the network.
    return { offer, qrPayload: link, webLink: this.options.room && this.options.site ? `${this.options.site}#${link}` : this.options.web ? `http://${host}:${addr.port}/phone/#${link}` : null };
  }
  /** The code on the screen is void from now on. */
  cancelOffer() { this.offer = undefined; }
  approve(id: string, rights: Partial<Record<Right, boolean>> = {}) {
    this.pending.get(id)?.(rights);
  }
  reject(id: string) {
    this.pending.get(id)?.(null);
  }
  /** this phone is connected now */
  here(pk: string) { return [...this.peers.values()].some((p) => p.pk === pk); }
  /** a paired phone is connected now */
  get watched() { return this.peers.size > 0; }
  setControl(pk: string, allowed: boolean, what: Right = "control") {
    const device = this.store.list().find(d => d.pk === pk);
    if (!device || typeof allowed !== "boolean") throw Error("Invalid device or permission");
    this.store.save({ ...device, [what]: allowed });
    this.turns.set(`${pk} ${what}`, (this.turns.get(`${pk} ${what}`) ?? 0) + 1);
    for (const [ws, p] of this.peers)
      if (p.pk === pk) {
        if (what === "screen" && !allowed) {
          if (p.viewer) p.viewer = {};
          if (p.screen) { p.screen.end(); this.send(ws, p, { t: "screen", is: "state", state: "failed", code: "not-allowed" }); }
        }
        if (what === "bots" && !allowed) p.list = p.chat = undefined;
        if (what === "dive" && !allowed) { p.dive = undefined; this.diveLeft(); }
        if (what === "terminal" && !allowed) { p.term = undefined; p.terms = (p.terms ?? 0) + 1; this.termLeft(); }
        this.send(ws, p, this.rights(pk));
      }
  }
  private rights(pk: string): Reply {
    const device = this.store.list().find(d => d.pk === pk);
    return { t: "control", allowed: device?.control === true, start: device?.start === true, bots: device?.bots === true, screen: device?.screen === true, dive: device?.dive === true, terminal: device?.terminal === true, ...(this.options.wantTerm ? { wants: true } : {}) };
  }
  private async act(ws: WebSocket, p: Peer, action: Action | BuildRequest, now: number) {
    const small = action.t === "act" && isEdit(action);
    const recent = this.actions.get(p.pk) ?? { ids: new Set<string>(), dispatched: new Set<string>(), times: [], edits: [], said: new Map<string, Promise<{ ok: boolean; message: string }>>() };
    let settle: (r: { ok: boolean; message: string }) => void = () => {};
    const reply = (ok: boolean, message: string) => {
      settle({ ok, message });
      if (this.peers.get(ws) === p) this.send(ws, p, { t: "acted", id: action.id, ok, message });
    };
    const device = this.store.list().find(d => d.pk === p.pk);
    // The answer was lost with the connection and the phone asks again: it hears the same, and nothing is done twice.
    const before = small && recent.said.get(action.id);
    if (before) { const { ok, message } = await before; return reply(ok, message); }
    if (recent.ids.has(action.id) || recent.dispatched.has(action.id)) return small ? reply(false, "This was sent before. Look at the list first.") : undefined;
    recent.ids.add(action.id);
    if (small) { recent.said.set(action.id, new Promise((done) => { settle = done; })); if (recent.said.size > 256) recent.said.delete(recent.said.keys().next().value!); }
    if (recent.ids.size > 256) recent.ids.delete(recent.ids.values().next().value!);
    this.actions.set(p.pk, recent);
    const start = action.t === "build";
    if (device?.[start ? "start" : "control"] !== true) return reply(false, start ? "Starting builds is off for this phone." : "Control is off.");
    // What is in the list is what the AI works on, so changing it needs the right to give it work. A name does not.
    if (action.t === "act" && isEdit(action) && action.what !== "rename" && action.what !== "close" && device.start !== true) return reply(false, "Starting builds is off for this phone, so it cannot change what a build does.");
    // Changing a list takes many small steps; they have an allowance of their own and do not use up the one for Stop.
    const kept = small ? "edits" : "times";
    recent[kept] = recent[kept].filter(t => now - t < 60000);
    if (small ? recent.edits.length >= 40 : recent.times.length >= 10 || recent.times.some(t => now - t < 1000))
      return reply(false, "Please wait before trying again.");
    recent[kept].push(now);
    if (start ? !this.options.start : !p.builds.has(action.build) || !this.options.act) return reply(false, "Build unavailable.");
    // A flood of rejected requests must not evict IDs that reached the app.
    recent.dispatched.add(action.id);
    if (recent.dispatched.size > 256) recent.dispatched.delete(recent.dispatched.values().next().value!);
    try {
      const result = await (action.t === "build" ? this.options.start!(device, action) : this.options.act!(device, action));
      reply(result.ok === true, result.message.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 160));
    } catch {
      reply(false, "Could not complete that action.");
    }
  }
  /** Counts how often the right to the bots changed, so that an answer from before a change never goes out after it. */
  private turns = new Map<string, number>();
  /** Per phone and not per connection, so that connecting again does not start a new allowance. */
  private load = new Map<string, { times: number[]; busy: number }>();
  /** Which AI can build, and its models, belongs to starting builds as well. */
  private mayAsk(pk: string, what?: Ask["what"]) {
    const d = this.store.list().find((x) => x.pk === pk);
    if (isDiveAsk(what)) return d?.dive === true ? d : undefined;
    if (isTermAsk(what)) return d?.terminal === true ? d : undefined;
    if (what === "plans" || what === "savePlan" || what === "removePlan") return d?.start === true ? d : undefined;
    return d && (d.bots === true || (what === "builders" && d.start === true)) ? d : undefined;
  }
  private async ask(ws: WebSocket, p: Peer, { id, ask }: AskRequest, now: number) {
    const reply = (ok: boolean, rest: { message?: string; data?: Answer }) => { if (this.peers.get(ws) === p) this.send(ws, p, { t: "answer", id, ok, ...rest }); };
    if (ask.what === "wantTerm") {
      const phone = this.store.list().find((d) => d.pk === p.pk);
      if (!phone || !this.options.wantTerm) return reply(false, { message: "On your computer, open Phone in X-RAY and turn on Terminals for this phone." });
      if (phone.terminal !== true && !this.options.wantTerm(phone)) return reply(false, { message: "Your computer was asked a moment ago. Answer there, or try again in a minute." });
      return reply(true, {});
    }
    const device = this.mayAsk(p.pk, ask.what), own = isDiveAsk(ask.what) ? "dive" : isTermAsk(ask.what) ? "terminal" : "", count = () => own ? `${this.turns.get(`${p.pk} ${own}`) ?? 0}` : `${this.turns.get(p.pk + " bots") ?? 0} ${["builders", "plans", "savePlan", "removePlan"].includes(ask.what) ? this.turns.get(p.pk + " start") ?? 0 : ""}`, turn = count(), still = () => count() === turn && !!this.mayAsk(p.pk, ask.what);
    const gone = own === "dive" ? "This phone may not use OpenDive any more." : own ? "This phone may not use the terminals any more." : "This phone may not use the bots any more.";
    const permission = own === "dive" ? "OpenDive" : own ? "Terminals" : ["builders", "plans", "savePlan", "removePlan"].includes(ask.what) ? "May start builds" : "May use my bots";
    if (!device || !this.options.ask) return reply(false, { message: `On your computer, open Phone in X-RAY and turn on ${permission} for this phone.` });
    // Leaving is always possible: otherwise a terminal would keep the size of a phone that is gone.
    if (ask.what === "termLeave") { p.term = undefined; p.terms = (p.terms ?? 0) + 1; this.termLeft(); return reply(true, {}); }
    // Keys come quickly one after the other, so a terminal has an allowance of its own.
    const allowance = own === "terminal" ? `${p.pk} ${own}` : p.pk, load = this.load.get(allowance) ?? { times: [], busy: 0 };
    this.load.set(allowance, load);
    load.times = load.times.filter((t) => now - t < 10_000);
    if (load.times.length >= (own === "terminal" ? 150 : 40) || load.busy >= 8) return reply(false, { message: "Please wait a moment." });
    load.times.push(now);
    if (ask.what === "leave") { p.chat = undefined; return reply(true, {}); }
    if (ask.what === "diveLeave") { p.dive = undefined; this.diveLeft(); return reply(true, {}); }
    if (ask.what === "dive") { p.dive ??= ""; this.looked = true; }
    const opening = ask.what === "term" ? (p.terms = (p.terms ?? 0) + 1) : 0;
    // Watching begins before the answer, so that nothing in between is lost; the change is worked out from what was sent.
    const open: Peer["chat"] = ask.what === "chat" && !ask.before ? { bot: ask.bot, had: null, busy: false, again: false } : undefined;
    if (open) p.chat = open;
    load.busy++;
    try {
      const data = await this.options.ask(device, ask, () => still() && this.peers.get(ws) === p && (!opening || p.terms === opening), p.who);
      if (data.term) this.termSeen.set(`${p.who} ${data.term.id}`, [data.term.id, p.who]);
      if (!still()) { if (open && p.chat === open) p.chat = undefined; return reply(false, { message: gone }); }
      if (Buffer.byteLength(JSON.stringify(data)) > 190_000) throw new Error("This reply is too large for the phone.");
      if (ask.what === "dive" && p.dive !== undefined) p.dive = JSON.stringify(data.dive);
      if (data.term && p.terms === opening && this.peers.get(ws) === p) p.term = { id: data.term.id, had: data.term };
      if (ask.what === "bots") p.list = JSON.stringify(data.bots ?? []);
      reply(true, { data });
      if (open && data.chat) { open.had = data.chat; if (open.again) this.botChanged(open.bot); }
    } catch (e) {
      if (open && p.chat === open) p.chat = undefined;
      if (!still()) return reply(false, { message: gone });
      const text = e instanceof Error ? phoneText(e.message) : "";
      reply(false, { message: text && !/[\\/]/.test(text) ? text.replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 200) : "That did not work." }); // no paths to the phone
    } finally { load.busy--; if (opening) this.termLeft(); }
  }
  private diveTimer?: NodeJS.Timeout;
  /** Something happened in OpenDive: phones that look at it get the new view, at most about three times a second. */
  diveChanged() {
    if (this.diveTimer || !this.options.ask || ![...this.peers.values()].some((p) => p.dive !== undefined)) return;
    this.diveTimer = setTimeout(() => { this.diveTimer = undefined; void this.sendDive(); }, 300);
  }
  private looked = false;
  /** Nobody looks at OpenDive any more: what was kept for the phones is dropped at once. */
  private diveLeft() { if (this.looked && !this.divers) { this.looked = false; this.options.diveLeft?.(); } }
  /** a phone looks at OpenDive now */
  get divers() { return [...this.peers.values()].some((p) => p.dive !== undefined); }
  private async sendDive() {
    for (const [ws, p] of this.peers) {
      const device = p.dive === undefined ? undefined : this.mayAsk(p.pk, "dive");
      if (!device) continue;
      try {
        const dive = (await this.options.ask!(device, { what: "dive" }, () => true, p.who)).dive, text = JSON.stringify(dive);
        if (!dive || this.peers.get(ws) !== p || p.dive === undefined || p.dive === text || !this.mayAsk(p.pk, "dive")) continue;
        p.dive = text;
        this.send(ws, p, { t: "dive", dive });
      } catch { /* the next change tries again */ }
    }
  }
  private termTimer?: NodeJS.Timeout;
  private termSeen = new Map<string, [id: string, viewer: string]>();
  /** Something appeared in a terminal: phones that look at it get the lines that changed, at most about four times a second. */
  termChanged(id: string) {
    if (this.termTimer || ![...this.peers.values()].some((p) => p.term?.id === id)) return;
    this.termTimer = setTimeout(() => { this.termTimer = undefined; this.sendTerms(); }, 250);
  }
  private sendTerms() {
    const seen = new Map<string, Omit<TermView, "seq"> | null>();
    for (const [ws, p] of this.peers) {
      const open = p.term;
      if (!open || !this.mayAsk(p.pk, "term")) continue;
      try {
        if (!seen.has(open.id)) seen.set(open.id, this.options.term?.(open.id) ?? null);
        const now = seen.get(open.id), seq = open.had.seq + 1, change = now && termChange(open.had, { ...now, seq });
        if (!now) { p.term = undefined; this.send(ws, p, { t: "termClosed", id: open.id }); this.termLeft(); continue; }
        if (!change) continue;
        open.had = { ...now, seq };
        this.send(ws, p, { t: "term", change: { ...change, seq } });
      } catch { /* the next change tries again */ }
    }
  }
  /** Tells the computer which phone left which terminal, so that it gets its own size back. */
  private termLeft() {
    const open = new Set([...this.peers.values()].map((p) => `${p.who} ${p.term?.id}`));
    for (const [key, [id, viewer]] of [...this.termSeen]) if (!open.has(key)) { this.termSeen.delete(key); this.options.termLeft?.(id, viewer); }
  }
  private listTimer?: NodeJS.Timeout;
  /** Something happened at a bot: phones that look at it get what changed, at most about twice a second. */
  botChanged(bot?: string) {
    if (!this.options.ask || !this.peers.size) return;
    if (!this.listTimer && [...this.peers.values()].some((p) => p.list !== undefined)) this.listTimer = setTimeout(() => { this.listTimer = undefined; void this.sendList(); }, 1500);
    if (bot) for (const [ws, p] of this.peers) if (p.chat?.bot === bot) void this.sendChat(ws, p, p.chat);
  }
  private async sendList() {
    for (const [ws, p] of this.peers) {
      const device = p.list === undefined ? undefined : this.mayAsk(p.pk);
      if (!device) continue;
      try {
        const bots = (await this.options.ask!(device, { what: "bots" }, () => true, p.who)).bots ?? [], text = JSON.stringify(bots);
        if (this.peers.get(ws) !== p || p.list === undefined || p.list === text || !this.mayAsk(p.pk)) continue;
        p.list = text;
        this.send(ws, p, { t: "bots", bots });
      } catch { /* the next change tries again */ }
    }
  }
  private async sendChat(ws: WebSocket, p: Peer, open: NonNullable<Peer["chat"]>) {
    if (open.busy || !open.had) { open.again = true; return; }
    open.busy = true;
    try {
      do {
        open.again = false;
        await new Promise((r) => setTimeout(r, 450));
        const device = this.mayAsk(p.pk);
        if (!device || p.chat !== open || this.peers.get(ws) !== p) return;
        const now = (await this.options.ask!(device, { what: "chat", bot: open.bot }, () => true, p.who)).chat;
        if (!now || p.chat !== open || !this.mayAsk(p.pk)) return;
        const change = chatChange(open.had!, now);
        open.had = now;
        if (change) this.send(ws, p, { t: "chat", change });
      } while (open.again);
    } catch { /* the next change tries again */ } finally { open.busy = false; }
  }
  revoke(pk: string) {
    this.store.revoke(pk);
    this.actions.delete(pk);
    for (const what of [" bots", " dive", " terminal"]) this.turns.set(pk + what, (this.turns.get(pk + what) ?? 0) + 1);
    for (const [ws, p] of this.peers)
      if (p.pk === pk) {
        p.screen?.end();
        this.peers.delete(ws);
        this.diveLeft();
        this.termLeft();
        ws.terminate();
      }
  }
  broadcast(batch: XEvent[]) {
    if (!this.server) return;
    const events = clean(batch);
    this.history = this.history.concat(events).slice(-5000);
    if ([...this.peers.values()].some((p) => p.subscribed))
      this.queue = this.queue.concat(events).slice(-5000);
  }
  setStatus(status: Status) {
    this.status = status;
    this.publish({ ...status, t: "status" });
  }
  notify(notice: Notice) {
    this.publish({ ...notice, t: "notification" });
  }
  publishBuilds() {
    this.teams = ""; // the list has them too, and may be newer than what went out alone
    if (this.peers.size && this.options.builds)
      this.publish({ t: "builds", ...cleanBuilds(this.options.builds()) });
  }
  /** Who works right now, between two whole lists. Nothing is worked out while no phone looks. */
  publishTeams(teams: () => Teams) {
    if (!this.peers.size) return;
    const now = cleanTeams(teams()), text = JSON.stringify(now);
    if (text === this.teams) return;
    this.teams = text;
    this.publish({ t: "teams", ...now });
  }
  private teams = "";
  /** Bind the share to one existing socket. Never follow a reconnect or broadcast frames. */
  screenSink(id: string) {
    if (!this.store.list().some(d => d.pk === id && d.screen === true)) return;
    const match = [...this.peers].find(([ws, p]) => p.pk === id && p.viewer && ws.readyState === WebSocket.OPEN);
    if (!match) return;
    const [ws, peer] = match;
    const viewer = peer.viewer;
    return (jpeg: string) => {
      if (peer.viewer !== viewer || this.peers.get(ws) !== peer || ws.readyState !== WebSocket.OPEN || jpeg.length > 150000) return false;
      if (!jpeg || ws.bufferedAmount < 48000) this.send(ws, peer, { t: "desktop", jpeg });
      return true;
    };
  }

  private send(
    ws: WebSocket,
    p: Peer,
    msg: Reply,
    flushed?: (err?: Error) => void,
  ) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const frame = JSON.stringify(p.channel.seal(msg));
    if (frame.length > 262144 || ws.bufferedAmount > 16 * 1024 * 1024)
      return ws.terminate();
    ws.send(frame, flushed);
    if (msg.t === "builds") p.builds = new Set(msg.builds.map(b => b.id));
  }
  private publish(msg: Reply, live = false) {
    for (const [ws, p] of this.peers)
      if (!live || p.subscribed) this.send(ws, p, msg);
  }
  private screen(ws: WebSocket, peer: Peer, id: string, m: ScreenRequest, deny: () => void) {
    const device = this.store.list().find(d => d.pk === peer.pk);
    const handle = this.options.screen;
    if (!device?.screen || !handle) {
      peer.screen?.end();
      return this.send(ws, peer, { t: "screen", is: "state", state: "failed", code: device?.screen ? "no-runtime" : "not-allowed" });
    }
    const phone = { id: createHash("sha256").update(peer.pk).digest("hex"), name: device.deviceName, link: id };
    if (!peer.screen) {
      const files = new Set<string>();
      let queue = Promise.resolve(), pending = 0;
      const reply = (message: ScreenReply) => {
        if (peer.screen?.reply !== reply) return Promise.resolve();
        if (message.is === "state" && (message.state === "ended" || (message.state === "failed" && message.code !== "busy"))) files.clear();
        if (++pending > 256) { deny(); return Promise.resolve(); }
        // Seal only at send time. Other traffic shares the channel counter.
        queue = queue.then(async () => {
          while (peer.screen?.reply === reply && ws.readyState === WebSocket.OPEN) {
            if (ws.bufferedAmount > 512 * 1024) {
              await new Promise(resolve => setTimeout(resolve, 15));
              continue;
            }
            if (message.is === "file" && message.last) files.delete(message.id);
            this.send(ws, peer, message);
            break;
          }
          pending--;
        }).catch(deny);
        return queue;
      };
      peer.screen = { files, reply, end() {
        peer.screen = undefined;
        handle(phone, { t: "screen", do: "end" }, reply);
      } };
    }
    if (m.do === "get" || m.do === "post") {
      const files = peer.screen.files;
      if (files.has(m.id) || files.size >= 6) return deny();
      files.add(m.id);
    }
    if (m.do === "end") peer.screen.files.clear();
    handle(phone, m, peer.screen.reply);
  }
  private accept(ws: WebSocket) {
    ws.on("error", () => ws.terminate());
    if (!this.server || this.server.clients.size > 5) return ws.terminate();
    const challenge = token(),
      id = token();
    let alive = true,
      deadline = setTimeout(() => ws.terminate(), 10000);
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 20000);
    ws.on("pong", () => {
      alive = true;
    });
    ws.on("close", () => {
      clearTimeout(deadline);
      clearInterval(heartbeat);
      this.peers.get(ws)?.screen?.end();
      this.peers.delete(ws);
      this.diveLeft();
      this.termLeft();
      this.pending.delete(id);
    });
    ws.send(JSON.stringify({ challenge }));
    let streaming = false;
    let since = Date.now(),
      count = 0,
      lastQuery = 0;
    let credit = 120, refill = Date.now();
    const deny = () => {
      this.peers.get(ws)?.screen?.end();
      this.pending.delete(id);
      this.peers.delete(ws);
      this.diveLeft();
      this.termLeft();
      ws.terminate();
      (this.options.log ?? console.warn)(
        "X-RAY remote rejected frame or approval",
      );
    };
    ws.on("message", (raw, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        const now = Date.now();
        if (now - since >= 1000) {
          count = 0;
          since = now;
        }
        if (binary || this.pending.has(id)) return deny();
        const frame = JSON.parse(raw.toString());
        const peer = this.peers.get(ws);
        if (peer) {
          const m = request(peer.channel.open(frame));
          if (m.t === "screen" && this.store.list().some(d => d.pk === this.peers.get(ws)?.pk && d.screen === true)) {
            credit = Math.min(120, credit + Math.max(0, now - refill) * 0.06);
            refill = now;
            if (credit < 1) return deny();
            credit--;
            return this.screen(ws, peer, id, m, deny);
          }
          if (++count > 24) return deny();
          if (m.t === "screen") return this.screen(ws, peer, id, m, deny);
          if (m.t === "act" || m.t === "build") return void this.act(ws, peer, m, now).catch(deny);
          if (m.t === "ask") return void this.ask(ws, peer, m, now).catch(deny);
          if (m.t === "watchDesktop") { peer.viewer = m.on ? {} : undefined; return; }
          if (m.t === "subscribe") peer.subscribed = true;
          if (m.t === "snapshot_request" || m.t === "replay_request") {
            if (streaming || now - lastQuery < 500) return deny();
            lastQuery = now;
            let events = this.options.snapshot
              ? clean(this.options.snapshot(m))
              : m.t === "snapshot_request" && m.captureId
                ? []
                : this.history;
            if (m.t === "replay_request")
              events = events.filter(
                (e) =>
                  Date.parse(e.occurred_at) >= m.from &&
                  Date.parse(e.occurred_at) <= m.to,
              );
            streaming = true;
            const pages = chunks(events);
            let sent = 0;
            const next = () => {
              if (this.peers.get(ws) !== peer) return;
              const page = pages.next().value!;
              sent += page.length;
              const more = sent < events.length;
              this.send(
                ws,
                peer,
                {
                  t: "snapshot",
                  events: page,
                  more,
                  replay: m.t === "replay_request",
                },
                (err) => {
                  if (err) return ws.terminate();
                  if (more) setImmediate(next);
                  else streaming = false;
                },
              );
            };
            next();
          }
          return;
        }
        if (++count > 24) return deny();
        const { pk, t } = frame;
        const channel = new Channel(this.options.keys, pk, challenge);
        const proof = channel.open(frame.proof);
        if (
          proof.t !== t ||
          typeof proof.client !== "string" ||
          !/^[-\w]{22}$/.test(proof.client)
        )
          return deny();
        const establish = () => {
          clearTimeout(deadline);
          const p: Peer = { who: token(), channel, pk, subscribed: false, builds: new Set<string>() };
          this.peers.set(ws, p);
          this.send(ws, p, {
            t: "hello", desktop: true,
            device: this.options.device ?? "Desktop",
            version: 1,
            client: proof.client,
          });
          this.send(ws, p, this.rights(pk));
          this.teams = "";
          if (this.options.builds) this.send(ws, p, { t: "builds", ...cleanBuilds(this.options.builds()) });
          if (this.status) this.send(ws, p, { ...this.status, t: "status" });
        };
        const devices = this.store.list();
        if (t === "resume" && devices.some((d) => d.pk === pk))
          return establish();
        const offer = this.offer;
        if (
          t !== "pair" ||
          devices.some((d) => d.pk === pk) ||
          !offer ||
          now >= offer.expires ||
          devices.length >= 5 ||
          !validMac(offer.code, pk, proof.mac)
        )
          return deny();
        this.offer = undefined;
        const deviceName = proof.deviceName;
        if (
          typeof deviceName !== "string" ||
          !/^[- ._a-zA-Z0-9]{1,48}$/.test(deviceName)
        )
          return deny();
        clearTimeout(deadline);
        deadline = setTimeout(
          () => this.reject(id),
          Math.max(1, offer.expires - now),
        );
        this.pending.set(id, (rights) => {
          this.pending.delete(id);
          try {
            if (
              !rights ||
              Date.now() >= offer.expires ||
              ws.readyState !== WebSocket.OPEN ||
              this.store.list().length >= 5
            )
              return deny();
            this.store.save({ pk, deviceName, ...rights });
            establish();
          } catch {
            deny();
          }
        });
        this.emit("pairRequest", {
          id,
          deviceName,
          fingerprint: fingerprint(offer.pk, pk),
          pk,
        });
      } catch {
        deny();
      }
    });
  }
}
