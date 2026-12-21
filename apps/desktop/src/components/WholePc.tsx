import { useEffect, useMemo, useState } from "react";
import type { Installed, PcApp, PcSite, PcView, ProcessAction } from "@xray/engine";
import { api } from "../lib/api";
import { programIcon } from "../lib/iconKey";
import { MAC, SYSTEM } from "../lib/os";
import { Icon } from "./Icon";
import { PcMap } from "./PcMap";

export const size = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + " MB" : n >= 1e3 ? Math.round(n / 1e3) + " KB" : Math.round(n) + " B";
const rate = (n: number) => n < 50 ? "" : size(n) + "/s";
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });
const RESULT: Record<string, string> = {
  ok: "", partly: "Some parts of it could not be changed.", denied: `${SYSTEM} did not allow that. It may belong to the system or to another user.`,
  refused: "X-RAY will not do that to a program the system needs, or to itself.", gone: "It has already closed.", failed: "That did not work.",
};

/** Asks first when it would stop or freeze something. The question itself is a Windows dialog, not part of this page. */
export async function act(what: ProcessAction, pid: number, start: number, say: (m: string) => void) {
  const r = await api.processAct(what, pid, start).catch(() => "failed");
  if (r !== "cancelled" && RESULT[r]) say(RESULT[r]);
}

const siteLabel = (s: PcSite) => {
  const at = s.name ?? (s.address.includes(":") ? `[${s.address}]` : s.address);
  return <>{at} <span className="muted">({s.owner ?? "owner unknown"})</span></>;
};

type Tab = "map" | "programs" | "internet" | "services" | "installed" | "files" | "log";
const TABS: [Tab, string][] = [["map", "Map"], ["programs", "Programs"], ["internet", "Internet"], ["services", "Services"], ["installed", "Installed"], ["files", "Files"], ["log", "Started and closed"]];
type Sort = "cpu" | "mem" | "disk" | "net" | "total";

