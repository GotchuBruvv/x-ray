import { cleanBuilds, cleanTeams, type Builds, type Teams } from "./builds";
export * from "./builds";
import type { Answer, AskRequest, ChatChange, DiveView, PhoneBot } from "./ask";
export * from "./ask";
export * from "./term";
import { relaySocket } from "./relay";
export { isRoom } from "./relay";
import nacl from "tweetnacl";
import util from "tweetnacl-util";
import { sha256 } from "@noble/hashes/sha256";
import { hmac } from "@noble/hashes/hmac";
import type { XEvent } from "@xray/schema";

export type Keys = ReturnType<typeof nacl.box.keyPair>;
export const keyPair = nacl.box.keyPair;
export function configureRandom(fill: (bytes: Uint8Array) => void) {
  nacl.setPRNG((bytes, n) => fill(bytes.subarray(0, n)));
}
export function encode(b: Uint8Array) {
  return util
    .encodeBase64(b)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
export function decode(s: string, size?: number) {
  if (typeof s !== "string" || !/^[\w-]+$/.test(s)) throw Error("encoding");
  const b = util.decodeBase64(
    s
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(s.length / 4) * 4, "="),
  );
  if (encode(b) !== s || (size !== undefined && b.length !== size))
    throw Error("length");
  return b;
}
export const token = () => encode(nacl.randomBytes(16));
export type Target = { /** where to meet on the relay, when the computer allows it */ room?: string; host: string; port: number; pk: string };
export type Offer = Target & { code: string; expires: number };
export function parseOffer(link: string): Offer {
  const m =
    /^xray:\/\/pair\?h=([\w.-]+)&p=(\d{1,5})&k=([\w-]+)&c=([\w-]+)&e=(\d+)(?:&r=([\w-]{22}))?$/.exec(
      link.trim().replace(/^https?:\/\/[\w.:/-]+#(?=xray:)/, ""),
    );
  if (
    !m ||
    !+m[2] ||
    +m[2] > 65535 ||
    !Number.isSafeInteger(+m[5]) ||
    +m[5] <= Date.now()
  )
    throw Error("Invalid or expired link");
  decode(m[3], 32);
  decode(m[4], 16);
  return { host: m[1], port: +m[2], pk: m[3], code: m[4], expires: +m[5], ...(m[6] ? { room: m[6] } : {}) };
}
export function fingerprint(desktop: string, phone: string) {
  const hash = sha256(
    Uint8Array.from([...decode(desktop, 32), ...decode(phone, 32)]),
  );
  return String(
    new DataView(hash.buffer, hash.byteOffset).getUint32(0) % 1000000,
  ).padStart(6, "0");
}
export const mac = (code: string, pk: string) =>
  hmac(sha256, decode(code, 16), decode(pk, 32));
export const validMac = (code: string, pk: string, value: string) =>
  nacl.verify(mac(code, pk), decode(value, 32));

// Each socket gets a fresh desktop challenge. Bind direction and both identities
// inside the box, including on the first (proof) frame.
export class Channel {
  private tx = 0;
  private rx = 0;
  private peer: Uint8Array;
  private own: string;
  constructor(
    private keys: Keys,
    private pk: string,
    private challenge: string,
  ) {
    decode(challenge, 16);
    this.peer = decode(pk, 32);
    this.own = encode(keys.publicKey);
    if (
      this.own === pk ||
      !nacl.scalarMult(keys.secretKey, this.peer).some(Boolean)
    )
      throw Error("peer");
  }
  seal(message: unknown) {
    const nonce = nacl.randomBytes(24);
    const data = util.decodeUTF8(
      JSON.stringify([this.challenge, this.own, this.pk, ++this.tx, message]),
    );
    return {
      nonce: encode(nonce),
      box: encode(nacl.box(data, nonce, this.peer, this.keys.secretKey)),
    };
  }
  open(frame: { nonce: string; box: string }) {
    const data = nacl.box.open(
      decode(frame.box),
      decode(frame.nonce, 24),
      this.peer,
      this.keys.secretKey,
    );
    if (!data) throw Error("authentication");
    const [session, from, to, counter, message] = JSON.parse(
      util.encodeUTF8(data),
    );
    if (
      session !== this.challenge ||
      from !== this.pk ||
      to !== this.own ||
      counter !== this.rx + 1
    )
      throw Error("sequence");
    this.rx++;
    return message;
  }
}
export type Action = { t: "act"; id: string; build: string } & (
  | { what: "pause" | "resume" | "stop"; agent?: never }
  | { what: "handover"; agent: import("./builds").BuildAgent }
  | Edit
);
/** Changes to the list of a build, as on the computer. "close" takes an ended build off the list. */
export type Edit = { agent?: never } & (
  | { what: "add"; kind: "goal" | "task"; text: string }
  | { what: "edit"; kind: "goal" | "task"; item: string; text?: string; state?: import("./builds").StepState }
  | { what: "move" | "remove"; kind: "goal" | "task"; item: string }
  | { what: "rename"; text: string }
  | { what: "close" }
);
export const EDITS = ["add", "edit", "move", "remove", "rename", "close"] as const;
export const isEdit = (a: { what: string }): a is Edit => (EDITS as readonly string[]).includes(a.what);
/** The Build Manager: starts builds from one request, in these projects or in those it chooses itself. */
export type BuildRequest = { t: "build"; id: string; request: string; projects: string[]; /** who leads; without it the one with most left */ agent?: import("./builds").BuildAgent; model?: string; /** only these may help */ helpers?: { agent: import("./builds").BuildAgent; model: string }[] };
export type ActionResult = { ok: boolean; message: string };
export * from "./screen";
export type Request =
  | import("./screen").ScreenRequest
  | Action
  | BuildRequest
  | AskRequest
  | { t: "watchDesktop"; on: boolean }
  | { t: "subscribe" | "ping" }
  | { t: "snapshot_request"; captureId?: string; live?: true }
  | { t: "replay_request"; from: number; to: number };
export type Status = {
  collectors: string[];
  capture: string;
  samples: { cpu_pct?: number; working_set?: number }[];
};
export type Notice = { level: string; title: string; body: string };
export type Reply =
  | import("./screen").ScreenReply
  | { t: "desktop"; jpeg: string }
  | { t: "control"; allowed: boolean; /** may start builds */ start?: boolean; /** may use the bots and look at project files */ bots?: boolean; screen?: boolean; /** may use OpenDive */ dive?: boolean; /** may see the terminals and type in them */ terminal?: boolean; /** this computer can be asked for that */ wants?: boolean }
  | ({ t: "acted"; id: string } & ActionResult)
  | ({ t: "builds" } & Builds)
  | ({ t: "teams" } & Teams)
  | { t: "answer"; id: string; ok: boolean; message?: string; data?: Answer }
  | { t: "chat"; change: ChatChange }
  | { t: "bots"; bots: PhoneBot[] }
  | { t: "dive"; dive: DiveView }
  | { t: "term"; change: import("./term").TermChange }
  /** it was closed at the computer */
  | { t: "termClosed"; id: string }
  | { t: "hello"; desktop?: boolean; device: string; version: 1; client: string }
  | { t: "events"; batch: XEvent[] }
  | { t: "snapshot"; events: XEvent[]; more: boolean; replay: boolean }
  | ({ t: "status" } & Status)
  | ({ t: "notification" } & Notice);

export class RemoteClient {
  private socket?: WebSocket;
  private channel?: Channel;
  constructor(
    readonly keys: Keys,
    private factory = (url: string) => new WebSocket(url),
    /** straight over the local network, or through the relay */
    private reach: "local" | "relay" = "local",
  ) {}
  onMessage: (msg: Reply) => void = () => {};
  onClose = () => {};
  close() {
    this.socket?.close();
  }
  send(request: Request) {
    if (!this.channel || !this.socket) throw Error("offline");
    this.socket.send(JSON.stringify(this.channel.seal(request)));
  }
  connect(target: Target, code?: string, deviceName = "Phone") {
    this.close();
    this.channel = undefined;
    const pk = encode(this.keys.publicKey);
    const client = token();
    const url = "ws://" + target.host + ":" + target.port + "/xray";
    const socket = (this.socket = this.reach === "relay" && target.room
      ? relaySocket(target.room, token(), this.factory)
      : this.factory(url));
    let channel: Channel | undefined;
    let ready = false;
    socket.onclose = () => {
      if (this.socket === socket) {
        this.channel = undefined;
        this.onClose();
      }
    };
    socket.onerror = () => socket.close();
    socket.onmessage = (e) => {
      if (socket !== this.socket) return;
      try {
        if (typeof e.data !== "string" || e.data.length > 262144)
          throw Error("frame");
        const frame = JSON.parse(e.data);
        if (!channel) {
          channel = new Channel(this.keys, target.pk, frame.challenge);
          const t = code ? "pair" : "resume";
          socket.send(
            JSON.stringify({
              t,
              pk,
              proof: channel.seal({
                t,
                client,
                deviceName,
                mac: code ? encode(mac(code, pk)) : undefined,
              }),
            }),
          );
          return;
        }
        const msg = channel.open(frame);
        if (!ready) {
          if (msg.t !== "hello" || msg.client !== client || msg.version !== 1)
            throw Error("hello");
          ready = true;
          this.channel = channel;
        } else if (msg.t === "hello") throw Error("duplicate");
        this.onMessage(msg.t === "builds" ? { t: "builds", ...cleanBuilds(msg) } : msg.t === "teams" ? { t: "teams", ...cleanTeams(msg) } : msg);
      } catch {
        socket.close();
      }
    };
    return fingerprint(target.pk, pk);
  }
}
