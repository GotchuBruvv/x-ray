import { saveAppearance } from "./lib/appearance";
import { applyLayoutAttrs, loadLayout, resetLayout, saveLayout, type HomeWidgets, type LayoutPrefs } from "./lib/layout";
import { ResizeHandle } from "./components/ResizeHandle";
import { nodeIcon } from "./lib/iconKey";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { XEvent } from "@xray/schema";
import { project, type NodeType, type Filters, type GraphState } from "@xray/graph";
import { GraphCanvas } from "./components/GraphCanvas";
import { Timeline } from "./components/Timeline";
import { Inspector, type Selection } from "./components/Inspector";
import { HardwareView, SettingsView } from "./components/Views";
import { BuildPane } from "./components/BuildPane";
import { SetupPages } from "./components/SetupPages";
import { UsagePage } from "./components/UsagePage";
import { MAC } from "./lib/os";
import { PhonePage } from "./components/PhonePage";
import { ConnectorsPage } from "./components/ConnectorsPage";
import { SchedulePage } from "./components/SchedulePage";
import { Tour } from "./components/Tour";
import { IdeView } from "./components/IdeView";
import type { Page } from "./lib/news";
import { Home } from "./components/Home";
import { MapFilter, type Certainty } from "./components/MapFilter";
import { NodeMenu } from "./components/NodeMenu";
import { Logo, Setup, CommandPalette, type Command } from "./components/Chrome";
import { Recording, usePane, type PaneView } from "./lib/usePane";
import { LinkIcon } from "./components/LinkIcon";
import { api, embedded, hasBridge, onlyMap, type AppState, type CaptureRow, type TermInfo } from "./lib/api";

type Tab = "accounts" | "auto" | "profiles" | "hutch" | "home" | "schedule" | "graph" | "usage" | "connectors" | "phone" | "hardware" | "settings" | "bots" | "setup-build" | "setup-tools" | "setup-accounts";
/** The pages that can stand in a menu; the setup steps are only opened by the first start. */
type MenuTab = Exclude<Tab, "bots" | "setup-build" | "setup-tools" | "setup-accounts">;
/** Grouped navigation order. Single-digit shortcuts 1-9 follow the first nine items in visual order. */
const OVERVIEW: [MenuTab, string][] = [["home", "Home"]];
const HERE: [MenuTab, string][] = [["graph", "Map"]];
const MONITOR: [MenuTab, string][] = [["usage", "Usage"], ["hardware", "AI computer use"]];
const CONNECT: [MenuTab, string][] = [["connectors", "Connectors"], ["schedule", "Schedule"], ["phone", "Phone"]];
const SYSTEM: [MenuTab, string][] = [["settings", "Settings"]];
/** pages with the details panel beside them */
const PANEL = new Set<Tab>(["graph", "bots"]);
const isBot = (n: { sessionId?: string | null }) => !!n.sessionId?.startsWith("bot:");
const TABS: [MenuTab, string][] = embedded
  ? [["home", "Home"], ["graph", "Build"], ["usage", "Usage"], ["accounts", "Accounts"], ["auto", "Automatic setup"], ["profiles", "Browser profiles"], ["hutch", "Browser automation"], ...CONNECT, ...SYSTEM]
  : [...OVERVIEW, ...HERE, ...MONITOR, ...CONNECT, ...SYSTEM];

