import { BotPicture } from "./BotPicture";
import { useMemo } from "react";
import { api } from "../lib/api";
import { SYSTEM } from "../lib/os";
import { Icon, ProviderIcon } from "./Icon";
import { nodeIcon } from "../lib/iconKey";
import { FileActions, nodePath } from "./FileActions";
import type { XEvent } from "@xray/schema";
import { agentNodeId, providerLabel, ts, type GraphState, type GNode, type GEdge, type Projection } from "@xray/graph";
import { agentColor, nodeColor } from "../lib/colors";
import type { Recording } from "../lib/usePane";

export type Selection = { kind: "node" | "edge" | "event"; id: string } | null;

const t = (ms: number | string) => {
  const d = new Date(typeof ms === "string" ? Date.parse(ms) : ms);
  return d.toLocaleTimeString([], { hour12: false }) + "." + String(d.getMilliseconds()).padStart(3, "0");
};
const bytes = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(2) + " GB" : n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : n > 1e3 ? (n / 1e3).toFixed(1) + " KB" : n + " B");

/** Event kinds in plain words. Unlisted kinds show their own name. */
const DID: Record<string, string> = {
  "file.read": "read", "file.write": "changed", "file.create": "created", "file.delete": "deleted", "file.rename": "renamed",
  "process.start": "started", "process.exit": "closed", "network.connect": "connected", "network.close": "disconnected",
  "tool.start": "using", "tool.end": "used", "tool.error": "failed", "search.reported": "searched", "web.visit.reported": "opened", "web.result.reported": "found",
  "plan.reported": "plan", "capture.gap": "gap", "session.start": "began", "session.end": "ended",
};
const LINK: Record<string, [string, string]> = {
  READS: ["read", "read by"], WRITES: ["changed", "changed by"], SPAWNS: ["started", "started by"], CONNECTS_TO: ["connected to", "connection from"],
  CALLS: ["used", "used by"], SEARCHES: ["searched", "searched by"], VISITS: ["opened", "opened by"], OPENS: ["opened", "opened by"], MODIFIES: ["changed", "changed by"], TOUCHES: ["touched", "touched by"], PRODUCES: ["made", "made by"], REPORTS_PLAN: ["planned", "planned by"], OBSERVED_IN: ["seen in", "seen with"], RETURNED: ["found", "found by"],
};
const KNOWN: Record<string, string> = { "provider-reported": "Told by the agent", "os-observed": `Seen by ${SYSTEM}`, "browser-observed": "Seen in the browser", inferred: "Worked out", fixture: "Made up" };

function Conf({ c }: { c: string }) {
  return <span className={"conf " + c} title={`attribution confidence: ${c}`}><i />{c}</span>;
}

function Cls({ c }: { c: string }) {
  const cls = c === "provider-reported" ? "ok" : c === "os-observed" || c === "browser-observed" ? "live" : c === "fixture" ? "demo" : "limited";
  return <span className={"badge " + cls}>{c}</span>;
}

/** Which graph node(s) an event touched — mirrors the reducer's mapping. */
export function eventTouches(e: XEvent, s: GraphState): string[] {
  const a = agentNodeId(e, s);
  const r = e.resource;
  const out = [a];
  if (e.kind.startsWith("file.")) out.push(`file:${r.id}`);
  else if (e.kind.startsWith("network.")) out.push(`host:${r.id || r.display}`);
  else if (e.kind.startsWith("tool.")) out.push(`tool:${a}:${r.id || r.display}`);
  else if (e.kind.startsWith("process.")) out.push(`proc:${e.actor.process_key ?? r.id}`);
  else if (e.kind === "search.reported" || e.kind === "web.visit.reported" || e.kind === "web.result.reported") out.push(`web:${r.id || r.display}`);
  else if (e.kind === "git.status" || e.kind === "git.diff_summary") out.push(`repo:${r.id}`);
  return out;
}

