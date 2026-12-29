import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonTrustedDeviceStore } from "./store";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { makeEvent } from "@xray/schema";
import {
  RemoteServer,
  parseScreen,
  type ScreenHandler,
  cleanBuilds,
  type Builds,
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
const screen = vi.fn<ScreenHandler>();
const log = vi.fn(),
  pair = vi.fn();
let store: MemoryTrustedDeviceStore;
function phone(keys = keyPair()) {
  client = new RemoteClient(keys, (url) => {
    socket = new WebSocket(url);
    return socket as unknown as globalThis.WebSocket;
  });
}
let getBuilds: (() => Builds) | undefined;
const act = vi.fn(async () => ({ ok: true, message: "Build paused." }));
const startBuild = vi.fn(async () => ({ ok: true, message: "Building in shop." }));
beforeEach(async () => {
  getBuilds = undefined;
  vi.clearAllMocks();
  store = new MemoryTrustedDeviceStore();
  server = new RemoteServer({ keys: keyPair(), host: "127.0.0.1", store, log, screen, act, start: startBuild, get builds() { return getBuilds; } });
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
  await vi.waitFor(() => expect(received[2]?.t).toBe("snapshot"));
  expect(received[1]).toEqual({ t: "control", allowed: false, start: false, bots: false, screen: false, dive: false, terminal: false });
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
    expect(received[5]).toMatchObject({
      t: "events",
      batch: [{ event_id: event.event_id }],
    }),
  );
  expect(received.map((m) => m.t)).toEqual([
    "hello",
    "control",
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
  const dir = mkdtempSync(join(tmpdir(), "remote-test-"));
  try {
    const path = join(dir, "trust.json");
    const device = { pk: encode(client.keys.publicKey), deviceName: "Phone" };
    new JsonTrustedDeviceStore(path).save(device);
    if (process.platform !== "win32")
      expect(statSync(path).mode & 0o777).toBe(0o600);
    const reopened = new JsonTrustedDeviceStore(path);
    expect(reopened.list()).toEqual([device]);
    expect(reopened.list()[0].control === true).toBe(false);
    reopened.save({ ...device, control: true });
    expect(new JsonTrustedDeviceStore(path).list()[0].control).toBe(true);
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
const wish = { t: "build", request: "Add dark mode", projects: ["0123456789abcdef"] };
it("starts builds only for a phone that may, apart from the right to control", async () => {
  startBuild.mockClear();
  const { pk, replies } = await pairedBuild();
  server.setControl(pk, true);
  const no = { ...wish, id: token() };
  client.send(no as never);
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ id: no.id, ok: false }));
  expect(startBuild).not.toHaveBeenCalled();
  server.setControl(pk, true, "start");
  await vi.waitFor(() => expect(replies.at(-1)).toEqual({ t: "control", allowed: true, start: true, bots: false, screen: false, dive: false, terminal: false }));
  const yes = { ...no, id: token() };
  client.send(yes as never);
  await vi.waitFor(() => expect(replies.at(-1)).toEqual({ t: "acted", id: yes.id, ok: true, message: "Building in shop." }));
  expect(startBuild).toHaveBeenCalledWith(expect.objectContaining({ pk }), yes);
});
it.each([{ ...wish, request: "" }, { ...wish, request: "x".repeat(4001) }, { ...wish, projects: ["C:/work"] }, { ...wish, folder: "x" }])("disconnects on a bad build request %#", async bad => {
  startBuild.mockClear();
  const { pk } = await pairedBuild();
  server.setControl(pk, true, "start");
  const done = closed();
  client.send({ ...bad, id: token() } as never);
  await done;
  expect(startBuild).not.toHaveBeenCalled();
});
const pause = () => ({ t: "act", id: token(), build: "t1", what: "pause" } as const);
async function pairedBuild() {
  getBuilds = () => cleanBuilds({ builds: [{ id: "t1", title: "Lead", running: true }] });
  await approve();
  const replies: Reply[] = [];
  client.onMessage = m => replies.push(m);
  return { pk: encode(client.keys.publicKey), replies };
}
it("checks permission live, rejects unseen builds and ignores repeated actions", async () => {
  const { pk, replies } = await pairedBuild();
  const denied = pause();
  client.send(denied);
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ id: denied.id, ok: false }));
  server.setControl(pk, true);
  await vi.waitFor(() => expect(replies.at(-1)).toEqual({ t: "control", allowed: true, start: false, bots: false, screen: false, dive: false, terminal: false }));
  const first = pause();
  client.send(first);
  await vi.waitFor(() => expect(replies.at(-1)).toEqual({ t: "acted", id: first.id, ok: true, message: "Build paused." }));
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 2000);
  client.send(first);
  const unknown = { ...pause(), build: "t2" };
  client.send(unknown);
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ id: unknown.id, ok: false, message: "Build unavailable." }));
  server.setControl(pk, false);
  await vi.waitFor(() => expect(replies.at(-1)).toEqual({ t: "control", allowed: false, start: false, bots: false, screen: false, dive: false, terminal: false }));
  const revoked = pause();
  client.send(revoked);
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ id: revoked.id, ok: false, message: "Control is off." }));
  expect(act).toHaveBeenCalledTimes(1);
});
it("scopes handover permission to the paired key and the latest build list", async () => {
  const { pk, replies } = await pairedBuild();
  server.setControl(pk, true);
  const handover = { ...pause(), what: "handover", agent: "codex" } as const;
  client.send(handover);
  await vi.waitFor(() => expect(act).toHaveBeenCalledWith(expect.objectContaining({ pk }), handover));
  getBuilds = () => ({ builds: [], limits: [] });
  server.publishBuilds();
  await vi.waitFor(() => expect(replies.at(-1)?.t).toBe("builds"));
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
  client.send(pause());
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ ok: false, message: "Build unavailable." }));
  phone();
  offer = server.createPairingOffer().offer;
  const other = await pairedBuild();
  client.send(pause());
  await vi.waitFor(() => expect(other.replies.at(-1)).toMatchObject({ ok: false, message: "Control is off." }));
  expect(act).toHaveBeenCalledTimes(1);
});
it("limits actions by phone across connections and a rolling minute", async () => {
  const { pk } = await pairedBuild();
  server.setControl(pk, true);
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const attempt = () => new Promise<boolean>(resolve => {
    client.onMessage = m => { if (m.t === "acted") resolve(m.ok); };
    client.send(pause());
  });
  expect(await attempt()).toBe(true);
  await connect();
  expect(await attempt()).toBe(false);
  for (let i = 1; i <= 10; i++) {
    now += 1000;
    expect(await attempt()).toBe(i < 10);
  }
  now += 50000;
  expect(await attempt()).toBe(true);
});
it("passes on changes to goals and tasks, with an allowance of their own", async () => {
  const { pk, replies } = await pairedBuild();
  const edits = [
    { what: "add", kind: "task", text: "Make the title bigger" }, { what: "edit", kind: "task", item: "T1", text: "Bigger" },
    { what: "edit", kind: "goal", item: "G1", state: "done" }, { what: "move", kind: "goal", item: "G1" },
    { what: "remove", kind: "task", item: "T1" }, { what: "rename", text: "" }, { what: "close" },
  ] as const;
  const send = (e: typeof edits[number]) => { const m = { t: "act" as const, id: token(), build: "t1", ...e }; client.send(m); return m; };
  const no = send(edits[0]);
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ id: no.id, ok: false, message: "Control is off." }));
  server.setControl(pk, true);
  // the right to control builds alone does not let a phone give the AI work
  const work = send(edits[0]);
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ id: work.id, ok: false, message: expect.stringContaining("Starting builds is off") }));
  expect(act).not.toHaveBeenCalled();
  server.setControl(pk, true, "start");
  for (const e of edits) { const m = send(e); await vi.waitFor(() => expect(act).toHaveBeenLastCalledWith(expect.objectContaining({ pk }), m)); }
  // the same request again, because its answer was lost: the same answer, and it is not done again
  const calls = act.mock.calls.length, again = send(edits[0]);
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ id: again.id, ok: true }));
  replies.length = 0; client.send(again);
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ id: again.id, ok: true }));
  expect(act).toHaveBeenCalledTimes(calls + 1);
  // and when it is asked again before the first one is done
  let finish: (r: { ok: boolean; message: string }) => void = () => {};
  act.mockImplementationOnce(() => new Promise((done) => { finish = done; }));
  replies.length = 0; const slow = send(edits[0]);
  await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(calls + 2));
  client.send(slow); await new Promise((r) => setTimeout(r, 50)); finish({ ok: true, message: "Saved." });
  await vi.waitFor(() => expect(replies.filter((r) => r.t === "acted" && r.id === slow.id && r.ok)).toHaveLength(2));
  expect(act).toHaveBeenCalledTimes(calls + 2);
  const stop = { ...pause(), what: "stop" } as const; // Stop still works at once after many changes
  client.send(stop);
  await vi.waitFor(() => expect(act).toHaveBeenLastCalledWith(expect.objectContaining({ pk }), stop));
});
it.each([
  { t: "control", allowed: true }, { ...pause(), control: true },
  { ...pause(), agent: "codex" }, { ...pause(), what: "handover" },
  { ...pause(), what: "handover", agent: "other" },
  { ...pause(), what: "add", kind: "task", text: " " }, { ...pause(), what: "add", kind: "note", text: "x" }, { ...pause(), what: "add", kind: "task", text: "a\nb" },
  { ...pause(), what: "edit", kind: "task", item: "T1" }, { ...pause(), what: "edit", kind: "task", item: "T1", state: "gone" }, { ...pause(), what: "remove", kind: "task", item: "much too long an id" },
  { ...pause(), what: "remove", kind: "task", item: "T1", folder: "C:" }, { ...pause(), what: "rename", text: "x".repeat(61) },
  { ...pause(), build: "t1x" }, { ...pause(), id: "bad" }, { ...pause(), what: "type" },
])("disconnects on disallowed input %j", async bad => {
  await pairedBuild();
  const done = closed();
  client.send(bad as never);
  await done;
  expect(store.list()[0].control).toBeFalsy();
  expect(act).not.toHaveBeenCalled();
});
it("limits requests per connection", async () => {
  await approve();
  const done = closed();
  for (let i = 0; i < 25; i++) client.send({ t: "ping" });
  await done;
  expect(log).toHaveBeenCalled();
});

