import { filterVisit } from "../../../packages/engine/src/browserFilter.ts";
import { AGENTS, type Agent, type LinkState, type Request, type State, type Watching } from "./shared.ts";

const BASE = "http://127.0.0.1:47615";
const SETTLE_MS = 900; // titles usually arrive just after the page finishes loading

const watching = async (): Promise<Watching> => ((await chrome.storage.session.get("watchingV2")).watchingV2 as Watching | undefined) ?? { tabs: {}, groups: {}, members: {}, parents: {} };
const token = async () => (await chrome.storage.local.get("token")).token as string | undefined;
const searchWords = async () => (await chrome.storage.local.get("searchWords")).searchWords !== false;

// Storage updates run one at a time so two tabs changing together cannot overwrite each other.
let revision = 0, stopping = 0;
let queue: Promise<unknown> = Promise.resolve();
function update(change: (w: Watching) => void) {
  const next = queue.then(async () => { const w = await watching(); change(w); await chrome.storage.session.set({ watchingV2: w }); });
  queue = next.catch(() => {});
  return next;
}

function agentFor(w: Watching, tab: chrome.tabs.Tab): { scope: "tab" | "group"; agent: Agent } | null {
  if (tab.incognito || tab.id === undefined || tab.id < 0) return null;
  if (String(tab.id) in w.tabs) return { scope: "tab", agent: w.tabs[tab.id] };
  if (tab.groupId !== undefined && tab.groupId !== -1 && w.members[tab.id] === tab.groupId && String(tab.groupId) in w.groups) return { scope: "group", agent: w.groups[tab.groupId] };
  return null;
}

async function call(path: string, body: object, bearer?: string): Promise<{ status: number; json: Record<string, unknown> } | null> {
  try {
    const res = await fetch(BASE + path, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000), headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch { return null; } // X-RAY is not running. Visits are dropped, never queued.
}

async function disconnect() {
  revision++;
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  await update((w) => { w.tabs = {}; w.groups = {}; w.members = {}; w.parents = {}; });
  await chrome.storage.session.clear();
  await chrome.storage.local.remove("token");
  for (const tab of await chrome.tabs.query({})) await badge(tab, false);
}

async function link(): Promise<LinkState> {
  const t = await token();
  if (!t) return "unpaired";
  const res = await call("/status", {}, t);
  if (!res) return "offline";
  if (res.status === 401) { if (await token() === t) await disconnect(); return "unpaired"; } // removed in X-RAY
  return res.status === 200 && res.json?.capturing === true ? "capturing" : "idle";
}

async function badge(tab: chrome.tabs.Tab, on: boolean) {
  if (tab.id === undefined) return;
  await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#0AA86A" }).catch(() => {});
  await chrome.action.setBadgeText({ tabId: tab.id, text: on ? "ON" : "" }).catch(() => {});
}

const timers = new Map<number, ReturnType<typeof setTimeout>>();
function settle(tabId: number) {
  clearTimeout(timers.get(tabId));
  timers.set(tabId, setTimeout(() => { timers.delete(tabId); void report(tabId); }, SETTLE_MS));
}

async function report(tabId: number) {
  if (stopping) return;
  const start = revision;
  await queue;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const t = await token();
  if (!tab?.url || tab.pendingUrl || tab.status !== "complete" || !t) return;
  const watched = agentFor(await watching(), tab); // checked again here: it may have been switched off meanwhile
  if (!watched) return;
  const words = await searchWords();
  const visit = filterVisit(tab.url, tab.title ?? "", words);
  if (!visit) return;
  const key = `last:${tabId}`, seen = visit.query ?? visit.url;
  if ((await chrome.storage.session.get(key))[key] === seen) return;
  if (start !== revision || await link() !== "capturing") return;
  const current = await chrome.tabs.get(tabId).catch(() => null);
  const selected = current && agentFor(await watching(), current);
  if (!selected || current?.url !== tab.url || current.pendingUrl || current.status !== "complete" ||
      selected.scope !== watched.scope || selected.agent !== watched.agent ||
      await token() !== t || await searchWords() !== words || start !== revision) return;
  // Only the search words are put back; every other part of the address after "?" stays in the browser.
  const url = visit.query ? `${visit.url}?${new URLSearchParams({ [visit.url.includes("startpage") ? "query" : "q"]: visit.query })}` : visit.url;
  const res = await call("/visit", { url, title: visit.title, agent: watched.agent, searchWords: words }, t);
  if (start !== revision) return;
  if (res?.status === 401) return disconnect();
  if (!res?.json.recorded) return;
  const sent = ((await chrome.storage.session.get("sent")).sent as number | undefined) ?? 0;
  await chrome.storage.session.set({ [key]: seen, sent: sent + 1 });
}

// Keep group watches only while at least one known member remains.
function leave(w: Watching, id: number) {
  const group = w.members[id];
  delete w.members[id];
  if (group !== undefined && !Object.values(w.members).includes(group)) delete w.groups[group];
}
function clearGroup(w: Watching, group: number) {
  delete w.groups[group];
  for (const [id, g] of Object.entries(w.members)) if (g === group) delete w.members[id];
}
function membership(tab: chrome.tabs.Tab) {
  return update((w) => {
    const id = tab.id!, group = tab.groupId;
    if (w.members[id] !== group) leave(w, id);
    if (!tab.incognito && group !== undefined && group in w.groups) w.members[id] = group;
  });
}
chrome.tabs.onCreated.addListener(async (tab) => {
  if (tab.id === undefined) return;
  const cleared = forget(tab.id);
  if (tab.groupId !== -1) await membership(tab);
  await cleared;
});
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "complete" && !change.url && change.groupId === undefined) return;
  if (change.groupId !== undefined) await membership(tab);
  await queue;
  const watched = agentFor(await watching(), tab);
  await badge(tab, !!watched);
  if (watched) settle(tabId);
});
function stopTree(w: Watching, id: number) {
  const pending = [id];
  while (pending.length) {
    const current = pending.pop()!;
    delete w.tabs[current];
    delete w.parents[current];
    for (const [child, parent] of Object.entries(w.parents)) if (parent === current) pending.push(Number(child));
  }
}
// openerTabId also covers manually created tabs. Follow only navigation targets.
async function followLink(d: { sourceTabId: number; tabId: number }) {
  const source = String(d.sourceTabId);
  if (stopping) return;
  await update((w) => {
    if (source in w.tabs && !(d.tabId in w.tabs) && !(d.tabId in w.members)) {
      w.tabs[d.tabId] = w.tabs[source];
      w.parents[d.tabId] = d.sourceTabId;
    }
  });
  const tab = await chrome.tabs.get(d.tabId).catch(() => null);
  if (!tab || !agentFor(await watching(), tab)) return;
  await badge(tab, true);
  settle(d.tabId); // it may have finished loading before it was marked
}
// Optional permission: available from start-up once granted, or from the moment it is granted.
const followLinks = () => { const nav = chrome.webNavigation?.onCreatedNavigationTarget; if (nav && !nav.hasListener(followLink)) nav.addListener(followLink); };
followLinks();
chrome.permissions.onAdded.addListener(followLinks);
async function forget(tabId: number) {
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
  const children: number[] = [];
  await update((w) => {
    const before = Object.keys(w.parents);
    stopTree(w, tabId);
    leave(w, tabId);
    for (const child of before) if (!(child in w.tabs) && Number(child) !== tabId) children.push(Number(child));
  });
  for (const id of children) {
    const child = await chrome.tabs.get(id).catch(() => null);
    if (child) await badge(child, !!agentFor(await watching(), child));
  }
  await chrome.storage.session.remove(`last:${tabId}`);
}
chrome.tabs.onRemoved.addListener(forget);
chrome.tabs.onReplaced.addListener((added, removed) => {
  revision++;
  void forget(removed);
  void forget(added);
});

