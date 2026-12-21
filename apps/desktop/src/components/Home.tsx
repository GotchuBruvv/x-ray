import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { EarlierSession } from "@xray/engine";
import { api, hasBridge, type AppState, type CaptureRow, type TermInfo } from "../lib/api";
import { getHub, type Schedule } from "../lib/hub";
import type { HomeWidgets } from "../lib/layout";
import { PanelChooser } from "./PanelChooser";
import { ProviderIcon } from "./Icon";
import { LimitBars } from "./LimitBars";

interface Props {
  app: AppState | null; captures: CaptureRow[]; recording: boolean;
  terms: TermInfo[];
  widgets: HomeWidgets;
  order: (keyof HomeWidgets)[];
  onToggleWidget: (k: keyof HomeWidgets) => void;
  onOrder: (order: (keyof HomeWidgets)[]) => void;
  onRecord: () => void; onLive: () => void; onOpen: (id: string) => void; onDemo: () => void;
  onBuild: (folder?: string, termId?: string) => void;
  onGo: (page: "integrations" | "settings" | "schedule" | "connectors" | "guide" | "usage") => void;
}

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
function lasted(c: CaptureRow) {
  if (!c.ended_at) return "";
  const s = Math.max(0, Math.round((Date.parse(c.ended_at) - Date.parse(c.started_at)) / 1000));
  return s < 60 ? `${s} sec` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
}

function Earlier({ roots, onBuild }: { roots: string[]; onBuild: (folder: string) => void }) {
  const [all, setAll] = useState<{ root: string; list: EarlierSession[] }[]>([]), key = roots.join("|");
  useEffect(() => {
    let on = true;
    void Promise.all(roots.slice(0, 8).map(async (root) => ({ root, list: await api.sessions(root).catch(() => []) }))).then((x) => {
      if (on) setAll(x.filter((r) => r.list.length).sort((a, b) => b.list[0].at - a.list[0].at).slice(0, 3));
    });
    return () => { on = false; };
  }, [key]);
  if (!all.length) return null;
  return (
    <section className="earlier">
      <h2>Carry on</h2>
      <ul>{all.map(({ root, list }) => {
        const total = list.reduce((n, s) => n + s.total, 0), done = list.reduce((n, s) => n + s.done, 0);
        return (
          <li key={root}>
            <div>
              <strong>{root.split(/[\\/]/).filter(Boolean).at(-1)}</strong>
              <span className="muted">
                {[...new Set(list.map((s) => s.agent))].map((a) => <ProviderIcon key={a} provider={a} size={18} />)} {list.length} {list.length === 1 ? "session" : "sessions"}{total ? `, ${done} of ${total} tasks done` : ""}. Last: {list[0].title}
              </span>
            </div>
            <button className="btn small" onClick={() => onBuild(root)}>Continue</button>
          </li>
        );
      })}</ul>
    </section>
  );
}