it("sends current builds after hello, then clears them without a phone request", async () => {
  const messages: Reply[] = [];
  const build = { id: "t1", title: "Lead", project: "C:\\private\\demo", running: true,
    share: 50, now: "Review sk-" + "123456789012345", asking: true, auto: false, waitUntil: null,
    goals: [], tasks: [], notes: "private" };
  getBuilds = () => ({ builds: [build], limits: [] });
  server.once("pairRequest", ({ id }) => server.approve(id));
  client.onMessage = m => { if (m.t !== "control") messages.push(m); };
  client.connect(offer, offer.code);
  await vi.waitFor(() => expect(messages[1]?.t).toBe("builds"));
  expect(messages[0].t).toBe("hello");
  expect(messages[1]).toEqual({ t: "builds", ...cleanBuilds(getBuilds()) });
  expect(JSON.stringify(messages[1])).not.toMatch(/private|123456/);
  getBuilds = () => ({ builds: [], limits: [] });
  server.publishBuilds();
  await vi.waitFor(() => expect(messages[2]).toEqual({ t: "builds", builds: [], limits: [] }));
  // A v1 listener that skips the new reply can still read the next snapshot.
  client.onMessage = m => { if (m.t === "snapshot") messages.push(m); };
  server.publishBuilds();
  client.send({ t: "snapshot_request" });
  await vi.waitFor(() => expect(messages[3]?.t).toBe("snapshot"));
});

