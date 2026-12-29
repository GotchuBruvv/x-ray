import { useEffect, useState } from "react";
import type { UsageReport } from "@xray/engine";
import { api, type RunningAgent } from "../lib/api";
import { ProviderIcon } from "./Icon";
import { LimitBars, useLimits } from "./LimitBars";
import { seatName } from "../../../../packages/engine/src/team";
import { seatOf } from "../../../../packages/engine/src/seat";
import { seats, useTitles } from "../lib/profiles";
import { AddAi } from "./AddAi";
import { act, size } from "../lib/process";
import { modelBrand } from "../lib/logos";

const NAME: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", "gemini-cli": "Gemini CLI", opencode: "OpenCode", cursor: "Cursor", ollama: "Ollama", lmstudio: "LM Studio", copilot: "Copilot" };
export const tokens = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n);
const money = (n: number) => n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`;
const SERVICE: Record<string, string> = { deepinfra: "DeepInfra", commandcode: "Command Code", cerebras: "Cerebras", togetherai: "Together AI", "fireworks-ai": "Fireworks AI", "ollama-cloud": "Ollama Cloud", deepseek: "DeepSeek", openrouter: "OpenRouter", xai: "xAI Grok", google: "Google Gemini", moonshotai: "Moonshot Kimi", zai: "Z.AI", minimax: "MiniMax", mistral: "Mistral", groq: "Groq", "github-copilot": "GitHub Copilot", openai: "OpenAI", anthropic: "Anthropic", nvidia: "Nvidia", huggingface: "Hugging Face" };
const serviceName = (id: string) => SERVICE[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
const midnight = (days: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - days + 1); return d.getTime(); };

/** What each model has used, what is left, and what is running right now, with a way to stop it. */
export function UsagePage({ say, onTerminal }: { say: (m: string) => void; onTerminal: (id: string) => void }) {
  const [days, setDays] = useState(7);
  const [u, setU] = useState<UsageReport | null>(null), limits = useLimits();
  const [run, setRun] = useState<RunningAgent[] | null>(null);
  useEffect(() => {
    let on = true, inflight = false, failed = false;
    setU(null);
    const load = () => {
      if (inflight) return;
      inflight = true;
      void api.usage(midnight(days)).then((r) => {
        if (!on) return;
        failed = false;
        setU(r);
      }).catch(() => {
        if (on && !failed) { failed = true; say("Could not read usage."); }
      }).finally(() => { inflight = false; });
    };
    load();
    const t = setInterval(load, 5_000);
    return () => { on = false; clearInterval(t); };
  }, [days]);
  const look = () => api.runningAgents().then(setRun).catch(() => setRun([]));
  useEffect(() => { void look(); const t = setInterval(look, 4000); return () => clearInterval(t); }, []);
  const total = (m: UsageReport["models"][number]) => m.input + m.cachedInput + m.cacheWrite + m.output;
  const dates = Array.from({ length: days }, (_, i) => { const d = new Date(midnight(days)); d.setDate(d.getDate() + i); return d; });
  const key = (d: Date) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  const of = (d: Date) => (u?.days ?? []).filter((x) => x.day === key(d)).reduce((n, x) => n + x.tokens, 0);
  const top = Math.max(1, ...dates.map(of));
  /** OpenCode brings models of many services; each one is added up under its own name. */
  const by = [...(u?.models ?? []).filter((m) => m.provider === "opencode").reduce((all, m) => {
    const name = m.model.includes("/") ? serviceName(m.model.split("/")[0]) : "OpenCode Zen", s = all.get(name) ?? { name, brand: modelBrand("opencode", m.model), tokens: 0, cost: 0, models: 0 };
    s.tokens += total(m); s.cost += m.cost ?? 0; s.models++; return all.set(name, s);
  }, new Map<string, { name: string; brand: string; tokens: number; cost: number; models: number }>()).values()];
  const title = useTitles();
  /** Apps with more than one profile, each profile added up. */
  const several = seats(limits?.profiles ?? []).filter((s, _i, all) => all.some((x) => x.agent === s.agent && x.profile)).map((s) => {
    const mine = (u?.models ?? []).filter((m) => m.provider === s.agent && (m.profile ?? "") === (s.profile ?? ""));
    return { key: seatOf(s), seat: s, name: title(s), tokens: mine.reduce((n, m) => n + total(m), 0), replies: mine.reduce((n, m) => n + m.requests, 0) };
  });
  const doing = async (what: "stop" | "pause" | "resume" | "slow", a: RunningAgent) => { await act(what, a.pid, a.start, say); void look(); };
  return (
    <div className="view">
      <div className="line page-head"><h2>Usage</h2><AddAi onTerminal={onTerminal} /></div>
      <p className="lede">What your AI agents have used, from their own logs and their own answer about your plan. X-RAY reads only the numbers, and asking uses no tokens.</p>

      <h3 className="sect">Running now</h3>
      {run?.length === 0 && <p className="muted">No AI agents are running.</p>}
      {!!run?.length && <table className="data pc"><tbody>{run.map((a) => (
        <tr key={a.pid}><td><ProviderIcon provider={a.provider} size={22} /> <b>{NAME[a.provider] ?? a.provider}</b> {a.paused && <span className="badge limited">paused</span>}</td><td className="muted">since {new Date(a.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td><td className="mono">{size(a.mem)}{a.parts > 1 ? ` in ${a.parts} parts` : ""}</td>
          <td><div className="actions end"><button className="btn small" onClick={() => void doing(a.paused ? "resume" : "pause", a)}>{a.paused ? "Resume" : "Pause"}</button><button className="btn small" onClick={() => void doing("slow", a)}>Slow down</button><button className="btn small danger" onClick={() => void doing("stop", a)}>Stop</button></div></td></tr>
      ))}</tbody></table>}

      <h3 className="sect">Limits</h3>
      <LimitBars />
      {several.length > 0 && <><h3 className="sect">Profiles</h3><div className="service-use wide">{several.map((s) => <div key={s.key}><b><ProviderIcon provider={s.seat.agent} profile={s.seat.profile} size={20} /> {s.name}</b><span className="mono">{tokens(s.tokens)}</span><small className="muted">{s.replies.toLocaleString()} {s.replies === 1 ? "reply" : "replies"}, {days === 1 ? "today" : `${days} days`}</small></div>)}</div></>}
      {by.length > 0 && <><h3 className="sect">Services</h3><div className="service-use">{by.map((s) => <div key={s.name}><b><ProviderIcon provider={s.brand} size={20} /> {s.name}</b><span className="mono">{tokens(s.tokens)}</span><small className="muted">{s.models} {s.models === 1 ? "model" : "models"}{s.cost > 0 ? `, ${money(s.cost)}` : s.name === "OpenCode Zen" ? ", free" : ""}</small></div>)}</div></>}

      <div className="line"><h3 className="sect">Tokens</h3><div className="seg" role="group" aria-label="Period">{[[1, "Today"], [7, "7 days"], [30, "30 days"]].map(([d, l]) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d as number)}>{l}</button>)}</div></div>
      {!u && <p className="muted">Adding it up…</p>}
      {u && u.models.length === 0 && <p className="muted">Nothing used in this time.</p>}
      {u && u.models.length > 0 && <>
        {days > 1 && <div className="days" role="img" aria-label={`Tokens per day: ${dates.map((d) => `${key(d)} ${tokens(of(d))}`).join(", ")}`}>{dates.map((d, i) => <div key={i} title={`${d.toLocaleDateString()}: ${tokens(of(d))}`}><span>{days <= 7 ? tokens(of(d)) : ""}</span><i style={{ height: `${Math.max(1, (of(d) / top) * 100)}%` }} /><small>{days <= 7 ? d.toLocaleDateString([], { weekday: "short" }) : d.getDate()}</small></div>)}</div>}
        <table className="data pc"><thead><tr><th>Model</th><th>Total</th><th>New input</th><th>Reused input</th><th>Written</th><th>Replies</th><th>Cost</th></tr></thead>
          <tbody>{u.models.map((m) => <tr key={`${m.provider}|${m.profile ?? ""}|${m.model}`}><td><ProviderIcon provider={modelBrand(m.provider, m.model)} profile={m.profile} size={20} /> <b>{m.model}</b>{m.profile && <span className="muted"> {m.profile}</span>}</td><td className="mono">{tokens(total(m))}</td><td className="mono">{tokens(m.input + m.cacheWrite)}</td><td className="mono">{tokens(m.cachedInput)}</td><td className="mono">{tokens(m.output)}</td><td className="mono">{m.requests.toLocaleString()}</td><td className="mono">{m.cost === undefined ? "in the plan" : m.cost ? money(m.cost) : "free"}</td></tr>)}</tbody></table>
        <p className="muted">Reused input is text the model had already seen. It costs far less than new input. Antigravity keeps no token counts here.</p>
      </>}
      {u?.notes.map((n) => <p key={n} className="muted">{n}.</p>)}
    </div>
  );
}