function EventList({ events, onPick, selected }: { events: XEvent[]; onPick: (id: string) => void; selected?: string }) {
  if (!events.length) return <div className="muted">No events up to the playhead.</div>;
  return (
    <div className="ev-list">
      {events.slice(-120).reverse().map((e) => (
        <div key={e.event_id} className={"ev-item " + (selected === e.event_id ? "sel" : "")} onClick={() => onPick(e.event_id)} role="button" tabIndex={0} onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); onPick(e.event_id); } }}>
          <span className="t">{t(e.occurred_at)}</span>
          <span>
            <span className="k" title={e.kind}>{DID[e.kind] ?? e.kind}</span>{" "}
            <span className="d">{e.operation.detail ?? e.resource.display}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

interface Props {
  /** only the bots of the app around X-RAY */
  bots?: boolean;
  sel: Selection;
  setSel: (s: Selection) => void;
  state: GraphState;
  /** what the map shows: its groups and joined lines are not in the state itself */
  proj?: Projection;
  rec: Recording | null;
  playhead: number;
  onJump: (t: number) => void;
  onError?: (m: string) => void;
}

export function Inspector({ bots, sel, setSel, state, proj, rec, playhead, onJump, onError }: Props) {
  const upTo = rec?.tl.upTo(playhead) ?? [];
  const pickEvent = (id: string) => setSel({ kind: "event", id });

  if (sel?.kind === "event") {
    const e = rec?.byId.get(sel.id);
    if (!e) return <Overview bots={bots} state={state} events={upTo} setSel={setSel} />;
    return (
      <div>
        <div className="insp-head">
          <div className="kicker">Event · {e.source}</div>
          <h2>{e.kind}</h2>
          <div className="row" style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
            <Cls c={e.evidence.classification} /> <Conf c={e.evidence.confidence} />
            <button className="btn small ghost" onClick={() => onJump(ts(e))}>Jump to time</button>
          </div>
        </div>
        <div className="insp-sec">
          <h5>What happened</h5>
          <div className="callout">{describe(e)}</div>
        </div>
        <div className="insp-sec">
          <h5>Evidence</h5>
          <dl className="kv">
            <dt>Reason</dt><dd>{e.evidence.reason}</dd>
            <dt>Source</dt><dd>{e.source} {e.source_version}</dd>
            <dt>Occurred</dt><dd>{new Date(e.occurred_at).toISOString()}</dd>
            <dt>Captured</dt><dd>{new Date(e.captured_at).toISOString()} (+{Math.max(0, Date.parse(e.captured_at) - Date.parse(e.occurred_at))} ms)</dd>
            <dt>Event id</dt><dd>{e.event_id}</dd>
          </dl>
        </div>
        <div className="insp-sec">
          <h5>Actor</h5>
          <dl className="kv">
            <dt>Provider</dt><dd>{e.actor.provider ?? "unattributed"}</dd>
            <dt>Session</dt><dd>{e.actor.session_id ?? "—"}</dd>
            <dt>Model</dt><dd>{e.actor.model ?? "not reported"}</dd>
            <dt>Process key</dt><dd>{e.actor.process_key ?? "—"}</dd>
          </dl>
        </div>
        <div className="insp-sec">
          <h5>Operation</h5>
          <dl className="kv">
            <dt>Resource</dt><dd>{e.resource.type} · {e.resource.display || e.resource.id || "—"}</dd>
            <dt>Status</dt><dd>{e.operation.status}</dd>
            {e.operation.detail && <><dt>Detail</dt><dd>{e.operation.detail}</dd></>}
            {e.operation.exit_code != null && <><dt>Exit code</dt><dd>{e.operation.exit_code}</dd></>}
            {e.operation.duration_ms != null && <><dt>Duration</dt><dd>{e.operation.duration_ms} ms</dd></>}
            {e.operation.bytes != null && <><dt>Bytes</dt><dd>{bytes(e.operation.bytes)}</dd></>}
            {(e.operation.lines_added != null || e.operation.lines_removed != null) && <><dt>Lines</dt><dd><span style={{ color: "var(--live)" }}>+{e.operation.lines_added ?? 0}</span> / <span style={{ color: "var(--error)" }}>−{e.operation.lines_removed ?? 0}</span></dd></>}
            {e.operation.cpu_pct != null && <><dt>CPU</dt><dd>{e.operation.cpu_pct}%</dd></>}
            {e.operation.working_set != null && <><dt>Memory</dt><dd>{bytes(e.operation.working_set)}</dd></>}
            {e.links?.pid != null && <><dt>PID</dt><dd>{e.links.pid}{e.links.ppid != null ? ` (parent ${e.links.ppid})` : ""}</dd></>}
            {e.links?.image && <><dt>Image</dt><dd>{e.links.image}</dd></>}
            {e.links?.remote_addr && <><dt>Remote</dt><dd>{e.links.remote_addr}:{e.links.remote_port}</dd></>}
            {e.links?.tool_use_id && <><dt>Tool use</dt><dd>{e.links.tool_use_id}</dd></>}
          </dl>
        </div>
        <div className="insp-sec">
          <h5>Privacy</h5>
          <div className="muted" style={{ fontSize: 12 }}>Redacted · content retained: <b>{String(e.privacy.content_retained)}</b>. Prompts, file contents, model output and reasoning are never recorded.</div>
        </div>
        <details className="insp-sec insp-fold">
          <summary>Raw envelope</summary>
          <pre className="code">{JSON.stringify(e, null, 2)}</pre>
        </details>
      </div>
    );
  }

  if (sel?.kind === "edge") {
    const e = state.edges.get(sel.id) ?? proj?.edges.find((x) => x.id === sel.id) ?? findMergedEdge(state, sel.id);
    if (!e) return <Overview bots={bots} state={state} events={upTo} setSel={setSel} />;
    const shown = (id: string) => state.nodes.get(id) ?? proj?.nodes.find((x) => x.id === id);
    const from = shown(e.from), to = shown(e.to);
    const evs = e.evidence.map((id) => rec?.byId.get(id)).filter((x): x is XEvent => !!x);
    return (
      <div>
        <div className="insp-head">
          <div className="kicker">Relation</div>
          <h2><span style={{ color: from?.type === "agent" ? nodeColor(from) : undefined }}>{from?.label}</span> <span className="mono muted">{e.verb}</span> {to?.label}</h2>
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}><Cls c={e.classification} /> <Conf c={e.confidence} /></div>
          {e.reason && <p>{e.reason}</p>}
        </div>
        <div className="insp-sec">
          <dl className="kv">
            <dt>Occurrences</dt><dd>{e.count}</dd>
            <dt>First</dt><dd>{t(e.firstAt)}</dd>
            <dt>Last</dt><dd>{t(e.lastAt)}</dd>
            <dt>Last status</dt><dd>{e.lastStatus}</dd>
          </dl>
          <p className="muted" style={{ fontSize: 11.5, marginBottom: 0 }}>Confidence shows the weakest evidence observed for this relation — X-RAY never upgrades certainty by aggregation.</p>
        </div>
        <div className="insp-sec"><h5>Evidence events ({evs.length}{e.count > evs.length ? ` of ${e.count}, most recent kept` : ""})</h5><EventList events={evs} onPick={pickEvent} /></div>
      </div>
    );
  }

  if (sel?.kind === "node") {
    const n = state.nodes.get(sel.id);
    if (!n) {
      const group = proj?.groups?.get(sel.id), node = group && proj!.nodes.find((x) => x.id === sel.id);
      if (group && node) return <GroupInfo node={node} members={group.map((id) => state.nodes.get(id)).filter((x): x is GNode => !!x)} setSel={setSel} />;
      if (sel.id.startsWith("dir:")) return <DirInfo id={sel.id} state={state} />;
      if (sel.id.startsWith("procs:")) return <ProcGroupInfo id={sel.id} state={state} />;
      return <Overview bots={bots} state={state} events={upTo} setSel={setSel} />;
    }
    const evs = upTo.filter((e) => eventTouches(e, state).includes(n.id));
    const inE = [...state.edges.values()].filter((e) => e.to === n.id);
    const outE = [...state.edges.values()].filter((e) => e.from === n.id);
    const conflicts = state.conflicts.filter((c) => c.fileId === n.id);
    return (
      <div>
        <div className="insp-head">
          <div className="kicker">{n.look ? <BotPicture node={n} size={32} /> : <Icon name={nodeIcon(n)} size={28} color={n.type === "agent" ? nodeColor(n) : undefined} />} {n.look ? "Bot" : n.type}{n.provider && n.provider !== "unknown" ? " · " + (n.look ? providerLabel(n.provider) : n.provider) : ""}</div>
          <h2 style={{ color: n.type === "agent" ? nodeColor(n) : undefined }}>{n.label}</h2>
          {n.look ? <div className="mono muted">{n.model || "model unknown"}</div> : n.sublabel && <div className="mono muted">{n.sublabel}</div>}
          {n.type === "file" && nodePath(state, n.id) && <FileActions path={nodePath(state, n.id)!} demo={rec?.isDemo} />}
        </div>
        {(n.type === "host" || n.type === "web") && (
          <div className="insp-sec">
            <h5>{n.type === "host" ? "What this is" : n.meta.role === "search" ? "Web search" : "Web page"}</h5>
            {n.type === "host" ? (
              n.meta.about ? <div className="callout"><b>{String(n.meta.owner)}</b>: {String(n.meta.about)}. {n.meta.about_basis === "address range" && <span className="muted">Worked out on this computer from the address, which shows who runs the network, not which page or service was used.</span>}</div>
                : <div className="muted">Unknown owner. X-RAY does not look addresses up online.</div>
            ) : n.meta.role === "search" ? (
              <div className="ev-list">{[...state.edges.values()].filter((e) => e.from === n.id && e.verb === "RETURNED").map((e) => state.nodes.get(e.to)!).filter(Boolean).map((p) => (
                <div key={p.id} className="callout" role="button" tabIndex={0} style={{ marginBottom: 6, cursor: "pointer" }} onClick={() => setSel({ kind: "node", id: p.id })} onKeyDown={(k) => { if (k.key === "Enter") setSel({ kind: "node", id: p.id }); }}>
                  <b>{p.label}</b> {p.meta.role === "opened" && <span className="badge ok">opened</span>}<div className="mono faint" style={{ wordBreak: "break-all" }}>{p.sublabel}</div>{p.meta.about && <div className="muted">{String(p.meta.about)}</div>}
                </div>
              ))}</div>
            ) : (
              <div className="callout">
                <span className={"badge " + (n.meta.role === "opened" ? "ok" : "")}>{n.meta.role === "opened" ? "opened by the agent" : "in search results, not opened"}</span>
                {n.meta.about && <div style={{ marginTop: 6 }}>{String(n.meta.about)}</div>}
                {/^https:\/\//.test(String(n.meta.url)) && <button className="btn small" style={{ marginTop: 8 }} onClick={() => void api.openExternal(String(n.meta.url)).catch((e) => onError?.(String((e as Error)?.message ?? e)))}>Open in browser</button>}
              </div>
            )}
          </div>
        )}
        {conflicts.length > 0 && (
          <div className="insp-sec"><div className="callout warn"><b>Overlapping writes.</b> {conflicts.map((c) => c.agents.map((a) => state.nodes.get(a)?.label ?? a).join(" and ")).join("; ")} wrote this file within {conflicts[0].windowMs / 60000} minutes of each other. This is a time overlap with uncertain ownership — not a confirmed merge conflict.</div></div>
        )}
        {n.type === "agent" && <AgentDetails n={n} />}
        <details className="insp-sec insp-fold" open>
          <summary>Summary</summary>
          <dl className="kv">
            <dt>Status</dt><dd>{n.status ?? "-"}</dd>
            <dt>Events</dt><dd>{n.count}</dd>
            <dt>First seen</dt><dd>{t(n.firstAt)}</dd>
            <dt>Last seen</dt><dd>{t(n.lastAt)}</dd>
            {Object.entries(n.meta).filter(([k, v]) => v != null && !["plan", "sampled_at", "about", "about_basis", "owner", "role", "url"].includes(k)).map(([k, v]) => (
              <Frag key={k} k={k} v={k === "working_set" || k === "bytes" ? bytes(Number(v)) : String(v)} />
            ))}
          </dl>
        </details>
        {(outE.length > 0 || inE.length > 0) && (
          <details className="insp-sec insp-fold">
            <summary>Connected to ({outE.length + inE.length})</summary>
            <div className="ev-list">
              {[...outE, ...inE].sort((a, b) => b.lastAt - a.lastAt).slice(0, 40).map((e) => {
                const other = state.nodes.get(e.from === n.id ? e.to : e.from);
                return (
                  <div key={e.id} className="ev-item" role="button" tabIndex={0} onClick={() => setSel({ kind: "edge", id: e.id })} onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); setSel({ kind: "edge", id: e.id }); } }}>
                    <span className="t">×{e.count}</span>
                    <span><span className="k">{LINK[e.verb]?.[e.from === n.id ? 0 : 1] ?? (e.from === n.id ? `${e.verb} →` : `← ${e.verb}`)}</span> <span className="d">{other?.label}</span></span>
                  </div>
                );
              })}
            </div>
          </details>
        )}
        <details className="insp-sec insp-fold">
          <summary>What happened ({evs.length})</summary>
          <EventList events={evs} onPick={pickEvent} />
        </details>
      </div>
    );
  }

  return <Overview bots={bots} state={state} events={upTo} setSel={setSel} />;
}