it("bounds hostile build data and leaves room for encryption", () => {
  const long = "?".repeat(500);
  const item = { text: long, who: long, note: "private", state: "done" };
  const list = Array(80).fill(item);
  const b = { id: "t1", title: "Lead", project: "/private/demo/", now: long, share: 120,
    goals: list, tasks: list, asking: "yes", running: {}, waitUntil: Infinity };
  const one = cleanBuilds({ builds: [null, {}, b], limits: [false, { agent: "a", name: "n", used: -50 }] });
  expect(one.builds).toHaveLength(1);
  expect(one.builds[0]).toMatchObject({ project: "demo", share: 100, now: long.slice(0, 300), asking: false, running: false, waitUntil: null });
  expect(one.limits[0].used).toBe(0);
  for (const list of [one.builds[0].goals, one.builds[0].tasks]) {
    expect(list).toHaveLength(60);
    expect(list[0]).toEqual({ cut: true, text: long.slice(0, 400), who: long.slice(0, 40), state: "done" });
  }
  const paths = cleanBuilds({ builds: [{ ...b, title: "Read C:\\Users\\Private Name\\file.txt",
    now: "Read /Users/Private Name/demo", goals: [], tasks: [] }] });
  expect(JSON.stringify(paths)).not.toMatch(/Private|Name|Users/);
  expect(cleanBuilds({ builds: [{ ...b, now: "Add read/write tests for /health" }] }).builds[0].now).toBe("Add read/write tests for /health");
  const many = cleanBuilds({ builds: Array(10).fill(b) });
  expect(many.builds).toHaveLength(8);
  const channel = new Channel(keyPair(), encode(keyPair().publicKey), token());
  expect(JSON.stringify(channel.seal({ t: "builds", ...many })).length).toBeLessThan(262144);
  expect(cleanBuilds({ builds: [{ ...b, goals: [{ ...item, state: "bad" }], tasks: "bad" }] }).builds[0])
    .toMatchObject({ goals: [], tasks: [] });
});
it("binds desktop frames to an approved socket and stops on revocation", async () => {
  expect(server.screenSink("unknown")).toBeUndefined();
  await approve();
  const pk = store.list()[0].pk;
  expect(server.screenSink(pk)).toBeUndefined();
  const rights: Reply[] = [];
  client.onMessage = m => rights.push(m);
  client.send({ t: "watchDesktop", on: true });
  client.send({ t: "snapshot_request" });
  await vi.waitFor(() => expect(rights.some(m => m.t === "snapshot")).toBe(true));
  expect(server.screenSink(pk)).toBeUndefined();
  server.setControl(pk, true, "screen");
  await vi.waitFor(() => expect(server.screenSink(pk)).toBeDefined());
  const send = server.screenSink(pk)!;
  const messages: Reply[] = [];
  client.onMessage = m => messages.push(m);
  expect(send("a".repeat(150001))).toBe(false);
  expect(send("sample")).toBe(true);
  expect(send("")).toBe(true);
  await vi.waitFor(() => expect(messages.filter(m => m.t === "desktop")).toEqual([
    { t: "desktop", jpeg: "sample" }, { t: "desktop", jpeg: "" },
  ]));
  client.send({ t: "watchDesktop", on: false });
  await vi.waitFor(() => expect(server.screenSink(pk)).toBeUndefined());
  client.send({ t: "watchDesktop", on: true });
  await vi.waitFor(() => expect(server.screenSink(pk)).toBeDefined());
  expect(send("stale")).toBe(false);
  const next = server.screenSink(pk)!;
  server.setControl(pk, false, "screen");
  expect(next("revoked")).toBe(false);
  server.revoke(pk);
  expect(next("later")).toBe(false);
  expect(server.screenSink(pk)).toBeUndefined();
});