export function WholePc({ say }: { say: (m: string) => void }) {
  const [v, setV] = useState<PcView | null>(null);
  const [tab, setTab] = useState<Tab>("map");
  const [find, setFind] = useState("");
  const [sort, setSort] = useState<Sort>("cpu");
  const [open, setOpen] = useState<string | null>(null);
  const [local, setLocal] = useState(false);
  const [held, setHeld] = useState<PcView | null>(null); // "Hold" freezes the page so a moving list can be read
  useEffect(() => { const off = api.onPc(setV); void api.pcView().then(setV); return off; }, []);
  useEffect(() => {
    if (v?.state !== "on") return setHeld(null); // nothing on a held page may outlive the view it came from
    if (!v.admin) { setTab((t) => t === "files" || t === "log" ? "programs" : t); setSort((x) => x === "net" || x === "total" ? "cpu" : x); }
  }, [v?.state, v?.admin]);
  const now = v?.state === "on" ? held ?? v : v;
  const has = (...text: (string | null)[]) => !find || text.some((t) => t?.toLowerCase().includes(find.toLowerCase()));
  const titles = useMemo(() => new Map((now?.apps ?? []).map((a) => [a.key, a.title])), [now]);
  const titleOf = (app: string) => titles.get(app) ?? app.split(/[\\/]/).at(-1)!;

  if (!now || now.state !== "on") {
    const busy = now?.state === "asking" || now?.state === "starting";
    return (
      <div className="view">
        <h2>Whole PC</h2>
        <p className="lede">See everything this computer is doing right now, not just your AI: every program and service, what each one connects to, and how much it uses.</p>
        <div className="pc-start">
          {!MAC && <section>
            <h3>Everything</h3>
            <ul><li>Bytes each program sends and receives, per site</li><li>Site names, such as github.com</li><li>Files being read and written</li><li>Every program that starts or closes</li></ul>
            <button className="btn primary" disabled={busy} onClick={() => void api.pcStart(true).catch((e) => say(String((e as Error)?.message ?? e)))}>{now?.state === "asking" ? "Waiting for Windows..." : "Turn on as administrator"}</button>
            <p className="muted">Windows asks for your permission each time.</p>
          </section>}
          <section>
            <h3>Basics</h3>
            <ul><li>Programs, services and connections</li><li>Processor, memory and disk use</li><li>Who owns each address</li></ul>
            <button className="btn" disabled={busy} onClick={() => void api.pcStart(false).catch((e) => say(String((e as Error)?.message ?? e)))}>{now?.state === "starting" ? "Starting..." : MAC ? "Turn on" : "Turn on without"}</button>
            <p className="muted">No permission needed.</p>
          </section>
        </div>
        {now?.problem && <p className="callout warn" role="alert">{now.problem}</p>}
        <p className="muted">Shown live and never saved. It stops when you turn it off or close X-RAY.</p>
      </div>
    );
  }

  const byNet = (a: PcApp) => a.netIn + a.netOut;
  const order: Record<Sort, (a: PcApp) => number> = { cpu: (a) => a.cpu, mem: (a) => a.mem, disk: (a) => a.disk, net: byNet, total: (a) => a.totalIn + a.totalOut };
  const apps = now.apps.filter((a) => has(a.title, a.program, ...a.services)).sort((a, b) => order[sort](b) - order[sort](a) || b.mem - a.mem);
  const head = (key: Sort, label: string) => <th aria-sort={sort === key ? "descending" : undefined}><button onClick={() => setSort(key)}>{label}{sort === key ? " ↓" : ""}</button></th>;
  const graph = (key: "cpu" | "mem" | "netIn" | "netOut") => {
    const all = now.history.map((h) => h[key]), share = key === "cpu" || key === "mem", top = share ? 100 : Math.max(1000, ...all), high = Math.max(0, ...all);
    return <><svg className="spark" viewBox="0 0 180 40" preserveAspectRatio="none" aria-hidden="true"><polyline points={all.map((y, i) => `${180 - all.length + i},${39 - (y / top) * 37}`).join(" ")} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" /></svg><div className="l">Highest {share ? high.toFixed(0) + "%" : size(high) + "/s"} in the last {all.length < 90 ? `${all.length} seconds` : `${Math.round(all.length / 60)} minutes`}</div></>;
  };

  return (
    <div className="view">
      <div className="pc-head">
        <h2>Whole PC</h2>
        {!MAC && <span className="badge">{now.admin ? "Everything" : "Basics"}</span>}
        <span className="spacer" />
        <button className="btn small" aria-pressed={!!held} onClick={() => setHeld(held ? null : structuredClone(v))}>{held ? "Continue" : "Hold still"}</button>
        {!now.admin && !MAC && <button className="btn small" onClick={() => void api.pcStart(true).catch((e) => say(String((e as Error)?.message ?? e)))}>See everything</button>}
        <button className="btn small" onClick={() => { setHeld(null); void api.pcStop().catch((e) => say(String((e as Error)?.message ?? e))); }}>Turn off</button>
      </div>
      {now.problem && <p className="callout warn">{now.problem}</p>}
      <div className="stat-grid">
        <div className="stat"><div className="l">Processor</div><div className="v">{now.cpu.toFixed(0)}%</div>{graph("cpu")}</div>
        <div className="stat"><div className="l">Memory</div><div className="v">{(now.memUsed / 2 ** 30).toFixed(1)} of {(now.memTotal / 2 ** 30).toFixed(0)} GB</div>{graph("mem")}</div>
        <div className="stat"><div className="l">Receiving</div><div className="v">{size(now.netIn)}/s</div>{graph("netIn")}</div>
        <div className="stat"><div className="l">Sending</div><div className="v">{size(now.netOut)}/s</div>{graph("netOut")}</div>
      </div>
      <div className="pc-bar">
        <div className="seg" role="tablist" aria-label="What to show">{TABS.filter(([t]) => now.admin || (t !== "files" && t !== "log")).map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} aria-pressed={tab === t} onClick={() => setTab(t)}>{l}</button>)}</div>
        <input type="search" placeholder="Find" aria-label="Find" value={find} onChange={(e) => setFind(e.target.value)} />
        {tab === "internet" && <label className="filter-row"><input type="checkbox" className="sr-only" checked={local} onChange={() => setLocal(!local)} /><span className={"check " + (local ? "on" : "")} aria-hidden="true" /> Inside this computer and your network too</label>}
      </div>

      {tab === "map" && <PcMap v={now} find={find} onOpen={(app) => { setTab("programs"); setFind(titleOf(app)); setOpen(app); }} />}

      {tab === "programs" && (
        <table className="data pc">
          <thead><tr><th>Program</th>{head("cpu", "Processor")}{head("mem", "Memory")}{head("disk", "Disk")}{now.admin && head("net", "Internet")}{now.admin && head("total", "Since on")}</tr></thead>
          <tbody>{apps.map((a) => [
            <tr key={a.key} className={open === a.key ? "sel" : ""} onClick={() => setOpen(open === a.key ? null : a.key)}>
              <td><button className="pc-name" aria-expanded={open === a.key} onClick={(e) => { e.stopPropagation(); setOpen(open === a.key ? null : a.key); }}><Icon name={programIcon(a.program)} size={22} /> <b>{a.title}</b>{a.processes.length > 1 && <span className="muted"> ×{a.processes.length}</span>}</button>{a.processes.every((p) => p.paused) && <span className="badge limited">paused</span>}{a.services.length > 0 && <span className="muted"> {a.services.length} {a.services.length === 1 ? "service" : "services"}</span>}</td>
              <td className="mono">{a.cpu < 0.05 ? "" : a.cpu.toFixed(1) + "%"}</td><td className="mono">{size(a.mem)}</td><td className="mono">{rate(a.disk)}</td>
              {now.admin && <td className="mono">{rate(byNet(a))}</td>}{now.admin && <td className="mono">{a.totalIn + a.totalOut ? size(a.totalIn + a.totalOut) : ""}</td>}
            </tr>,
            open === a.key && <tr key={a.key + "+"} className="pc-more"><td colSpan={6}><AppMore a={a} sites={now.sites.filter((s) => s.app === a.key)} say={say} /></td></tr>,
          ])}</tbody>
        </table>
      )}

      {tab === "internet" && (
        <table className="data pc">
          <thead><tr><th>Program</th><th>Site</th><th>What it is</th>{now.admin && <th>Received</th>}{now.admin && <th>Sent</th>}<th>Now</th></tr></thead>
          <tbody>{merge(now.sites).filter((s) => (local || !s.local) && has(titleOf(s.app), s.name, s.address, s.owner, s.about)).slice(0, 600).map((s) => (
            <tr key={`${s.app}|${s.name ?? s.address}`}><td><Icon name={programIcon(s.app.split(/[\\/]/).at(-1)!)} size={20} /> {titleOf(s.app)}</td><td className="mono">{siteLabel(s)}</td><td>{s.about ?? <span className="faint">not known</span>}</td>
              {now.admin && <td className="mono">{s.in ? size(s.in) : ""}</td>}{now.admin && <td className="mono">{s.out ? size(s.out) : ""}</td>}<td>{s.open ? "Connected" : <span className="faint">{clock(s.lastAt)}</span>}</td></tr>
          ))}</tbody>
        </table>
      )}

      {tab === "services" && (
        <table className="data pc">
          <thead><tr><th>Service</th><th>State</th><th>Starts</th><th>Name in {SYSTEM}</th>{!MAC && <th />}</tr></thead>
          <tbody>{now.services.filter((s) => has(s.title, s.name)).sort((a, b) => Number(b.state === "Running") - Number(a.state === "Running")).map((s) => (
            <tr key={s.name}><td><b>{s.title}</b></td><td>{s.state === "Running" ? "Running" : <span className="faint">{s.state}</span>}</td><td>{{ Auto: "With Windows", Manual: "When needed", Disabled: "Never" }[s.mode] ?? s.mode}</td><td className="mono">{s.name}</td>{!MAC && <td><ServiceButtons s={s} say={say} /></td>}</tr>
          ))}</tbody>
        </table>
      )}
      {tab === "services" && !MAC && <p className="muted">Services without buttons came with Windows. X-RAY leaves those alone.</p>}

      {tab === "installed" && <InstalledList find={find} say={say} />}

      {tab === "files" && (
        <table className="data pc">
          <thead><tr><th>Program</th><th>File</th><th>Read</th><th>Written</th><th>Last</th></tr></thead>
          <tbody>{now.files.filter((f) => has(titleOf(f.app), f.path)).map((f) => (
            <tr key={f.app + f.path}><td><Icon name={programIcon(f.app.split(/[\\/]/).at(-1)!)} size={20} /> {titleOf(f.app)}</td><td className="mono pc-path">{f.path}</td><td className="mono">{f.read ? size(f.read) : ""}</td><td className="mono">{f.written ? size(f.written) : ""}</td><td className="mono">{clock(f.lastAt)}</td></tr>
          ))}</tbody>
        </table>
      )}

      {tab === "log" && (
        <table className="data pc">
          <thead><tr><th>Time</th><th>What happened</th><th>Started by</th></tr></thead>
          <tbody>{[...now.events].reverse().filter((e) => has(e.program, e.by)).map((e, i) => (
            <tr key={`${e.at}${e.pid}${i}`}><td className="mono">{clock(e.at)}</td><td><Icon name={programIcon(e.program)} size={20} /> <b>{e.program}</b> {e.started ? "started" : e.exit ? `closed with code ${e.exit}` : "closed"}</td><td>{e.started ? e.by ?? "" : ""}</td></tr>
          ))}</tbody>
        </table>
      )}
      {now.lost > 0 && <p className="muted">Windows was too busy to report {now.lost.toLocaleString()} events, so some numbers are a little low.</p>}
    </div>
  );
}

