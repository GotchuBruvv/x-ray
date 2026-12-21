import { saveAppearance } from "./lib/appearance";
import { nodeIcon } from "./lib/iconKey";
import { ProviderIcon } from "./components/Icon";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { XEvent } from "@xray/schema";
import { project, ts, type NodeType, type Filters, type GraphState } from "@xray/graph";
import { GraphCanvas } from "./components/GraphCanvas";
import { Timeline } from "./components/Timeline";
import { Inspector, type Selection } from "./components/Inspector";
import { FilesView, NetworkView, CompareView, IntegrationsView, HardwareView, SettingsView } from "./components/Views";
import { Logo, Setup, CommandPalette, type Command } from "./components/Chrome";
import { Recording, usePane, type PaneView } from "./lib/usePane";
import { api, hasBridge, type AppState, type CaptureRow } from "./lib/api";
import { agentColor } from "./lib/colors";

type Tab = "graph" | "files" | "network" | "compare" | "integrations" | "hardware" | "settings";
const TABS: [Tab, string][] = [["graph", "Live graph"], ["files", "Files"], ["network", "Network & tools"], ["compare", "Compare"], ["integrations", "Integrations"], ["hardware", "Hardware"], ["settings", "Settings"]];
const TYPE_FILTERS: [NodeType, string][] = [["process", "Processes"], ["tool", "Tools"], ["file", "Files"], ["host", "Hosts"], ["artifact", "Plans & artifacts"], ["repo", "Repositories"], ["web", "Searches & pages"]];

