import { useEffect, useRef, useState } from "react";
import type { ContentAsk, ContentBot } from "@xray/engine";
import type { GNode } from "@xray/graph";
import { api } from "../lib/api";
import { BotPicture } from "./BotPicture";
import { DashIcon } from "./DashIcon";

const roles = [
  ["maker", "Video Maker", "Makes a video from your idea."],
  ["poster", "Poster", "Posts finished videos to your accounts."],
  ["checker", "Content Checker", "Checks daily goals and learns what works."],
] as const;
const prefix = "Make a film about this and store it in its folder: ";

/** "claude-opus-5-6" reads "Claude Opus 5.6" */
export const modelLabel = (id: string) => id.replace(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/, (_, name: string, a: string, b?: string) => `Claude ${name[0].toUpperCase()}${name.slice(1)} ${a}${b ? `.${b}` : ""}`);

function status(bot: ContentBot) {
  if (bot.working) return "Working now";
  if (bot.on === false) return "Daily work is off";
  const next = new Date(bot.next);
  if (!Number.isFinite(next.getTime())) return "Waits for you";
  const date = next.toDateString() === new Date().toDateString() ? "today" : next.toLocaleDateString();
  return "Next: " + date + ", " + next.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** The bot as it looks everywhere else in X-RAY; before it exists, the picture of its job. */
function Face({ bot, role }: { bot?: ContentBot; role: ContentBot["role"] }) {
  return <span className={`pub-face role-${role}`} data-busy={bot?.working || undefined}>{bot?.look ? <><BotPicture node={{ look: bot.look, provider: null } as GNode} size={48} /><i><DashIcon name={role} size={16} /></i></> : <DashIcon name={role} size={30} />}</span>;
}

export function Agents({ folder, say }: { folder: string; say: (message: string) => void }) {
  const [team, setTeam] = useState<ContentBot[] | null>(null);
  const [wish, setWish] = useState(""), [sent, setSent] = useState(false), [busy, setBusy] = useState(false);
  const revision = useRef(0);
  useEffect(() => {
    if (busy) return;
    let active = true, loading = false;
    const version = revision.current;
    async function refresh() {
      if (loading || !active) return;
      loading = true;
      try {
        const bots = await api.contentTeam(folder, { what: "state" });
        if (active && version === revision.current) setTeam(bots);
      } catch (error) {
        if (active && String(error).includes("part of the X-RAY app")) {
          setTeam(null);
          active = false;
        }
      } finally { loading = false; }
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [folder, busy]);

  const report = (error: unknown) => say(error instanceof Error ? error.message : String(error));
  async function act(ask: ContentAsk) {
    revision.current++;
    setBusy(true);
    try {
      setTeam(await api.contentTeam(folder, ask));
      if (ask.what === "say") { setWish(""); setSent(true); }
    } catch (error) { report(error); }
    finally { setBusy(false); }
  }
  if (!team) return null;
  const existing = team.filter(bot => bot.id);
  if (!existing.length) return <section className="pub-setup">
    <h3 className="pub-head"><DashIcon name="agents" size={18} />The three agents</h3>
    {roles.map(([role, name, description]) => <p key={role} className="pub-role"><Face role={role} /><span><b>{name}</b> {description}</span></p>)}
    <p>They post in your name on the accounts that you are signed in to, every day, without asking each time. You can switch that off here.</p>
    <button className="btn" disabled={busy} onClick={() => act({ what: "make" })}>Set up the three agents</button>
  </section>;

  const daily = existing.some(bot => bot.on);
  const send = () => {
    if (!busy && wish.trim()) void act({ what: "say", role: "maker", text: prefix + wish.trim() });
  };
  return <section>
    <div className="line"><h3 className="pub-head"><DashIcon name="agents" size={18} />The three agents</h3>
      <button className="btn small" aria-pressed={daily} disabled={busy} onClick={() => act({ what: daily ? "off" : "on" })}><DashIcon name="power" />Daily work {daily ? "on" : "off"}</button>
    </div>
    <div className="pub-team">{roles.map(([role, name, description]) => {
      const bot = existing.find(b => b.role === role);
      return <section key={role}>
        <div className="pub-agent"><Face bot={bot} role={role} /><div><b>{name}</b><small className="muted">{description}</small></div></div>
        {bot ? <>
          <div className="pub-status" data-busy={bot.working || undefined} data-off={bot.on === false || undefined}><DashIcon name={bot.working ? "play" : bot.on === false ? "skipped" : bot.next ? "scheduled" : "chat"} />{status(bot)}</div><small className="muted">{modelLabel(bot.model)}</small>
          <div className="pub-actions">
            <button className="btn small" onClick={() => void api.hostPage(`chat:${bot.id}`).catch(report)}><DashIcon name="chat" />Open chat</button>
            {role !== "maker" && <button className="btn small" disabled={busy || bot.working} onClick={() => act({ what: "run", role })}><DashIcon name="play" />Run now</button>}
          </div>
        </> : <><div>Not there</div><button className="btn small" disabled={busy} onClick={() => act({ what: "make" })}>Bring back</button></>}
      </section>;
    })}</div>
    {existing.some(b => b.role === "maker") && <div className="pub-actions pub-wish">
      <textarea rows={2} maxLength={8000 - prefix.length} aria-label="What should the next video be about?" placeholder="What should the next video be about?"
        value={wish} disabled={busy} onChange={e => { setWish(e.target.value); setSent(false); }}
        onKeyDown={e => { if (e.ctrlKey && e.key === "Enter") { e.preventDefault(); send(); } }} />
      <button className="btn" disabled={busy || !wish.trim()} onClick={send}><DashIcon name="sparkle" />Make it</button>
      <small role="status">{sent && "Sent to Video Maker."}</small>
    </div>}
  </section>;
}
