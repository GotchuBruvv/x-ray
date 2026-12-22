import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyChange, chatChange, encode, keyPair, MemoryTrustedDeviceStore, parseAsk, parseOffer, RemoteClient, RemoteServer, token, type Answer, type Ask, type Chat, type ChatMessage, type Reply } from "./index";

const m = (id: string, text: string, state: ChatMessage["state"] = "completed"): ChatMessage => ({ id, from: "bot", text, at: "2026-12-22T10:00:00Z", state });
const chat = (messages: ChatMessage[], more: Partial<Chat> = {}): Chat => ({ bot: "a", busy: false, doing: "", messages, asks: [], older: null, ...more });

it("sends only the text that was added, and puts it back together", () => {
  const had = chat([m("1", "Hi"), m("2", "The ans", "streaming")], { busy: true }), now = chat([m("1", "Hi"), m("2", "The answer is", "streaming")], { busy: true });
  const change = chatChange(had, now)!;
  expect(change.messages).toEqual([]);
  expect(change.added).toEqual([{ id: "2", text: "wer is" }]);
  expect(applyChange(had, change)).toEqual(now);
  expect(chatChange(now, structuredClone(now))).toBeNull();
});
it("keeps earlier pages, drops what was deleted, and empties a chat that was emptied", () => {
  const mine = chat([m("0", "old page"), m("1", "a"), m("2", "b")]), was = chat([m("1", "a"), m("2", "b")]), now = chat([m("2", "b"), m("3", "c")]);
  expect(applyChange(mine, chatChange(was, now)!).messages.map((x) => x.id)).toEqual(["0", "1", "2", "3"]);
  // something was deleted, or more came at once than a page holds: the phone starts again from this page
  const deleted = applyChange(mine, chatChange(was, chat([m("2", "b")]))!);
  expect([deleted.messages.map((x) => x.id), deleted.older]).toEqual([["2"], null]);
  // a message that grows makes the page shorter, and what the person loaded stays
  expect(applyChange(mine, chatChange(was, chat([m("2", "b and more")], { older: "c1" }))!).messages.map((x) => x.id)).toEqual(["0", "1", "2"]);
  expect(applyChange(mine, chatChange(was, chat([m("8", "x"), m("9", "y")], { older: "c7" }))!)).toMatchObject({ messages: [{ id: "8" }, { id: "9" }], older: "c7" });
  expect(applyChange(mine, chatChange(was, chat([]))!).messages).toEqual([]);
  expect(applyChange({ ...mine, bot: "b" }, chatChange(was, now)!).messages).toHaveLength(3);
});
it("lets only complete and known questions through", () => {
  const key = token();
  for (const good of [{ what: "bots" }, { what: "chat", bot: "a-1", before: "x" }, { what: "say", bot: "a", text: "hi", key }, { what: "answer", bot: "a", request: "1", answers: { q: ["yes"] } }, { what: "approve", bot: "a", request: "1", yes: false }, { what: "edit", bot: "a", name: "New" }, { what: "files", project: "0123456789abcdef", path: "" }]) expect(parseAsk(good)).toEqual(good);
  for (const bad of [null, [], {}, { what: "constructor" }, { what: "delete", bot: "a" }, { what: "bots", x: 1 }, { what: "chat" }, { what: "chat", bot: "../a" }, { what: "say", bot: "a", text: " ", key }, { what: "say", bot: "a", text: "x".repeat(12_001), key }, { what: "say", bot: "a", text: "x" },
    { what: "approve", bot: "a", request: "1", yes: "yes" }, { what: "answer", bot: "a", request: "1", answers: { q: "yes" } }, { what: "edit", bot: "a" }, { what: "routine", bot: "a", routine: "r", set: "delete" }, { what: "file", project: "C:/work", path: "a" }, { what: "file", project: "0123456789abcdef", path: "" }]) expect(parseAsk(bad), JSON.stringify(bad)).toBeNull();
});

let server: RemoteServer, client: RemoteClient, store: MemoryTrustedDeviceStore, replies: Reply[], now: Chat;
const ask = vi.fn(async (_d: unknown, a: Ask): Promise<Answer> => a.what === "chat" ? { chat: structuredClone(now) } : a.what === "bots" ? { bots: [] } : a.what === "file" ? Promise.reject(new Error("ENOENT C:\\secret\\file")) : {});
beforeEach(async () => {
  ask.mockClear(); replies = []; now = chat([m("1", "Hi")]); store = new MemoryTrustedDeviceStore();
  server = new RemoteServer({ keys: keyPair(), host: "127.0.0.1", store, log: () => {}, ask });
  server.on("pairRequest", (r) => server.approve(r.id));
  await server.start();
  client = new RemoteClient(keyPair()); client.onMessage = (x) => replies.push(x);
  const { offer } = server.createPairingOffer(); void parseOffer;
  client.connect(offer, offer.code);
  await vi.waitFor(() => expect(replies.some((r) => r.t === "control")).toBe(true));
});
afterEach(() => server.stop());
const put = (a: Ask) => { const id = token(); client.send({ t: "ask", id, ask: a }); return vi.waitFor(() => { const r = replies.find((x) => x.t === "answer" && x.id === id); expect(r).toBeTruthy(); return r as Extract<Reply, { t: "answer" }>; }); };
const pk = () => encode(client.keys.publicKey);

