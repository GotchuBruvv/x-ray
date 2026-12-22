import { useEffect, useRef, useState } from "react";
import type { DiveState } from "../../electron/opendive";
import { api, hasBridge } from "../lib/api";
import { LinkIcon } from "./LinkIcon";
import "./opendive.css";

const TRY = ["open Notepad", "open Calculator then press 7", "open Settings then click Bluetooth & devices"];
const err = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");
const gb = (n: number) => (n / 1e9).toFixed(1);

/** The warning, the model and the options. OpenDive itself runs in the island at the top of the screen. */
export function OpenDive() {
  const [s, set] = useState<DiveState | null>(null);
  const [error, fail] = useState("");
  const live = useRef(true);
  const run = async (action: Parameters<typeof api.opendive>[0], input?: unknown) => { fail(""); try { const n = await api.opendive(action, input); if (live.current) set(n); return true; } catch (e) { if (live.current) fail(err(e)); return false; } };
  useEffect(() => {
    live.current = true;
    if (!hasBridge) return;
    void run("state");
    const off = api.onOpendive(() => void run("state"));
    return () => { live.current = false; off(); };
  }, []);
  const head = <><h2>OpenDive <span className="badge dive-badge">Experimental</span></h2><p className="lede">Say what to do. OpenDive clicks and types on this computer for you.</p></>;
  if (!hasBridge || (s && !s.available)) return <div className="view dive">{head}<p className="muted">OpenDive works in the X-RAY app on Windows. A Mac version does not exist yet.</p></div>;
  if (!s) return <div className="view dive">{head}{error && <p className="callout err" role="alert">{error}</p>}</div>;
  if (!s.accepted) return <div className="view dive">{head}
    <section className="dive-warning" role="note" aria-labelledby="dive-warn">
      <h3 id="dive-warn">Before you switch it on</h3>
      <p>This is experimental. It can make mistakes, such as clicking the wrong thing or changing something you did not mean.</p>
      <ul>
        <li><b>It uses your computer</b><span>Your mouse, your keyboard and your open programs, with the accounts you are signed in to.</span></li>
        <li><b>It asks first</b><span>Before it sends, buys or deletes something. It finds such buttons by their names, so it can miss one.</span></li>
        <li><b>Stay with it</b><span>Save your work first, and stay at the computer while it runs.</span></li>
        <li><b>To stop it</b><span>Click or type anywhere, or press Esc twice.</span></li>
      </ul>
      <button className="btn primary dive-big" onClick={() => void run("accept")}>I understand, switch it on</button>
    </section>{error && <p className="callout err" role="alert">{error}</p>}</div>;
  return <div className="view dive">{head}
    {error && <p className="callout err" role="alert">{error}</p>}
    {s.running === "failed" && <p className="callout err" role="alert">{s.note} <button className="btn small" onClick={() => void run("accept")}>Start again</button></p>}
    <div className="dive-cols">
    <section className="dive-card"><h3>Start</h3><div className="dive-open">
      <button className="btn primary dive-big" disabled={s.running !== "ready"} onClick={() => void run("open", "")}>{s.running === "starting" ? "Starting..." : "Open the island"}</button>
      <span>or press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Space</kbd> anywhere</span></div>
    <p className="muted">It runs at the top of your screen, above all programs. Click, type or press Esc twice to stop it.</p>
    <div className="dive-try"><span className="muted">Try</span>{TRY.map((t) => <button key={t} className="btn small" disabled={s.running !== "ready"} onClick={() => void run("open", t)}>{t}</button>)}</div></section>
    <Model s={s} run={run} />
    </div>
    <details className="more-options"><summary>Options</summary>
      <label className="dive-row"><input type="checkbox" checked={s.learn} onChange={(e) => void run("options", { learn: e.target.checked })} /><span>Remember what worked, so that it is faster next time <small className="muted">Keeps the steps, never what was typed.</small></span></label>
      <form className="dive-row" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget, v = String(new FormData(f).get("app")).trim(); if (v) void run("options", { blocked: [...new Set([...s.blocked, v])] }).then((ok) => { if (ok) f.reset(); }); }}><span>Programs it must not touch</span><input name="app" maxLength={60} placeholder="excel" aria-label="Program name" /><button className="btn small">Add</button></form>
      {s.blocked.map((b) => <span className="root-chip" key={b}>{b}<button className="btn ghost small" aria-label={`Allow ${b} again`} onClick={() => void run("options", { blocked: s.blocked.filter((x) => x !== b) })}>×</button></span>)}
      <div className="actions"><button className="btn small" onClick={() => void run("forget")}>Forget what it learned</button><button className="btn small danger" onClick={() => void run("off")}>Switch OpenDive off</button></div>
    </details>
  </div>;
}

