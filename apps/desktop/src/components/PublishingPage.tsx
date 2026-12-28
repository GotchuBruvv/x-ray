import { useEffect, useState } from "react";
import type { Post, PublishState, Publishing } from "@xray/engine";
import { api } from "../lib/api";
import { Agents } from "./ContentAgents";
import { DashIcon, FilmPicture, GoalRing, kindIcon, ServiceLogo, SiteLogo } from "./DashIcon";
import "./publishing.css";

const SERVICE = { github: "GitHub", vercel: "Vercel", cloudflare: "Cloudflare", supabase: "Supabase", hostinger: "Hostinger" };
/** Two accounts of one site are told apart by the account. */
export const siteName = (all: Publishing["platforms"], p: Publishing["platforms"][number]) => p.account && all.some((x) => x !== p && x.name === p.name) ? `${p.name} (${p.account})` : p.name;

export interface PublishingProject { folder: string; name: string; goal: number; board: Publishing; /** the name of the browser profile that it is linked to */ browser: string }
export const STATE_NAME: Record<PublishState, string> = { posted: "Uploaded", scheduled: "Scheduled", later: "Later", blocked: "Blocked", skipped: "Left out" };
const ORDER: PublishState[] = ["posted", "scheduled", "later", "blocked"];

/** How many of the items a platform has in each state. What is left out on purpose is not part of the total. */
export function count(board: Pick<Publishing, "items">, platform: string) {
  const n: Record<PublishState, number> & { total: number } = { posted: 0, scheduled: 0, later: 0, blocked: 0, skipped: 0, total: 0 };
  for (const it of board.items) { const s = it.on[platform]?.state; if (!s) { if (it.missing) n.total++; continue; } n[s]++; if (s !== "skipped") n.total++; }
  return n;
}
/** "28 Dec, 15:39", or only the day when no time is known */
export function day(at: string): string {
  if (!at) return "";
  const d = new Date(at.length > 10 ? at.replace(" ", "T") : `${at}T12:00`);
  return Number.isFinite(d.getTime()) ? d.toLocaleString(undefined, { day: "numeric", month: "short", ...(at.length > 10 ? { hour: "2-digit", minute: "2-digit" } : {}) }) : "";
}
export function today() { return stamp(Date.now()).slice(0, 10); }
export function daily(board: Publishing, platform: string, date = today()) {
  let posted = 0, scheduled = 0, reason = "";
  for (const item of board.items) {
    const post = item.on[platform];
    if (!post) continue;
    if (post.state === "blocked") reason ||= post.note;
    if (post.at.startsWith(date)) {
      if (post.state === "posted") posted++;
      if (post.state === "scheduled") scheduled++;
    }
  }
  return { posted, scheduled, reason };
}