function Frag({ k, v }: { k: string; v: string }) {
  return <><dt>{k.replace(/_/g, " ")}</dt><dd>{v}</dd></>;
}

function findMergedEdge(s: GraphState, id: string): GEdge | undefined {
  // collapsed-directory edges are projections; fall back to the first underlying edge with same verb
  const [from, verb] = id.split("|");
  return [...s.edges.values()].find((e) => e.from === from && e.verb === verb);
}

/** What a group of the simple map stands for. */
function GroupInfo({ node, members, setSel }: { node: GNode; members: GNode[]; setSel: (s: Selection) => void }) {
  const list = [...members].sort((a, b) => b.lastAt - a.lastAt);
  return (
    <div>
      <div className="insp-head"><div className="kicker">Group</div><h2>{node.label}</h2><p>{node.sublabel}</p></div>
      <div className="insp-sec">
        <dl className="kv"><dt>Stands for</dt><dd>{node.children}</dd><dt>First</dt><dd>{t(node.firstAt)}</dd><dt>Last</dt><dd>{t(node.lastAt)}</dd></dl>
        <p className="muted" style={{ fontSize: 11.5, marginBottom: 0 }}>Double-click the group on the map to open it there.</p>
      </div>
      <div className="insp-sec"><h5>In this group{list.length > 200 ? `, the latest 200 of ${list.length}` : ""}</h5>
        <div className="ev-list">{list.slice(0, 200).map((n) => <button type="button" key={n.id} className="ev-item" onClick={() => setSel({ kind: "node", id: n.id })}><span className="t">{t(n.lastAt)}</span><span className="d">{n.label}{n.sublabel && n.type !== "file" ? ` · ${n.sublabel}` : ""}</span></button>)}</div>
      </div>
    </div>
  );
}

