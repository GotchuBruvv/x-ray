import { useEffect, useState } from "react";
import type { EarlierSession } from "@xray/engine";
import { api, hasBridge, type AppState, type CaptureRow, type TermInfo } from "../lib/api";
import { getHub, type Schedule } from "../lib/hub";
import type { HomeWidgets } from "../lib/layout";
import { ProviderIcon } from "./Icon";
import { LimitBars } from "./LimitBars";

interface Props {
  app: AppState | null; captures: CaptureRow[]; recording: boolean;
  terms: TermInfo[];
  widgets: HomeWidgets;
  onToggleWidget: (k: keyof HomeWidgets) => void;
  onRecord: () => void; onLive: () => void; onOpen: (id: string) => void; onDemo: () => void;
  onBuild: (folder?: string, termId?: string) => void;
  onGo: (page: "integrations" | "settings" | "schedule" | "connectors" | "usage") => void;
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

const WIDGET_LABELS: [keyof HomeWidgets, string][] = [
  ["actions", "Quick actions"],
  ["activeBuilds", "Active builds"],
  ["limits", "Live limits"],
  ["earlier", "Carry on"],
  ["schedules", "Upcoming schedules"],
  ["recordings", "Past recordings"],
  ["watching", "Watching summary"],
];

/** Configurable command-center home dashboard matching the ink-and-bone design system. */
export function Home({ app, captures, recording, terms, widgets, onToggleWidget, onRecord, onLive, onOpen, onDemo, onBuild, onGo }: Props) {
  const [customize, setCustomize] = useState(false);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const set = app?.settings;
  const past = captures.filter((c) => c.event_count > 0 && !(recording && c.id === app?.capture.captureId));
  const folders = set?.roots ?? [];
  const liveBuilds = terms.filter((t) => t.exit === null && t.agent);

  useEffect(() => {
    const hub = getHub();
    if (!hub || !widgets.schedules) return;
    let on = true;
    void hub.schedules().then((list) => { if (on) setSchedules(list.filter((s) => s.on).slice(0, 4)); }).catch(() => {});
    const off = hub.onChange(() => { void hub.schedules().then((list) => { if (on) setSchedules(list.filter((s) => s.on).slice(0, 4)); }).catch(() => {}); });
    return () => { on = false; off(); };
  }, [widgets.schedules]);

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
          <button type="button" className="btn small" aria-expanded={customize} onClick={() => setCustomize((v) => !v)}>
            {customize ? "Done" : "Customize"}
          </button>
        </div>
      </div>

      {customize && (
        <div className="card home-customize" role="group" aria-label="Dashboard panels">
          <h4>Show on Home</h4>
          <div className="home-widget-toggles">
            {WIDGET_LABELS.map(([k, label]) => (
              <label key={k} className="filter-row">
                <input type="checkbox" className="sr-only" checked={widgets[k]} onChange={() => onToggleWidget(k)} />
                <span className={"check " + (widgets[k] ? "on" : "")} aria-hidden="true" />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {widgets.actions && (
        <div className="actions home-actions">
          {recording && <button className="btn primary" onClick={onLive}>Open the live map</button>}
          {hasBridge && <button className={"btn " + (recording ? "" : "primary")} disabled={!set?.firstRunDone} onClick={onRecord}>{recording ? "Stop recording" : "Start recording"}</button>}
          {hasBridge && <button className="btn" disabled={!set?.firstRunDone} onClick={() => onBuild()}>Build something</button>}
          <button className="btn" onClick={() => onGo("connectors")}>Connectors</button>
          <button className="btn" onClick={() => onGo("schedule")}>Schedule</button>
          {!recording && <button className="btn" onClick={onDemo}>Try the demo</button>}
        </div>
      )}

      {widgets.activeBuilds && liveBuilds.length > 0 && (
        <section className="home-section">
          <div className="home-sec-head">
            <h2>Active builds</h2>
            <button className="btn ghost small" onClick={() => onBuild()}>Open Build</button>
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
                  <button className="btn small" onClick={() => onBuild(t.folder, t.id)}>View</button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {widgets.limits && hasBridge && (
        <section className="home-section">
          <div className="home-sec-head">
            <h2>Limits</h2>
            <button className="btn ghost small" onClick={() => onGo("usage")}>Open Usage</button>
          </div>
          <LimitBars small />
        </section>
      )}

      {widgets.earlier && <Earlier roots={folders} onBuild={onBuild} />}

      {widgets.schedules && schedules.length > 0 && (
        <section className="home-section">
          <div className="home-sec-head">
            <h2>Upcoming schedules</h2>
            <button className="btn ghost small" onClick={() => onGo("schedule")}>Manage</button>
          </div>
          <ul className="rec-list">
            {schedules.map((s) => (
              <li key={s.id}>
                <button onClick={() => onGo("schedule")}>
                  <strong>{s.name}</strong>
                  <span>{s.lead}</span>
                  <span>{s.next ? when(s.next) : "Paused"}</span>
                  <i aria-hidden="true">-&gt;</i>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="home-cols">
        {widgets.recordings && (
          <section>
            <h2>Past recordings</h2>
            {past.length === 0 && <p className="muted">Nothing yet. Your recordings will be listed here.</p>}
            {past.length > 0 && <ul className="rec-list">
              {past.map((c) => (
                <li key={c.id}><button onClick={() => onOpen(c.id)}>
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
              <div><dt>Agents</dt><dd>{(set?.providers ?? []).map((p) => <ProviderIcon key={p} provider={p} size={22} />)}</dd></div>
              <div><dt>Browser</dt><dd>{set?.browserEnabled ? "On" : "Off"}</dd></div>
              <div><dt>Kept for</dt><dd>{set ? `${set.retentionDays} ${set.retentionDays === 1 ? "day" : "days"}` : ""}</dd></div>
            </dl>
            <div className="actions">
              <button className="btn small" onClick={() => onGo("settings")}>Change</button>
              <button className="btn small" onClick={() => onGo("integrations")}>Connect an agent</button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
