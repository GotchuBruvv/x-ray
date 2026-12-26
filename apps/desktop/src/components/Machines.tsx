import { useEffect, useState } from "react";
import type { Builder, Health, MachineMode, RemotePhase, Tool } from "@xray/engine";
import type { MachinesView } from "../../electron/machines";
import { api, hasBridge } from "../lib/api";
import { plainErr } from "../lib/hub";

type Action = Parameters<typeof api.machines>[0];
type Props = { say: (message: string) => void; onTerminal: (id: string) => void };
const modes: Record<MachineMode, string> = { prefer: "Prefer", normal: "Normal", less: "Less often", manual: "Only when I choose it" };
const phases: Record<RemotePhase, string> = { standby: "Standing by", running: "Running", done: "Finished", blocked: "Needs your help", stuck: "No progress", stopped: "Stopped", cancelled: "Cancelled", failed: "Failed" };
const names: Record<Tool, string> = { git: "Git", tmux: "tmux", node: "Node.js", claude: "Claude Code", codex: "Codex", agy: "Antigravity", opencode: "OpenCode" };
const programs: Record<Builder, Tool> = { "claude-code": "claude", codex: "codex", antigravity: "agy", opencode: "opencode" };
const apps = Object.values(programs);
const gb = (n: number) => (n / 1e9).toFixed(1) + " GB";

export function useMachines(say: Props["say"], watch = false) {
  const [view, set] = useState<MachinesView>();
  useEffect(() => {
    if (!hasBridge) return;
    let active = true, version = 0;
    const off = api.onMachines(v => { version++; set(v); });
    const read = async () => {
      const before = version;
      try { const v = await api.machines("list"); if (active && version === before) set(v); }
      catch (e) { if (active) say(plainErr(e)); }
    };
    void read();
    const timer = watch ? window.setInterval(read, 30000) : undefined;
    return () => { active = false; off(); window.clearInterval(timer); };
  }, [say, watch]);
  return view;
}

export function destination(view: MachinesView | undefined, choice?: string) {
  return view?.machines.length && (choice === "here" || choice === "auto" || view.machines.some(m => m.id === choice)) ? choice : undefined;
}

export function remoteApp(h: Health, agent: Builder) {
  const tool = programs[agent];
  return !h.tools.includes(tool) ? "Not installed" : h.out.includes(tool) ? "Sign in first" : "Installed";
}

