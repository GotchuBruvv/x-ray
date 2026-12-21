import { FILES_APP, MAC, SYSTEM } from "../lib/os";
import { useModalFocus } from "../lib/useModalFocus";
import { Icon, ProviderIcon } from "./Icon";
import { fileIcon, nodeIcon } from "../lib/iconKey";
import { useEffect, useMemo, useState } from "react";
import type { XEvent } from "@xray/schema";
import { sessionStats, diffStates, reduce, ts, type GraphState, type GNode } from "@xray/graph";
import { agentColor } from "../lib/colors";
import type { Recording } from "../lib/usePane";
import type { Selection } from "./Inspector";
import { BrowserCard } from "./BrowserCard";
import { PanelChooser, PANELS } from "./PanelChooser";
import { FIXED_PAGES, PAGES } from "../lib/layout";
import { api, type AppState } from "../lib/api";

const bytes = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(2) + " GB" : n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : n > 1e3 ? (n / 1e3).toFixed(1) + " KB" : Math.round(n) + " B");
const hms = (t: number) => (t ? new Date(t).toLocaleTimeString([], { hour12: false }) : "—");
const plainErr = (e: unknown) =>
  String((e as Error)?.message ?? e ?? "Something went wrong.")
    .replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "")
    .trim() || "Something went wrong.";

type FeedbackTone = "ok" | "err" | "info";
function FeedbackBar({ tone, text, onDismiss }: { tone: FeedbackTone; text: string; onDismiss?: () => void }) {
  return (
    <div className={"feedback-bar " + tone} role={tone === "err" ? "alert" : "status"}>
      <span>{text}</span>
      {onDismiss && <button type="button" className="feedback-close" aria-label="Dismiss message" onClick={onDismiss}>×</button>}
    </div>
  );
}

// ===================================================================== Files / heatmap

