import { useEffect, useRef, useState } from "react";
import type { SpeechView } from "../../electron/embed";
import type { DiveState } from "../../electron/opendive";
import { api, hasBridge } from "../lib/api";
import { InstallStep } from "./InstallStep";
import { LinkIcon } from "./LinkIcon";
import "./opendive.css";

const TRY = ["Open Notepad and write a haiku", "Find lo-fi music on YouTube and play it", "Switch Windows to dark mode", "Show me how to print this"];
/** In the first start: switched on and connected in one place. */
export function OpenDiveSetup() {
  const [s, set] = useState<DiveState | null>(null), [error, fail] = useState("");
  const run = async (action: Parameters<typeof api.opendive>[0], input?: unknown) => { fail(""); try { set(await api.opendive(action, input)); return true; } catch (e) { fail(err(e)); return false; } };
  useEffect(() => { if (!hasBridge) return; void run("state"); return api.onOpendive(() => void run("state")); }, []);
  if (!s?.available) return error ? <p className="callout err" role="alert">{error}</p> : null;
  return <section className="dive dive-setup">{error && <p className="callout err" role="alert">{error}</p>}
    {!s.accepted ? <><p><b>It can make mistakes,</b> such as clicking the wrong thing. It asks before it sends, buys or deletes what it knows by name, but it can miss one. While it works, pictures of your screen go to the AI you use for it. Move the mouse and its own clicks wait, but it still sees the screen. A click of yours while it works stops it, and so does saying "stop" or pressing Esc twice.</p><button className="btn primary dive-big" onClick={() => void run("accept")}>I understand, switch it on</button></>
      : <><p role="status"><b>OpenDive is on.</b> Press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Space</kbd> anywhere.</p><p role="status">{s.model.name ? `It thinks with ${s.model.name}.` : "Install Claude Code or Codex first, then choose it on OpenDive's page."}</p></>}
  </section>;
}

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
  const head = <><h2>OpenDive <span className="badge dive-badge">Experimental</span></h2><p className="lede">Talk to it, and it uses this computer for you. It goes on listening while it works.</p></>;
  if (!hasBridge || (s && !s.available)) return <div className="view dive">{head}<p className="muted">OpenDive works in the X-RAY app on Windows. A Mac version does not exist yet.</p></div>;
  if (!s) return <div className="view dive">{head}{error && <p className="callout err" role="alert">{error}</p>}</div>;
  if (!s.accepted) return <div className="view dive">{head}
    <section className="dive-warning" role="note" aria-labelledby="dive-warn">
      <h3 id="dive-warn">{s.again ? "OpenDive is new. Please look again" : "Before you switch it on"}</h3>
      <p>This is experimental. It can make mistakes, such as clicking the wrong thing or changing something you did not mean.</p>
      <ul>
        <li><b>It sees your screen</b><span>While it works, also while you use the mouse yourself, pictures of your screen go to the AI you use for it, such as Claude or Codex. Close what it should not see.</span></li>
        <li><b>It uses your computer</b><span>Your mouse, your keyboard and your open programs, with the accounts you are signed in to.</span></li>
        <li><b>It asks first</b><span>Before it sends, buys or deletes something. You press Confirm on the screen, nobody else can. It finds such buttons by their names, so it can miss one. You can switch this off on the next page.</span></li>
        <li><b>You are in charge</b><span>Move the mouse or type whenever you like: its own clicks and typing wait until you let go. It never ends by itself. To stop it, click anywhere while it works, say "stop", press the square in the island or press Esc twice. Stay at the computer while it runs.</span></li>
      </ul>
      <button className="btn primary dive-big" onClick={() => void run("accept")}>I understand, switch it on</button>
    </section>{error && <p className="callout err" role="alert">{error}</p>}</div>;
  return <div className="view dive">{head}
    {error && <p className="callout err" role="alert">{error}</p>}
    {s.running === "failed" && <p className="callout err" role="alert">{s.note} <button className="btn small" onClick={() => void run("accept")}>Start again</button></p>}
    <div className="dive-cols">
    <section className="dive-card"><h3>Start</h3><div className="dive-open">
      <button className="btn primary dive-big" disabled={s.running !== "ready"} onClick={() => void run("talk")}>{s.running === "starting" ? "Starting..." : "Talk to it"}</button>
      <button className="btn dive-big" disabled={s.running !== "ready"} onClick={() => void run("open", "")}>Type instead</button>
      <span>or press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Space</kbd> anywhere</span></div>
    <p className="muted">It stays open at the top of your screen and listens until you close it. Change your mind while it works, or just say the next thing. While you move the mouse or type it still sees the screen, answers and writes notes, and its own clicks wait. It never ends by itself. To stop it, {s.click ? "click anywhere while it works, " : ""}say "stop", press the square or press Esc twice.</p>
    <label className="dive-row dive-free"><input type="checkbox" checked={s.free} onChange={(e) => void run("free", e.target.checked)} /><span><b>Do everything without asking</b> <small className="muted">No Confirm any more, also before it sends, closes, buys or deletes something. It does only what you asked for, but a mistake is then a real one. It still leaves passwords to you, and "stop" and Esc twice always work.</small></span></label>
    <div className="dive-try"><span className="muted">Try</span>{TRY.map((t) => <button key={t} className="btn small" disabled={s.running !== "ready"} onClick={() => void run("open", t)}>{t}</button>)}</div></section>
    <Model s={s} run={run} />
    </div>
    <InstallStep folded />
    <Languages model={s.ears === "model"} />
    <details className="more-options"><summary>Options</summary>
      <label className="dive-row"><input type="checkbox" checked={s.listen} onChange={(e) => void run("listen", e.target.checked)} /><span>Open it listening, not with the keyboard <small className="muted">The microphone is on only while the island shows its bars. What you say is written down on this computer, unless you chose an online speech model in Settings, Voice.</small></span></label>
      <label className="dive-row"><input type="checkbox" checked={s.speak} onChange={(e) => void run("speak", e.target.checked)} /><span>Read its answers aloud <small className="muted">With the voice of Windows. A live model has a voice of its own.</small></span></label>
      <label className="dive-row"><input type="checkbox" checked={s.click} onChange={(e) => void run("click", e.target.checked)} /><span>A click of mine stops it <small className="muted">Only while it clicks and types for you, and it goes on listening. Moving the mouse or typing only makes it wait. While it shows you how, your clicks are yours.</small></span></label>
      <div className="dive-row"><span>Speed</span><div className="seg" role="group" aria-label="Speed">{([[0, "As fast as it can"], [500, "So that I can watch"], [1200, "Slow"]] as const).map(([n, name]) => <button key={n} type="button" aria-pressed={s.pace === n} onClick={() => void run("options", { pace: n })}>{name}</button>)}</div></div>
      <div className="dive-row"><span>Color of the island</span><div className="dive-colors" role="group" aria-label="Color of the island">{["#ffb84d", "#5ea0ff", "#5ee0a0", "#ff7ab8", "#b48cff", "#f2f2ee"].map((c, i) => <button key={c} type="button" aria-label={["Amber", "Blue", "Green", "Pink", "Violet", "White"][i]} aria-pressed={s.color === c} style={{ background: c }} onClick={() => void run("options", { color: c })} />)}</div></div>
      <form className="dive-row" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget, v = String(new FormData(f).get("app")).trim(); if (v) void run("options", { blocked: [...new Set([...s.blocked, v])] }).then((ok) => { if (ok) f.reset(); }); }}><span>Programs it must not touch</span><input name="app" maxLength={60} placeholder="excel" aria-label="Program name" /><button className="btn small">Add</button></form>
      {s.blocked.map((b) => <span className="root-chip" key={b}>{b}<button className="btn ghost small" aria-label={`Allow ${b} again`} onClick={() => void run("options", { blocked: s.blocked.filter((x) => x !== b) })}>×</button></span>)}
      <div className="actions"><button className="btn small" onClick={() => void run("fresh")}>Forget this conversation</button>{s.old > 0 && <button className="btn small" onClick={() => void run("removeOld")}>Delete the old model ({gb(s.old)} GB)</button>}<button className="btn small danger" onClick={() => void run("off")}>Switch OpenDive off</button></div>
    </details>
  </div>;
}

