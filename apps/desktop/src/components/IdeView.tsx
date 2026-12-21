import { memo, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import { fileIcon } from "../lib/iconKey";
import { fileLanguage } from "../lib/language";
import { api, hasBridge } from "../lib/api";

interface Entry { name: string; rel: string; dir: boolean }
type Preview = Awaited<ReturnType<typeof api.projectFile>>;
type GitState = Awaited<ReturnType<typeof api.projectGit>>[number][1];

const CodePreview = memo(function CodePreview({ file }: { file: Preview }) {
  const [label, grammar] = fileLanguage(file.rel);
  const [result, setResult] = useState<{ file: Preview; html: string }>();
  const count = 1 + (file.content.match(/\r\n?|\n/g)?.length ?? 0);
  const numbers = useMemo(() => Array.from({ length: count }, (_, i) => i + 1).join("\n"), [count]);
  const html = result?.file === file ? result.html : null;
  useEffect(() => {
    if (!grammar || file.truncated || file.size > 100_000) return;
    const worker = new Worker(new URL("../lib/highlight.worker.ts", import.meta.url), { type: "module" });
    const timer = window.setTimeout(() => worker.terminate(), 2000);
    worker.onmessage = ({ data }) => {
      if (typeof data === "string") setResult({ file, html: data });
      worker.terminate();
    };
    worker.postMessage({ source: file.content, language: grammar, size: file.size });
    return () => { window.clearTimeout(timer); worker.terminate(); };
  }, [file, grammar]);

  return <>
    <pre className="ide-code">
      <span className="ide-ln" aria-hidden="true">{numbers}</span>
      {html === null ? <code>{file.content}</code> : <code dangerouslySetInnerHTML={{ __html: html }} />}
    </pre>
    <footer className="ide-status">{label} &middot; {count.toLocaleString()} {file.truncated ? "lines shown" : count === 1 ? "line" : "lines"} &middot; {file.size.toLocaleString()} bytes{file.truncated && " (preview truncated)"}</footer>
  </>;
});

const plainErr = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");

/** VS Code-style read-only IDE view for the active build's watched folder. */
export function IdeView({ roots, folder, onFolder, onVisual, say }: {
  roots: string[];
  folder: string;
  onFolder: (f: string) => void;
  onVisual: () => void;
  say: (m: string) => void;
}) {
  const active = roots.includes(folder) ? folder : roots[0] ?? "";
  const [tree, setTree] = useState<Map<string, Entry[]>>(() => new Map());
  const [openDirs, setOpenDirs] = useState<Set<string>>(() => new Set([""]));
  const [tabs, setTabs] = useState<Preview[]>([]);
  const [selected, setSelected] = useState("");
  const file = tabs.find(t => t.rel === selected);
  const [git, setGit] = useState(new Map<string, GitState>());
  const selectedTab = useRef<HTMLButtonElement>(null);
  useEffect(() => { selectedTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [selected]);
  const [err, setErr] = useState("");
  const rootSeq = useRef(0);
  const fileSeq = useRef(0);

  const loadDir = async (root: string, sub: string, seq: number) => {
    if (!hasBridge || !root) return;
    try {
      const list = await api.projectTree(root, sub);
      if (rootSeq.current !== seq) return;
      setTree((prev) => {
        const next = new Map(prev);
        next.set(sub, list);
        return next;
      });
      setErr("");
    } catch (e) {
      if (rootSeq.current === seq) setErr(plainErr(e));
    }
  };

  // The tree comes from the filesystem. Refresh expanded folders too, so
  // deleted entries disappear and new files can pick up their Git badges.
  const refreshTree = useEffectEvent(async (root: string, seq: number) => {
    const updated = new Map<string, Entry[]>();
    const pending = [""];
    for (const dir of pending) {
      if (rootSeq.current !== seq) return;
      const list = await api.projectTree(root, dir).catch(() => null);
      if (!list) continue;
      updated.set(dir, list);
      for (const item of list) if (item.dir && openDirs.has(item.rel)) pending.push(item.rel);
    }
    if (rootSeq.current === seq) setTree(prev => new Map([...prev, ...updated]));
  });

  useEffect(() => {
    const seq = ++rootSeq.current;
    fileSeq.current++;
    setTree(new Map());
    setOpenDirs(new Set([""]));
    setTabs([]);
    setSelected("");
    setGit(new Map());
    setErr("");
    if (!active || !hasBridge) return;
    void loadDir(active, "", seq);
    let stopped = false;
    let timer: number;
    const refresh = async () => {
      const states = await api.projectGit(active).catch(() => []);
      if (stopped) return;
      setGit(new Map(states));
      timer = window.setTimeout(() => {
        void refreshTree(active, seq);
        void refresh();
      }, 10000);
    };
    void refresh();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [active]);

  const toggleDir = (rel: string) => {
    const shouldLoad = !openDirs.has(rel);
    setOpenDirs((prev) => {
      const next = new Set(prev);
      if (next.has(rel)) next.delete(rel);
      else next.add(rel);
      return next;
    });
    if (shouldLoad && active) void loadDir(active, rel, rootSeq.current);
  };

  const openFile = async (rel: string) => {
    if (!hasBridge || !active) return;
    const seq = ++fileSeq.current;
    try {
      const res = await api.projectFile(active, rel);
      if (fileSeq.current !== seq) return;
      setTabs(prev => prev.some(t => t.rel === rel) ? prev.map(t => t.rel === rel ? res : t) : [...prev, res].slice(-12));
      setSelected(res.rel);
      setErr("");
    } catch (e) {
      if (fileSeq.current === seq) setErr(plainErr(e));
    }
  };

  const close = (rel: string) => {
    fileSeq.current++;
    const remaining = tabs.filter(t => t.rel !== rel);
    setTabs(remaining);
    if (selected === rel) setSelected(remaining.at(-1)?.rel ?? "");
  };

  const renderDir = (sub: string, ignored = false) => {
    const items = tree.get(sub) ?? [];
    return items.map((item) => {
      const state = ignored ? "ignored" : git.get(item.rel);
      const badge = state && state !== "ignored" && <b className="ide-badge">{state}</b>;
      if (item.dir) {
        const isOpen = openDirs.has(item.rel);
        return (
          <div key={item.rel}>
            <button
              type="button"
              className="ide-row"
              data-git={state}
              aria-expanded={isOpen}
              onClick={() => toggleDir(item.rel)}
            >
              <span className="mono faint" aria-hidden="true">{isOpen ? "v" : ">"}</span>
              <span className="ide-file-name">{item.name}</span>{badge}
            </button>
            {isOpen && <div className="ide-children">{renderDir(item.rel, state === "ignored")}</div>}
          </div>
        );
      }
      const isSelected = file?.rel === item.rel;
      return (
        <button
          key={item.rel}
          type="button"
          className={"ide-row" + (isSelected ? " sel" : "")}
          aria-current={isSelected ? "true" : undefined}
          data-git={state}
          onClick={() => void openFile(item.rel)}
        >
          <Icon name={fileIcon(item.name)} size={17} />
          <span className="ide-file-name">{item.name}</span>{badge}
        </button>
      );
    });
  };

  return (
    <div className="ide-view">
      <aside className="ide-explorer" aria-label="Project explorer">
        <div className="ide-head">
          <span>Explorer</span>
          <button type="button" className="btn ghost small" onClick={onVisual}>Map</button>
        </div>
        {roots.length > 0 && (
          <select className="btn small ide-root" aria-label="Project folder" value={active} onChange={(e) => onFolder(e.target.value)}>
            {roots.map((r) => (
              <option key={r} value={r}>{r.split(/[\\/]/).filter(Boolean).at(-1) ?? r}</option>
            ))}
          </select>
        )}
        <div className="ide-tree">
          {!active ? <p className="muted" style={{ padding: 10 }}>Add a watched folder in Settings.</p> : renderDir("")}
        </div>
        <div className="ide-foot">
          <button
            type="button"
            className="btn small"
            disabled={!hasBridge || !active}
            onClick={() => void api.openInVsCode(active).then(() => say("Opened folder in VS Code.")).catch((e) => say(plainErr(e)))}
          >
            Open in VS Code
          </button>
        </div>
      </aside>

      <section className="ide-editor" aria-label="File preview">
        <div className="ide-editor-top">
          {err && <p className="callout err" role="alert" style={{ margin: 8 }}>{err}</p>}
          {!!tabs.length && <div className="ide-tabs" aria-label="Open files">
            {tabs.map(t => <div key={t.rel} className={selected === t.rel ? "current" : ""}>
              <button ref={selected === t.rel ? selectedTab : null} title={t.rel} aria-pressed={selected === t.rel} onClick={() => void openFile(t.rel)}>
                <Icon name={fileIcon(t.rel.split("/").at(-1)!)} size={16} />{t.rel.split("/").at(-1)}
              </button>
              <button aria-label={`Close ${t.rel}`} onClick={() => close(t.rel)}>&times;</button>
            </div>)}
          </div>}
          {file && <div className="ide-file-head">
            <span className="mono ide-file-path" title={file.rel}>{[active.split(/[\\/]/).filter(Boolean).at(-1), ...file.rel.split("/")].join(" \u203a ")}</span>
          </div>}
        </div>
        {!file ? (
          <div className="empty">
            <div>
              <h3>IDE mode</h3>
              <p>Pick a file on the left to inspect it alongside Build, or open this project directly in VS Code.</p>
              <button type="button" className="btn small" onClick={onVisual}>Switch to Visual map</button>
            </div>
          </div>
        ) : (
          <CodePreview key={file.rel} file={file} />
        )}
      </section>
    </div>
  );
}
