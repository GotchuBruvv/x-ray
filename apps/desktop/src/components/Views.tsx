import { InstallStep } from "./InstallStep";
import { HutchSetupStep } from "./hub/HubSetupSteps";
import { MAC, SYSTEM } from "../lib/os";
import { useModalFocus } from "../lib/useModalFocus";
import { ProviderIcon } from "./Icon";
import { useEffect, useState } from "react";
import type { XEvent } from "@xray/schema";
import { ts, type GraphState } from "@xray/graph";
import { agentColor } from "../lib/colors";
import { BrowserCard } from "./BrowserCard";
import { FIXED_PAGES, PAGES } from "../lib/layout";
import { api, embedded, type AppState } from "../lib/api";

const bytes = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(2) + " GB" : n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : n > 1e3 ? (n / 1e3).toFixed(1) + " KB" : Math.round(n) + " B");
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

// ===================================================================== Connections

function ImportSettings({ app, refresh }: { app: AppState | null; refresh: () => void }) {
  const [importNote, setImportNote] = useState<{ provider: string; tone: FeedbackTone; message: string }>({ provider: "", tone: "info", message: "" });
  const selectArtifacts = async (provider: import("@xray/engine").ImportProvider) => {
    try {
      const { count } = await api.importArtifacts({ provider });
      setImportNote({
        provider,
        tone: count ? "ok" : "info",
        message: count
          ? "Imported " + count + (count === 1 ? " event. " : " events. ") + "Open the import from Home."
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
    <section className="settings-section" id="settings-import">
      <h3>Import artifacts and set up Claude Code</h3>
      {msg && <FeedbackBar tone={msg.tone} text={msg.text} onDismiss={() => setMsg(null)} />}
      {loadErr && <FeedbackBar tone="err" text={loadErr} />}
      <div className="grid-cards">
        {cards.filter(c => ["antigravity", "claude-code", "codex"].includes(c.provider)).map((c) => (
          <div className="card int-card" key={c.provider}>
            <div className="row"><h3><ProviderIcon provider={c.provider} size={24} />{c.name}</h3><span className={"badge " + stateCls(c.state)}>{c.state.replace("_", " ")}</span></div>
            <div className="note mono">{c.version ?? ""} {c.executable ?? "not found"}</div>
            <div className="note"><b>Integration:</b> {c.integration} · <b>Data:</b> {c.dataSource}</div>
            <ul>{c.capabilities.map((x: string) => <li key={x}>{x}</li>)}</ul>
            {c.note && <div className="note">{c.note}</div>}
            <div className="int-card-foot">
                <div className="actions">
                  <button type="button" className={c.provider === "antigravity" ? "btn primary small" : "btn small"}
                    onClick={() => void selectArtifacts(c.provider)}>Import artifacts…</button>
                </div>
                <div className="note">X-RAY reads only the files you select. It keeps titles, checklist lines and change counts.</div>
                {importNote.provider === c.provider && <FeedbackBar tone={importNote.tone} text={importNote.message} onDismiss={() => setImportNote({ provider: "", tone: "info", message: "" })} />}
              {c.provider === "claude-code" && c.state !== "not_installed" && (
                <div style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {roots.length === 0 && <span className="note">Choose a folder to watch first.</span>}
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
    </section>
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
      <h4 className="muted" style={{ margin: "22px 0 8px", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase" }}>AI programs in this view</h4>
      <div className="grid-cards">
        {[...byActor.values()].map((a) => (
          <div className="card" key={a.label}>
            <div className="row"><h3><ProviderIcon provider={a.provider} size={24} />{a.label}</h3><span className="mono muted">{a.pts.at(-1)?.cpu.toFixed(1)}% · {bytes(a.pts.at(-1)?.ws ?? 0)}</span></div>
            <Chart pts={a.pts.map((p) => ({ t: p.t, v: p.cpu }))} max={Math.max(5, Math.ceil(Math.max(...a.pts.map((p) => p.cpu)) / 5) * 5)} say={(v) => v.toFixed(v < 10 ? 1 : 0) + "%"} color={agentColor("x", a.provider)} />
          </div>
        ))}
        {!byActor.size && <div className="callout">No AI program is in this view.</div>}
      </div>
      <p className="faint" style={{ marginTop: 14, fontSize: 11.5 }}>Measured every 2 seconds.</p>
    </div>
  );
}

// ===================================================================== Settings

import type { LayoutPrefs } from "../lib/layout";

type SettingsArea = "roots" | "retention" | "updates" | "startup" | "appearance" | "layout" | "export";
type SettingsFeedback = { area: SettingsArea; tone: FeedbackTone; text: string };

const SETTINGS_SECTIONS: [string, string][] = [
  ["settings-start", "First start"],
  ["settings-hutch", "Hutch"],
  ["settings-recording", "Watching & privacy"],
  ["settings-appearance", "Appearance & layout"],
  ["settings-system", "System & updates"],
  ["settings-import", "Import and Claude Code"],
  ["settings-export", "Export"],
];

export function SettingsView({ app, refresh, events, isDemo, onTheme, layout, onLayout, onResetLayout, say }: {
  app: AppState | null; refresh: () => void; events: XEvent[]; isDemo: boolean; onTheme: (k: string, v: string) => void;
  layout?: LayoutPrefs; onLayout?: (patch: Partial<LayoutPrefs>) => void; onResetLayout?: () => void; say?: (m: string) => void;
}) {
  const [exp, setExp] = useState<{ format: string; content: string } | null>(null);
  const [hutchOn, setHutchOn] = useState(true);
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
      <p className="lede">Live activity is shown and never saved. Only a phone you pair can see it too.</p>

      <nav className="settings-nav" aria-label="Settings sections">
        {SETTINGS_SECTIONS.filter(([id]) => embedded ? id !== "settings-system" : id !== "settings-start").map(([id, label]) => (
          <button key={id} type="button" className="btn small" onClick={() => jumpTo(id)}>{label}</button>
        ))}
      </nav>

      <div className="settings-sections">
        {embedded && <section id="settings-start" className="settings-section" aria-labelledby="settings-h-start">
          <div className="settings-sec-head">
            <h3 id="settings-h-start">First start</h3>
            <p className="muted">Go through the whole setup again: install what is missing, connect your AIs, accounts, OpenDive and your phone. Your bots, chats and accounts stay.</p>
          </div>
          <div className="actions"><button type="button" className="btn primary" onClick={() => void api.firstStart().catch((e) => say?.(plainErr(e)))}>Show the first start again</button></div>
          <InstallStep folded />
        </section>}
        <section id="settings-hutch" className="settings-section" aria-labelledby="settings-h-hutch">
          <div className="settings-sec-head">
            <h3 id="settings-h-hutch">Browser automation</h3>
            <p className="muted">When Hutch is off, new builds and Automatic setup do not use it. A build that already runs keeps it until it ends or another AI takes over.</p>
          </div>
          <div className="card settings-card"><HutchSetupStep interactive on={hutchOn} onChange={setHutchOn} /></div>
        </section>
        <section id="settings-recording" className="settings-section" aria-labelledby="settings-h-recording">
          <div className="settings-sec-head">
            <h3 id="settings-h-recording">Watching & privacy</h3>
            <p className="muted">Choose which folders and browser tabs X-RAY can observe.</p>
          </div>
          <div className="settings-grid">
            <div className="card settings-card">
              <div className="row">
                <h4>Folders to watch</h4>
                <span className="badge">{(app?.settings.roots ?? []).length}</span>
              </div>
              <div className="note">X-RAY never watches files outside these folders.</div>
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
                {app && <label className="filter-row">
                  <input type="checkbox" checked={app.settings.captureOnLaunch} disabled={busy.roots || !app.settings.firstRunDone} onChange={async e => {
                    setAreaBusy("roots", true);
                    try { await api.saveSetup({ ...app.settings, captureOnLaunch: e.target.checked }); refresh(); }
                    catch (err) { report("roots", err); }
                    finally { setAreaBusy("roots", false); }
                  }} />
                  Start live on launch
                </label>}
                <div className="note">Changes apply the next time you turn on the live view.</div>
                {areaFeedback("roots")}
              </div>
            </div>

            <div className="card settings-card">
              <div className="row">
                <h4>Saved recordings</h4>
                <span className="badge mono">{(app?.stats.stored ?? 0).toLocaleString()} events</span>
              </div>
              <div className="note">Imports, and recordings from older versions. The oldest are deleted first, after this many days or at 500 MB. Nothing live is added.</div>
              <div className="settings-row">
                <label className="settings-row-label" htmlFor="settings-retention">Retention period</label>
                <div className="settings-row-ctrl">
                  <select id="settings-retention" className="btn small" disabled={busy.retention} aria-label="Retention period" value={app?.settings.retentionDays ?? 7} onChange={async (e) => {
                    const days = Number(e.target.value);
                    setAreaBusy("retention", true);
                    try {
                      await api.setRetention(days);
                      refresh();
                      notifyLocal("retention", "ok", `Keeping saved recordings for ${days} ${days === 1 ? "day" : "days"}.`);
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
                      notifyLocal("retention", "ok", "Deleted all saved recordings.");
                    } catch (e) { report("retention", e); }
                    finally { setAreaBusy("retention", false); }
                  }}>Delete all saved recordings...</button>
                </div>
                {areaFeedback("retention")}
              </div>
            </div>

            {!embedded && <BrowserCard enabled={app?.settings.browserEnabled ?? false} status={app?.collectors.find((c) => c.id === "browser")} />}
          </div>
        </section>

        <section id="settings-appearance" className="settings-section" aria-labelledby="settings-h-appearance">
          <div className="settings-sec-head">
            <h3 id="settings-h-appearance">Appearance & layout</h3>
            <p className="muted">Changes apply immediately and are saved on this computer.</p>
          </div>
          <div className="settings-grid">
            {!embedded && <div className="card settings-card">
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
            </div>}

            {layout && onLayout && (
              <div className="card settings-card">
                <h4>Layout & dashboard</h4>
                <div className="settings-rows">
                  {!embedded && <div className="settings-row">
                    <span className="settings-row-label">Density</span>
                    <div className="settings-row-ctrl">
                      <div className="seg" role="group" aria-label="Density">
                        <button type="button" aria-pressed={layout.density === "comfortable"} onClick={() => updateLayoutPref({ density: "comfortable" }, "Density set to comfortable.")}>Comfortable</button>
                        <button type="button" aria-pressed={layout.density === "compact"} onClick={() => updateLayoutPref({ density: "compact" }, "Density set to compact.")}>Compact</button>
                      </div>
                    </div>
                  </div>}
                  <div className="settings-row">
                    <span className="settings-row-label">Map detail</span>
                    <div className="settings-row-ctrl">
                      <div className="seg" role="group" aria-label="Map detail">
                        <button type="button" aria-pressed={layout.mapDetail === "simple"} onClick={() => updateLayoutPref({ mapDetail: "simple", mapChosen: true }, "Map detail set to simple.")}>Simple</button>
                        <button type="button" aria-pressed={layout.mapDetail === "compact"} onClick={() => updateLayoutPref({ mapDetail: "compact", mapChosen: true }, "Map detail set to compact.")}>Compact</button>
                        <button type="button" aria-pressed={layout.mapDetail === "balanced"} onClick={() => updateLayoutPref({ mapDetail: "balanced", mapChosen: true }, "Map detail set to balanced.")}>Balanced</button>
                        <button type="button" aria-pressed={layout.mapDetail === "detailed"} onClick={() => updateLayoutPref({ mapDetail: "detailed", mapChosen: true }, "Map detail set to detailed.")}>Detailed</button>
                      </div>
                    </div>
                  </div>
                  {!embedded && <><div className="settings-row">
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
                  </div></>}
                </div>
                <div className="settings-card-foot">{areaFeedback("layout")}</div>
              </div>
            )}

            {!embedded && layout && onLayout && (
              <div className="card settings-card">
                <h4>Menu</h4>
                {!embedded && <><div className="settings-subblock">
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
                  
                </div></>}
              </div>
            )}
          </div>
        </section>

        {!embedded && <section id="settings-system" className="settings-section" aria-labelledby="settings-h-system">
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
        </section>}

        <ImportSettings app={app} refresh={refresh} />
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
              {!events.length && <div className="note">Turn on the live view or try the demo to export events.</div>}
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
