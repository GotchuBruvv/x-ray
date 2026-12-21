import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function worker() {
  vi.useFakeTimers();
  const listeners: Record<string, (...args: any[]) => any> = {};
  const event = (name: string) => ({
    addListener: (fn: typeof listeners[string]) => { listeners[name] = fn; },
    hasListener: () => false,
  });
  const data: Record<string, unknown> = { token: "paired" };
  const storage = {
    get: async (key: string) => structuredClone({ [key]: data[key] }),
    set: async (values: object) => Object.assign(data, structuredClone(values)),
    remove: async (key: string) => { delete data[key]; },
  };
  const tab = { id: 1, groupId: 7, url: "https://nodejs.org/", status: "complete" };
  const fetch = vi.fn(async (_url: string) => ({ status: 200, json: async () => ({ capturing: true, recorded: true }) }));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("chrome", {
    runtime: { id: "self", onMessage: event("message") },
    permissions: { onAdded: event("permission") },
    webNavigation: { onCreatedNavigationTarget: event("follow") },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    storage: { session: storage, local: storage },
    tabs: {
      get: async (id: number) => ({ ...tab, id }), query: async () => [tab],
      onUpdated: event("update"), onCreated: event("create"), onRemoved: event("remove"), onReplaced: event("replace"),
    },
  });
  // The extension has its own Chrome types and separate typecheck.
  const modulePath = "../apps/extension/src/background.ts";
  await import(modulePath);
  const send = (type: string, tabId = 1, scope = "tab") => new Promise<any>((resolve) =>
    listeners.message({ type, tabId, scope, agent: "codex" }, { id: "self" }, resolve));
  const restart = async () => { vi.resetModules(); await import(modulePath); };
  return { send, listeners, tab, fetch, restart, visits: () => fetch.mock.calls.filter(([url]) => url.endsWith("/visit")) };
}

it("drops a pending report if stopped during the capture check", async () => {
  const { send, fetch, visits } = await worker();
  await send("watch");
  fetch.mockImplementationOnce(async () => {
    await send("unwatch");
    return { status: 200, json: async () => ({ capturing: true, recorded: true }) };
  });
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(visits()).toHaveLength(0);
});

it("expires empty groups before their ID is reused", async () => {
  const { send, listeners, tab, visits } = await worker();
  await send("watch", 1, "group");
  await listeners.remove(1);
  await listeners.create({ ...tab, id: 2 });
  expect((await send("state", 2)).scope).toBeNull();
  await vi.advanceTimersByTimeAsync(1000);
  expect(visits()).toHaveLength(0);
});

it("stops inherited watches and discards replacements", async () => {
  const { send, listeners, visits } = await worker();
  await send("watch");
  await listeners.follow({ sourceTabId: 1, tabId: 2 });
  expect((await send("state", 2)).scope).toBe("tab");
  await send("unwatch");
  expect((await send("state", 2)).scope).toBeNull();
  await send("watch");
  listeners.replace(3, 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect((await send("state", 1)).scope).toBeNull();
  expect((await send("state", 3)).scope).toBeNull();
  expect(visits()).toHaveLength(0);
});

it("restores a watch after worker restart and sends no page data while idle", async () => {
  const { send, restart, fetch, listeners, tab, visits } = await worker();
  await send("watch");
  vi.clearAllTimers();
  await restart();
  expect((await send("state")).scope).toBe("tab");
  fetch.mockImplementationOnce(async () => ({ status: 200, json: async () => ({ capturing: false, recorded: false }) }));
  await listeners.update(1, { status: "complete" }, tab);
  await vi.advanceTimersByTimeAsync(1000);
  expect(visits()).toHaveLength(0);
  await listeners.update(1, { status: "complete" }, tab);
  await vi.advanceTimersByTimeAsync(1000);
  expect(visits()).toHaveLength(1);
  await listeners.create(tab);
  expect((await send("state")).scope).toBeNull();
});
