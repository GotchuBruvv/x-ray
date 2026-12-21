import { useEffect, useState } from "react";
import type { Builder } from "@xray/engine";
import { api, hasBridge, type Limits } from "../lib/api";
import { ProviderIcon } from "./Icon";

const NAME: Record<Builder, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity" };
const again = (t: number) => t ? `Starts again ${new Date(t).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : "";

/** Live limits: asks for them while it is on screen, so they are checked once a minute. */
export function useLimits(): Limits | null {
  const [l, setL] = useState<Limits | null>(null);
  useEffect(() => {
    if (!hasBridge) return;
    const off = api.onLimits(setL), ask = () => void api.limits().then(setL);
    ask();
    const t = setInterval(ask, 30_000);
    return () => { off(); clearInterval(t); };
  }, []);
  return l;
}

export function LimitBars({ agents, small = false }: { agents?: Builder[]; small?: boolean }) {
  const l = useLimits(), [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  if (!l) return null;
  const who = agents ?? (["claude-code", "codex", "antigravity"] as Builder[]), age = Math.round((Date.now() - l.at) / 1000);
  return (
    <div className={"limits" + (small ? " small" : "")}>
      <div className="limit-rows">{who.map((a) => {
        const mine = l.list.filter((x) => x.agent === a);
        return <div key={a} className="limit"><div className="limit-name"><ProviderIcon provider={a} size={18} /><b>{NAME[a]}</b></div>
          {mine.map((x) => { const old = x.resetsAt > 0 && x.resetsAt < Date.now(); return <div key={x.name} className="limit-line" title={old ? "" : again(x.resetsAt)}><span>{x.name}</span><div className="bar" role="img" aria-label={`${NAME[a]}, ${x.name}: ${old ? "started again" : `${Math.round(x.used)}% used`}`}><i style={{ width: `${old ? 0 : Math.min(100, x.used)}%` }} data-high={(!old && x.used >= 90) || undefined} /></div><b>{old ? "new" : `${Math.round(x.used)}%`}</b>{!small && <small>{old ? "Started again. The next use shows the new number." : again(x.resetsAt)}</small>}</div>; })}
          {!mine.length && <span className="muted">{l.checking && !l.at ? "Asking…" : "No answer. It may not be installed or signed in."}</span>}</div>;
      })}</div>
      <p className="muted" role="status">{l.checking ? "Checking now…" : `Checked ${age < 5 ? "just now" : age < 90 ? `${age} seconds ago` : `${Math.round(age / 60)} minutes ago`}. Checked every minute.`}</p>
    </div>
  );
}
