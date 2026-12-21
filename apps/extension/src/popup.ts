import { AGENTS, type Agent, type Request, type State } from "./shared.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ask = <T>(m: Request) => chrome.runtime.sendMessage(m) as Promise<T>;
let tabId = -1;

for (const [id, name] of AGENTS) {
  const label = document.createElement("label"), input = document.createElement("input");
  Object.assign(input, { type: "radio", name: "agent", value: id });
  label.append(input);
  if (id) label.append(Object.assign(new Image(18, 18), { src: `agents/${id}.png`, alt: "" }));
  label.append(name);
  $("agents").append(label);
}
const chosen = () => (document.querySelector<HTMLInputElement>("[name=agent]:checked")?.value ?? "") as Agent;

const LINK = { unpaired: "Not connected", offline: "X-RAY isn't running", idle: "Capture is off", capturing: "Recording" };
function show(s: State) {
  $("link").textContent = LINK[s.link];
  $("link").className = s.link === "capturing" ? "on" : "";
  $("pair").hidden = s.link !== "unpaired";
  $("watch").hidden = s.link === "unpaired";
  if (s.link === "unpaired") return $("code").focus();
  $("title").textContent = s.scope === "group" ? "Watching this tab group" : s.scope ? "Watching this tab" : "Not watching this tab";
  $("explain").textContent = !s.reportable ? "This page is a private or local kind of page, so X-RAY will skip it."
    : !s.scope ? "Switch it on for tabs your AI uses. It stops when you close the tab or the browser."
      : s.link === "offline" ? "Open X-RAY to record. Pages opened meanwhile are not saved."
        : s.link === "idle" ? "Start capture in X-RAY to record. Pages opened meanwhile are not saved."
          : `${s.sent} page${s.sent === 1 ? "" : "s"} sent since the browser opened. Links it opens in new tabs are included; tabs you open yourself are not.`;
  const radio = document.querySelector<HTMLInputElement>(`[name=agent][value="${s.agent}"]`);
  if (radio) radio.checked = true;
  $("tab").hidden = !!s.scope;
  $("group").hidden = !!s.scope || !s.grouped;
  $("stop").hidden = !s.scope;
  $<HTMLInputElement>("words").checked = s.searchWords;
}
const refresh = async () => { const s = await ask<State | null>({ type: "state", tabId }); if (s) show(s); };

async function watch(scope: "tab" | "group") {
  // Asked for only now, on your click: without it Chrome does not tell the extension any address.
  if (!(await chrome.permissions.request({ permissions: ["tabs", "webNavigation"] }))) { $("explain").textContent = "X-RAY needs that permission to see the address of the tabs you switch on."; return; }
  const s = await ask<State | null>({ type: "watch", tabId, scope, agent: chosen() });
  if (s) show(s);
}
$("tab").onclick = () => void watch("tab");
$("group").onclick = () => void watch("group");
$("stop").onclick = async () => { await ask({ type: "unwatch", tabId }); await refresh(); };
$("agents").onchange = async () => { const s = await ask<State | null>({ type: "state", tabId }); if (s?.scope) await ask({ type: "watch", tabId, scope: s.scope, agent: chosen() }); };
$("words").onchange = () => void ask({ type: "searchWords", on: $<HTMLInputElement>("words").checked });
$("unpair").onclick = async () => { await ask({ type: "unpair" }); await refresh(); };
$("pair-form").onsubmit = async (e) => {
  e.preventDefault();
  const r = await ask<{ error?: string } | null>({ type: "pair", code: $<HTMLInputElement>("code").value });
  $("pair-error").textContent = r?.error ?? "";
  if (r && !r.error) await refresh();
};

const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
tabId = Number(new URLSearchParams(location.search).get("tab")) || (active?.id ?? -1);
await refresh();
