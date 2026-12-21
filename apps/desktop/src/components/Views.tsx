import { useModalFocus } from "../lib/useModalFocus";
import { Icon, ProviderIcon } from "./Icon";
import { fileIcon, nodeIcon } from "../lib/iconKey";
import { useEffect, useMemo, useState } from "react";
import type { XEvent } from "@xray/schema";
import { sessionStats, diffStates, reduce, ts, type GraphState, type GNode } from "@xray/graph";
import { agentColor } from "../lib/colors";
import type { Recording } from "../lib/usePane";
import type { Selection } from "./Inspector";
import { RemoteCard } from "./RemoteCard";
import { BrowserCard } from "./BrowserCard";
import { api, type AppState } from "../lib/api";

const bytes = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(2) + " GB" : n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : n > 1e3 ? (n / 1e3).toFixed(1) + " KB" : Math.round(n) + " B");
const hms = (t: number) => (t ? new Date(t).toLocaleTimeString([], { hour12: false }) : "—");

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
  const heat = (v: number) => `color-mix(in srgb, ${metric === "reads" ? "#3DD6F5" : "#F5A35C"} ${Math.round(12 + (v / maxV) * 70)}%, #0D0F14)`;
  return (
    <div className="view">
      <h2>File intelligence</h2>
      <p className="lede">Files observed inside your authorized roots. Reads are only shown where a provider reported them or a native collector saw them — the portable watcher sees changes, not reads. Line counts come from provider-reported edits or Git diffs, never from byte counts.</p>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
        <div className="seg">
          {(["writes", "reads", "lines"] as const).map((m) => <button key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}>{m === "lines" ? "changed lines" : m}</button>)}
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
      <table className="data" style={{ marginTop: 18 }}>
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
      <h2>Internet & tool observatory</h2>
      <p className="lede">A connection is not a search, an upload or a successful request. Searches and pages appear only when an AI reports them or the browser extension sees them in a tab you switched on. "What it is" is worked out on this computer from the address: it names who runs the network, not the page that was used.</p>
      <div className="cmp">
        <div className="card">
          <h3>Connections <span className="badge">{hosts.length}</span></h3>
          <table className="data" style={{ marginTop: 8 }}>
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
        <table className="data" style={{ marginTop: 8 }}>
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
      <p className="lede">Side-by-side metrics come only from recorded evidence. No leaderboard: sessions doing different tasks are not comparable, and differing evidence coverage is shown rather than hidden.</p>
      <div className="seg" style={{ marginBottom: 14 }}>
        <button aria-pressed={mode === "sessions"} onClick={() => setMode("sessions")}>Two sessions</button>
        <button aria-pressed={mode === "time"} onClick={() => setMode("time")}>Two timestamps</button>
        <button aria-pressed={mode === "recordings"} onClick={() => setMode("recordings")}>Two recordings</button>
      </div>
      {mode === "sessions" && (
        <div className="card">
          <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
            <select value={a} onChange={(e) => setA(e.target.value)} className="btn" aria-label="First session">{stats.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
            <span className="muted" style={{ alignSelf: "center" }}>vs</span>
            <select value={b} onChange={(e) => setB(e.target.value)} className="btn" aria-label="Second session">{stats.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </div>
          {A && B ? (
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
          ) : <div className="note">Need at least two sessions in the current view.</div>}
        </div>
      )}
      {mode === "time" && rec && (
        <div className="card">
          <label className="muted">Baseline time <input type="range" min={0} max={1} step={0.001} value={frac} onChange={(e) => setFrac(Number(e.target.value))} style={{ width: 380, verticalAlign: "middle" }} /></label>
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

// ===================================================================== Integrations & coverage

export function IntegrationsView({ app, refresh }: { app: AppState | null; refresh: () => void }) {
  const [importNote, setImportNote] = useState({ provider: "", message: "" });
  const selectArtifacts = async (provider: import("@xray/engine").ImportProvider) => {
    try {
      const { count, captureId } = await api.importArtifacts({ provider });
      const destination = captureId === app?.capture.captureId ? "live capture" : "Imported · " + provider;
      setImportNote({ provider, message: count
        ? "Imported " + count + (count === 1 ? " event into " : " events into ") + destination + "."
        : "No events imported." });
      if (count) refresh();
    } catch {
      setImportNote({ provider, message: "Couldn’t import the selected files." });
    }
  };
  const [cards, setCards] = useState<any[]>([]);
  const [preview, setPreview] = useState<{ root: string; path: string; before: string; after: string; alreadyInstalled: boolean } | null>(null);
  const modal = useModalFocus<HTMLDivElement>(!!preview);
  const [msg, setMsg] = useState("");
  useEffect(() => { api.integrations().then(setCards).catch(() => setCards([])); }, []);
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
      <h2>Integrations & coverage</h2>
      <p className="lede">“Installed” is not “subscribed”, and “running” is not “working”. Each source states exactly what it can and cannot see.</p>
      <h4 className="muted" style={{ margin: "6px 0 8px", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase" }}>Collectors</h4>
      <div className="grid-cards">
        {(app?.collectors ?? []).map((c) => (
          <div className="card" key={c.id}>
            <div className="row"><h3>{c.label}</h3><span className={"badge " + stateCls(c.state)}>{c.state.replace("_", " ")}</span></div>
            {c.detail && <div className="note mono">{c.detail}</div>}
            {c.capabilities.length > 0 && <ul>{c.capabilities.map((x) => <li key={x}>{x}</li>)}</ul>}
            {c.limitations.length > 0 && <div className="note">Limits: {c.limitations.join(" · ")}</div>}
            <div className="note mono">{c.events} events{c.lastEventAt ? ` · last ${hms(Date.parse(c.lastEventAt))}` : ""}</div>
          </div>
        ))}
      </div>
      <h4 className="muted" style={{ margin: "22px 0 8px", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase" }}>AI clients on this computer</h4>
      <div className="grid-cards">
        {cards.map((c) => (
          <div className="card" key={c.provider}>
            <div className="row"><h3><ProviderIcon provider={c.provider} size={24} />{c.name}</h3><span className={"badge " + stateCls(c.state)}>{c.state.replace("_", " ")}</span></div>
            <div className="note mono">{c.version ?? ""} {c.executable ?? "not found"}</div>
            <div className="note"><b>Integration:</b> {c.integration} · <b>Data:</b> {c.dataSource}</div>
            <ul>{c.capabilities.map((x: string) => <li key={x}>{x}</li>)}</ul>
            {c.note && <div className="note">{c.note}</div>}
            {["antigravity", "claude-code", "codex"].includes(c.provider) && <>
              <button className={c.provider === "antigravity" ? "btn primary" : "btn small"}
                onClick={() => void selectArtifacts(c.provider)}>Import artifacts…</button>
              <div className="note">Only files you select are read; X-RAY keeps titles, checklist lines and diff statistics — not file contents.</div>
              {importNote.provider === c.provider && <div role="status" className="note">{importNote.message}</div>}
            </>}
            {c.provider === "claude-code" && c.state !== "not_installed" && (
              <div style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap" }}>
                {roots.length === 0 && <span className="note">Authorize a project folder first (Settings).</span>}
                {roots.map((r) => (
                  <button key={r} className="btn small" onClick={async () => { try { setPreview({ root: r, ...(await api.hookPreview(r)) }); } catch (e) { setMsg(String(e)); } }}>Preview setup · {r.split(/[\\/]/).pop()}</button>
                ))}
              </div>
            )}
            {c.provider === "codex" && c.state !== "not_installed" && (
              <pre className="code" style={{ marginTop: 10 }}>node adapters/codex/xray-codex.mjs exec -C &lt;project&gt; "&lt;task&gt;"</pre>
            )}
          </div>
        ))}
      </div>
      {msg && <div className="callout err" style={{ marginTop: 12 }}>{msg}</div>}
      {preview && (
        <div className="overlay" onClick={() => setPreview(null)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setPreview(null); } }}>
          <div ref={modal} className="modal" role="dialog" aria-modal="true" aria-label="Claude Code hook setup preview" onClick={(e) => e.stopPropagation()}>
            <h2>Claude Code hook — setup preview</h2>
            <p className="muted">X-RAY will append observer-only hook entries to <span className="mono">{preview.path}</span> (project-local, not committed by default). Existing hooks are kept. The hook fails open: it never blocks, approves or denies a tool call, makes no remote calls and times out in under 1.5 s. A backup of the current file is written first.</p>
            {preview.alreadyInstalled ? <div className="callout">Already installed for this project.</div> : <pre className="code">{preview.after}</pre>}
            <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
              <button className="btn ghost" onClick={() => setPreview(null)}>Cancel</button>
              {preview.alreadyInstalled
                ? <button className="btn danger" onClick={async () => { try { await api.hookRemove(preview.root); setPreview(null); setMsg("Hook removed."); refresh(); } catch (e) { setMsg(String(e)); } }}>Remove integration</button>
                : <button className="btn primary" onClick={async () => { try { const r = await api.hookInstall(preview.root); setPreview(null); setMsg(r.installed ? `Installed. Backup: ${r.backup ?? "none (new file)"}. Start a new Claude Code session in that project to see events.` : "Install could not be verified."); refresh(); } catch (e) { setMsg(String(e)); } }}>Install for this project</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ===================================================================== Hardware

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
  const spark = (pts: number[], color: string, max = 100) => {
    if (pts.length < 2) return <div className="faint" style={{ height: 64, display: "grid", placeItems: "center" }}>collecting…</div>;
    const w = 400, h = 64;
    const d = pts.map((v, i) => `${(i / (pts.length - 1)) * w},${h - (Math.min(max, v) / max) * (h - 6) - 3}`).join(" ");
    return <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true"><polyline points={`0,${h} ${d} ${w},${h}`} fill={color} opacity=".12" /><polyline points={d} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" /></svg>;
  };
  const gpu = app?.gpu;
  return (
    <div className="view">
      <h2>Hardware</h2>
      <p className="lede">Device-level metrics describe the whole computer, not any one agent. Per-process CPU and memory are attributed only where the OS reports them for that exact process (children are not included). Unsupported sensors are shown as unavailable — never estimated.</p>
      <div className="stat-grid" style={{ marginBottom: 12 }}>
        <div className="stat"><div className="v">{app?.sys ? app.sys.cpuPct.toFixed(1) + "%" : "—"}</div><div className="l">CPU (device)</div></div>
        <div className="stat"><div className="v">{app?.sys ? bytes(app.sys.memUsed) : "—"}</div><div className="l">Memory used of {app?.sys ? bytes(app.sys.memTotal) : "—"}</div></div>
        <div className="stat"><div className="v">{gpu ? gpu.util + "%" : "—"}</div><div className="l">{gpu ? gpu.name : "GPU: unavailable (no supported vendor CLI found)"}</div></div>
        <div className="stat"><div className="v">{gpu?.temp != null ? gpu.temp + " °C" : "—"}</div><div className="l">{gpu?.temp != null ? "GPU temperature (device)" : "Temperature: unavailable"}</div></div>
      </div>
      <div className="cmp">
        <div className="card"><h3>Device CPU</h3>{spark(hist.map((h) => h.cpu), "#7AA2FF")}</div>
        <div className="card"><h3>Device memory</h3>{spark(hist.map((h) => h.mem), "#9B7BFF")}</div>
      </div>
      <h4 className="muted" style={{ margin: "22px 0 8px", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase" }}>AI processes (recorded samples in this view)</h4>
      <div className="grid-cards">
        {[...byActor.values()].map((a) => (
          <div className="card" key={a.label}>
            <div className="row"><h3><ProviderIcon provider={a.provider} size={24} />{a.label}</h3><span className="mono muted">{a.pts.at(-1)?.cpu.toFixed(1)}% · {bytes(a.pts.at(-1)?.ws ?? 0)}</span></div>
            {spark(a.pts.map((p) => p.cpu), agentColor("x", a.provider), Math.max(10, ...a.pts.map((p) => p.cpu)))}
          </div>
        ))}
        {!byActor.size && <div className="callout">No per-process samples in this recording. They are collected while capture is running and an AI client process is detected.</div>}
      </div>
      <p className="faint" style={{ marginTop: 14, fontSize: 11.5 }}>{state.nodes.size} entities in view · sampling every 2 s · no overclocking, fan control or tuning.</p>
    </div>
  );
}

// ===================================================================== Settings

export function SettingsView({ app, refresh, events, isDemo, onTheme }: { app: AppState | null; refresh: () => void; events: XEvent[]; isDemo: boolean; onTheme: (k: string, v: string) => void }) {
  const [exp, setExp] = useState<{ format: string; content: string } | null>(null);
  const modal = useModalFocus<HTMLDivElement>(!!exp);
  const [publicDemo, setPublicDemo] = useState(true);
  const [note, setNote] = useState("");
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "dark");
  const [contrast, setContrast] = useState(() => document.documentElement.dataset.contrast || "normal");
  const [motion, setMotion] = useState(() => document.documentElement.dataset.motion || "full");
  const setOpt = (k: "theme" | "contrast" | "motion", v: string) => {
    if (k === "theme") setTheme(v);
    if (k === "contrast") setContrast(v);
    if (k === "motion") setMotion(v);
    onTheme(k, v);
  };
  useEffect(() => {
    if (!exp) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setExp(null); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [exp]);
  return (
    <div className="view">
      <h2>Settings & privacy</h2>
      <p className="lede">Recordings stay on this computer. Only paired phones can receive live activity when sharing is enabled. Excluded data is dropped before storage — filters in the UI only hide.</p>
      <div className="grid-cards">
        <div className="card">
          <h3>Authorized roots</h3>
          <div className="note">File events outside these folders are never stored.</div>
          <div style={{ marginTop: 8 }}>{(app?.settings.roots ?? []).map((r) => <div key={r} className="root-chip">{r}</div>)}</div>
          <button className="btn small" style={{ marginTop: 8 }} onClick={async () => { const p = await api.pickRoot(); if (p && app) { await api.saveSetup({ ...app.settings, roots: [...app.settings.roots, p] }); refresh(); } }}>Add folder…</button>
          <div className="note">Changes apply to the next capture.</div>
        </div>
        <BrowserCard enabled={app?.settings.browserEnabled ?? false} status={app?.collectors.find((c) => c.id === "browser")} />
        <RemoteCard enabled={app?.settings.remoteEnabled ?? false} />
        <div className="card">
          <h3>Start with Windows</h3>
          <div className="note">Uses the documented per-user startup entry. Capture policy is honoured on launch; nothing machine-wide is installed.</div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn small" onClick={async () => { const r = await api.setStartup(!app?.settings.launchAtLogin); setNote(r.note || (r.verified ? "Startup entry registered and verified." : r.requested ? "Requested, but the OS did not confirm it — status pending." : "Startup entry removed.")); refresh(); }}>{app?.settings.launchAtLogin ? "Disable" : "Enable"}</button>
            <span className={"badge " + (app?.startup.verified ? "ok" : app?.startup.requested ? "limited" : "")}>{app?.startup.verified ? "verified" : app?.startup.requested ? "pending / not verified" : "off"}</span>
          </div>
          {note && <div className="note">{note}</div>}
        </div>
        <div className="card">
          <h3>Retention</h3>
          <div className="note">Default 7 days or 500 MB of metadata, whichever comes first.</div>
          <div className="row" style={{ marginTop: 8 }}>
            <select className="btn small" aria-label="Retention period" value={app?.settings.retentionDays ?? 7} onChange={async (e) => { await api.setRetention(Number(e.target.value)); refresh(); }}>
              {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
            <span className="mono muted">{app?.stats.stored ?? 0} events stored</span>
          </div>
          <button className="btn small danger" style={{ marginTop: 10 }} onClick={async () => { await api.purge(); refresh(); }}>Purge all data…</button>
        </div>
        <div className="card">
          <h3>Appearance & accessibility</h3>
          <div className="row" style={{ marginTop: 8 }}><span className="muted">Theme</span><div className="seg" role="group" aria-label="Theme"><button aria-pressed={theme === "dark"} onClick={() => setOpt("theme", "dark")}>Dark</button><button aria-pressed={theme === "light"} onClick={() => setOpt("theme", "light")}>Light</button></div></div>
          <div className="row" style={{ marginTop: 8 }}><span className="muted">Contrast</span><div className="seg" role="group" aria-label="Contrast"><button aria-pressed={contrast === "normal"} onClick={() => setOpt("contrast", "normal")}>Normal</button><button aria-pressed={contrast === "high"} onClick={() => setOpt("contrast", "high")}>High</button></div></div>
          <div className="row" style={{ marginTop: 8 }}><span className="muted">Motion</span><div className="seg" role="group" aria-label="Motion"><button aria-pressed={motion === "full"} onClick={() => setOpt("motion", "full")}>Full</button><button aria-pressed={motion === "reduced"} onClick={() => setOpt("motion", "reduced")}>Reduced</button></div></div>
        </div>
        <div className="card">
          <h3>Export</h3>
          <div className="note">Versioned JSON or a standalone HTML report of the current view. Preview before anything is saved. Public-demo mode strips usernames, full paths, identifiers, hostnames, prompts and free text.</div>
          <label className="row" style={{ marginTop: 8, justifyContent: "flex-start", gap: 8, cursor: "pointer" }}>
            <input type="checkbox" className="sr-only" checked={publicDemo} onChange={(e) => setPublicDemo(e.target.checked)} />
            <span className={"check " + (publicDemo ? "on" : "")} aria-hidden="true" /> Public-demo sanitization
          </label>
          <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
            <button className="btn small" disabled={!events.length} onClick={async () => { try { setExp(await api.exportPreview({ events, publicDemo, format: "json" })); } catch (e) { setNote(String(e)); } }}>Preview JSON</button>
            <button className="btn small" disabled={!events.length} onClick={async () => { try { setExp(await api.exportPreview({ events, publicDemo, format: "html" })); } catch (e) { setNote(String(e)); } }}>Preview HTML report</button>
          </div>
          {isDemo && <div className="note">Current view is DEMO data; exports are labelled as such.</div>}
        </div>
      </div>
      {exp && (
        <div className="overlay" onClick={() => setExp(null)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setExp(null); } }}>
          <div ref={modal} className="modal" role="dialog" aria-modal="true" aria-label="Export preview" onClick={(e) => e.stopPropagation()}>
            <h2>Export preview</h2>
            <p className="muted">This is exactly what will be written. Nothing leaves your computer unless you share the file.</p>
            <pre className="code">{exp.content.slice(0, 60_000)}{exp.content.length > 60_000 ? "\n…" : ""}</pre>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
              <button className="btn ghost" onClick={() => setExp(null)}>Cancel</button>
              <button className="btn primary" onClick={async () => { try { const p = await api.exportSave(exp); setExp(null); if (p) setNote("Saved " + p); } catch (e) { setNote(String(e)); } }}>Save…</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
