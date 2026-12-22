import { useEffect, useState, type ReactNode } from "react";
import { api, type Account, type AppState } from "../lib/api";
import { Guide } from "./Guide";
import { BuildIntro } from "./BuildIntro";
import { ProviderIcon } from "./Icon";
import { HutchSetupStep } from "./hub/HubSetupSteps";
import { LinkIcon, type LinkIconName } from "./LinkIcon";

const plain = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");
const FEATURES: [LinkIconName, string, string][] = [
  ["build", "One leads, the others help", "Say what you want. The lead plans, gives each task to the AI that suits it, and a different AI checks it."],
  ["schedule", "It shows you its plan first", "Change the goals and tasks before it starts, and add to them at any time. Or switch on \"Work on its own\"."],
  ["connectors", "Share the work equally", "Pick several models, also of one app, and switch on \"Share the work equally\". Each gets about the same number of tasks at the same time."],
  ["usage", "It hands over at a limit", "At 95% of a limit the next AI takes over with the same list, notes and context."],
  ["screen", "Follow it in IDE mode", "Read the files while they change, in colour, with tabs and the state of each one in Git."],
  ["settings", "Make room for it", "Drag the left edge of the Build panel to make it wider, nearly to the edge of the window."],
];
const TOOLS: [LinkIconName, string, string][] = [
  ["build", "Build Manager", "One sentence is enough. It finds the right projects and builds in all of them at once."],
  ["graph", "Bots at work", "A live map of your bots: what each one reads, writes, searches and asks the others."],
  ["phone", "Your phone", "Scan a code under Phone. Then follow and start builds from anywhere, as an Android app or from the home screen."],
  ["home", "Home", "What your AI apps do now, what is left to do, and the builds you planned for later."],
  ["graph", "Live map", "Each file, program and website as an agent uses it. Double-click a group to open it. Nothing of it is saved."],
  ["usage", "Usage", "How much is left of each AI plan and when it starts again."],
  ["pc", "Whole PC", "What runs on this computer and how busy it is."],
  ["profiles", "Browser profiles", "A separate profile and token for each of your browsers, under Connectors. X-RAY reads no cookies or passwords."],
  ["accounts", "Accounts", "Which GitHub, Vercel, Cloudflare, Supabase or Hostinger account each project uses. The next step connects them."],
];

/** The three steps that X-RAY adds to the first start of the app around it. */
export function SetupPages({ page, app, onApp }: { page: "setup-build" | "setup-tools" | "setup-accounts"; app: AppState | null; onApp: (s: AppState) => void }) {
  const [hutch, setHutch] = useState(true);
  if (page === "setup-accounts") return <Frame title="Connect your accounts" text="Optional. Choose your Chrome profiles, and each gets accounts of its own. You can leave this running and go on."><Guide enabled={hutch} onChange={setHutch} /></Frame>;
  if (page === "setup-tools") return (
    <Frame title="That is all" text="You find these in the menu on the left. Nothing here needs an account with us.">
      <ul className="setup-features">{TOOLS.map(([icon, name, about]) => <li key={name}><LinkIcon name={icon} size={20} /><div><b>{name}</b><p className="muted">{about}</p></div></li>)}</ul>
      <section><h3>Browser automation</h3><HutchSetupStep interactive on={hutch} onChange={setHutch} /></section>
    </Frame>
  );
  return <BuildStep app={app} onApp={onApp} />;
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
    <Frame title="Build with several AIs" text="Open a project, say what you want, and your AI apps work on it together in real terminals on this computer.">
      <BuildIntro />
      <ul className="setup-features">{FEATURES.map(([icon, name, text]) => <li key={name}><LinkIcon name={icon} size={20} /><div><b>{name}</b><p className="muted">{text}</p></div></li>)}</ul>
      <section>
        <h3>Ready to build</h3>
        <div className="setup-agents" role="status">
          {!agents && <span className="muted">Looking for your AI apps...</span>}
          {agents && !ready.length && <span className="muted">None yet. Sign in to Claude Code, Codex or Antigravity on this computer, and Build finds it.</span>}
          {ready.map((a) => <span key={a.id}><ProviderIcon provider={a.id} size={20} /> {a.name}</span>)}
        </div>
      </section>
      <section>
        <h3>Folders to build in and watch</h3>
        <p className="muted">X-RAY looks only inside these folders. It hides password and key files such as .env.</p>
        {roots.map((r) => <span key={r} className="root-chip">{r}<button type="button" className="btn ghost small" disabled={busy} aria-label={`Remove ${r}`} onClick={() => void save({ roots: roots.filter((x) => x !== r) })}>×</button></span>)}
        <div className="actions"><button type="button" className={"btn " + (roots.length ? "" : "primary")} disabled={busy || !app} onClick={() => void add()}>Choose folder</button></div>
        {roots.length > 0 && <label className="setup-live"><input type="checkbox" className="sr-only" checked={!!app?.settings.captureOnLaunch} disabled={busy} onChange={(e) => void save({ captureOnLaunch: e.target.checked })} /><span className={"check " + (app?.settings.captureOnLaunch ? "on" : "")} aria-hidden="true" /> Show live whenever X-RAY opens</label>}
        {error && <div className="callout err" role="alert">{error}</div>}
      </section>
    </Frame>
  );
}

function Frame({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return <div className="view setup-page"><h2>{title}</h2><p className="lede">{text}</p>{children}</div>;
}