/** One row per program and site, even when the site answers from several addresses. */
function merge(sites: PcSite[]): PcSite[] {
  const out = new Map<string, PcSite>();
  for (const s of sites) {
    const key = `${s.app}|${s.name ?? s.address}`, x = out.get(key);
    if (x) { x.in += s.in; x.out += s.out; x.open ||= s.open; x.lastAt = Math.max(x.lastAt, s.lastAt); } else out.set(key, { ...s });
  }
  return [...out.values()].sort((a, b) => Number(b.open) - Number(a.open) || b.in + b.out - a.in - a.out || b.lastAt - a.lastAt);
}

/** Everything that is installed, whether it runs or not. */
function InstalledList({ find, say }: { find: string; say: (m: string) => void }) {
  const [list, setList] = useState<Installed[] | null>(null), [by, setBy] = useState<"name" | "bytes">("name");
  const load = () => void api.pcApps().then(setList).catch(() => setList([]));
  useEffect(() => { load(); window.addEventListener("focus", load); return () => window.removeEventListener("focus", load); }, []); // back from an uninstaller: look again
  if (!list) return <p className="muted">Looking…</p>;
  const f = find.toLowerCase(), shown = list.filter((x) => !f || `${x.name} ${x.publisher}`.toLowerCase().includes(f)).sort((a, b) => by === "bytes" ? b.bytes - a.bytes : a.name.localeCompare(b.name));
  const head = (key: "name" | "bytes", label: string) => <th aria-sort={by === key ? (key === "name" ? "ascending" : "descending") : undefined}><button onClick={() => setBy(key)}>{label}{by === key ? " ↓" : ""}</button></th>;
  return <>
    <table className="data pc">
      <thead><tr>{head("name", "Program")}<th>Made by</th><th>Version</th>{!MAC && head("bytes", "Size")}<th /></tr></thead>
      <tbody>{shown.map((x) => <tr key={x.id}><td><b>{x.name}</b></td><td>{x.publisher}</td><td className="mono">{x.version}</td>{!MAC && <td className="mono">{x.bytes ? size(x.bytes) : ""}</td>}<td><div className="actions end"><button className="btn small danger" onClick={() => void uninstall(x.id, say).then(load)}>{MAC ? "Move to Trash" : "Uninstall"}</button></div></td></tr>)}</tbody>
    </table>
    <p className="muted">{MAC ? "Apps from your Applications folders." : "X-RAY opens the program's own uninstaller. Sizes are what each program told Windows. Apps from the Microsoft Store are not listed here."}</p>
  </>;
}
const uninstall = async (id: string, say: (m: string) => void) => { const r = await api.pcUninstall(id).catch(() => "failed"); if (r === "ok") say(MAC ? "Moved to the Trash." : "Its uninstaller is open."); else if (r !== "cancelled") say("X-RAY could not find a safe way to remove it. Use the system settings instead."); };