it("limits viewer paths, fields and decoded message sizes", () => {
  const get = { t: "screen", do: "get", id: token(), path: "moonlight/stream.html?hostId=2&appId=3" };
  expect(parseScreen(get)).toEqual(get);
  for (const path of ["authorize", "/viewer", "//evil", "http://evil", "moonlight/../authorize",
    "moonlight/%2F", "moonlight/a\\b", "moonlight/a?" + "a".repeat(501)]) expect(parseScreen({ ...get, path })).toBeNull();
  expect(parseScreen({ ...get, id: "x" })).toBeNull();
  expect(parseScreen({ ...get, cookie: "" })).toBeNull();
  for (const doWhat of ["bytes", "post"]) {
    const m = doWhat === "post" ? { ...get, do: doWhat, type: "application/json" } : { t: "screen", do: doWhat };
    const max = doWhat === "post" ? 65536 : 131072;
    expect(parseScreen({ ...m, data: Buffer.alloc(max).toString("base64") })).toBeTruthy();
    expect(parseScreen({ ...m, data: Buffer.alloc(max + 1).toString("base64") })).toBeNull();
    expect(parseScreen({ ...m, data: "!" })).toBeNull();
  }
  expect(parseScreen({ t: "screen", do: "text", data: "abc".repeat(44000) })).toBeNull();
});

it.each(["disconnect", "permission", "revoke", "stop"])("ends phone control on %s", async reason => {
  await approve();
  const pk = store.list()[0].pk;
  const received: Reply[] = [];
  client.onMessage = msg => received.push(msg);
  const start = { t: "screen", do: "start", id: token() } as const;
  client.send(start);
  await vi.waitFor(() => expect(received.at(-1)).toMatchObject({ code: "not-allowed" }));
  expect(screen).not.toHaveBeenCalled();
  server.setControl(pk, true, "screen");
  client.send(start);
  for (let i = 0; i < 30; i++) client.send({ t: "screen", do: "text", data: String(i) });
  await vi.waitFor(() => expect(screen).toHaveBeenCalledTimes(31));
  const reply = screen.mock.calls[0][2];
  const messages = ["first", "second"].map(data => ({ t: "screen", is: "text", data } as const));
  await Promise.all(messages.map(reply));
  await vi.waitFor(() => expect(received.slice(-2)).toEqual(messages));
  if (reason === "permission") server.setControl(pk, false, "screen");
  if (reason === "revoke") server.revoke(pk);
  if (reason === "stop") await server.stop();
  if (reason === "disconnect") client.close();
  await vi.waitFor(() => expect(screen.mock.calls.at(-1)?.[1].do).toBe("end"));
  expect(screen).toHaveBeenCalledTimes(32);
});

