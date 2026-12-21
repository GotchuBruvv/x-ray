import { useEffect, useMemo, useRef, useState } from "react";
import type { XEvent } from "@xray/schema";
import { agentNodeId, ts, type GraphState } from "@xray/graph";
import { agentColor } from "../lib/colors";
import { fileIcon, programIcon, toolIcon } from "../lib/iconKey";
import { Icon, ProviderIcon } from "./Icon";
import type { Selection } from "./Inspector";

const ROW = 38;
const HIDDEN = new Set(["resource.sample", "adapter.status", "link.inferred", "git.status", "network.bytes"]);
type Kind = "all" | "files" | "commands" | "web";
const KINDS: [Kind, string, (k: string) => boolean][] = [
  ["all", "Everything", () => true], ["files", "Files", (k) => k.startsWith("file.")],
  ["commands", "Commands and tools", (k) => k.startsWith("tool.") || k.startsWith("process.")], ["web", "Internet", (k) => /^(network|web|search)\./.test(k)],
];

export interface Step { e: XEvent; end?: XEvent; agent: string }

/** Every recorded action in order. A tool's start and end are one step, so its result and how long it took sit together. */
export function toSteps(events: XEvent[], state: GraphState): Step[] {
  const out: Step[] = [], open = new Map<string, Step>();
  for (const e of events) {
    if (HIDDEN.has(e.kind)) continue;
    const id = e.links?.tool_use_id ? `${e.actor.session_id}|${e.links.tool_use_id}` : null;
    if (id && (e.kind === "tool.end" || e.kind === "tool.error")) {
      const start = open.get(id);
      if (start) { start.end = e; open.delete(id); continue; }
    }
    const s: Step = { e, agent: agentNodeId(e, state) };
    if (id && e.kind === "tool.start") open.set(id, s);
    out.push(s);
  }
  return out;
}