export function Where({ view, value, change }: { view?: MachinesView; value?: string; change: (value?: string) => void }) {
  if (!view?.machines.length) return null;
  return <label className="field"><span>Where</span><select className="btn small" value={value ?? ""} onChange={e => change(e.target.value || undefined)}>
    <option value="">As set under Machines</option><option value="here">This computer</option><option value="auto">The one with the most room</option>
    {view.machines.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
  </select></label>;
}

export async function machineAction({ say, onTerminal }: Props, setBusy: (busy: boolean) => void, action: Action, input?: unknown, done?: () => void) {
  setBusy(true);
  try {
    const result = await api.machines<unknown>(action, input);
    if (action === "bring") say(result ? "The work is on branch " + result + "." : "Nothing was changed there yet.");
    else if (typeof result === "string" && result) onTerminal(result);
    else if (action === "cancel" && result === false) say("That machine has already taken over.");
    done?.();
  } catch (e) { say(plainErr(e)); } finally { setBusy(false); }
}

function useAction(props: Props) {
  const [busy, setBusy] = useState(false);
  const run = (action: Action, input?: unknown, done?: () => void) => machineAction(props, setBusy, action, input, done);
  return { busy, run };
}

export function Handoff({ id, ...props }: Props & { id: string }) {
  return <TakeOver {...props} id={id} view={useMachines(props.say)} />;
}

export function TakeOver({ id, view, ...props }: Props & { id: string; view?: MachinesView }) {
  const { busy, run } = useAction(props), [chosen, choose] = useState("");
  if (!view?.machines.length) return null;
  const standby = view.builds.find(b => b.stands === id && b.phase === "standby");
  const machine = view.machines.find(m => m.id === chosen)?.id ?? standby?.machine ?? view.machines[0]!.id;
  return <div className="actions">
    {standby && <span role="status">{view.machines.find(m => m.id === standby.machine)?.name} is standing by.</span>}
    <select className="btn small" aria-label="Machine to take over" disabled={busy} value={machine} onChange={e => choose(e.target.value)}>
      {view.machines.map(m => <option value={m.id} key={m.id}>{m.name}</option>)}
    </select>
    {standby ? <button className="btn small" disabled={busy} onClick={() => run("cancel", { id: standby.id })}>Stop standing by</button>
      : <button className="btn small" disabled={busy} onClick={() => run("standby", { id, machine })}>Let another machine take over</button>}
    <button className="btn small" disabled={busy} onClick={() => run("move", { id, machine })}>Go on on another machine</button>
  </div>;
}

function Load({ h, disk }: { h: Health; disk?: boolean }) {
  return <p>{h.cpus} processors. {h.cpu === null ? "Load unknown" : Math.round(h.cpu * 100) + "% load"}. {gb(h.free)} free memory.{disk && " " + gb(h.disk) + " free disk space."}</p>;
}

export function Machines(props: Props) {
  const view = useMachines(props.say, true);
  return <div className="view hub-page"><h2>Machines</h2>{view ? <MachineList {...props} view={view} /> : <p role="status">Waiting for the list of machines. X-RAY checks again in 30 seconds.</p>}</div>;
}

export function MachineList({ view, ...props }: Props & { view: MachinesView }) {
  const { here, builds, machines, found } = view, [works, setWorks] = useState<Record<string, boolean>>({});
  // each card by itself: while the work of one build comes back, another can be stopped
  const run = (action: Action, input?: { id?: string; [more: string]: unknown }, done?: () => void) => { const key = input?.id ?? action; return machineAction(props, (on) => setWorks((w) => ({ ...w, [key]: on })), action, input, done); };
  const button = (label: string, action: Action, id?: string, extra?: object) =>
    <button type="button" className="btn small" onClick={() => run(action, { id, ...extra })}>{label}</button>;
  const mode = (value: MachineMode, id?: string) => <label>Use for new builds <select className="btn small" value={value} onChange={e => run(id ? "change" : "here", { id, mode: e.target.value })}>
    {Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select></label>;
  return <div className="machines">
    <fieldset className="card" disabled={works.here || works.balance} aria-label="This computer">
      <h3>This computer</h3><Load h={here.health} />
      {here.laptop && <p>{here.lid === "sleeps" ? "Closing the lid puts it to sleep, and builds here wait until you open it again." : here.lid === "nothing" ? "Closing the lid keeps builds running." : "Check what happens when you close the lid."} {button("Open lid settings", "lid")}</p>}
      {mode(here.mode)}
      <div className="auto-row small"><button type="button" className="switch" role="switch" aria-checked={view.balance} aria-label="Send new builds to the machine with the most room" onClick={() => run("balance", { on: !view.balance })}><i /></button><span>Send new builds to the machine with the most room</span></div>
    </fieldset>
    {!machines.length && <p>Add another machine to keep building while this computer sleeps.</p>}
    {machines.map(({ id, name, target, port, health: h, state, note, stays, ports, mode: setting }) =>
      <fieldset className="card" disabled={works[id]} key={id} aria-label={name}>
        <h3>{name}</h3><div className="muted">{target}{port && ":" + port}</div>
        <div role="status">{state === "away" && note ? note : { new: "Not checked yet.", checking: "Checking...", ready: "Ready.", away: "It does not answer." }[state] + (state === "ready" && note ? " " + note : "")}</div>
        <div className="actions">{button("Check", "check", id)}{button("Set up", "setup", id)}{button("Remove", "remove", id)}</div>
        {h && <>
          <Load h={h} disk />
          <div>AI apps installed: {apps.filter(t => h.tools.includes(t)).map(t => names[t]).join(", ") || "None"}</div>
          <div className="actions">
            {(["git", "tmux", ...apps] as Tool[]).filter(t => !h.tools.includes(t) || h.out.includes(t)).map(t => <span key={t}>
              {h.out.includes(t) ? button("Sign in to " + names[t], "signin", id, { tool: t }) : t === "agy" ? "Antigravity is missing. Install it on that machine." : button("Install " + names[t], "install", id, { tool: t })}
            </span>)}
          </div>
        </>}
        <div className="actions">{mode(setting, id)}<label><input type="checkbox" checked={stays} onChange={e => run("change", { id, stays: e.target.checked })} /> It is always on</label></div>
        <form className="actions" onSubmit={e => { e.preventDefault(); void run("forward", { id, port: new FormData(e.currentTarget).get("port") }); }}>
          <label>Port <input name="port" type="number" min="1" max="65535" required /></label><button className="btn small">Open port here</button>
        </form>
        {ports.map(p => <div key={p.there}>Port {p.there} opens here at localhost:{p.here} {button("Close port", "unforward", id, { port: p.there })}</div>)}
      </fieldset>)}
    <form onSubmit={e => { e.preventDefault(); const form = e.currentTarget; void run("add", { ...Object.fromEntries(new FormData(form)) }, () => form.reset()); }}>
      <fieldset className="card" disabled={works.add} aria-label="Add a machine">
        <h3>Add a machine</h3>
        <p>Use a computer at home or one you rent. It needs Linux or macOS and must be reachable over ssh. X-RAY rents nothing and has no servers of its own.</p>
        {!view.ssh && <p role="alert">Install ssh on this computer first.</p>}
        <div className="actions">
          <label>Address <input required name="target" placeholder="user@host" list="ssh-hosts" /></label>
          <datalist id="ssh-hosts">{found.map(host => <option key={host} value={host} />)}</datalist>
          <label>Name (optional) <input name="name" maxLength={40} /></label>
          <label>Port (optional) <input name="port" type="number" min="1" max="65535" /></label>
          <button className="btn small primary">Add machine</button>
        </div>
      </fieldset>
    </form>
    {!!builds.length && <h2 className="machines-builds">Builds on machines</h2>}
    {builds.map(({ id, machine, title, folder, goal, phase, progress: p, branch }) =>
      <fieldset className="card" disabled={works[id]} key={id} aria-label={title}>
        <h3>{title} on {machines.find(m => m.id === machine)?.name}</h3><div className="muted">{folder}</div><p>{goal}</p>
        <div role="status">{phases[phase]}{p && <>. {p.goals.filter(g => g.state === "done").length} of {p.goals.length} goals done. {p.now}</>}</div>
        {branch && <div>The work is on branch {branch}.</div>}
        {phase === "running" && <form className="actions" onSubmit={e => { e.preventDefault(); const form = e.currentTarget; void run("add-wish", { id, text: new FormData(form).get("text") }, () => form.reset()); }}>
          <input aria-label="What to add" name="text" required maxLength={2000} /><button className="btn small">Add something</button>
        </form>}
        <div className="actions">
          {phase !== "cancelled" && button("Open terminal", "attach", id)}
          {phase === "standby" ? button("Stop standing by", "cancel", id) : <>
            {phase === "running" && button("Stop", "stop", id)}
            {button("Bring the work back", "bring", id)}{button("Go on here", "back", id)}
            </>}
          {(phase !== "running" && phase !== "standby" || machines.find(m => m.id === machine)?.state === "away") && button("Remove from the list", "forget", id)}
        </div>
      </fieldset>)}
  </div>;
}