it("waits for the socket before sealing queued signalling and cancels on permission loss", async () => {
  await approve();
  const pk = store.list()[0].pk;
  server.setControl(pk, true, "screen");
  client.send({ t: "screen", do: "start", id: token() });
  await vi.waitFor(() => expect(screen).toHaveBeenCalledOnce());
  const reply = screen.mock.calls[0][2];
  const received: string[] = [];
  client.onMessage = m => { if (m.t === "screen" && m.is === "text") received.push(m.data); };
  const amount = vi.spyOn(WebSocket.prototype, "bufferedAmount", "get").mockReturnValue(1024 * 1024);
  const sending = ["1", "2"].map(data => reply({ t: "screen", is: "text", data }));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(received).toEqual([]);
  amount.mockReturnValue(0);
  await Promise.all(sending);
  await vi.waitFor(() => expect(received).toEqual(["1", "2"]));
  amount.mockReturnValue(1024 * 1024);
  const stale = reply({ t: "screen", is: "text", data: "3" });
  server.setControl(pk, false, "screen");
  await stale;
  expect(received).toEqual(["1", "2"]);
});

it("allows six outstanding viewer requests and ends on the seventh", async () => {
  await approve();
  server.setControl(store.list()[0].pk, true, "screen");
  const done = closed();
  for (let i = 0; i < 7; i++) client.send({ t: "screen", do: "get", id: token(), path: "viewer" });
  await done;
  expect(screen.mock.calls.map(([, m]) => m.do)).toEqual([...Array(6).fill("get"), "end"]);
});

