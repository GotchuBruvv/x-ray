import { BotPicture } from "./BotPicture";
import { useEffect, useRef, useState } from "react";
import type { GNode, NodeType } from "@xray/graph";
import { agentColor } from "../lib/colors";
import { ProviderIcon } from "./Icon";

const KINDS: [NodeType, string][] = [["process", "Programs"], ["tool", "Tools"], ["file", "Files"], ["host", "Connections"], ["web", "Searches and pages"], ["artifact", "Plans"], ["repo", "Repositories"]];
export type Certainty = "" | "exact" | "probable" | "ambiguous";
const SURE: [Certainty, string][] = [["", "Any"], ["ambiguous", "Low"], ["probable", "Likely"], ["exact", "Exact"]];
const flip = <T,>(set: Set<T>, x: T) => { const s = new Set(set); if (!s.delete(x)) s.add(x); return s; };

interface Props {
  agents: GNode[]; projects: string[];
  hiddenAgents: Set<string>; setHiddenAgents: (s: Set<string>) => void;
  hiddenTypes: Set<NodeType>; setHiddenTypes: (s: Set<NodeType>) => void;
  sure: Certainty; setSure: (c: Certainty) => void;
  project: string; setProject: (p: string) => void;
}

/** One button for everything that hides things from the map. */
export function MapFilter(p: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const on = p.hiddenAgents.size + p.hiddenTypes.size + (p.sure ? 1 : 0) + (p.project ? 1 : 0);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const check = (key: string, label: React.ReactNode, shown: boolean, toggle: () => void) => (
    <label key={key} className="filter-row"><input type="checkbox" className="sr-only" checked={shown} onChange={toggle} />{label}<span className={"check " + (shown ? "on" : "")} aria-hidden="true" /></label>
  );
  const name = (a: GNode) => a.type === "unattributed" ? "Unknown" : a.sessionId && !/^(os|browser|bot):/.test(a.sessionId) ? `${a.label} · ${a.sessionId.slice(0, 6)}` : a.label;
  return (
    <div ref={root} className="filter" onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); root.current?.querySelector("button")?.focus(); } }}>
      <button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>Filter{on ? ` · ${on}` : ""}</button>
      {open && (
        <div className="filter-panel" role="group" aria-label="Filter the map">
          {p.agents.length > 0 && <h4>Agents</h4>}
          {p.agents.map((a) => check(a.id, <>{a.look ? <BotPicture node={a} size={20} /> : <ProviderIcon provider={a.provider} color={agentColor(a.id, a.provider)} size={20} />}<span className="grow">{name(a)}</span></>, !p.hiddenAgents.has(a.id), () => p.setHiddenAgents(flip(p.hiddenAgents, a.id))))}
          <h4>Show</h4>
          {KINDS.map(([t, l]) => check(t, <span className="grow">{l}</span>, !p.hiddenTypes.has(t), () => p.setHiddenTypes(flip(p.hiddenTypes, t))))}
          <h4>How sure X-RAY is</h4>
          <div className="seg" role="group" aria-label="How sure X-RAY must be">{SURE.map(([c, l]) => <button key={l} aria-pressed={p.sure === c} onClick={() => p.setSure(c)}>{l}</button>)}</div>
          {p.projects.length > 1 && <><h4>Project</h4><div className="seg wrap" role="group" aria-label="Project">{["", ...p.projects].map((x) => <button key={x || "all"} aria-pressed={p.project === x} onClick={() => p.setProject(x)}>{x || "All"}</button>)}</div></>}
          <button className="btn small" disabled={!on} onClick={() => { p.setHiddenAgents(new Set()); p.setHiddenTypes(new Set()); p.setSure(""); p.setProject(""); }}>Show everything</button>
        </div>
      )}
    </div>
  );
}
