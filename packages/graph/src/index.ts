import { botLook, type BotLook, type Confidence, type Provider, type XEvent } from "@xray/schema";

export type NodeType =
  | "agent" | "unattributed" | "process" | "file" | "directory" | "host" | "tool" | "artifact" | "repo" | "web";

export type Verb =
  | "READS" | "WRITES" | "OPENS" | "SPAWNS" | "CALLS" | "CONNECTS_TO" | "REPORTS_PLAN" | "PRODUCES"
  | "TOUCHES" | "MODIFIES" | "OBSERVED_IN" | "SEARCHES" | "VISITS" | "RETURNED";

export interface GNode {
  id: string;
  type: NodeType;
  label: string;
  sublabel?: string;
  look?: BotLook;
  provider: Provider | null;
  firstAt: number;
  lastAt: number;
  count: number;
  status?: "running" | "ended" | "error" | "idle";
  model?: string | null;
  sessionId?: string | null;
  meta: Record<string, string | number | null>;
  /** child node ids for collapsed directories */
  children?: number;
}

export interface GEdge {
  id: string;
  from: string;
  to: string;
  verb: Verb;
  count: number;
  firstAt: number;
  lastAt: number;
  lastStatus: string;
  confidence: Confidence;
  classification: string;
  reason?: string;
  evidence: string[]; // event ids (capped)
  /** changed lines reported by this edge's actor only (the file node holds the total across actors) */
  linesAdded?: number;
  linesRemoved?: number;
}

export interface Conflict {
  fileId: string;
  label: string;
  agents: string[];
  at: number;
  windowMs: number;
}

export interface Gap {
  at: number;
  reason: string;
  eventId: string;
}

interface Mutation { event: XEvent; verb: Verb; from: string; previous?: Mutation }

export interface GraphState {
  mutations: Map<string, Mutation>;
  watchers: Map<string, XEvent>;
  pendingLinks: Map<string, XEvent>;
  roots: Map<string, XEvent>;
  sessions: Map<string, XEvent>;
  launchEdges: Set<string>;
  nodes: Map<string, GNode>;
  edges: Map<string, GEdge>;
  conflicts: Conflict[];
  gaps: Gap[];
  adapters: Map<string, { status: string; detail: string; at: number }>;
  /** per file: agent node id -> last write time */
  writers: Map<string, Map<string, number>>;
  eventCount: number;
  lastAt: number;
  firstAt: number;
  seen: Set<string>;
  /** process_key -> agent node id (for descendant attribution of OS events) */
  procOwner: Map<string, string>;
  /** edge id touched by the most recently applied event (for event-driven animation) */
  lastEdge?: string | null;
}

export { describeDestination, type Destination } from "./webref.ts";
import { describeDestination } from "./webref.ts";

export const CONFLICT_WINDOW_MS = 5 * 60_000;
const MAX_EVIDENCE = 40;

export function emptyState(): GraphState {
  return {
    mutations: new Map(), watchers: new Map(), pendingLinks: new Map(),
    roots: new Map(), sessions: new Map(), launchEdges: new Set(),
    nodes: new Map(), edges: new Map(), conflicts: [], gaps: [], adapters: new Map(), writers: new Map(),
    eventCount: 0, lastAt: 0, firstAt: 0, seen: new Set(), procOwner: new Map(),
  };
}

/** Checkpoint clone: the Timeline already dedups by source_event_id, so the per-state `seen` set is not copied. */
function checkpointClone(s: GraphState): GraphState {
  const seen = s.seen;
  s.seen = new Set();
  try { return cloneState(s); } finally { s.seen = seen; }
}

const unsortedCorrelation = new WeakSet<GraphState>();

export function cloneState(s: GraphState): GraphState {
  const out: GraphState = {
    // Mutation chains are immutable, so checkpoints can share their tails.
    mutations: new Map(s.mutations), watchers: new Map(s.watchers), pendingLinks: new Map(s.pendingLinks),
    roots: new Map(s.roots), sessions: new Map(s.sessions), launchEdges: new Set(s.launchEdges),
    nodes: new Map([...s.nodes].map(([k, v]) => [k, { ...v, meta: { ...v.meta } }])),
    edges: new Map([...s.edges].map(([k, v]) => [k, { ...v, evidence: [...v.evidence] }])),
    conflicts: s.conflicts.map((c) => ({ ...c, agents: [...c.agents] })),
    gaps: [...s.gaps],
    adapters: new Map(s.adapters),
    writers: new Map([...s.writers].map(([k, v]) => [k, new Map(v)])),
    eventCount: s.eventCount, lastAt: s.lastAt, firstAt: s.firstAt,
    seen: new Set(s.seen),
    procOwner: new Map(s.procOwner),
  };
  if (unsortedCorrelation.has(s)) unsortedCorrelation.add(out);
  return out;
}

export const ts = (e: XEvent) => Date.parse(e.occurred_at);

/** Deterministic ordering for replay. */
export function compareEvents(a: XEvent, b: XEvent): number {
  return ts(a) - ts(b) || Date.parse(a.captured_at) - Date.parse(b.captured_at) || (a.event_id < b.event_id ? -1 : a.event_id > b.event_id ? 1 : 0);
}

export function agentNodeId(e: XEvent, s?: GraphState): string {
  const a = e.actor;
  if (a.session_id?.startsWith("bot:")) return `agent:${a.session_id}`; // a bot stays the same one when its model changes
  if (a.provider && a.provider !== "unknown") {
    const sid = a.session_id ?? a.process_key ?? "default";
    return `agent:${a.provider}:${sid}`;
  }
  if (s && a.process_key && s.procOwner.has(a.process_key)) return s.procOwner.get(a.process_key)!;
  return "unattributed";
}

function basename(p: string) {
  const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? p;
}
function dirname(p: string) {
  const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
}

function upsertNode(s: GraphState, id: string, init: () => Omit<GNode, "count" | "firstAt" | "lastAt" | "meta"> & { meta?: GNode["meta"] }, t: number): GNode {
  let n = s.nodes.get(id);
  if (!n) {
    const base = init();
    n = { ...base, meta: base.meta ?? {}, count: 0, firstAt: t, lastAt: t };
    s.nodes.set(id, n);
  }
  n.count++;
  if (t > n.lastAt) n.lastAt = t;
  if (t < n.firstAt) n.firstAt = t;
  return n;
}