async function state(tabId: number): Promise<State> {
  const tab = await chrome.tabs.get(tabId);
  const watched = agentFor(await watching(), tab);
  const words = await searchWords();
  return {
    link: await link(), scope: watched?.scope ?? null, agent: watched?.agent ?? "claude-code", grouped: (tab.groupId ?? -1) !== -1,
    reportable: !tab.incognito && (!tab.url || !!filterVisit(tab.url, "", words)), searchWords: words,
    sent: ((await chrome.storage.session.get("sent")).sent as number | undefined) ?? 0,
  };
}

function browserName() {
  const brands = (navigator as { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands.map((b) => b.brand) ?? [];
  return brands.find((b) => /Edge|Opera|Brave|Vivaldi/.test(b)) ?? (brands.some((b) => b === "Google Chrome") ? "Chrome" : "Chromium");
}

async function handle(m: Request, intent: number): Promise<unknown> {
  switch (m.type) {
    case "state": return state(m.tabId);
    case "watch": {
      const tab = await chrome.tabs.get(m.tabId);
      const covered = m.scope === "group" && (tab.groupId ?? -1) !== -1 ? await chrome.tabs.query({ groupId: tab.groupId }) : [tab];
      if (intent !== revision || tab.incognito || (m.scope === "group" && (tab.groupId ?? -1) === -1) || !AGENTS.some(([id]) => id === m.agent)) return null;
      await update((w) => {
        delete w.tabs[m.tabId];
        if (tab.groupId !== undefined) clearGroup(w, tab.groupId);
        if (m.scope === "group" && (tab.groupId ?? -1) !== -1) {
          w.groups[tab.groupId!] = m.agent;
          for (const t of covered) if (t.id !== undefined && !t.incognito) { stopTree(w, t.id); w.members[t.id] = tab.groupId!; }
        } else w.tabs[m.tabId] = m.agent;
      });
      for (const t of covered) { await badge(t, true); if (t.id !== undefined) settle(t.id); }
      return state(m.tabId);
    }
    case "unwatch": {
      const tab = await chrome.tabs.get(m.tabId);
      await update((w) => { stopTree(w, m.tabId); if (tab.groupId !== undefined) clearGroup(w, tab.groupId); });
      const w = await watching();
      for (const t of await chrome.tabs.query({})) if (!agentFor(w, t)) await badge(t, false);
      return state(m.tabId);
    }
    case "searchWords": return chrome.storage.local.set({ searchWords: m.on });
    case "pair": {
      const res = await call("/pair", { code: m.code, browser: browserName() });
      if (!res) return { error: "X-RAY isn't answering. Open it and turn on Browser extension in Settings." };
      if (typeof res.json.token === "string" && intent === revision) { await disconnect(); await chrome.storage.local.set({ token: res.json.token }); return {}; }
      return { error: res.status === 410 ? "That code has expired. Create a new one in X-RAY." : "That code isn't right. Check it and try again." };
    }
    case "unpair": return disconnect();
  }
}
chrome.runtime.onMessage.addListener((m: Request, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (m.type !== "state") revision++;
  const stop = m.type === "unwatch" || m.type === "unpair" || m.type === "searchWords";
  if (stop) stopping++;
  handle(m, revision).finally(() => { if (stop) stopping--; }).then((r) => reply(r ?? null), () => reply(null));
  return true;
});