const EFFORT_NAMES = [["", "Its usual effort"], ["low", "Low, the fastest"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Very high"]] as const;
/** A plan that the person has already: which app, which of its models, and how hard it thinks. */
function Subscription({ s, run }: { s: DiveState; run: (a: Parameters<typeof api.opendive>[0], i?: unknown) => Promise<boolean> }) {
  const on = s.model.kind === "app";
  const [app, setApp] = useState(on ? s.model.app : s.apps[0].id), [model, setModel] = useState(on ? s.model.model : ""), [effort, setEffort] = useState(on ? s.model.effort : "low");
  const [models, setModels] = useState<{ id: string; name: string }[] | null>(null);
  const chosen = s.apps.find((a) => a.id === app) ?? s.apps[0];
  useEffect(() => { let here = true; setModels(null); void api.buildModels(app).then((l) => { if (here) setModels(l); }).catch(() => { if (here) setModels([]); }); return () => { here = false; }; }, [app]);
  const same = on && s.model.app === app && s.model.model === model && (!chosen.efforts || s.model.effort === effort);
  return <form data-on={on || undefined} onSubmit={(e) => { e.preventDefault(); void run("model", { kind: "app", app, model, effort: chosen.efforts ? effort : "" }); }}>
    <b>A subscription you have</b><p className="muted">Names of buttons and texts in the window go to that service. It gets no tools, it only answers.</p>
    <div className="seg" role="group" aria-label="App">{s.apps.map((a) => <button key={a.id} type="button" aria-pressed={a.id === app} onClick={() => { setApp(a.id); setModel(""); }}>{a.name}</button>)}</div>
    <select className="btn" aria-label="Model" value={model} disabled={!models} onChange={(e) => setModel(e.target.value)}><option value="">{models ? "Its usual model" : "Looking for models..."}</option>{models?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
    {chosen.efforts && <select className="btn" aria-label="Effort" value={effort} disabled={app === "opencode" && !model} onChange={(e) => setEffort(e.target.value)}>{EFFORT_NAMES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
    <button className="btn small primary" disabled={same}>{same ? "In use" : `Use ${chosen.name}`}</button>
    {app === "claude-code" && <small className="muted">Best in our test: Sonnet with low effort. It did 20 of 20 requests, under a second each.</small>}
  </form>;
}

function Model({ s, run }: { s: DiveState; run: (a: Parameters<typeof api.opendive>[0], i?: unknown) => Promise<boolean> }) {
  const m = s.model, [open, show] = useState(false), [remote, allow] = useState(m.remote);
  const label = m.kind === "none" ? "No model" : m.name || (s.note ? "Not connected" : "Loading...");
  return <section className="dive-card" data-open={open || undefined}><h3>Model</h3>
    <div className="dive-row"><LinkIcon name="providers" /><div><b>{label}</b><small className="muted">{m.kind === "none" ? "Plain requests work, such as: click Save, then press Ctrl+S. A model also understands free ones." : s.note}</small></div><button className="btn small" aria-expanded={open} onClick={() => show(!open)}>{open ? "Close" : m.kind === "none" ? "Connect a model" : "Change"}</button></div>
    {open && <div className="dive-ways">
      <div data-on={m.kind === "local" || undefined}><b>On this computer</b><p className="muted">Free and private: nothing leaves this computer. Qwen3-VL 4B, {gb(s.local.bytes)} GB to download. Needs about 4 GB of free graphics memory to be quick.</p>
        {s.local.busy ? <><progress max={s.local.bytes} value={s.local.got} aria-label="Download" /><button className="btn small" onClick={() => void run("cancelGet")}>Stop at {gb(s.local.got)} GB</button></>
          : s.local.there ? <div className="actions"><button className="btn small primary" disabled={m.kind === "local" && !!m.name} onClick={() => void run("model", { kind: "local" })}>{m.kind === "local" && m.name ? "In use" : "Use it"}</button><button className="btn ghost small danger" onClick={() => void run("removeLocal")}>Delete the files</button></div>
          : <button className="btn small primary" onClick={() => void run("get")}>Download</button>}
        {s.local.note && <p role="alert">{s.local.note}</p>}</div>
      {s.apps.length > 0 && <Subscription s={s} run={run} />}
      <form data-on={m.kind === "http" || undefined} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run("model", { kind: "http", url: f.get("url"), model: f.get("model"), key: f.get("key"), remote }); }}>
        <b>Another server</b><p className="muted">Ollama, LM Studio, vLLM or any service with the common chat format.</p>
        <input name="url" required defaultValue={m.url || "http://localhost:11434/v1"} aria-label="Address" /><input name="model" required defaultValue={m.model} placeholder="Model name" aria-label="Model name" /><input name="key" type="password" autoComplete="off" placeholder={m.hasKey ? "Key is saved" : "Key, if it needs one"} aria-label="Key" />
        <label className="dive-row"><input type="checkbox" checked={remote} onChange={(e) => allow(e.target.checked)} /><span>It is not on this computer. Texts from my screen may go there.</span></label>
        <button className="btn small">Connect</button></form>
      {m.kind !== "none" && <button className="btn ghost small" onClick={() => void run("model", { kind: "none" })}>Work without a model</button>}
    </div>}
  </section>;
}
