import { useEffect, useRef, useState } from "react";
import type { Service } from "@xray/engine";
import { api, type Account, type Connectors } from "../lib/api";
import { HutchSetupStep } from "./hub/HubSetupSteps";
import "./guide.css";

const labels: Record<Service, string> = { github: "GitHub", vercel: "Vercel", cloudflare: "Cloudflare", supabase: "Supabase", hostinger: "Hostinger" };
const services = Object.keys(labels) as Service[];

export function Guide({ enabled, onChange }: { enabled: boolean; onChange: (on: boolean) => void }) {
  const [agents, setAgents] = useState<Account[]>([]);
  const [agent, choose] = useState("");
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [model, setModel] = useState("");
  const [view, setView] = useState<Connectors>();
  const [order, setOrder] = useState(services);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [selected, select] = useState<Service[]>([]);
  const run = useRef(0);
  const guiding = useRef(false);
  const ready = (s: Service) => view?.profiles.some(p => p.service === s && p.signedIn);
  const missing = services.filter(s => !ready(s));

  const queue = missing.filter(s => selected.includes(s));
  async function verify(service: Service, id: number) {
    guiding.current = false;
    for (const [index, delay] of [0, 1500, 3500].entries()) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      if (id !== run.current) return;
      setStatus("Verifying " + labels[service] + " (" + (index + 1) + "/3)...");
      const data = await api.connectors(true);
      if (id !== run.current) return;
      setView(data);
      if (data.profiles.some(p => p.service === service && p.signedIn === true)) {
        select(prev => prev.filter(item => item !== service));
        return data;
      }
    }
    setError(labels[service] + " access is still unverified. Authorize it in Connectors and recheck.");
  }

  async function start(action: "check" | "plan" | "open", service?: Service) {
    const id = ++run.current;
    setError("");
    guiding.current = action !== "check";
    setStatus(action === "plan" ? "Preparing checklist…" : action === "open" ? "Finish sign-in in Hutch, then resume there." : "Checking connections…");
    let phase = action;
    try {
      if (action === "plan") {
        const next = await api.setupGuide("plan", { agent, model, services: queue });
        if (id !== run.current) return;
        setOrder([...next, ...services.filter(s => !next.includes(s))]);
        let current = view;
        for (const s of next) {
          if (current?.profiles.some(p => p.service === s && p.signedIn)) continue;
          guiding.current = true;
          phase = "open";
          setStatus("Finish " + labels[s] + " sign-in in Hutch, then resume there.");
          await api.setupGuide("open", s);
          if (id !== run.current) return;
          phase = "check";
          current = await verify(s, id);
          if (!current || id !== run.current) return;
        }
      } else {
        if (action === "open" && service) {
          await api.setupGuide("open", service);
          if (id !== run.current) return;
          phase = "check";
          await verify(service, id);
          return;
        }
        if (id !== run.current) return;
        guiding.current = false;
        setStatus("Checking connections…");
        const data = await api.connectors(true);
        if (id === run.current) setView(data);
      }
    } catch {
      if (id === run.current) setError(phase === "open" ? "Hutch could not complete the handoff. Check installation and retry." :
        phase === "plan" ? "Check your assistant sign-in or pick a service directly." : "Checks unavailable. Retry when connected.");
    } finally {
      if (id === run.current) { guiding.current = false; setStatus(""); }
    }
  }
  async function cancel() {
    const id = ++run.current;
    setStatus("Stopping...");
    if (guiding.current) await api.setupGuide("cancel").catch(() => {});
    if (id !== run.current) return;
    guiding.current = false;
    setStatus("");
  }
  useEffect(() => {
    let alive = true;
    void api.buildAgents().then(rows => {
      if (!alive) return;
      const available = rows.filter(a => a.found && a.signedIn !== false && ["claude-code", "codex"].includes(a.id));
      setAgents(available);
      choose(available[0]?.id ?? "");
    }).catch(() => {});
    void start("check");
    return () => { alive = false; ++run.current; if (guiding.current) void api.setupGuide("cancel").catch(() => {}); };
  }, []);
  useEffect(() => {
    let alive = true;
    if (agent) void api.buildModels(agent).then(rows => { if (alive) setModels(rows); }).catch(() => {});
    return () => { alive = false; };
  }, [agent]);

  return <section className="setup-guide" aria-label="Account setup">
    <div className="guide-line"><strong>Account setup</strong>
      <span className="muted">{view ? (services.length - missing.length) + " of 5 services ready" : "Optional"}</span>
    </div>
    <fieldset disabled={!!status} style={{border:0,margin:0,padding:0,minWidth:0}}><HutchSetupStep interactive on={enabled} onChange={onChange} /></fieldset>
    {agents.length ? <>
      <div className="guide-line">
        <label>Assistant<select className="btn" disabled={!!status} value={agent} onChange={e => { choose(e.target.value); setModels([]); setModel(""); }}>
          {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select></label>
        <label>Model<select className="btn" disabled={!!status} value={model} onChange={e => setModel(e.target.value)}>
          <option value="">Default model</option>
          {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
        <button className="btn primary" disabled={!!status || !enabled || !view?.browser || !queue.length} onClick={() => void start("plan")}>Start guided setup</button>
      </div>
      <small className="muted">Select services below. Your assistant orders the selected names using your model allowance. Hutch opens each in turn.</small>
    </> : <small className="muted">Manual setup available. Sign in to Claude Code or Codex and reopen setup for guided setup.</small>}
    <p className="muted">Hutch opens a separate browser. Complete passwords and codes yourself. Browser sign-in alone does not grant X-RAY access. Use Connectors to authorize any remaining services.</p>
    {order.map(s => <div className="guide-service" key={s}>
      {agents.length > 0 && !ready(s) && <input type="checkbox" aria-label={"Include " + labels[s]} disabled={!!status} checked={selected.includes(s)} onChange={e => select(e.target.checked ? [...selected, s] : selected.filter(item => item !== s))} />}
      <b>{labels[s]}</b>
      <span className="muted">{ready(s) ? "Connected" : !view ? "Unchecked" : view.profiles.some(p => p.service === s && p.signedIn === false) ? "Sign in again" : "No verified access"}</span>
      {!ready(s) && <button className="btn small" aria-label={"Open " + labels[s] + " in Hutch"} disabled={!!status || !enabled || !view?.browser} onClick={() => void start("open", s)}>Open in Hutch</button>}
    </div>)}
    <div className="guide-line">
      {status ? <button className="btn small" disabled={status === "Stopping..."} onClick={cancel}>{guiding.current ? "Cancel" : "Stop waiting"}</button> :
        <button className="btn small" onClick={() => void start("check")}>Recheck connections</button>}
      <span role="status">{status || (enabled && view && !view.browser ? "Recheck after Hutch is ready." : "")}</span>
    </div>
    {error && <div className="callout err" role="alert">{error}</div>}
  </section>;
}
