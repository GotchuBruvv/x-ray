import { mkdtempSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { JsonTrustedDeviceStore } from "./store";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { makeEvent } from "@xray/schema";
import {
  RemoteServer,
  RemoteClient,
  MemoryTrustedDeviceStore,
  keyPair,
  encode,
  parseOffer,
  token,
  Channel,
  type Offer,
  type Reply,
} from "./index";

let server: RemoteServer, offer: Offer, client: RemoteClient, socket: WebSocket;
const log = vi.fn(),
  pair = vi.fn();
let store: MemoryTrustedDeviceStore;
function phone(keys = keyPair()) {
  client = new RemoteClient(keys, (url) => {
    socket = new WebSocket(url);
    return socket as unknown as globalThis.WebSocket;
  });
}
beforeEach(async () => {
  vi.clearAllMocks();
  store = new MemoryTrustedDeviceStore();
  server = new RemoteServer({ keys: keyPair(), host: "127.0.0.1", store, log });
  server.on("pairRequest", pair);
  await server.start();
  offer = parseOffer(server.createPairingOffer().qrPayload);
  phone();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await server.stop();
});
function closed() {
  return new Promise<void>((resolve) => (client.onClose = resolve));
}
async function connect(code?: string) {
  const msg = await new Promise<Reply>((resolve) => {
    client.onMessage = resolve;
    client.connect(offer, code);
  });
  expect(msg.t).toBe("hello");
}
async function approve() {
  server.once("pairRequest", ({ id }) => server.approve(id));
  await connect(offer.code);
}
it("pairs only after matching approval, streams redacted data, snapshots and resumes", async () => {
  const received: Reply[] = [];
  client.onMessage = (m) => received.push(m);
  const fp = client.connect(offer, offer.code);
  await vi.waitFor(() => expect(pair).toHaveBeenCalledOnce());
  expect(pair.mock.calls[0][0].fingerprint).toBe(fp);
  expect(received).toEqual([]);
  expect(store.list()).toEqual([]);
  server.approve(pair.mock.calls[0][0].id);
  await vi.waitFor(() => expect(received[0]?.t).toBe("hello"));
  client.send({ t: "subscribe" });
  client.send({ t: "snapshot_request", live: true });
  await vi.waitFor(() => expect(received[1]?.t).toBe("snapshot"));
  const event = makeEvent({
    kind: "file.write",
    source: "fixture",
    evidence: {
      classification: "fixture",
      confidence: "exact",
      reason: "test",
    },
  });
  server.broadcast([
    event,
    { ...event, privacy: { redacted: false, content_retained: true } },
  ]);
  server.notify({ level: "info", title: "Done", body: "Task complete" });
  server.setStatus({ capture: "live", samples: [], collectors: [] });
  await vi.waitFor(() =>
    expect(received[4]).toMatchObject({
      t: "events",
      batch: [{ event_id: event.event_id }],
    }),
  );
  expect(received.map((m) => m.t)).toEqual([
    "hello",
    "snapshot",
    "notification",
    "status",
    "events",
  ]);
  const done = closed();
  client.close();
  await done;
  phone(client.keys);
  await connect();
});
it.each(["expired", "wrong proof", "rejected"])("%s", async (kind) => {
  if (kind === "expired")
    vi.spyOn(Date, "now").mockReturnValue(offer.expires + 1);
  server.once("pairRequest", ({ id }) => server.reject(id));
  const done = closed();
  client.connect(offer, kind === "wrong proof" ? token() : offer.code);
  await done;
  expect(pair).toHaveBeenCalledTimes(kind === "rejected" ? 1 : 0);
  expect(store.list()).toEqual([]);
});
it("consumes the code once", async () => {
  await approve();
  phone();
  const done = closed();
  client.connect(offer, offer.code);
  await done;
  expect(pair).toHaveBeenCalledOnce();
});
it("disconnects revoked keys and blocks resume", async () => {
  await approve();
  const done = closed();
  server.revoke(encode(client.keys.publicKey));
  await done;
  phone(client.keys);
  const denied = closed();
  client.connect(offer);
  await denied;
  expect(store.list()).toEqual([]);
});
it.each(["tamper", "replay", "command", "plaintext"])(
  "disconnects and logs %s",
  async (kind) => {
    await approve();
    const done = closed();
    const send = socket.send.bind(socket);
    socket.send = (data: any) => {
      const frame = JSON.parse(data);
      if (kind === "tamper")
        frame.box = (frame.box[0] === "a" ? "b" : "a") + frame.box.slice(1);
      if (kind === "replay") send(data);
      send(JSON.stringify(kind === "plaintext" ? { t: "ping" } : frame));
    };
    client.send({ t: kind === "command" ? ("execute" as "ping") : "ping" });
    await done;
    expect(log).toHaveBeenCalledOnce();
  },
);
it("rejects skipped counters and frames from another session", () => {
  const a = keyPair(),
    b = keyPair(),
    session = token();
  const sender = new Channel(a, encode(b.publicKey), session);
  const receiver = new Channel(b, encode(a.publicKey), session);
  const first = sender.seal("first");
  expect(() => receiver.open(sender.seal("second"))).toThrow();
  expect(() =>
    new Channel(b, encode(a.publicKey), token()).open(first),
  ).toThrow();
});

it("persists trust and revocation across restarts", () => {
  const dir = mkdtempSync(join(process.cwd(), "node_modules", "remote-test-"));
  try {
    const path = join(dir, "trust.json");
    const device = { pk: encode(client.keys.publicKey), deviceName: "Phone" };
    new JsonTrustedDeviceStore(path).save(device);
    if (process.platform !== "win32")
      expect(statSync(path).mode & 0o777).toBe(0o600);
    const reopened = new JsonTrustedDeviceStore(path);
    expect(reopened.list()).toEqual([device]);
    reopened.revoke(device.pk);
    expect(new JsonTrustedDeviceStore(path).list()).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
it("pages a replay and limits it to the requested interval", async () => {
  const events = Array.from({ length: 100 }, (_, i) =>
    makeEvent({
      kind: "file.write",
      source: "fixture",
      occurred_at: new Date(1000 + i).toISOString(),
      evidence: {
        classification: "fixture",
        confidence: "exact",
        reason: "x".repeat(1900),
      },
    }),
  );
  server.broadcast(events);
  await approve();
  const pages: Extract<Reply, { t: "snapshot" }>[] = [];
  client.onMessage = (m) => {
    if (m.t === "snapshot") pages.push(m);
  };
  client.send({ t: "replay_request", from: 1001, to: 1098 });
  await vi.waitFor(() => expect(pages.at(-1)?.more).toBe(false), {
    timeout: 3000,
  });
  expect(pages.length).toBeGreaterThan(1);
  expect(pages.flatMap((p) => p.events.map((e) => e.event_id))).toEqual(
    events.slice(1, -1).map((e) => e.event_id),
  );
});
it("limits requests per connection", async () => {
  await approve();
  const done = closed();
  for (let i = 0; i < 25; i++) client.send({ t: "ping" });
  await done;
  expect(log).toHaveBeenCalled();
});