const languageName = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code === "jw" ? "jv" : code) ?? code; } catch { return code; } };
/** Which languages it listens for. They are taken from the region that Windows is set to, until the person chooses others. */
function Languages({ model }: { model: boolean }) {
  const [v, set] = useState<SpeechView | null>(null), [error, fail] = useState("");
  useEffect(() => {
    if (!hasBridge) return;
    let here = true; const look = () => void api.speech("state").then((x) => { if (here) set(x); }, () => {});
    look(); const timer = setInterval(look, 3000); return () => { here = false; clearInterval(timer); };
  }, []);
  if (!v?.all || model) return null;
  const own = v.languages ?? [], choose = (next: string[]) => { fail(""); void api.speech("languages", next).then(set, (e) => fail(err(e))); };
  const usual = v.usual ?? [], different = own.length !== usual.length || own.some((l) => !usual.includes(l));
  const files = v.more === "downloading" ? `Getting the files for these languages: ${v.morePercent ?? 0}%. Until then it hears English best.` : v.more === "missing" ? "The files for these languages (up to 1.4 GB) come by themselves the next time you talk to it." : v.more === "error" ? "The files for these languages could not be downloaded. It tries again after the next start." : "";
  return <section className="dive-card dive-languages"><h3>Languages you speak</h3>
    <p className="muted">{own.length === 0 ? "Another speech model is chosen in Settings, Voice. Choose languages here to use the one for your region." : "It hears by itself which of these you speak, also mixed in one sentence, such as an English request with the name of a Hindi song. Your region decides until you change it."}</p>
    <div className="dive-tongues">{own.map((l) => <span className="root-chip" key={l}>{languageName(l)}{own.length > 1 && l !== "en" && <button type="button" className="btn ghost small" aria-label={`Do not listen for ${languageName(l)}`} onClick={() => choose(own.filter((x) => x !== l))}>×</button>}</span>)}
      {own.length < 12 && <select aria-label="Add a language" value="" onChange={(e) => { if (e.target.value) choose([...(own.length ? own : ["en"]), e.target.value]); }}><option value="">Add a language</option>{v.all.filter((l) => !own.includes(l)).map((l) => [l, languageName(l)]).sort((a, b) => a[1].localeCompare(b[1])).map(([l, name]) => <option key={l} value={l}>{name}</option>)}</select>}
      {different && <button type="button" className="btn small" onClick={() => choose(usual)}>As in my region</button>}</div>
    {files && <p className="muted" role="status">{files}</p>}{error && <p className="callout err" role="alert">{error}</p>}
  </section>;
}