/** Configurable command-center home dashboard matching the ink-and-bone design system. */
export function Home({ app, captures, recording, terms, widgets, order, onToggleWidget, onOrder, onRecord, onLive, onOpen, onDemo, onBuild, onGo }: Props) {
  const [customize, setCustomize] = useState(false);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [schedErr, setSchedErr] = useState("");
  const set = app?.settings;
  const past = captures.filter((c) => c.event_count > 0 && !(recording && c.id === app?.capture.captureId));
  const folders = set?.roots ?? [];
  const liveBuilds = terms.filter((t) => t.exit === null && t.agent);
  const visibleBottom = Number(widgets.recordings) + Number(widgets.watching);
  const anyVisible = Object.values(widgets).some(Boolean);
  const statusLabel = recording ? "Recording" : app?.capture.state && app.capture.state !== "stopped" ? "Live only" : "Idle";

  useEffect(() => {
    const hub = getHub();
    if (!hub || !widgets.schedules) { setSchedErr(""); return; }
    let on = true;
    const fetchSchedules = () => {
      void hub.schedules()
        .then((list) => { if (on) { setSchedules(list.filter((s) => s.on).slice(0, 4)); setSchedErr(""); } })
        .catch(() => { if (on) setSchedErr("Could not load upcoming schedules."); });
    };
    fetchSchedules();
    const off = hub.onChange(fetchSchedules);
    return () => { on = false; off(); };
  }, [widgets.schedules]);

  useEffect(() => {
    if (!customize) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".overlay")) { e.preventDefault(); setCustomize(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [customize]);

  // Recordings and what is watched share a row, at the place of the first of the two.
  const pair = order.find((k) => widgets[k] && (k === "recordings" || k === "watching"));
  const bottom = visibleBottom > 0 && (
        <div className={"home-cols" + (visibleBottom === 1 ? " single" : "")}>
          {widgets.recordings && (
            <section>
              <h2>Past recordings</h2>
              {past.length === 0 && <p className="muted" role="status">Nothing yet. Your recordings will be listed here.</p>}
              {past.length > 0 && <ul className="rec-list">
                {past.map((c) => (
                  <li key={c.id}><button type="button" onClick={() => onOpen(c.id)}>
                    <strong>{when(c.started_at)}</strong>
                    <span>{c.mode === "import" ? "Imported" : lasted(c)}</span>
                    <span>{c.event_count.toLocaleString()} events</span>
                    <i aria-hidden="true">-&gt;</i>
                  </button></li>
                ))}
              </ul>}
            </section>
          )}
          {widgets.watching && (
            <section>
              <h2>Watching</h2>
              <dl className="spec">
                <div><dt>Folders</dt><dd>{folders.length ? folders.map((r) => <span key={r} title={r}>{r.split(/[\\/]/).filter(Boolean).at(-1)}</span>) : "None yet"}</dd></div>
                <div><dt>Agents</dt><dd>{(set?.providers ?? []).length ? (set?.providers ?? []).map((p) => <ProviderIcon key={p} provider={p} size={22} />) : "None selected"}</dd></div>
                <div><dt>Browser</dt><dd>{set?.browserEnabled ? "On" : "Off"}</dd></div>
                <div><dt>Kept for</dt><dd>{set ? `${set.retentionDays} ${set.retentionDays === 1 ? "day" : "days"}` : "—"}</dd></div>
              </dl>
              <div className="actions">
                <button type="button" className="btn small" onClick={() => onGo("settings")}>Change</button>
                <button type="button" className="btn small" onClick={() => onGo("integrations")}>Connect an agent</button>
              </div>
            </section>
          )}
        </div>
      );
  const panels: Record<keyof HomeWidgets, ReactNode> = {
    actions: widgets.actions && (
        <div className="actions home-actions">
          {recording && <button type="button" className="btn primary" onClick={onLive}>Open the live map</button>}
          {hasBridge && <button type="button" className={"btn " + (recording ? "" : "primary")} disabled={!set?.firstRunDone} onClick={onRecord}>{recording ? "Stop recording" : "Start recording"}</button>}
          {hasBridge && <button type="button" className="btn" disabled={!set?.firstRunDone} onClick={() => onBuild()}>Build something</button>}
          <button type="button" className="btn" onClick={() => onGo("guide")}>Connect accounts</button>
          <button type="button" className="btn" onClick={() => onGo("schedule")}>Schedule a build</button>
          {!recording && <button type="button" className="btn" onClick={onDemo}>Try the demo</button>}
        </div>
      ),
    activeBuilds: widgets.activeBuilds && liveBuilds.length > 0 && (
        <section className="home-section">
          <div className="home-sec-head">
            <h2>Active builds</h2>
            <button type="button" className="btn ghost small" onClick={() => onBuild()}>Open Build</button>
          </div>
          <div className="home-grid">
            {liveBuilds.map((t) => {
              const all = [...(t.progress?.goals ?? []), ...(t.progress?.tasks ?? [])];
              const done = all.filter((x) => x.state === "done").length;
              const pct = all.length ? Math.round((done / all.length) * 100) : 0;
              return (
                <article className="card home-build-card" key={t.id}>
                  <div className="row">
                    <b>{t.title}</b>
                    <span className="badge live"><span className="dot live" />{pct}%</span>
                  </div>
                  <div className="mono muted">{t.folder.split(/[\\/]/).filter(Boolean).at(-1)}</div>
                  <div className="bar"><i style={{ width: `${pct}%` }} /></div>
                  <small className="muted">{t.progress?.now || "Running"}</small>
                  <button type="button" className="btn small" onClick={() => onBuild(t.folder, t.id)}>View</button>
                </article>
              );
            })}
          </div>
        </section>
      ),
    limits: widgets.limits && hasBridge && (
        <section className="home-section">
          <div className="home-sec-head">
            <h2>Limits</h2>
            <button type="button" className="btn ghost small" onClick={() => onGo("usage")}>Open Usage</button>
          </div>
          <LimitBars small />
        </section>
      ),
    earlier: widgets.earlier && <Earlier roots={folders} onBuild={onBuild} />,
    schedules: widgets.schedules && (schedErr || schedules.length > 0) && (
        <section className="home-section">
          <div className="home-sec-head">
            <h2>Upcoming schedules</h2>
            <button type="button" className="btn ghost small" onClick={() => onGo("schedule")}>Manage</button>
          </div>
          {schedErr ? (
            <div className="callout err" role="alert">{schedErr}</div>
          ) : (
            <ul className="rec-list">
              {schedules.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => onGo("schedule")}>
                    <strong>{s.name}</strong>
                    <span>{s.lead}</span>
                    <span>{s.next ? when(s.next) : "Paused"}</span>
                    <i aria-hidden="true">-&gt;</i>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ),
    recordings: pair === "recordings" && bottom,
    watching: pair === "watching" && bottom,
  };

  return (
    <div className="view home">
      <div className="home-top">
        <div>
          <h1>{recording ? <>Recording <span className="outline">now</span></> : <>Ready to <span className="outline">record</span></>}</h1>
          <p className="lede">{recording
            ? "Use your AI agents as usual, and stop when you are done."
            : "Start recording, follow active builds, and inspect every file, command, and web call your agents make."}</p>
        </div>
        <div className="actions">
          <button type="button" className="btn small" aria-expanded={customize} aria-controls="home-customize-panel" onClick={() => setCustomize((v) => !v)}>
            {customize ? "Done" : "Customize"}
          </button>
        </div>
      </div>

      {customize && (
        <div id="home-customize-panel" className="card home-customize" role="group" aria-label="Dashboard panels">
          <div className="row">
            <h4>Show on Home</h4>
            <span className="faint mono" style={{ fontSize: 10.5 }}>Press Esc when done</span>
          </div>
          <PanelChooser widgets={widgets} order={order} onToggle={onToggleWidget} onOrder={onOrder} />
        </div>
      )}

      <div className="home-metrics" role="group" aria-label="Overview">
        <button type="button" className="stat" onClick={() => onLive()}>
          <span className="v">{statusLabel}</span>
          <span className="l">Session status</span>
        </button>
        <button type="button" className="stat" onClick={() => onGo("settings")}>
          <span className="v">{folders.length}</span>
          <span className="l">{folders.length === 1 ? "Watched folder" : "Watched folders"}</span>
        </button>
        <button type="button" className="stat" onClick={() => onBuild()}>
          <span className="v">{liveBuilds.length}</span>
          <span className="l">{liveBuilds.length === 1 ? "Active build" : "Active builds"}</span>
        </button>
        <div className="stat" role="listitem">
          <div className="v">{past.length}</div>
          <div className="l">{past.length === 1 ? "Past recording" : "Past recordings"}</div>
        </div>
      </div>

      {!anyVisible && (
        <div className="callout home-empty-state" role="status">
          All Home panels are hidden. Select <b>Customize</b> above to choose which panels to show.
        </div>
      )}

      {order.map((k) => <Fragment key={k}>{panels[k]}</Fragment>)}
    </div>
  );
}