function upsertEdge(s: GraphState, from: string, to: string, verb: Verb, e: XEvent, t: number) {
  const id = `${from}|${verb}|${to}`;
  s.lastEdge = id;
  let ed = s.edges.get(id);
  if (!ed) {
    ed = { id, from, to, verb, count: 0, firstAt: t, lastAt: t, lastStatus: e.operation.status, confidence: e.evidence.confidence, classification: e.evidence.classification, evidence: [] };
    s.edges.set(id, ed);
  }
  ed.count++;
  if (e.operation.lines_added != null) ed.linesAdded = (ed.linesAdded ?? 0) + e.operation.lines_added;
  if (e.operation.lines_removed != null) ed.linesRemoved = (ed.linesRemoved ?? 0) + e.operation.lines_removed;
  if (t >= ed.lastAt) { ed.lastAt = t; ed.lastStatus = e.operation.status; }
  if (t < ed.firstAt) ed.firstAt = t;
  // keep the weakest confidence observed on the relation, so we never overstate certainty
  const rank: Record<Confidence, number> = { exact: 0, probable: 1, ambiguous: 2, unknown: 3 };
  if (rank[e.evidence.confidence] > rank[ed.confidence]) ed.confidence = e.evidence.confidence;
  if (ed.evidence.length < MAX_EVIDENCE) ed.evidence.push(e.event_id);
  else ed.evidence[MAX_EVIDENCE - 1] = e.event_id;
  return ed;
}

/** X-RAY's own notes (a source started, a Git summary, a gap) are not the work of some unknown agent. */
const isOwnNote = (e: XEvent) => (!e.actor.provider || e.actor.provider === "unknown") && (e.kind === "adapter.status" || e.kind === "capture.gap" || e.kind.startsWith("git."));

function ensureActor(s: GraphState, e: XEvent, t: number): GNode {
  if (isOwnNote(e)) return { id: "xray", type: "unattributed", label: "X-RAY", provider: null, firstAt: t, lastAt: t, count: 1, meta: {} }; // never drawn
  const id = agentNodeId(e, s);
  if (id === "unattributed") {
    return upsertNode(s, id, () => ({ id, type: "unattributed", label: "Unknown", sublabel: "the system did not say who", provider: null }), t);
  }
  const owner = s.nodes.get(id);
  const n = upsertNode(s, id, () => ({
    id, type: "agent", label: e.links?.bot_name || providerLabel(e.actor.provider ?? owner?.provider ?? null), provider: e.actor.provider ?? owner?.provider ?? null,
    sessionId: e.actor.session_id, model: e.actor.model, status: "running",
    sublabel: e.actor.session_id?.startsWith("bot:") ? undefined : e.actor.session_id?.startsWith("browser:") ? "browser tabs you marked" : e.actor.session_id?.startsWith("os:") ? "OS-observed process trees" : e.actor.session_id ? `session ${e.actor.session_id.slice(0, 8)}` : e.actor.process_key ? "process-attributed" : undefined,
  }), t);
  if (e.actor.model) n.model = e.actor.model;
  if (n.status !== "ended") n.status = "running";
  if (e.actor.session_id?.startsWith("bot:")) {
    if (e.links?.bot_name) n.label = e.links.bot_name;
    if (e.links?.bot_look || !n.look) n.look = botLook(e.actor.session_id.slice(4), e.links?.bot_look);
    if (e.actor.provider && e.actor.provider !== "unknown") n.provider = e.actor.provider;
  }
  return n;
}

const LABELS: Record<string, string> = {
  "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", "gemini-cli": "Gemini CLI", opencode: "OpenCode",
  cursor: "Cursor", copilot: "Copilot", ollama: "Ollama", lmstudio: "LM Studio",
};
export function providerLabel(p: Provider | null): string {
  return p ? LABELS[p] ?? p : "Unknown";
}

export function sessionLinks(s: GraphState): GEdge[] {
  return [...s.launchEdges].map(id => s.edges.get(id)!);
}

// A later root can invalidate a tentative match. Resolve sessions in replay order
// so an already claimed process is unavailable to subsequent sessions.
function resolveLaunches(s: GraphState) {
  for (const id of s.launchEdges) s.edges.delete(id);
  s.launchEdges.clear();
  for (const id of [...s.roots.keys(), ...s.sessions.keys()]) {
    const meta = s.nodes.get(id)!.meta;
    delete meta.linked_session;
    delete meta.link_confidence;
  }
  // The initial snapshot uses capture time for occurred_at. The sampler
  // still carries the actual creation time in device:pid:start-time.
  const roots = [...s.roots].map(([pid, root]) => {
    const start = root.source === "fallback.process" && root.actor.process_key?.match(/:\d+:(\d+)$/);
    return { pid, root, at: start ? Number(start[1]) : ts(root) };
  }).sort((a, b) => a.at - b.at || (a.pid < b.pid ? -1 : a.pid > b.pid ? 1 : 0));
  const used = new Set<string>();
  let first = 0;
  for (const [id, session] of [...s.sessions].sort((a, b) => compareEvents(a[1], b[1]))) {
    const t = ts(session);
    while (first < roots.length && roots[first].at < t - 10000) first++;
    const candidates = [];
    for (let i = first; i < roots.length && roots[i].at <= t + 2000; i++) {
      const { pid, root } = roots[i];
      if (!used.has(pid) && root.device_id === session.device_id &&
          root.actor.provider === session.actor.provider) candidates.push(roots[i]);
    }
    if (!candidates.length) continue;
    const confidence = candidates.length === 1 ? "probable" : "ambiguous";
    s.nodes.get(id)!.meta.link_confidence = confidence;
    for (const { pid, root } of candidates) {
      const meta = s.nodes.get(pid)!.meta;
      meta.link_confidence = confidence;
      if (confidence === "ambiguous") continue;
      used.add(pid);
      meta.linked_session = session.actor.session_id;
      const reason = "launch-time proximity";
      const edge = upsertEdge(s, pid, id, "OBSERVED_IN", {
        ...session, evidence: { classification: "inferred", confidence, reason },
      }, Math.max(ts(root), ts(session)));
      edge.reason = reason;
      edge.evidence.unshift(root.event_id);
      s.launchEdges.add(edge.id);
    }
  }
}

function recordLaunch(s: GraphState, id: string, e: XEvent) {
  const a = e.actor;
  if (a.provider !== "claude-code" && a.provider !== "codex") return;
  if (CONF_RANK[e.evidence.confidence] > CONF_RANK.probable) return;
  if (e.kind === "session.start") {
    if (!a.session_id || e.evidence.classification !== "provider-reported") return;
    const prior = s.sessions.get(id);
    if (prior && compareEvents(prior, e) <= 0) return;
    s.sessions.set(id, e);
  } else {
    if (e.evidence.classification !== "os-observed") return;
    // The sampler records the tree root in agent_id even when its shell parent is known.
    if (a.agent_id ? a.agent_id !== (a.process_key ?? e.resource.id) : e.links?.parent_process_key) return;
    s.roots.set(id, e);
  }
  if (s.sessions.size && s.roots.size) {
    const prevLastEdge = s.lastEdge;
    resolveLaunches(s);
    s.lastEdge = prevLastEdge;
  }
}