const EFFORT_NAMES = [["", "Its usual effort"], ["low", "Low, the fastest"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Very high"]] as const;
type Run = (a: Parameters<typeof api.opendive>[0], i?: unknown) => Promise<boolean>;

/** A plan that the person has already: which app, which of its models, and how hard it thinks. */
function Subscription({ s, run }: { s: DiveState; run: Run }) {
  const on = s.model.kind === "app";
  const [app, setApp] = useState(on ? s.model.app : s.apps[0].id), [model, setModel] = useState(on ? s.model.model : ""), [effort, setEffort] = useState(on ? s.model.effort : "low");
  const [models, setModels] = useState<{ id: string; name: string }[] | null>(null);
  const chosen = s.apps.find((a) => a.id === app) ?? s.apps[0];
  useEffect(() => { let here = true; setModels(null); void api.buildModels(app).then((l) => { if (here) setModels(l); }).catch(() => { if (here) setModels([]); }); return () => { here = false; }; }, [app]);
  const same = on && s.model.app === app && s.model.model === model && (!chosen.efforts || s.model.effort === effort);
  return <form data-on={on || undefined} onSubmit={(e) => { e.preventDefault(); void run("model", { kind: "app", app, model, effort: chosen.efforts && (app !== "opencode" || model) ? effort : "" }); }}>
    <b>A subscription you have</b><p className="muted">One long conversation with your own plan. X-RAY writes down what you say on this computer.</p>
    <div className="seg" role="group" aria-label="App">{s.apps.map((a) => <button key={a.id} type="button" aria-pressed={a.id === app} onClick={() => { setApp(a.id); setModel(""); }}>{a.name}</button>)}</div>
    <select className="btn" aria-label="Model" value={model} disabled={!models} onChange={(e) => setModel(e.target.value)}><option value="">{models ? "Its usual model" : "Looking for models..."}</option>{model && !models?.some((m) => m.id === model) && <option value={model}>{model}</option>}{models?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
    {chosen.efforts && <select className="btn" aria-label="Effort" value={effort} disabled={app === "opencode" && !model} onChange={(e) => setEffort(e.target.value)}>{EFFORT_NAMES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
    <button className="btn small primary" disabled={same}>{same ? "In use" : `Use ${chosen.name}`}</button>
  </form>;
}

function Model({ s, run }: { s: DiveState; run: Run }) {
  const m = s.model, [open, show] = useState(m.kind === "none"), [remote, allow] = useState(m.remote), [live, setLive] = useState(m.live);
  return <section className="dive-card" data-open={open || undefined}><h3>Who thinks</h3>
    <div className="dive-row"><LinkIcon name="providers" /><div><b>{m.name || "Nobody yet"}</b><small className="muted">{s.note || (m.kind === "none" ? "Choose one below." : "")}</small></div><button className="btn small" aria-expanded={open} onClick={() => show(!open)}>{open ? "Close" : "Change"}</button></div>
    {open && <div className="dive-ways">
      {s.apps.length > 0 && <Subscription s={s} run={run} />}
      <form data-on={m.kind === "live" || undefined} onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; void run("model", { kind: "live", live, key: String(new FormData(f).get("key")) }).then((ok) => { if (ok) f.reset(); }); }}>
        <b>A live voice model</b><p className="muted">Hears you and sees the screen all the time, and talks back at once. Your voice goes to that service while the island is open. Needs a key, which costs what the service charges.</p>
        <div className="seg" role="group" aria-label="Live model">{([["gemini", "Gemini Live"], ["qwen", "Qwen Omni"]] as const).map(([id, name]) => <button key={id} type="button" aria-pressed={live === id} onClick={() => setLive(id)}>{name}</button>)}</div>
        <input name="key" type="password" autoComplete="off" placeholder={m.kind === "live" && m.live === live && m.hasKey ? "Key is saved" : "Key"} aria-label="Key for the live model" />
        <button className="btn small primary">{m.kind === "live" && m.live === live ? "In use" : "Use it"}</button></form>
      <form data-on={m.kind === "http" || undefined} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run("model", { kind: "http", url: f.get("url"), model: f.get("model"), key: f.get("key"), remote }); }}>
        <b>Another server</b><p className="muted">Ollama, LM Studio, vLLM or any service with the common chat format. The model has to understand pictures.</p>
        <input name="url" required defaultValue={m.url || "http://localhost:11434/v1"} aria-label="Address" /><input name="model" required defaultValue={m.kind === "http" ? m.model : ""} placeholder="Model name" aria-label="Model name" /><input name="key" type="password" autoComplete="off" placeholder={m.kind === "http" && m.hasKey ? "Key is saved" : "Key, if it needs one"} aria-label="Key" />
        <label className="dive-row"><input type="checkbox" checked={remote} onChange={(e) => allow(e.target.checked)} /><span>It is not on this computer. Pictures of my screen may go there.</span></label>
        <button className="btn small">Connect</button></form>
    </div>}
  </section>;
}
