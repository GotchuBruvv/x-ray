import { useEffect, useState } from "react";
import type { Installing } from "../../electron/aiApps";
import { api, hasBridge } from "../lib/api";
import { plainErr } from "../lib/hub";
import { useAiApps } from "./AddAi";
import { ProviderIcon } from "./Icon";
import { LinkIcon } from "./LinkIcon";

type Speech = Awaited<ReturnType<typeof api.speech>>;

/** Everything X-RAY works with, in one list and with one button. All of it goes on in the background. */
export function InstallStep({ folded = false }: { /** on a page: one line that says whether all is there, and the list behind it */ folded?: boolean }) {
  const [all, again] = useAiApps();
  const [jobs, setJobs] = useState<Installing[]>([]), [speech, setSpeech] = useState<Speech | null>(null);
  const [off, setOff] = useState<string[] | null>(null), [asked, setAsked] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    if (!hasBridge) return;
    let here = true;
    const read = () => {
      void api.aiInstall(null).then((x) => { if (here) setJobs(x); }).catch(() => {});
      void api.speech("state").then((x) => { if (here) setSpeech(x); }).catch(() => {});
    };
    read();
    const timer = setInterval(read, 1000);
    return () => { here = false; clearInterval(timer); };
  }, []);
  const has = !!all?.apps.some((a) => a.found);
  useEffect(() => { if (all && !off) setOff([]); }, [all, off]);
  const wants = (id: string) => !off?.includes(id), flip = (id: string) => setOff((o) => o?.includes(id) ? o.filter((x) => x !== id) : [...(o ?? []), id]);
  const rows = [
    ...(all?.apps ?? []).map((a) => {
      const job = jobs.find((j) => j.id === a.id);
      return { id: a.id, icon: <ProviderIcon provider={a.id} size={26} />, name: a.name, about: job?.state === "failed" ? job.note : a.about, done: a.found || job?.state === "done", busy: job?.state === "working" ? "Installing..." : job?.state === "waiting" ? "Next" : "", failed: job?.state === "failed", hand: !a.canInstall, share: undefined as number | undefined };
    }),
    ...(speech ? [{ id: "speech", icon: <LinkIcon name="providers" />, name: "Hear you speak", about: speech.phase === "error" ? speech.note || "It could not be downloaded. Try again." : "0.7 GB, and up to 1.4 GB more by itself where people speak languages such as Hindi. What you say stays on this computer.", done: speech.phase === "ready", busy: speech.phase === "downloading" ? `${Math.round(speech.progress)}%` : "", failed: speech.phase === "error", hand: false, share: speech.phase === "downloading" ? speech.progress : undefined }] : []),
  ];
  const open = rows.filter((r) => !r.done && !r.busy && !r.hand && wants(r.id));
  const start = async () => {
    setAsked(true); setError("");
    const ids = open.map((r) => r.id), apps = ids.filter((id) => id !== "speech");
    try {
      if (apps.length) setJobs(await api.aiInstall(apps));
      if (ids.includes("speech")) void api.speech("get").then(setSpeech).catch((e) => setError(plainErr(e)));
    } catch (e) { setError(plainErr(e)); }
  };
  useEffect(() => { if (jobs.some((j) => j.state === "done")) again(); }, [jobs.filter((j) => j.state === "done").length]);
  const left = rows.filter((r) => r.busy).length;
  const missing = rows.filter((r) => !r.done && !r.busy && !(r.hand && has));
  const body = <>
    <ul className="install-list">{rows.map((r) => <li key={r.id} data-done={r.done || undefined} data-failed={r.failed || undefined}>
      {r.icon}<div><b>{r.name}</b><p className="muted">{r.about}</p>{r.share !== undefined && <progress max={100} value={r.share} aria-label={r.name} />}</div>
      {r.done ? <span className="install-ok">Downloaded</span> : r.busy ? <span className="muted" role="status">{r.busy}</span> : r.hand ? <button type="button" className="btn small" onClick={() => void api.openExternal("https://antigravity.google/")}>Get it</button>
        : <label className="setup-live"><span className="muted">Not downloaded</span><input type="checkbox" className="sr-only" aria-label={r.name} checked={wants(r.id)} onChange={() => flip(r.id)} /><span className={"check " + (wants(r.id) ? "on" : "")} aria-hidden="true" /></label>}
    </li>)}</ul>
    {!all && <p className="muted" role="status">Looking at what is here already...</p>}
    {error && <p className="callout err" role="alert">{error}</p>}
    <div className="actions">{open.length > 0 ? <button type="button" className="btn primary dive-big" onClick={() => void start()}>{asked && rows.some((r) => r.failed) ? "Try again" : open.length === rows.length || !off?.length ? "Install everything" : `Install ${open.length === 1 ? open[0].name : `these ${open.length}`}`}</button>
      : all && speech && <p role="status"><b>{left ? "It installs in the background. Go on." : missing.length ? "Nothing is chosen. Tick what you want to install." : "Everything is ready."}</b></p>}</div>
  </>;
  if (!folded) return body;
  const known = !!all && !!speech;
  return <details className="more-options install-fold" data-state={!known ? "looking" : left ? "busy" : missing.length ? "missing" : "ready"}>
    <summary>Downloads <span role="status">{!known ? "Looking..." : left ? `Downloading ${left}: ${rows.filter((r) => r.busy).map((r) => `${r.name} ${r.busy}`).join(", ")}` : missing.length ? `Not downloaded: ${missing.map((r) => r.name).join(", ")}` : "Everything is downloaded"}</span></summary>
    {body}
  </details>;
}
