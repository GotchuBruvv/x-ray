import { LinkIcon } from "./LinkIcon";
import { PHONE_CAN, PhoneScene, usePhoneTour } from "./PhoneScene";
import { useEffect, useRef, useState } from "react";
import { api, hasBridge, type RemoteDevice, type RemoteOffer } from "../lib/api";

const plainErr = (e: unknown, fallback: string) =>
  String((e as Error)?.message ?? e ?? "").replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "").trim() || fallback;
const RIGHTS = [
  ["terminal", "Terminals", "See them, and write or speak to Claude and the others", "terminal"], ["screen", "Remote desktop", "This screen, the mouse and the keyboard", "screen"], ["dive", "OpenDive", "Say what this computer should do", "mic"],
  ["bots", "My bots", "Chat with them, and look at project files", "bots"], ["start", "Start builds", "New ones, and changes to goals and tasks", "build"], ["control", "Control builds", "Pause, stop and hand over", "control"],
] as const;

/** Phones: scan once, and the phone may do everything until a box is unticked here. */
export function RemoteCard({ enabled, away = false, page = false }: { enabled: boolean; away?: boolean; /** on the page of its own, with the drawn phone */ page?: boolean }) {
  const [screen, setScreen] = useState<Awaited<ReturnType<typeof api.phoneScreen>>>();
  const [devices, setDevices] = useState<RemoteDevice[]>([]);
  const [offer, setOffer] = useState<RemoteOffer | null>(null);
  const [left, setLeft] = useState(120);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [fresh, welcome] = useState("");
  const turns = useRef(0); // an answer from before a press must not undo it

  async function run(action: () => Promise<void>, fallback = "Could not start. Check that this computer is on Wi-Fi or a network, then try again.") {
    turns.current++;
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(plainErr(e, fallback)); } finally { turns.current++; setBusy(false); }
  }

  useEffect(() => {
    if (!hasBridge) return;
    let live = true;
    const refresh = async () => {
      const turn = turns.current;
      const [now, list] = await Promise.all([api.phoneScreen().catch(() => undefined), api.remoteDevices().catch(() => null)]);
      if (!live || turn !== turns.current) return;
      if (now) setScreen(now);
      if (list) setDevices(list);
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => { live = false; window.clearInterval(timer); };
  }, []);

  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const known = useRef(new Set<string>());
  useEffect(() => { // the phone that used the code on the screen
    const fresh = offer && devices.find((d) => !known.current.has(d.id));
    if (!fresh) return;
    setOffer(null);
    setNote(`${fresh.deviceName} is connected.`); welcome(fresh.deviceName);
  }, [devices, offer]);
  useEffect(() => {
    if (!offer) return;
    const tick = () => {
      const rest = Math.ceil((offer.expiresAt - Date.now()) / 1000);
      setLeft(rest);
      if (rest <= 0) { setOffer(null); setNote("The code ran out. Press Connect a phone for a new one."); }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => { window.clearInterval(timer); void api.remoteOfferCancel().catch(() => {}); }; // a code never outlives its picture
  }, [offer]);

  useEffect(() => { if (!fresh) return; const timer = window.setTimeout(() => welcome(""), 4500); return () => window.clearTimeout(timer); }, [fresh]);
  const tour = usePhoneTour(page && !offer && !fresh);

  const connect = () => run(async () => {
    setNote(""); setCopied(false);
    if (!enabled) await api.remoteEnable(true);
    known.current = new Set((await api.remoteDevices()).map((d) => d.id));
    const next = await api.remoteOffer();
    if (here.current) setOffer(next); else await api.remoteOfferCancel(); // the page was left meanwhile
  });
  const allow = (device: RemoteDevice, what: (typeof RIGHTS)[number][0][], on: boolean) => run(async () => {
    for (const w of what) await api.remoteControl(device.id, on, w);
    setDevices(await api.remoteDevices());
  }, "Could not change this phone.");

  const card = (
    <div className="card remote-card">
      {offer ? <>
        {!page && <div className="qr-frame"><img width="244" height="244" alt="Code to connect a phone" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(offer.qrSvg)} /></div>}
        <b>Scan this with your phone's camera</b>
        <p className="muted">The phone connects by itself and may then use everything here, also your terminals, screen, mouse and keyboard. Only scan it with your own phone.</p>
        <div className="actions">
          <button className="btn small" onClick={() => setOffer(null)}>Cancel</button>
          <button className="btn small" onClick={() => void navigator.clipboard.writeText(offer.qrPayload).then(() => setCopied(true), () => setError("Could not copy the link."))}>{copied ? "Copied" : "Copy link"}</button>
          <span className="mono muted">{Math.max(0, left)}s</span>
        </div>
        {page && <i className="phone-time" style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / 120))})` }} aria-hidden="true" />}
        <span className="sr-only pair-link">{offer.qrPayload}</span>
      </> : <button className="btn primary" disabled={busy || !hasBridge || devices.length >= 5} onClick={() => void connect()}><LinkIcon name="qr" /> Connect a phone</button>}
      {devices.length >= 5 && <p className="muted">Five phones are connected. Remove one to add another.</p>}
      {note && <p role="status">{note}</p>}
      {error && <div className="callout err" role="alert">{error}</div>}

      {screen?.phone && <div className="callout answer row"><span><b>{screen.phone}</b> is using this computer.</span><button className="btn small" disabled={busy} onClick={() => void run(async () => setScreen(await api.phoneScreen("stop")))}>Stop</button></div>}

      {devices.map((device) => <section className="phone-device" key={device.id} aria-label={`${device.deviceName} ${device.id.slice(0, 6)}`}>
        <div className="row"><i className={"phone-live" + (device.here ? " on" : "")} aria-hidden="true" /><b id={`${device.id}-name`}>{device.deviceName}</b><span id={`${device.id}-mark`} className="mono muted" title="Tells two phones with the same name apart">{device.id.slice(0, 6)}</span><span className="muted">{device.here ? "Connected now" : "Not here right now"}</span>
          {RIGHTS.some(([what]) => !device[what]) && <button className="btn small" disabled={busy} onClick={() => void allow(device, RIGHTS.map(([w]) => w), true)}>Allow everything</button>}
          <button className="btn ghost small danger" disabled={busy} onClick={() => void run(async () => { await api.remoteRevoke(device.id); setDevices(await api.remoteDevices()); }, "Could not remove this phone.")}>Remove</button>
        </div>
        <div className="phone-rights">{RIGHTS.map(([what, label, about, icon]) => <div className="phone-right" key={what}>
          <LinkIcon name={icon} size={18} /><span id={`${device.id}-${what}`}><b>{label}</b><small>{about}</small></span>
          <button type="button" role="switch" className="switch" aria-checked={device[what] === true} aria-labelledby={`${device.id}-name ${device.id}-mark ${device.id}-${what}`} disabled={busy} onClick={() => void allow(device, [what], device[what] !== true)}><i /></button>
        </div>)}</div>
      </section>)}

      {hasBridge && <details className="more-options"><summary>Options</summary>
        <Box on={enabled} set={(on) => run(() => api.remoteEnable(on))} busy={busy}>Phones may connect</Box>
        <Box on={away} set={(on) => run(() => api.remoteAway(on))} busy={busy}>Away from home too <small className="muted">Encrypted, through X-RAY's relay. The picture of the remote desktop needs a direct connection.</small></Box>
        {screen && <Box on={screen.ask} set={(on) => run(async () => setScreen(await api.phoneScreen(on)))} busy={busy}>Ask me here before each remote desktop session</Box>}
        {screen && !screen.ready && <p className="muted">Remote desktop is not available: its program is missing in this copy of X-RAY.</p>}
      </details>}
    </div>
  );
  if (!page) return card;
  return <div className="phone-stage">
    <PhoneScene now={tour.now} qr={offer?.qrSvg} done={fresh} />
    <div className="phone-side">
      {!offer && !devices.length && <ul className="phone-can" onPointerLeave={() => tour.point(null)}>{PHONE_CAN.map((p) => <li key={p.id} className={tour.now === p.id ? "on" : ""} onPointerEnter={() => tour.point(p.id)}><LinkIcon name={p.icon} size={20} /><span><b>{p.title}</b><small>{p.about}</small></span></li>)}</ul>}
      {card}
    </div>
  </div>;
}

function Box({ on, set, busy, children }: { on: boolean; set: (on: boolean) => Promise<void>; busy: boolean; children: React.ReactNode }) {
  return <label className="filter-row phone-control"><input type="checkbox" className="sr-only" checked={on} disabled={busy} onChange={(e) => void set(e.currentTarget.checked)} /><span className={"check " + (on ? "on" : "")} aria-hidden="true" /><span>{children}</span></label>;
}
