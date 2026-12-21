import { useModalFocus } from "../lib/useModalFocus";
import { Icon, ProviderIcon } from "./Icon";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type AppState } from "../lib/api";
import { PROVIDER_COLOR } from "../lib/colors";

export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="xg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7AA2FF" /><stop offset="1" stopColor="#9B7BFF" /></linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="none" stroke="url(#xg)" strokeWidth="1.6" />
      <path d="M7 7l10 10M17 7L7 17" stroke="var(--text)" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2.2" fill="#3DFFA8" />
    </svg>
  );
}

const PROVS: [string, string][] = [["claude-code", "Claude Code"], ["codex", "Codex"], ["antigravity", "Antigravity"], ["gemini-cli", "Gemini CLI"], ["opencode", "OpenCode"], ["cursor", "Cursor"], ["ollama", "Ollama"], ["lmstudio", "LM Studio"]];

export function Setup({ app, onDone, onDemo }: { app: AppState; onDone: () => void; onDemo: () => void }) {
  const modal = useModalFocus<HTMLDivElement>();
  const [roots, setRoots] = useState<string[]>(app.settings.roots);
  const [provs, setProvs] = useState<string[]>(app.settings.providers);
  const [days, setDays] = useState(app.settings.retentionDays);
  const [onLaunch, setOnLaunch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div ref={modal} className="setup" role="dialog" aria-modal="true" aria-label="X-RAY setup">
      <div className="setup-card">
        <Logo size={34} />
        <h1>See what your AI is actually doing.</h1>
        <p className="lede">X-RAY records which files, processes, tools and network destinations your AI agents touch — locally, with evidence for every line it draws. Capture stays <b>off</b> until you choose what to watch.</p>
        <div className="step">
          <div className="n">1</div>
          <div>
            <b>Authorize project folders</b>
            <div className="muted" style={{ margin: "2px 0 8px" }}>File activity is recorded only inside these folders. Credential files (.env, SSH keys, tokens) are always excluded.</div>
            {roots.map((r) => <span key={r} className="root-chip">{r}<button className="btn ghost small" aria-label={`Remove ${r}`} onClick={() => setRoots(roots.filter((x) => x !== r))}>×</button></span>)}
            <div><button className="btn small" onClick={async () => { const p = await api.pickRoot(); if (p && !roots.includes(p)) setRoots([...roots, p]); }}>+ Add folder</button></div>
          </div>
        </div>
        <div className="step">
          <div className="n">2</div>
          <div>
            <b>Choose AI clients to observe</b>
            <div className="muted" style={{ margin: "2px 0 8px" }}>Detected by executable identity. Events from unchecked clients are dropped before storage.</div>
            <div className="prov-grid">
              {PROVS.map(([id, label]) => (
                <div key={id} className={"prov " + (provs.includes(id) ? "on" : "")} role="checkbox" aria-checked={provs.includes(id)} tabIndex={0}
                  onClick={() => setProvs(provs.includes(id) ? provs.filter((p) => p !== id) : [...provs, id])}
                  onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setProvs(provs.includes(id) ? provs.filter((p) => p !== id) : [...provs, id]); } }}>
                  <ProviderIcon provider={id} size={20} /> {label}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="step">
          <div className="n">3</div>
          <div>
            <b>Retention</b>
            <div className="row" style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 6 }}>
              <div className="seg">{[1, 3, 7, 14, 30].map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d}d</button>)}</div>
              <span className="muted">or 500 MB of metadata, whichever first</span>
            </div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, cursor: "pointer" }}>
              <input type="checkbox" className="sr-only" checked={onLaunch} onChange={(e) => setOnLaunch(e.target.checked)} />
              <span className={"check " + (onLaunch ? "on" : "")} aria-hidden="true" /> Start capturing automatically when X-RAY launches
            </label>
          </div>
        </div>
        {err && <div className="callout err" style={{ marginTop: 12 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 18, alignItems: "center" }}>
          <button className="btn primary" disabled={busy || !roots.length} onClick={async () => {
            setBusy(true); setErr("");
            try { await api.saveSetup({ roots, providers: provs, retentionDays: days, captureOnLaunch: onLaunch }); onDone(); }
            catch (e) { setErr(String((e as Error).message ?? e)); }
            finally { setBusy(false); }
          }}>Save & continue</button>
          <button className="btn ghost" onClick={onDemo}>Explore the demo first</button>
          <span className="spacer" />
          <span className="faint" style={{ fontSize: 11.5 }}>Metadata only · no prompts, file contents or reasoning</span>
        </div>
      </div>
    </div>
  );
}

export interface Command { id: string; label: string; hint?: string; icon?: string; iconName?: string | null; run: () => void }

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const modal = useModalFocus<HTMLDivElement>();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => inp.current?.focus(), []);
  const list = useMemo(() => {
    const s = q.toLowerCase().trim();
    return (s ? commands.filter((c) => (c.label + " " + (c.hint ?? "")).toLowerCase().includes(s)) : commands).slice(0, 60);
  }, [q, commands]);
  return (
    <div className="overlay" onClick={onClose}>
      <div ref={modal} className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <input ref={inp} value={q} placeholder="Search files, agents, hosts, commands…" onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.stopPropagation(); onClose(); }
            if (e.key === "ArrowDown") { e.preventDefault(); if (list.length) setI(Math.min(list.length - 1, i + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setI(Math.max(0, i - 1)); }
            if (e.key === "Enter" && list[i]) { list[i].run(); onClose(); }
          }} aria-activedescendant={list[i]?.id} />
        <div className="items" role="listbox">
          {list.map((c, k) => (
            <div key={c.id} id={c.id} className="item" role="option" aria-selected={k === i} onMouseEnter={() => setI(k)} onClick={() => { c.run(); onClose(); }}>
              {c.iconName ? <Icon name={c.iconName} size={20} /> : <span className="faint">{c.icon ?? "›"}</span>}<span>{c.label}</span><span className="h">{c.hint}</span>
            </div>
          ))}
          {!list.length && <div className="item muted">No matches</div>}
        </div>
      </div>
    </div>
  );
}
