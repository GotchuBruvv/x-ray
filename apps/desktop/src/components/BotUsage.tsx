import { useEffect, useState } from "react";
import type { BotUsage as Usage } from "../../electron/embed";
import { api, hasBridge } from "../lib/api";
import { ProviderIcon } from "./Icon";
import { tokens } from "./UsagePage";
import "./botUsage.css";

const APPS = [["claude", "Claude", "claude-code"], ["codex", "Codex", "codex"], ["opencode", "OpenCode", "opencode"], ["antigravity", "Antigravity", "antigravity"]] as const;
const DAYS = [[1, "Today"], [7, "7 days"], [30, "30 days"]] as const;
const money = (n: number) => n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`;

/** What the bots of the Agents map used: all of them together, or one. Work that was done outside of the bots is on the Usage page. */
export function BotUsage() {
  const [days, setDays] = useState<1 | 7 | 30>(7), [bot, setBot] = useState<string | null>(null), [last, setLast] = useState<{ of: string; usage: Usage } | null>(null), [open, show] = useState(false), [error, fail] = useState("");
  // the numbers belong to what is chosen now, or are not shown
  const of = `${days} ${bot ?? ""}`, u = last?.of === of ? last.usage : null, bots = last?.usage.bots;
  useEffect(() => {
    if (!hasBridge) return;
    let here = true, busy = false;
    const load = () => {
      if (busy || document.hidden) return;
      busy = true;
      void api.botUsage(days, bot).then((next) => { if (here) { setLast({ of, usage: next }); fail(""); } }, () => {
        if (!here) return;
        if (!bot) return fail("The numbers could not be read.");
        // deleted meanwhile, or only a bad moment?
        return api.botUsage(days, null).then((all) => { if (!here) return; if (all.bots.some((b) => b.id === bot && !b.gone)) fail("The numbers of this agent could not be read."); else setBot(null); }, () => { if (here) fail("The numbers could not be read."); });
      }).finally(() => { busy = false; });
    };
    load();
    const timer = setInterval(load, 10_000);
    return () => { here = false; clearInterval(timer); };
  }, [days, bot]);
  if (!hasBridge) return null;
  const used = (id: string) => u?.providers.find((p) => p.provider === id), rest = u?.providers.filter((p) => !APPS.some(([id]) => id === p.provider)) ?? [];
  const cells = [...APPS.map(([id, name, icon]) => ({ id, name, icon: icon as string, p: used(id) })), ...rest.map((p) => ({ id: p.provider, name: p.provider, icon: p.provider, p }))];
  const top = Math.max(1, ...(bots ?? []).map((b) => b.tokens)), who = bots?.find((b) => b.id === bot)?.name;
  return <section className="bot-usage" aria-label="Token usage of the agents">
    <div className="bot-usage-head">
      <div><small>{who ?? "All agents"}</small><b className="mono">{u ? tokens(u.total) : "..."}</b><small>tokens{u?.cost ? `, about ${money(u.cost)}` : ""}</small></div>
      <ul>{cells.map(({ id, name, icon, p }) => <li key={id} data-none={!p?.tokens || undefined} title={p ? `${tokens(p.input)} new, ${tokens(p.cachedInput)} reused, ${tokens(p.output)} written` : "Nothing used"}>
        <ProviderIcon provider={icon} size={18} /><span>{name}</span><b className="mono">{tokens(p?.tokens ?? 0)}</b><i style={{ width: `${u?.total ? (p?.tokens ?? 0) / u.total * 100 : 0}%` }} /></li>)}</ul>
      <div className="bot-usage-pick"><div className="seg" role="group" aria-label="Period">{DAYS.map(([n, name]) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>{name}</button>)}</div>
        <button type="button" className="btn small" aria-expanded={open} onClick={() => show(!open)}>{open ? "Close" : "By agent"}</button></div>
    </div>
    {error && <p className="muted" role="alert">{error}</p>}
    {open && bots && <div className="bot-usage-more">
      <div role="group" aria-label="Agents"><button type="button" aria-pressed={bot === null} onClick={() => setBot(null)}><span>All agents</span></button>
        {[...bots].sort((a, b) => b.tokens - a.tokens).map((b) => <button key={b.id} type="button" aria-pressed={bot === b.id} disabled={b.gone} title={b.gone ? "Deleted. Its tokens still count in the total." : undefined} onClick={() => setBot(b.id)}><span>{b.name}</span><b className="mono">{tokens(b.tokens)}</b><i style={{ width: `${b.tokens / top * 100}%` }} /></button>)}</div>
      <div><h4>Models{who ? ` of ${who}` : ""}</h4>{!u ? null : u.models.length === 0 ? <p className="muted">Nothing used in this time.</p> : <table className="data pc"><tbody>{u.models.map((m) => <tr key={m.provider + m.model}><td><ProviderIcon provider={m.provider === "claude" ? "claude-code" : m.provider} size={18} /> {m.model || "Unknown model"}</td><td className="mono">{tokens(m.tokens)}</td></tr>)}</tbody></table>}</div>
    </div>}
  </section>;
}
