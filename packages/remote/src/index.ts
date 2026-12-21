import { EventEmitter } from "node:events";
import { WebSocketServer, WebSocket } from "ws";
import { parseEvent, MAX_EVENT_BYTES, type XEvent } from "@xray/schema";
import {
  Channel,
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
} from "./protocol";
import { MemoryTrustedDeviceStore, type TrustedDeviceStore } from "./store";
export * from "./protocol";
export * from "./store";

type Query = Extract<Request, { t: "snapshot_request" | "replay_request" }>;
export type RemoteServerOptions = {
  keys: Keys;
  host?: string;
  advertiseHost?: string;
  port?: number;
  store?: TrustedDeviceStore;
  device?: string;
  snapshot?: (query: Query) => XEvent[];
  log?: (reason: string) => void;
};
type Peer = { pk: string; channel: Channel; subscribed: boolean };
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
function request(m: Record<string, unknown>): Request {
  const only = (...fields: string[]) =>
    Object.keys(m).every((k) => k === "t" || fields.includes(k));
  if ((m.t === "subscribe" || m.t === "ping") && only()) return { t: m.t };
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
export class RemoteServer extends EventEmitter<{ pairRequest: [PairRequest] }> {
  private server?: WebSocketServer;
  private timer?: NodeJS.Timeout;
  private store: TrustedDeviceStore;
  private offer?: Offer;
  private peers = new Map<WebSocket, Peer>();
  private pending = new Map<string, (yes: boolean) => void>();
  private history: XEvent[] = [];
  private queue: XEvent[] = [];
  private status?: Status;
  constructor(private options: RemoteServerOptions) {
    super();
    this.store = options.store ?? new MemoryTrustedDeviceStore();
  }
  async start() {
    if (this.server) throw Error("already started");
    const s = (this.server = new WebSocketServer({
      host: this.options.host ?? "0.0.0.0",
      port: this.options.port ?? 0,
      path: "/xray",
      maxPayload: 256 * 1024,
      perMessageDeflate: false,
    }));
    s.on("connection", (ws) => this.accept(ws));
    await new Promise<void>((resolve, reject) => {
      s.once("error", reject);
      s.once("listening", resolve);
    });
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
    this.offer = undefined;
    this.pending.clear();
    this.peers.clear();
    this.history = [];
    this.queue = [];
    this.status = undefined;
    const s = this.server;
    if (!s) return;
    for (const ws of s.clients) ws.terminate();
    await new Promise<void>((resolve) => s.close(() => resolve()));
    this.server = undefined;
  }
  createPairingOffer() {
    const addr = this.server?.address();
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
    return {
      offer,
      qrPayload:
        "xray://pair?h=" +
        host +
        "&p=" +
        addr.port +
        "&k=" +
        offer.pk +
        "&c=" +
        offer.code +
        "&e=" +
        offer.expires,
    };
  }
  approve(id: string) {
    this.pending.get(id)?.(true);
  }
  reject(id: string) {
    this.pending.get(id)?.(false);
  }
  revoke(pk: string) {
    this.store.revoke(pk);
    for (const [ws, p] of this.peers)
      if (p.pk === pk) {
        this.peers.delete(ws);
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
  }
  private publish(msg: Reply, live = false) {
    for (const [ws, p] of this.peers)
      if (!live || p.subscribed) this.send(ws, p, msg);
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
      this.peers.delete(ws);
      this.pending.delete(id);
    });
    ws.send(JSON.stringify({ challenge }));
    let streaming = false;
    let since = Date.now(),
      count = 0,
      lastQuery = 0;
    const deny = () => {
      this.pending.delete(id);
      this.peers.delete(ws);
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
        if (++count > 24 || binary || this.pending.has(id)) return deny();
        const frame = JSON.parse(raw.toString());
        const peer = this.peers.get(ws);
        if (peer) {
          const m = request(peer.channel.open(frame));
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
          const p = { channel, pk, subscribed: false };
          this.peers.set(ws, p);
          this.send(ws, p, {
            t: "hello",
            device: this.options.device ?? "Desktop",
            version: 1,
            client: proof.client,
          });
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
        this.pending.set(id, (yes) => {
          this.pending.delete(id);
          try {
            if (
              !yes ||
              Date.now() >= offer.expires ||
              ws.readyState !== WebSocket.OPEN ||
              this.store.list().length >= 5
            )
              return deny();
            this.store.save({ pk, deviceName });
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