function applyWatcherLink(s: GraphState, id: string) {
  const watcher = s.watchers.get(id);
  const link = s.pendingLinks.get(id);
  if (!watcher || !link || watcher.resource.id !== link.resource.id) return;
  s.watchers.delete(id);
  s.pendingLinks.delete(id);
  const file = `file:${watcher.resource.id}`;
  const actor = ensureActor(s, link, ts(watcher));
  const unknown = s.nodes.get("unattributed")!;
  if (--unknown.count === 0) s.nodes.delete(unknown.id);

  // Rebuild only this file's mutations. Edge evidence is capped and cannot
  // recover first/last times, weakest confidence or prior write overlaps.
  const entries: Mutation[] = [];
  for (let m = s.mutations.get(file); m; m = m.previous) {
    s.edges.delete(`${m.from}|${m.verb}|${file}`);
    entries.push(m.event.event_id === id ? {
      from: actor.id, verb: m.verb, event: { ...watcher, evidence: link.evidence },
    } : m);
  }
  s.writers.delete(file);
  s.conflicts = s.conflicts.filter(c => c.fileId !== file);
  s.mutations.delete(file);
  for (const { event, from, verb } of entries.sort((a, b) => compareEvents(a.event, b.event))) {
    recordMutation(s, file, from, verb, event);
  }
}

/** Links are emitted within 3 s of the watcher event; anything older than this window can never be linked.
 *  Eviction is by event time (s.lastAt), so replay stays deterministic, and keeps checkpoints small. */
export const CORRELATION_RETENTION_MS = 30_000;
function putCorrelation(s: GraphState, map: Map<string, XEvent>, id: string, e: XEvent, partner: Map<string, XEvent>) {
  const t = ts(e);
  if (t < s.lastAt - CORRELATION_RETENTION_MS && !partner.has(id)) return;
  if (t < s.lastAt) unsortedCorrelation.add(s);
  map.delete(id); // refresh insertion order if overwriting an existing key
  map.set(id, e);
}
function evictStaleCorrelation(s: GraphState) {
  const cutoff = s.lastAt - CORRELATION_RETENTION_MS;
  const scanAll = unsortedCorrelation.has(s);
  for (const map of [s.watchers, s.pendingLinks]) {
    for (const [id, ev] of map) {
      if (ts(ev) >= cutoff) {
        if (scanAll) continue;
        break; // insertion order follows replay order
      }
      map.delete(id);
    }
  }
}

function recordMutation(s: GraphState, file: string, from: string, verb: Verb, event: XEvent) {
  s.mutations.set(file, { event, from, verb, previous: s.mutations.get(file) });
  if (from !== "unattributed") trackWrite(s, file, s.nodes.get(file)!.label, from, ts(event));
  const edge = upsertEdge(s, from, file, verb, event, ts(event));
  if (event.evidence.classification === "inferred") edge.classification = "inferred";
}

