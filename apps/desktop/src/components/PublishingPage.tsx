import { useEffect, useState } from "react";
import type { Post, PublishState, Publishing } from "@xray/engine";
import { api } from "../lib/api";
import "./publishing.css";

export interface PublishingProject { folder: string; name: string; board: Publishing }
export const STATE_NAME: Record<PublishState, string> = { posted: "Uploaded", scheduled: "Scheduled", later: "Later", blocked: "Blocked", skipped: "Left out" };
const ORDER: PublishState[] = ["posted", "scheduled", "later", "blocked"];

/** How many of the items a platform has in each state. What is left out on purpose is not part of the total. */
export function count(board: Pick<Publishing, "items">, platform: string) {
  const n: Record<PublishState, number> & { total: number } = { posted: 0, scheduled: 0, later: 0, blocked: 0, skipped: 0, total: 0 };
  for (const it of board.items) { const s = it.on[platform]?.state; if (!s) continue; n[s]++; if (s !== "skipped") n.total++; }
  return n;
}
/** "28 Dec, 15:39", or only the day when no time is known */
export function day(at: string): string {
  if (!at) return "";
  const d = new Date(at.length > 10 ? at.replace(" ", "T") : `${at}T12:00`);
  return Number.isFinite(d.getTime()) ? d.toLocaleString(undefined, { day: "numeric", month: "short", ...(at.length > 10 ? { hour: "2-digit", minute: "2-digit" } : {}) }) : "";
}
export type Filter = "all" | PublishState;
/** The items with at least one platform in this state; on one platform only when one is chosen. */
export const choose = (board: Publishing, filter: Filter, platform: string) => board.items.filter((it) => {
  const posts = platform ? [it.on[platform]] : board.platforms.map((p) => it.on[p.id]);
  return posts.some((x) => x && (filter === "all" || x.state === filter));
});

function Cell({ post, where, title, open }: { post?: Post; where: string; title: string; open: (url: string) => void }) {
  if (!post) return <td className="pub-cell"><span className="muted" title={`Not meant for ${where}`}>–</span></td>;
  return <td className="pub-cell">
    <span className={`pub-state ${post.state}`}>{STATE_NAME[post.state]}</span>
    {post.at && <small>{post.state === "later" ? "about " : ""}{day(post.at)}</small>}
    {post.url && <button className="link" aria-label={`Open ${title} on ${where}`} onClick={() => open(post.url)}>Open</button>}
    {post.note && <small className="pub-note">{post.note}</small>}
  </td>;
}

export function PublishingBoard({ board, open }: { board: Publishing; open: (url: string) => void }) {
  const [filter, setFilter] = useState<Filter>("all"), [only, setOnly] = useState("");
  const platform = board.platforms.some((p) => p.id === only) ? only : "", shown = choose(board, filter, platform), columns = board.platforms.filter((p) => !platform || p.id === platform);
  return <>
    <div className="pub-totals">{board.platforms.map((p) => { const n = count(board, p.id); return (
      <section key={p.id} aria-label={p.name}>
        <div className="line"><h3>{p.name}</h3>{p.url && <button className="link" onClick={() => open(p.url)}>{p.account || "Open"}</button>}</div>
        <p className="pub-big"><b>{n.posted}</b> <span className="muted">of {n.total} uploaded</span></p>
        <div className="bar stacked" role="img" aria-label={ORDER.map((s) => `${n[s]} ${STATE_NAME[s]}`).join(", ")}>{ORDER.map((s) => n[s] > 0 && <i key={s} className={`pub-bar-${s}`} style={{ width: `${n[s] / n.total * 100}%` }} />)}</div>
        <dl>{ORDER.map((s) => <div key={s}><dt><i className={`pub-bar-${s}`} />{STATE_NAME[s]}</dt><dd>{n[s]}</dd></div>)}</dl>
        {p.note && <p className="muted pub-note">{p.note}</p>}
      </section>); })}</div>
    <div className="pub-filters">
      <div className="seg" role="group" aria-label="State">{(["all", ...ORDER, "skipped"] as Filter[]).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === "all" ? "Everything" : STATE_NAME[f]}</button>)}</div>
      <div className="seg" role="group" aria-label="Platform"><button aria-pressed={!platform} onClick={() => setOnly("")}>All</button>{board.platforms.map((p) => <button key={p.id} aria-pressed={platform === p.id} onClick={() => setOnly(p.id)}>{p.name}</button>)}</div>
      <span className="muted" role="status">{shown.length} of {board.items.length}</span>
    </div>
    {shown.length === 0 ? <p className="muted">Nothing here.</p> : <div className="table-wrap"><table className="data pub-table">
      <thead><tr><th>Content</th>{columns.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead>
      <tbody>{shown.map((it) => <tr key={it.id}>
        <td className="pub-title"><b>{it.title}</b><small title={it.file || undefined}>{[it.kind, it.group].filter(Boolean).join(" · ")}</small>{it.note && <small className="pub-note">{it.note}</small>}</td>
        {columns.map((p) => <Cell key={p.id} post={it.on[p.id]} where={p.name} title={it.title} open={open} />)}
      </tr>)}</tbody></table></div>}
  </>;
}

/** What is online, what has a date and what comes later, for each project whose AI writes it down. */
export function PublishingPage({ say }: { say: (m: string) => void }) {
  const [all, setAll] = useState<PublishingProject[] | null>(null), [folder, setFolder] = useState(""), [problem, setProblem] = useState(false);
  useEffect(() => {
    let on = true, busy = false;
    const load = () => { if (busy) return; busy = true; void api.publishing().then((x) => { if (on) { setAll(x); setProblem(false); } }).catch(() => { if (on) setProblem(true); }).finally(() => { busy = false; }); };
    load();
    const t = setInterval(load, 5_000);
    return () => { on = false; clearInterval(t); };
  }, []);
  const now = all?.find((p) => p.folder === folder) ?? all?.[0];
  const open = (url: string) => void api.openExternal(url).catch(() => say("Could not open the page."));
  return <div className="view publishing">
    <div className="line page-head"><h2>Publishing</h2>{!!all && all.length > 1 && <select aria-label="Project" value={now?.folder} onChange={(e) => setFolder(e.target.value)}>{all.map((p) => <option key={p.folder} value={p.folder}>{p.name}</option>)}</select>}</div>
    <p className="lede">What is online, what is scheduled and what comes later.{now && <> {now.name}, last changed {day(stamp(now.board.at))}.</>}{now?.board.note && <> {now.board.note}</>}</p>
    {problem && <p role="alert">Could not read the list. X-RAY tries again by itself.</p>}
    {!all && !problem && <p className="muted">Looking…</p>}
    {all?.length === 0 && <p className="muted">Nothing is written down yet. Ask an AI in Build to publish something and to keep .xray/publishing.json up to date; it then shows up here.</p>}
    {now && <PublishingBoard key={now.folder} board={now.board} open={open} />}
  </div>;
}
function stamp(ms: number) { const d = new Date(ms), z = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; }