function DirInfo({ id, state }: { id: string; state: GraphState }) {
  const dir = id.slice(4);
  const files = [...state.nodes.values()].filter((n) => n.type === "file" && n.sublabel === dir);
  return (
    <div>
      <div className="insp-head"><div className="kicker">Folder</div><h2>{dir || "/"}</h2>{nodePath(state, id) && <FileActions path={nodePath(state, id)!} folder />}</div>
      <div className="insp-sec"><p className="muted">{files.length} files observed. Double-click it on the map to unfold.</p>
        <div className="ev-list">{files.sort((a, b) => b.lastAt - a.lastAt).map((f) => <div key={f.id} className="ev-item"><span className="t">{f.count}×</span><span className="d">{f.label}</span></div>)}</div>
      </div>
    </div>
  );
}

function ProcGroupInfo({ id, state }: { id: string; state: GraphState }) {
  const [, parent, image] = id.match(/^procs:(.*):([^:]+)$/) ?? [];
  const procs = [...state.edges.values()].filter((e) => e.from === parent && e.verb === "SPAWNS").map((e) => state.nodes.get(e.to)!).filter((n) => n && n.label.toLowerCase() === image);
  return (
    <div>
      <div className="insp-head"><div className="kicker">Programs</div><h2>{image} ×{procs.length}</h2><div className="mono muted">spawned by {state.nodes.get(parent)?.label ?? parent}</div></div>
      <div className="insp-sec"><p className="muted">Double-click it on the map to unfold.</p>
        <div className="ev-list">{procs.sort((a, b) => b.firstAt - a.firstAt).slice(0, 200).map((p) => <div key={p.id} className="ev-item"><span className="t">{t(p.firstAt)}</span><span className="d">pid {String(p.meta.pid ?? "?")} · {p.status}{p.meta.exit_code != null ? ` (exit ${p.meta.exit_code})` : ""}</span></div>)}</div>
      </div>
    </div>
  );
}

