import type { HubApi } from "@xray/engine";
import { contextBridge, ipcRenderer } from "electron";

// Narrow, typed API. The renderer cannot run commands or touch arbitrary files.
const invoke = (ch: string, ...a: unknown[]) => ipcRenderer.invoke(ch, ...a);

// The host may send its selection before React has mounted.
function latest(channel: string) {
  let value: string | undefined;
  const listeners = new Set<(v: string) => void>();
  ipcRenderer.on(channel, (_, next: string) => {
    value = next;
    for (const listener of listeners) listener(next);
  });
  return (fn: (v: string) => void) => {
    listeners.add(fn);
    if (value !== undefined) fn(value);
    return () => { listeners.delete(fn); };
  };
}

contextBridge.exposeInMainWorld("xray", {
  onPage: latest("xray:page"),
  onTheme: latest("xray:theme"),
  hostPage: (page: string) => invoke("xray:hostPage", page),
  hub: {
    hutch: (...args) => invoke("xray:hub:hutch", ...args),
    hutchInstall: (...args) => invoke("xray:hub:hutchInstall", ...args),
    hutchUse: (...args) => invoke("xray:hub:hutchUse", ...args),
    mcpList: (...args) => invoke("xray:hub:mcpList", ...args),
    mcpAdd: (...args) => invoke("xray:hub:mcpAdd", ...args),
    mcpSet: (...args) => invoke("xray:hub:mcpSet", ...args),
    mcpRemove: (...args) => invoke("xray:hub:mcpRemove", ...args),
    providers: (...args) => invoke("xray:hub:providers", ...args),
    providerSave: (...args) => invoke("xray:hub:providerSave", ...args),
    providerBuilds: (...args) => invoke("xray:hub:providerBuilds", ...args),
    providerRemove: (...args) => invoke("xray:hub:providerRemove", ...args),
    market: (...args) => invoke("xray:hub:market", ...args),
    profiles: (...args) => invoke("xray:hub:profiles", ...args),
    profilesLink: (...args) => invoke("xray:hub:profilesLink", ...args),
    profileUnlink: (...args) => invoke("xray:hub:profileUnlink", ...args),
    tokenMake: (...args) => invoke("xray:hub:tokenMake", ...args),
    tokenStop: (...args) => invoke("xray:hub:tokenStop", ...args),
    schedules: (...args) => invoke("xray:hub:schedules", ...args),
    scheduleSave: (...args) => invoke("xray:hub:scheduleSave", ...args),
    scheduleRemove: (...args) => invoke("xray:hub:scheduleRemove", ...args),
    scheduleRun: (...args) => invoke("xray:hub:scheduleRun", ...args),
    onChange(cb) {
      const update = () => cb();
      ipcRenderer.on("xray:hubChanged", update);
      return () => { ipcRenderer.removeListener("xray:hubChanged", update); };
    },
  } satisfies HubApi,
  remoteEnable: (enabled: boolean) => invoke("xray:remoteEnable", enabled),
  remoteOffer: () => invoke("xray:remoteOffer"),
  phoneScreen: (action?: boolean | "stop") => invoke("xray:phoneScreen", action),
  remoteDevices: () => invoke("xray:remoteDevices"),
  remoteRevoke: (id: string) => invoke("xray:remoteRevoke", id),
  shareScreen: (id: string) => invoke("xray:shareScreen", id),
  remoteControl: (id: string, allowed: boolean, what?: string) => invoke("xray:remoteControl", id, allowed, what),
  onPhoneAction: (fn: (body: string) => void) => {
    const h = (_: unknown, body: string) => fn(body);
    ipcRenderer.on("xray:phoneAction", h);
    return () => ipcRenderer.removeListener("xray:phoneAction", h);
  },
  browserEnable: (enabled: boolean) => invoke("xray:browserEnable", enabled),
  browserPair: () => invoke("xray:browserPair"),
  browserCancelPair: () => invoke("xray:browserCancelPair"),
  browserList: () => invoke("xray:browserList"),
  browserRevoke: (id: string) => invoke("xray:browserRevoke", id),
  browserFolder: () => invoke("xray:browserFolder"),
  aiInstall: (ids: string[] | null) => invoke("xray:aiInstall", ids),
  speech: (what: string, input?: unknown) => invoke("xray:speech", what, input),
  botUsage: (days: number, bot: string | null) => invoke("xray:botUsage", days, bot),
  firstStart: () => invoke("xray:firstStart"),
  opendive: (action: string, input?: unknown) => invoke("xray:opendive", action, input),
  onOpendive: (fn: (e: unknown) => void) => { const h = (_: unknown, e: unknown) => fn(e); ipcRenderer.on("xray:opendiveEvent", h); return () => ipcRenderer.removeListener("xray:opendiveEvent", h); },
  remoteOfferCancel: () => invoke("xray:remoteOfferCancel"),
  getState: () => invoke("xray:getState"),
  pickRoot: () => invoke("xray:pickRoot"),
  saveSetup: (s: unknown) => invoke("xray:saveSetup", s),
  startCapture: () => invoke("xray:startCapture"),
  projectGit: (folder: string) => invoke("xray:projectGit", folder),
  projectTree: (folder: string, sub?: string) => invoke("xray:projectTree", { folder, sub }),
  projectFile: (folder: string, rel: string) => invoke("xray:projectFile", { folder, rel }),
  openInVsCode: (folder: string) => invoke("xray:openInVsCode", folder),
  gitStatus: (folder: string) => invoke("xray:gitStatus", folder),
  gitInit: (folder: string) => invoke("xray:gitInit", folder),
  gitDiff: (o: { folder: string; path: string; mode: string; ref?: string }) => invoke("xray:gitDiff", o),
  gitCheckpoints: (folder: string) => invoke("xray:gitCheckpoints", folder),
  gitCheckpoint: (o: { folder: string; label?: string }) => invoke("xray:gitCheckpoint", o),
  gitBaseDiff: (folder: string) => invoke("xray:gitBaseDiff", folder),
  gitCheckpointDiff: (o: { folder: string; ref: string }) => invoke("xray:gitCheckpointDiff", o),
  gitRestore: (o: { folder: string; ref: string }) => invoke("xray:gitRestore", o),
  gitCommit: (o: { folder: string; files: string[]; message: string }) => invoke("xray:gitCommit", o),
  gitPush: (o: { folder: string }) => invoke("xray:gitPush", o),
  gitPrCreate: (o: { folder: string; title: string; body?: string; draft?: boolean }) => invoke("xray:gitPrCreate", o),
  gitPrState: (o: { folder: string }) => invoke("xray:gitPrState", o),
  gitComment: (o: { id: string; message: string }) => invoke("xray:gitComment", o),
  stopCapture: () => invoke("xray:stopCapture"),
  captures: () => invoke("xray:captures"),
  loadCapture: (id: string) => invoke("xray:loadCapture", id),
  deleteCapture: (id: string) => invoke("xray:deleteCapture", id),
  purge: () => invoke("xray:purge"),
  demo: () => invoke("xray:demo"),
  importArtifacts: (req: unknown) => invoke("xray:importArtifacts", req),
  programIcon: (name: string) => invoke("xray:programIcon", name),
  social: (input: unknown) => invoke("xray:social", input),
  setupGuide: (action: string, input?: unknown) => invoke("xray:setupGuide", action, input),
  buildAgents: () => invoke("xray:buildAgents"),
  buildModels: (agent: string) => invoke("xray:buildModels", agent),
  buildPreview: (plan: unknown) => invoke("xray:buildPreview", plan),
  buildStart: (plan: unknown) => invoke("xray:buildStart", plan),
  remoteAway: (on: boolean) => invoke("xray:remoteAway", on),
  buildLast: (folder: string) => invoke("xray:buildLast", folder),
  buildChoices: (folder: string, again?: boolean) => invoke("xray:buildChoices", folder, again === true),
  buildHandOver: (id: string, agent: string, model?: string, profile?: string) => invoke("xray:buildHandOver", { id, agent, model, profile }),
  aiProfiles: (fresh?: boolean) => invoke("xray:aiProfiles", fresh === true),
  aiProfile: (o: unknown) => invoke("xray:aiProfile", o),
  buildYesMode: (id: string, on: boolean) => invoke("xray:buildYesMode", { id, on }),
  buildEditItem: (id: string, kind: "goal" | "task", itemId: string, patch: { text?: string; state?: import("@xray/engine").ItemState }) => invoke("xray:buildEditItem", { id, kind, itemId, text: patch.text, state: patch.state }),
  buildMoveItem: (id: string, from: "goal" | "task", itemId: string) => invoke("xray:buildMoveItem", { id, from, itemId }),
  buildTeam: (o: unknown) => invoke("xray:buildTeam", o),
  buildAdd: (id: string, kind: string, text: string) => invoke("xray:buildAdd", { id, kind, text }),
  buildRemoveItem: (id: string, kind: "goal" | "task", itemId: string) => invoke("xray:buildRemoveItem", { id, kind, itemId }),
  updateCheck: () => invoke("xray:updateCheck"),
  updateGet: () => invoke("xray:updateGet"),
  updateInstall: () => invoke("xray:updateInstall"),
  updateAuto: (on: boolean) => invoke("xray:updateAuto", on),
  terms: () => invoke("xray:terms"),
  termShell: (folder: string) => invoke("xray:termShell", folder),
  termBeside: (o: unknown) => invoke("xray:termBeside", o),
  termText: (id: string) => invoke("xray:termText", id),
  termWrite: (id: string, data: string) => invoke("xray:termWrite", { id, data }),
  termResize: (id: string, cols: number, rows: number) => invoke("xray:termResize", { id, cols, rows }),
  termAct: (id: string, what: string) => invoke("xray:termAct", { id, what }),
  termClose: (id: string) => invoke("xray:termClose", id),
  termRename: (id: string, name: string) => invoke("xray:termRename", { id, name }),
  publishing: () => invoke("xray:publishing"),
  filmPicture: (folder: string, file: string) => invoke("xray:filmPicture", folder, file),
  projectAccounts: (folder: string) => invoke("xray:projectAccounts", folder),
  contentTeam: (folder: string, ask: unknown) => invoke("xray:contentTeam", folder, ask),
  usage: (since: number) => invoke("xray:usage", since),
  limits: () => invoke("xray:limits"),
  sessions: (folder: string) => invoke("xray:sessions", folder),
  connectors: (again?: boolean) => invoke("xray:connectors", again),
  connectorAdd: (o: unknown) => invoke("xray:connectorAdd", o),
  buildAccounts: (o: unknown) => invoke("xray:buildAccounts", o),
  connectorPick: (o: unknown) => invoke("xray:connectorPick", o),
  projectBrowser: (o: unknown) => invoke("xray:projectBrowser", o),
  mapWindow: (kind: string) => invoke("xray:mapWindow", kind),
  aiApps: (quick?: boolean) => invoke("xray:aiApps", quick === true),
  aiConnect: (o: unknown) => invoke("xray:aiConnect", o),
  aiUpdate: (id: string | null) => invoke("xray:aiUpdate", id),
  aiKeepNew: (on: boolean) => invoke("xray:aiKeepNew", on),
  onAiChanged: (fn: () => void) => { const h = () => fn(); ipcRenderer.on("xray:aiChanged", h); return () => ipcRenderer.removeListener("xray:aiChanged", h); },
  projects: () => invoke("xray:projects"),
  recent: () => invoke("xray:recent"),
  connectorRemove: (id: string) => invoke("xray:connectorRemove", id),
  browserInstall: () => invoke("xray:browserInstall"),
  buildAuto: (id: string, on: boolean) => invoke("xray:buildAuto", { id, on }),
  onGoal: (fn: (v: unknown) => void) => {
    if (typeof fn !== "function") throw new TypeError("listener must be a function");
    const h = (_: unknown, v: unknown) => fn(v);
    ipcRenderer.on("xray:goal", h);
    return () => ipcRenderer.removeListener("xray:goal", h);
  },
  buildAnswer: (id: string, text: string | null) => invoke("xray:buildAnswer", { id, text }),
  machines: (action: string, input?: unknown) => invoke("xray:machines", action, input),
  onMachineTook: (fn: (v: unknown) => void) => { const h = (_: unknown, v: unknown) => fn(v); ipcRenderer.on("xray:machineTook", h); return () => ipcRenderer.removeListener("xray:machineTook", h); },
  onMachines: (fn: (v: unknown) => void) => { const h = (_: unknown, v: unknown) => fn(v); ipcRenderer.on("xray:machinesNow", h); return () => ipcRenderer.removeListener("xray:machinesNow", h); },
  onLimits: (fn: (v: unknown) => void) => {
    if (typeof fn !== "function") throw new TypeError("listener must be a function");
    const h = (_: unknown, v: unknown) => fn(v);
    ipcRenderer.on("xray:limitsNow", h);
    return () => ipcRenderer.removeListener("xray:limitsNow", h);
  },
  onSwitched: (fn: (v: unknown) => void) => {
    if (typeof fn !== "function") throw new TypeError("listener must be a function");
    const h = (_: unknown, v: unknown) => fn(v);
    ipcRenderer.on("xray:switched", h);
    return () => ipcRenderer.removeListener("xray:switched", h);
  },
  runningAgents: () => invoke("xray:runningAgents"),
  onTerm: (fn: (id: string, data: string, end: number) => void) => {
    if (typeof fn !== "function") throw new TypeError("listener must be a function");
    const h = (_: unknown, v: any) => fn(v.id, v.data, v.end);
    ipcRenderer.on("xray:term", h);
    return () => ipcRenderer.removeListener("xray:term", h);
  },
  onTerms: (fn: (v: unknown) => void) => {
    if (typeof fn !== "function") throw new TypeError("listener must be a function");
    const h = (_: unknown, v: any) => fn(v);
    ipcRenderer.on("xray:terms", h);
    return () => ipcRenderer.removeListener("xray:terms", h);
  },
  processAct: (what: string, pid: number, start: number) => invoke("xray:processAct", { what, pid, start }),
  revealPath: (path: string) => invoke("xray:revealPath", path),
  canFileDiff: (path: string) => invoke("xray:canFileDiff", path),
  fileDiff: (path: string) => invoke("xray:fileDiff", path),
  integrations: () => invoke("xray:integrations"),
  hookPreview: (root: string) => invoke("xray:hookPreview", root),
  hookInstall: (root: string) => invoke("xray:hookInstall", root),
  hookRemove: (root: string) => invoke("xray:hookRemove", root),
  exportPreview: (req: unknown) => invoke("xray:exportPreview", req),
  exportSave: (req: unknown) => invoke("xray:exportSave", req),
  setStartup: (on: boolean) => invoke("xray:setStartup", on),
  setRetention: (d: number) => invoke("xray:setRetention", d),
  openExternal: (u: string) => invoke("xray:openExternal", u),
  onEvents: (fn: (b: unknown[]) => void) => {
    if (typeof fn !== "function") throw new TypeError("listener must be a function");
    const h = (_: unknown, b: unknown[]) => fn(b);
    ipcRenderer.on("xray:events", h);
    return () => ipcRenderer.removeListener("xray:events", h);
  },
  onStatus: (fn: (s: unknown) => void) => {
    if (typeof fn !== "function") throw new TypeError("listener must be a function");
    const h = (_: unknown, s: unknown) => fn(s);
    ipcRenderer.on("xray:status", h);
    return () => ipcRenderer.removeListener("xray:status", h);
  },
});