export function FilesView({ state, setSel, sel }: { state: GraphState; setSel: (s: Selection) => void; sel: Selection }) {
  const [metric, setMetric] = useState<"writes" | "reads" | "lines">("writes");
  const files = [...state.nodes.values()].filter((n) => n.type === "file");
  const val = (f: GNode) => metric === "writes" ? Number(f.meta.writes ?? 0) : metric === "reads" ? Number(f.meta.reads ?? 0) : Number(f.meta.lines_added ?? 0) + Number(f.meta.lines_removed ?? 0);
  const writersOf = (id: string) => [...state.edges.values()].filter((e) => e.to === id && (e.verb === "WRITES" || e.verb === "MODIFIES")).map((e) => state.nodes.get(e.from)!).filter(Boolean);
  const readersOf = (id: string) => [...state.edges.values()].filter((e) => e.to === id && (e.verb === "READS" || e.verb === "OPENS")).map((e) => state.nodes.get(e.from)!).filter(Boolean);
  const conflictIds = new Set(state.conflicts.map((c) => c.fileId));
  // treemap by directory (squarified-lite: slice and dice by directory, then by file)
  const dirs = new Map<string, GNode[]>();
  for (const f of files) { const d = f.sublabel || "/"; if (!dirs.has(d)) dirs.set(d, []); dirs.get(d)!.push(f); }
  const total = files.reduce((a, f) => a + Math.max(1, val(f)), 0) || 1;
  const maxV = Math.max(1, ...files.map(val));
  const cells: { f: GNode; x: number; y: number; w: number; h: number }[] = [];
  let x = 0;
  const dirList = [...dirs].sort((a, b) => b[1].reduce((s, f) => s + Math.max(1, val(f)), 0) - a[1].reduce((s, f) => s + Math.max(1, val(f)), 0));
  for (const [, fs] of dirList) {
    const dsum = fs.reduce((s, f) => s + Math.max(1, val(f)), 0);
    const w = (dsum / total) * 100;
    let y = 0;
    for (const f of fs.sort((a, b) => val(b) - val(a))) {
      const h = (Math.max(1, val(f)) / dsum) * 100;
      cells.push({ f, x, y, w, h });
      y += h;
    }
    x += w;
  }
  const heat = (v: number) => `color-mix(in srgb, var(--text) ${Math.round(5 + (v / maxV) * 27)}%, var(--bg))`;
  return (
    <div className="view">
      <h2>Files</h2>
      <p className="lede">Files your agents touched in the folders X-RAY watches. Click one for details, or to find it in {FILES_APP}. Reads are listed only when the agent reports them.</p>
      <div className="view-toolbar">
        <div className="seg" role="group" aria-label="Heatmap metric">
          {(["writes", "reads", "lines"] as const).map((m) => <button key={m} type="button" aria-pressed={metric === m} onClick={() => setMetric(m)}>{m === "lines" ? "changed lines" : m}</button>)}
        </div>
        <span className="muted">{files.length} files · {state.conflicts.length} overlapping-write warning{state.conflicts.length === 1 ? "" : "s"}</span>
      </div>
      {files.length === 0 ? <div className="callout">No file activity recorded in this view yet.</div> : (
        <div className="treemap" role="list" aria-label="File heatmap">
          {cells.map(({ f, x, y, w, h }) => (
            <div key={f.id} role="listitem" tabIndex={0} className="cell" title={`${f.sublabel}/${f.label} — ${metric}: ${val(f)}`}
              aria-label={`${f.sublabel}/${f.label}, ${val(f)} ${metric}${conflictIds.has(f.id) ? ", overlapping writes" : ""}`}
              onClick={() => setSel({ kind: "node", id: f.id })}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel({ kind: "node", id: f.id }); } }}
              style={{ left: x + "%", top: y + "%", width: w + "%", height: h + "%", background: heat(val(f)), outline: conflictIds.has(f.id) ? "1.5px dashed #FFC857" : undefined, outlineOffset: -3 }}>
              {w > 6 && h > 8 && <><b>{f.label}</b><span>{val(f)} {metric === "lines" ? "lines" : metric}</span></>}
            </div>
          ))}
        </div>
      )}
      <div className="table-wrap" style={{ marginTop: 18 }}>
      <table className="data">
        <thead><tr><th>File</th><th>Directory</th><th>Writes</th><th>Reads</th><th>+/−</th><th>Writers</th><th>Readers</th><th>Last</th></tr></thead>
        <tbody>
          {files.sort((a, b) => b.lastAt - a.lastAt).map((f) => (
            <tr key={f.id} tabIndex={0} className={sel?.id === f.id ? "sel" : ""} onClick={() => setSel({ kind: "node", id: f.id })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel({ kind: "node", id: f.id }); } }}>
              <td><Icon name={fileIcon(f.label)} size={20} /> <b style={{ color: "var(--text)" }}>{f.label}</b> {conflictIds.has(f.id) && <span className="badge limited" title="Two agents wrote within the overlap window">overlap</span>}</td>
              <td className="mono faint">{f.sublabel}</td>
              <td>{Number(f.meta.writes ?? 0)}</td>
              <td>{Number(f.meta.reads ?? 0)}</td>
              <td className="mono">{f.meta.lines_added != null || f.meta.lines_removed != null ? <><span style={{ color: "var(--live)" }}>+{Number(f.meta.lines_added ?? 0)}</span> <span style={{ color: "var(--error)" }}>−{Number(f.meta.lines_removed ?? 0)}</span></> : <span className="faint">no diff</span>}</td>
              <td>{writersOf(f.id).map((a) => <ProviderIcon key={a.id} provider={a.provider} color={agentColor(a.id, a.provider)} size={18} label={a.label} />)}</td>
              <td>{readersOf(f.id).map((a) => <ProviderIcon key={a.id} provider={a.provider} color={agentColor(a.id, a.provider)} size={18} label={a.label} />)}</td>
              <td className="mono faint">{hms(f.lastAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

// ===================================================================== Network / tool observatory

const ROLE_ORDER = ["opened", "search", "result"]; // what the agent did first, what merely came back last

export function NetworkView({ state, setSel }: { state: GraphState; setSel: (s: Selection) => void }) {
  const hosts = [...state.nodes.values()].filter((n) => n.type === "host");
  const pages = [...state.nodes.values()].filter((n) => n.type === "web").sort((a, b) => ROLE_ORDER.indexOf(String(a.meta.role)) - ROLE_ORDER.indexOf(String(b.meta.role)) || b.lastAt - a.lastAt);
  const via = (id: string) => [...state.edges.values()].filter((e) => e.to === id && e.verb === "RETURNED").map((e) => state.nodes.get(e.from)?.label).filter(Boolean);
  const visitors = (id: string): GNode[] => { const direct = [...state.edges.values()].filter((e) => e.to === id).map((e) => state.nodes.get(e.from)!).filter(Boolean); return [...new Map(direct.flatMap((n) => (n.type === "web" ? visitors(n.id) : [n])).map((n) => [n.id, n])).values()]; };
  const tools = [...state.nodes.values()].filter((n) => n.type === "tool" || n.type === "process");
  const actorsOf = (id: string) => [...state.edges.values()].filter((e) => e.to === id).map((e) => state.nodes.get(e.from)!).filter(Boolean);
  return (
    <div className="view">
      <h2>Web & programs</h2>
      <p className="lede">A connection is not a search, an upload or a successful request. Searches and pages appear only when an AI reports them or the browser extension sees them in a tab you switched on. "What it is" is worked out on this computer from the address: it names who runs the network, not the page that was used.</p>
      <div className="cmp net">
        <div className="card">
          <h3>Connections <span className="badge">{hosts.length}</span></h3>
          <div className="table-wrap inner" style={{ marginTop: 8 }}>
          <table className="data">
            <thead><tr><th>Address</th><th>What it is</th><th>By</th><th>Count</th></tr></thead>
            <tbody>{hosts.map((h) => {
              const edge = [...state.edges.values()].find((e) => e.to === h.id);
              return (
                <tr key={h.id} tabIndex={0} onClick={() => setSel({ kind: "node", id: h.id })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel({ kind: "node", id: h.id }); } }}>
                  <td className="mono" style={{ color: "var(--text)", wordBreak: "break-all" }}>{h.label}{h.sublabel ?? ""}</td>
                  <td>{h.meta.about ? <><b style={{ color: "var(--text)" }}>{String(h.meta.owner)}</b><div className="muted">{String(h.meta.about)}</div></> : <span className="faint">owner unknown</span>}{h.meta.bytes ? <div className="faint">{bytes(Number(h.meta.bytes))}</div> : null}</td>
                  <td>{actorsOf(h.id).map((a) => <ProviderIcon key={a.id} provider={a.provider} color={agentColor(a.id, a.provider)} size={18} label={a.label} />)}</td>
                  <td>{edge?.count ?? h.count}</td>
                </tr>
              );
            })}</tbody>
          </table>
          </div>
          {!hosts.length && <div className="note">No connections recorded.</div>}
        </div>
        <div className="card">
          <h3>Web references <span className="badge">{pages.length}</span></h3>
          <p className="note" style={{ marginTop: 6 }}>What was searched for and which pages came up or were opened.</p>
          <div style={{ marginTop: 8 }}>
            {pages.map((n) => {
              const role = String(n.meta.role ?? "");
              const pick = () => setSel({ kind: "node", id: n.id });
              return (
                <div key={n.id} className="webref" role="button" tabIndex={0} onClick={pick} onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); pick(); } }}>
                  <Icon name={nodeIcon(n)} size={22} />
                  <div style={{ minWidth: 0 }}>
                    <div className="webref-title">{n.label} <span className={"badge " + (role === "opened" ? "ok" : "")}>{role === "search" ? "searched" : role === "opened" ? "opened" : "in results, not opened"}</span></div>
                    {n.sublabel && <div className="mono faint webref-url">{n.sublabel}</div>}
                    {n.meta.about && <div className="muted">{String(n.meta.about)}</div>}
                    {via(n.id).length > 0 && <div className="faint">Found by searching “{via(n.id)[0]}”</div>}
                  </div>
                  <span>{visitors(n.id).map((a) => <ProviderIcon key={a.id} provider={a.provider} color={agentColor(a.id, a.provider)} size={18} label={a.label} />)}</span>
                </div>
              );
            })}
            {!pages.length && <div className="note">No agent has reported a search or page yet. X-RAY never guesses these from network traffic.</div>}
          </div>
        </div>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h3>Tools & processes <span className="badge">{tools.length}</span></h3>
        <div className="table-wrap inner" style={{ marginTop: 8 }}>
        <table className="data">
          <thead><tr><th>Name</th><th>Type</th><th>By</th><th>Status</th><th>Detail</th><th>Last</th></tr></thead>
          <tbody>{tools.sort((a, b) => b.lastAt - a.lastAt).map((t) => (
            <tr key={t.id} tabIndex={0} onClick={() => setSel({ kind: "node", id: t.id })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel({ kind: "node", id: t.id }); } }}>
              <td style={{ color: "var(--text)" }}><Icon name={nodeIcon(t)} size={20} /> {t.label}</td>
              <td className="mono faint">{t.type}</td>
              <td>{actorsOf(t.id).map((a) => <ProviderIcon key={a.id} provider={a.provider} color={agentColor(a.id, a.provider)} size={18} label={a.label} />)}</td>
              <td><span className={"badge " + (t.status === "error" ? "err" : t.status === "running" ? "live" : "")}>{t.status ?? "—"}{t.meta.exit_code != null ? ` (${t.meta.exit_code})` : ""}</span></td>
              <td className="mono faint" style={{ maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{String(t.meta.last_detail ?? t.meta.command ?? "")}</td>
              <td className="mono faint">{hms(t.lastAt)}</td>
            </tr>
          ))}</tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

