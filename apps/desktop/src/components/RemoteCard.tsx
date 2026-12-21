import { useEffect, useRef, useState } from "react";
import { api, hasBridge, type PairRequest, type RemoteDevice, type RemoteOffer } from "../lib/api";

export function RemoteCard({ enabled, away = false }: { enabled: boolean; away?: boolean }) {
  const [devices, setDevices] = useState<RemoteDevice[]>([]);
  const [offer, setOffer] = useState<RemoteOffer | null>(null);
  const [request, setRequest] = useState<PairRequest | null>(null);
  const [seconds, setSeconds] = useState(120);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copy, setCopy] = useState("Copy link");
  const dialog = useRef<HTMLDialogElement>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch { setError("Remote companion unavailable. Check your private IPv4 connection and try again."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!hasBridge) return;
    void api.remoteDevices().then(setDevices).catch(() => setError("Could not read trusted devices."));
  }, []);

  useEffect(() => {
    if (!hasBridge) return;
    return api.onPairRequest(next => {
      if (offer && Date.now() < offer.expiresAt) setRequest(next);
      else void api.remoteDecide(next.id, false).catch(() => {});
    });
  }, [offer]);

  useEffect(() => {
    if (!offer) return;
    dialog.current?.showModal();
    const tick = () => {
      const left = Math.ceil((offer.expiresAt - Date.now()) / 1000);
      setSeconds(left);
      if (left <= 0) {
        setOffer(null);
        setRequest(null);
        setError("Pairing expired. Select Pair a phone for a new code.");
      }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [offer]);

  function finish(approve: boolean) {
    if (busy) return;
    setOffer(null);
    setRequest(null);
    if (request) void run(async () => {
      await api.remoteDecide(request.id, approve);
      const list = await api.remoteDevices();
      if (approve && list.length <= devices.length) setError("Pairing failed. Start again with a new code.");
      setDevices(list);
    });
  }

  return (
    <div className="card remote-card">
      <div className="row">
        <h3>Your phone</h3>
        <button className="btn small" role="switch" aria-label="Your phone" aria-checked={enabled}
          disabled={busy || !hasBridge} onClick={() => run(() => api.remoteEnable(!enabled))}>
          <span className={"dot " + (enabled ? "live" : "")} />{enabled ? "On" : "Off"}
        </button>
      </div>
      <div className="note">Watch your agents from your phone. Build control is off until you allow it for that phone. The connection is encrypted.</div>
      {enabled && <label className="filter-row" style={{ position: "relative", padding: "10px 0 0", justifyContent: "flex-start", gap: 10 }}><input type="checkbox" className="sr-only" checked={away} disabled={busy} onChange={(e) => { const on = e.target.checked; void run(() => api.remoteAway(on)); }} /><span className={"check " + (away ? "on" : "")} aria-hidden="true" />Away from home too</label>}
      {enabled && <div className="note">{away ? "Phones can connect over the internet. The messages pass through X-RAY’s relay, which can’t read them and keeps none. Phones you paired before turning this on must be paired once more." : "Only on this Wi-Fi. Use it on a network you trust."}</div>}
      {enabled && <button className="btn small" disabled={busy || devices.length >= 5} onClick={() => run(async () => {
        setCopy("Copy link");
        setSeconds(120);
        setOffer(await api.remoteOffer());
      })}>Pair a phone</button>}
      {(enabled || devices.length > 0) && <div className="note">Phones ({devices.length}/5)</div>}
      {devices.map(device => <div className="row" key={device.id}>
        <span>{device.deviceName} <span className="mono muted">{device.id.slice(0, 8)}</span></span>
        <label className="filter-row phone-control"><input type="checkbox" className="sr-only" checked={device.control === true} disabled={busy} onChange={e => {
          const allowed = e.currentTarget.checked;
          run(async () => {
            await api.remoteControl(device.id, allowed);
            setDevices(await api.remoteDevices());
          });
        }} /><span className={"check " + (device.control ? "on" : "")} aria-hidden="true" />May control builds</label>
        <button className="btn small danger" disabled={busy} onClick={() => run(async () => {
          await api.remoteRevoke(device.id);
          setDevices(await api.remoteDevices());
        })}>Revoke</button>
      </div>)}
      {error && <div className="note" role="alert">{error}</div>}
      {offer && <dialog ref={dialog} className="modal remote-dialog" aria-labelledby="pair-title"
        onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); finish(false); }}>
        <h2 id="pair-title">{request ? "Approve this phone?" : "Pair a phone"}</h2>
        {request ? <div aria-live="polite">
          <strong>{request.deviceName}</strong>
          <div className="remote-code">{request.fingerprint}</div>
          Confirm the same code is shown on the phone. Reject if it differs.
        </div> : <>
          <div className="muted">Point your phone’s camera at this. It opens in the browser, with nothing to install. To keep it, choose “Add to Home Screen” in the browser’s menu.</div>
          <img width="244" height="244" alt="Phone pairing QR code" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(offer.qrSvg)} />
          <div className="plan">{offer.qrPayload}</div>
        </>}
        <div className="row">
          <span className="mono muted">Expires in {seconds}s</span>
          <button className="btn" key={request ? "reject" : "cancel"} onClick={() => finish(false)}>{request ? "Reject" : "Cancel"}</button>
          {request ? <button key="approve" className="btn primary" onClick={() => finish(true)}>Approve</button>
            : <button key="copy" className="btn primary" onClick={async () => {
              try { await navigator.clipboard.writeText(offer.qrPayload); setCopy("Copied"); }
              catch { setCopy("Select link to copy"); }
            }}>{copy}</button>}
        </div>
      </dialog>}
    </div>
  );
}