export default function App() {
  const [app, setApp] = useState<AppState | null>(null);
  const [tab, setTab] = useState<Tab>("graph");
  const [sel, setSel] = useState<Selection>(null);
  const [split, setSplit] = useState(false);
  const [palette, setPalette] = useState(false);
  const [captures, setCaptures] = useState<CaptureRow[]>([]);
  const [toast, setToast] = useState<string[]>([]);
  const [hiddenAgents, setHiddenAgents] = useState<Set<string>>(new Set());
  const [hiddenTypes, setHiddenTypes] = useState<Set<NodeType>>(new Set());
  const [minConf, setMinConf] = useState<"" | "exact" | "probable" | "ambiguous">("");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [fitSignal, setFitSignal] = useState(0);
  const [focusOn, setFocusOn] = useState<{ id: string; n: number } | null>(null);
  const zoomTo = (id: string) => {
    // an unopened search result is folded into its search: unfold it first
    const folded = [...fp.state.edges.values()].filter((e) => e.to === id && e.verb === "RETURNED").map((e) => `results:${e.from}`);
    if (folded.length) setExpanded((x) => new Set([...x, ...folded]));
    setTimeout(() => focusNode(id), folded.length ? 80 : 0);
  };
  const focusNode = (id: string) => setFocusOn((f) => ({ id, n: (f?.n ?? 0) + 1 }));
  const [showSetup, setShowSetup] = useState(false);
  const [, bump] = useState(0);
  const [reduced, setReduced] = useState(() => { const m = document.documentElement.dataset.motion; return m ? m === "reduced" : window.matchMedia("(prefers-reduced-motion: reduce)").matches; });

  // recordings
  const recs = useRef(new Map<string, Recording>());
  const liveRec = useMemo(() => { const r = new Recording("live", "Live", "live"); recs.current.set("live", r); return r; }, []);
  const [primaryId, setPrimaryId] = useState<string>("live");
  const [secondaryId, setSecondaryId] = useState<string>("");
  const primary = recs.current.get(primaryId) ?? liveRec;
  const secondary = secondaryId ? recs.current.get(secondaryId) ?? null : null;

  const paneA = usePane(primary, { startLive: primary.kind === "live", autoplay: primary.kind === "demo" });
  const paneB = usePane(secondary, { startLive: false });
  const [focus, setFocus] = useState<"a" | "b">("a");
  const fp = focus === "b" && split && secondary ? paneB : paneA;
  const frec = focus === "b" && split && secondary ? secondary : primary;

  const notify = (m: string) => { setToast((t) => [...t.slice(-4), m]); setTimeout(() => setToast((t) => t.slice(1)), 4200); };

  const refresh = useCallback(async () => {
    if (!hasBridge) return;
    try {
      const s = await api.getState();
      setApp(s);
      setCaptures(await api.captures());
      if (!s.settings.firstRunDone) setShowSetup(true);
    } catch (e) {
      notify(String((e as Error).message ?? e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    if (!hasBridge) { void loadDemo(); return; }
    const off1 = api.onEvents((b) => { liveRec.add(b as XEvent[]); bump((x) => x + 1); });
    const off2 = api.onStatus((s) => setApp(s));
    return () => { off1(); off2(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDemo = async () => {
    let evs: XEvent[];
    if (hasBridge) evs = await api.demo();
    else { const { generateFixture } = await import("../../../packages/engine/src/fixture.ts"); evs = generateFixture({ start: new Date(Date.now() - 60_000).toISOString() }); }
    const r = new Recording("demo", "Demo · synthetic", "demo");
    r.add(evs);
    recs.current.set("demo", r);
    setShowSetup(false);
    setPrimaryId("demo");
    setSel(null);
    setFitSignal((x) => x + 1);
    return r;
  };

  const loadCapture = async (id: string, into: "a" | "b") => {
    let r = recs.current.get(id);
    if (!r) {
      const row = captures.find((c) => c.id === id);
      r = new Recording("capture", row ? `${row.label}` : id, id);
      r.add(await api.loadCapture(id));
      recs.current.set(id, r);
    }
    if (into === "a") setPrimaryId(id); else { setSecondaryId(id); setSplit(true); }
    setFitSignal((x) => x + 1);
  };

  const filters = useMemo<Filters>(() => {
    const allAgents = [...paneA.state.nodes.values(), ...(paneB.state.nodes.values())].filter((n) => n.type === "agent" || n.type === "unattributed").map((n) => n.id);
    return {
      providers: hiddenAgents.size ? new Set(allAgents.filter((a) => !hiddenAgents.has(a))) : undefined,
      hiddenTypes, minConfidence: minConf || undefined, search, expanded, maxNodes: 450, collapseThreshold: 14,
    };
  }, [hiddenAgents, hiddenTypes, minConf, search, expanded, paneA.state, paneA.state.eventCount, paneB.state, paneB.state.eventCount]);

  const projA = useMemo(() => project(paneA.state, filters), [paneA.state, paneA.state.eventCount, filters, primary.version]);
  const projB = useMemo(() => project(paneB.state, filters), [paneB.state, paneB.state.eventCount, filters, secondary?.version]);

  const capturing = app?.capture.state && app.capture.state !== "stopped";
  const toggleCapture = async () => {
    try {
      if (capturing) { setApp(await api.stopCapture()); notify("Capture stopped. Collection has ended; the recording is saved."); setCaptures(await api.captures()); }
      else { setApp(await api.startCapture()); setPrimaryId("live"); paneA.setLive(true); notify("Capture started — observing authorized roots and AI process trees."); }
    } catch (e) { notify(String((e as Error).message)); }
  };

  // keyboard
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName ?? "";
      const role = el?.getAttribute?.("role") ?? "";
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); return; }
      if (typing) return;
      const interactive = tag === "BUTTON" || tag === "A" || role === "button" || role === "checkbox" || role === "tab" || role === "option";
      if (e.key === " " && !interactive) { e.preventDefault(); fp.setPlaying(!fp.playing); }
      if (e.key === "Escape" && !palette && !showSetup) setSel(null);
      if (e.key === "ArrowLeft" && role !== "slider") fp.step(-1);
      if (e.key === "ArrowRight" && role !== "slider") fp.step(1);
      if (e.key.toLowerCase() === "l" && !e.ctrlKey && !e.metaKey && !e.altKey && frec.kind === "live") fp.setLive(true);
      if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey && !e.altKey) setFitSignal((x) => x + 1);
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") setSplit((s) => !s);
      const n = Number(e.key);
      if (!e.ctrlKey && !e.metaKey && !e.altKey && n >= 1 && n <= TABS.length) setTab(TABS[n - 1][0]);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  // smoke-test hook used by `pnpm smoke`: load the demo and show the full graph
  const seekEnd = useRef(false);
  useEffect(() => {
    window.__xraySmoke = () => { seekEnd.current = true; void loadDemo(); };
    // dev-only UI automation (driven by main's XRAY_AUTO) for reproducible docs screenshots
    (window as any).__xrayAuto = (cmd: string) => {
      const [op, arg = "", arg2 = ""] = cmd.split(":");
      const latest = captures.filter((c) => c.event_count > 0)[0];
      const seek = (p: PaneView, frac: number) => { p.setPlaying(false); p.setPlayhead(p.start + (p.end - p.start) * frac); setFitSignal((x) => x + 1); };
      if (op === "open") void (arg === "demo" ? loadDemo() : latest && loadCapture(latest.id, "a"));
      else if (op === "split") { if (arg === "demo") void (async () => { const r = new Recording("demo", "Demo · synthetic", "demo"); r.add(await api.demo()); recs.current.set("demo", r); setSecondaryId("demo"); setSplit(true); })(); else if (latest) void loadCapture(latest.id, "b"); }
      else if (op === "seek") seek(paneA, Number(arg));
      else if (op === "seekb") seek(paneB, Number(arg));
      else if (op === "tab") setTab(arg as Tab);
      else if (op === "fit") setFitSignal((x) => x + 1);
      else if (op === "focus") setFocus(arg === "b" ? "b" : "a");
      else if (op === "play") { paneA.setSpeed(Number(arg) || 1); paneA.setPlaying(true); }
      else if (op === "select" && arg === "conflict") { const c = fp.state.conflicts[0]; if (c) setSel({ kind: "node", id: c.fileId }); }
      else if (op === "select" && arg === "agent") { const n = [...fp.state.nodes.values()].find((x) => x.type === "agent" && x.provider === arg2 && !x.sessionId?.startsWith("os:")); if (n) setSel({ kind: "node", id: n.id }); }
      else if (op === "select" && arg === "event") { const e = frec.tl.events.find((x) => x.kind === arg2); if (e) setSel({ kind: "event", id: e.event_id }); }
      else if (op === "clear") setSel(null);
      else if (op === "zoom") { const n = [...fp.state.nodes.values()].find((x) => x.label.toLowerCase().includes(arg.toLowerCase()) && (!arg2 || x.type === arg2)); if (n) zoomTo(n.id); }
      else if (op === "click") [...document.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")].find((b) => b.textContent?.includes(arg))?.click();
    };
  });
  useEffect(() => {
    // runs with a fresh pane closure after the demo recording is mounted
    if (seekEnd.current && primary.kind === "demo" && paneA.end > 0) {
      seekEnd.current = false;
      paneA.setPlaying(false);
      setTimeout(() => { paneA.setPlayhead(paneA.end); setFitSignal((x) => x + 1); }, 50);
    }
  }, [primary.id, paneA.end]);

  const commands: Command[] = useMemo(() => {
    const s = fp.state;
    const cmds: Command[] = [
      { id: "c-capture", label: capturing ? "Stop capture" : "Start capture", hint: "capture", icon: "●", run: toggleCapture },
      { id: "c-demo", label: "Open demo recording (synthetic)", hint: "demo", icon: "◇", run: () => void loadDemo() },
      { id: "c-split", label: split ? "Close split view" : "Split view: live + history", hint: "Ctrl+\\", icon: "◫", run: () => setSplit(!split) },
      { id: "c-fit", label: "Fit graph to view", hint: "F", icon: "⤢", run: () => setFitSignal((x) => x + 1) },
      ...TABS.map(([t, l], i) => ({ id: "tab-" + t, label: `Go to ${l}`, hint: String(i + 1), icon: "→", run: () => setTab(t) })),
      ...captures.map((c) => ({ id: "cap-" + c.id, label: `Open recording: ${c.label}`, hint: `${c.event_count} events`, icon: "⏺", run: () => void loadCapture(c.id, "a") })),
    ];
    for (const n of s.nodes.values()) cmds.push({ id: "n-" + n.id, label: n.label, hint: `${n.type}${n.sublabel ? " · " + n.sublabel : ""}`, iconName: nodeIcon(n), icon: "·", run: () => { setTab("graph"); setSel({ kind: "node", id: n.id }); setTimeout(() => zoomTo(n.id), 60); } });
    return cmds;
  }, [fp.state, fp.state.eventCount, frec.id, captures, split, capturing]);

  const agents = [...fp.state.nodes.values()].filter((n) => n.type === "agent" || n.type === "unattributed").sort((a, b) => (a.type === "unattributed" ? 1 : b.type === "unattributed" ? -1 : a.label.localeCompare(b.label)));
  const projects = new Set(frec.tl.events.map((e) => e.project_id).filter(Boolean) as string[]);
  const eventsUpTo = useMemo(() => frec.tl.events.filter((e) => ts(e) <= fp.playhead), [frec.version, fp.playhead, frec.id]);

  const onTheme = (k: string, v: string) => {
    saveAppearance(k, v, document.documentElement.dataset, localStorage);
    if (k === "motion") setReduced(v === "reduced");
  };

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand"><Logo /> X-RAY</div>
        <SourcePicker value={primaryId} captures={captures} onPick={(id) => (id === "demo" ? void loadDemo() : id === "live" ? setPrimaryId("live") : void loadCapture(id, "a"))} />
        <div className="seg" role="group" aria-label="Mode">
          <button aria-pressed={paneA.live && primary.kind === "live"} onClick={() => { setPrimaryId("live"); paneA.setLive(true); }} disabled={!hasBridge}>Live</button>
          <button aria-pressed={!paneA.live || primary.kind !== "live"} onClick={() => paneA.setLive(false)}>Replay</button>
        </div>
        <button className="btn ghost small" aria-pressed={split} onClick={() => setSplit(!split)} title="Split view (Ctrl+\)">◫ Split</button>
        <div className="spacer" />
        <button className="search-trigger" onClick={() => setPalette(true)}>⌕ Search entities & commands <span className="spacer" /> <kbd>Ctrl K</kbd></button>
        {hasBridge && (
          <button className={"btn capture " + (capturing ? "on" : "")} onClick={toggleCapture} disabled={!app?.settings.firstRunDone} title={capturing ? "Stop collecting (data stays saved)" : "Start collecting"}>
            <span className={"dot " + (capturing ? "live" : "")} /> {capturing ? `Capturing · ${app?.capture.state}` : "Capture off"}
          </button>
        )}
      </header>

      <div className={"main " + (tab === "graph" || tab === "files" || tab === "network" ? "" : "no-inspector")}>
        <aside className="side" aria-label="Sessions and filters">
          <h4>Sessions <span className="mono">{agents.length}</span></h4>
          {agents.length === 0 && <div className="faint" style={{ padding: "4px 8px", fontSize: 12 }}>No agent activity in this view.</div>}
          {agents.map((a) => {
            const col = agentColor(a.id, a.provider);
            const off = hiddenAgents.has(a.id);
            const recent = fp.playhead - a.lastAt < 10_000 && a.status !== "ended";
            return (
              <div key={a.id} className={"agent-row " + (off ? "off " : "") + (sel?.id === a.id ? "sel" : "")} onClick={() => setSel({ kind: "node", id: a.id })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel({ kind: "node", id: a.id }); } }} role="button" tabIndex={0}>
                <ProviderIcon provider={a.provider} color={col} live={recent} size={26} />
                <div style={{ minWidth: 0 }}>
                  <div className="name">{a.label}</div>
                  <div className="sub">{a.type === "unattributed" ? "no reliable agent link" : a.meta.current_tool ? `● ${a.meta.current_tool}` : a.status === "ended" ? "session ended" : recent ? "active" : "no recent signal"}{a.model ? ` · ${a.model}` : ""}</div>
                </div>
                <button className="btn ghost small" aria-label={off ? `Show ${a.label}` : `Hide ${a.label}`} title={off ? "Show" : "Hide"} onClick={(e) => { e.stopPropagation(); const s = new Set(hiddenAgents); off ? s.delete(a.id) : s.add(a.id); setHiddenAgents(s); }}>{off ? "◌" : "◉"}</button>
              </div>
            );
          })}
          {projects.size > 0 && <><h4>Projects</h4>{[...projects].map((p) => (
            <div key={p} className="filter-row" role="button" tabIndex={0} aria-pressed={search === p} onClick={() => setSearch(p === search ? "" : p)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSearch(p === search ? "" : p); } }}>
              <span className="mono">{p}</span>
            </div>
          ))}</>}
          <h4>Show</h4>
          {TYPE_FILTERS.map(([t, l]) => (
            <div key={t} className="filter-row" role="checkbox" aria-checked={!hiddenTypes.has(t)} tabIndex={0}
              onClick={() => { const s = new Set(hiddenTypes); s.has(t) ? s.delete(t) : s.add(t); setHiddenTypes(s); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const s = new Set(hiddenTypes); s.has(t) ? s.delete(t) : s.add(t); setHiddenTypes(s); } }}>
              {l} <span className={"check " + (hiddenTypes.has(t) ? "" : "on")} aria-hidden="true" />
            </div>
          ))}
          <h4>Evidence</h4>
          <div className="seg" style={{ margin: "0 8px", display: "flex" }} role="group" aria-label="Minimum evidence confidence">
            {(["", "ambiguous", "probable", "exact"] as const).map((c) => <button key={c || "all"} style={{ flex: 1, padding: "4px 2px", fontSize: 11 }} aria-pressed={minConf === c} aria-label={c ? `Show ${c} confidence or stronger` : "Show all confidence levels"} onClick={() => setMinConf(c)} title={c ? `show ${c} or stronger` : "show all"}>{c ? c.slice(0, 5) : "all"}</button>)}
          </div>
          <div className="faint" style={{ fontSize: 11, padding: "6px 8px" }}>Minimum attribution confidence shown. Filtering hides; it never deletes.</div>
          {hasBridge && <>
            <h4>Recordings <span className="mono">{captures.length}</span></h4>
            {captures.slice(0, 12).map((c) => (
              <div key={c.id} className="filter-row" role="button" tabIndex={0} title="Click: open · Shift+click: open in split pane"
                onClick={(e) => void loadCapture(c.id, e.shiftKey ? "b" : "a")}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void loadCapture(c.id, e.shiftKey ? "b" : "a"); } }}>
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{new Date(c.started_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                <span className="mono faint">{c.event_count}</span>
              </div>
            ))}
          </>}
          <div className="faint" style={{ fontSize: 10.5, padding: "18px 8px 0", lineHeight: 1.6 }}>
            <kbd>Space</kbd> play · <kbd>←</kbd><kbd>→</kbd> step · <kbd>F</kbd> fit · <kbd>L</kbd> live · <kbd>1-7</kbd> views
          </div>
        </aside>

        <section className="center">
          <nav className="tabs" role="tablist" aria-label="Views">
            {TABS.map(([t, l]) => <button key={t} role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{l}</button>)}
            <div className="spacer" />
            {frec.isDemo && <span className="badge demo" title="Synthetic fixture data — not real telemetry">DEMO DATA · synthetic</span>}
            {frec.kind === "capture" && <span className="badge">Recorded · {frec.label}</span>}
          </nav>
          {tab === "graph" ? (
            <div className={"panes " + (split ? "split" : "")}>
              <GraphPane focusOn={focusOn} pane={paneA} rec={primary} proj={projA} label={primary.kind === "live" ? (paneA.live ? "LIVE" : "LIVE · paused view") : primary.isDemo ? "DEMO REPLAY" : "REPLAY"} focused={focus === "a"} onFocus={() => setFocus("a")}
                sel={sel} setSel={setSel} reduced={reduced} fitSignal={fitSignal} onExpand={(id) => setExpanded(new Set([...expanded, id]))}
                capturing={!!capturing} firstRun={!app?.settings.firstRunDone} onCapture={toggleCapture} onDemo={() => void loadDemo()} hasBridge={hasBridge} />
              {split && (secondary ? (
                <GraphPane focusOn={focusOn} pane={paneB} rec={secondary} proj={projB} label={secondary.isDemo ? "DEMO REPLAY" : "HISTORY"} focused={focus === "b"} onFocus={() => setFocus("b")}
                  sel={sel} setSel={setSel} reduced={reduced} fitSignal={fitSignal} onExpand={(id) => setExpanded(new Set([...expanded, id]))}
                  capturing={false} firstRun={false} onCapture={toggleCapture} onDemo={() => void loadDemo()} hasBridge={hasBridge} />
              ) : (
                <div className="pane"><div className="graph-wrap"><div className="empty"><div>
                  <h3>History pane</h3><p>Pick a recording to replay here while the other pane keeps following live activity.</p>
                  <div style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap" }}>
                    {captures.slice(0, 6).map((c) => <button key={c.id} className="btn small" onClick={() => void loadCapture(c.id, "b")}>{new Date(c.started_at).toLocaleTimeString()} · {c.event_count}</button>)}
                    <button className="btn small" onClick={async () => {
                      let r = recs.current.get("demo");
                      if (!r) {
                        let evs: XEvent[];
                        if (hasBridge) evs = await api.demo();
                        else { const { generateFixture } = await import("../../../packages/engine/src/fixture.ts"); evs = generateFixture({ start: new Date(Date.now() - 60_000).toISOString() }); }
                        r = new Recording("demo", "Demo · synthetic", "demo");
                        r.add(evs);
                        recs.current.set("demo", r);
                      }
                      setSecondaryId(r.id); setFocus("b");
                    }}>Demo recording</button>
                  </div>
                </div></div></div></div>
              ))}
            </div>
          ) : (
            <div style={{ minHeight: 0, display: "grid" }}>
              {tab === "files" && <FilesView state={fp.state} setSel={setSel} sel={sel} />}
              {tab === "network" && <NetworkView state={fp.state} setSel={setSel} />}
              {tab === "compare" && <CompareView state={fp.state} rec={frec} recordings={[...recs.current.values()]} />}
              {tab === "integrations" && <IntegrationsView app={app} refresh={refresh} />}
              {tab === "hardware" && <HardwareView app={app} events={eventsUpTo} state={fp.state} />}
              {tab === "settings" && <SettingsView app={app} refresh={refresh} events={eventsUpTo} isDemo={frec.isDemo} onTheme={onTheme} />}
            </div>
          )}
        </section>

        {(tab === "graph" || tab === "files" || tab === "network") && (
          <aside className="inspector" aria-label="Inspector">
            <Inspector sel={sel} setSel={setSel} state={fp.state as GraphState} rec={frec} playhead={fp.playhead} onJump={(t) => fp.setPlayhead(t)} />
          </aside>
        )}
      </div>

      {showSetup && app && <Setup app={app} onDone={() => { setShowSetup(false); void refresh(); }} onDemo={() => void loadDemo()} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      <div className="toast-stack" aria-live="polite">{toast.map((t, i) => <div key={i} className="toast">{t}</div>)}</div>
    </div>
  );
}

