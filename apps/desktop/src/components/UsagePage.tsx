import { useEffect, useState } from "react";
import type { UsageReport } from "@xray/engine";
import { api, type RunningAgent } from "../lib/api";
import { ProviderIcon } from "./Icon";
import { act, size } from "./WholePc";

const NAME: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", "gemini-cli": "Gemini CLI", opencode: "OpenCode", cursor: "Cursor", ollama: "Ollama", lmstudio: "LM Studio", copilot: "Copilot" };
export const tokens = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n);
const midnight = (days: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - days + 1); return d.getTime(); };
const until = (t: number) => new Date(t).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
const span = (min: number) => min % 10080 === 0 ? (min === 10080 ? "This week" : `${min / 10080} weeks`) : min % 1440 === 0 ? `${min / 1440} days` : `${Math.round(min / 60)} hours`;

function Meter({ label, used, note }: { label: string; used: number | null; note: string }) {
  return <div className="meter"><div><b>{label}</b><span>{used === null ? "Not known" : `${Math.round(used)}% used`}</span></div><div className="bar" role="img" aria-label={`${label}: ${used === null ? "not known" : `${Math.round(used)}% used`}`}><i style={{ width: `${Math.min(100, used ?? 0)}%` }} data-high={(used ?? 0) >= 80 || undefined} /></div><span className="muted">{note}</span></div>;
}

/** What each model has used, what is left, and what is running right now, with a way to stop it. */
export function UsagePage({ say }: { say: (m: string) => void }) {
  const [days, setDays] = useState(7);
  const [u, setU] = useState<UsageReport | null>(null);
  const [run, setRun] = useState<RunningAgent[] | null>(null);
  const [ag, setAg] = useState<{ name: string; left: number; resetsAt: number }[] | "busy" | null>(null);
  useEffect(() => { let on = true; setU(null); const load = () => api.usage(midnight(days)).then((r) => { if (on) setU(r); }).catch(() => say("Could not read usage.")); void load(); const t = setInterval(load, 30_000); return () => { on = false; clearInterval(t); }; }, [days]);
  const look = () => api.runningAgents().then(setRun).catch(() => setRun([]));
  useEffect(() => { void look(); const t = setInterval(look, 4000); return () => clearInterval(t); }, []);
  const total = (m: UsageReport["models"][number]) => m.input + m.cachedInput + m.cacheWrite + m.output;
  const dates = Array.from({ length: days }, (_, i) => { const d = new Date(midnight(days)); d.setDate(d.getDate() + i); return d; });
  const key = (d: Date) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  const of = (d: Date) => (u?.days ?? []).filter((x) => x.day === key(d)).reduce((n, x) => n + x.tokens, 0);
  const top = Math.max(1, ...dates.map(of));
  const doing = async (what: "stop" | "pause" | "resume" | "slow", a: RunningAgent) => { await act(what, a.pid, a.start, say); void look(); };
  return (
    <div className="view">
      <h2>Usage</h2>
      <p className="lede">What your AI agents have used, from the logs they keep on this computer. X-RAY reads only the numbers.</p>

      <h3 className="sect">Running now</h3>
      {run?.length === 0 && <p className="muted">No AI agents are running.</p>}
      {!!run?.length && <table className="data pc"><tbody>{run.map((a) => (
        <tr key={a.pid}><td><ProviderIcon provider={a.provider} size={22} /> <b>{NAME[a.provider] ?? a.provider}</b> {a.paused && <span className="badge limited">paused</span>}</td><td className="muted">since {new Date(a.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td><td className="mono">{size(a.mem)}{a.parts > 1 ? ` in ${a.parts} parts` : ""}</td>
          <td><div className="actions end"><button className="btn small" onClick={() => void doing(a.paused ? "resume" : "pause", a)}>{a.paused ? "Resume" : "Pause"}</button><button className="btn small" onClick={() => void doing("slow", a)}>Slow down</button><button className="btn small danger" onClick={() => void doing("stop", a)}>Stop</button></div></td></tr>
      ))}</tbody></table>}

      <h3 className="sect">Limits</h3>
      <div className="meters">
        {(u?.codexLimits ?? []).map((l) => <Meter key={l.windowMinutes} label={`Codex · ${span(l.windowMinutes)}`} used={l.resetsAt < Date.now() ? null : l.usedPercent} note={l.resetsAt < Date.now() ? "It started again since Codex last ran. Run Codex once to see it." : `Starts again ${until(l.resetsAt)}`} />)}
        {Array.isArray(ag) && ag.map((l) => <Meter key={l.name} label={`Antigravity · ${l.name}`} used={100 - l.left} note={l.resetsAt ? `Starts again ${until(l.resetsAt)}` : ""} />)}
        {!Array.isArray(ag) && <div className="meter"><div><b>Antigravity</b></div><button className="btn small" disabled={ag === "busy"} onClick={async () => { setAg("busy"); const r = await api.antigravityLimits().catch(() => []); if (!r.length) say("Antigravity did not answer."); setAg(r.length ? r : null); }}>{ag === "busy" ? "Asking…" : "Ask Antigravity"}</button><span className="muted">It checks with Google.</span></div>}
        <div className="meter"><div><b>Claude Code</b></div><span className="muted">Its limit isn’t kept on this computer. Type /usage in Claude Code to see it.</span></div>
      </div>

      <div className="line"><h3 className="sect">Tokens</h3><div className="seg" role="group" aria-label="Period">{[[1, "Today"], [7, "7 days"], [30, "30 days"]].map(([d, l]) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d as number)}>{l}</button>)}</div></div>
      {!u && <p className="muted">Adding it up…</p>}
      {u && u.models.length === 0 && <p className="muted">Nothing used in this time.</p>}
      {u && u.models.length > 0 && <>
        {days > 1 && <div className="days" role="img" aria-label={`Tokens per day: ${dates.map((d) => `${key(d)} ${tokens(of(d))}`).join(", ")}`}>{dates.map((d, i) => <div key={i} title={`${d.toLocaleDateString()}: ${tokens(of(d))}`}><span>{days <= 7 ? tokens(of(d)) : ""}</span><i style={{ height: `${Math.max(1, (of(d) / top) * 100)}%` }} /><small>{days <= 7 ? d.toLocaleDateString([], { weekday: "short" }) : d.getDate()}</small></div>)}</div>}
        <table className="data pc"><thead><tr><th>Model</th><th>Total</th><th>New input</th><th>Reused input</th><th>Written</th><th>Replies</th></tr></thead>
          <tbody>{u.models.map((m) => <tr key={m.provider + m.model}><td><ProviderIcon provider={m.provider} size={20} /> <b>{m.model}</b></td><td className="mono">{tokens(total(m))}</td><td className="mono">{tokens(m.input + m.cacheWrite)}</td><td className="mono">{tokens(m.cachedInput)}</td><td className="mono">{tokens(m.output)}</td><td className="mono">{m.requests.toLocaleString()}</td></tr>)}</tbody></table>
        <p className="muted">Reused input is text the model had already seen. It costs far less than new input. Antigravity keeps no token counts here.</p>
      </>}
      {u?.notes.map((n) => <p key={n} className="muted">{n}.</p>)}
    </div>
  );
}
