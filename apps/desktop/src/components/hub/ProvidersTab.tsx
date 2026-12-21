// Provider picker UI modelled on OpenBot (https://github.com/CopilotKit/openbot), MIT License, Copyright (c) 2026 CopilotKit
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { getHub, isHttpsUrl, isSafeMcpUrl, plainErr, type ProviderRow } from "../../lib/hub";
import { Icon } from "../Icon";

const CHECK_LABEL: Record<ProviderRow["checked"], string> = {
  ok: "Checked",
  refused: "Refused",
  unknown: "Not checked",
};

/** AI providers from OpenBot's list: first six shown, then the rest behind Show more. */
export function ProvidersTab({ say }: { say: (m: string) => void }) {
  const hub = getHub();
  const [rows, setRows] = useState<ProviderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showMore, setShowMore] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const load = async () => {
    if (!hub) { setLoading(false); return; }
    try {
      setRows(await hub.providers());
      setErr("");
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    if (!hub) return;
    return hub.onChange(() => void load());
  }, []);

  if (!hub) {
    return (
      <div className="hub-panel">
        <p className="muted">AI providers are not available here.</p>
      </div>
    );
  }

  if (loading) return <p className="muted">Loading AI providers...</p>;

  const first = rows.filter((r) => r.first);
  const more = rows.filter((r) => !r.first);
  const shown = showMore ? [...first, ...more] : first;

  return (
    <div className="hub-panel">
      <p className="muted">
        Save provider API keys encrypted on this computer. Keys are only passed to builds when you turn on Use in builds, because usage is billed by the provider.
      </p>

      {err && <p className="callout err" role="alert">{err}</p>}

      <div className="hub-list" role="list" aria-label="AI providers">
        {shown.map((p) => (
          <ProviderItem
            key={p.id}
            p={p}
            open={openId === p.id}
            busy={busyId === p.id}
            onError={setErr}
            onToggleOpen={() => setOpenId(openId === p.id ? null : p.id)}
            onSave={async (key, baseUrl, model) => {
              setBusyId(p.id); setErr("");
              try {
                const updated = await hub.providerSave({
                  id: p.id,
                  ...(key ? { key } : {}),
                  ...(p.ownAddress ? { baseUrl, model } : model ? { model } : {}),
                });
                setRows(updated);
                say(`Saved ${p.name}.`);
              } catch (e) {
                setErr(plainErr(e));
              } finally {
                setBusyId(null);
              }
            }}
            onBuilds={async (on) => {
              setBusyId(p.id); setErr("");
              try {
                setRows(await hub.providerBuilds(p.id, on));
              } catch (e) {
                setErr(plainErr(e));
              } finally {
                setBusyId(null);
              }
            }}
            onRemove={async () => {
              setBusyId(p.id); setErr("");
              try {
                setRows(await hub.providerRemove(p.id));
                say(`Removed saved settings for ${p.name}.`);
              } catch (e) {
                setErr(plainErr(e));
              } finally {
                setBusyId(null);
              }
            }}
          />
        ))}
      </div>

      {more.length > 0 && (
        <div>
          <button type="button" className="btn small" onClick={() => setShowMore((x) => !x)}>
            {showMore ? "Show fewer" : `Show more (${more.length})`}
          </button>
        </div>
      )}
    </div>
  );
}

function ProviderItem({
  p,
  open,
  busy,
  onToggleOpen,
  onError,
  onSave,
  onBuilds,
  onRemove,
}: {
  p: ProviderRow;
  open: boolean;
  busy: boolean;
  onToggleOpen: () => void;
  onError: (m: string) => void;
  onSave: (key: string, baseUrl: string, model: string) => Promise<void>;
  onBuilds: (on: boolean) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(p.baseUrl);
  const [model, setModel] = useState(p.model);

  useEffect(() => {
    setBaseUrl(p.baseUrl);
    setModel(p.model);
  }, [p.baseUrl, p.model]);

  useEffect(() => {
    if (!open) setKey("");
  }, [open, p.id]);

  const badgeClass = p.checked === "ok" ? "ok" : p.checked === "refused" ? "err" : "";
  const addressOk = !p.ownAddress || !baseUrl.trim() || isSafeMcpUrl(baseUrl);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addressOk) {
      onError("Use https:// for the provider address (http:// only for localhost or 127.0.0.1), with no username or password in the address.");
      return;
    }
    const k = key.trim();
    setKey("");
    await onSave(k, baseUrl.trim(), model.trim());
  };

  return (
    <article className={"hub-card" + (open ? " open" : "")} role="listitem">
      <div className="hub-row-header">
        <button
          type="button"
          className="hub-disclosure"
          aria-expanded={open}
          onClick={onToggleOpen}
        >
          <Icon name={p.mark ? `brand/${p.mark}` : "glyph/plug"} size={24} />
          <span className="hub-row-main">
            <span className="hub-row-title">
              <b>{p.name}</b>
              {p.saved && <span className={"badge " + badgeClass}>{CHECK_LABEL[p.checked]}</span>}
              {p.saved && p.builds && <span className="badge ok">In builds</span>}
            </span>
            <small className="muted">{p.summary}</small>
          </span>
          <span className="mono muted">{open ? "Close" : p.saved ? "Edit" : "Set up"}</span>
        </button>
      </div>

      {open && (
        <form className="hub-provider-body" onSubmit={(e) => void submit(e)}>
          <label className="field">
            <span>API key {p.saved ? <span className="muted">(saved, leave blank to keep it)</span> : !p.needsKey ? <span className="muted">(optional)</span> : null}</span>
            <input
              type="password"
              autoComplete="off"
              placeholder={p.saved ? "Enter a new key to replace it" : "Paste API key"}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>

          {isHttpsUrl(p.keyUrl) && (
            <div>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => void api.openExternal(p.keyUrl).catch((e) => onError(plainErr(e)))}
              >
                Where keys are made
              </button>
            </div>
          )}

          {p.ownAddress && (
            <div className="hub-grid-2">
              <label className="field">
                <span>Base address</span>
                <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" />
                {!addressOk && <small className="hub-err">Use https:// (or http:// for localhost) with no credentials in the address.</small>}
              </label>
              <label className="field">
                <span>Model</span>
                <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model id" />
              </label>
            </div>
          )}

          {!p.ownAddress && p.model && (
            <small className="muted">Default model: <span className="mono">{p.model}</span></small>
          )}

          <div className="auto-row small">
            <button
              type="button"
              className="switch"
              role="switch"
              aria-checked={p.builds}
              aria-label={`Use ${p.name} in builds`}
              disabled={busy || !p.saved}
              onClick={() => void onBuilds(!p.builds)}
            >
              <i />
            </button>
            <span>Use in builds (off by default because use is billed by {p.name})</span>
          </div>

          <div className="actions">
            <button type="submit" className="btn primary small" disabled={busy || !addressOk || (!key.trim() && !p.ownAddress && !p.saved)}>
              {busy ? "Saving..." : "Save"}
            </button>
            {p.saved && (
              <button type="button" className="btn ghost small danger" disabled={busy} onClick={() => { setKey(""); void onRemove(); }}>
                Remove
              </button>
            )}
          </div>
        </form>
      )}
    </article>
  );
}
