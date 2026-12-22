/**
 * The way to a phone that is not on the same network. Both sides meet in a room with an unguessable name on a relay that
 * passes messages on and keeps none. Everything in them is already sealed for the other side (see Channel), so whoever runs
 * the relay, or finds the room, sees only that something is sent, when, and how much.
 */
export const RELAY = { url: "wss://yyoctalpmdlijxrupwjb.supabase.co/realtime/v1/websocket", key: "sb_publishable_kFcQRteCobdsyWdtuuGJ9Q_axeaDb3j" }; // a public key: it only allows what is described above

type Open = (url: string) => WebSocket;
/** c: connection. o: opened, x: closed, k: 1 "still there?" 2 "yes", or one part (d) of a text: number i of n. */
interface Note { c: string; o?: 1; x?: 1; k?: 1 | 2; d?: string; i?: number; n?: number }
const PART = 90_000, MAX_PARTS = 4;
export const isRoom = (x: unknown): x is string => typeof x === "string" && /^[\w-]{22}$/.test(x);

/** Stays in one room, and comes back by itself after an interruption. */
export class Room {
  private ws?: WebSocket;
  private beat?: ReturnType<typeof setInterval>;
  private retry?: ReturnType<typeof setTimeout>;
  private ref = 0;
  private wait = 1000;
  private over = false;
  private quiet = false;
  joined = false;
  onNote: (n: Note) => void = () => {};
  onJoin: () => void = () => {};
  onLost: () => void = () => {};

  constructor(private room: string, private side: "pc" | "phone", private open: Open, private again = true, private relay = RELAY) {}

  start() {
    this.over = false;
    let ws: WebSocket;
    try { ws = this.ws = this.open(`${this.relay.url}?apikey=${encodeURIComponent(this.relay.key)}&vsn=1.0.0`); } catch { return this.lost(); }
    const topic = `realtime:xr-${this.room}`;
    ws.onopen = () => {
      this.send(topic, "phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: "", enabled: false }, postgres_changes: [], private: false } });
      this.quiet = false;
      this.beat = setInterval(() => { if (this.quiet) return ws.close(); this.quiet = true; this.send("phoenix", "heartbeat", {}); }, 25_000);
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws || typeof e.data !== "string") return;
      this.quiet = false;
      let m: any;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m?.topic !== topic) return;
      if (m.event === "phx_reply" && !this.joined) { if (m.payload?.status !== "ok") return ws.close(); this.joined = true; this.wait = 1000; this.onJoin(); }
      else if (m.event === "phx_error" || m.event === "phx_close") ws.close();
      else if (m.event === "broadcast" && m.payload?.event === (this.side === "pc" ? "phone" : "pc")) { const n = m.payload.payload; if (n && isRoom(n.c)) this.onNote(n); }
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => { if (this.ws === ws) this.lost(); };
  }

  private lost() {
    clearInterval(this.beat);
    this.ws = undefined;
    this.joined = false;
    if (this.over) return;
    this.onLost();
    if (!this.again || this.over) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.start(), this.wait);
    this.wait = Math.min(this.wait * 2, 60_000);
  }

  get bufferedAmount() { return this.ws?.bufferedAmount ?? 0; }
  private send(topic: string, event: string, payload: object) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ topic, event, payload, ref: String(++this.ref), join_ref: "1" }));
  }
  note(n: Note) { this.send(`realtime:xr-${this.room}`, "broadcast", { type: "broadcast", event: this.side, payload: n }); }
  text(c: string, text: string) {
    const n = Math.max(1, Math.ceil(text.length / PART));
    for (let i = 0; i < n; i++) this.note({ c, d: text.slice(i * PART, (i + 1) * PART), i, n });
  }

  stop() {
    this.over = true;
    clearTimeout(this.retry);
    clearInterval(this.beat);
    const ws = this.ws;
    this.ws = undefined;
    this.joined = false;
    ws?.close();
  }
}

/** Puts the parts of a text together again. Anything out of order gives null, which ends the connection. */
export class Parts {
  private have: string[] = [];
  /** the whole text, undefined while parts are missing, or null when they do not fit */
  add(n: Note): string | null | undefined {
    if (typeof n.d !== "string" || !Number.isInteger(n.i) || !Number.isInteger(n.n) || n.n! < 1 || n.n! > MAX_PARTS || n.i !== this.have.length || n.d.length > PART) return null;
    this.have.push(n.d);
    if (this.have.length < n.n!) return undefined;
    const all = this.have.join("");
    this.have = [];
    return all;
  }
}

/** Looks like a WebSocket to the phone's client, but goes through a room. */
export function relaySocket(room: string, connection: string, open: Open, relay = RELAY): WebSocket {
  const r = new Room(room, "phone", open, false, relay), parts = new Parts();
  let done = false;
  const end = () => { if (done) return; done = true; clearTimeout(slow); r.stop(); s.readyState = 3; s.onclose?.({} as CloseEvent); };
  const slow = setTimeout(end, 12_000); // the computer is off, or does not allow this way in
  const s = {
    readyState: 0, onopen: null, onerror: null, onclose: null as ((e: CloseEvent) => void) | null, onmessage: null as ((e: MessageEvent) => void) | null,
    send: (text: string) => r.text(connection, text),
    close: () => { if (!done) r.note({ c: connection, x: 1 }); setTimeout(end, 0); },
  };
  r.onJoin = () => r.note({ c: connection, o: 1 });
  r.onLost = end;
  r.onNote = (n) => {
    if (n.c !== connection || done) return;
    if (n.x) return end();
    if (n.k === 1) return r.note({ c: connection, k: 2 });
    if (n.d === undefined) return;
    const text = parts.add(n);
    if (text === null) return end();
    if (text === undefined) return;
    clearTimeout(slow);
    s.readyState = 1;
    s.onmessage?.({ data: text } as MessageEvent);
  };
  r.start();
  return s as unknown as WebSocket;
}
