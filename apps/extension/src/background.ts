import { filterVisit } from "../../../packages/engine/src/browserFilter.ts";
import { AGENTS, type Agent, type LinkState, type Request, type State, type Watching } from "./shared.ts";

const BASE = "http://127.0.0.1:47615";
const SETTLE_MS = 900; // titles usually arrive just after the page finishes loading

const watching = async (): Promise<Watching> => ((await chrome.storage.session.get("watching")).watching as Watching | undefined) ?? { tabs: {}, groups: {} };
const token = async () => (await chrome.storage.local.get("token")).token as string | undefined;
const searchWords = async () => (await chrome.storage.local.get("searchWords")).searchWords !== false;

// Storage updates run one at a time so two tabs changing together cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
function update(change: (w: Watching) => void) {
  const next = queue.then(async () => { const w = await watching(); change(w); await chrome.storage.session.set({ watching: w }); });
  queue = next.catch(() => {});
  return next;
}

function agentFor(w: Watching, tab: chrome.tabs.Tab): { scope: "tab" | "group"; agent: Agent } | null {
  if (tab.incognito) return null;
  if (tab.id !== undefined && String(tab.id) in w.tabs) return { scope: "tab", agent: w.tabs[tab.id] };
  if (tab.groupId !== undefined && tab.groupId !== -1 && String(tab.groupId) in w.groups) return { scope: "group", agent: w.groups[tab.groupId] };
  return null;
}

async function call(path: string, body: object, bearer?: string): Promise<{ status: number; json: Record<string, unknown> } | null> {
  try {
    const res = await fetch(BASE + path, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000), headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch { return null; } // X-RAY is not running. Visits are dropped, never queued.
}

async function link(): Promise<LinkState> {
  const t = await token();
  if (!t) return "unpaired";
  const res = await call("/status", {}, t);
  if (!res) return "offline";
  if (res.status === 401) { await chrome.storage.local.remove("token"); return "unpaired"; } // removed in X-RAY
  return res.json.capturing ? "capturing" : "idle";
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
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const t = await token();
  if (!tab?.url || !t) return;
  const watched = agentFor(await watching(), tab); // checked again here: it may have been switched off meanwhile
  if (!watched) return;
  const words = await searchWords();
  const visit = filterVisit(tab.url, tab.title ?? "", words);
  if (!visit) return;
  const key = `last:${tabId}`, seen = visit.query ?? visit.url;
  if ((await chrome.storage.session.get(key))[key] === seen) return;
  // Only the search words are put back; every other part of the address after "?" stays in the browser.
  const url = visit.query ? `${visit.url}?${new URLSearchParams({ [visit.url.includes("startpage") ? "query" : "q"]: visit.query })}` : visit.url;
  const res = await call("/visit", { url, title: visit.title, agent: watched.agent, searchWords: words }, t);
  if (res?.status === 401) return void chrome.storage.local.remove("token");
  if (!res?.json.recorded) return;
  const sent = ((await chrome.storage.session.get("sent")).sent as number | undefined) ?? 0;
  await chrome.storage.session.set({ [key]: seen, sent: sent + 1 });
}

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "complete" && !change.url && change.groupId === undefined) return;
  const watched = agentFor(await watching(), tab);
  await badge(tab, !!watched);
  if (watched) settle(tabId);
});
/**
 * Follows links opened in a new tab. chrome.tabs' openerTabId must NOT be used for this: Chrome also sets it for tabs the
 * user opens by hand (Ctrl+T), which would record personal browsing. This event fires only for links and window.open.
 */
async function followLink(d: { sourceTabId: number; tabId: number }) {
  const source = String(d.sourceTabId);
  if (!(source in (await watching()).tabs)) return;
  await update((w) => { if (source in w.tabs) w.tabs[d.tabId] = w.tabs[source]; });
  const tab = await chrome.tabs.get(d.tabId).catch(() => null);
  if (!tab || !agentFor(await watching(), tab)) return;
  await badge(tab, true);
  settle(d.tabId); // it may have finished loading before it was marked
}
// Optional permission: available from start-up once granted, or from the moment it is granted.
const followLinks = () => { const nav = chrome.webNavigation?.onCreatedNavigationTarget; if (nav && !nav.hasListener(followLink)) nav.addListener(followLink); };
followLinks();
chrome.permissions.onAdded.addListener(followLinks);
chrome.tabs.onRemoved.addListener(async (tabId) => {
  clearTimeout(timers.get(tabId));
  await update((w) => { delete w.tabs[tabId]; });
  await chrome.storage.session.remove(`last:${tabId}`);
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

async function handle(m: Request): Promise<unknown> {
  switch (m.type) {
    case "state": return state(m.tabId);
    case "watch": {
      const tab = await chrome.tabs.get(m.tabId);
      if (tab.incognito || !AGENTS.some(([id]) => id === m.agent)) return null;
      await update((w) => {
        delete w.tabs[m.tabId];
        if (tab.groupId !== undefined) delete w.groups[tab.groupId];
        if (m.scope === "group" && (tab.groupId ?? -1) !== -1) w.groups[tab.groupId!] = m.agent; else w.tabs[m.tabId] = m.agent;
      });
      const covered = m.scope === "group" && (tab.groupId ?? -1) !== -1 ? await chrome.tabs.query({ groupId: tab.groupId }) : [tab];
      for (const t of covered) { await badge(t, true); if (t.id !== undefined) settle(t.id); }
      return state(m.tabId);
    }
    case "unwatch": {
      const tab = await chrome.tabs.get(m.tabId);
      await update((w) => { delete w.tabs[m.tabId]; if (tab.groupId !== undefined) delete w.groups[tab.groupId]; });
      const w = await watching();
      for (const t of await chrome.tabs.query({})) if (!agentFor(w, t)) await badge(t, false);
      return state(m.tabId);
    }
    case "searchWords": return chrome.storage.local.set({ searchWords: m.on });
    case "pair": {
      const res = await call("/pair", { code: m.code, browser: browserName() });
      if (!res) return { error: "X-RAY isn't answering. Open it and turn on Browser extension in Settings." };
      if (typeof res.json.token === "string") { await chrome.storage.local.set({ token: res.json.token }); return {}; }
      return { error: res.status === 410 ? "That code has expired. Create a new one in X-RAY." : "That code isn't right. Check it and try again." };
    }
    case "unpair": await chrome.storage.session.clear(); return chrome.storage.local.remove("token");
  }
}
chrome.runtime.onMessage.addListener((m: Request, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  handle(m).then((r) => reply(r ?? null), () => reply(null));
  return true;
});
