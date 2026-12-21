import { useEffect, useRef, useState } from "react";
import { api, hasBridge } from "../lib/api";

interface Entry { name: string; rel: string; dir: boolean }
const MAX_LINES = 2000;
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
  const [file, setFile] = useState<{ rel: string; content: string; truncated: boolean; size: number } | null>(null);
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

  useEffect(() => {
    const seq = ++rootSeq.current;
    fileSeq.current++;
    setTree(new Map());
    setOpenDirs(new Set([""]));
    setFile(null);
    setErr("");
    if (active) void loadDir(active, "", seq);
  }, [active]);

  const toggleDir = (rel: string) => {
    const shouldLoad = !openDirs.has(rel) && !tree.has(rel);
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
      setFile(res);
      setErr("");
    } catch (e) {
      if (fileSeq.current === seq) setErr(plainErr(e));
    }
  };

  const renderDir = (sub: string, depth: number) => {
    const items = tree.get(sub) ?? [];
    return items.map((item) => {
      if (item.dir) {
        const isOpen = openDirs.has(item.rel);
        return (
          <div key={item.rel}>
            <button
              type="button"
              className="ide-row"
              style={{ paddingLeft: 10 + depth * 12 }}
              aria-expanded={isOpen}
              onClick={() => toggleDir(item.rel)}
            >
              <span className="mono faint" aria-hidden="true">{isOpen ? "v" : ">"}</span>
              <span className="ide-file-name">{item.name}</span>
            </button>
            {isOpen && renderDir(item.rel, depth + 1)}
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
          style={{ paddingLeft: 22 + depth * 12 }}
          onClick={() => void openFile(item.rel)}
        >
          <span className="ide-file-name">{item.name}</span>
        </button>
      );
    });
  };

  const lines = file ? file.content.split(/\r?\n/) : [];
  const shownLines = lines.slice(0, MAX_LINES);
  const clippedLines = lines.length > MAX_LINES;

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
          {!active ? <p className="muted" style={{ padding: 10 }}>Add a watched folder in Settings.</p> : renderDir("", 0)}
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
          {file && (
            <div className="ide-file-head">
              <span className="mono ide-file-path" title={file.rel}>{file.rel}</span>
              <span className="mono muted">{file.size.toLocaleString()} bytes{file.truncated || clippedLines ? " (preview truncated)" : ""}</span>
            </div>
          )}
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
          <pre className="ide-code">
            {shownLines.map((line, i) => (
              <div className="ide-line" key={i}>
                <span className="ide-ln" aria-hidden="true">{i + 1}</span>
                <code>{line}</code>
              </div>
            ))}
          </pre>
        )}
      </section>
    </div>
  );
}