/** What went out on each of the last seven days, the oldest first. */
export function week(board: Pick<Publishing, "items">, platform: string, date = today()): { date: string; name: string; posted: number }[] {
  const by = new Map<string, number>();
  for (const it of board.items) { const p = it.on[platform]; if (p?.state === "posted" && p.at) by.set(p.at.slice(0, 10), (by.get(p.at.slice(0, 10)) ?? 0) + 1); }
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${date}T12:00`); d.setDate(d.getDate() - 6 + i);
    const key = stamp(d.getTime()).slice(0, 10);
    return { date: key, name: d.toLocaleDateString(undefined, { weekday: "short" }), posted: by.get(key) ?? 0 };
  });
}
function Week({ board, platform, goal }: { board: Publishing; platform: string; goal: number }) {
  const days = week(board, platform), most = Math.max(goal, 1, ...days.map((d) => d.posted));
  return <div className="pub-week" role="img" aria-label={`Last seven days: ${days.map((d) => `${d.name} ${d.posted}`).join(", ")}`}>
    {days.map((d) => <span key={d.date} title={`${day(d.date)}: ${d.posted}`} data-goal={d.posted >= goal || undefined}><i style={{ height: `${d.posted / most * 100}%` }} /><small>{d.name.slice(0, 2)}</small></span>)}
  </div>;
}

export type Filter = "all" | "unplanned" | PublishState;
export function choose(board: Publishing, filter: Filter, platform: string, kind = "", date = today()) {
  return board.items.flatMap(item => {
    if (kind && item.kind !== kind) return [];
    const posts = platform ? [item.on[platform]].filter(Boolean) : Object.values(item.on);
    if (filter === "unplanned" && posts.length) return [];
    if (filter === "all" && platform && !posts.length && !item.missing) return [];
    const matches = filter === "all" || filter === "unplanned" ? posts : posts.filter(p => p.state === filter);
    if (!matches.length && filter !== "all" && filter !== "unplanned") return [];
    let rank = matches.length ? 6 : 3, newest = "";
    for (const p of matches) {
      if (p.state === "posted" && p.at > newest) newest = p.at;
      rank = Math.min(rank, p.state === "scheduled" ? (p.at.startsWith(date) ? 0 : 1)
        : p.state === "later" || p.state === "blocked" ? 2 : p.state === "posted" ? 4 : 5);
    }
    return [{ item, rank, newest }];
  }).sort((a, b) => a.rank - b.rank || (a.rank === 4 ? b.newest.localeCompare(a.newest) : 0)).map(row => row.item);
}

function Cell({ film, post, where, title, open }: { film: boolean; post?: Post; where: string; title: string; open: (url: string) => void }) {
  if (!post) return <td className="pub-cell">{film ? <span className="pub-state"><DashIcon name="unplanned" />Not planned</span> : <span className="muted">–</span>}</td>;
  return <td className="pub-cell">
    <span className={`pub-state ${post.state}`}><DashIcon name={post.state} />{STATE_NAME[post.state]}</span>
    {post.at && <small>{post.state === "later" ? "about " : ""}{day(post.at)}</small>}
    {post.url && <button className="link" aria-label={`Open ${title} on ${where}`} onClick={() => open(post.url)}>Open<DashIcon name="open" size={11} /></button>}
    {post.note && <small className="pub-note">{post.note}</small>}
  </td>;
}

export function PublishingBoard({ board, open, goal = 5, folder = "", children }: { goal?: number; /** the project, for the pictures of its films */ folder?: string; children?: React.ReactNode; board: Publishing; open: (url: string) => void }) {
  const [filter, setFilter] = useState<Filter>("all"), [only, setOnly] = useState("");
  const [selected, setKind] = useState("");
  const kinds = [...new Set(board.items.map(it => it.kind).filter(Boolean))], kind = kinds.includes(selected) ? selected : "";
  const platform = board.platforms.some((p) => p.id === only) ? only : "", shown = choose(board, filter, platform, kind), columns = board.platforms.filter((p) => !platform || p.id === platform);
  return <>
    <h3 className="pub-head"><DashIcon name="goal" size={18} />Today</h3>
    <div className="pub-totals">{board.platforms.map((p) => { const n = count(board, p.id), d = daily(board, p.id);
      const reason = n.blocked ? p.note || d.reason || "Blocked" : ""; return (
      <section title={p.note || undefined} key={p.id} aria-label={p.name}>
        <div className="line pub-site"><SiteLogo name={p.name} size={34} /><h3>{p.name}</h3>{!p.url && p.account}{p.url && <button className="link" onClick={() => open(p.url)}>{p.account || "Open"}</button>}</div>
        <div className="pub-today"><GoalRing done={d.posted} goal={goal} /><p className="pub-big"><b>{d.posted}</b> of {goal} today</p></div>
        <Week board={board} platform={p.id} goal={goal} />
        <div className="bar stacked" role="img" aria-label={ORDER.map((s) => `${n[s]} ${STATE_NAME[s]}`).join(", ")}>{ORDER.map((s) => n[s] > 0 && <i key={s} className={`pub-bar-${s}`} style={{ width: `${n[s] / n.total * 100}%` }} />)}</div>
        <ul className="pub-counts" aria-label="All content">{ORDER.map((s) => (n[s] > 0 || s === "posted") && <li key={s} className={`pub-state ${s}`} title={STATE_NAME[s]}><DashIcon name={s} /><b>{n[s]}</b> {STATE_NAME[s].toLowerCase()}</li>)}</ul>
        <small className="muted pub-reason" title={reason || p.note}>{d.posted >= goal ? "Goal reached" : d.scheduled ? d.scheduled + " more scheduled today" : reason || "0 more scheduled today"}</small>
      </section>); })}</div>
    {children}
    <h3 className="pub-head"><DashIcon name="content" size={18} />All content</h3>
    <div className="pub-filters">
      <div className="seg" role="group" aria-label="Kind">{["", ...kinds].map(k => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}><DashIcon name={k ? kindIcon(k) : "all"} />{k || "All kinds"}</button>)}</div>
      <div className="seg" role="group" aria-label="State">{(["all", ...ORDER, "unplanned", "skipped"] as Filter[]).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}><DashIcon name={f} />{f === "all" ? "Everything" : f === "unplanned" ? "Not planned" : STATE_NAME[f]}</button>)}</div>
      <div className="seg" role="group" aria-label="Platform"><button aria-pressed={!platform} onClick={() => setOnly("")}><DashIcon name="all" />All sites</button>{board.platforms.map((p) => <button key={p.id} aria-pressed={platform === p.id} onClick={() => setOnly(p.id)}><SiteLogo name={p.name} size={16} />{siteName(board.platforms, p)}</button>)}</div>
      <span className="muted" role="status">{shown.length} of {board.items.length}</span>
    </div>
    {shown.length === 0 ? <p className="muted">Nothing here.</p> : <div className="table-wrap"><table className="data pub-table">
      <thead><tr><th>Content</th>{columns.map((p) => <th key={p.id}><span className="pub-col"><SiteLogo name={p.name} size={18} />{siteName(board.platforms, p)}</span></th>)}</tr></thead>
      <tbody>{shown.map((it) => <tr key={it.id}>
        <td className="pub-title"><div className="pub-film"><FilmPicture folder={folder} file={it.file} kind={it.kind} there={!it.missing?.includes("thumbnail")} /><div><b>{it.title}</b><small title={it.file || undefined}>{[it.kind, it.group].filter(Boolean).join(" · ")}</small>{!!it.missing?.length && <small>Still missing: {it.missing.join(", ")}</small>}{it.note && <small className="pub-note">{it.note}</small>}</div></div></td>
        {columns.map((p) => <Cell film={!!it.missing} key={p.id} post={it.on[p.id]} where={siteName(board.platforms, p)} title={it.title} open={open} />)}
      </tr>)}</tbody></table></div>}
  </>;
}

/** What is online, what has a date and what comes later, for each project whose AI writes it down. */
export function usePublishing() {
  const [all, setAll] = useState<PublishingProject[] | null>(null), [problem, setProblem] = useState(false);
  useEffect(() => {
    let on = true, busy = false;
    const load = () => { if (busy) return; busy = true; void api.publishing().then((x) => { if (on) { setAll(x); setProblem(false); } }).catch(() => { if (on) setProblem(true); }).finally(() => { busy = false; }); };
    load();
    const t = setInterval(load, 5_000);
    return () => { on = false; clearInterval(t); };
  }, []);
  return { all, problem };
}

/** Which browser profile and which accounts this project works with. */
function Accounts({ project, onAccounts }: { project: PublishingProject; onAccounts: () => void }) {
  const [list, setList] = useState<{ id: string; service: string; who: string }[]>([]);
  useEffect(() => {
    let on = true;
    void api.projectAccounts(project.folder).then((found) => { if (on) setList(found.map((a) => ({ id: a.service, service: SERVICE[a.service], who: a.who + (a.signedIn === false ? " (not signed in)" : "") }))); }).catch(() => { /* the page is of use without them */ });
    return () => { on = false; };
  }, [project.folder, project.browser]);
  return <div className="line pub-accounts" role="group" aria-label="Accounts of this project">
    <span className="pub-chip"><DashIcon name="browser" />Browser profile: {project.browser || "none linked"}</span>
    {list.map((a) => <span key={a.service} className="pub-chip"><ServiceLogo id={a.id} />{a.service}: {a.who}</span>)}
    <button className="btn small" onClick={onAccounts}><DashIcon name="accounts" />Accounts</button>
  </div>;
}

/** One line for each project: what went out today, and what it has. */
function Overview({ all, onChoose }: { all: PublishingProject[]; onChoose: (folder: string) => void }) {
  return <div className="table-wrap"><table className="data pub-table">
    <thead><tr><th>Project</th><th>Browser profile</th><th>Today</th><th>Content</th></tr></thead>
    <tbody>{all.map((p) => { const has = p.board.items.length > 0; return <tr key={p.folder}>
      <td className="pub-title"><button className="link" onClick={() => onChoose(p.folder)}><DashIcon name="project" />{p.name}</button><small title={p.folder}>{p.folder}</small></td>
      <td>{p.browser || <span className="muted">none linked</span>}</td>
      <td>{has ? p.board.platforms.map((s) => <div key={s.id} className="pub-col"><SiteLogo name={s.name} size={16} />{siteName(p.board.platforms, s)} {daily(p.board, s.id).posted} of {p.goal}</div>) : <span className="muted">–</span>}</td>
      <td>{has ? `${p.board.items.length}${p.board.items.length >= 2000 ? " or more" : ""}` : <span className="muted">Nothing yet</span>}</td>
    </tr>; })}</tbody></table>{all.length >= 60 && <p className="muted">X-RAY shows 60 projects at most.</p>}</div>;
}

const ALL = "*", KEPT = "xray.dashboard";
/** The project that the Dashboard shows, also the next time. */
export const keep = (folder: string) => { try { localStorage.setItem(KEPT, folder); } catch { /* only for this time */ } };
const kept = () => { try { return localStorage.getItem(KEPT) ?? ""; } catch { return ""; } };

export function PublishingPage({ say, onAccounts }: { say: (m: string) => void; onAccounts: () => void }) {
  const { all, problem } = usePublishing();
  const [folder, setFolder] = useState(kept);
  const choose = (to: string) => { setFolder(to); keep(to); };
  // the first one is chosen once: a new order of the list must not put another project under the buttons
  const first = all?.[0]?.folder;
  useEffect(() => { if (!folder && first) setFolder(first); }, [folder, first]);
  const every = folder === ALL && (all?.length ?? 0) > 1;
  const now = every ? undefined : all?.find((p) => p.folder === folder) ?? (folder === ALL ? all?.[0] : undefined);
  const gone = !!all?.length && !!folder && !every && !now;
  const open = (url: string) => void api.openExternal(url).catch(() => say("Could not open the page."));
  const agents = now && <Agents key={now.folder} folder={now.folder} say={say} />;
  return <div className="view publishing">
    <div className="line page-head"><h2>Dashboard</h2>{all && (all.length > 1 || gone) && <select aria-label="Project" value={every ? ALL : now?.folder ?? ""} onChange={(e) => choose(e.target.value)}>{!every && !now && <option value="" disabled>Choose a project</option>}{all.length > 1 && <option value={ALL}>All projects</option>}{all.map((p) => <option key={p.folder} value={p.folder}>{p.name}</option>)}</select>}</div>
    <p className="lede">{every ? "Every project, its accounts and what went out today." : "What is online, what is scheduled and what comes later."}{now && <> {now.name}{now.board.at > 0 && <>, last changed {day(stamp(now.board.at))}</>}.</>}{now?.board.note && <> {now.board.note}</>}</p>
    {problem && <p role="alert">Could not read the list. X-RAY tries again by itself.</p>}
    {!all && !problem && <p className="muted">Looking…</p>}
    {all?.length === 0 && <p className="muted">Choose a project folder in Build to get started.</p>}
    {gone && <p className="muted">The project you chose is not there at the moment. Choose another one.</p>}
    {every && all && <Overview all={all} onChoose={choose} />}
    {now && <Accounts key={`a:${now.folder}`} project={now} onAccounts={onAccounts} />}
    {now && (now.board.items.length > 0 || now.board.platforms.some((p) => p.account || p.url) ? <PublishingBoard key={now.folder} board={now.board} goal={now.goal} folder={now.folder} open={open}>{agents}</PublishingBoard> : <><p className="muted">Nothing here yet. What this project puts online shows up here.</p>{agents}</>)}
  </div>;
}
function stamp(ms: number) { const d = new Date(ms), z = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; }