it("shows OpenDive only to a phone that may use it, and stops when that is taken away", async () => {
  let goal = "";
  const view = () => ({ state: "ready" as const, model: "", goal, busy: !!goal, status: "", steps: [], ask: "", paused: "", said: "", end: "" as const });
  const ask = vi.fn(async (_: unknown, a: { what: string; text?: string }) => { if (a.what === "diveRun") goal = a.text!; return { dive: view() }; });
  const left = vi.fn();
  await server.stop();
  server = new RemoteServer({ keys: keyPair(), host: "127.0.0.1", store, log, ask: ask as never, diveLeft: left });
  await server.start();
  offer = parseOffer(server.createPairingOffer().qrPayload);
  phone();
  await approve();
  const replies: Reply[] = [];
  client.onMessage = (m) => replies.push(m);
  const pk = store.list()[0].pk, send = (a: object) => { const id = token(); client.send({ t: "ask", id, ask: a } as never); return vi.waitFor(() => { const r = replies.find((m) => m.t === "answer" && m.id === id); expect(r).toBeTruthy(); return r as Extract<Reply, { t: "answer" }>; }); };
  server.setControl(pk, true, "bots");
  expect(await send({ what: "diveRun", text: "Open Notepad" })).toMatchObject({ ok: false, message: expect.stringContaining("OpenDive") });
  expect(ask).not.toHaveBeenCalled();
  server.setControl(pk, true, "dive");
  expect(await send({ what: "dive" })).toMatchObject({ ok: true, data: { dive: { goal: "" } } });
  expect(server.divers).toBe(true);
  goal = "Said at the computer";
  server.diveChanged();
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ t: "dive", dive: { goal: "Said at the computer" } }));
  server.setControl(pk, false, "dive");
  expect(server.divers).toBe(false);
  expect(left).toHaveBeenCalledOnce();
  const told = replies.length;
  goal = "Not for this phone";
  server.diveChanged();
  await new Promise((r) => setTimeout(r, 450));
  expect(replies.slice(told).some((m) => m.t === "dive")).toBe(false);
  expect(await send({ what: "diveStop" })).toMatchObject({ ok: false });
});
it("shows a terminal only to a phone that may see it, sends what changes, and gives the size back when it leaves", async () => {
  let lines: string[] | null = ["one", "two"], slow: Promise<void> | undefined;
  const view = (id: string) => lines && ({ id, cols: 40, running: true, private: false, tabs: [], lines: lines.map((l) => [l]) }), left = vi.fn(), wants = vi.fn(() => true);
  let viewer = ""; const ask = vi.fn(async (_: unknown, a: { what: string; build?: string }, _still: unknown, who: string) => { viewer = who; await slow; return a.what === "term" ? { term: { ...view(a.build!)!, seq: 0 } } : {}; });
  await server.stop();
  server = new RemoteServer({ keys: keyPair(), host: "127.0.0.1", store, log, ask: ask as never, term: view, termLeft: left, wantTerm: wants });
  await server.start();
  offer = parseOffer(server.createPairingOffer().qrPayload);
  phone();
  await approve();
  const replies: Reply[] = [];
  client.onMessage = (m) => replies.push(m);
  const pk = store.list()[0].pk, put = (a: object) => { const id = token(); client.send({ t: "ask", id, ask: a } as never); return id; };
  const answer = (id: string) => vi.waitFor(() => { const r = replies.find((m) => m.t === "answer" && m.id === id); expect(r).toBeTruthy(); return r as Extract<Reply, { t: "answer" }>; }), send = (a: object) => answer(put(a));
  const open = { what: "term", build: "t1", cols: 40, rows: 20 }, changes = () => replies.filter((m) => m.t === "term");
  for (const what of ["dive", "bots", "control", "start"] as const) server.setControl(pk, true, what);
  expect(await send(open)).toMatchObject({ ok: false, message: expect.stringContaining("Terminals") });
  expect(await send({ what: "termKey", build: "t1", press: "Enter" })).toMatchObject({ ok: false });
  expect(await send({ what: "wantTerm" })).toMatchObject({ ok: true }); expect(wants).toHaveBeenCalledTimes(1);
  expect(store.list()[0].terminal).not.toBe(true); expect(await send(open)).toMatchObject({ ok: false }); // asking alone gives nothing
  expect(ask).not.toHaveBeenCalled();
  server.setControl(pk, true, "terminal");
  await send({ what: "wantTerm" }); expect(wants).toHaveBeenCalledTimes(1);
  expect(server.here(pk)).toBe(true);
  expect(await send(open)).toMatchObject({ ok: true, data: { term: { seq: 0 } } });
  lines = ["one", "two", "three"]; server.termChanged("t1"); server.termChanged("t1");
  await vi.waitFor(() => expect(changes()).toEqual([{ t: "term", change: { id: "t1", seq: 1, cols: 40, running: true, private: false, drop: 0, count: 3, set: [[2, ["three"]]] } }]));
  await send({ ...open, build: "t2" });
  expect(left.mock.calls).toEqual([["t1", viewer]]);
  await send({ what: "termLeave" });
  expect(left.mock.calls).toEqual([["t1", viewer], ["t2", viewer]]);
  // it leaves while the terminal is still being opened
  let go = () => {}; slow = new Promise((r) => { go = r; });
  const late = put(open); await vi.waitFor(() => expect(ask.mock.calls.length).toBe(3)); await send({ what: "termLeave" }); go(); slow = undefined; await answer(late);
  expect(left.mock.calls.at(-1)).toEqual(["t1", viewer]); lines = ["other"]; server.termChanged("t1"); await new Promise((r) => setTimeout(r, 350)); expect(changes()).toHaveLength(1);
  // the right goes away while it looks
  await send(open); server.setControl(pk, false, "terminal"); expect(left).toHaveBeenCalledTimes(4);
  lines = ["not for this phone"]; server.termChanged("t1"); await new Promise((r) => setTimeout(r, 350)); expect(changes()).toHaveLength(1);
  // it is closed at the computer
  server.setControl(pk, true, "terminal"); await send(open); lines = null; server.termChanged("t1"); await vi.waitFor(() => expect(replies.at(-1)).toEqual({ t: "termClosed", id: "t1" })); expect(left).toHaveBeenCalledTimes(5); lines = ["again"];
  // leaving is possible when too much was asked for
  await send(open); let free = () => {}; slow = new Promise((r) => { free = r; }); for (let i = 0; i < 9; i++) put({ what: "termKey", build: "t1", press: "Up" }); expect(await send({ what: "termLeave" })).toMatchObject({ ok: true }); expect(left).toHaveBeenCalledTimes(6); free(); slow = undefined; await send(open);
  // and the connection
  client.close(); await vi.waitFor(() => expect(left).toHaveBeenCalledTimes(7));
});