/** Title and description of a web page, using only what a provider reported. Opening a page outranks being a result. */
function describePage(n: GNode, e: XEvent, role: "opened" | "result") {
  if (n.meta.role !== "opened") n.meta.role = role;
  if (e.links?.title) { n.label = e.links.title; n.sublabel = e.resource.display.replace(/^https?:\/\//, ""); }
  if (e.links?.asked) n.meta.about = `Asked: ${e.links.asked}`;
  else if (e.operation.detail && !String(n.meta.about ?? "").startsWith("Asked: ")) n.meta.about = e.operation.detail;
  n.meta.url = e.resource.id;
}

/** Apply one event. Pure w.r.t. inputs other than the mutated state. Returns false if deduplicated. */
export function applyEvent(s: GraphState, e: XEvent): boolean {
  s.lastEdge = null;
  if (s.seen.has(e.source_event_id)) return false;
  s.seen.add(e.source_event_id);
  const t = ts(e);
  s.eventCount++;
  if (!s.firstAt || t < s.firstAt) s.firstAt = t;
  if (t > s.lastAt) s.lastAt = t;
  evictStaleCorrelation(s);

  const k = e.kind;
  if (k === "link.inferred") {
    const id = e.links?.path_from;
    if (id && e.actor.provider && e.actor.provider !== "unknown" &&
        e.evidence.classification === "inferred" && e.evidence.confidence === "probable") {
      putCorrelation(s, s.pendingLinks, id, e, s.watchers);
      applyWatcherLink(s, id);
    }
    return true;
  }
  if (k === "capture.gap") { s.gaps.push({ at: t, reason: e.operation.detail ?? e.evidence.reason, eventId: e.event_id }); return true; }
  if (k === "adapter.status") { s.adapters.set(e.source, { status: e.operation.status, detail: e.operation.detail ?? "", at: t }); return true; }

  const actor = ensureActor(s, e, t);
  const r = e.resource;

  switch (k) {
    case "session.start":
      actor.status = "running";
      actor.meta.cwd = r.display || null;
      if (!e.actor.session_id?.startsWith("bot:")) recordLaunch(s, actor.id, e); // a bot is no program that was started
      break;
    case "session.end": actor.status = "ended"; break;
    case "process.start": {
      const pk = e.actor.process_key ?? r.id;
      const id = `proc:${pk}`;
      const n = upsertNode(s, id, () => ({ id, type: "process", label: e.links?.image ?? r.display ?? "process", provider: e.actor.provider, status: "running" }), t);
      n.meta.pid = e.links?.pid ?? null;
      if (e.operation.detail) n.meta.command = e.operation.detail;
      // children of this process inherit attribution
      if (actor.type === "agent" && pk) s.procOwner.set(pk, actor.id);
      if (actor.id !== id) upsertEdge(s, actor.id, id, "SPAWNS", e, t);
      recordLaunch(s, id, e);
      break;
    }
    case "process.exit": {
      const pk = e.actor.process_key ?? r.id;
      const n = s.nodes.get(`proc:${pk}`);
      if (n) { n.status = e.operation.exit_code && e.operation.exit_code !== 0 ? "error" : "ended"; n.meta.exit_code = e.operation.exit_code ?? null; n.lastAt = t; }
      if (actor.type === "agent" && actor.meta.root_process === pk) actor.status = "ended";
      break;
    }
    case "file.open": case "file.read": case "file.write": case "file.create": case "file.rename": case "file.delete": {
      const path = r.display || r.id;
      const id = `file:${r.id}`;
      const f = upsertNode(s, id, () => ({ id, type: "file", label: basename(path), sublabel: dirname(path), provider: null }), t);
      const verb: Verb = k === "file.read" ? "READS" : k === "file.open" ? "OPENS" : k === "file.write" || k === "file.create" ? "WRITES" : "MODIFIES";
      if (verb === "WRITES" || verb === "MODIFIES") {
        f.meta.writes = Number(f.meta.writes ?? 0) + 1;
        if (k === "file.delete") f.status = "ended";
        recordMutation(s, id, actor.id, verb, e);
        if (actor.type === "unattributed" && e.source === "fallback.fs" && e.evidence.classification === "os-observed") {
          putCorrelation(s, s.watchers, e.event_id, e, s.pendingLinks);
          applyWatcherLink(s, e.event_id);
        }
      } else {
        f.meta.reads = Number(f.meta.reads ?? 0) + 1;
        upsertEdge(s, actor.id, id, verb, e, t);
      }
      if (e.operation.lines_added != null) f.meta.lines_added = Number(f.meta.lines_added ?? 0) + e.operation.lines_added;
      if (e.operation.lines_removed != null) f.meta.lines_removed = Number(f.meta.lines_removed ?? 0) + e.operation.lines_removed;
      break;
    }
    case "network.connect": case "network.close": case "network.bytes": {
      const host = r.display || e.links?.remote_addr || r.id;
      const id = `host:${r.id || host}`;
      const h = upsertNode(s, id, () => ({ id, type: "host", label: host, sublabel: e.links?.remote_port && !new RegExp(`:${e.links.remote_port}\\b`).test(host) ? `:${e.links.remote_port}` : undefined, provider: null }), t);
      const dest = describeDestination(r.display || r.id, e.links?.remote_port);
      if (dest) { h.meta.owner = dest.owner; h.meta.about = dest.about; h.meta.about_basis = dest.basis; }
      if (e.operation.bytes) h.meta.bytes = Number(h.meta.bytes ?? 0) + e.operation.bytes;
      if (k !== "network.close") upsertEdge(s, actor.id, id, "CONNECTS_TO", e, t);
      break;
    }
    case "tool.start": case "tool.end": case "tool.error": {
      if (r.id.startsWith("bot:")) { // a message to another bot
        const to = `agent:${r.id}`;
        if (to === actor.id) break;
        const target = e.links?.bot_target;
        const n = upsertNode(s, to, () => ({ id: to, type: "agent", label: r.display, sessionId: r.id, provider: null, status: "idle" }), t);
        if (target?.look || !n.look) n.look = botLook(r.id.slice(4), target?.look);
        if (target?.provider && target.provider !== "unknown") n.provider = target.provider;
        if (target?.model) n.model = target.model;
        upsertEdge(s, actor.id, to, "CALLS", e, t);
        break;
      }
      const name = r.display || r.id || "tool";
      const id = `tool:${actor.id}:${r.id || name}`;
      const n = upsertNode(s, id, () => ({ id, type: "tool", label: name, provider: actor.provider }), t);
      if (k === "tool.start") { n.status = "running"; actor.meta.current_tool = name; }
      if (k === "tool.end") { n.status = "ended"; if (actor.meta.current_tool === name) actor.meta.current_tool = null; }
      if (k === "tool.error") { n.status = "error"; n.meta.errors = Number(n.meta.errors ?? 0) + 1; if (actor.meta.current_tool === name) actor.meta.current_tool = null; }
      if (e.operation.detail) n.meta.last_detail = e.operation.detail;
      upsertEdge(s, actor.id, id, "CALLS", e, t);
      break;
    }
    case "plan.reported": case "artifact.reported": case "context.reported": {
      const id = `artifact:${actor.id}:${r.id || k}`;
      upsertNode(s, id, () => ({ id, type: "artifact", label: r.display || (k === "plan.reported" ? "Plan" : "Artifact"), provider: actor.provider }), t);
      if (k === "plan.reported") actor.meta.plan = e.operation.detail ?? r.display;
      upsertEdge(s, actor.id, id, k === "plan.reported" ? "REPORTS_PLAN" : k === "context.reported" ? "TOUCHES" : "PRODUCES", e, t);
      break;
    }
    case "search.reported": case "web.visit.reported": {
      const id = `web:${r.id || r.display}`;
      const n = upsertNode(s, id, () => ({ id, type: "web", label: r.display, provider: null }), t);
      if (k === "search.reported") n.meta.role = "search";
      else describePage(n, e, "opened");
      upsertEdge(s, actor.id, id, k === "search.reported" ? "SEARCHES" : "VISITS", e, t);
      break;
    }
    case "web.result.reported": {
      actor.count--; // the search is the activity; its results are details of it
      const query = e.links?.query;
      const id = `web:${r.id}`;
      const page = upsertNode(s, id, () => ({ id, type: "web", label: r.display, provider: null }), t);
      describePage(page, e, "result");
      if (query) {
        const from = `web:${query}`;
        // the search event can sort after its results when timestamps tie
        if (!s.nodes.has(from)) s.nodes.set(from, { id: from, type: "web", label: query, provider: null, firstAt: t, lastAt: t, count: 0, meta: { role: "search" } });
        upsertEdge(s, from, id, "RETURNED", e, t);
      }
      break;
    }
    case "git.status": case "git.diff_summary": {
      const id = `repo:${r.id}`;
      const n = upsertNode(s, id, () => ({ id, type: "repo", label: r.display, provider: null }), t);
      if (e.operation.lines_added != null) n.meta.lines_added = e.operation.lines_added;
      if (e.operation.lines_removed != null) n.meta.lines_removed = e.operation.lines_removed;
      if (e.operation.detail) n.meta.summary = e.operation.detail;
      if (actor.type === "agent") upsertEdge(s, actor.id, id, "OBSERVED_IN", e, t);
      break;
    }
    case "usage.reported":
      if (e.operation.detail) actor.meta.usage = e.operation.detail;
      break;
    case "resource.sample": {
      const pk = e.actor.process_key;
      const target = pk && s.nodes.get(`proc:${pk}`) ? s.nodes.get(`proc:${pk}`)! : actor;
      if (e.operation.cpu_pct != null) target.meta.cpu_pct = e.operation.cpu_pct;
      if (e.operation.working_set != null) target.meta.working_set = e.operation.working_set;
      actor.count--; // resource samples are not agent activity
      target.meta.sampled_at = t;
      break;
    }
  }
  return true;
}

export function trackWrite(s: Pick<GraphState, "writers" | "conflicts">, fileId: string, label: string, agentId: string, t: number) {
  let w = s.writers.get(fileId);
  if (!w) { w = new Map(); s.writers.set(fileId, w); }
  w.set(agentId, t);
  const recent = [...w].filter(([, at]) => t - at <= CONFLICT_WINDOW_MS).map(([a]) => a);
  if (recent.length > 1) {
    const agents = recent.sort();
    const existing = s.conflicts.find((c) => c.fileId === fileId && c.agents.join() === agents.join() && t - c.at <= CONFLICT_WINDOW_MS);
    if (existing) existing.at = t;
    else s.conflicts.push({ fileId, label, agents, at: t, windowMs: CONFLICT_WINDOW_MS });
  }
}

export function reduce(events: XEvent[], upTo?: number): GraphState {
  const s = emptyState();
  const sorted = [...events].sort(compareEvents);
  for (const e of sorted) {
    if (upTo != null && ts(e) > upTo) break;
    applyEvent(s, e);
  }
  return s;
}

// ---------------------------------------------------------------- timeline with checkpoints

/** Holds an ordered event log and periodic checkpoints for O(checkpoint + delta) seeking. */
export class Timeline {
  events: XEvent[] = [];
  private checkpoints: { index: number; state: GraphState }[] = [];
  private live: GraphState = emptyState();
  private ids = new Set<string>();
  constructor(public checkpointEvery = 400) {}

  /** Insert events (may be out of order). Returns number accepted. */
  add(batch: XEvent[]): number {
    let added = 0;
    let outOfOrder = false;
    const fresh = new Set<string>();
    for (const e of batch) {
      if (this.ids.has(e.source_event_id)) continue;
      this.ids.add(e.source_event_id);
      fresh.add(e.source_event_id);
      const prev = this.events[this.events.length - 1];
      if (prev && compareEvents(e, prev) < 0) outOfOrder = true;
      this.events.push(e);
      added++;
    }
    if (outOfOrder) {
      this.events.sort(compareEvents);
      // Rebuild only from the last checkpoint before the earliest newly inserted event (not from scratch).
      let first = this.events.findIndex((e) => fresh.has(e.source_event_id));
      if (first < 0) first = 0;
      this.rebuildFrom(first);
    } else {
      for (let i = this.events.length - added; i < this.events.length; i++) this.step(i);
    }
    return added;
  }

  private rebuildFrom(firstChanged: number) {
    this.checkpoints = this.checkpoints.filter((c) => c.index < firstChanged);
    const base = this.checkpoints[this.checkpoints.length - 1];
    this.live = base ? cloneState(base.state) : emptyState();
    for (let i = base ? base.index + 1 : 0; i < this.events.length; i++) this.step(i);
  }

  private step(i: number) {
    applyEvent(this.live, this.events[i]);
    if ((i + 1) % this.checkpointEvery === 0) this.checkpoints.push({ index: i, state: checkpointClone(this.live) });
  }

  get current(): GraphState { return this.live; }
  get start(): number { return this.events.length ? ts(this.events[0]) : 0; }
  get end(): number { return this.events.length ? ts(this.events[this.events.length - 1]) : 0; }

  /** Index of the last event at or before t, or -1. */
  indexAt(t: number): number {
    let lo = 0, hi = this.events.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ts(this.events[mid]) <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return idx;
  }

  private prefix: { count: number; total: number; events: XEvent[] } | null = null;
  /** Events at or before t. Returns the same array until the answer changes, so views can skip needless work. */
  upTo(t: number): XEvent[] {
    const count = this.indexAt(t) + 1;
    if (this.prefix?.count !== count || this.prefix.total !== this.events.length) this.prefix = { count, total: this.events.length, events: this.events.slice(0, count) };
    return this.prefix.events;
  }

  /** Graph as recorded up to and including time t (deterministic). */
  stateAt(t: number): GraphState {
    if (t >= this.end) return this.live;
    const idx = this.indexAt(t);
    let base: GraphState = emptyState();
    let from = 0;
    for (let c = this.checkpoints.length - 1; c >= 0; c--) {
      if (this.checkpoints[c].index <= idx) { base = cloneState(this.checkpoints[c].state); from = this.checkpoints[c].index + 1; break; }
    }
    for (let i = from; i <= idx; i++) applyEvent(base, this.events[i]);
    return base;
  }

  eventsBetween(a: number, b: number): XEvent[] {
    return this.events.filter((e) => { const x = ts(e); return x > a && x <= b; });
  }
}

// ---------------------------------------------------------------- projection + layout

export interface Filters {
  providers?: Set<string>; // agent node ids hidden if provider not in set; "unattributed" key for unattributed
  hiddenTypes?: Set<NodeType>;
  minConfidence?: Confidence;
  search?: string;
  maxNodes?: number;
  collapseThreshold?: number; // files per directory before collapsing
  expanded?: Set<string>; // ids of groups that are open
  simple?: boolean; // one node for each folder, owner of addresses, and kind of thing an agent used
}

export interface LaidNode extends GNode { x: number; y: number; r: number; column: number; collapsed?: boolean }
export interface Projection {
  nodes: LaidNode[]; edges: GEdge[]; hidden: number; width: number; height: number;
  /** on the simple map: which things a group stands for, and which line stands for a relation */
  groups?: Map<string, string[]>; lineOf?: Map<string, string>;
}

const COLUMN: Record<NodeType, number> = {
  agent: 0, unattributed: 0, process: 1, tool: 1, artifact: 1, file: 2, directory: 2, repo: 2, host: 3, web: 3,
};

const CONF_RANK: Record<Confidence, number> = { exact: 0, probable: 1, ambiguous: 2, unknown: 3 };

/** Filter, collapse and lay out deterministically: same state + filters -> same positions. */
/** The group that a node belongs to on the simple map, or null when it stands alone. */
function simpleGroup(n: GNode, owner: string): string | null {
  if (n.type === "process" || n.type === "tool") return `many:${n.type}:${owner}`;
  if (n.type === "host") return `many:host:${String(n.meta.owner ?? "") || "other"}`;
  if (n.type === "web" && n.meta.role !== "search") return `many:web:${owner}`;
  if (n.type === "file") return `many:file:${n.sublabel ?? ""}`;
  return null;
}
const MANY: Record<string, [string, string]> = { process: ["program", "programs"], tool: ["tool", "tools"], host: ["address", "addresses"], web: ["page", "pages"], file: ["file", "files"] };
/** What a line stands for when several are drawn as one: the strongest action wins. */
const VERB_RANK = ["DELETES", "MODIFIES", "WRITES", "SPAWNS", "CALLS", "CONNECTS_TO", "SEARCHES", "VISITS", "OPENS", "READS"];
const verbRank = (v: string) => { const i = VERB_RANK.indexOf(v); return i < 0 ? VERB_RANK.length : i; };

/**
 * The simple map: one node for the files of a folder, for an agent's programs, tools and pages, and for the addresses of
 * one owner, and one line between two nodes. A group opens when its id is in `expanded`. Runs in one pass over the lists.
 */
function simplify(nodes: GNode[], edges: GEdge[], expanded?: Set<string>): { nodes: GNode[]; edges: GEdge[]; groups: Map<string, string[]>; lineOf: Map<string, string> } {
  const source = new Map<string, string>();
  for (const e of edges) if (!source.has(e.to)) source.set(e.to, e.from);
  const groups = new Map<string, GNode[]>();
  for (const n of nodes) {
    const k = simpleGroup(n, source.get(n.id) ?? "none");
    if (!k || expanded?.has(k)) continue;
    const g = groups.get(k);
    if (g) g.push(n); else groups.set(k, [n]);
  }
  const into = new Map<string, string>(), made: GNode[] = [];
  for (const [k, list] of groups) {
    if (list.length < 2) continue;
    let firstAt = Infinity, lastAt = -Infinity, count = 0, running = 0, failed = 0, many = 0, writes = 0;
    for (const n of list) {
      firstAt = Math.min(firstAt, n.firstAt); lastAt = Math.max(lastAt, n.lastAt); count += n.count; many += n.children ?? 1; writes += Number(n.meta.writes ?? 0);
      if (n.status === "running") running++; else if (n.status === "error") failed++;
      into.set(n.id, k);
    }
    const type = list[0].type, [one, more] = MANY[type], folder = list[0].sublabel ?? "", owner = String(list[0].meta.owner ?? "");
    const what = `${many} ${many === 1 ? one : more}`;
    made.push({
      id: k, type: type === "file" ? "directory" : type, provider: list[0].provider, firstAt, lastAt, count, children: many,
      label: type === "file" ? `${folder.split("/").pop() || folder || ""}/` : type === "host" && owner ? owner : what,
      sublabel: type === "file" ? folder : type === "host" && owner ? what : [...new Set(list.map((n) => n.label.replace(/ ×\d+$/, "")))].slice(0, 3).join(", "),
      status: running ? "running" : failed ? "error" : list[0].status,
      meta: { group: many, failed, writes, ...(owner ? { about: "" } : {}) },
    });
  }
  const lines = new Map<string, GEdge>(), lineOf = new Map<string, string>();
  for (const e of edges) {
    const from = into.get(e.from) ?? e.from, to = into.get(e.to) ?? e.to;
    if (from === to) continue;
    const id = `${from}|${to}`, m = lines.get(id);
    lineOf.set(e.id, id);
    if (!m) { lines.set(id, { ...e, id, from, to, evidence: e.evidence }); continue; }
    m.count += e.count; m.firstAt = Math.min(m.firstAt, e.firstAt);
    if (e.lastAt >= m.lastAt) { m.lastAt = e.lastAt; m.lastStatus = e.lastStatus; }
    if (verbRank(e.verb) < verbRank(m.verb)) m.verb = e.verb;
    if (CONF_RANK[e.confidence] > CONF_RANK[m.confidence]) m.confidence = e.confidence;
    if (m.evidence.length < MAX_EVIDENCE) m.evidence = m.evidence.concat(e.evidence).slice(-MAX_EVIDENCE);
  }
  return { nodes: into.size ? nodes.filter((n) => !into.has(n.id)).concat(made) : nodes, edges: [...lines.values()], groups: new Map(made.map((n) => [n.id, groups.get(n.id)!.map((x) => x.id)])), lineOf };
}

export function project(s: GraphState, f: Filters = {}): Projection {
  const max = f.maxNodes ?? 400;
  const collapseAt = f.simple ? Infinity : f.collapseThreshold ?? 12;
  const q = f.search?.trim().toLowerCase();
  const actorsVisible = (id: string, n: GNode) => {
    if (!f.providers) return true;
    if (n.type === "unattributed") return f.providers.has("unattributed");
    return f.providers.has(id);
  };
  let edges = [...s.edges.values()].filter((e) => {
    if (f.minConfidence && CONF_RANK[e.confidence] > CONF_RANK[f.minConfidence]) return false;
    const from = s.nodes.get(e.from);
    if (from && (from.type === "agent" || from.type === "unattributed") && !actorsVisible(from.id, from)) return false;
    return true;
  });
  // results of a search disappear together with the search when its agent is filtered out
  const reached = new Set(edges.filter((e) => e.verb !== "RETURNED").map((e) => e.to));
  edges = edges.filter((e) => e.verb !== "RETURNED" || reached.has(e.from));
  const used = new Set<string>();
  for (const e of edges) { used.add(e.from); used.add(e.to); }
  let nodes = [...s.nodes.values()].filter((n) => {
    if (f.hiddenTypes?.has(n.type)) return false;
    if (n.type === "agent" || n.type === "unattributed") return actorsVisible(n.id, n);
    return used.has(n.id);
  });

  // collapse large directories
  const byDir = new Map<string, GNode[]>();
  for (const n of nodes) if (n.type === "file") {
    const d = n.sublabel ?? "";
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d)!.push(n);
  }
  const remap = new Map<string, string>();
  const dirNodes: GNode[] = [];
  for (const [dir, files] of byDir) {
    const did = `dir:${dir}`;
    if (files.length > collapseAt && !f.expanded?.has(did)) {
      const firstAt = Math.min(...files.map((x) => x.firstAt));
      const lastAt = Math.max(...files.map((x) => x.lastAt));
      dirNodes.push({ id: did, type: "directory", label: (dir.split("/").pop() || dir || "/") + "/", sublabel: dir, provider: null, firstAt, lastAt, count: files.reduce((a, b) => a + b.count, 0), meta: { files: files.length }, children: files.length });
      for (const x of files) remap.set(x.id, did);
    }
  }
  if (remap.size) {
    nodes = nodes.filter((n) => !remap.has(n.id)).concat(dirNodes);
    const merged = new Map<string, GEdge>();
    for (const e of edges) {
      const to = remap.get(e.to) ?? e.to;
      const from = remap.get(e.from) ?? e.from;
      const id = `${from}|${e.verb}|${to}`;
      const m = merged.get(id);
      if (!m) merged.set(id, { ...e, id, from, to, evidence: [...e.evidence] });
      else { m.count += e.count; m.firstAt = Math.min(m.firstAt, e.firstAt); m.lastAt = Math.max(m.lastAt, e.lastAt); m.evidence = m.evidence.concat(e.evidence).slice(-MAX_EVIDENCE); if (CONF_RANK[e.confidence] > CONF_RANK[m.confidence]) m.confidence = e.confidence; }
    }
    edges = [...merged.values()];
  }

  // collapse repeated processes of the same image spawned by the same actor (e.g. 48× powershell.exe)
  const procGroups = new Map<string, GNode[]>();
  const spawnedBy = new Map<string, string>();
  for (const e of edges) if (e.verb === "SPAWNS" && !spawnedBy.has(e.to)) spawnedBy.set(e.to, e.from);
  for (const n of nodes) if (n.type === "process") {
    const parent = spawnedBy.get(n.id) ?? "none";
    const k = `procs:${parent}:${n.label.toLowerCase()}`;
    if (!procGroups.has(k)) procGroups.set(k, []);
    procGroups.get(k)!.push(n);
  }
  const premap = new Map<string, string>();
  const groupNodes: GNode[] = [];
  // pages a search returned but no agent opened are folded into one "N results" node
  const direct = new Set(edges.filter((e) => e.verb !== "RETURNED").map((e) => e.to));
  const resultGroups = new Map<string, GNode[]>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const grouped = new Set<string>();
  for (const e of edges) {
    const page = byId.get(e.to);
    if (e.verb !== "RETURNED" || !page || direct.has(page.id)) continue;
    const k = `results:${e.from}`;
    if (!resultGroups.has(k)) resultGroups.set(k, []);
    if (!grouped.has(page.id)) { grouped.add(page.id); resultGroups.get(k)!.push(page); }
  }
  for (const [k, pages] of resultGroups) {
    if (pages.length <= 1 || f.expanded?.has(k)) continue;
    groupNodes.push({ id: k, type: "web", label: `${pages.length} search results`, sublabel: "returned, not opened", provider: null, firstAt: Math.min(...pages.map((p) => p.firstAt)), lastAt: Math.max(...pages.map((p) => p.lastAt)), count: pages.length, meta: { role: "results", about: pages.slice(0, 3).map((p) => p.label).join(" · ") }, children: pages.length });
    for (const p of pages) premap.set(p.id, k);
  }
  for (const [k, ps] of procGroups) {
    if (ps.length <= 3 || f.expanded?.has(k)) continue;
    const running = ps.filter((p) => p.status === "running").length;
    const errors = ps.filter((p) => p.status === "error").length;
    groupNodes.push({ id: k, type: "process", label: `${ps[0].label} ×${ps.length}`, sublabel: `${running} running${errors ? ` · ${errors} failed` : ""}`, provider: ps[0].provider, firstAt: Math.min(...ps.map((p) => p.firstAt)), lastAt: Math.max(...ps.map((p) => p.lastAt)), count: ps.reduce((a, b) => a + b.count, 0), status: running ? "running" : errors ? "error" : "ended", meta: { processes: ps.length, running, failed: errors }, children: ps.length });
    for (const p of ps) premap.set(p.id, k);
  }
  const drawn = edges; // before repeated programs and results are folded
  if (premap.size) {
    nodes = nodes.filter((n) => !premap.has(n.id)).concat(groupNodes);
    const merged = new Map<string, GEdge>();
    for (const e of edges) {
      const from = premap.get(e.from) ?? e.from, to = premap.get(e.to) ?? e.to;
      const id = `${from}|${e.verb}|${to}`;
      const m = merged.get(id);
      if (!m) merged.set(id, { ...e, id, from, to, evidence: [...e.evidence] });
      else { m.count += e.count; m.firstAt = Math.min(m.firstAt, e.firstAt); m.lastAt = Math.max(m.lastAt, e.lastAt); m.evidence = m.evidence.concat(e.evidence).slice(-MAX_EVIDENCE); if (CONF_RANK[e.confidence] > CONF_RANK[m.confidence]) m.confidence = e.confidence; }
    }
    edges = [...merged.values()];
  }

  const simple = f.simple ? simplify(nodes, edges, f.expanded) : null;
  if (simple) {
    ({ nodes, edges } = simple);
    if (premap.size) {
      // a group names the real nodes, and a line is found by the real edge, also when these were folded before
      const inside = new Map<string, string[]>();
      for (const [id, k] of premap) { const l = inside.get(k); if (l) l.push(id); else inside.set(k, [id]); }
      for (const [k, ids] of simple.groups) simple.groups.set(k, ids.flatMap((id) => inside.get(id) ?? [id]));
      for (const [k, ids] of inside) if (!simple.groups.has(k)) simple.groups.set(k, ids);
      for (const e of drawn) {
        const line = simple.lineOf.get(`${premap.get(e.from) ?? e.from}|${e.verb}|${premap.get(e.to) ?? e.to}`);
        if (line) simple.lineOf.set(e.id, line);
      }
    }
  }

  if (q) {
    const match = new Set(nodes.filter((n) => n.label.toLowerCase().includes(q) || (n.sublabel ?? "").toLowerCase().includes(q)).map((n) => n.id));
    for (const e of edges) { if (match.has(e.to)) match.add(e.from); }
    nodes = nodes.filter((n) => match.has(n.id) || n.type === "agent");
  }

  let hidden = 0;
  if (nodes.length > max) {
    const keep = nodes.filter((n) => n.type === "agent" || n.type === "unattributed");
    const rest = nodes.filter((n) => n.type !== "agent" && n.type !== "unattributed").sort((a, b) => b.lastAt - a.lastAt || b.count - a.count || (a.id < b.id ? -1 : 1));
    hidden = nodes.length - max;
    nodes = keep.concat(rest.slice(0, max - keep.length));
  }
  const ids = new Set(nodes.map((n) => n.id));
  edges = edges.filter((e) => ids.has(e.from) && ids.has(e.to));

  // layered layout
  const cols: GNode[][] = [[], [], [], []];
  for (const n of nodes) cols[n.meta.role === "search" ? 2 : COLUMN[n.type]].push(n);
  const orderKey = (n: GNode) => `${n.type === "unattributed" ? "z" : "a"}|${n.sublabel ?? ""}|${n.label}|${n.id}`;
  // Column 0 sorted by provider/session; others by barycenter of parents for readable flow
  cols[0].sort((a, b) => (orderKey(a) < orderKey(b) ? -1 : 1));
  const pos = new Map<string, number>();
  cols[0].forEach((n, i) => pos.set(n.id, i / Math.max(1, cols[0].length - 1 || 1)));
  const parents = new Map<string, string[]>();
  for (const e of edges) { if (!parents.has(e.to)) parents.set(e.to, []); parents.get(e.to)!.push(e.from); }
  for (let c = 1; c < 4; c++) {
    const bary = (n: GNode) => {
      const ps = (parents.get(n.id) ?? []).map((p) => pos.get(p)).filter((x): x is number => x != null);
      return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0.5;
    };
    const scored = cols[c].map((n) => ({ n, b: bary(n), k: orderKey(n) }));
    scored.sort((a, b) => a.b - b.b || (a.k < b.k ? -1 : 1));
    cols[c] = scored.map((x) => x.n);
    cols[c].forEach((n, i) => pos.set(n.id, cols[c].length > 1 ? i / (cols[c].length - 1) : 0.5));
  }
  const colX = [0, 340, 700, 1060];
  const rowH = [120, 44, 34, 40];
  const maxRows = Math.max(...cols.map((c, i) => c.length * rowH[i]));
  const height = Math.max(520, maxRows + 120);
  const laid: LaidNode[] = [];
  cols.forEach((col, ci) => {
    const span = col.length * rowH[ci];
    const top = (height - span) / 2 + rowH[ci] / 2;
    col.forEach((n, i) => {
      const r = n.type === "agent" || n.type === "unattributed" ? 26 : n.type === "directory" ? 13 : n.type === "process" || n.type === "tool" ? 9 : 7;
      laid.push({ ...n, x: colX[ci], y: top + i * rowH[ci], r, column: ci, collapsed: n.type === "directory" });
    });
  });
  return { nodes: laid, edges, hidden, width: 1160, height, ...(simple ? { groups: simple.groups, lineOf: simple.lineOf } : {}) };
}

// ---------------------------------------------------------------- lanes & comparison

export interface LaneSegment { start: number; end: number; kind: string; eventId: string; status: string }
export interface Lane { look?: BotLook; id: string; label: string; provider: Provider | null; segments: LaneSegment[]; parent?: string }

export function buildLanes(events: XEvent[], upTo = Infinity): Lane[] {
  const lanes = new Map<string, Lane>();
  const procOwner = new Map<string, string>();
  for (const e of [...events].sort(compareEvents)) {
    const t = ts(e);
    if (t > upTo) break;
    if (e.kind === "resource.sample" || e.kind !== "capture.gap" && isOwnNote(e)) continue;
    const sid = e.actor.session_id;
    const bot = sid?.startsWith("bot:");
    let id = bot ? `agent:${e.actor.session_id}` : e.actor.provider && e.actor.provider !== "unknown" ? `agent:${e.actor.provider}:${e.actor.session_id ?? e.actor.process_key ?? "default"}` : "unattributed";
    if (id === "unattributed" && e.actor.process_key && procOwner.has(e.actor.process_key)) id = procOwner.get(e.actor.process_key)!;
    if (e.kind === "process.start" && id !== "unattributed" && e.actor.process_key) procOwner.set(e.actor.process_key, id);
    if (e.kind === "capture.gap") id = "__gaps";
    let lane = lanes.get(id);
    if (!lane) {
      lane = { id, label: id === "unattributed" ? "Unknown" : id === "__gaps" ? "Not recorded" : bot ? e.links?.bot_name || "Bot" : `${providerLabel(e.actor.provider)}${sid?.startsWith("os:") ? " · OS" : sid?.startsWith("browser:") ? " · browser" : sid ? " · " + sid.slice(0, 6) : ""}`, provider: e.actor.provider, segments: [] };
      lanes.set(id, lane);
    }
    if (sid?.startsWith("bot:")) {
      if (e.links?.bot_look || !lane.look) lane.look = botLook(sid.slice(4), e.links?.bot_look);
      lane.label = e.links?.bot_name || lane.label;
      if (e.actor.provider && e.actor.provider !== "unknown") lane.provider = e.actor.provider;
    }
    lane.segments.push({ start: t, end: t + (e.operation.duration_ms ?? 0), kind: e.kind, eventId: e.event_id, status: e.operation.status });
  }
  return [...lanes.values()].sort((a, b) => (a.id === "__gaps" ? 1 : b.id === "__gaps" ? -1 : a.id === "unattributed" ? 1 : b.id === "unattributed" ? -1 : a.label < b.label ? -1 : 1));
}

export interface SessionStats {
  id: string; label: string; elapsedMs: number; events: number; reads: number; writes: number; commands: number;
  toolErrors: number; hosts: number; files: string[]; linesAdded: number; linesRemoved: number; /** false when no write reported line counts: 0 then means unknown, not zero */ linesKnown: boolean;
}

export function sessionStats(s: GraphState): SessionStats[] {
  const out: SessionStats[] = [];
  for (const n of s.nodes.values()) {
    if (n.type !== "agent" && n.type !== "unattributed") continue;
    const st: SessionStats = { id: n.id, label: n.label + (n.sessionId?.startsWith("os:") ? " · OS" : n.sessionId?.startsWith("browser:") ? " · browser" : n.sessionId?.startsWith("bot:") ? " · bot" : n.sessionId ? ` · ${n.sessionId.slice(0, 6)}` : ""), elapsedMs: n.lastAt - n.firstAt, events: n.count, reads: 0, writes: 0, commands: 0, toolErrors: 0, hosts: 0, files: [], linesAdded: 0, linesRemoved: 0, linesKnown: false };
    const files = new Set<string>();
    for (const e of s.edges.values()) {
      if (e.from !== n.id) continue;
      if (e.verb === "READS" || e.verb === "OPENS") { st.reads += e.count; files.add(e.to); }
      if (e.verb === "WRITES" || e.verb === "MODIFIES") { st.writes += e.count; files.add(e.to); st.linesAdded += e.linesAdded ?? 0; st.linesRemoved += e.linesRemoved ?? 0; if (e.linesAdded != null || e.linesRemoved != null) st.linesKnown = true; }
      if (e.verb === "SPAWNS" || e.verb === "CALLS") st.commands += e.count;
      if (e.verb === "CONNECTS_TO") st.hosts++;
      const target = s.nodes.get(e.to);
      if (target?.type === "tool") st.toolErrors += Number(target.meta.errors ?? 0);
    }
    st.files = [...files].map((f) => s.nodes.get(f)?.label ?? f).sort();
    out.push(st);
  }
  return out.sort((a, b) => (a.label < b.label ? -1 : 1));
}

export interface GraphDiff { addedNodes: string[]; removedNodes: string[]; addedEdges: string[]; removedEdges: string[]; changedEdges: { id: string; before: number; after: number }[] }

/** Compare two graph states (sessions, timestamps or versions). */
export function diffStates(a: GraphState, b: GraphState): GraphDiff {
  const addedNodes = [...b.nodes.keys()].filter((k) => !a.nodes.has(k)).sort();
  const removedNodes = [...a.nodes.keys()].filter((k) => !b.nodes.has(k)).sort();
  const addedEdges = [...b.edges.keys()].filter((k) => !a.edges.has(k)).sort();
  const removedEdges = [...a.edges.keys()].filter((k) => !b.edges.has(k)).sort();
  const changedEdges = [...b.edges.values()].filter((e) => a.edges.has(e.id) && a.edges.get(e.id)!.count !== e.count).map((e) => ({ id: e.id, before: a.edges.get(e.id)!.count, after: e.count }));
  return { addedNodes, removedNodes, addedEdges, removedEdges, changedEdges };
}

/** Stable fingerprint of a state for determinism tests. */
export function fingerprint(s: GraphState): string {
  const n = [...s.nodes.values()].map((x) => `${x.id}:${x.count}:${x.status ?? ""}`).sort().join(",");
  const e = [...s.edges.values()].map((x) => `${x.id}:${x.count}:${x.confidence}`).sort().join(",");
  return `${s.eventCount}|${n}|${e}|${s.conflicts.length}|${s.gaps.length}`;
}
