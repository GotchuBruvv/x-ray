import { useEffect, useState } from "react";
import { getHub, isSafeMcpUrl, plainErr, type HutchState, type McpServer, type McpServerInput } from "../../lib/hub";

interface SecretPair { key: string; value: string }

const HUTCH_LABEL: Record<HutchState["state"], string> = {
  ready: "Ready",
  installing: "Installing",
  missing: "Not installed",
  failed: "Install failed",
};

/** MCP servers list with Hutch pinned first as default browser engine, plus an Add MCP server form. */
export function McpTab({ say }: { say: (m: string) => void }) {
  const hub = getHub();
  const [servers, setServers] = useState<McpServer[]>([]);
  const [hutch, setHutch] = useState<HutchState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);

  const load = async () => {
    if (!hub) { setLoading(false); return; }
    try {
      const [h, list] = await Promise.all([hub.hutch(), hub.mcpList()]);
      setHutch(h);
      setServers(list);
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
        <p className="muted">MCP servers are not available here.</p>
      </div>
    );
  }

  if (loading) {
    return <p className="muted">Loading MCP servers...</p>;
  }

  if (adding) {
    return (
      <AddMcpForm
        busy={busy}
        onCancel={() => { setAdding(false); setErr(""); }}
        onSave={async (input) => {
          setBusy(true); setErr("");
          try {
            const list = await hub.mcpAdd(input);
            setServers(list);
            setAdding(false);
            say(`Added ${input.name}.`);
          } catch (e) {
            setErr(plainErr(e));
          } finally {
            setBusy(false);
          }
        }}
        error={err}
      />
    );
  }

  const ordered = [
    ...servers.filter((s) => s.from === "hutch"),
    ...servers.filter((s) => s.from !== "hutch"),
  ];
  const hasHutchRow = ordered.some((s) => s.from === "hutch");

  const toggleHutch = async (next: boolean) => {
    setBusy(true); setErr("");
    try {
      setHutch(await hub.hutchUse(next));
      setServers(await hub.mcpList());
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const installHutch = async () => {
    setBusy(true); setErr("");
    try {
      setHutch(await hub.hutchInstall());
      setServers(await hub.mcpList());
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleServer = async (id: string, next: boolean) => {
    setBusy(true); setErr("");
    try {
      setServers(await hub.mcpSet(id, next));
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const removeServer = async (id: string, name: string) => {
    setBusy(true); setErr("");
    try {
      setServers(await hub.mcpRemove(id));
      say(`Removed ${name}.`);
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hub-panel">
      <div className="hub-bar">
        <p className="muted">
          Hutch is the default browser engine for builds unless a goal names another tool. Add your own MCP servers here to give leads more tools.
        </p>
        <button className="btn primary small" type="button" onClick={() => { setErr(""); setAdding(true); }}>
          Add MCP server
        </button>
      </div>

      {err && <p className="callout err" role="alert">{err}</p>}

      <div className="hub-list" role="list" aria-label="MCP servers">
        {!hasHutchRow && hutch && (
          <HutchRow
            hutch={hutch}
            busy={busy}
            onToggle={(on) => void toggleHutch(on)}
            onInstall={() => void installHutch()}
          />
        )}

        {ordered.map((s) => {
          if (s.from === "hutch" && hutch) {
            return (
              <HutchRow
                key={s.id}
                hutch={hutch}
                busy={busy}
                onToggle={(on) => void toggleHutch(on)}
                onInstall={() => void installHutch()}
              />
            );
          }
          return (
            <article className="hub-row" role="listitem" key={s.id}>
              <div className="hub-row-main">
                <div className="hub-row-title">
                  <b>{s.name}</b>
                  <span className="badge">{s.kind === "http" ? "Web address" : "Program"}</span>
                  {s.from === "marketplace" && <span className="badge">Marketplace</span>}
                </div>
                <div className="mono muted hub-row-sub">
                  {s.kind === "http" ? s.url : [s.command, ...s.args].join(" ")}
                </div>
                {s.secrets.length > 0 && (
                  <small className="muted">Saved values: {s.secrets.join(", ")}</small>
                )}
                {s.problem && <small className="hub-err">{s.problem}</small>}
              </div>
              <div className="hub-row-actions">
                <button
                  type="button"
                  className="switch"
                  role="switch"
                  aria-checked={s.on}
                  aria-label={`Use ${s.name}`}
                  disabled={busy}
                  onClick={() => void toggleServer(s.id, !s.on)}
                >
                  <i />
                </button>
                <button
                  type="button"
                  className="btn ghost small danger"
                  disabled={busy}
                  onClick={() => void removeServer(s.id, s.name)}
                >
                  Remove
                </button>
              </div>
            </article>
          );
        })}

        {ordered.filter((s) => s.from !== "hutch").length === 0 && (
          <p className="muted hub-empty-note">
            No extra MCP servers yet. Use Add MCP server or install one from Marketplace.
          </p>
        )}
      </div>

      <p className="muted">
        Secret headers and variables are stored encrypted on this computer and passed only in the build environment. A program server runs directly on this computer.
      </p>
    </div>
  );
}

function HutchRow({
  hutch,
  busy,
  onToggle,
  onInstall,
}: {
  hutch: HutchState;
  busy: boolean;
  onToggle: (on: boolean) => void;
  onInstall: () => void;
}) {
  const badgeClass = hutch.state === "ready" ? "ok" : hutch.state === "failed" ? "err" : "limited";
  return (
    <article className="hub-row hub-row-pinned" role="listitem">
      <div className="hub-row-main">
        <div className="hub-row-title">
          <b>Hutch</b>
          <span className="badge ok">Default browser engine</span>
          <span className={"badge " + badgeClass}>{HUTCH_LABEL[hutch.state]}</span>
        </div>
        <div className="muted hub-row-sub">
          {hutch.note || "A separate browser with its own profile. Claude Code and Codex use it for browser work by default."}
        </div>
      </div>
      <div className="hub-row-actions">
        {(hutch.state === "missing" || hutch.state === "failed") && (
          <button type="button" className="btn small" disabled={busy} onClick={onInstall}>
            {hutch.state === "failed" ? "Try again" : "Install"}
          </button>
        )}
        <button
          type="button"
          className="switch"
          role="switch"
          aria-checked={hutch.on}
          aria-label="Use Hutch as default browser engine"
          disabled={busy}
          onClick={() => onToggle(!hutch.on)}
        >
          <i />
        </button>
      </div>
    </article>
  );
}

function AddMcpForm({
  busy,
  error,
  onCancel,
  onSave,
}: {
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSave: (input: McpServerInput) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"http" | "stdio">("http");
  const [url, setUrl] = useState("");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [pairs, setPairs] = useState<SecretPair[]>([{ key: "", value: "" }]);

  const updatePair = (idx: number, patch: Partial<SecretPair>) => {
    setPairs((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const urlValid = kind !== "http" || isSafeMcpUrl(url);
  const canSubmit = name.trim().length > 0 && (kind === "http" ? urlValid : command.trim().length > 0);

  const switchKind = (next: "http" | "stdio") => {
    if (next === kind) return;
    setKind(next);
    // Clear secret pairs on transport switch so HTTP headers are never sent as process env vars (or vice versa).
    setPairs([{ key: "", value: "" }]);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || busy) return;
    const secrets: Record<string, string> = Object.create(null);
    let hasSecret = false;
    for (const p of pairs) {
      const k = p.key.trim();
      const v = p.value;
      if (k && v) {
        Object.defineProperty(secrets, k, { value: v, enumerable: true, configurable: true, writable: true });
        hasSecret = true;
      }
    }
    const args = argsText
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    const input: McpServerInput = kind === "http"
      ? { name: name.trim(), kind: "http", url: url.trim(), secrets: hasSecret ? secrets : undefined, from: "own" }
      : { name: name.trim(), kind: "stdio", command: command.trim(), args, secrets: hasSecret ? secrets : undefined, from: "own" };
    setPairs([{ key: "", value: "" }]);
    await onSave(input);
  };

  return (
    <form className="hub-form" onSubmit={(e) => void submit(e)}>
      <div className="hub-bar">
        <h3>Add MCP server</h3>
        <button type="button" className="btn ghost small" onClick={onCancel} disabled={busy}>Back to list</button>
      </div>

      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="For example: Docs server" required />
      </label>

      <fieldset className="hub-fieldset">
        <legend>How X-RAY connects to it</legend>
        <div className="seg" role="group" aria-label="Server type">
          <button type="button" aria-pressed={kind === "http"} onClick={() => switchKind("http")}>Web address</button>
          <button type="button" aria-pressed={kind === "stdio"} onClick={() => switchKind("stdio")}>Program</button>
        </div>
      </fieldset>

      {kind === "http" ? (
        <label className="field">
          <span>Server address</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/mcp" required />
          <small className={url.trim() && !urlValid ? "hub-err" : "muted"}>
            Use https:// (http:// only for localhost or 127.0.0.1). Do not put a username or password in the address.
          </small>
        </label>
      ) : (
        <>
          <div className="callout warn">
            A program server runs on this computer with your account permissions. Only add commands you trust.
          </div>
          <label className="field">
            <span>Command</span>
            <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" required />
          </label>
          <label className="field">
            <span>Arguments <span className="muted">(one per line)</span></span>
            <textarea rows={3} value={argsText} onChange={(e) => setArgsText(e.target.value)} placeholder={"-y\n@modelcontextprotocol/server-filesystem\nD:/notes"} />
          </label>
        </>
      )}

      <fieldset className="hub-fieldset">
        <legend>{kind === "http" ? "Secret request headers" : "Secret environment variables"}</legend>
        <p className="muted">Values are encrypted after saving and are never shown again.</p>
        <div className="hub-pairs">
          {pairs.map((pair, idx) => (
            <div className="hub-pair" key={idx}>
              <input
                aria-label={`${kind === "http" ? "Header" : "Variable"} name ${idx + 1}`}
                placeholder={kind === "http" ? "Authorization" : "API_KEY"}
                value={pair.key}
                autoComplete="off"
                onChange={(e) => updatePair(idx, { key: e.target.value })}
              />
              <input
                aria-label={`${kind === "http" ? "Header" : "Variable"} value ${idx + 1}`}
                type="password"
                autoComplete="off"
                placeholder="Secret value"
                value={pair.value}
                onChange={(e) => updatePair(idx, { value: e.target.value })}
              />
              <button
                type="button"
                className="btn ghost small"
                aria-label={`Remove row ${idx + 1}`}
                disabled={pairs.length === 1 && !pair.key && !pair.value}
                onClick={() => setPairs((prev) => prev.length === 1 ? [{ key: "", value: "" }] : prev.filter((_, i) => i !== idx))}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="btn small" onClick={() => setPairs((prev) => [...prev, { key: "", value: "" }])}>
          Add {kind === "http" ? "header" : "variable"}
        </button>
      </fieldset>

      {error && <p className="callout err" role="alert">{error}</p>}

      <div className="actions">
        <button type="submit" className="btn primary" disabled={!canSubmit || busy}>
          {busy ? "Saving..." : "Save server"}
        </button>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