// ===================================================================== Compare

export function CompareView({ state, rec, recordings }: { state: GraphState; rec: Recording | null; recordings: Recording[] }) {
  const stats = sessionStats(state);
  const [a, setA] = useState<string>("");
  const [b, setB] = useState<string>("");
  useEffect(() => { if (!a && stats[0]) setA(stats[0].id); if (!b && stats[1]) setB(stats[1].id); }, [stats.length]);
  const A = stats.find((s) => s.id === a), B = stats.find((s) => s.id === b);
  // timestamp / version comparison
  const [mode, setMode] = useState<"sessions" | "time" | "recordings">("sessions");
  const [frac, setFrac] = useState(0.5);
  const [otherRec, setOtherRec] = useState<string>("");
  const diff = useMemo(() => {
    if (!rec) return null;
    if (mode === "time") {
      const t = rec.tl.start + (rec.tl.end - rec.tl.start) * frac;
      return { label: `${hms(t)} → now`, d: diffStates(rec.tl.stateAt(t), rec.tl.current) };
    }
    if (mode === "recordings") {
      const o = recordings.find((r) => r.id === otherRec);
      if (!o) return null;
      return { label: `${o.label} → ${rec.label}`, d: diffStates(o.tl.current, rec.tl.current) };
    }
    return null;
  }, [rec?.version, mode, frac, otherRec]);
  const row = (k: string, va: number | string, vb: number | string) => (
    <tr key={k}><td className="muted">{k}</td><td className="mono" style={{ color: "var(--text)" }}>{va}</td><td className="mono" style={{ color: "var(--text)" }}>{vb}</td></tr>
  );
  return (
    <div className="view">
      <h2>Compare</h2>
      <p className="lede">Put two agents, two moments or two recordings next to each other. Different tasks give different numbers, so this is not a score.</p>
      <div className="seg" style={{ marginBottom: 14 }}>
        <button aria-pressed={mode === "sessions"} onClick={() => setMode("sessions")}>Two sessions</button>
        <button aria-pressed={mode === "time"} onClick={() => setMode("time")}>Two timestamps</button>
        <button aria-pressed={mode === "recordings"} onClick={() => setMode("recordings")}>Two recordings</button>
      </div>
      {mode === "sessions" && (
        <div className="card">
          <div style={{ display: "flex", gap: 10, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }}>
            <select value={a} onChange={(e) => setA(e.target.value)} className="btn" aria-label="First session">{stats.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
            <span className="muted" style={{ alignSelf: "center" }}>vs</span>
            <select value={b} onChange={(e) => setB(e.target.value)} className="btn" aria-label="Second session">{stats.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </div>
          {A && B ? (
            <div className="table-wrap inner">
            <table className="data">
              <thead><tr><th>Metric</th><th style={{ color: agentColor(A.id, null) }}>{A.label}</th><th>{B.label}</th></tr></thead>
              <tbody>
                {row("Elapsed (observed)", `${Math.round(A.elapsedMs / 1000)}s`, `${Math.round(B.elapsedMs / 1000)}s`)}
                {row("Events", A.events, B.events)}
                {row("Reads (observed/reported)", A.reads, B.reads)}
                {row("Writes", A.writes, B.writes)}
                {row("Commands & tool calls", A.commands, B.commands)}
                {row("Tool failures", A.toolErrors, B.toolErrors)}
                {row("Distinct hosts", A.hosts, B.hosts)}
                {row("Changed lines (where diffs known)", A.linesKnown ? `+${A.linesAdded} / −${A.linesRemoved}` : "not reported", B.linesKnown ? `+${B.linesAdded} / −${B.linesRemoved}` : "not reported")}
                {row("Files touched", A.files.length, B.files.length)}
                {row("Shared files", A.files.filter((f) => B.files.includes(f)).join(", ") || "none", "")}
              </tbody>
            </table>
            </div>
          ) : <div className="note">Need at least two sessions in the current view.</div>}
        </div>
      )}
      {mode === "time" && rec && (
        <div className="card">
          <label className="muted" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>Baseline time <input type="range" min={0} max={1} step={0.001} value={frac} onChange={(e) => setFrac(Number(e.target.value))} style={{ width: "min(380px, 100%)", flex: "1 1 200px" }} /></label>
          <DiffTable diff={diff} />
        </div>
      )}
      {mode === "recordings" && (
        <div className="card">
          <select className="btn" value={otherRec} onChange={(e) => setOtherRec(e.target.value)} aria-label="Baseline recording">
            <option value="">Choose a recording to compare with the current view…</option>
            {recordings.filter((r) => r.id !== rec?.id).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
          <DiffTable diff={diff} />
        </div>
      )}
    </div>
  );
}

function DiffTable({ diff }: { diff: { label: string; d: ReturnType<typeof diffStates> } | null }) {
  if (!diff) return <div className="note">Select a baseline.</div>;
  const { d } = diff;
  const pretty = (id: string) => id.replace(/^agent:/, "").replace(/\|/g, " · ").replace(/file:(demo:)?/g, "").slice(0, 120);
  return (
    <div style={{ marginTop: 12 }}>
      <div className="mono muted" style={{ marginBottom: 8 }}>{diff.label}</div>
      <div className="stat-grid">
        <div className="stat"><div className="v" style={{ color: "var(--live)" }}>+{d.addedNodes.length}</div><div className="l">new entities</div></div>
        <div className="stat"><div className="v" style={{ color: "var(--live)" }}>+{d.addedEdges.length}</div><div className="l">new relations</div></div>
        <div className="stat"><div className="v">{d.changedEdges.length}</div><div className="l">relations with more activity</div></div>
        <div className="stat"><div className="v" style={{ color: "var(--error)" }}>−{d.removedEdges.length}</div><div className="l">relations absent</div></div>
      </div>
      <div className="ev-list" style={{ marginTop: 10, maxHeight: 300, overflow: "auto" }}>
        {d.addedEdges.slice(0, 200).map((e) => <div key={e} className="ev-item"><span className="t" style={{ color: "var(--live)" }}>added</span><span className="d mono">{pretty(e)}</span></div>)}
        {d.removedEdges.slice(0, 200).map((e) => <div key={e} className="ev-item"><span className="t" style={{ color: "var(--error)" }}>absent</span><span className="d mono">{pretty(e)}</span></div>)}
      </div>
    </div>
  );
}

// ===================================================================== Connections

export function IntegrationsView({ app, refresh }: { app: AppState | null; refresh: () => void }) {
  const [importNote, setImportNote] = useState<{ provider: string; tone: FeedbackTone; message: string }>({ provider: "", tone: "info", message: "" });
  const selectArtifacts = async (provider: import("@xray/engine").ImportProvider) => {
    try {
      const { count, captureId } = await api.importArtifacts({ provider });
      const destination = captureId === app?.capture.captureId ? "live capture" : "Imported · " + provider;
      setImportNote({
        provider,
        tone: count ? "ok" : "info",
        message: count
          ? "Imported " + count + (count === 1 ? " event into " : " events into ") + destination + "."
          : "No events imported.",
      });
      if (count) refresh();
    } catch {
      setImportNote({ provider, tone: "err", message: "Couldn’t import the selected files." });
    }
  };
  const [cards, setCards] = useState<any[]>([]);
  const [loadErr, setLoadErr] = useState("");
  const [preview, setPreview] = useState<{ root: string; path: string; before: string; after: string; alreadyInstalled: boolean } | null>(null);
  const modal = useModalFocus<HTMLDivElement>(!!preview);
  const [msg, setMsg] = useState<{ tone: FeedbackTone; text: string } | null>(null);
  useEffect(() => {
    api.integrations()
      .then((list) => { setCards(list); setLoadErr(""); })
      .catch((e) => { setCards([]); setLoadErr(plainErr(e)); });
  }, []);
  useEffect(() => {
    if (!preview) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setPreview(null); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [preview]);
  const roots = app?.settings.roots ?? [];
  const stateCls = (s: string) => s === "connected" || s === "running" ? "ok" : s === "limited" || s === "detected" ? "limited" : s === "error" ? "err" : s === "permission_required" ? "limited" : "";
  return (
    <div className="view">
      <h2>AI apps</h2>
      <p className="lede">Where X-RAY gets its information, and what each source can and can’t see.</p>
      {msg && <FeedbackBar tone={msg.tone} text={msg.text} onDismiss={() => setMsg(null)} />}
      {loadErr && <FeedbackBar tone="err" text={`Could not load AI app integrations: ${loadErr}`} />}
      <h4 className="section-kicker">Sources <span className="badge">{(app?.collectors ?? []).length}</span></h4>
      <div className="grid-cards">
        {(app?.collectors ?? []).map((c) => (
          <div className="card int-card" key={c.id}>
            <div className="row"><h3>{c.label}</h3><span className={"badge " + stateCls(c.state)}>{c.state.replace("_", " ")}</span></div>
            {c.detail && <div className="note mono">{c.detail}</div>}
            {c.capabilities.length > 0 && <ul>{c.capabilities.map((x) => <li key={x}>{x}</li>)}</ul>}
            {c.limitations.length > 0 && <div className="note">Limits: {c.limitations.join(" · ")}</div>}
            <div className="int-card-foot note mono">{c.events} events{c.lastEventAt ? ` · last ${hms(Date.parse(c.lastEventAt))}` : ""}</div>
          </div>
        ))}
      </div>
      <h4 className="section-kicker" style={{ marginTop: 26 }}>AI agents on this computer <span className="badge">{cards.length}</span></h4>
      <div className="grid-cards">
        {cards.map((c) => (
          <div className="card int-card" key={c.provider}>
            <div className="row"><h3><ProviderIcon provider={c.provider} size={24} />{c.name}</h3><span className={"badge " + stateCls(c.state)}>{c.state.replace("_", " ")}</span></div>
            <div className="note mono">{c.version ?? ""} {c.executable ?? "not found"}</div>
            <div className="note"><b>Integration:</b> {c.integration} · <b>Data:</b> {c.dataSource}</div>
            <ul>{c.capabilities.map((x: string) => <li key={x}>{x}</li>)}</ul>
            {c.note && <div className="note">{c.note}</div>}
            <div className="int-card-foot">
              {["antigravity", "claude-code", "codex"].includes(c.provider) && <>
                <div className="actions">
                  <button type="button" className={c.provider === "antigravity" ? "btn primary small" : "btn small"}
                    onClick={() => void selectArtifacts(c.provider)}>Import artifacts…</button>
                </div>
                <div className="note">Only files you select are read; X-RAY keeps titles, checklist lines and diff statistics — not file contents.</div>
                {importNote.provider === c.provider && <FeedbackBar tone={importNote.tone} text={importNote.message} onDismiss={() => setImportNote({ provider: "", tone: "info", message: "" })} />}
              </>}
              {c.provider === "claude-code" && c.state !== "not_installed" && (
                <div style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {roots.length === 0 && <span className="note">Authorize a project folder first (Settings).</span>}
                  {roots.map((r) => (
                    <button key={r} type="button" className="btn small" onClick={async () => { try { setPreview({ root: r, ...(await api.hookPreview(r)) }); } catch (e) { setMsg({ tone: "err", text: plainErr(e) }); } }}>Preview setup · {r.split(/[\\/]/).pop()}</button>
                  ))}
                </div>
              )}
              {c.provider === "codex" && c.state !== "not_installed" && (
                <pre className="code" style={{ marginTop: 10 }}>node adapters/codex/xray-codex.mjs exec -C &lt;project&gt; "&lt;task&gt;"</pre>
              )}
            </div>
          </div>
        ))}
      </div>
      {preview && (
        <div className="overlay" onClick={() => setPreview(null)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setPreview(null); } }}>
          <div ref={modal} className="modal" role="dialog" aria-modal="true" aria-label="Claude Code hook setup preview" onClick={(e) => e.stopPropagation()}>
            <h2>Claude Code hook — setup preview</h2>
            <p className="muted">X-RAY will append observer-only hook entries to <span className="mono">{preview.path}</span> (project-local, not committed by default). Existing hooks are kept. The hook fails open: it never blocks, approves or denies a tool call, makes no remote calls and times out in under 1.5 s. A backup of the current file is written first.</p>
            {preview.alreadyInstalled ? <div className="callout">Already installed for this project.</div> : <pre className="code">{preview.after}</pre>}
            <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button type="button" className="btn ghost" onClick={() => setPreview(null)}>Cancel</button>
              {preview.alreadyInstalled
                ? <button type="button" className="btn danger" onClick={async () => { try { await api.hookRemove(preview.root); setPreview(null); setMsg({ tone: "ok", text: "Hook removed." }); refresh(); } catch (e) { setMsg({ tone: "err", text: plainErr(e) }); } }}>Remove integration</button>
                : <button type="button" className="btn primary" onClick={async () => { try { const r = await api.hookInstall(preview.root); setPreview(null); setMsg(r.installed ? { tone: "ok", text: `Installed. Backup: ${r.backup ?? "none (new file)"}. Start a new Claude Code session in that project to see events.` } : { tone: "err", text: "Install could not be verified." }); refresh(); } catch (e) { setMsg({ tone: "err", text: plainErr(e) }); } }}>Install for this project</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ===================================================================== Hardware

/** A line with its scale, the time it covers, and the numbers that matter in words. */
export function Chart({ pts, max, say, color = "var(--text)" }: { pts: { t: number; v: number }[]; max: number; say: (v: number) => string; color?: string }) {
  if (pts.length < 2) return <div className="muted" style={{ height: 120, display: "grid", placeItems: "center" }}>Measuring…</div>;
  const from = pts[0].t, to = pts[pts.length - 1].t, all = pts.map((p) => p.v), top = Math.max(...all), mean = all.reduce((a, b) => a + b, 0) / all.length;
  const line = pts.map((p) => `${((p.t - from) / Math.max(1, to - from)) * 400},${100 - (Math.min(max, p.v) / max) * 100}`).join(" ");
  const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });
  return (
    <figure className="chart" style={{ color }}>
      <div className="chart-scale" aria-hidden="true"><span>{say(max)}</span><span>{say(max / 2)}</span><span>{say(0)}</span></div>
      <svg viewBox="0 0 400 100" preserveAspectRatio="none" role="img" aria-label={`From ${clock(from)} to ${clock(to)}: now ${say(all[all.length - 1])}, average ${say(mean)}, highest ${say(top)}`}>
        {[0, 50, 100].map((y) => <line key={y} x1="0" x2="400" y1={y} y2={y} className="chart-grid" vectorEffect="non-scaling-stroke" />)}
        <polyline points={`0,100 ${line} 400,100`} fill="currentColor" opacity=".12" /><polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="chart-time" aria-hidden="true"><span>{clock(from)}</span><span>{clock(to)}</span></div>
      <figcaption><span>Now <b>{say(all[all.length - 1])}</b></span><span>Average <b>{say(mean)}</b></span><span>Highest <b>{say(top)}</b></span></figcaption>
    </figure>
  );
}

export function HardwareView({ app, events, state }: { app: AppState | null; events: XEvent[]; state: GraphState }) {
  const [hist, setHist] = useState<{ t: number; cpu: number; mem: number }[]>([]);
  useEffect(() => {
    if (!app?.sys?.at) return;
    setHist((h) => (h.length && h[h.length - 1].t === app.sys.at ? h : [...h.slice(-180), { t: app.sys.at, cpu: app.sys.cpuPct, mem: app.sys.memUsed / app.sys.memTotal * 100 }]));
  }, [app?.sys?.at]);
  const samples = events.filter((e) => e.kind === "resource.sample");
  const byActor = new Map<string, { label: string; provider: string | null; pts: { t: number; cpu: number; ws: number }[] }>();
  for (const e of samples) {
    const k = `${e.actor.provider}:${e.actor.process_key}`;
    if (!byActor.has(k)) byActor.set(k, { label: `${e.actor.provider ?? "?"} · ${e.resource.display}`, provider: e.actor.provider, pts: [] });
    byActor.get(k)!.pts.push({ t: ts(e), cpu: e.operation.cpu_pct ?? 0, ws: e.operation.working_set ?? 0 });
  }
  const gpu = app?.gpu;
  return (
    <div className="view">
      <h2>AI computer use</h2>
      <p className="lede">Processor and memory use for the whole computer, and for each agent’s own program where {SYSTEM} reports it.</p>
      <div className="stat-grid" style={{ marginBottom: 12 }}>
        <div className="stat"><div className="v">{app?.sys ? app.sys.cpuPct.toFixed(1) + "%" : "—"}</div><div className="l">Processor, whole computer</div></div>
        <div className="stat"><div className="v">{app?.sys ? bytes(app.sys.memUsed) : "—"}</div><div className="l">Memory in use, of {app?.sys ? bytes(app.sys.memTotal) : "—"}</div></div>
        <div className="stat"><div className="v">{gpu ? gpu.util + "%" : "—"}</div><div className="l">{gpu ? gpu.name : "GPU: unavailable (no supported vendor CLI found)"}</div></div>
        <div className="stat"><div className="v">{gpu?.temp != null ? gpu.temp + " °C" : "—"}</div><div className="l">{gpu?.temp != null ? "Graphics card temperature" : "Temperature: unavailable"}</div></div>
      </div>
      <div className="cmp">
        <div className="card"><h3>Processor</h3><Chart pts={hist.map((h) => ({ t: h.t, v: h.cpu }))} max={100} say={(v) => v.toFixed(0) + "%"} /></div>
        <div className="card"><h3>Memory</h3><Chart pts={hist.map((h) => ({ t: h.t, v: (h.mem / 100) * (app?.sys?.memTotal ?? 0) }))} max={app?.sys?.memTotal ?? 1} say={(v) => (v / 1e9).toFixed(1) + " GB"} /></div>
      </div>
      <h4 className="muted" style={{ margin: "22px 0 8px", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase" }}>AI programs in this recording</h4>
      <div className="grid-cards">
        {[...byActor.values()].map((a) => (
          <div className="card" key={a.label}>
            <div className="row"><h3><ProviderIcon provider={a.provider} size={24} />{a.label}</h3><span className="mono muted">{a.pts.at(-1)?.cpu.toFixed(1)}% · {bytes(a.pts.at(-1)?.ws ?? 0)}</span></div>
            <Chart pts={a.pts.map((p) => ({ t: p.t, v: p.cpu }))} max={Math.max(5, Math.ceil(Math.max(...a.pts.map((p) => p.cpu)) / 5) * 5)} say={(v) => v.toFixed(v < 10 ? 1 : 0) + "%"} color={agentColor("x", a.provider)} />
          </div>
        ))}
        {!byActor.size && <div className="callout">No AI program was running in this recording.</div>}
      </div>
      <p className="faint" style={{ marginTop: 14, fontSize: 11.5 }}>Measured every 2 seconds.</p>
    </div>
  );
}

// ===================================================================== Settings

import type { HomeWidgets, LayoutPrefs } from "../lib/layout";

type SettingsArea = "roots" | "retention" | "updates" | "startup" | "appearance" | "layout" | "export";
type SettingsFeedback = { area: SettingsArea; tone: FeedbackTone; text: string };

const SETTINGS_SECTIONS: [string, string][] = [
  ["settings-recording", "Recording & privacy"],
  ["settings-appearance", "Appearance & layout"],
  ["settings-system", "System & updates"],
  ["settings-export", "Export"],
];

export function SettingsView({ app, refresh, events, isDemo, onTheme, layout, onLayout, onResetLayout, say }: {
  app: AppState | null; refresh: () => void; events: XEvent[]; isDemo: boolean; onTheme: (k: string, v: string) => void;
  layout?: LayoutPrefs; onLayout?: (patch: Partial<LayoutPrefs>) => void; onResetLayout?: () => void; say?: (m: string) => void;
}) {
  const [exp, setExp] = useState<{ format: string; content: string } | null>(null);
  const modal = useModalFocus<HTMLDivElement>(!!exp);
  const [publicDemo, setPublicDemo] = useState(true);
  const [feedback, setFeedback] = useState<SettingsFeedback | null>(null);
  const [busy, setBusy] = useState<Partial<Record<SettingsArea, boolean>>>({});
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "dark");
  const [contrast, setContrast] = useState(() => document.documentElement.dataset.contrast || "normal");
  const [motion, setMotion] = useState(() => document.documentElement.dataset.motion || "full");
  const notifyLocal = (area: SettingsArea, tone: FeedbackTone, text: string) => {
    setFeedback({ area, tone, text });
    say?.(text);
  };
  const report = (area: SettingsArea, e: unknown) => {
    notifyLocal(area, "err", plainErr(e));
  };
  const setAreaBusy = (area: SettingsArea, on: boolean) => setBusy((prev) => ({ ...prev, [area]: on }));
  const setOpt = (k: "theme" | "contrast" | "motion", v: string) => {
    if (k === "theme") setTheme(v);
    if (k === "contrast") setContrast(v);
    if (k === "motion") setMotion(v);
    onTheme(k, v);
    const label = k === "theme" ? "Theme" : k === "contrast" ? "Contrast" : "Motion";
    setFeedback({ area: "appearance", tone: "ok", text: `${label} saved as ${v}.` });
  };
  const updateLayoutPref = (patch: Partial<LayoutPrefs>, text: string) => {
    onLayout?.(patch);
    setFeedback({ area: "layout", tone: "ok", text });
  };
  const jumpTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const areaFeedback = (area: SettingsArea) =>
    feedback?.area === area ? <FeedbackBar tone={feedback.tone} text={feedback.text} onDismiss={() => setFeedback(null)} /> : null;
  useEffect(() => {
    if (!exp) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setExp(null); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [exp]);
  const updateStateText = ({
    checking: "Looking for a new one...",
    current: "It is the newest.",
    available: `Version ${app?.update?.version} is ready to download.`,
    downloading: `Downloading, ${app?.update?.percent}%.`,
    ready: "The new version is ready. X-RAY closes and opens again to install it.",
    error: app?.update?.problem,
  } as Record<string, string | undefined>)[app?.update?.state ?? ""] ?? "";
  return (
    <div className="view settings-view">
      <h2>Settings</h2>
      <p className="lede">Recordings stay on this computer. Only a phone you pair can see live activity.</p>

      <nav className="settings-nav" aria-label="Settings sections">
        {SETTINGS_SECTIONS.map(([id, label]) => (
          <button key={id} type="button" className="btn small" onClick={() => jumpTo(id)}>{label}</button>
        ))}
      </nav>

      <div className="settings-sections">
        <section id="settings-recording" className="settings-section" aria-labelledby="settings-h-recording">
          <div className="settings-sec-head">
            <h3 id="settings-h-recording">Recording & privacy</h3>
            <p className="muted">Choose which folders, retention window, and browser tabs X-RAY can observe.</p>
          </div>
          <div className="settings-grid">
            <div className="card settings-card">
              <div className="row">
                <h4>Folders to watch</h4>
                <span className="badge">{(app?.settings.roots ?? []).length}</span>
              </div>
              <div className="note">X-RAY never records files outside these folders.</div>
              <div className="settings-roots">
                {(app?.settings.roots ?? []).length === 0 && <span className="muted">No folders selected yet.</span>}
                {(app?.settings.roots ?? []).map((r) => (
                  <div key={r} className="root-chip">
                    <span className="root-path">{r}</span>
                    {(app?.settings.roots.length ?? 0) > 1 && (
                      <button type="button" className="btn ghost small" disabled={busy.roots} aria-label={`Remove ${r}`} onClick={async () => {
                        if (!app) return;
                        setAreaBusy("roots", true);
                        try {
                          await api.saveSetup({ ...app.settings, roots: app.settings.roots.filter((x) => x !== r) });
                          refresh();
                          notifyLocal("roots", "ok", `Removed ${r}.`);
                        } catch (e) { report("roots", e); }
                        finally { setAreaBusy("roots", false); }
                      }}>×</button>
                    )}
                  </div>
                ))}
              </div>
              <div className="settings-card-foot">
                <div className="actions">
                  <button type="button" className="btn small" disabled={busy.roots} onClick={async () => {
                    setAreaBusy("roots", true);
                    try {
                      const p = await api.pickRoot();
                      if (!p || !app) return;
                      if (app.settings.roots.includes(p)) {
                        notifyLocal("roots", "info", `${p} is already watched.`);
                        return;
                      }
                      await api.saveSetup({ ...app.settings, roots: [...app.settings.roots, p] });
                      refresh();
                      notifyLocal("roots", "ok", `Added ${p}.`);
                    } catch (e) { report("roots", e); }
                    finally { setAreaBusy("roots", false); }
                  }}>{busy.roots ? "Saving..." : "Add folder..."}</button>
                </div>
                <div className="note">Changes apply to your next recording.</div>
                {areaFeedback("roots")}
              </div>
            </div>

            <div className="card settings-card">
              <div className="row">
                <h4>Keep recordings</h4>
                <span className="badge mono">{(app?.stats.stored ?? 0).toLocaleString()} events</span>
              </div>
              <div className="note">Older recordings are deleted first, after this many days or at 500 MB.</div>
              <div className="settings-row">
                <label className="settings-row-label" htmlFor="settings-retention">Retention period</label>
                <div className="settings-row-ctrl">
                  <select id="settings-retention" className="btn small" disabled={busy.retention} aria-label="Retention period" value={app?.settings.retentionDays ?? 7} onChange={async (e) => {
                    const days = Number(e.target.value);
                    setAreaBusy("retention", true);
                    try {
                      await api.setRetention(days);
                      refresh();
                      notifyLocal("retention", "ok", `Keeping recordings for ${days} ${days === 1 ? "day" : "days"}.`);
                    } catch (e2) { report("retention", e2); }
                    finally { setAreaBusy("retention", false); }
                  }}>
                    {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} {d === 1 ? "day" : "days"}</option>)}
                  </select>
                </div>
              </div>
              <div className="settings-card-foot">
                <div className="actions">
                  <button type="button" className="btn small danger" disabled={busy.retention} onClick={async () => {
                    setAreaBusy("retention", true);
                    try {
                      if (!(await api.purge())) return;
                      refresh();
                      notifyLocal("retention", "ok", "Deleted all recordings.");
                    } catch (e) { report("retention", e); }
                    finally { setAreaBusy("retention", false); }
                  }}>Delete all recordings...</button>
                </div>
                {areaFeedback("retention")}
              </div>
            </div>

            <BrowserCard enabled={app?.settings.browserEnabled ?? false} status={app?.collectors.find((c) => c.id === "browser")} />
          </div>
        </section>

        <section id="settings-appearance" className="settings-section" aria-labelledby="settings-h-appearance">
          <div className="settings-sec-head">
            <h3 id="settings-h-appearance">Appearance & layout</h3>
            <p className="muted">Changes apply immediately and are saved on this computer.</p>
          </div>
          <div className="settings-grid">
            <div className="card settings-card">
              <h4>Appearance</h4>
              <div className="settings-rows">
                <div className="settings-row">
                  <span className="settings-row-label">Theme</span>
                  <div className="settings-row-ctrl">
                    <div className="seg" role="group" aria-label="Theme">
                      <button type="button" aria-pressed={theme === "dark"} onClick={() => setOpt("theme", "dark")}>Dark</button>
                      <button type="button" aria-pressed={theme === "light"} onClick={() => setOpt("theme", "light")}>Light</button>
                    </div>
                  </div>
                </div>
                <div className="settings-row">
                  <span className="settings-row-label">Contrast</span>
                  <div className="settings-row-ctrl">
                    <div className="seg" role="group" aria-label="Contrast">
                      <button type="button" aria-pressed={contrast === "normal"} onClick={() => setOpt("contrast", "normal")}>Normal</button>
                      <button type="button" aria-pressed={contrast === "high"} onClick={() => setOpt("contrast", "high")}>High</button>
                    </div>
                  </div>
                </div>
                <div className="settings-row">
                  <span className="settings-row-label">Motion</span>
                  <div className="settings-row-ctrl">
                    <div className="seg" role="group" aria-label="Motion">
                      <button type="button" aria-pressed={motion === "full"} onClick={() => setOpt("motion", "full")}>Full</button>
                      <button type="button" aria-pressed={motion === "reduced"} onClick={() => setOpt("motion", "reduced")}>Reduced</button>
                    </div>
                  </div>
                </div>
              </div>
              {areaFeedback("appearance")}
            </div>

            {layout && onLayout && (
              <div className="card settings-card">
                <h4>Layout & dashboard</h4>
                <div className="settings-rows">
                  <div className="settings-row">
                    <span className="settings-row-label">Density</span>
                    <div className="settings-row-ctrl">
                      <div className="seg" role="group" aria-label="Density">
                        <button type="button" aria-pressed={layout.density === "comfortable"} onClick={() => updateLayoutPref({ density: "comfortable" }, "Density set to comfortable.")}>Comfortable</button>
                        <button type="button" aria-pressed={layout.density === "compact"} onClick={() => updateLayoutPref({ density: "compact" }, "Density set to compact.")}>Compact</button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-row">
                    <span className="settings-row-label">Map detail</span>
                    <div className="settings-row-ctrl">
                      <div className="seg" role="group" aria-label="Map detail">
                        <button type="button" aria-pressed={layout.mapDetail === "compact"} onClick={() => updateLayoutPref({ mapDetail: "compact" }, "Map detail set to compact.")}>Compact</button>
                        <button type="button" aria-pressed={layout.mapDetail === "balanced"} onClick={() => updateLayoutPref({ mapDetail: "balanced" }, "Map detail set to balanced.")}>Balanced</button>
                        <button type="button" aria-pressed={layout.mapDetail === "detailed"} onClick={() => updateLayoutPref({ mapDetail: "detailed" }, "Map detail set to detailed.")}>Detailed</button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-row">
                    <span className="settings-row-label">Sidebar</span>
                    <div className="settings-row-ctrl">
                      <div className="seg" role="group" aria-label="Sidebar">
                        <button type="button" aria-pressed={!layout.sidebarCollapsed} onClick={() => updateLayoutPref({ sidebarCollapsed: false }, "Sidebar expanded.")}>Open</button>
                        <button type="button" aria-pressed={layout.sidebarCollapsed} onClick={() => updateLayoutPref({ sidebarCollapsed: true }, "Sidebar collapsed.")}>Compact</button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-row">
                    <label className="settings-row-label" htmlFor="settings-default-tab">Start page</label>
                    <div className="settings-row-ctrl">
                      <select id="settings-default-tab" className="btn small" aria-label="Default landing page" value={layout.defaultTab} onChange={(e) => updateLayoutPref({ defaultTab: e.target.value }, "Start page saved.")}>
                        {PAGES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
                <div className="settings-card-foot">{areaFeedback("layout")}</div>
              </div>
            )}

            {layout && onLayout && (
              <div className="card settings-card">
                <h4>Home and menu</h4>
                <div className="settings-subblock">
                  <div className="settings-row-label" style={{ marginBottom: 6 }}>Home panels</div>
                  <PanelChooser widgets={layout.homeWidgets} order={layout.homeOrder}
                    onToggle={(k) => updateLayoutPref({ homeWidgets: { ...layout.homeWidgets, [k]: !layout.homeWidgets[k] } }, `${PANELS[k]} ${layout.homeWidgets[k] ? "hidden" : "shown"}.`)}
                    onOrder={(homeOrder) => updateLayoutPref({ homeOrder }, "Order saved.")} />
                </div>
                <div className="settings-subblock">
                  <div className="settings-row-label" style={{ marginBottom: 6 }}>Pages in the menu</div>
                  <div className="page-chooser">
                    {PAGES.filter(([id]) => !FIXED_PAGES.includes(id)).map(([id, name]) => { const on = !layout.hiddenPages.includes(id); return (
                      <label key={id} className="filter-row">
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => updateLayoutPref({ hiddenPages: on ? [...layout.hiddenPages, id] : layout.hiddenPages.filter((x) => x !== id) }, `${name} ${on ? "left out of the menu" : "is in the menu"}.`)} />
                        <span className={"check " + (on ? "on" : "")} aria-hidden="true" /><span>{name}</span>
                      </label>); })}
                  </div>
                  <p className="muted" style={{ margin: "8px 0 0", fontSize: 12 }}>Search (Ctrl K) still finds every page.</p>
                </div>
                <div className="settings-card-foot">
                  {onResetLayout && (
                    <div className="actions">
                      <button type="button" className="btn small" onClick={() => { onResetLayout(); notifyLocal("layout", "ok", "Layout and panel sizes reset to defaults."); }}>Reset layout & sizes</button>
                    </div>
                  )}
                  
                </div>
              </div>
            )}
          </div>
        </section>

        <section id="settings-system" className="settings-section" aria-labelledby="settings-h-system">
          <div className="settings-sec-head">
            <h3 id="settings-h-system">System & updates</h3>
            <p className="muted">Control version checks, startup behavior, and the guided tour.</p>
          </div>
          <div className="settings-grid">
            <div className="card settings-card">
              <div className="row">
                <h4>Updates</h4>
                {app?.version && <span className="badge mono">{app.version}</span>}
              </div>
              <div className="note">You have version {app?.version}.{updateStateText ? ` ${updateStateText}` : ""}</div>
              <label className="filter-row settings-check-row">
                <input type="checkbox" className="sr-only" checked={app?.settings.autoUpdate ?? true} onChange={(e) => {
                  const checked = e.target.checked;
                  void api.updateAuto(checked).then(() => notifyLocal("updates", "ok", checked ? "Automatic update checks enabled." : "Automatic update checks disabled.")).catch((err) => report("updates", err));
                }} />
                <span className={"check " + (app?.settings.autoUpdate ?? true ? "on" : "")} aria-hidden="true" />
                <span>Check by itself every few hours</span>
              </label>
              <div className="note">It asks GitHub for the newest version number and sends nothing about you.</div>
              <div className="settings-card-foot">
                <div className="actions">
                  {app?.update?.state === "available"
                    ? <button type="button" className="btn small primary" disabled={busy.updates} onClick={() => { setAreaBusy("updates", true); void api.updateGet().catch((e) => report("updates", e)).finally(() => setAreaBusy("updates", false)); }}>Download it</button>
                    : app?.update?.state === "ready"
                      ? <button type="button" className="btn small primary" disabled={busy.updates} onClick={() => { setAreaBusy("updates", true); void api.updateInstall().catch((e) => report("updates", e)).finally(() => setAreaBusy("updates", false)); }}>Restart to update</button>
                      : <button type="button" className="btn small" disabled={busy.updates || app?.update?.state === "checking" || app?.update?.state === "downloading"} onClick={() => { setAreaBusy("updates", true); void api.updateCheck().then(() => setFeedback({ area: "updates", tone: "info", text: "Checking for updates..." })).catch((e) => report("updates", e)).finally(() => setAreaBusy("updates", false)); }}>Check for updates</button>}
                  <button type="button" className="btn small" onClick={() => window.dispatchEvent(new Event("xray:tour"))}>Show the tour again</button>
                </div>
                {areaFeedback("updates")}
              </div>
            </div>

            <div className="card settings-card">
              <div className="row">
                <h4>Start with {MAC ? "your Mac" : "Windows"}</h4>
                <span className={"badge " + (app?.startup.verified ? "ok" : app?.startup.requested ? "limited" : "")}>{app?.startup.verified ? "verified" : app?.startup.requested ? "pending / not verified" : "off"}</span>
              </div>
              <div className="note">Opens X-RAY when you sign in. Only for your own account.</div>
              <div className="settings-card-foot">
                <div className="actions">
                  <button type="button" className="btn small" disabled={busy.startup} onClick={async () => {
                    setAreaBusy("startup", true);
                    try {
                      const r = await api.setStartup(!app?.settings.launchAtLogin);
                      const text = r.note || (r.verified ? "Startup entry registered and verified." : r.requested ? "Requested, but the OS did not confirm it." : "Startup entry removed.");
                      notifyLocal("startup", r.requested && !r.verified ? "info" : "ok", text);
                      refresh();
                    } catch (e) { report("startup", e); }
                    finally { setAreaBusy("startup", false); }
                  }}>{busy.startup ? "Updating..." : app?.settings.launchAtLogin ? "Disable" : "Enable"}</button>
                </div>
                {areaFeedback("startup")}
              </div>
            </div>
          </div>
        </section>

        <section id="settings-export" className="settings-section" aria-labelledby="settings-h-export">
          <div className="settings-sec-head">
            <h3 id="settings-h-export">Export</h3>
            <p className="muted">Save what you are looking at as a local report. You preview it before anything is written.</p>
          </div>
          <div className="settings-grid single">
            <div className="card settings-card">
              <div className="row">
                <h4>Current view report</h4>
                <span className="badge mono">{events.length.toLocaleString()} events</span>
              </div>
              <label className="filter-row settings-check-row">
                <input type="checkbox" className="sr-only" checked={publicDemo} onChange={(e) => setPublicDemo(e.target.checked)} />
                <span className={"check " + (publicDemo ? "on" : "")} aria-hidden="true" />
                <span>Hide names, paths and websites</span>
              </label>
              {isDemo && <div className="note">Current view is DEMO data; exports are labelled as such.</div>}
              {!events.length && <div className="note">Open a recording or try the demo to export events.</div>}
              <div className="settings-card-foot">
                <div className="actions">
                  <button type="button" className="btn small" disabled={!events.length || busy.export} onClick={async () => {
                    setAreaBusy("export", true);
                    try { setExp(await api.exportPreview({ events, publicDemo, format: "json" })); }
                    catch (e) { report("export", e); }
                    finally { setAreaBusy("export", false); }
                  }}>Preview JSON</button>
                  <button type="button" className="btn small" disabled={!events.length || busy.export} onClick={async () => {
                    setAreaBusy("export", true);
                    try { setExp(await api.exportPreview({ events, publicDemo, format: "html" })); }
                    catch (e) { report("export", e); }
                    finally { setAreaBusy("export", false); }
                  }}>Preview HTML report</button>
                </div>
                {areaFeedback("export")}
              </div>
            </div>
          </div>
        </section>
      </div>
      {exp && (
        <div className="overlay" onClick={() => setExp(null)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setExp(null); } }}>
          <div ref={modal} className="modal" role="dialog" aria-modal="true" aria-label="Export preview" onClick={(e) => e.stopPropagation()}>
            <h2>Export preview</h2>
            <p className="muted">This is exactly what will be written. Nothing leaves your computer unless you share the file.</p>
            <pre className="code">{exp.content.slice(0, 60_000)}{exp.content.length > 60_000 ? "\n…" : ""}</pre>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12, flexWrap: "wrap" }}>
              <button type="button" className="btn ghost" onClick={() => setExp(null)}>Cancel</button>
              <button type="button" className="btn primary" disabled={busy.export} onClick={async () => {
                setAreaBusy("export", true);
                try {
                  const p = await api.exportSave(exp);
                  setExp(null);
                  if (p) notifyLocal("export", "ok", "Saved " + p);
                } catch (e) { report("export", e); }
                finally { setAreaBusy("export", false); }
              }}>Save…</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
