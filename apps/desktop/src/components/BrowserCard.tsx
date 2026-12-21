import { useEffect, useState } from "react";
import { api, hasBridge, type CollectorStatus } from "../lib/api";

type Paired = Awaited<ReturnType<typeof api.browserList>>;

/** The same controls in Settings (a card) and in first-run setup (a step). */
export function BrowserCard({ enabled, status, step = false }: { enabled: boolean; status?: CollectorStatus; step?: boolean }) {
  const [paired, setPaired] = useState<Paired>([]);
  const [offer, setOffer] = useState<{ code: string; expiresAt: number } | null>(null);
  const [left, setLeft] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>, failed: string) {
    setBusy(true);
    setNote("");
    try { await action(); } catch { setNote(failed); } finally { setBusy(false); }
  }
  useEffect(() => { if (hasBridge) void api.browserList().then(setPaired).catch(() => {}); }, [enabled]);

  useEffect(() => () => { if (hasBridge) void api.browserCancelPair().catch(() => {}); }, []); // a code never outlives this card

  // while a code is on screen, watch for the browser that uses it
  useEffect(() => {
    if (!offer) return;
    const before = new Set(paired.map((b) => b.id));
    const tick = async () => {
      setLeft(Math.max(0, Math.ceil((offer.expiresAt - Date.now()) / 1000)));
      const now = await api.browserList();
      const added = now.find((b) => !before.has(b.id));
      if (added) { setPaired(now); setOffer(null); setNote(`${added.name} is connected.`); }
      else if (Date.now() > offer.expiresAt) { setOffer(null); setNote("That code expired. Create a new one."); }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => window.clearInterval(timer);
  }, [offer]);

  return (
    <div className={step ? "" : "card"}>
      <div className="row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        {step ? <b>Add your browser <span className="muted">(optional)</span></b> : <h3>Browser extension</h3>}
        <button className="btn small" role="switch" aria-label="Browser extension" aria-checked={enabled} disabled={busy || !hasBridge}
          onClick={() => run(async () => { setOffer(null); await api.browserEnable(!enabled); }, "Could not start. If another copy of X-RAY is open, close it first.")}>
          <span className={"dot " + (enabled && status?.state === "running" ? "live" : "")} />{enabled ? "On" : "Off"}
        </button>
      </div>
      <div className={step ? "muted" : "note"}>See which pages your AI opens in Chrome or Edge, only in tabs or tab groups you switch on. X-RAY gets the address, title and search words, never page content. It skips private windows and known sign-in, mail and banking sites, but can miss other private pages.</div>
      {enabled && status?.state === "error" && <div className="note" role="alert">{status.detail}</div>}
      {enabled && !offer && (
        <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
          <button className="btn small" disabled={busy} onClick={() => run(async () => setOffer(await api.browserPair()), "Could not create a code.")}>Pair a browser</button>
          <button className="btn small" disabled={busy} onClick={() => run(api.browserFolder, "The extension files were not found.")}>Open extension folder</button>
        </div>
      )}
      {enabled && !paired.length && !offer && (
        <ol className="note" style={{ paddingLeft: 18 }}>
          <li>Open <span className="mono">chrome://extensions</span> (or <span className="mono">edge://extensions</span>) and turn on Developer mode.</li>
          <li>Choose <b>Load unpacked</b> and pick the extension folder.</li>
          <li>Select <b>Pair a browser</b> here and type the code into the extension.</li>
        </ol>
      )}
      {offer && (
        <div aria-live="polite">
          <div className="remote-code" style={{ fontSize: 28, whiteSpace: "nowrap" }}>{offer.code}</div>
          <div className="row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}><span className="muted">Type this into the extension. Expires in {left}s.</span><button className="btn small" onClick={() => { setOffer(null); void api.browserCancelPair(); }}>Cancel</button></div>
        </div>
      )}
      {paired.map((b) => (
        <div className="row" key={b.id} style={{ marginTop: 8 }}>
          <span>{b.name} <span className="muted">since {new Date(b.pairedAt).toLocaleDateString()}</span></span>
          <button className="btn small danger" disabled={busy} onClick={() => run(async () => { await api.browserRevoke(b.id); setPaired(await api.browserList()); }, "Could not remove it.")}>Remove</button>
        </div>
      ))}
      {note && <div className="note" role="status">{note}</div>}
    </div>
  );
}
