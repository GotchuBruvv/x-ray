import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer, WebSocket } from "ws";
import { makeEvent } from "@xray/schema";
import { keyPair, MemoryTrustedDeviceStore, parseOffer, Parts, RELAY, RemoteClient, RemoteServer, token, type Reply } from "./index";

/** A stand-in for the real relay: passes broadcasts to everyone else in the same room, and remembers what it saw. */
async function fakeRelay() {
  const seen: string[] = [], wss = new WebSocketServer({ port: 0, host: "127.0.0.1" }), rooms = new Map<WebSocket, string>();
  await new Promise((r) => wss.once("listening", r));
  wss.on("connection", (ws) => ws.on("message", (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.event === "phx_join") { rooms.set(ws, m.topic); return ws.send(JSON.stringify({ topic: m.topic, event: "phx_reply", payload: { status: "ok" }, ref: m.ref })); }
    if (m.event !== "broadcast") return;
    seen.push(raw.toString());
    for (const [o, room] of rooms) if (o !== ws && room === m.topic) o.send(JSON.stringify({ topic: room, event: "broadcast", payload: m.payload }));
  }));
  return { seen, relay: { ...RELAY, url: `ws://127.0.0.1:${(wss.address() as { port: number }).port}` }, wss, drop: () => { for (const c of wss.clients) c.terminate(); } };
}
const until = async (ok: () => unknown, ms = 5000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); } };
const ends: (() => unknown)[] = [];
afterEach(async () => { for (const e of ends.splice(0).reverse()) await e(); });

async function pair(room = token()) {
  const net = await fakeRelay(); ends.push(() => new Promise<void>((r) => { net.drop(); net.wss.close(() => r()); }));
  const server = new RemoteServer({ host: "127.0.0.1", advertiseHost: "127.0.0.1", keys: keyPair(), store: new MemoryTrustedDeviceStore(), room, relay: net.relay, site: "https://example.test/phone/", log: () => {} });
  await server.start(); ends.push(() => server.stop());
  await until(() => server.away);
  const { webLink } = server.createPairingOffer(), offer = parseOffer(webLink!);
  const open = (keys = keyPair()) => {
    // the client only ever gets the relay's address, never the local one
    const got: Reply[] = [], client = new RemoteClient(keys, (url) => { if (!url.includes("vsn=1.0.0")) throw new Error("local network used"); return new WebSocket(url.replace(RELAY.url, net.relay.url)) as unknown as globalThis.WebSocket; }, "relay");
    let closed = false; client.onMessage = (m) => got.push(m); client.onClose = () => { closed = true; }; ends.push(() => client.close());
    return { client, got, keys, get closed() { return closed; } };
  };
  return { net, server, offer, open };
}

describe("phone over the internet", () => {
  it("pairs with approval, sends what happens, and the relay sees none of it", async () => {
    const { net, server, offer, open } = await pair(), phone = open();
    let shown = ""; server.on("pairRequest", (r) => { shown = r.fingerprint; server.approve(r.id); });
    const code = phone.client.connect(offer, offer.code);
    await until(() => phone.got.length);
    expect(phone.got[0].t).toBe("hello"); expect(shown).toBe(code);
    phone.client.send({ t: "subscribe" });
    await new Promise((r) => setTimeout(r, 50));
    const events = Array.from({ length: 400 }, (_, i) => makeEvent({ kind: "file.write", source: "t", source_event_id: `e${i}`, actor: { provider: "codex" }, resource: { type: "file", id: `C:/secret-project/file-${i}`, display: `file-${i}` }, operation: { status: "observed", detail: "x".repeat(300) }, evidence: { classification: "os-observed", confidence: "exact", reason: "t" } }));
    server.broadcast(events);
    await until(() => phone.got.flatMap((m) => (m.t === "events" ? m.batch : [])).length === 400);
    expect(net.seen.join("")).not.toMatch(/secret-project|file-1|codex/);
  });

  it("lets a paired phone come back without a code, and nobody else", async () => {
    const { server, offer, open } = await pair(), phone = open();
    server.on("pairRequest", (r) => server.approve(r.id));
    phone.client.connect(offer, offer.code); await until(() => phone.got.length); phone.client.close(); await until(() => phone.closed);
    const back = open(phone.keys); back.client.connect(offer); await until(() => back.got.length); expect(back.got[0].t).toBe("hello");
    const stranger = open(); stranger.client.connect(offer); await until(() => stranger.closed); expect(stranger.got).toEqual([]);
  });

  it("finds its way back after the relay was interrupted", async () => {
    const { net, server } = await pair();
    net.drop(); await until(() => !server.away); await until(() => server.away, 4000);
  });

  it("is not on the relay unless a room was given", async () => {
    const server = new RemoteServer({ host: "127.0.0.1", advertiseHost: "127.0.0.1", keys: keyPair() }); await server.start(); ends.push(() => server.stop());
    expect(server.away).toBe(false); expect(server.createPairingOffer().qrPayload).not.toContain("&r=");
  });

  it("puts parts together only in order", () => {
    const p = new Parts(), c = "x";
    expect(p.add({ c, d: "a", i: 0, n: 2 })).toBeUndefined(); expect(p.add({ c, d: "b", i: 1, n: 2 })).toBe("ab");
    expect(p.add({ c, d: "b", i: 1, n: 2 })).toBeNull(); expect(p.add({ c, d: "a", i: 0, n: 900 })).toBeNull();
  });
});
