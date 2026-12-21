import { useEffect, useRef, useState } from "react";
import { getHub, plainErr, type BrowserProfile, type TokenService, type TokenWait } from "../../lib/hub";

const BROWSER_LABEL: Record<BrowserProfile["browser"], string> = {
  chrome: "Chrome",
  edge: "Edge",
  brave: "Brave",
  safari: "Safari",
};

/** Browser profiles list: link selected profiles into Hutch, and optionally make tokens from each. */
export function ProfilesTab({ say }: { say: (m: string) => void }) {
  const hub = getHub();
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [services, setServices] = useState<TokenService[]>([]);
  const [waiting, setWaiting] = useState<TokenWait | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pickService, setPickService] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);

  const load = async () => {
    if (!hub) { setLoading(false); return; }
    const id = ++seq.current;
    try {
      const data = await hub.profiles();
      if (id !== seq.current) return;
      setProfiles(data.profiles);
      setServices(data.services);
      setWaiting(data.waiting);
      setSelected((prev) => new Set([...prev].filter((pid) => data.profiles.some((p) => p.id === pid && !p.linked))));
      setErr("");
    } catch (e) {
      if (id !== seq.current) return;
      setErr(plainErr(e));
    } finally {
      if (id === seq.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    if (!hub) return;
    return hub.onChange(() => void load());
  }, []);

  useEffect(() => {
    if (!waiting || waiting.state !== "waiting") return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [waiting]);

  if (!hub) {
    return (
      <div className="hub-panel">
        <p className="muted">Browser profiles are not available here.</p>
      </div>
    );
  }

  if (loading) return <p className="muted">Looking for browser profiles...</p>;

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const connectIds = async (ids: string[]) => {
    if (!ids.length || busy) return;
    setBusy(true); setErr("");
    try {
      const updated = await hub.profilesLink(ids);
      setProfiles(updated);
      const linkedSet = new Set(updated.filter((p) => p.linked).map((p) => p.id));
      setSelected((prev) => new Set([...prev].filter((pid) => !linkedSet.has(pid))));
      say(`Connected ${ids.length} ${ids.length === 1 ? "profile" : "profiles"}.`);
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (id: string, name: string) => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      setProfiles(await hub.profileUnlink(id));
      say(`Disconnected ${name}.`);
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const isWaiting = waiting?.state === "waiting";

  const makeToken = async (profileId: string, serviceId: string) => {
    if (!serviceId || busy || isWaiting) return;
    setBusy(true); setErr("");
    try {
      setWaiting(await hub.tokenMake(profileId, serviceId));
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const stopWait = async () => {
    if (busy) return;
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

  const secsLeft = waiting && waiting.state === "waiting" ? Math.max(0, Math.ceil((waiting.until - now) / 1000)) : 0;
  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id;

  return (
    <div className="hub-panel">
      <div className="hub-bar">
        <p className="muted">
          X-RAY makes its own random token and separate Hutch profile for each browser profile you connect. It never reads cookies, saved passwords, or browsing history from Chrome, Edge, Brave, or Safari.
        </p>
        <button
          type="button"
          className="btn primary small"
          disabled={busy || selected.size === 0}
          onClick={() => void connectIds([...selected])}
        >
          Connect selected{selected.size > 0 ? ` (${selected.size})` : ""}
        </button>
      </div>

      {err && <p className="callout err" role="alert">{err}</p>}

      {waiting && (
        <div className={"callout " + (waiting.state === "waiting" ? "answer" : waiting.state === "refused" ? "err" : "")}>
          <div role="status" aria-live="polite">
            {waiting.state === "waiting" ? (
              <>
                <b>Waiting for your {serviceName(waiting.service)} token</b>
                <p>Create the token on the page that opened and copy it. X-RAY saves it by itself.</p>
                {waiting.note && <p className="muted">{waiting.note}</p>}
              </>
            ) : (
              <>
                <b>{waiting.state === "saved" ? "Token saved" : waiting.state === "refused" ? "Token refused" : "Waiting ended"}</b>
                {waiting.note && <p>{waiting.note}</p>}
              </>
            )}
          </div>
          {waiting.state === "waiting" && (
            <div className="actions" style={{ marginTop: 8, alignItems: "center" }}>
              <button type="button" className="btn small" disabled={busy} onClick={() => void stopWait()}>Stop</button>
              <span className="mono muted" aria-hidden="true">{secsLeft}s left</span>
            </div>
          )}
        </div>
      )}

      {profiles.length === 0 ? (
        <p className="muted">No browser profiles were found on this computer.</p>
      ) : (
        <div className="hub-list" role="list" aria-label="Browser profiles">
          {profiles.map((p) => {
            const checked = selected.has(p.id);
            const chosenService = pickService[p.id] ?? services[0]?.id ?? "";
            return (
              <article className="hub-row" role="listitem" key={p.id}>
                <div className="hub-profile-lead">
                  {!p.linked ? (
                    <label className="filter-row">
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        disabled={busy}
                        onChange={() => toggleSelect(p.id)}
                        aria-label={`Select ${BROWSER_LABEL[p.browser]} profile ${p.name}`}
                      />
                      <span className={"check " + (checked ? "on" : "")} aria-hidden="true" />
                    </label>
                  ) : (
                    <span className="dot live" aria-hidden="true" />
                  )}
                </div>
                <div className="hub-row-main">
                  <div className="hub-row-title">
                    <b>{p.name}</b>
                    <span className="badge">{BROWSER_LABEL[p.browser]}</span>
                    {p.linked && <span className="badge ok">Connected</span>}
                  </div>
                  <div className="muted hub-row-sub">
                    {p.account || "No account email"}
                    {p.linked ? ` · Hutch profile: ${p.hutchProfile}` : ""}
                  </div>
                  {p.tokens.length > 0 && (
                    <small className="muted">
                      Tokens saved: {p.tokens.map((t) => `${serviceName(t.service)} (${t.name})`).join(", ")}
                    </small>
                  )}
                </div>
                <div className="hub-row-actions">
                  {p.linked && services.length > 0 && p.canOpen && (
                    <div className="hub-token-pick">
                      <select
                        className="btn small"
                        aria-label={`Service for ${p.name}`}
                        value={chosenService}
                        disabled={busy || isWaiting}
                        onChange={(e) => setPickService((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      >
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn small"
                        disabled={busy || isWaiting || !chosenService}
                        onClick={() => void makeToken(p.id, chosenService)}
                      >
                        Make a token
                      </button>
                    </div>
                  )}
                  {p.linked ? (
                    <button type="button" className="btn ghost small danger" disabled={busy} onClick={() => void unlink(p.id, p.name)}>
                      Disconnect
                    </button>
                  ) : (
                    <button type="button" className="btn small" disabled={busy} onClick={() => void connectIds([p.id])}>
                      Connect
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
