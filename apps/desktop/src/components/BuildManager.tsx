import { useState } from "react";
import type { Project } from "../../electron/manager";
import { api } from "../lib/api";
import { plainErr } from "../lib/hub";

const FEW = 8;

/** The starred helper on top of Build: one sentence is enough, and it starts the work in the right projects. */
export function BuildManager({ projects, say, onStarted }: { projects: Project[]; say: (m: string) => void; onStarted: (ids: string[]) => void }) {
  const [text, setText] = useState(""), [picked, setPicked] = useState<string[]>([]), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [all, setAll] = useState(false);
  const there = picked.filter((f) => projects.some((p) => p.folder === f && !p.building));
  const start = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api.manage({ request: text, folders: there });
      if (!r) return;
      setText(""); setPicked([]);
      if (r.failed.length) say(`${r.failed.length === 1 ? "One build" : `${r.failed.length} builds`} could not be started: ${r.failed[0].why}`);
      onStarted(r.started.map((s) => s.id));
    } catch (e) { setErr(plainErr(e)); }
    finally { setBusy(false); }
  };
  return (
    <section className="manager" aria-labelledby="manager-name">
      <h2 id="manager-name"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M7 1h2v3h1v2h5v2h-2v2h-1v2h1v3h-2v-1H9v-1H7v1H5v1H3v-3h1v-2H3V8H1V6h5V4h1z" /></svg>Build Manager</h2>
      <p className="muted">Say what you want. It knows your projects, chooses the right ones and starts the work on its own.</p>
      <textarea rows={3} aria-label="What should be built" value={text} maxLength={12000} onChange={(e) => setText(e.target.value)} placeholder="For example: add dark mode to the shop, and fix the sign-in of the blog" />
      {projects.length > 0 && <div className="manager-projects" role="group" aria-label="Projects">
        {(all ? projects : projects.slice(0, FEW)).map((p) => { const on = there.includes(p.folder); return (
          <button key={p.folder} type="button" className="btn small" aria-pressed={on} disabled={busy || p.building || (!on && there.length >= 6)} title={p.building ? `${p.folder} (building now)` : p.folder} onClick={() => setPicked(on ? there.filter((f) => f !== p.folder) : [...there, p.folder])}>{p.building && <span className="dot live" aria-hidden="true" />}{p.name}</button>); })}
        {projects.length > FEW && <button type="button" className="btn ghost small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `${projects.length - FEW} more`}</button>}
      </div>}
      {err && <p className="callout err" role="alert">{err}</p>}
      <div className="actions"><button type="button" className="btn primary" disabled={busy || !text.trim()} onClick={() => void start()}>{busy ? there.length ? "Starting..." : "Choosing the projects..." : there.length ? `Start in ${there.length === 1 ? "it" : `${there.length} projects`}` : "Start"}</button>
        <span className="muted">{there.length ? "Only in what you chose." : "It chooses the projects itself."}</span></div>
    </section>
  );
}
