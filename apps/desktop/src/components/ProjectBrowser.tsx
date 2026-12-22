import { useEffect, useState } from "react";
import { api, type Connectors } from "../lib/api";
import { getHub, plainErr, type BrowserProfile } from "../lib/hub";

/** Which browser profile's accounts a project uses, for every service at once. */
export function ProjectBrowser({ folder, onChange, onError }: { folder: string; onChange?: () => void; onError: (m: string) => void }) {
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]), [view, setView] = useState<Connectors>(), [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    const load = () => { void getHub()?.profiles().then((p) => { if (on) setProfiles(p.profiles.filter((x) => x.linked)); }).catch(() => {}); void api.connectors().then((v) => { if (on) setView(v); }).catch(() => {}); };
    load(); const off = getHub()?.onChange(load);
    return () => { on = false; off?.(); };
  }, [folder]);
  const same = (a: string, b: string) => a.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === b.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const own = view?.projects.find((p) => same(p.folder, folder))?.browser ?? "";
  if (!profiles.length || !folder || !view?.projects.some((p) => same(p.folder, folder))) return null;
  const has = (id: string) => new Set(view.profiles.filter((x) => x.browser === id && x.signedIn).map((x) => x.service)).size;
  return (
    <label className="project-browser"><span>Accounts of</span>
      <select className="btn small" value={own} disabled={busy} onChange={(e) => {
        setBusy(true);
        void api.projectBrowser({ folder, browser: e.target.value || null }).then(() => api.connectors()).then((v) => { setView(v); onChange?.(); }).catch((x) => onError(plainErr(x))).finally(() => setBusy(false));
      }}>
        <option value="">Chosen for each service</option>
        {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}{p.account ? ` (${p.account})` : ""}: {has(p.id)} connected</option>)}
      </select>
    </label>
  );
}
