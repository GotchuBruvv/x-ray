import { useEffect, useState } from "react";
import { ProviderIcon } from "./Icon";
import "./setupScenes.css";

/** Seconds since the scene began, again and again. Whoever wants no motion sees one finished moment instead. */
function useScene(length: number, still: number) {
  const [t, set] = useState(0);
  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    const begin = () => {
      window.clearInterval(timer);
      if (calm.matches || document.documentElement.dataset.motion === "reduced") { set(still); return; }
      const from = performance.now();
      set(0);
      timer = window.setInterval(() => { if (!document.hidden) set(Math.floor((((performance.now() - from) / 1000) % length) * 10) / 10); }, 100);
    };
    begin();
    calm.addEventListener("change", begin);
    return () => { window.clearInterval(timer); calm.removeEventListener("change", begin); };
  }, [length, still]);
  return t;
}
const typed = (text: string, t: number, from: number, seconds: number) => text.slice(0, Math.max(0, Math.round(((t - from) / seconds) * text.length)));
const on = (yes: boolean) => yes || undefined;

const BOT = ["..####..", ".######.", ".#o##o#.", "########", ".######.", "..#..#.."];
function Bot({ color, busy, size = 48 }: { color: string; busy?: boolean; size?: number }) {
  return <svg className="scene-bot" data-busy={on(!!busy)} width={size} height={size * .75} viewBox="0 0 8 6" shapeRendering="crispEdges">
    {BOT.flatMap((row, y) => [...row].map((c, x) => c !== "." && <rect key={`${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill={c === "o" ? "#050505" : color} />))}
  </svg>;
}

function Says({ items, now }: { items: [string, string][]; now: number }) {
  return <ol className="scene-says">{items.map(([title, text], i) => <li key={title} data-now={on(i === now)}><b>{title}</b><span>{text}</span></li>)}</ol>;
}

/* ---- Build: several AIs, one after the other, without the person */
const WISH = "Add dark mode to the shop";
const WORK: [id: string, name: string, job: string, from: number, to: number][] = [
  ["claude-code", "Claude Code", "Plans it", 2.4, 3.8],
  ["codex", "Codex", "Writes the code", 3.8, 6],
  ["antigravity", "Antigravity", "Goes on writing", 6, 7.6],
  ["opencode", "OpenCode", "Tests and reviews", 7.6, 9.2],
];
export function BuildScene() {
  const t = useScene(11.5, 10.5), limit = t >= 6;
  return <figure className="scene" aria-label="Example: four AI apps build one request together and pass the work on.">
    <div className="scene-stage scene-build" aria-hidden="true">
      <div className="scene-ask"><small>You say</small><p>{typed(WISH, t, 0.2, 1.6)}<i data-on={on(t < 1.9)} /></p><span data-on={on(t > 9.3)}>Done</span></div>
      <ul>{WORK.map(([id, name, job, from, to]) => {
        const part = id === "codex" ? .6 : 1, at = Math.min(1, Math.max(0, (t - from) / (to - from))) * part;
        return <li key={id} data-state={t < from ? "waits" : t < to ? "works" : "done"}><ProviderIcon provider={id} size={26} /><div><b>{name}</b><small>{id === "codex" && limit ? "Reached its limit, passes it on" : job}</small></div><div className="scene-bar"><i style={{ width: `${at * 100}%` }} data-limit={on(id === "codex" && limit)} /></div></li>;
      })}</ul>
    </div>
    <Says now={t < 2.4 ? 0 : t < 6 ? 1 : 2} items={[["Say it once", "One sentence, in your words."], ["They share the work", "You choose who leads, and with which model."], ["It goes on by itself", "At a limit, the next AI takes over."]]} />
  </figure>;
}

/* ---- Agents: bots that work together */
const ERRAND = "Find three hotels in Rome and mail them to Sam";
const TEAM: [color: string, name: string, job: string, from: number][] = [["#3b82f6", "Scout", "Searches the web", 2.6], ["#f5b942", "Writer", "Writes the mail", 4.6], ["#22c55e", "Postie", "Sends it from Work", 6.4]];
export function AgentsScene() {
  const t = useScene(10, 9);
  return <figure className="scene" aria-label="Example: three bots do an errand together.">
    <div className="scene-stage scene-agents" aria-hidden="true">
      <div className="scene-ask"><small>You say</small><p>{typed(ERRAND, t, 0.2, 2)}<i data-on={on(t < 2.4)} /></p><span data-on={on(t > 8)}>Sent</span></div>
      <ul>{TEAM.map(([color, name, job, from], i) => <li key={name} data-state={t < from ? "waits" : t < from + 1.8 ? "works" : "done"}>
        {i > 0 && <i className="scene-pass" data-on={on(t >= from)} />}<Bot color={color} busy={t >= from && t < from + 1.8} /><b>{name}</b><small>{job}</small></li>)}</ul>
    </div>
    <Says now={t < 2.6 ? 0 : t < 6.4 ? 1 : 2} items={[["Make a team", "From one prompt, or one bot at a time."], ["They help each other", "Each has its own job and model."], ["From the right account", "Work, home, or any other profile."]]} />
  </figure>;
}

/* ---- OpenDive: the computer, used for the person */
const PC = "open Calculator then press 7", KEYS = ["7", "8", "9", "4", "5", "6", "1", "2", "3"];
export function DiveScene() {
  const t = useScene(8, 7), open = t > 3.4, hit = t > 4.7;
  return <figure className="scene" aria-label="Example: OpenDive opens the calculator and presses a key.">
    <div className="scene-stage scene-dive" aria-hidden="true">
      <div className="scene-island" data-wide={on(t > 0.3)}>{t < 2.8 ? <p>{typed(PC, t, 0.5, 1.8) || "What should I do?"}</p> : <p><i data-done={on(open)} />Open Calculator <i data-done={on(hit)} data-wait={on(!open)} />Press 7</p>}</div>
      <div className="scene-calc" data-in={on(open)}><strong>{hit ? 7 : 0}</strong><div>{KEYS.map((k) => <span key={k} data-hit={on(k === "7" && t > 4.6 && t < 5.2)}>{k}</span>)}</div></div>
      <svg className="scene-cursor" data-at={open ? "key" : "rest"} width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l7 19 3-8 8-3z" fill="#fff" stroke="#050505" strokeWidth="1.500" /></svg>
    </div>
    <Says now={t < 2.8 ? 0 : t < 6 ? 1 : 2} items={[["Say it in the island", "Ctrl+Alt+Space, at the top of your screen."], ["It clicks and types", "In your own programs, on this computer."], ["You keep control", "It asks before it sends, buys or deletes. A click of yours or Esc twice stops it."]]} />
  </figure>;
}

/* ---- Phone: what it steers here, and what may be switched off */
const MAY = ["Remote desktop", "My bots", "Start builds", "Control builds"];
const CODE = "1110111100010101101010111010100101110110111010110".split("");
export function PhoneScene() {
  const t = useScene(15, 5), part = Math.min(4, Math.floor(t / 3)), at = t - part * 3, did = at > 1.4;
  const pc = [
    <div className="scene-code" key="code">{CODE.map((c, i) => <i key={i} data-on={on(c === "1")} />)}</div>,
    <div className="scene-job" key="job"><ProviderIcon provider="claude-code" size={26} /><b>{did ? "Building the shop" : "Nothing runs"}</b><div className="scene-bar"><i style={{ width: did ? `${Math.min(100, (at - 1.4) * 65)}%` : 0 }} /></div></div>,
    <div className="scene-job" key="bot"><Bot color={did ? "#a855f7" : "#3b82f6"} busy={did} size={64} /><b>Scout</b><small>{did ? "Now uses Claude Sonnet" : "Uses a free model"}</small></div>,
    <div className="scene-desk" key="desk"><div data-in={on(at > 2)} /><svg data-moved={on(did)} width="18" height="18" viewBox="0 0 24 24"><path d="M4 2l7 19 3-8 8-3z" fill="#fff" stroke="#050505" /></svg></div>,
    <ul className="scene-may" key="may">{MAY.map((m, i) => <li key={m}><span className={"check " + (i === 0 && did ? "" : "on")} />{m}</li>)}</ul>,
  ][part];
  const phone = [
    did ? <b key="ok">Connected</b> : <div className="scene-scan" key="scan" />,
    <div key="build"><small>Led by</small><span data-pick>Claude Code</span><span>Codex</span><em data-hit={on(at > 1 && at < 1.6)}>Start building</em></div>,
    <div key="bots"><small>Scout's model</small><span data-pick={on(!did)}>Free model</span><span data-pick={on(did)}>Claude Sonnet</span></div>,
    <div className="scene-pad" key="pad"><i data-moved={on(did)} /></div>,
    <div key="tabs"><span>Bots</span><span>Build</span><span data-off={on(did)}>Desktop</span></div>,
  ][part];
  return <figure className="scene" aria-label="Example: a phone connects, starts a build, sets up a bot and uses the desktop. This computer decides what it may do.">
    <div className="scene-stage scene-phone" aria-hidden="true">
      <div className="scene-pc"><div>{pc}</div><small>This computer</small></div>
      <div className="scene-link" data-on={on(part > 0 || did)} data-back={on(part === 4)}><i /><i /><i /></div>
      <div className="scene-hand"><div>{phone}</div><small>Your phone</small></div>
    </div>
    <Says now={part} items={[["Scan once", "No account."], ["Steer builds", "Start, stop and choose who leads."], ["Set up bots", "Chat, add new ones, change their model."], ["Use the desktop", "Touch, keyboard and mouse."], ["You decide", "Untick what a phone may not do."]]} />
  </figure>;
}