const SERVICE: Record<string, string> = { ok: "Done. The list updates in a few seconds.", refused: "That service belongs to Windows, so X-RAY leaves it alone.", gone: "It is not there any more.", denied: "Windows did not allow that.", needed: "Other running services need it, so nothing was changed. Stop those first.", failed: "That did not work." };
function ServiceButtons({ s, say }: { s: PcView["services"][number]; say: (m: string) => void }) {
  if (!s.added) return null;
  const go = async (what: "stop" | "disable" | "enable" | "delete") => { const r = await api.pcService(what, s.name).catch(() => "failed"); if (r !== "cancelled") say(SERVICE[r] ?? SERVICE.failed); };
  return <div className="actions end">{s.state === "Running" && <button className="btn small" onClick={() => void go("stop")}>Stop</button>}
    <button className="btn small" onClick={() => void go(s.mode === "Disabled" ? "enable" : "disable")}>{s.mode === "Disabled" ? "Allow" : "Turn off"}</button><button className="btn small danger" onClick={() => void go("delete")}>Delete</button></div>;
}

function AppMore({ a, sites, say }: { a: PcApp; sites: PcSite[]; say: (m: string) => void }) {
  // act on the processes that were started by something else: the helper then takes everything they started along
  const own = new Set(a.processes.map((p) => p.pid)), tops = a.processes.filter((p) => !own.has(p.parent));
  const paused = a.processes.every((p) => p.paused);
  const all = async (what: ProcessAction) => { for (const p of tops) await act(what, p.pid, p.start, say); };
  const [installed, setInstalled] = useState<Installed | null>(null);
  useEffect(() => { let on = true; setInstalled(null); if (a.path) void api.pcInstalled(a.path).then((x) => { if (on) setInstalled(x); }).catch(() => {}); return () => { on = false; }; }, [a.path]);
  const near = merge(sites.filter((s) => !s.local)).slice(0, 12);
  return (
    <div className="pc-app">
      <div className="actions">
        {tops.length === 1 ? <>
          <button className="btn small danger" onClick={() => void all("stop")}>Stop</button>
          <button className="btn small" onClick={() => void all(paused ? "resume" : "pause")}>{paused ? "Resume" : "Pause"}</button>
          <button className="btn small" onClick={() => void all("slow")}>Give it less processor</button>
          <button className="btn small" onClick={() => void all("normal")}>Back to normal</button>
        </> : <span className="muted">It runs as {tops.length} separate copies. Choose one below.</span>}
        {installed && <button className="btn small danger" onClick={() => void uninstall(installed.id, say)}>{MAC ? "Move to Trash" : "Uninstall"} {installed.name}</button>}
      </div>
      {a.path && <div className="mono muted pc-path">{a.path}</div>}
      <div className="pc-cols">
        <div><h4>Connected to</h4>{near.length ? near.map((s) => <div key={s.address + s.port} className="pc-line"><span className="mono">{siteLabel(s)}</span><span className="mono muted">{s.in + s.out ? size(s.in + s.out) : s.open ? "now" : ""}</span></div>) : <p className="muted">Nothing on the internet.</p>}</div>
        <div><h4>Running parts</h4>{a.processes.slice(0, 40).map((p) => <div key={p.pid} className="pc-line"><span className="mono">{p.pid}{p.paused ? " paused" : ""}</span><span className="mono muted">{p.cpu.toFixed(1)}% · {size(p.mem)}</span>{tops.length > 1 && tops.includes(p) && <button className="btn small danger" onClick={() => void act("stop", p.pid, p.start, say)}>Stop</button>}</div>)}</div>
        {a.services.length > 0 && <div><h4>Services</h4>{a.services.map((s) => <div key={s} className="pc-line">{s}</div>)}</div>}
      </div>
    </div>
  );
}
