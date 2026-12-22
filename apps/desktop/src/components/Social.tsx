import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { SITE_ICON } from "../lib/siteIcons";
import "./social.css";

type Row = { name: string; url: string; state: string; allowed: boolean };
export type AccountsView = { spaces: { id: string; name: string }[]; space: string; rows: Row[] };
const isIn = (r: Row) => r.state === "Signed in" || r.state === "Opened before";
const SAYS: Record<string, string> = { "Signed in": "Connected", "Opened before": "Connected", "Not signed in": "", Unknown: "" };

/** Apps and mail by profile: each profile has its own WhatsApp, Gmail and so on, like the accounts in a phone app. */
export function Social() {
  const [view, show] = useState<AccountsView>();
  const [busy, setBusy] = useState("");
  const [note, say] = useState("");
  const [ask, confirm] = useState("");
  const [naming, name] = useState<"" | "add" | "rename">("");
  const going = useRef(false), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  async function run(action: object, failed = "That did not work. Close any open sign-in window and try again.") {
    if (going.current) return false;
    going.current = true;
    say(""); confirm("");
    setBusy("url" in action ? String(action.url) : "all");
    try { const next = await api.social({ space: view?.space, ...action }); if (here.current) show(next); return true; }
    catch { if (here.current) say(failed); return false; }
    finally { going.current = false; if (here.current) setBusy(""); }
  }
  useEffect(() => { void run({}); }, []);
  if (!view) return <p className="muted" role="status">{note || "Looking for your accounts..."}</p>;
  const current = view.spaces.find((s) => s.id === view.space)!, main = view.space === "main";
  const row = (r: Row) => <li className="social-row" key={r.url} data-in={isIn(r) || undefined}>
    <span className="social-icon" aria-hidden="true">{Object.hasOwn(SITE_ICON, r.name) ? <svg width={20} height={20} viewBox="0 0 24 24" fill={SITE_ICON[r.name][1]}><path d={SITE_ICON[r.name][0]} /></svg> : r.name[0]}</span>
    <div><b>{r.name}</b><small className="muted">{busy === r.url ? "Sign in, then close the window" : r.allowed ? SAYS[r.state] : "Off for bots"}</small></div>
    <button className={"btn small" + (isIn(r) ? "" : " primary")} disabled={!!busy} onClick={() => void run({ action: "open", url: r.url })}>{isIn(r) ? "Open" : "Connect"}</button>
    {isIn(r) && <details className="social-more"><summary aria-label={`More for ${r.name}`}>...</summary><div>
      <button className="btn ghost small" disabled={!!busy} onClick={() => void run({ action: "allow", url: r.url, allowed: !r.allowed })}>{r.allowed ? "Switch off for bots" : "Let bots use it"}</button>
      <button className="btn ghost small danger" disabled={!!busy} onClick={() => confirm(r.url)}>Sign out</button>
    </div></details>}
    {ask === r.url && <div className="social-ask">Sign out of {r.name} in {current.name}?
      <button className="btn small" onClick={() => void run({ action: "out", url: r.url })}>Sign out</button><button className="btn ghost small" onClick={() => confirm("")}>Cancel</button></div>}
  </li>;
  const there = view.rows.filter(isIn), rest = view.rows.filter((r) => !isIn(r));
  return <section className="social">
    <div className="social-profiles" role="group" aria-label="Profiles">
      {view.spaces.map((s) => <button key={s.id} type="button" aria-pressed={s.id === view.space} disabled={!!busy} onClick={() => { name(""); void run({ space: s.id }); }}><i aria-hidden="true">{s.name[0]?.toUpperCase()}</i>{s.name}</button>)}
      <button type="button" className="social-add" disabled={!!busy} onClick={() => name(naming === "add" ? "" : "add")}>+ Add profile</button>
    </div>
    {naming && <form className="social-ask" onSubmit={(e) => { e.preventDefault(); const value = String(new FormData(e.currentTarget).get("name")); void run({ action: naming === "add" ? "addProfile" : "renameProfile", name: value }, "Use a short name that no other profile has.").then((ok) => { if (ok) name(""); }); }}>
      <input name="name" key={naming} required autoFocus maxLength={40} aria-label="Profile name" placeholder="Work, Family, Shop..." defaultValue={naming === "rename" ? current.name : ""} />
      <button className="btn small primary" disabled={!!busy}>{naming === "add" ? "Add" : "Rename"}</button><button type="button" className="btn ghost small" onClick={() => name("")}>Cancel</button>
    </form>}
    {note && <p role="alert" className="callout err">{note}</p>}
    {there.length > 0 && <ul>{there.map(row)}</ul>}
    <h3>{there.length ? "Add more" : `Connect your apps${main ? "" : ` for ${current.name}`}`}</h3>
    <ul>{rest.map(row)}</ul>
    <details className="more-options"><summary>Options</summary>
      <form className="social-ask" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget, f = new FormData(form); void run({ action: "add", name: f.get("name"), url: f.get("url") }, "Use a new name and an address like https://example.com.").then((ok) => { if (ok) form.reset(); }); }}>
        <span>Another website</span><input name="name" required maxLength={48} aria-label="Website name" placeholder="Name" /><input name="url" type="url" required pattern="https://.*" aria-label="Website address" placeholder="https://example.com" /><button className="btn small" disabled={!!busy}>Add</button>
      </form>
      {!main && <div className="social-ask"><span>Profile {current.name}</span><button className="btn small" disabled={!!busy} onClick={() => name("rename")}>Rename</button>
        {ask === "profile" ? <><span>Signs out of everything in it.</span><button className="btn small danger" onClick={() => void run({ action: "removeProfile" })}>Remove</button><button className="btn ghost small" onClick={() => confirm("")}>Cancel</button></> : <button className="btn ghost small danger" disabled={!!busy} onClick={() => confirm("profile")}>Remove</button>}</div>}
    </details>
    <p className="muted">You sign in yourself, once. X-RAY never sees your passwords. Your bots then send mail and messages for you when you ask them, from the right profile.</p>
  </section>;
}
