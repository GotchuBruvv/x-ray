import { useLayoutEffect, useRef, useState } from "react";
import type { GraphState, LaidNode } from "@xray/graph";
import { api } from "../lib/api";
import { FileActions, nodePath } from "./FileActions";

interface Props {
  at: { x: number; y: number }; node: LaidNode; state: GraphState; demo: boolean;
  agents: string[]; hiddenAgents: Set<string>; setHiddenAgents: (s: Set<string>) => void;
  onExpand: (id: string) => void; close: () => void;
}

/** What you can do with the thing you just clicked on the map. Its facts are in the details panel. */
export function NodeMenu({ at, node, state, demo, agents, hiddenAgents, setHiddenAgents, onExpand, close }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x + 14, top: at.y + 14 });
  useLayoutEffect(() => {
    const place = () => {
      const m = ref.current!, w = m.parentElement!;
      setPos({ left: Math.max(8, Math.min(at.x + 14, w.clientWidth - m.offsetWidth - 8)), top: Math.max(8, Math.min(at.y + 14, w.clientHeight - m.offsetHeight - 8)) });
    };
    place();
    const ro = new ResizeObserver(place); // "View changes" appears a moment later
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, [at.x, at.y]);

  const path = nodePath(state, node.id);
  const url = String(node.meta?.url ?? "");
  const alone = hiddenAgents.size > 0;
  return (
    <div ref={ref} className="node-menu" style={pos} role="group" aria-label={node.label} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
      <b>{node.label}</b>
      {path && <FileActions path={path} folder={node.id.startsWith("dir:")} demo={demo} />}
      <div className="actions">
        {/^(dir|procs|results|many):/.test(node.id) && <button className="btn small" onClick={() => { onExpand(node.id); close(); }}>Unfold</button>}
        {node.type === "web" && /^https:\/\//.test(url) && <button className="btn small" onClick={() => void api.openExternal(url)}>Open in browser</button>}
        {node.type === "agent" && <button className="btn small" onClick={() => { setHiddenAgents(alone ? new Set() : new Set(agents.filter((x) => x !== node.id))); close(); }}>{alone ? "Show all agents" : "Show only this agent"}</button>}
      </div>
    </div>
  );
}