it("answers no phone that the person did not allow, also not one that may control and start builds", async () => {
  server.setControl(pk(), true); server.setControl(pk(), true, "start");
  expect(await put({ what: "bots" })).toMatchObject({ ok: false });
  expect(ask).not.toHaveBeenCalled();
  server.setControl(pk(), true, "bots");
  expect(await put({ what: "bots" })).toMatchObject({ ok: true, data: { bots: [] } });
});
it("streams an open chat, and stops the moment the right is taken away", async () => {
  server.setControl(pk(), true, "bots");
  expect((await put({ what: "chat", bot: "a" })).data?.chat).toEqual(now);
  now = chat([m("1", "Hi there")], { busy: true }); server.botChanged("a"); server.botChanged("b");
  await vi.waitFor(() => expect(replies.at(-1)).toMatchObject({ t: "chat", change: { added: [{ id: "1", text: " there" }], busy: true } }), { timeout: 2000 });
  now = chat([m("1", "Hi there, more")]); server.botChanged("a"); server.setControl(pk(), false, "bots");
  const calls = ask.mock.calls.length;
  await new Promise((r) => setTimeout(r, 700));
  expect(replies.filter((r) => r.t === "chat")).toHaveLength(1);
  expect(ask.mock.calls.length).toBe(calls);
});
it("goes on with a chat when another right changes while it opens", async () => {
  server.setControl(pk(), true, "bots");
  const open = put({ what: "chat", bot: "a" }); await vi.waitFor(() => expect(ask).toHaveBeenCalled()); server.setControl(pk(), true);
  expect((await open).ok).toBe(true);
});
it("tells a phone no paths, and cuts off one that sends something else", async () => {
  server.setControl(pk(), true, "bots");
  expect(await put({ what: "file", project: "0123456789abcdef", path: "a.ts" })).toMatchObject({ ok: false, message: "ENOENT [private]" });
  const gone = new Promise<void>((r) => (client.onClose = r));
  client.send({ t: "ask", id: token(), ask: { what: "delete", bot: "a" } } as never);
  await gone;
});

it("checks every phone management request and rejects extra fields", () => {
  const jobs: Ask[] = [
    { what: "team", prompt: "Studio" }, { what: "makeTeam", draft: "a" }, { what: "channels" },
    { what: "channel", channel: "a", text: "Hi" }, { what: "deleteBot", bot: "a" },
    { what: "usage", days: 7 }, { what: "accounts" }, { what: "plans" }, { what: "removePlan", plan: "a" },
    { what: "removeRoutine", bot: "a", routine: "r" },
    { what: "saveRoutine", bot: "a", name: "Check", time: "09:00", instruction: "Look" },
    { what: "savePlan", name: "Build", project: "0123456789abcdef", time: "09:00", lead: "codex", goal: "Test" },
  ];
  for (const job of jobs) {
    expect(parseAsk(job)).toEqual(job);
    expect(parseAsk({ ...job, folder: "x" })).toBeNull();
    for (const k of Object.keys(job)) expect(parseAsk({ ...job, [k]: "x".repeat(4001) })).toBeNull();
  }
  expect(parseAsk({ ...jobs.at(-1), time: "24:00" })).toBeNull();
  expect(parseAsk({ what: "usage", days: 2 })).toBeNull();
});

it("requires start even when bots are allowed for scheduled builds", async () => {
  server.setControl(pk(), true, "bots");
  expect((await put({ what: "plans" })).ok).toBe(false);
  server.setControl(pk(), true, "start");
  expect((await put({ what: "plans" })).ok).toBe(true);
});

it("keeps account addresses out of failure messages", async () => {
  server.setControl(pk(), true, "bots");
  ask.mockRejectedValueOnce(new Error("Unavailable for person@example.invalid"));
  expect(await put({ what: "accounts" })).toMatchObject({ ok: false, message: "Unavailable for [private]" });
});

it("keeps the connection after a large reply and explains build access", async () => {
  server.setControl(pk(), true, "bots");
  expect((await put({ what: "plans" })).message).toContain("May start builds");
  ask.mockResolvedValueOnce({ posts: [{ name: "Ann", text: "\u4e2d".repeat(70000) }] });
  expect(await put({ what: "channel", channel: "a" })).toMatchObject({ ok: false, message: expect.stringContaining("too large") });
  expect((await put({ what: "bots" })).ok).toBe(true);
});

it("only allows missing times on edits", () => {
  for (const q of [{ what: "savePlan", name: "Test", project: "0123456789abcdef", goal: "Test", lead: "codex" },
    { what: "saveRoutine", name: "Test", bot: "a", instruction: "Check" }]) {
    expect(parseAsk(q)).toBeNull();
    const edit = { ...q, ...(q.bot ? { routine: "r" } : { plan: "p" }) };
    expect(parseAsk(edit)).toEqual(edit);
    expect(parseAsk({ ...edit, time: "25:00" })).toBeNull();
  }
});