function AgentDetails({ n }: { n: GNode }) {
  return (
    <div className="insp-sec">
      <h5>Session</h5>
      <dl className="kv">
        {!n.look && <><dt>Model</dt><dd>{n.model ?? "not reported by provider"}</dd></>}
        <dt>Session id</dt><dd>{n.sessionId ?? "—"}</dd>
        <dt>Current tool</dt><dd>{(n.meta.current_tool as string) ?? "none observed"}</dd>
        {n.meta.usage && <><dt>Usage</dt><dd>{String(n.meta.usage)}</dd></>}
      </dl>
      {n.meta.plan && <><h5 style={{ marginTop: 12 }}>Reported plan</h5><div className="plan">{String(n.meta.plan)}</div></>}
    </div>
  );
}

function describe(e: XEvent): string {
  const who = e.actor.provider ?? "An unattributed process";
  const what = e.resource.display || e.resource.id;
  const via = e.evidence.classification === "provider-reported" ? "as reported by the provider" : e.evidence.classification === "os-observed" ? "as observed by the operating system" : e.evidence.classification === "browser-observed" ? "as seen by the browser extension in a tab you switched on" : e.evidence.classification === "fixture" ? "in synthetic demo data" : "inferred by correlation";
  switch (e.kind) {
    case "file.read": return `${who} read ${what}, ${via}.`;
    case "file.write": return `${who} wrote ${what}, ${via}.`;
    case "file.create": return `${who} created ${what}, ${via}.`;
    case "file.delete": return `${who} deleted ${what}, ${via}.`;
    case "file.rename": return `${what} was renamed, ${via}.`;
    case "process.start": return `${who} started process ${what}, ${via}.`;
    case "process.exit": return `Process ${what} exited${e.operation.exit_code != null ? ` with code ${e.operation.exit_code}` : ""}, ${via}.`;
    case "network.connect": return `${who} had a TCP connection to ${what}, ${via}. This shows a connection only — not what was sent, searched or downloaded.`;
    case "tool.start": return `${who} started tool ${what}${e.operation.detail ? `: ${e.operation.detail}` : ""}.`;
    case "tool.end": return `${who} finished tool ${what}${e.operation.detail ? `: ${e.operation.detail}` : ""}.`;
    case "tool.error": return `Tool ${what} failed${e.operation.detail ? `: ${e.operation.detail}` : ""}.`;
    case "plan.reported": return `${who} exposed a plan to the user. X-RAY shows only what the provider made visible — never hidden reasoning.`;
    case "search.reported": return `${who} reported a web search: "${what}".`;
    case "web.visit.reported": return `${who} opened ${e.links?.title ? `"${e.links.title}" (${what})` : what}.${e.links?.asked ? ` It asked the page: "${e.links.asked}"` : ""}`;
    case "web.result.reported": return `A web search returned ${e.links?.title ? `"${e.links.title}" (${what})` : what}. That does not mean the agent opened it.`;
    case "capture.gap": return `Capture gap: ${e.operation.detail ?? "events missing"}. Activity in this window was not recorded.`;
    case "git.diff_summary": return `Repository ${what}: ${e.operation.detail}. Net working-tree diff, not attributed per agent.`;
    case "usage.reported": return `${who} reported usage: ${e.operation.detail}.`;
    default: return `${e.kind} on ${what}, ${via}.`;
  }
}

