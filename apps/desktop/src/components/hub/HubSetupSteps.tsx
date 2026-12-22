import { useEffect, useRef, useState } from "react";
import { getHub, plainErr, type BrowserProfile, type HutchState, type TokenService, type TokenWait } from "../../lib/hub";

const BROWSER_LABEL: Record<BrowserProfile["browser"], string> = {
  chrome: "Chrome",
  edge: "Edge",
  brave: "Brave",
  safari: "Safari",
};

/** Onboarding step for Hutch as the default browser engine. */
export function HutchSetupStep({
  on,
  onChange,
  interactive = false,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  /** When used inside the Tour for existing users, directly updates the setting and offers Install. */
  interactive?: boolean;
}) {
  const hub = getHub();
  const [state, setState] = useState<HutchState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!interactive || !hub) return;
    let active = true;
    void hub.hutch().then((st) => {
      if (!active) return;
      setState(st);
      onChange(st.on);
    }).catch((e) => {
      if (active) setErr(plainErr(e));
    });
    const off = hub.onChange(() => {
      void hub.hutch().then((st) => {
        if (active) { setState(st); onChange(st.on); }
      }).catch(() => {});
    });
    return () => { active = false; off(); };
  }, [interactive]);

  const toggle = async () => {
    const next = !on;
    if (!interactive || !hub) { onChange(next); return; }
    setBusy(true); setErr("");
    try {
      const st = await hub.hutchUse(next);
      setState(st);
      onChange(st.on);
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const install = async () => {
    if (!hub) return;
    setBusy(true); setErr("");
    try {
      setState(await hub.hutchInstall());
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <b>Hutch is your browser engine</b>
      <div className="muted" style={{ margin: "2px 0 8px" }}>
        X-RAY downloads Hutch (MIT license) and what it needs from GitHub and PyPI into X-RAY's own folder. Builds use Hutch for browser work by default unless your goal names another tool such as Playwright.
      </div>
      {!hub ? (
        <p className="muted">Hutch settings are not available here.</p>
      ) : (
        <div className="hub-setup-hutch">
          <div className="auto-row small">
            <button
              type="button"
              className="switch"
              role="switch"
              aria-checked={on}
              aria-label="Use Hutch as default browser engine"
              disabled={busy || (interactive && !state)}
              onClick={() => void toggle()}
            >
              <i />
            </button>
            <span>{interactive && !state ? "Checking..." : on ? "On (recommended)" : "Off"}</span>
          </div>
          {interactive && state && (state.state === "missing" || state.state === "failed") && (
            <button type="button" className="btn small" disabled={busy} onClick={() => void install()}>
              {state.state === "failed" ? "Retry install" : "Install Hutch"}
            </button>
          )}
          {interactive && state?.state === "installing" && <span className="badge limited">Installing</span>}
          {interactive && state?.state === "ready" && <span className="badge ok">Ready</span>}
          {interactive && state?.note && <small className="muted">{state.note}</small>}
        </div>
      )}
      {err && <p className="callout err" role="alert" style={{ marginTop: 8 }}>{err}</p>}
    </div>
  );
}

/** Onboarding step to connect found browser profiles (all ticked by default) and optionally make tokens. */
export function ProfilesSetupStep() {
  const hub = getHub();
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [services, setServices] = useState<TokenService[]>([]);
  const [waiting, setWaiting] = useState<TokenWait | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pickSvc, setPickSvc] = useState<Record<string, string>>({});
  const seq = useRef(0);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!hub) { setLoaded(true); return; }
    let active = true;
    const refresh = () => {
      const id = ++seq.current;
      void hub.profiles().then((data) => {
        if (!active || id !== seq.current) return;
        setProfiles(data.profiles);
        setServices(data.services);
        setWaiting(data.waiting);
        if (!initializedRef.current) {
          initializedRef.current = true;
          setPicked(new Set(data.profiles.filter((p) => !p.linked).map((p) => p.id)));
        } else {
          setPicked((prev) => new Set([...prev].filter((pid) => data.profiles.some((p) => p.id === pid && !p.linked))));
        }
        setLoaded(true);
      }).catch((e) => {
        if (active && id === seq.current) { setErr(plainErr(e)); setLoaded(true); }
      });
    };
    refresh();
    const off = hub.onChange(refresh);
    return () => { active = false; off(); };
  }, []);

  if (!hub) {
    return (
      <div>
        <b>Connect your browser profiles <span className="muted">(optional)</span></b>
        <div className="muted">Browser profiles are not available here.</div>
      </div>
    );
  }

  const isWaiting = waiting?.state === "waiting";

  const stopWait = async () => {
    setBusy(true); setErr("");
    try {
      await hub.tokenStop();
      setWaiting(null);
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    if (isWaiting) {
      try { await hub.tokenStop(); setWaiting(null); } catch (e) { setErr(plainErr(e)); return; }
    }
    setSkipped(true);
  };

  if (skipped) {
    return (
      <div>
        <b>Connect your browser profiles <span className="muted">(skipped)</span></b>
        <div className="muted">You can connect Chrome, Edge, Brave, or Safari profiles later under Connectors.</div>
      </div>
    );
  }

  const unlinked = profiles.filter((p) => !p.linked);
  const linked = profiles.filter((p) => p.linked);
  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id;

  const connectAll = async () => {
    if (!picked.size || busy) return;
    setBusy(true); setErr("");
    try {
      const updated = await hub.profilesLink([...picked]);
      setProfiles(updated);
      setPicked(new Set());
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const makeToken = async (profileId: string, serviceId: string) => {
    if (busy || isWaiting || !serviceId) return;
    setBusy(true); setErr("");
    try {
      setWaiting(await hub.tokenMake(profileId, serviceId));
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <b>Connect your browser profiles <span className="muted">(optional)</span></b>
      <div className="muted" style={{ margin: "2px 0 8px" }}>
        X-RAY makes its own random token and Hutch profile for each profile you connect. It does not read cookies or saved passwords.
      </div>
      {err && <p className="callout err" role="alert">{err}</p>}
      {waiting && (
        <div className={"callout " + (waiting.state === "waiting" ? "answer" : waiting.state === "refused" ? "err" : "")} role="status" style={{ marginBottom: 8 }}>
          {waiting.state === "waiting" ? (
            <>
              <b>Waiting for your {serviceName(waiting.service)} token</b>
              <p>Create the token on the page that opened and copy it. X-RAY saves it by itself.</p>
              <button type="button" className="btn small" disabled={busy} onClick={() => void stopWait()}>Stop</button>
            </>
          ) : (
            <>
              <b>{waiting.state === "saved" ? "Token saved" : waiting.state === "refused" ? "Token refused" : "Waiting ended"}</b>
              {waiting.note && <p>{waiting.note}</p>}
            </>
          )}
        </div>
      )}
      {!loaded ? (
        <p className="muted">Looking for profiles...</p>
      ) : profiles.length === 0 ? (
        <p className="muted">No browser profiles found on this computer yet.</p>
      ) : (
        <div className="hub-setup-profiles">
          {unlinked.map((p) => {
            const on = picked.has(p.id);
            return (
              <label key={p.id} className="filter-row">
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  disabled={busy}
                  onChange={() => setPicked((prev) => {
                    const next = new Set(prev);
                    if (next.has(p.id)) next.delete(p.id);
                    else next.add(p.id);
                    return next;
                  })}
                />
                <span className={"check " + (on ? "on" : "")} aria-hidden="true" />
                <span><b>{p.name}</b> <small className="muted">{BROWSER_LABEL[p.browser]}{p.account ? ` · ${p.account}` : ""}</small></span>
              </label>
            );
          })}
          {linked.map((p) => {
            const svc = pickSvc[p.id] ?? services[0]?.id ?? "";
            return (
              <div key={p.id} className="hub-setup-linked">
                <span className="dot live" aria-hidden="true" />
                <span><b>{p.name}</b> <small className="muted">{BROWSER_LABEL[p.browser]} · Connected ({p.hutchProfile})</small></span>
                {p.canOpen && services.length > 0 && (
                  <div className="hub-token-pick">
                    <select className="btn small" aria-label={`Service for ${p.name}`} value={svc} disabled={busy || isWaiting} onChange={(e) => setPickSvc((prev) => ({ ...prev, [p.id]: e.target.value }))}>
                      {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <button type="button" className="btn small" disabled={busy || isWaiting || !svc} onClick={() => void makeToken(p.id, svc)}>Make a token</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="actions" style={{ marginTop: 8 }}>
        {loaded && unlinked.length > 0 && (
          <button type="button" className="btn small primary" disabled={busy || picked.size === 0} onClick={() => void connectAll()}>
            Connect {picked.size === unlinked.length ? "all" : "selected"} ({picked.size})
          </button>
        )}
        <button type="button" className="btn ghost small" disabled={busy} onClick={() => void skip()}>Skip</button>
      </div>
    </div>
  );
}
