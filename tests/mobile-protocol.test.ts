import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { makeEvent, type XEvent } from "@xray/schema";
import { RemoteServer, MemoryTrustedDeviceStore } from "../packages/remote/src/index";
import {
  RemoteClient,
  configureRandom,
  parseOffer,
  keyPair,
  encode,
  decode,
  type Reply,
  type Request,
} from "../packages/remote/src/protocol";

// Load `ws` through @xray/remote so we use its declared dependency without
// altering root package.json or vitest.config.ts.
const requireFromRemote = createRequire(
  new URL("../packages/remote/package.json", import.meta.url),
);
const NodeWebSocket = requireFromRemote("ws") as {
  new (url: string): globalThis.WebSocket;
};

let server: RemoteServer;
let store: MemoryTrustedDeviceStore;
const log = vi.fn();

function makeRedactedEvent(overrides: Partial<XEvent> = {}): XEvent {
  return makeEvent({
    kind: "file.write",
    source: "fixture",
    evidence: {
      classification: "fixture",
      confidence: "exact",
      reason: "mobile protocol interop test",
    },
    ...overrides,
  });
}

function makeMobileClient(secret = encode(keyPair().secretKey)) {
  // Mirror apps/mobile/App.tsx: round-trip the secret and inject a WebSocket factory.
  const keys = keyPair.fromSecretKey(decode(secret, 32));
  return new RemoteClient(keys, (url) => new NodeWebSocket(url));
}

beforeEach(async () => {
  vi.clearAllMocks();
  // Mirror apps/mobile/index.ts PRNG setup using Node's Web Crypto API.
  configureRandom((bytes) => webcrypto.getRandomValues(bytes));
  store = new MemoryTrustedDeviceStore();
  server = new RemoteServer({
    keys: keyPair(),
    host: "127.0.0.1",
    port: 0,
    device: "X-RAY Desktop",
    store,
    log,
  });
  await server.start();
});

afterEach(async () => {
  await server.stop();
});

it("imports the exact protocol entry point used by apps/mobile", () => {
  const remotePkg = JSON.parse(
    readFileSync(new URL("../packages/remote/package.json", import.meta.url), "utf8"),
  );
  const mobileApp = readFileSync(new URL("../apps/mobile/App.tsx", import.meta.url), "utf8");
  const mobileIndex = readFileSync(new URL("../apps/mobile/index.ts", import.meta.url), "utf8");

  expect(remotePkg.exports["./protocol"]).toBe("./src/protocol.ts");
  expect(mobileApp).toContain('@xray/remote/protocol');
  expect(mobileIndex).toContain('@xray/remote/protocol');
});

it("pairs via server approval, receives hello, snapshot, and live events batch, and closes on disallowed request", async () => {
  const seedEvent = makeRedactedEvent({
    resource: { type: "file", id: "src/app.ts", display: "src/app.ts" },
  });
  const unredactedEvent: XEvent = {
    ...makeRedactedEvent({
      resource: { type: "file", id: "secret.env", display: "secret.env" },
    }),
    privacy: { redacted: false, content_retained: true },
  };
  server.broadcast([seedEvent, unredactedEvent]);

  const { qrPayload } = server.createPairingOffer();
  const offer = parseOffer(qrPayload);

  const client = makeMobileClient();
  const received: Reply[] = [];
  let closed = false;
  client.onMessage = (msg) => received.push(msg);
  client.onClose = () => {
    closed = true;
  };

  let pairedFingerprint = "";
  let pairedDeviceName = "";
  server.once("pairRequest", ({ id, deviceName, fingerprint }) => {
    pairedFingerprint = fingerprint;
    pairedDeviceName = deviceName;
    // Approve through the desktop server event just like Electron's approval dialog.
    server.approve(id);
  });

  const target = { host: offer.host, port: offer.port, pk: offer.pk };
  const displayedDigits = client.connect(target, offer.code, "ios phone");

  await vi.waitFor(() => expect(received.some((m) => m.t === "hello")).toBe(true));

  expect(pairedFingerprint).toBe(displayedDigits);
  expect(pairedDeviceName).toBe("ios phone");
  expect(received[0]).toMatchObject({
    t: "hello",
    device: "X-RAY Desktop",
    version: 1,
  });

  // Follow the exact mobile handshake sequence after hello.
  client.send({ t: "subscribe" });
  client.send({ t: "snapshot_request", live: true });

  await vi.waitFor(() => expect(received.some((m) => m.t === "snapshot")).toBe(true));

  const snapshotMsg = received.find(
    (m): m is Extract<Reply, { t: "snapshot" }> => m.t === "snapshot",
  )!;
  expect(snapshotMsg.more).toBe(false);
  expect(snapshotMsg.replay).toBe(false);
  expect(snapshotMsg.events.map((e) => e.event_id)).toEqual([seedEvent.event_id]);

  // Broadcast a live event and ensure the subscribed client receives an `events` batch.
  const liveEvent = makeRedactedEvent({
    resource: { type: "file", id: "src/live.ts", display: "src/live.ts" },
  });
  server.broadcast([liveEvent]);

  await vi.waitFor(() => expect(received.some((m) => m.t === "events")).toBe(true));

  const eventsMsg = received.find(
    (m): m is Extract<Reply, { t: "events" }> => m.t === "events",
  )!;
  expect(eventsMsg.batch.map((e) => e.event_id)).toEqual([liveEvent.event_id]);
  expect(closed).toBe(false);

  // Sending a disallowed request type must cause the server to terminate the socket.
  const closedPromise = new Promise<void>((resolve) => {
    client.onClose = () => {
      closed = true;
      resolve();
    };
  });
  client.send({ t: "command.exec" } as unknown as Request);
  await closedPromise;

  expect(closed).toBe(true);
  expect(log).toHaveBeenCalled();
});

it("resumes a previously paired mobile identity without a pairing code", async () => {
  const { qrPayload } = server.createPairingOffer();
  const offer = parseOffer(qrPayload);
  const secret = encode(keyPair().secretKey);

  const first = makeMobileClient(secret);
  server.once("pairRequest", ({ id }) => server.approve(id));
  await new Promise<void>((resolve) => {
    first.onMessage = (m) => {
      if (m.t === "hello") resolve();
    };
    first.connect({ host: offer.host, port: offer.port, pk: offer.pk }, offer.code, "android phone");
  });
  await new Promise<void>((resolve) => {
    first.onClose = resolve;
    first.close();
  });

  const resumed = makeMobileClient(secret);
  const hello = await new Promise<Reply>((resolve) => {
    resumed.onMessage = resolve;
    resumed.connect({ host: offer.host, port: offer.port, pk: offer.pk }, undefined, "android phone");
  });
  expect(hello).toMatchObject({ t: "hello", device: "X-RAY Desktop", version: 1 });
  resumed.close();
});
