import type { EarlierSession } from "@xray/engine";
import { Guide } from "./Guide";
import { BrowserCard } from "./BrowserCard";
import { ProfilesSetupStep } from "./hub/HubSetupSteps";
import { getHub, plainErr } from "../lib/hub";
import { useModalFocus } from "../lib/useModalFocus";
import { Icon, ProviderIcon } from "./Icon";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type AppState } from "../lib/api";
import { PROVIDER_COLOR } from "../lib/colors";

export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
      <path d="M.75 .75h22.5v22.5H.75z" strokeWidth="1.5" />
      <path d="M5.5 5.5l4 4M18.5 5.5l-4 4M5.5 18.5l4-4M18.5 18.5l-4-4" strokeWidth="2.5" />
      <path d="M9.5 9.5h5v5h-5z" strokeWidth="1.5" />
    </svg>
  );
}

const PROVS: [string, string][] = [["claude-code", "Claude Code"], ["codex", "Codex"], ["antigravity", "Antigravity"], ["gemini-cli", "Gemini CLI"], ["opencode", "OpenCode"], ["cursor", "Cursor"], ["ollama", "Ollama"], ["lmstudio", "LM Studio"]];

export function Setup({ app, onDone, onDemo }: { app: AppState; onDone: () => void; onDemo: () => void }) {
  const modal = useModalFocus<HTMLDivElement>();
  const [roots, setRoots] = useState<string[]>(app.settings.roots);
  const [provs, setProvs] = useState<string[]>(app.settings.providers);
  const [days, setDays] = useState(app.settings.retentionDays);
  const [onLaunch, setOnLaunch] = useState(app.settings.captureOnLaunch);
  const [useHutch, setUseHutch] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div ref={modal} className="setup" role="dialog" aria-modal="true" aria-label="X-RAY setup">
      <div className="setup-card">
        <Logo size={34} />
        <h1>Set up X-RAY</h1>
        <p className="lede">X-RAY records the files, programs and websites your AI agents use, and keeps it all on this computer. Nothing is recorded until you press Start.</p>
        <div className="step">
          <div className="n">1</div>
          <div>
            <b>Choose folders to watch</b>
            <div className="muted" style={{ margin: "2px 0 8px" }}>X-RAY records file activity only inside these folders. It hides password and key files such as .env.</div>
            {roots.map((r) => <span key={r} className="root-chip">{r}<button className="btn ghost small" aria-label={`Remove ${r}`} onClick={() => setRoots(roots.filter((x) => x !== r))}>×</button></span>)}
            <div><button className="btn small" onClick={async () => { const p = await api.pickRoot(); if (p && !roots.includes(p)) setRoots([...roots, p]); }}>+ Add folder</button></div>
            <Found roots={roots} />
          </div>
        </div>
        <div className="step">
          <div className="n">2</div>
          <div>
            <b>Choose your AI agents</b>
            <div className="muted" style={{ margin: "2px 0 8px" }}>Agents you leave out are never recorded.</div>
            <div className="prov-grid">
              {PROVS.map(([id, label]) => (
                <div key={id} className={"prov " + (provs.includes(id) ? "on" : "")} role="checkbox" aria-checked={provs.includes(id)} tabIndex={0}
                  onClick={() => setProvs(provs.includes(id) ? provs.filter((p) => p !== id) : [...provs, id])}
                  onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setProvs(provs.includes(id) ? provs.filter((p) => p !== id) : [...provs, id]); } }}>
                  <ProviderIcon provider={id} size={20} /> {label}<span className={"check " + (provs.includes(id) ? "on" : "")} aria-hidden="true" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="step">
          <div className="n">3</div>
          <Guide enabled={useHutch} onChange={setUseHutch} />
        </div>
        <div className="step">
          <div className="n">4</div>
          <BrowserCard step enabled={app.settings.browserEnabled} status={app.collectors.find((c) => c.id === "browser")} />
        </div>
        <div className="step">
          <div className="n">5</div>
          <div>
            <b>How long to keep recordings</b>
            <div className="row" style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 6 }}>
              <div className="seg">{[1, 3, 7, 14, 30].map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d}d</button>)}</div>
              <span className="muted">or until they reach {app.settings.retentionMB} MB</span>
            </div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, cursor: "pointer" }}>
              <input type="checkbox" className="sr-only" checked={onLaunch} onChange={(e) => setOnLaunch(e.target.checked)} />
              <span className={"check " + (onLaunch ? "on" : "")} aria-hidden="true" /> Start recording whenever X-RAY opens
            </label>
          </div>
        </div>
        <div className="step">
          <div className="n">6</div>
          <ProfilesSetupStep />
        </div>
        <div className="step">
          <div className="n">7</div>
          <div>
            <b>More tools</b>
            <div className="muted">Add MCP servers, AI providers, and directory apps in Connectors, and automate builds in Schedule.</div>
          </div>
        </div>
        {err && <div className="callout err" style={{ marginTop: 12 }}>{err}</div>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 18, alignItems: "center" }}>
          <button className="btn primary" disabled={busy || !roots.length} onClick={async () => {
            setBusy(true); setErr("");
            try {
              await api.saveSetup({ roots, providers: provs, retentionDays: days, captureOnLaunch: onLaunch });
              const hub = getHub();
              if (hub) {
                const st = await hub.hutchUse(useHutch);
                if (useHutch && st.state === "missing") {
                  void hub.hutchInstall().catch((e) => {
                    setErr(`Hutch could not start installing: ${plainErr(e)}`);
                  });
                }
              }
              onDone();
            }
            catch (e) { setErr(plainErr(e)); }
            finally { setBusy(false); }
          }}>Save & continue</button>
          <button className="btn ghost" onClick={onDemo}>Try the demo first</button>
          <span className="spacer" />
          <span className="faint" style={{ fontSize: 11.5 }}>Never saves full prompts or file contents</span>
        </div>
      </div>
    </div>
  );
}

const WHO: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", "gemini-cli": "Gemini CLI" };
/** Says which AI apps already worked in the chosen folders. */
function Found({ roots }: { roots: string[] }) {
  const [by, setBy] = useState<Record<string, EarlierSession[]>>({});
  useEffect(() => { for (const r of roots) if (!by[r]) void api.sessions(r).then((l) => setBy((x) => ({ ...x, [r]: l }))).catch(() => {}); }, [roots]);
  const list = roots.flatMap((r) => by[r] ?? []);
  if (!list.length) return null;
  const count = new Map<string, number>(); for (const s of list) count.set(s.agent, (count.get(s.agent) ?? 0) + 1);
  const tasks = list.reduce((n, s) => n + s.total, 0), done = list.reduce((n, s) => n + s.done, 0), open = list.filter((s) => s.open).length;
  return <div className="found" role="status"><b>Earlier work found</b>
    <div>{[...count].map(([a, n]) => <span key={a}><ProviderIcon provider={a} size={18} /> {WHO[a]} <small>{n} {n === 1 ? "session" : "sessions"}</small></span>)}</div>
    <p className="muted">{tasks ? `${done} of ${tasks} tasks done. ` : ""}{open ? `${open === 1 ? "One is" : `${open} are`} active now. ` : ""}You can carry on from these in Build.</p></div>;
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