type ToastTone = "info" | "ok" | "error";
interface ToastItem { id: number; message: string; tone: ToastTone }
const inferTone = (m: string): ToastTone => {
  if (/^(error|failed|could not|couldn['’]t|unable|cannot|denied|refused|missing|invalid)/i.test(m.trim())) return "error";
  if (/(saved|installed|updated|removed|connected|enabled|copied|deleted|switched to)/i.test(m)) return "ok";
  return "info";
};

export default function App() {
  const [layout, setLayout] = useState<LayoutPrefs>(() => loadLayout());
  useEffect(() => { applyLayoutAttrs(layout); saveLayout(layout); }, [layout]);
  const [winW, setWinW] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 1400));
  useEffect(() => { const onR = () => setWinW(window.innerWidth); window.addEventListener("resize", onR); return () => window.removeEventListener("resize", onR); }, []);
  const updateLayout = useCallback((patch: Partial<LayoutPrefs>) => {
    setLayout((prev) => ({ ...prev, ...patch }));
  }, []);
  const handleResetLayout = useCallback(() => { setLayout(resetLayout()); }, []);
  const [app, setApp] = useState<AppState | null>(null);
  const [tab, selectTab] = useState<Tab>(() => onlyMap ? (onlyMap === "bots" ? "bots" : "graph") : (!embedded && TABS.some(([t]) => t === layout.defaultTab) ? layout.defaultTab as Tab : "home"));
  const setTab = (next: Tab) => {
    if (onlyMap) return;
    if (!embedded || !hasBridge) return selectTab(next);
    void api.hostPage(next === "graph" ? "build" : next === "hardware" ? "usage" : next === "schedule" ? "build-schedule" : next);
  };
  useEffect(() => {
    if (!embedded || !hasBridge || onlyMap) return;
    return api.onPage(page => {
      selectTab(page === "build" ? "graph" : page === "build-schedule" ? "schedule" : page);
      if (page === "build") setSide("build");
      if (page === "bots") { setSide("details"); setPrimaryId("live"); setSplit(false); setSel(null); setFitSignal((x) => x + 1); }
    });
  }, []);
  const [connTab, setConnTab] = useState<"accounts" | "guide">("accounts");
  useEffect(() => { if (tab !== "connectors" && tab !== "accounts") setConnTab("accounts"); }, [tab]); // only the button on Home leads to automatic setup
  const [sel, setSel] = useState<Selection>(null);
  const [split, setSplit] = useState(false);
  const [palette, setPalette] = useState(false);
  const [captures, setCaptures] = useState<CaptureRow[]>([]);
  const [toast, setToast] = useState<ToastItem[]>([]);
  const toastSeq = useRef(0);
  const toastTimers = useRef(new Map<number, number>());
  const [hiddenAgents, setHiddenAgents] = useState<Set<string>>(new Set());
  const [hiddenTypes, setHiddenTypes] = useState<Set<NodeType>>(new Set());
  const [minConf, setMinConf] = useState<Certainty>("");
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
  const [side, setSide] = useState<"details" | "build">("details");
  const [terms, setTerms] = useState<TermInfo[]>([]);
  useEffect(() => { if (!hasBridge) return; void api.terms().then(setTerms); return api.onTerms(setTerms); }, []);
  const [showSetup, setShowSetup] = useState(false);
  const [, bump] = useState(0);
  const [reduced, setReduced] = useState(() => { const m = document.documentElement.dataset.motion; return m ? m === "reduced" : window.matchMedia("(prefers-reduced-motion: reduce)").matches; });
  useEffect(() => { const q = window.matchMedia("(prefers-reduced-motion: reduce)"), follow = () => { if (!document.documentElement.dataset.motion) setReduced(q.matches); }; q.addEventListener("change", follow); return () => q.removeEventListener("change", follow); }, []);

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

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimers.current.get(id);
    if (timer != null) { window.clearTimeout(timer); toastTimers.current.delete(id); }
    setToast((t) => t.filter((x) => x.id !== id));
  }, []);
  const notify = useCallback((m: string, tone?: ToastTone) => {
    const text = String(m ?? "").trim();
    if (!text) return;
    const id = ++toastSeq.current;
    const resolved = tone ?? inferTone(text);
    setToast((t) => [...t.slice(-4), { id, message: text, tone: resolved }]);
    const timer = window.setTimeout(() => {
      toastTimers.current.delete(id);
      setToast((t) => t.filter((x) => x.id !== id));
    }, resolved === "error" ? 6500 : 4200);
    toastTimers.current.set(id, timer);
  }, []);
  useEffect(() => () => { toastTimers.current.forEach((timer) => window.clearTimeout(timer)); toastTimers.current.clear(); }, []);
  useEffect(() => { if (hasBridge) return api.onPhoneAction((m) => notify(m)); }, [notify]);

  const refresh = useCallback(async () => {
    if (!hasBridge) return;
    try {
      const s = await api.getState();
      setApp(s);
      setCaptures(await api.captures());
      if (!embedded && !s.settings.firstRunDone) setShowSetup(true);
    } catch (e) {
      notify(String((e as Error).message ?? e), "error");
    }
  }, []);

  useEffect(() => {
    void refresh();
    if (!hasBridge) { void loadDemo(); return; }
    const off1 = api.onEvents((b) => { liveRec.add(b as XEvent[]); bump((x) => x + 1); });
    void api.recent().then((b) => { if (b.length) { liveRec.add(b); bump((x) => x + 1); } }).catch(() => {});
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
    setTab("graph");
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
    if (into === "a") { setPrimaryId(id); setSel(null); setTab("graph"); } else { setSecondaryId(id); setSplit(true); }
    setFitSignal((x) => x + 1);
  };

  // While it is live the map is worked out at most twice a second, however many events arrive.
  const beatA = useBeat(`${paneA.state.eventCount}|${primary.version}`, paneA.live);
  const beatB = useBeat(`${paneB.state.eventCount}|${secondary?.version}`, paneB.live);
  const onlyBots = tab === "bots";
  const filters = useMemo<Filters>(() => {
    const pick = hiddenAgents.size || onlyBots;
    const allAgents = pick ? [...paneA.state.nodes.values(), ...paneB.state.nodes.values()].filter((n) => onlyBots ? isBot(n) : n.type === "agent" || n.type === "unattributed").map((n) => n.id) : [];
    const detail = layout.mapDetail, small = detail === "simple" || detail === "compact";
    return {
      providers: pick ? new Set(allAgents.filter((a) => !hiddenAgents.has(a))) : undefined,
      hiddenTypes, minConfidence: minConf || undefined, search, expanded, simple: detail === "simple",
      maxNodes: small ? 160 : detail === "balanced" ? 280 : 450, collapseThreshold: small ? 6 : detail === "balanced" ? 10 : 16,
    };
  }, [hiddenAgents, hiddenTypes, minConf, search, expanded, layout.mapDetail, onlyBots, hiddenAgents.size || onlyBots ? beatA + beatB : ""]);

  const projA = useMemo(() => project(paneA.state, filters), [paneA.state, beatA, filters]);
  const projB = useMemo(() => project(paneB.state, filters), [paneB.state, beatB, filters]);

  /** Imports, and recordings that older versions made. Live activity is never saved. */
  const saved = captures.filter((c) => c.event_count > 0), canSplit = split || saved.length > 0;
  useEffect(() => { // a recording that was deleted or ran out must not stay open
    const gone = (id: string) => recs.current.get(id)?.kind === "capture" && !saved.some((c) => c.id === id);
    if (gone(primaryId)) { setPrimaryId("live"); setSel(null); }
    if (gone(secondaryId)) { setSecondaryId(""); setSplit(false); setFocus("a"); setSel(null); }
    else if (!secondaryId && !saved.length) setSplit(false);
    for (const id of [...recs.current.keys()]) if (gone(id)) recs.current.delete(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [captures]);
  const capturing = app?.capture.state && app.capture.state !== "stopped";
  const [buildMode, setBuildMode] = useState<"visual" | "ide">(() => {
    try { return localStorage.getItem("build.mode") === "ide" ? "ide" : "visual"; } catch { return "visual"; }
  });
  const changeBuildMode = (m: "visual" | "ide") => {
    setBuildMode(m);
    try { localStorage.setItem("build.mode", m); } catch { /* ignore */ }
  };
  const [buildIn, setBuildIn] = useState<string>(), [buildTermId, setBuildTermId] = useState<string | null | undefined>(undefined), fresh = useRef(false);
  const openBuild = (folder?: string, termId?: string) => {
    if (typeof termId === "string") setBuildTermId(termId);
    else if (typeof folder === "string") { setBuildIn(folder); setBuildTermId(null); }
    else setBuildTermId(undefined);
    setTab("graph");
    setSide("build");
  };
  const [tour, setTour] = useState<null | "news" | "all">(null);
  const version = app?.version, setUp = app?.settings.firstRunDone;
  useEffect(() => { // once after the first setup, and once after every update
    if (embedded || !version || !setUp || !hasBridge) return;
    let seen: string | null = null; try { seen = localStorage.getItem("seen.version"); } catch { /* not kept */ }
    if (seen !== version) setTour(fresh.current ? "all" : "news");
  }, [version, setUp]);
  useEffect(() => { const h = () => setTour("all"); window.addEventListener("xray:tour", h); return () => window.removeEventListener("xray:tour", h); }, []);
  const endTour = () => { setTour(null); try { localStorage.setItem("seen.version", version ?? ""); } catch { /* shown again next time */ } setTab("home"); if (primaryId === "demo") setPrimaryId("live"); };
  const tourTo = (p: Page) => { if (p === "build") return openBuild(); if (p === "graph") { setSide("details"); return void loadDemo(); } setTab(p); };
  const showLive = () => { setPrimaryId("live"); setSel(null); paneA.setLive(true); if (tab !== "bots") setTab("graph"); };
  const toggleCapture = async () => {
    try {
      if (capturing) {
        setApp(await api.stopCapture());
        notify("Live view stopped.", "info");
      } else {
        setApp(await api.startCapture());
        showLive();
        notify("Live. Use your AI agents as usual.", "ok");
      }
    } catch (e) { notify(String((e as Error).message), "error"); }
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
      if ((e.ctrlKey || e.metaKey) && e.key === "\\" && canSplit) setSplit((s) => !s);
      if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (TABS[idx]) setTab(TABS[idx][0]);
      }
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
      else if (op === "interrupt") void api.terms().then((l) => l.filter((t) => t.exit === null).forEach((t) => void api.termWrite(t.id, "\x03"))); // as if the lead quit
      else if (op === "zoom") { const n = [...fp.state.nodes.values()].find((x) => x.label.toLowerCase().includes(arg.toLowerCase()) && (!arg2 || x.type === arg2)); if (n) zoomTo(n.id); }
      else if (op === "fill") { const el = document.querySelector<HTMLTextAreaElement>(`textarea[placeholder*="${arg}"], input[placeholder*="${arg}"]`); if (el) { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, arg2); el.dispatchEvent(new Event("input", { bubbles: true })); } }
      else if (op === "click") [...document.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")].find((b) => b.textContent?.includes(arg) || b.getAttribute("aria-label") === arg)?.click();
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
      { id: "c-capture", label: capturing ? "Stop live" : "Show live", hint: "live", icon: "●", run: toggleCapture },
      { id: "c-demo", label: "Try the demo", hint: "demo", icon: "◇", run: () => void loadDemo() },
      ...(canSplit ? [{ id: "c-split", label: split ? "Close side by side" : "Show a saved recording side by side", hint: "Ctrl+\\", icon: "◫", run: () => setSplit(!split) }] : []),
      { id: "c-fit", label: "Fit the map to the window", hint: "F", icon: "⤢", run: () => setFitSignal((x) => x + 1) },
      ...TABS.map(([t, l], i) => ({ id: "tab-" + t, label: `Go to ${l}`, hint: i < 9 ? String(i + 1) : "", icon: "→", run: () => setTab(t) })),
      ...(embedded ? [{ id: "tab-providers", label: "Go to AI providers", hint: "", icon: ">", run: () => void api.hostPage("ai-providers") }] : []),
      ...saved.map((c) => ({ id: "cap-" + c.id, label: `Open saved recording: ${c.label}`, hint: `${c.event_count} events`, icon: "⏺", run: () => void loadCapture(c.id, "a") })),
    ];
    for (const n of s.nodes.values()) cmds.push({ id: "n-" + n.id, label: n.label, hint: `${n.type}${n.sublabel ? " · " + n.sublabel : ""}`, iconName: nodeIcon(n), icon: "·", run: () => { setTab("graph"); setSel({ kind: "node", id: n.id }); setTimeout(() => zoomTo(n.id), 60); } });
    return cmds;
  }, [fp.state, fp.state.eventCount, frec.id, captures, split, canSplit, capturing]);

  const agents = [...fp.state.nodes.values()].filter((n) => onlyBots ? isBot(n) : n.type === "agent" || n.type === "unattributed").sort((a, b) => (a.type === "unattributed" ? 1 : b.type === "unattributed" ? -1 : a.label.localeCompare(b.label)));
  const projects = useMemo(() => new Set(frec.tl.events.map((e) => e.project_id).filter(Boolean) as string[]), [frec.version, frec.id]);
  const eventsUpTo = frec.tl.upTo(fp.playhead);

  const onTheme = (k: string, v: string) => {
    saveAppearance(k, v, document.documentElement.dataset, localStorage);
    if (k === "motion") setReduced(v === "reduced");
  };

  const filterButton = <MapFilter agents={agents} projects={[...projects]} hiddenAgents={hiddenAgents} setHiddenAgents={setHiddenAgents} hiddenTypes={hiddenTypes} setHiddenTypes={setHiddenTypes} sure={minConf} setSure={setMinConf} project={search} setProject={setSearch} />;
  const row = frec.kind === "capture" ? captures.find((c) => c.id === frec.id) : undefined;
  const place = frec.isDemo ? "Demo" : frec.kind === "live" ? (capturing ? "Live" : "Idle") : row ? new Date(row.started_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : frec.label;
  const closeRecording = () => { setPrimaryId("live"); setSel(null); paneA.setLive(true); setTab(capturing ? "graph" : "home"); };
  const isStacked = winW <= 960;
  const isMobileNav = winW <= 760;
  const autoCollapsed = !isMobileNav && winW <= 1120;
  const railCollapsed = !isMobileNav && (layout.sidebarCollapsed || autoCollapsed);
  /** The menu leaves out what the person hid, but never the page that is open. */
  const shown = (pages: [MenuTab, string][]) => pages.filter(([t]) => t === tab || !layout.hiddenPages.includes(t));
  const link = ([t, l]: [MenuTab, string]) => {
    const idx = TABS.findIndex(([x]) => x === t);
    const shortcut = idx >= 0 && idx < 9 ? String(idx + 1) : undefined;
    return (
      <button
        key={t}
        type="button"
        className="nav-item"
        title={shortcut ? `${l} (${shortcut})` : l}
        aria-label={railCollapsed ? l : undefined}
        aria-current={tab === t && !(t === "graph" && side === "build") ? "page" : undefined}
        onClick={() => { setTab(t); if (t === "graph") setSide("details"); }}
      >
        <LinkIcon name={t === "auto" ? "guide" : t === "hutch" ? "screen" : t} />{!railCollapsed && <span className="nav-label">{l}</span>}
        {!railCollapsed && shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}
      </button>
    );
  };
  const liveBuild = terms.some((t) => t.exit === null);
  const sideW = embedded ? 0 : railCollapsed ? 60 : 208;
  // Build may take nearly the whole window; a strip of the map stays, with the handle to drag it back.
  const maxRight = Math.max(260, winW - sideW - (side === "build" ? 72 : 320));
  const rightW = !PANEL.has(tab) ? 0 : Math.min(maxRight, side === "build" ? layout.buildWidth : layout.inspectorWidth);
  const mainStyle = embedded
    ? { gridTemplateColumns: isStacked ? "minmax(0, 1fr)" : `minmax(0, 1fr) ${rightW}px` }
    : isMobileNav
    ? undefined
    : isStacked
      ? { gridTemplateColumns: `${sideW}px minmax(0, 1fr)` }
      : { gridTemplateColumns: `${sideW}px minmax(0, 1fr) ${rightW}px` };

  return (
    <div className={"app" + (embedded ? " embedded" : "") + (isStacked ? " shell-stacked" : "") + (isMobileNav ? " shell-narrow" : "")}>
      {!embedded && <header className="titlebar">
        <div className="brand"><Logo /> <span>X-RAY</span></div>
        {hasBridge && <Version app={app} onOpen={() => setTab("settings")} />}
        <div className="place">
          {frec.kind === "live" && <span className={"dot " + (capturing ? "live" : "")} />}<span>{place}</span>
          {frec.isDemo && <span className="badge demo">Made-up data</span>}
          {primary.kind !== "live" && hasBridge && <button type="button" className="btn small" onClick={closeRecording}>Close</button>}
        </div>
        <div className="spacer" />
        <UpdateNotice app={app} onError={(m) => notify(m, "error")} />
        <button type="button" className="search-trigger" aria-label="Search commands, files, and pages" onClick={() => setPalette(true)}>
          <span>Search</span> <span className="spacer" /> <kbd>{MAC ? "⌘ K" : "Ctrl K"}</kbd>
        </button>
        {hasBridge && (
          <button type="button" className={"btn " + (capturing ? "record" : "primary")} onClick={toggleCapture} disabled={!app?.settings.firstRunDone}>
            {capturing && <span className="dot live" />}
            <span>{capturing ? "Stop live" : "Show live"}</span>
          </button>
        )}
      </header>}

      <div
        className={"main " + (!PANEL.has(tab) ? "no-inspector" : side === "build" ? "building" : "") + (isStacked && PANEL.has(tab) ? " stacked-inspector" : "")}
        style={mainStyle}
      >
        {!embedded && <nav className="side" aria-label="Pages" data-rail={railCollapsed ? "collapsed" : "open"}>
          {!isMobileNav && (
            <div className="side-top">
              <button
                type="button"
                className="btn ghost small side-toggle"
                aria-expanded={!layout.sidebarCollapsed}
                aria-label={layout.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                title={autoCollapsed ? "Sidebar auto-compacts on narrower windows" : layout.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={() => updateLayout({ sidebarCollapsed: !layout.sidebarCollapsed })}
              >
                <LinkIcon name={railCollapsed ? "expand" : "collapse"} />
              </button>
            </div>
          )}

          <div className="nav-group" role="group" aria-label="Overview">
            {OVERVIEW.map(link)}
            {hasBridge && (
              <button
                type="button"
                className="nav-item"
                title="Build"
                aria-label={railCollapsed ? "Build" : undefined}
                aria-current={tab === "graph" && side === "build" ? "page" : undefined}
                onClick={() => openBuild()}
              >
                <LinkIcon name="build" />{!railCollapsed && <span className="nav-label">Build</span>}
                {liveBuild && <span className="dot live" aria-label="Build running" />}
              </button>
            )}
          </div>

          {shown(HERE).length > 0 && <div className="nav-group" role="group" aria-labelledby="nav-h-recording">
            {!railCollapsed && <h4 id="nav-h-recording">{frec.kind === "live" ? "Live" : frec.isDemo ? "Demo" : "Saved recording"}</h4>}
            {railCollapsed && <div className="nav-group-sep" aria-hidden="true" />}
            {shown(HERE).map(link)}
          </div>}

          {shown(MONITOR).length > 0 && <div className="nav-group" role="group" aria-labelledby="nav-h-monitor">
            {!railCollapsed && <h4 id="nav-h-monitor">Monitor</h4>}
            {railCollapsed && <div className="nav-group-sep" aria-hidden="true" />}
            {shown(MONITOR).map(link)}
          </div>}

          {shown(CONNECT).length > 0 && <div className="nav-group" role="group" aria-labelledby="nav-h-connect">
            {!railCollapsed && <h4 id="nav-h-connect">Connect</h4>}
            {railCollapsed && <div className="nav-group-sep" aria-hidden="true" />}
            {shown(CONNECT).map(link)}
          </div>}

          <div className="nav-group nav-group-system" role="group" aria-labelledby="nav-h-system">
            {!railCollapsed && <h4 id="nav-h-system">System</h4>}
            {railCollapsed && <div className="nav-group-sep" aria-hidden="true" />}
            {SYSTEM.map(link)}
          </div>
        </nav>}

        <section className="center">
          {tab === "graph" || tab === "bots" ? (
            <div className="workspace-col">
              <div className="workspace-bar" role="group" aria-label="Workspace mode">
                {embedded && <button className="btn small" disabled={!app?.settings.firstRunDone} onClick={toggleCapture}>{capturing ? "Stop live" : "Show live"}</button>}
                {onlyBots ? <span className="muted" role="status">Agents map{agents.length ? ": " + botsNow(agents) : ""}</span> : onlyMap ? null : <div className="seg" role="group" aria-label="View mode">
                  <button type="button" aria-pressed={buildMode === "visual"} onClick={() => changeBuildMode("visual")}>Visual map</button>
                  <button type="button" aria-pressed={buildMode === "ide"} onClick={() => changeBuildMode("ide")}>IDE mode</button>
                </div>}
                {embedded && !onlyMap && (buildMode === "visual" || onlyBots) && <button type="button" className="btn small own-window" onClick={() => void api.mapWindow(onlyBots ? "bots" : "build").catch((e) => notify(String((e as Error).message), "error"))}><LinkIcon name="expand" />Own window</button>}
              </div>
              {buildMode === "ide" && !onlyBots && !onlyMap ? (
                <IdeView
                  roots={app?.settings.roots ?? []}
                  folder={buildIn ?? app?.settings.roots[0] ?? ""}
                  onFolder={setBuildIn}
                  onVisual={() => changeBuildMode("visual")}
                  say={notify}
                />
              ) : (
                <div className={"panes " + (split ? "split" : "")}>
              <GraphPane bots={onlyBots} focusOn={focusOn} pane={paneA} timelineHeight={layout.timelineHeight} onResizeTimeline={(timelineHeight) => updateLayout({ timelineHeight })} tools={<>{filterButton}{canSplit && <button className="btn small" aria-pressed={split} onClick={() => setSplit(!split)} title="Ctrl+\">Side by side</button>}</>} rec={primary} proj={projA} label={primary.kind === "live" ? (paneA.live ? "LIVE" : "LIVE · paused") : primary.isDemo ? "DEMO" : "REPLAY"} focused={focus === "a"} onFocus={() => setFocus("a")}
                sel={sel} setSel={setSel} reduced={reduced} fitSignal={fitSignal} onExpand={(id) => setExpanded(new Set([...expanded, id]))} hiddenAgents={hiddenAgents} setHiddenAgents={setHiddenAgents}
                capturing={!!capturing} firstRun={!app?.settings.firstRunDone} onCapture={toggleCapture} onDemo={() => void loadDemo()} hasBridge={hasBridge} />
              {split && (secondary ? (
                <GraphPane focusOn={focusOn} pane={paneB} timelineHeight={layout.timelineHeight} onResizeTimeline={(timelineHeight) => updateLayout({ timelineHeight })} rec={secondary} proj={projB} label={secondary.isDemo ? "DEMO" : "REPLAY"} focused={focus === "b"} onFocus={() => setFocus("b")}
                  sel={sel} setSel={setSel} reduced={reduced} fitSignal={fitSignal} onExpand={(id) => setExpanded(new Set([...expanded, id]))} hiddenAgents={hiddenAgents} setHiddenAgents={setHiddenAgents}
                  capturing={false} firstRun={false} onCapture={toggleCapture} onDemo={() => void loadDemo()} hasBridge={hasBridge} />
              ) : (
                <div className="pane"><div className="graph-wrap"><div className="empty"><div>
                  <h3>Side by side</h3><p>Pick a saved recording to show here, next to the other one.</p>
                  <div style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap" }}>
                    {saved.slice(0, 6).map((c) => <button key={c.id} className="btn small" onClick={() => void loadCapture(c.id, "b")}>{new Date(c.started_at).toLocaleTimeString()} · {c.event_count}</button>)}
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
              )}
            </div>
          ) : (
            <div style={{ minHeight: 0, display: "grid" }}>
              {tab === "home" && <Home app={app} onSetup={embedded && app && !setUp ? async () => {
                try {
                  const root = await api.pickRoot();
                  if (root) setApp(await api.saveSetup({ ...app.settings, roots: [...app.settings.roots, root] }));
                } catch (error) { notify(String(error), "error"); }
              } : undefined} saved={saved} live={!!capturing} terms={terms} widgets={layout.homeWidgets} order={layout.homeOrder} onOrder={(homeOrder) => updateLayout({ homeOrder })} onToggleWidget={(k: keyof HomeWidgets) => updateLayout({ homeWidgets: { ...layout.homeWidgets, [k]: !layout.homeWidgets[k] } })} onToggleLive={toggleCapture} onLive={showLive} onOpen={(id) => void loadCapture(id, "a")} onDemo={() => void loadDemo()} onGo={(t) => { setConnTab(t === "guide" ? "guide" : "accounts"); setTab(t === "guide" ? (embedded ? "auto" : "connectors") : t); }} onBuild={openBuild} />}
              {(tab === "setup-build" || tab === "setup-tools" || tab === "setup-accounts") && <SetupPages page={tab} app={app} onApp={setApp} />}
              {tab === "usage" && <UsagePage say={notify} onTerminal={(id) => openBuild(undefined, id)} />}
              {tab === "phone" && <PhonePage app={app} />}
              {(tab === "accounts" || tab === "auto" || tab === "profiles" || tab === "hutch") && <ConnectorsPage key={tab} only={tab} app={app} say={notify} onTerminal={openBuild} onAuto={() => setTab("auto")} />}
              {tab === "connectors" && <ConnectorsPage say={notify} onTerminal={openBuild} first={connTab} />}
              {tab === "schedule" && <SchedulePage app={app} say={notify} />}
              {tab === "hardware" && <HardwareView app={app} events={eventsUpTo} state={fp.state} />}
              {tab === "settings" && <SettingsView app={app} refresh={refresh} events={eventsUpTo} isDemo={frec.isDemo} onTheme={onTheme} layout={layout} onLayout={updateLayout} onResetLayout={handleResetLayout} say={notify} />}
            </div>
          )}
        </section>

        {(PANEL.has(tab)) && (
          <aside className={"inspector " + side + (onlyBots ? " alone" : "")} aria-label={side === "build" ? "Build" : "Details"}>
            {!isStacked && (
              <ResizeHandle
                direction="vertical"
                label={side === "build" ? "Build panel width" : "Details panel width"}
                value={rightW}
                min={side === "build" ? Math.min(360, maxRight) : Math.min(260, maxRight)}
                max={side === "build" ? maxRight : Math.min(640, maxRight)}
                invert
                onChange={(w) => updateLayout(side === "build" ? { buildWidth: w } : { inspectorWidth: w })}
              />
            )}
            {hasBridge && !onlyBots && !onlyMap && <div className="side-tabs" role="group" aria-label="What to show here"><button aria-pressed={side === "details"} onClick={() => setSide("details")}>Details</button><button aria-pressed={side === "build"} onClick={() => setSide("build")}>Build{terms.some((t) => t.exit === null) && <span className="dot live" />}</button></div>}
            {side === "build" && !onlyBots && <BuildPane folder={buildIn} openTermId={buildTermId} app={app} terms={terms} say={notify} planHeightPct={layout.planHeightPct} onResizePlan={(planHeightPct) => updateLayout({ planHeightPct })} onStarted={() => { showLive(); void refresh(); }} />}
            {side === "details" && <Inspector bots={onlyBots} sel={sel} setSel={setSel} state={fp.state as GraphState} proj={fp === paneB ? projB : projA} rec={frec} playhead={fp.playhead} onJump={(t) => fp.setPlayhead(t)} onError={notify} />}
          </aside>
        )}
      </div>

      {!embedded && showSetup && app && <Setup app={app} onDone={() => { fresh.current = !app.settings.firstRunDone; setShowSetup(false); setTab("home"); void refresh(); }} onDemo={() => void loadDemo()} />}
      {!embedded && tour && !showSetup && <Tour news={tour === "news"} go={tourTo} onDone={endTour} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      <div className="toast-stack" aria-live="polite" aria-relevant="additions">
        {toast.map((t) => (
          <div key={t.id} className={"toast " + t.tone} role={t.tone === "error" ? "alert" : "status"}>
            <span className="toast-msg">{t.message}</span>
            <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={() => dismissToast(t.id)}>×</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The newest value, but while `slow` is set not more often than every half second. */
function useBeat(value: string, slow: boolean): string {
  const [shown, setShown] = useState(value);
  const at = useRef(0);
  useEffect(() => {
    if (value === shown) return;
    const show = () => { at.current = performance.now(); setShown(value); };
    const wait = slow ? 500 - (performance.now() - at.current) : 0;
    if (wait <= 0) return show();
    const t = setTimeout(show, wait);
    return () => clearTimeout(t);
  }, [value, slow, shown]);
  return shown;
}

/** How many bots are at it, in words. */
function botsNow(bots: { label: string; status?: string }[]): string {
  const at = bots.filter((b) => b.status === "running").map((b) => b.label);
  return !bots.length ? "" : !at.length ? "No bot is working right now" : `${at.slice(0, 3).join(", ")}${at.length > 3 ? ` and ${at.length - 3} more` : ""} ${at.length === 1 ? "is" : "are"} working`;
}

interface PaneProps {
  /** shows only the bots of the app around X-RAY */
  bots?: boolean;
  focusOn: { id: string; n: number } | null; tools?: React.ReactNode; hiddenAgents: Set<string>; setHiddenAgents: (s: Set<string>) => void;
  pane: PaneView; rec: Recording; proj: ReturnType<typeof project>; label: string; focused: boolean; onFocus: () => void;
  sel: Selection; setSel: (s: Selection) => void; reduced: boolean; fitSignal: number; onExpand: (id: string) => void;
  capturing: boolean; firstRun: boolean; onCapture: () => void; onDemo: () => void; hasBridge: boolean;
  timelineHeight: number; onResizeTimeline: (h: number) => void;
}

function GraphPane(p: PaneProps) {
  const [ownFit, setOwnFit] = useState(0); // the Fit button affects only its own pane
  const conflictFiles = useMemo(() => new Set(p.pane.state.conflicts.map((c) => c.fileId)), [p.pane.state.conflicts.length]);
  const gaps = p.pane.state.gaps.map((g) => {
    const ev = p.rec.byId.get(g.eventId);
    return { at: g.at, dur: ev?.operation.duration_ms ?? 0 };
  });
  const empty = p.proj.nodes.length === 0;
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const node = menu && p.sel?.id === menu.id ? p.proj.nodes.find((n) => n.id === menu.id) : undefined;
  const shut = (e: React.SyntheticEvent) => { if (menu && !(e.target as Element).closest(".node-menu, .file-diff")) setMenu(null); };
  return (
    <div className="pane" onMouseDown={p.onFocus} style={{ outline: p.focused ? "none" : undefined }}>
      <div className="graph-wrap" onPointerDownCapture={shut} onWheelCapture={shut}>
        <div className="grid-bg" />
        <div className="pane-head">
          <span className={"badge " + (p.label.startsWith("LIVE") ? "live" : p.label.startsWith("DEMO") ? "demo" : "")}>{p.label.startsWith("LIVE") && <span className={"dot " + (p.pane.live ? "live" : "")} />}{p.label}</span>
          <span className="mono faint" style={{ fontSize: 10.5 }}>{p.bots ? "" : `${p.pane.state.eventCount.toLocaleString()} events`}{p.proj.hidden ? ` · ${p.proj.hidden} older items hidden` : ""}</span>
        </div>
        <div className="graph-tools">
          {p.tools}<button className="btn small" onClick={() => setOwnFit((x) => x + 1)} title="F">Fit</button>
        </div>
        {!empty && (
          <GraphCanvas projection={p.proj} pulses={p.pane.pulses} selected={p.sel?.kind !== "event" ? p.sel?.id ?? null : null}
            onSelect={(id, kind, at) => { p.setSel(id ? { kind: kind!, id } : null); setMenu(id && kind === "node" ? { id, ...at } : null); }} onExpand={p.onExpand} conflictFiles={conflictFiles}
            reducedMotion={p.reduced} now={p.pane.playhead} fitSignal={p.fitSignal + ownFit} focusOn={p.focused ? p.focusOn : null} />
        )}
        {menu && node && <NodeMenu key={menu.id} at={menu} node={node} state={p.pane.state} demo={p.rec.isDemo} onExpand={p.onExpand} close={() => setMenu(null)}
          agents={p.proj.nodes.filter((n) => n.type === "agent" || n.type === "unattributed").map((n) => n.id)} hiddenAgents={p.hiddenAgents} setHiddenAgents={p.setHiddenAgents} />}
        {empty && (
          <div className="empty"><div>
            <Logo size={40} />
            {p.bots && p.rec.kind === "live" ? (
              p.firstRun ? <><h3>Choose a folder first</h3><p>X-RAY shows live activity after you chose what it may watch, on the Home page.</p></>
                : <><h3>No bot is working</h3><p>Give one of your bots something to do. Its steps, files, web pages and messages to other bots appear here while it works. Nothing is saved.</p></>
            ) : p.rec.kind === "live" ? (
              p.capturing ? <><h3>Listening…</h3><p>Use Claude Code, Codex or Antigravity in one of your watched folders. What it does will appear here.</p></>
                : <><h3>Live view is off</h3><p>{p.firstRun ? "Choose what X-RAY may watch first." : "Turn it on to see your agents here, or look around the demo."}</p>
                  <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                    {p.hasBridge && !p.firstRun && <button className="btn primary" onClick={p.onCapture}>Show live</button>}
                    <button className="btn" onClick={p.onDemo}>Try the demo</button>
                  </div></>
            ) : <><h3>Nothing yet</h3><p>Press play, or move along the timeline below.</p></>}
          </div></div>
        )}
        <div className="graph-legend" aria-hidden="true">
          <span><i style={{ color: "var(--text)", fontStyle: "normal" }}>■</i> file was changed</span><span><i style={{ color: "var(--error)", fontStyle: "normal" }}>▢</i> failed</span><span>── certain</span><span>- - likely</span><span>· · unsure</span>
        </div>
      </div>
      <Timeline lanes={p.bots ? p.pane.lanes.filter((l) => l.id.startsWith("agent:bot:")) : p.pane.lanes} start={p.pane.start} end={Math.max(p.pane.end, p.pane.start + 1)} playhead={p.pane.playhead} live={p.pane.live} playing={p.pane.playing} speed={p.pane.speed}
        canLive={p.rec.kind === "live"} onSeek={p.pane.setPlayhead} onPlay={() => p.pane.setPlaying(!p.pane.playing)} onSpeed={p.pane.setSpeed}
        onJumpLive={() => p.pane.setLive(true)} onStep={p.pane.step} onSelectEvent={(id) => p.setSel({ kind: "event", id })} gaps={gaps}
        panelHeight={p.timelineHeight} onResizeHeight={p.onResizeTimeline} />
    </div>
  );
}

/** The version beside the name, and whether it is the newest. */
function Version({ app, onOpen }: { app: AppState | null; onOpen: () => void }) {
  if (!app) return null;
  const u = app.update, says = { current: "Up to date", available: `${u?.version} is out`, downloading: `Updating ${u?.percent}%`, ready: "Ready to update", checking: "Checking", error: "", idle: "" }[u?.state ?? "idle"];
  return <button className="version" onClick={onOpen} title={u?.checkedAt ? `Checked ${new Date(u.checkedAt).toLocaleString()}` : "Updates"}><span>{app.version}</span>{says && <span data-new={u?.state === "available" || u?.state === "ready" || undefined}>{says}</span>}</button>;
}

/** Shown only when there is something to do. */
function UpdateNotice({ app, onError }: { app: AppState | null; onError: (m: string) => void }) {
  const u = app?.update;
  if (u?.state === "available") return <button className="btn small update" onClick={() => void api.updateGet().catch((e) => onError(String((e as Error)?.message ?? e)))}>Update to {u.version}</button>;
  if (u?.state === "downloading") return <span className="mono muted" role="status">Updating {u.percent}%</span>;
  if (u?.state === "ready") return <button className="btn small update" onClick={() => void api.updateInstall().catch((e) => onError(String((e as Error)?.message ?? e)))}>Restart to update</button>;
  return null;
}