export function say({ e, end }: Step): { did: string; what: string; more?: string } {
  const what = e.resource.display || e.resource.id, detail = end?.operation.detail ?? e.operation.detail;
  const lines = e.operation.lines_added != null || e.operation.lines_removed != null ? `+${e.operation.lines_added ?? 0} −${e.operation.lines_removed ?? 0} lines` : undefined;
  switch (e.kind) {
    case "file.read": case "file.open": return { did: "Read", what };
    case "file.write": return { did: "Changed", what, more: lines };
    case "file.create": return { did: "Created", what, more: lines };
    case "file.delete": return { did: "Deleted", what };
    case "file.rename": return { did: "Renamed", what };
    case "process.start": return { did: "Started", what };
    case "process.exit": return { did: "Closed", what, more: e.operation.exit_code ? `code ${e.operation.exit_code}` : undefined };
    case "network.connect": return { did: "Connected to", what };
    case "network.close": return { did: "Disconnected from", what };
    case "tool.start": case "tool.end": case "tool.error": return /^(shell|bash|powershell)$/i.test(what) && detail ? { did: "Ran", what: detail } : { did: "Used", what, more: detail };
    case "search.reported": return { did: "Searched for", what };
    case "web.visit.reported": return { did: "Opened", what: e.links?.title ?? what, more: e.links?.asked ? `Asked: ${e.links.asked}` : e.links?.title ? what : undefined };
    case "web.result.reported": return { did: "Found", what: e.links?.title ?? what };
    case "plan.reported": return { did: "Made a plan", what: detail ?? "" };
    case "session.start": return { did: "Began", what: "a session" };
    case "session.end": return { did: "Ended", what: "the session" };
    case "usage.reported": return { did: "Used", what: detail ?? "tokens" };
    case "git.diff_summary": return { did: "Project now", what: (detail ?? "changed").replace(/^HEAD \w+ · /, "").replace(/ \(uncommitted.*$/, "") };
    case "capture.gap": return { did: "Not recorded", what: detail ?? "" };
    default: return { did: e.kind.split(".").join(" "), what, more: detail };
  }
}

const icon = (e: XEvent) => e.kind.startsWith("file.") ? fileIcon(e.resource.display) : e.kind.startsWith("process.") ? programIcon(e.resource.display) : e.kind.startsWith("tool.") ? toolIcon(e.resource.display)
  : e.kind === "search.reported" ? "glyph/search" : /^(web|network)\./.test(e.kind) ? "glyph/globe" : "glyph/list-todo";

/** What each agent did, abbreviated into collapsible sections by agent turn or shown flat. */
export function Steps({ events, state, version, live, sel, setSel }: { events: XEvent[]; state: GraphState; version: number; live: boolean; sel: Selection; setSel: (s: Selection) => void }) {
  const [who, setWho] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [find, setFind] = useState("");
  const [grouped, setGrouped] = useState(true);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(600);
  const [follow, setFollow] = useState(live);
  const box = useRef<HTMLDivElement>(null);
  const all = useMemo(() => toSteps(events, state), [events, events.length, version]);
  const agents = [...state.nodes.values()].filter((n) => n.type === "agent" || n.type === "unattributed");
  const name = (id: string) => { const n = state.nodes.get(id); return !n || n.type === "unattributed" ? "Unknown" : n.label; };
  const rows = useMemo(() => {
    const ok = KINDS.find(([k]) => k === kind)![2], q = find.toLowerCase();
    return all.filter((s) => ok(s.e.kind) && (!who || s.agent === who) && (!q || Object.values(say(s)).some((x) => x?.toLowerCase().includes(q))));
  }, [all, all.length, kind, who, find]);

  const sections = useMemo(() => {
    const out: { id: string; agent: string; start: number; end: number; steps: Step[]; files: number; cmds: number; web: number; errors: number }[] = [];
    for (const s of rows) {
      const t = ts(s.e), last = out.at(-1);
      if (!last || last.agent !== s.agent || t - last.end > 60_000) {
        out.push({ id: `${s.agent}:${s.e.event_id}`, agent: s.agent, start: t, end: t, steps: [s], files: 0, cmds: 0, web: 0, errors: 0 });
      } else {
        last.end = t;
        last.steps.push(s);
      }
      const cur = out.at(-1)!;
      if (s.e.kind.startsWith("file.")) cur.files++;
      else if (s.e.kind.startsWith("tool.") || s.e.kind.startsWith("process.")) cur.cmds++;
      else if (/^(network|web|search)\./.test(s.e.kind)) cur.web++;
      if (s.e.operation.status === "error" || s.end?.operation.status === "error") cur.errors++;
    }
    return out;
  }, [rows]);

  useEffect(() => { const b = box.current!; const ro = new ResizeObserver(() => setHeight(b.clientHeight)); ro.observe(b); return () => ro.disconnect(); }, []);
  useEffect(() => { if (follow && !grouped && box.current) box.current.scrollTop = rows.length * ROW; }, [rows.length, follow, grouped]);
  const from = Math.max(0, Math.floor(top / ROW) - 8), to = Math.min(rows.length, from + Math.ceil(height / ROW) + 16);
  const toggleGroup = (id: string) => setOpenGroups((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  return (
    <div className="steps">
      <div className="steps-head">
        <h2>Steps</h2>
        <p className="lede">Everything each agent did, abbreviated into sections until clicked. {rows.length.toLocaleString()} {rows.length === 1 ? "step" : "steps"} in {sections.length} {sections.length === 1 ? "section" : "sections"}.</p>
        <div className="pc-bar">
          <select className="btn small" aria-label="Agent" value={who} onChange={(e) => setWho(e.target.value)}><option value="">All agents</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.type === "unattributed" ? "Unknown" : a.label}{a.sessionId && !a.sessionId.startsWith("os:") ? ` · ${a.sessionId.slice(0, 6)}` : ""}</option>)}</select>
          <div className="seg" role="group" aria-label="Kind of step">{KINDS.map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
          <div className="seg" role="group" aria-label="View mode">
            <button type="button" aria-pressed={grouped} onClick={() => setGrouped(true)}>Sections</button>
            <button type="button" aria-pressed={!grouped} onClick={() => setGrouped(false)}>Flat</button>
          </div>
          <input type="search" placeholder="Find" aria-label="Find a step" value={find} onChange={(e) => setFind(e.target.value)} />
          {!grouped && <button className="btn small" aria-pressed={follow} onClick={() => setFollow(!follow)}>Follow the latest</button>}
        </div>
      </div>
      <div className="steps-list" ref={box} tabIndex={0} aria-label="Steps" onWheel={(e) => { if (e.deltaY < 0) setFollow(false); }} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
        {rows.length === 0 && <p className="muted" style={{ padding: 24 }}>{all.length ? "No steps match." : "Nothing yet. Turn on the live view, then use your agents."}</p>}
        {grouped ? (
          <div className="step-groups">
            {sections.map((sec, idx) => {
              const n = state.nodes.get(sec.agent);
              const isOpen = openGroups.has(sec.id) || (idx === sections.length - 1 && sections.length === 1);
              const summary = [
                `${sec.steps.length} ${sec.steps.length === 1 ? "step" : "steps"}`,
                sec.files ? `${sec.files} files` : "",
                sec.cmds ? `${sec.cmds} tools` : "",
                sec.web ? `${sec.web} web` : "",
                sec.errors ? `${sec.errors} failed` : "",
              ].filter(Boolean).join(" · ");
              return (
                <section className="step-group" key={sec.id}>
                  <button type="button" className="step-group-head" aria-expanded={isOpen} onClick={() => toggleGroup(sec.id)}>
                    <span className="mono faint">{isOpen ? "v" : ">"}</span>
                    <ProviderIcon provider={n?.provider ?? null} color={agentColor(sec.agent, n?.provider ?? null)} size={20} label={name(sec.agent)} />
                    <b>{name(sec.agent)}</b>
                    <span className="muted">{summary}</span>
                    <span className="spacer" />
                    <time className="mono faint">{new Date(sec.start).toLocaleTimeString([], { hour12: false })}</time>
                  </button>
                  {isOpen && (
                    <div className="step-group-body">
                      {sec.steps.map((s) => {
                        const t = say(s), bad = s.e.operation.status === "error" || s.end?.operation.status === "error";
                        const took = s.end ? ts(s.end) - ts(s.e) : s.e.operation.duration_ms;
                        return (
                          <button key={s.e.event_id} className="step-row static" aria-current={sel?.id === s.e.event_id ? "true" : undefined} onClick={() => setSel({ kind: "event", id: s.e.event_id })}>
                            <time>{new Date(ts(s.e)).toLocaleTimeString([], { hour12: false })}</time>
                            <Icon name={icon(s.e)} size={18} />
                            <span className="step-did">{t.did}</span>
                            <span className="step-what"><b>{t.what}</b>{t.more && <span className="muted"> {t.more}</span>}</span>
                            <span className={bad ? "step-bad" : "muted"}>{bad ? "failed" : took != null && took >= 100 ? (took < 10_000 ? (took / 1000).toFixed(1) : Math.round(took / 1000)) + " s" : s.e.kind === "tool.start" && !s.end && live ? "running" : ""}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          <div style={{ height: rows.length * ROW, position: "relative" }}>
            {rows.slice(from, to).map((s, i) => {
              const t = say(s), bad = s.e.operation.status === "error" || s.end?.operation.status === "error", n = state.nodes.get(s.agent);
              const took = s.end ? ts(s.end) - ts(s.e) : s.e.operation.duration_ms;
              return (
                <button key={s.e.event_id} className="step-row" style={{ top: (from + i) * ROW }} aria-current={sel?.id === s.e.event_id ? "true" : undefined} onClick={() => setSel({ kind: "event", id: s.e.event_id })}>
                  <time>{new Date(ts(s.e)).toLocaleTimeString([], { hour12: false })}</time>
                  <ProviderIcon provider={n?.provider ?? null} color={agentColor(s.agent, n?.provider ?? null)} size={20} label={name(s.agent)} />
                  <span className="step-did">{t.did}</span>
                  <Icon name={icon(s.e)} size={20} />
                  <span className="step-what"><b>{t.what}</b>{t.more && <span className="muted"> {t.more}</span>}</span>
                  <span className={bad ? "step-bad" : "muted"}>{bad ? "failed" : took != null && took >= 100 ? (took < 10_000 ? (took / 1000).toFixed(1) : Math.round(took / 1000)) + " s" : s.e.kind === "tool.start" && !s.end && live ? "running" : ""}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
