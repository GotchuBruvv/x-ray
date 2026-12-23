import { useEffect, useState, type ReactNode } from "react";
import { api, type Account, type AppState } from "../lib/api";
import { Guide } from "./Guide";
import { ProviderIcon } from "./Icon";
import { RemoteCard } from "./RemoteCard";
import { AgentsScene, BuildScene, DiveScene, PhoneScene } from "./SetupScenes";
import { InstallStep } from "./InstallStep";
import { OpenDiveSetup } from "./OpenDive";
import { Social } from "./Social";

const plain = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");
/** The steps that X-RAY adds to the first start of the app around it. Each shows an example of its part, and all can be skipped. */
export function SetupPages({ page, app, onApp }: { page: "setup-install" | "setup-build" | "setup-accounts" | "setup-opendive" | "setup-phone"; app: AppState | null; onApp: (s: AppState) => void }) {
  const [hutch, setHutch] = useState(true);
  if (page === "setup-install") return <Frame title="Get everything ready" text="X-RAY installs what it needs. You can go on while it works."><InstallStep /></Frame>;
  if (page === "setup-build") return <BuildStep app={app} onApp={onApp} />;
  if (page === "setup-opendive") return <Frame title="It uses your computer" badge="Experimental" text="Tell it what to do with your voice, and OpenDive clicks and types it for you.">
    <DiveScene />
    <OpenDiveSetup />
  </Frame>;
  if (page === "setup-phone") return <Frame title="All of it on your phone" text="Your phone is a remote control for X-RAY: builds, bots and the screen of this computer.">
    <PhoneScene />
    <section><h3>Your phone</h3><RemoteCard enabled={app?.settings.remoteEnabled ?? false} away={app?.settings.remoteAway ?? false} /></section>
  </Frame>;
  return <Frame title="Agents that work together" text="Give them an errand, and they share it. With your accounts they also send mail and messages for you.">
    <AgentsScene />
    <h3>Your accounts</h3>
    <Social />
    <details className="more-options"><summary>I build software: also connect GitHub, Vercel, Supabase or Cloudflare</summary><Guide enabled={hutch} onChange={setHutch} /></details>
  </Frame>;
}

function BuildStep({ app, onApp }: { app: AppState | null; onApp: (s: AppState) => void }) {
  const [agents, setAgents] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { let on = true; void api.buildAgents().then((l) => { if (on) setAgents(l); }).catch(() => { if (on) setAgents([]); }); return () => { on = false; }; }, []);
  const roots = app?.settings.roots ?? [], ready = agents?.filter((a) => a.found && a.signedIn !== false) ?? [];
  const save = async (change: Partial<AppState["settings"]>) => {
    if (!app) return;
    setBusy(true); setError("");
    try { onApp(await api.saveSetup({ ...app.settings, ...change })); } catch (e) { setError(plain(e)); } finally { setBusy(false); }
  };
  const add = async () => {
    try { const p = await api.pickRoot(); if (p && !roots.includes(p)) await save({ roots: [...roots, p] }); } catch (e) { setError(plain(e)); }
  };
  return (
    <Frame title="Several AIs, one build" text="Say what you want. Your AI apps plan, write, test and review it by themselves.">
      <BuildScene />
      <section>
        <h3>Your AI apps</h3>
        <div className="setup-agents" role="status">
          {!agents && <span className="muted">Looking for your AI apps...</span>}
          {agents && !ready.length && <span className="muted">None yet. Sign in to Claude Code, Codex or Antigravity on this computer, and Build finds it.</span>}
          {ready.map((a) => <span key={a.id}><ProviderIcon provider={a.id} size={20} /> {a.name}</span>)}
        </div>
      </section>
      <section>
        <h3>Folder</h3>
        <p className="muted">Choose where your projects are, or just go on. X-RAY looks only inside these folders, and hides password and key files such as .env.</p>
        {roots.map((r) => <span key={r} className="root-chip">{r}<button type="button" className="btn ghost small" disabled={busy} aria-label={`Remove ${r}`} onClick={() => void save({ roots: roots.filter((x) => x !== r) })}>×</button></span>)}
        <div className="actions"><button type="button" className={"btn " + (roots.length ? "" : "primary")} disabled={busy || !app} onClick={() => void add()}>Choose folder</button></div>
        {roots.length > 0 && <label className="setup-live"><input type="checkbox" className="sr-only" checked={!!app?.settings.captureOnLaunch} disabled={busy} onChange={(e) => void save({ captureOnLaunch: e.target.checked })} /><span className={"check " + (app?.settings.captureOnLaunch ? "on" : "")} aria-hidden="true" /> Show live whenever X-RAY opens</label>}
        {error && <div className="callout err" role="alert">{error}</div>}
      </section>
    </Frame>
  );
}

function Frame({ title, badge, text, children }: { title: string; badge?: string; text: string; children: ReactNode }) {
  return <div className="view setup-page"><h2>{title} {badge && <span className="badge dive-badge">{badge}</span>}</h2><p className="lede">{text}</p>{children}</div>;
}
