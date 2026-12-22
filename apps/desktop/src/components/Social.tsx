import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { SITE_ICON } from "../lib/siteIcons";
import "./social.css";

type Row = { name: string; url: string; state: string; allowed: boolean };
export type AccountsView = { groups: { id: string; name: string }[]; agent?: string; rows: Row[] };

export function Social() {
  const [view, show] = useState<AccountsView>();
  const [chosen, choose] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [note, say] = useState("");
  const [out, confirm] = useState("");
  const going = useRef(false), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  async function run(actions: object[]) {
    if (going.current) return false;
    going.current = true;
    say(""); confirm("");
    let failed = false;
    for (const action of actions) {
      if (!here.current) break;
      setBusy("url" in action ? String(action.url) : "loading");
      try { show(await api.social({ agent: view?.agent, ...action })); }
      catch { failed = true; }
    }
    if (failed) say("Could not finish. Check the browser and use a unique name and HTTPS home address for a new site.");
    setBusy("");
    going.current = false;
    return !failed;
  }
  useEffect(() => { void run([{}]); }, []);
  return <section className="conn-section social">
    <h3>Social and mail</h3>
    <p className="muted">Sign in yourself once, then close the window. From then on your bots can use the site when you ask them to. Switch a site off and they cannot open it. X-RAY never sees your passwords or messages. Bots shown together share one browser.</p>
    {view && !view.groups.length && <p>Create a bot first to use its browser.</p>}
    {view?.agent && <>
      <div className="social-actions">
        <label>Bots <select disabled={!!busy} value={view.agent} onChange={e => { choose([]); void run([{ agent: e.target.value }]); }}>
          {view.groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select></label>
        <button className="btn primary small" disabled={!!busy || !chosen.length} onClick={() => void run(chosen.map(url => ({ action: "open", url })))}>Connect all ({chosen.length})</button>
        <button className="btn ghost small" disabled={!!busy} onClick={() => void run([{}])}>Check again</button>
      </div>
      {view.rows.map(({ name, url, state, allowed }) => <div className="social-row" key={url}>
        <label title={url}><input type="checkbox" disabled={!!busy} checked={chosen.includes(url)} onChange={e => choose(e.target.checked ? [...chosen, url] : chosen.filter(x => x !== url))} />
          <span aria-hidden="true">{Object.hasOwn(SITE_ICON, name) ? <svg width={18} height={18} viewBox="0 0 24 24" fill={SITE_ICON[name][1]}><path d={SITE_ICON[name][0]} /></svg> : name[0]}</span>{name}</label>
        <small>{busy === url ? "Working..." : state}</small>
        <button className="btn small" disabled={!!busy} onClick={() => void run([{ action: "open", url }])}>{state === "Signed in" ? "Open" : "Sign in"}</button>
        <button className="btn ghost small" disabled={!!busy} onClick={() => confirm(url)}>Sign out</button>
        <label><input type="checkbox" role="switch" disabled={!!busy} checked={allowed} onChange={e => void run([{ action: "allow", url, allowed: e.target.checked }])} />Bots may use it</label>
        {out === url && <div className="social-actions">Clear {name} site data in this browser? This can sign you out of related sites too.
          <button className="btn small" onClick={() => void run([{ action: "out", url }])}>Yes, sign out</button>
          <button className="btn ghost small" onClick={() => confirm("")}>Cancel</button>
        </div>}
      </div>)}
      <details><summary>Add another website</summary>
        <form className="social-actions" onSubmit={e => {
          e.preventDefault();
          const form = e.currentTarget, fields = new FormData(form);
          void run([{ action: "add", name: fields.get("name"), url: fields.get("url") }]).then(ok => { if (ok) form.reset(); });
        }}>
          <input name="name" required maxLength={48} aria-label="Website name" placeholder="Name" />
          <input name="url" type="url" required pattern="https://.*" aria-label="Website home address" placeholder="https://example.com" />
          <button className="btn small" disabled={!!busy}>Add website</button>
        </form>
      </details>
    </>}
    {note && <p role="alert">{note}</p>}
  </section>;
}
