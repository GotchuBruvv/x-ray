import { LinkIcon } from "./LinkIcon";
import { useEffect, useRef, useState } from "react";
import { api, hasBridge, type PairRequest, type RemoteDevice, type RemoteOffer } from "../lib/api";

const plainErr = (e: unknown, fallback: string) => {
  const msg = String((e as Error)?.message ?? e ?? "")
    .replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "")
    .trim();
  return msg || fallback;
};

export function RemoteCard({ enabled, away = false }: { enabled: boolean; away?: boolean }) {
  const [screen, setScreen] = useState<Awaited<ReturnType<typeof api.phoneScreen>>>();
  const turns = useRef(0); // an answer from before a press must not undo it
  const change = async (action: boolean | "stop") => { turns.current++; const now = await api.phoneScreen(action); turns.current++; setScreen(now); };
  useEffect(() => {
    if (!hasBridge || !api.phoneScreen) return;
    let live = true;
    const refresh = () => { const turn = turns.current; void api.phoneScreen().then(value => { if (live && turn === turns.current) setScreen(value); }).catch(() => {}); };
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  const [devices, setDevices] = useState<RemoteDevice[]>([]);
  const [offer, setOffer] = useState<RemoteOffer | null>(null);
  const [request, setRequest] = useState<PairRequest | null>(null);
  const [seconds, setSeconds] = useState(120);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [qrFailed, setQrFailed] = useState(false);
  const [inlineQr, setInlineQr] = useState(false);
  const [copy, setCopy] = useState("Copy link");
  const dialog = useRef<HTMLDialogElement>(null);

  async function run(action: () => Promise<void>, fallback = "Remote companion unavailable. Check your private IPv4 connection and try again.") {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) { setError(plainErr(e, fallback)); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!hasBridge) return;
    void api.remoteDevices().then(setDevices).catch((e) => setError(plainErr(e, "Could not read trusted devices.")));
  }, []);

  useEffect(() => {
    if (!hasBridge) return;
    return api.onPairRequest((next) => {
      if (offer && Date.now() < offer.expiresAt) setRequest(next);
      else void api.remoteDecide(next.id, false).catch(() => {});
    });
  }, [offer]);

  useEffect(() => {
    if (!offer) return;
    setQrFailed(false);
    setInlineQr(false);
    try {
      if (dialog.current && !dialog.current.open) dialog.current.showModal();
    } catch {
      setInlineQr(true);
    }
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
    try { dialog.current?.close(); } catch { /* ignore */ }
    setOffer(null);
    setRequest(null);
    setInlineQr(false);
    if (request) void run(async () => {
      await api.remoteDecide(request.id, approve);
      const list = await api.remoteDevices();
      setDevices(list);
    }, "Could not complete pairing approval.");
  }

  const qrSrc = offer?.qrSvg ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(offer.qrSvg) : "";
  const isWebLink = !!offer?.qrPayload && /^https?:\/\//.test(offer.qrPayload);

  return (
    <div className="card remote-card">
      <div className="row">
        <h3 style={{display:"flex", alignItems:"center", gap:9}}><LinkIcon name="phone" size={21} /> Your phone</h3>
        <button className="btn small" role="switch" aria-label="Your phone" aria-checked={enabled}
          disabled={busy || !hasBridge} onClick={() => void run(() => api.remoteEnable(!enabled))}>
          <span className={"dot " + (enabled ? "live" : "")} />{enabled ? "On" : "Off"}
        </button>
      </div>
      <div className="note">Your bots, builds and live map on your phone. A new phone can only watch builds: you allow the rest below, for each phone. The connection is encrypted.</div>
      {enabled && (
        <label className="filter-row" style={{ position: "relative", padding: "10px 0 0", justifyContent: "flex-start", gap: 10 }}>
          <input type="checkbox" className="sr-only" checked={away} disabled={busy} onChange={(e) => { const on = e.target.checked; void run(() => api.remoteAway(on)); }} />
          <span className={"check " + (away ? "on" : "")} aria-hidden="true" />Away from home too
        </label>
      )}
      {enabled && (
        <div className="note">
          {away
            ? "Phones can connect over the internet. The QR code opens the hosted web app directly in your phone camera. Messages pass through X-RAY's relay, which cannot read them and keeps none."
            : "Only on this Wi-Fi. Use it on a network you trust. If your phone's camera does not open the link, turn on Away from home too or paste the link into the X-RAY Android app."}
        </div>
      )}
      {(enabled || hasBridge) && (
        <button className="btn primary small" disabled={busy || devices.length >= 5} onClick={() => void run(async () => {
          setCopy("Copy link");
          if (!enabled) await api.remoteEnable(true);
          const next = await api.remoteOffer();
          if (!next?.qrSvg || !next?.qrPayload) throw new Error("Could not generate pairing QR code.");
          setSeconds(Math.max(0, Math.ceil((next.expiresAt - Date.now()) / 1000)));
          setOffer(next);
        })}>
          <LinkIcon name="qr" /> {enabled ? "Pair a phone" : "Enable and pair a phone"}
        </button>
      )}
      {screen && <>
        <div className="row">
          <h3>Remote desktop</h3>
          <span className="note">{screen.ready ? "Ready" : "Runtime unavailable"}</span>
        </div>
        <label className="filter-row" style={{ justifyContent: "flex-start", gap: 10 }}>
          <input type="checkbox" role="switch" className="sr-only" checked={screen.ask} disabled={busy || (!screen.ready && screen.ask)}
            onChange={e => { const ask = e.target.checked; void run(() => change(ask)); }} />
          <span className={"check " + (screen.ask ? "on" : "")} aria-hidden="true" />Ask me each time
        </label>
        {!screen.ask && <div className="note">Phones with screen access can control this computer without asking.</div>}
        {screen.phone && <div className="row">
          <span>{screen.phone}</span>
          <button className="btn small" disabled={busy} onClick={() => void run(() => change("stop"))}>Stop</button>
        </div>}
      </>}
      {(enabled || devices.length > 0) && <div className="note">Phones ({devices.length}/5)</div>}
      {devices.map((device) => (
        <div className="row" style={{flexWrap:"wrap",gap:10}} key={device.id}>
          <span>{device.deviceName} <span className="mono muted">{device.id.slice(0, 8)}</span></span>
          {enabled && <button className="btn small" aria-label={"Share screen with " + device.deviceName} disabled={busy} onClick={() => void run(() => api.shareScreen(device.id), "Screen sharing unavailable.")}>
            <LinkIcon name="screen" /> Share screen
          </button>}
          {([["control", "May control builds"], ["start", "May start builds"], ["bots", "May use my bots"], ["screen", "May use remote desktop"]] as const).map(([what, label]) => (
            <label className="filter-row phone-control" key={what}>
              <input type="checkbox" className="sr-only" checked={device[what] === true} disabled={busy} onChange={(e) => {
                const allowed = e.currentTarget.checked;
                void run(async () => {
                  await api.remoteControl(device.id, allowed, what);
                  setDevices(await api.remoteDevices());
                }, "Could not update phone control permission.");
              }} />
              <span className={"check " + (device[what] ? "on" : "")} aria-hidden="true" />{label}
            </label>
          ))}
          <button className="btn small danger" disabled={busy} onClick={() => void run(async () => {
            await api.remoteRevoke(device.id);
            setDevices(await api.remoteDevices());
          }, "Could not revoke phone.")}>Revoke</button>
        </div>
      ))}
      {error && <div className="callout err" role="alert">{error}</div>}
      {offer && inlineQr && (
        <div className="callout answer">
          <b>{request ? "Approve this phone?" : "Pair a phone"}</b>
          {!request && (
            <div className="qr-frame">
              {qrSrc && !qrFailed ? <img width="244" height="244" alt="Phone pairing QR code" src={qrSrc} onError={() => setQrFailed(true)} /> : <span>QR image failed. Copy link below.</span>}
            </div>
          )}
          {request && <div className="remote-code">{request.fingerprint}</div>}
          <div className="plan">{offer.qrPayload}</div>
          <div className="actions">
            <span className="mono muted">Expires in {Math.max(0, seconds)}s</span>
            <button className="btn small" onClick={() => finish(false)}>{request ? "Reject" : "Cancel"}</button>
            {request && <button className="btn small primary" onClick={() => finish(true)}>Approve</button>}
          </div>
        </div>
      )}
      {offer && !inlineQr && (
        <dialog ref={dialog} className="modal remote-dialog" aria-labelledby="pair-title"
          onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); finish(false); }}>
          <h2 id="pair-title">{request ? "Approve this phone?" : "Pair a phone"}</h2>
          {request ? (
            <div aria-live="polite">
              <strong>{request.deviceName}</strong>
              <div className="remote-code">{request.fingerprint}</div>
              Confirm the same code is shown on the phone. Reject if it differs.
            </div>
          ) : (
            <>
              <div className="muted">
                {isWebLink
                  ? "Point your phone's camera at this code to open X-RAY in the browser, or scan it inside the X-RAY Android app."
                  : "Scan this code with the X-RAY Android app, or turn on Away from home too for a link your phone camera can open directly."}
              </div>
              <div className="qr-frame">
                {qrSrc && !qrFailed ? (
                  <img
                    width="244"
                    height="244"
                    alt="Phone pairing QR code"
                    src={qrSrc}
                    onError={() => setQrFailed(true)}
                  />
                ) : (
                  <div className="callout err" role="alert">QR image failed to display. Copy the pairing link below instead.</div>
                )}
              </div>
              <div className="plan">{offer.qrPayload}</div>
            </>
          )}
          <div className="row">
            <span className="mono muted">Expires in {Math.max(0, seconds)}s</span>
            <button className="btn" key={request ? "reject" : "cancel"} onClick={() => finish(false)}>{request ? "Reject" : "Cancel"}</button>
            {request ? (
              <button key="approve" className="btn primary" onClick={() => finish(true)}>Approve</button>
            ) : (
              <button key="copy" className="btn primary" onClick={async () => {
                try { await navigator.clipboard.writeText(offer.qrPayload); setCopy("Copied"); }
                catch { setCopy("Select link to copy"); }
              }}>{copy}</button>
            )}
          </div>
        </dialog>
      )}
    </div>
  );
}
