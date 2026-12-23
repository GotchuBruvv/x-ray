import { useEffect, useRef, useState } from "react";
import type { Service, SetupState } from "@xray/engine";
import { SERVICE_NAMES } from "../../../../packages/engine/src/serviceNames";
import { api, type Connectors } from "../lib/api";
import { getHub, plainErr, type BrowserProfile } from "../lib/hub";

export function BuildAccounts({ folder, needs }: { folder: string; needs?: Service[] }) {
  const [view, setView] = useState<{ missing: Service[]; profiles: Connectors["profiles"] }>();
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [setup, setSetup] = useState<SetupState>();
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true, revision = 0;
    const hub = getHub();
    const load = () => {
      const n = ++revision;
      void Promise.all([api.buildAccounts({ folder }), api.setupGuide("state"), hub?.profiles().catch(() => undefined)])
        .then(([v, state, browsers]) => {
          if (!alive || n !== revision) return;
          setView(v); setSetup(state); setProfiles(browsers?.profiles ?? []); setError("");
        }).catch(e => { if (alive && n === revision) setError(plainErr(e)); });
    };
    load();
    const off = hub?.onChange(load);
    return () => { alive = false; off?.(); };
  }, [folder, needs?.join()]);
  return <>
    {error && <p role="alert">{error}</p>}
    {(needs ?? view?.missing ?? []).map(service => <AccountCard key={service} folder={folder} service={service}
      accounts={view?.profiles.filter(p => p.service === service && p.signedIn) ?? []} profiles={profiles} setup={setup} />)}
  </>;
}

function AccountCard({ folder, service, accounts, profiles, setup }: {
  folder: string; service: Service; accounts: Connectors["profiles"]; profiles: BrowserProfile[]; setup?: SetupState;
}) {
  const [mode, setMode] = useState<"token" | "auto">();
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const name = SERVICE_NAMES[service], line = setup?.lines.find(l => l.service === service);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await work(); } catch (e) { setError(plainErr(e)); } finally { setBusy(false); }
  };
  const pick = (id: string) => run(() => api.connectorPick({ folder, service, id }));
  return <div className="callout account-ask">
    <b>Which {name} account should this project use?</b>
    <div className="actions">
      {accounts.map(p => <button className="btn small" key={p.id} disabled={busy} onClick={() => void pick(p.id)}>{p.who || p.name}{p.who && p.name !== p.who ? " (" + p.name + ")" : ""}</button>)}
      <button className="btn small" aria-expanded={mode === "auto"} onClick={() => setMode("auto")}>Connect automatically</button>
      <button className="btn small" aria-expanded={mode === "token"} onClick={() => setMode("token")}>Paste a token</button>
      <button className="btn small" disabled={busy} onClick={() => void pick("-")}>Not needed</button>
    </div>
    {mode === "auto" && <>
      <p>{profiles.length ? "Whose browser profile? X-RAY signs in for it, presses Allow, takes mailed codes from its Gmail, and keeps the account. The first time you sign in to its window once." : "No browser profiles found."}</p>
      <div className="actions">{profiles.map(p => <button key={p.id} className="btn small" disabled={busy || setup?.running} onClick={() => void run(async () => {
        if (!p.linked) await getHub()!.profilesLink([p.id]);
        await api.buildAccounts({ folder, service, browser: p.id, own });
      })}>{p.name} <small className="muted">{p.account || p.browser}</small></button>)}</div>
      <label className="actions"><input type="checkbox" checked={own} onChange={e => setOwn(e.target.checked)} />Open it in my own Chrome. I press Allow myself.</label>
    </>}
    {line && (setup?.running || mode === "auto") && <p role={line.state === "failed" ? "alert" : "status"}>{line.note || setup?.note || "Connecting..."}</p>}
    {mode === "token" && <form className="actions" onSubmit={e => {
      e.preventDefault();
      const token = input.current!.value.trim();
      input.current!.value = "";
      void run(() => api.buildAccounts({ folder, service, token }));
    }}>
      <input ref={input} aria-label={name + " token"} type="password" autoComplete="off" required maxLength={4096} />
      <button className="btn small" disabled={busy}>Use token</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
