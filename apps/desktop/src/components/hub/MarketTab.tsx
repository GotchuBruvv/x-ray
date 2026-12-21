// Directory UI modelled on OpenBot (https://github.com/CopilotKit/openbot), MIT License, Copyright (c) 2026 CopilotKit
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { getHub, isHttpsUrl, isSafeMcpUrl, plainErr, type MarketApp, type MarketPage, type McpServerInput } from "../../lib/hub";

/** Marketplace directory: OpenBot popular apps first, then the public MCP registry with Load more. */
export function MarketTab({ say }: { say: (m: string) => void }) {
  const hub = getHub();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("");
  const [page, setPage] = useState<MarketPage | null>(null);
  const [apps, setApps] = useState<MarketApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [err, setErr] = useState("");
  const [selected, setSelected] = useState<MarketApp | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const fetchPage = async (cursor: string | null, append: boolean) => {
    if (!hub) { setLoading(false); return; }
    const id = ++seq.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setErr("");
    try {
      const res = await hub.market({ search: query || undefined, category: category || undefined, cursor });
      if (id !== seq.current) return;
      setPage(res);
      setApps((prev) => (append ? [...prev, ...res.apps] : res.apps));
    } catch (e) {
      if (id !== seq.current) return;
      setErr(plainErr(e));
    } finally {
      if (id === seq.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    void fetchPage(null, false);
  }, [query, category]);

  if (!hub) {
    return (
      <div className="hub-panel">
        <p className="muted">Marketplace is not available here.</p>
      </div>
    );
  }

  if (selected) {
    return (
      <MarketDetail
        app={selected}
        busy={busy}
        error={err}
        onError={setErr}
        onBack={() => {
          setSelected(null);
          setErr("");
          window.setTimeout(() => openerRef.current?.focus(), 0);
        }}
        onAdd={async (input) => {
          setBusy(true); setErr("");
          try {
            await hub.mcpAdd(input);
            setApps((prev) => prev.map((a) => (a.id === selected.id ? { ...a, added: true } : a)));
            setSelected({ ...selected, added: true });
            say(`Added ${selected.name}.`);
          } catch (e) {
            setErr(plainErr(e));
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  }

  const categories = page?.categories ?? [];
  const openbotApps = apps.filter((a) => a.source === "openbot");
  const registryApps = apps.filter((a) => a.source === "registry");

  const openApp = (app: MarketApp, btn: HTMLButtonElement) => {
    openerRef.current = btn;
    setErr("");
    setSelected(app);
  };

  return (
    <div className="hub-panel">
      <div className="hub-market-toolbar">
        <input
          type="search"
          aria-label="Search the marketplace"
          placeholder="Search apps and MCP servers"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="hub-chips" role="group" aria-label="Categories">
          <button type="button" className="btn small" aria-pressed={category === ""} onClick={() => setCategory("")}>
            Popular
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              className="btn small"
              aria-pressed={category === c.id}
              onClick={() => setCategory(category === c.id ? "" : c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {page?.problem && <p className="callout warn" role="status">{page.problem}</p>}
      {err && <p className="callout err" role="alert">{err}</p>}

      {loading ? (
        <p className="muted">Loading directory...</p>
      ) : apps.length === 0 ? (
        <p className="muted">No apps match this search.</p>
      ) : (
        <>
          {openbotApps.length > 0 && (
            <section className="hub-market-section">
              <h4>Popular</h4>
              <div className="hub-market-grid">
                {openbotApps.map((a) => (
                  <MarketCard key={a.id} app={a} onOpen={(btn) => openApp(a, btn)} />
                ))}
              </div>
            </section>
          )}

          {registryApps.length > 0 && (
            <section className="hub-market-section">
              <h4>Public MCP registry</h4>
              <p className="muted">From the public MCP registry. X-RAY has not checked it.</p>
              <div className="hub-market-grid">
                {registryApps.map((a) => (
                  <MarketCard key={a.id} app={a} onOpen={(btn) => openApp(a, btn)} />
                ))}
              </div>
            </section>
          )}

          {page?.next && (
            <div>
              <button type="button" className="btn small" disabled={loadingMore} onClick={() => void fetchPage(page.next, true)}>
                {loadingMore ? "Loading..." : "Load more"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MarketCard({ app, onOpen }: { app: MarketApp; onOpen: (btn: HTMLButtonElement) => void }) {
  const label = app.added ? `Details for ${app.name}` : app.install ? `View and add ${app.name}` : `Details for ${app.name}`;
  return (
    <article className="card hub-market-card">
      <div className="hub-row-title">
        <b>{app.name}</b>
        {app.added && <span className="badge ok">Added</span>}
        {app.category && <span className="badge">{app.category}</span>}
      </div>
      <p className="muted">{app.description || "No description provided."}</p>
      <div className="hub-market-foot">
        <small className="faint">{app.source === "openbot" ? "OpenBot list" : "Public registry"}</small>
        <button type="button" className="btn small" aria-label={label} onClick={(e) => onOpen(e.currentTarget)}>
          {app.added ? "Details" : app.install ? "View & add" : "Details"}
        </button>
      </div>
    </article>
  );
}

function uniqueAsks(asks: MarketApp["asks"]) {
  const seen = new Set<string>();
  const out: MarketApp["asks"] = [];
  for (const a of asks) {
    if (!a.name || seen.has(a.name)) continue;
    seen.add(a.name);
    out.push(a);
  }
  return out;
}

function MarketDetail({
  app,
  busy,
  error,
  onError,
  onBack,
  onAdd,
}: {
  app: MarketApp;
  busy: boolean;
  error: string;
  onError: (m: string) => void;
  onBack: () => void;
  onAdd: (input: McpServerInput) => Promise<void>;
}) {
  // Use a Map so untrusted registry names like "constructor" or "__proto__" never collide with Object.prototype.
  const [values, setValues] = useState<Map<string, string>>(() => new Map());
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    setValues(new Map());
  }, [app.id]);

  const asks = uniqueAsks(app.asks);
  const hasDuplicateAsk = asks.length !== app.asks.length;
  const install = app.install;
  const unsafeUrl = install?.kind === "http" && !isSafeMcpUrl(install.url);
  const canAdd =
    !!install &&
    !unsafeUrl &&
    !app.added &&
    !hasDuplicateAsk &&
    asks.every((a) => !a.secret || (values.get(a.name) ?? "").trim().length > 0);

  const updateVal = (name: string, val: string) => {
    setValues((prev) => {
      const next = new Map(prev);
      next.set(name, val);
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!install || busy || app.added || unsafeUrl || hasDuplicateAsk) return;
    const secrets: Record<string, string> = Object.create(null);
    let hasSecret = false;
    for (const a of asks) {
      const v = values.get(a.name) ?? "";
      if (v) {
        Object.defineProperty(secrets, a.name, { value: v, enumerable: true, configurable: true, writable: true });
        hasSecret = true;
      }
    }
    setValues(new Map());
    await onAdd({
      ...install,
      ...(hasSecret ? { secrets } : {}),
      from: "marketplace",
    });
  };

  return (
    <div className="hub-form">
      <div className="hub-bar">
        <h3 ref={headingRef} tabIndex={-1}>{app.name}</h3>
        <button type="button" className="btn ghost small" onClick={onBack} disabled={busy}>Back to Marketplace</button>
      </div>

      <div className="actions">
        <span className="badge">{app.source === "openbot" ? "OpenBot list" : "Public MCP registry"}</span>
        {app.category && <span className="badge">{app.category}</span>}
        {app.publisher && <span className="muted">Publisher: {app.publisher}</span>}
        {app.added && <span className="badge ok">Added</span>}
      </div>

      {app.source === "registry" && (
        <p className="callout warn">From the public MCP registry. X-RAY has not checked it.</p>
      )}

      {hasDuplicateAsk && (
        <p className="callout err" role="alert">This entry lists duplicate field names and cannot be added automatically.</p>
      )}

      {unsafeUrl && (
        <p className="callout err" role="alert">This entry uses an unsupported or insecure server address and cannot be added.</p>
      )}

      <p className="hub-wrap">{app.description || "No description provided."}</p>

      {isHttpsUrl(app.website) && (
        <div>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => void api.openExternal(app.website).catch((e) => onError(plainErr(e)))}
          >
            Visit website
          </button>
        </div>
      )}

      {install ? (
        <form className="hub-form" onSubmit={(e) => void submit(e)}>
          <div className="card">
            <h4>{install.kind === "http" ? "Server address" : "Command"}</h4>
            <div className="mono hub-code-line">
              {install.kind === "http"
                ? install.url
                : `${install.command ?? ""} ${JSON.stringify(install.args ?? [])}`}
            </div>
            {install.kind === "stdio" && (
              <small className="muted">This runs a program on this computer.</small>
            )}
          </div>

          {asks.length > 0 && (
            <fieldset className="hub-fieldset">
              <legend>Values needed</legend>
              {asks.map((ask, idx) => (
                <label className="field" key={`${idx}:${ask.name}`}>
                  <span>{ask.name}</span>
                  <input
                    type={ask.secret ? "password" : "text"}
                    autoComplete="off"
                    value={values.get(ask.name) ?? ""}
                    onChange={(e) => updateVal(ask.name, e.target.value)}
                    placeholder={ask.about || ask.name}
                  />
                  {ask.about && <small className="muted hub-wrap">{ask.about}</small>}
                </label>
              ))}
            </fieldset>
          )}

          {error && <p className="callout err" role="alert">{error}</p>}

          <div className="actions">
            <button type="submit" className="btn primary" disabled={!canAdd || busy}>
              {app.added ? "Added" : busy ? "Adding..." : "Add"}
            </button>
            <button type="button" className="btn" onClick={onBack} disabled={busy}>Cancel</button>
          </div>
        </form>
      ) : (
        <p className="muted">
          No verified automatic install address is listed for this app yet. Add it manually in the MCP servers tab once you have its address or command.
        </p>
      )}
    </div>
  );
}
