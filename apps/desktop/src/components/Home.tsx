import { useEffect, useState } from "react";
import type { EarlierSession } from "@xray/engine";
import { api, embedded, hasBridge, type AppState, type TermInfo } from "../lib/api";
import { ProviderIcon } from "./Icon";
import { LinkIcon, type LinkIconName } from "./LinkIcon";
import { DashIcon, GoalRing, SiteLogo } from "./DashIcon";
import { daily, keep, usePublishing } from "./PublishingPage";
import "./home.css";

type Place = "publishing" | "chat" | "opendive" | "accounts" | "phone" | "connectors";
interface Props {
  app: AppState | null;
  terms: TermInfo[];
  onGo: (page: Place) => void;
  onBuild: (folder?: string, termId?: string) => void;
  onFolder: () => void;
}

function Earlier({ roots, onBuild }: { roots: string[]; onBuild: (folder: string) => void }) {
  const [all, setAll] = useState<{ root: string; list: EarlierSession[] }[]>([]), key = roots.join("|");
  useEffect(() => {
    let on = true;
    void Promise.all(roots.slice(0, 8).map(async (root) => ({ root, list: await api.sessions(root).catch(() => []) }))).then((x) => {
      if (on) setAll(x.filter((r) => r.list.length).sort((a, b) => b.list[0].at - a.list[0].at).slice(0, 3));
    });
    return () => { on = false; };
  }, [key]);
  if (!all.length) return null;
  return (
    <section className="earlier">
      <h2>Carry on</h2>
      <ul>{all.map(({ root, list }) => {
        const total = list.reduce((n, s) => n + s.total, 0), done = list.reduce((n, s) => n + s.done, 0);
        return (
          <li key={root}>
            <div>
              <strong>{root.split(/[\\/]/).filter(Boolean).at(-1)}</strong>
              <span className="muted">
                {[...new Set(list.map((s) => s.agent))].map((a) => <ProviderIcon key={a} provider={a} size={18} />)} {list.length} {list.length === 1 ? "session" : "sessions"}{total ? `, ${done} of ${total} tasks done` : ""}. Last: {list[0].title}
              </span>
            </div>
            <button className="btn small" onClick={() => onBuild(root)}>Continue</button>
          </li>
        );
      })}</ul>
    </section>
  );
}

function Videos({ onGo }: Pick<Props, "onGo">) {
  const project = usePublishing().all?.find((p) => p.board.items.length > 0);
  if (!project) return null;
  const { board, goal } = project;
  const day = board.platforms.map(p => ({ name: p.name, ...daily(board, p.id) }));
  const stopped = day.filter(d => d.reason && !d.posted && !d.scheduled);
  const scheduled = board.items.filter(it => Object.values(it.on).some(p => p.state === "scheduled")).length;
  const unplanned = board.items.filter(it => !Object.keys(it.on).length).length;
  return <section className="home-videos">
    <h2>Videos</h2>
    <div className="line">
      <ul className="home-sites" aria-label="Today">{day.map((d, i) => <li key={i} title={stopped.includes(d) ? d.reason : undefined}><SiteLogo name={d.name} size={26} /><GoalRing done={d.posted} goal={goal} size={26} /><span>{d.name} {stopped.includes(d) ? "blocked" : `${d.posted} of ${goal}`}</span></li>)}</ul>
      <span className="muted home-planned"><DashIcon name="scheduled" />{scheduled} scheduled <DashIcon name="unplanned" />{unplanned} not planned</span>
      <button className="btn small" onClick={() => { keep(project.folder); onGo("publishing"); }}>Open</button>
    </div>
  </section>;
}

/** What can be done here, and what goes on. Nothing else. */
export function Home({ app, terms, onGo, onBuild, onFolder }: Props) {
  const folders = app?.settings.roots ?? [], running = terms.filter((t) => t.exit === null && t.agent);
  const [phones, setPhones] = useState<number | null>(null);
  useEffect(() => { if (hasBridge) void api.remoteDevices().then((d) => setPhones(d.length)).catch(() => {}); }, []);
  const doors: [LinkIconName, string, string, () => void, string?][] = [
    ...(embedded ? [["bots", "Ask a bot", "It answers, researches, writes and sends messages for you.", () => onGo("chat")] as [LinkIconName, string, string, () => void]] : []),
    ["build", "Build something", folders.length ? "Say what you want. Your AI apps build it together." : "Choose the folder with your projects first.", () => folders.length ? onBuild() : onFolder()],
    ["screen", "Use this computer", "Say what to do, and OpenDive clicks and types it.", () => onGo("opendive"), "Experimental"],
  ];
  return (
    <div className="view home home-simple">
      <h1>What do you want to do?</h1>
      <div className="home-doors">{doors.map(([icon, name, text, go, tag]) => <button key={name} type="button" onClick={go}><LinkIcon name={icon} size={30} /><b>{name}{tag && <span className="badge dive-badge">{tag}</span>}</b><span>{text}</span></button>)}</div>
      {running.length > 0 && <section className="earlier">
        <h2>Building now</h2>
        <ul>{running.map((t) => {
          const all = [...(t.progress?.goals ?? []), ...(t.progress?.tasks ?? [])], done = all.filter((x) => x.state === "done").length;
          return <li key={t.id}><div><strong>{t.folder.split(/[\\/]/).filter(Boolean).at(-1)}</strong><span className="muted">{t.asking ? "It asks you something" : t.progress?.now || "Working"}{all.length ? `. ${done} of ${all.length} done` : ""}</span></div><button className="btn small" onClick={() => onBuild(t.folder, t.id)}>Open</button></li>;
        })}</ul>
      </section>}
      {!running.length && <Earlier roots={folders} onBuild={onBuild} />}
      <Videos onGo={onGo} />
      {embedded && <div className="home-next">
        <button type="button" className="btn small" onClick={() => onGo("accounts")}>Connect your accounts</button>
        {phones === 0 && <button type="button" className="btn small" onClick={() => onGo("phone")}>Connect your phone</button>}
      </div>}
    </div>
  );
}
