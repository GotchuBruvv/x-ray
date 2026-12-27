import { useEffect, useState } from "react";
import { seatName } from "../../../../packages/engine/src/team";
import { seatOf } from "../../../../packages/engine/src/seat";
import { seats, useTitles } from "../lib/profiles";
import { api, hasBridge, type Limits } from "../lib/api";
import { ProviderIcon } from "./Icon";

const again = (t: number) => t ? `Starts again ${new Date(t).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : "";

/** The last answer, so that a page shows it at once when it is opened again. */
let latest: Limits | null = null;
const length = (name: string) => /hour/i.test(name) ? 0 : /day/i.test(name) ? 1 : /week/i.test(name) ? 2 : 3;

/** Live limits: asks every 5 seconds while it is on screen. */
export function useLimits(): Limits | null {
  const [l, setL] = useState<Limits | null>(latest);
  useEffect(() => {
    if (!hasBridge) return;
    const take = (next: Limits) => { latest = next; setL(next); };
    const off = api.onLimits(take), ask = () => void api.limits().then(take).catch(() => {});
    ask();
    const t = setInterval(ask, 5_000);
    return () => { off(); clearInterval(t); };
  }, []);
  return l;
}

export function LimitBars({ small = false }: { small?: boolean }) {
  const l = useLimits(), [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  const titleOf = useTitles();
  if (!l) return null;
  const age = Math.round((Date.now() - l.at) / 1000);
  return (
    <div className={"limits" + (small ? " small" : "")}>
      <div className="limit-rows">{seats(l.profiles ?? []).map((s) => {
        const a = s.agent, title = titleOf(s), mine = l.list.filter((x) => seatOf(x) === seatOf(s)).sort((x, y) => length(x.name) - length(y.name));
        return <div key={seatOf(s)} className="limit"><div className="limit-name"><ProviderIcon provider={a} profile={s.profile} size={18} /><b>{title}</b></div>
          {mine.map((x) => { const old = x.resetsAt > 0 && x.resetsAt < Date.now(); return <div key={x.name} className="limit-line" title={old ? "" : again(x.resetsAt)}><span>{x.name}</span><div className="bar" role="img" aria-label={`${title}, ${x.name}: ${old ? "started again" : `${Math.round(x.used)}% used`}`}><i style={{ width: `${old ? 0 : Math.min(100, x.used)}%` }} data-high={(!old && x.used >= 90) || undefined} /></div><b>{old ? "new" : `${Math.round(x.used)}%`}</b>{!small && <small>{old ? "Started again. The next use shows the new number." : again(x.resetsAt)}</small>}</div>; })}
          {!mine.length && <span className="muted">{a === "opencode" ? "Free models and your own keys. There is no plan limit to show." : <>{l.checking && !l.at ? "Asking..." : s.profile ? a === "codex" ? "Nothing yet. Codex tells its limits when it is used." : "No answer. This profile may not be signed in." : "No answer. It may not be installed or signed in."}</>}</span>}</div>;
      })}</div>
      <p className="muted" role="status">{l.checking && !l.at ? "Checking now..." : `Checked ${age < 5 ? "just now" : age < 90 ? `${age} seconds ago` : `${Math.round(age / 60)} minutes ago`}. Checked every 5 seconds.`}</p>
    </div>
  );
}