function Overview({ bots, state, events: all, setSel }: { bots?: boolean; state: GraphState; events: XEvent[]; setSel: (s: Selection) => void }) {
  const events = useMemo(() => bots ? all.filter((e) => e.actor.session_id?.startsWith("bot:")) : all, [all, bots]);
  const agents = [...state.nodes.values()].filter((n) => n.type === "agent" && (!bots || n.sessionId?.startsWith("bot:")));
  const cls = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of events) counts.set(e.evidence.classification, (counts.get(e.evidence.classification) ?? 0) + 1);
    return counts;
  }, [events]);
  const latest: XEvent[] = [];
  for (let i = events.length - 1; i >= 0 && latest.length < 14; i--) if (events[i].kind !== "resource.sample") latest.unshift(events[i]);
  return (
    <div>
      <div className="insp-head">
        <h2>{bots ? "What the bots do" : "What happened"}</h2>
        <div className="muted" style={{ fontSize: 12 }}>Click anything on the map for its details.</div>
      </div>
      {agents.length === 0 && <div className="insp-sec muted">{bots ? "No bot has worked yet." : "No agents yet."}</div>}
      {agents.map((a) => (
        <div className="insp-sec" key={a.id} role="button" tabIndex={0} onClick={() => setSel({ kind: "node", id: a.id })} onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); setSel({ kind: "node", id: a.id }); } }} style={{ cursor: "pointer" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            {a.look ? <span className={"icon-tile" + (a.status === "running" ? " live" : "")} style={{ color: a.look.color }}><BotPicture node={a} size={22} /></span> : <ProviderIcon provider={a.provider} live={a.status === "running"} color={agentColor(a.id, a.provider)} size={22} />}
            <b style={{ whiteSpace: "nowrap" }}>{a.label}</b> <span className="mono faint" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{a.sessionId?.startsWith("os:") ? `seen by ${SYSTEM}` : a.sessionId?.startsWith("browser:") ? "browser tabs" : a.sessionId?.startsWith("bot:") ? "bot" : a.sessionId?.slice(0, 8)}</span>
            <span className="spacer" style={{ flex: 1 }} />
            <span className="state-chip">{a.meta.current_tool ? `running ${a.meta.current_tool}` : a.status === "ended" ? "ended" : `${a.count} events`}</span>
          </div>
          {a.meta.plan && <div className="plan">{String(a.meta.plan)}</div>}
        </div>
      ))}
      {state.conflicts.length > 0 && (
        <div className="insp-sec">
          <h5>Changed by two agents</h5>
          {state.conflicts.map((c) => (
            <div key={c.fileId + c.at} className="callout warn" role="button" tabIndex={0} style={{ marginBottom: 6, cursor: "pointer" }} onClick={() => setSel({ kind: "node", id: c.fileId })} onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); setSel({ kind: "node", id: c.fileId }); } }}>
              <b className="mono">{c.label}</b> — {c.agents.map((x) => state.nodes.get(x)?.label ?? x).join(" & ")}
            </div>
          ))}
        </div>
      )}
      {state.gaps.length > 0 && (
        <div className="insp-sec"><h5>Capture gaps</h5>{state.gaps.map((g) => <div key={g.eventId} className="callout" role="button" tabIndex={0} style={{ marginBottom: 6, cursor: "pointer" }} onClick={() => setSel({ kind: "event", id: g.eventId })} onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); setSel({ kind: "event", id: g.eventId }); } }}>{g.reason}</div>)}</div>
      )}
      <div className="insp-sec">
        <h5>How X-RAY knows</h5>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[...cls].map(([k, v]) => <span key={k} className="badge">{KNOWN[k] ?? k} · {v}</span>)}
          {!cls.size && <span className="muted">—</span>}
        </div>
      </div>
      <div className="insp-sec"><h5>Latest</h5><EventList events={latest} onPick={(id) => setSel({ kind: "event", id })} /></div>
    </div>
  );
}
