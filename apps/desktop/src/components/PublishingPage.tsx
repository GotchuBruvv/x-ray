import { useEffect, useState } from "react";
import type { Post, PublishState, Publishing } from "@xray/engine";
import { api } from "../lib/api";
import { Agents } from "./ContentAgents";
import "./publishing.css";

export interface PublishingProject { folder: string; name: string; goal: number; board: Publishing }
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
  if (!post) return <td className="pub-cell"><span className="muted">{film ? "Not planned" : "–"}</span></td>;
  return <td className="pub-cell">
    <span className={`pub-state ${post.state}`}>{STATE_NAME[post.state]}</span>
    {post.at && <small>{post.state === "later" ? "about " : ""}{day(post.at)}</small>}
    {post.url && <button className="link" aria-label={`Open ${title} on ${where}`} onClick={() => open(post.url)}>Open</button>}
    {post.note && <small className="pub-note">{post.note}</small>}
  </td>;
}

export function PublishingBoard({ board, open, goal = 5, children }: { goal?: number; children?: React.ReactNode; board: Publishing; open: (url: string) => void }) {
  const [filter, setFilter] = useState<Filter>("all"), [only, setOnly] = useState("");
  const [selected, setKind] = useState("");
  const kinds = [...new Set(board.items.map(it => it.kind).filter(Boolean))], kind = kinds.includes(selected) ? selected : "";
  const platform = board.platforms.some((p) => p.id === only) ? only : "", shown = choose(board, filter, platform, kind), columns = board.platforms.filter((p) => !platform || p.id === platform);
  return <>
    <h3>Today</h3>
    <div className="pub-totals">{board.platforms.map((p) => { const n = count(board, p.id), d = daily(board, p.id);
      const reason = d.reason || (n.blocked && p.note) || (n.blocked ? "Blocked" : ""); return (
      <section title={p.note || undefined} key={p.id} aria-label={p.name}>
        <div className="line"><h3>{p.name}</h3>{!p.url && p.account}{p.url && <button className="link" onClick={() => open(p.url)}>{p.account || "Open"}</button>}</div>
        <p className="pub-big"><b>{d.posted}</b> of {goal} today</p>
        <div className="bar stacked" role="img" aria-label={ORDER.map((s) => `${n[s]} ${STATE_NAME[s]}`).join(", ")}>{ORDER.map((s) => n[s] > 0 && <i key={s} className={`pub-bar-${s}`} style={{ width: `${n[s] / n.total * 100}%` }} />)}</div>
        <small>{n.posted} of {n.total} uploaded, {n.scheduled} scheduled, {n.later} later</small>
        <small className="muted pub-reason" title={reason || p.note}>{d.posted >= goal ? "Goal reached" : d.scheduled ? d.scheduled + " more scheduled today" : reason || "0 more scheduled today"}</small>
      </section>); })}</div>
    {children}
    <h3>All videos</h3>
    <div className="pub-filters">
      <div className="seg" role="group" aria-label="Kind">{["", ...kinds].map(k => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{k || "All"}</button>)}</div>
      <div className="seg" role="group" aria-label="State">{(["all", ...ORDER, "unplanned", "skipped"] as Filter[]).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === "all" ? "Everything" : f === "unplanned" ? "Not planned" : STATE_NAME[f]}</button>)}</div>
      <div className="seg" role="group" aria-label="Platform"><button aria-pressed={!platform} onClick={() => setOnly("")}>All</button>{board.platforms.map((p) => <button key={p.id} aria-pressed={platform === p.id} onClick={() => setOnly(p.id)}>{p.name}</button>)}</div>
      <span className="muted" role="status">{shown.length} of {board.items.length}</span>
    </div>
    {shown.length === 0 ? <p className="muted">Nothing here.</p> : <div className="table-wrap"><table className="data pub-table">
      <thead><tr><th>Content</th>{columns.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead>
      <tbody>{shown.map((it) => <tr key={it.id}>
        <td className="pub-title"><b>{it.title}</b><small title={it.file || undefined}>{[it.kind, it.group].filter(Boolean).join(" · ")}</small>{!!it.missing?.length && <small>Still missing: {it.missing.join(", ")}</small>}{it.note && <small className="pub-note">{it.note}</small>}</td>
        {columns.map((p) => <Cell film={!!it.missing} key={p.id} post={it.on[p.id]} where={p.name} title={it.title} open={open} />)}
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

export function PublishingPage({ say }: { say: (m: string) => void }) {
  const { all, problem } = usePublishing();
  const [folder, setFolder] = useState("");
  const [known, setKnown] = useState<{ folder: string; name: string }[] | null>(null);
  useEffect(() => {
    if (all?.length !== 0) return;
    let active = true;
    void api.projects().then(list => { if (active) setKnown(list); }).catch(() => { if (active) say("Could not load projects."); });
    return () => { active = false; };
  }, [all?.length, say]);
  const now = all?.find((p) => p.folder === folder) ?? all?.[0];
  const choices = all?.length ? all : known ?? [];
  const current = now ?? choices.find(p => p.folder === folder) ?? choices[0];
  const agents = current && <Agents key={current.folder} folder={current.folder} say={say} />;
  const open = (url: string) => void api.openExternal(url).catch(() => say("Could not open the page."));
  return <div className="view publishing">
    <div className="line page-head"><h2>Publishing</h2>{choices.length > 0 && (all?.length === 0 || choices.length > 1) && <select aria-label="Project" value={current?.folder ?? ''} onChange={(e) => setFolder(e.target.value)}>{choices.map((p) => <option key={p.folder} value={p.folder}>{p.name}</option>)}</select>}</div>
    <p className="lede">What is online, what is scheduled and what comes later.{now && <> {now.name}, last changed {day(stamp(now.board.at))}.</>}{now?.board.note && <> {now.board.note}</>}</p>
    {problem && <p role="alert">Could not read the list. X-RAY tries again by itself.</p>}
    {!all && !problem && <p className="muted">Looking…</p>}
    {all?.length === 0 && known && (current ? <><p className="muted">No videos yet.</p>{agents}</> : <p className="muted">Choose a project folder in Build to get started.</p>)}
    {now && <PublishingBoard key={now.folder} board={now.board} goal={now.goal} open={open}>{agents}</PublishingBoard>}
  </div>;
}
function stamp(ms: number) { const d = new Date(ms), z = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; }