function SourcePicker({ value, captures, onPick }: { value: string; captures: CaptureRow[]; onPick: (id: string) => void }) {
  return (
    <select className="btn small" value={value} onChange={(e) => onPick(e.target.value)} aria-label="Data source" style={{ maxWidth: 230 }}>
      {hasBridge && <option value="live">● Live capture</option>}
      <option value="demo">◇ Demo (synthetic)</option>
      {captures.map((c) => <option key={c.id} value={c.id}>⏺ {c.mode === "import" && c.label + " · "}{new Date(c.started_at).toLocaleString()} · {c.event_count} ev</option>)}
    </select>
  );
}

interface PaneProps {
  focusOn: { id: string; n: number } | null;
  pane: PaneView; rec: Recording; proj: ReturnType<typeof project>; label: string; focused: boolean; onFocus: () => void;
  sel: Selection; setSel: (s: Selection) => void; reduced: boolean; fitSignal: number; onExpand: (id: string) => void;
  capturing: boolean; firstRun: boolean; onCapture: () => void; onDemo: () => void; hasBridge: boolean;
}

function GraphPane(p: PaneProps) {
  const [ownFit, setOwnFit] = useState(0); // the Fit button affects only its own pane
  const conflictFiles = useMemo(() => new Set(p.pane.state.conflicts.map((c) => c.fileId)), [p.pane.state.conflicts.length]);
  const gaps = p.pane.state.gaps.map((g) => {
    const ev = p.rec.byId.get(g.eventId);
    return { at: g.at, dur: ev?.operation.duration_ms ?? 0 };
  });
  const empty = p.proj.nodes.length === 0;
  return (
    <div className="pane" onMouseDown={p.onFocus} style={{ outline: p.focused ? "none" : undefined }}>
      <div className="graph-wrap">
        <div className="grid-bg" />
        <div className="pane-head">
          <span className={"badge " + (p.label.startsWith("LIVE") ? "live" : p.label.startsWith("DEMO") ? "demo" : "")}>{p.label.startsWith("LIVE") && <span className={"dot " + (p.pane.live ? "live" : "")} />}{p.label}</span>
          <span className="mono faint" style={{ fontSize: 10.5 }}>{p.proj.nodes.length} nodes · {p.proj.edges.length} relations{p.proj.hidden ? ` · ${p.proj.hidden} older hidden` : ""} · {p.pane.state.eventCount} events</span>
        </div>
        <div className="graph-tools">
          <button className="btn small ghost" onClick={() => setOwnFit((x) => x + 1)} title="Fit">⤢ Fit</button>
        </div>
        {!empty && (
          <GraphCanvas projection={p.proj} pulses={p.pane.pulses} selected={p.sel?.kind !== "event" ? p.sel?.id ?? null : null}
            onSelect={(id, kind) => p.setSel(id ? { kind: kind!, id } : null)} onExpand={p.onExpand} conflictFiles={conflictFiles}
            reducedMotion={p.reduced} now={p.pane.playhead} fitSignal={p.fitSignal + ownFit} focusOn={p.focused ? p.focusOn : null} />
        )}
        {empty && (
          <div className="empty"><div>
            <Logo size={40} />
            {p.rec.kind === "live" ? (
              p.capturing ? <><h3>Listening…</h3><p>Capture is running. Agent activity appears here the moment it is observed: start Claude Code, Codex or Antigravity in an authorized folder. Nothing is simulated.</p></>
                : <><h3>Capture is off</h3><p>{p.firstRun ? "Choose which folders and AI clients to observe. Nothing is recorded until you do." : "Start capture to record AI activity in your authorized folders, or explore the clearly labelled demo recording."}</p>
                  <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                    {p.hasBridge && !p.firstRun && <button className="btn primary" onClick={p.onCapture}><span className="dot" /> Start capture</button>}
                    <button className="btn" onClick={p.onDemo}>Open demo recording</button>
                  </div></>
            ) : <><h3>Nothing recorded at this point</h3><p>Move the playhead forward or press play.</p></>}
          </div></div>
        )}
        <div className="graph-legend" aria-hidden="true">
          <span><i style={{ color: "#F5A35C", fontStyle: "normal" }}>●</i> file was changed</span><span><i style={{ color: "#FF5C7A", fontStyle: "normal" }}>▢</i> failed</span><span>— exact</span><span>- - probable</span><span>· · ambiguous</span>
        </div>
      </div>
      <Timeline lanes={p.pane.lanes} start={p.pane.start} end={Math.max(p.pane.end, p.pane.start + 1)} playhead={p.pane.playhead} live={p.pane.live} playing={p.pane.playing} speed={p.pane.speed}
        canLive={p.rec.kind === "live"} onSeek={p.pane.setPlayhead} onPlay={() => p.pane.setPlaying(!p.pane.playing)} onSpeed={p.pane.setSpeed}
        onJumpLive={() => p.pane.setLive(true)} onStep={p.pane.step} onSelectEvent={(id) => p.setSel({ kind: "event", id })} gaps={gaps} />
    </div>
  );
}
