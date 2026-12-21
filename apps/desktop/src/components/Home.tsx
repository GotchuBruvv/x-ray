import { useEffect, useState } from "react";
import type { EarlierSession } from "@xray/engine";
import { api, hasBridge, type AppState, type CaptureRow } from "../lib/api";
import { ProviderIcon } from "./Icon";

interface Props {
  app: AppState | null; captures: CaptureRow[]; recording: boolean;
  onRecord: () => void; onLive: () => void; onOpen: (id: string) => void; onDemo: () => void; onBuild: (folder?: string) => void; onGo: (page: "integrations" | "settings") => void;
}

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
function lasted(c: CaptureRow) {
  if (!c.ended_at) return "";
  const s = Math.max(0, Math.round((Date.parse(c.ended_at) - Date.parse(c.started_at)) / 1000));
  return s < 60 ? `${s} sec` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
}

/** Projects in which an AI already worked, so that it can go on. */
function Earlier({ roots, onBuild }: { roots: string[]; onBuild: (folder: string) => void }) {
  const [all, setAll] = useState<{ root: string; list: EarlierSession[] }[]>([]), key = roots.join("|");
  useEffect(() => { let on = true; void Promise.all(roots.slice(0, 8).map(async (root) => ({ root, list: await api.sessions(root).catch(() => []) }))).then((x) => { if (on) setAll(x.filter((r) => r.list.length).sort((a, b) => b.list[0].at - a.list[0].at).slice(0, 3)); }); return () => { on = false; }; }, [key]);
  if (!all.length) return null;
  return (
    <section className="earlier">
      <h2>Carry on</h2>
      <ul>{all.map(({ root, list }) => { const total = list.reduce((n, s) => n + s.total, 0), done = list.reduce((n, s) => n + s.done, 0); return (
        <li key={root}><div><strong>{root.split(/[\\/]/).filter(Boolean).at(-1)}</strong><span className="muted">{[...new Set(list.map((s) => s.agent))].map((a) => <ProviderIcon key={a} provider={a} size={18} />)} {list.length} {list.length === 1 ? "session" : "sessions"}{total ? `, ${done} of ${total} tasks done` : ""}. Last: {list[0].title}</span></div>
          <button className="btn small" onClick={() => onBuild(root)}>Continue</button></li>); })}</ul>
    </section>
  );
}

/** Where the app opens: record, or go back to something already recorded. */
export function Home({ app, captures, recording, onRecord, onLive, onOpen, onDemo, onBuild, onGo }: Props) {
  const set = app?.settings;
  const past = captures.filter((c) => c.event_count > 0 && !(recording && c.id === app?.capture.captureId));
  const folders = set?.roots ?? [];
  return (
    <div className="view home">
      <h1>{recording ? <>Recording <span className="outline">now</span></> : <>Ready to <span className="outline">record</span></>}</h1>
      <p className="lede">{recording
        ? "Use your AI agents as usual, and stop when you are done."
        : "Start recording, then use your AI agents as usual. X-RAY maps what they read, change, run and connect to."}</p>
      <div className="actions">
        {recording && <button className="btn primary" onClick={onLive}>Open the live map</button>}
        {hasBridge && <button className={"btn " + (recording ? "" : "primary")} disabled={!set?.firstRunDone} onClick={onRecord}>{recording ? "Stop recording" : "Start recording"}</button>}
        {hasBridge && <button className="btn" disabled={!set?.firstRunDone} onClick={() => onBuild()}>Build something</button>}
        {!recording && <button className="btn" onClick={onDemo}>Try the demo</button>}
      </div>
      <Earlier roots={folders} onBuild={onBuild} />
      <div className="home-cols">
        <section>
          <h2>Past recordings</h2>
          {past.length === 0 && <p className="muted">Nothing yet. Your recordings will be listed here.</p>}
          {past.length > 0 && <ul className="rec-list">
            {past.map((c) => (
              <li key={c.id}><button onClick={() => onOpen(c.id)}>
                <strong>{when(c.started_at)}</strong>
                <span>{c.mode === "import" ? "Imported" : lasted(c)}</span>
                <span>{c.event_count.toLocaleString()} events</span>
                <i aria-hidden="true">→</i>
              </button></li>
            ))}
          </ul>}
        </section>
        <section>
          <h2>Watching</h2>
          <dl className="spec">
            <div><dt>Folders</dt><dd>{folders.length ? folders.map((r) => <span key={r} title={r}>{r.split(/[\\/]/).filter(Boolean).at(-1)}</span>) : "None yet"}</dd></div>
            <div><dt>Agents</dt><dd>{(set?.providers ?? []).map((p) => <ProviderIcon key={p} provider={p} size={22} />)}</dd></div>
            <div><dt>Browser</dt><dd>{set?.browserEnabled ? "On" : "Off"}</dd></div>
            <div><dt>Kept for</dt><dd>{set ? `${set.retentionDays} ${set.retentionDays === 1 ? "day" : "days"}` : ""}</dd></div>
          </dl>
          <div className="actions"><button className="btn small" onClick={() => onGo("settings")}>Change</button><button className="btn small" onClick={() => onGo("integrations")}>Connect an agent</button></div>
        </section>
      </div>
    </div>
  );
}
