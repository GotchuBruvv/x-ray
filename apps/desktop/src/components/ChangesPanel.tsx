import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BaseDiff, CheckpointDiff, CheckpointInfo, DiffMode, GitStatusResult, PrState } from "../../electron/gitWork";
import { api, hasBridge, type TermInfo } from "../lib/api";
import { MAX_LINES, type FileDiff } from "../lib/diff";
import { fileLanguage } from "../lib/language";

interface LineComment {
  id: string;
  path: string;
  side: "new" | "old";
  line: number;
  text: string;
}

const plain = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "");
const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const shortTime = (ms: number) => new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

/** Splits highlight.js HTML into per-line fragments while keeping open span tags balanced. */
function splitHighlightedLines(html: string): string[] {
  const open: string[] = [];
  return html.split("\n").map((line) => {
    const prefix = open.join("");
    const tagRe = /<(\/?)span\b[^>]*>/g;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(line))) {
      if (m[1]) open.pop();
      else open.push(m[0]);
    }
    return prefix + line + "</span>".repeat(open.length);
  });
}

function formatComments(comments: LineComment[]): string {
  const lines = comments.map((c) => `- ${c.path} (${c.side === "old" ? "removed " : ""}line ${c.line}): ${c.text.replace(/\s+/g, " ").trim()}`);
  return `Please look at these comments on your changes:\n${lines.join("\n")}`;
}

export function ChangesPanel({ roots, folder, onFolder, terms, say }: {
  roots: string[];
  folder: string;
  onFolder: (f: string) => void;
  terms: TermInfo[];
  say: (m: string) => void;
}) {
  const active = roots.includes(folder) ? folder : roots[0] ?? "";
  const leadTerm = useMemo(
    () => terms.filter((t) => t.agent && t.exit === null && norm(t.folder) === norm(active)).at(-1) ?? null,
    [terms, active],
  );

  const [status, setStatus] = useState<GitStatusResult | null>(null);
  const [checkpoints, setCheckpoints] = useState<CheckpointInfo[]>([]);
  const [pr, setPr] = useState<PrState | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const [mode, setMode] = useState<DiffMode>("head");
  const [compareRef, setCompareRef] = useState("");
  const [basePreview, setBasePreview] = useState<BaseDiff | null>(null);
  const [cpPreview, setCpPreview] = useState<CheckpointDiff | null>(null);

  const [selected, setSelected] = useState("");
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [diff, setDiff] = useState<FileDiff | null | undefined>(undefined);
  const [hlLines, setHlLines] = useState<Map<string, string[]>>(() => new Map());
  const [refreshTick, setRefreshTick] = useState(0);
  const silentDiff = useRef(false);

  const [message, setMessage] = useState("");
  const [prOpen, setPrOpen] = useState(false);
  const [prTitle, setPrTitle] = useState("");
  const [prBody, setPrBody] = useState("");
  const [prDraft, setPrDraft] = useState(false);

  const [comments, setComments] = useState<LineComment[]>([]);
  const [editing, setEditing] = useState<{ path: string; side: "new" | "old"; line: number; text: string; id?: string } | null>(null);
  const commentBox = useRef<HTMLTextAreaElement>(null);
  const diffSeq = useRef(0);
  const loadSeq = useRef(0);
  const previewSeq = useRef(0);
  const hlSeq = useRef(0);
  const workerRef = useRef<Worker | null>(null);
  const touchedChecks = useRef(false);
  const modeRef = useRef<DiffMode>("head");
  const compareRefVal = useRef("");
  const busyRef = useRef("");
  const loadingRef = useRef(false);
  const editingRef = useRef(false);
  modeRef.current = mode;
  compareRefVal.current = compareRef;
  busyRef.current = busy;
  loadingRef.current = loading;
  editingRef.current = !!editing;

  const refreshPr = useCallback(async (root: string, seq: number) => {
    if (!hasBridge || !root) return;
    try {
      const state = await api.gitPrState({ folder: root });
      if (loadSeq.current === seq) setPr(state);
    } catch {
      if (loadSeq.current === seq) setPr(null);
    }
  }, []);

  const loadBasePreview = useCallback(async (root: string) => {
    if (!hasBridge || !root) return;
    const seq = ++previewSeq.current;
    try {
      const d = await api.gitBaseDiff(root);
      if (previewSeq.current !== seq) return;
      setBasePreview(d);
      setSelected((prev) => (prev && d.files.some((f) => f.path === prev) ? prev : d.files[0]?.path ?? ""));
    } catch (e) {
      if (previewSeq.current === seq) setErr(plain(e));
    }
  }, []);

  const loadCheckpointPreview = useCallback(async (root: string, ref: string) => {
    if (!hasBridge || !root || !ref) return;
    const seq = ++previewSeq.current;
    try {
      const d = await api.gitCheckpointDiff({ folder: root, ref });
      if (previewSeq.current !== seq) return;
      setCpPreview(d);
      setSelected((prev) => (prev && d.files.some((f) => f.path === prev) ? prev : d.files[0]?.path ?? ""));
    } catch (e) {
      if (previewSeq.current === seq) setErr(plain(e));
    }
  }, []);

  const refresh = useCallback(async (keepChecks = true, silent = false) => {
    if (!hasBridge || !active) return;
    const seq = ++loadSeq.current;
    previewSeq.current++;
    if (!silent) {
      setLoading(true);
      setErr("");
    }
    try {
      const [s, cps] = await Promise.all([api.gitStatus(active), api.gitCheckpoints(active)]);
      if (loadSeq.current !== seq) return;
      setStatus(s);
      setCheckpoints(cps);
      setChecked((prev) => {
        const names = new Set(s.files.map((f) => f.path));
        if (!keepChecks || !touchedChecks.current) return names;
        const next = new Set<string>();
        for (const p of prev) if (names.has(p)) next.add(p);
        return next;
      });
      if (modeRef.current === "head") {
        setSelected((prev) => (prev && s.files.some((f) => f.path === prev) ? prev : s.files[0]?.path ?? ""));
      } else if (modeRef.current === "base" && s.isRepo) {
        void loadBasePreview(active);
      } else if (modeRef.current === "checkpoint" && compareRefVal.current && s.isRepo) {
        void loadCheckpointPreview(active, compareRefVal.current);
      }
      silentDiff.current = silent;
      setRefreshTick((t) => t + 1);
      if (s.isRepo && s.hasRemote) void refreshPr(active, seq);
      else setPr(null);
    } catch (e) {
      if (loadSeq.current === seq) setErr(plain(e));
    } finally {
      if (!silent && loadSeq.current === seq) setLoading(false);
    }
  }, [active, loadBasePreview, loadCheckpointPreview, refreshPr]);

  useEffect(() => {
    loadSeq.current++;
    diffSeq.current++;
    previewSeq.current++;
    touchedChecks.current = false;
    setStatus(null);
    setCheckpoints([]);
    setPr(null);
    setSelected("");
    setChecked(new Set());
    setDiff(undefined);
    setBasePreview(null);
    setCpPreview(null);
    setCompareRef("");
    setMode("head");
    setComments([]);
    setEditing(null);
    setPrOpen(false);
    if (active) void refresh(false);
  }, [active, refresh]);

  // Auto-refresh on window focus and every 10s while visible and idle.
  useEffect(() => {
    if (!active || !hasBridge) return;
    const tick = () => {
      if (busyRef.current || loadingRef.current || editingRef.current) return;
      void refresh(true, true);
    };
    const onFocus = () => tick();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") tick();
    }, 10_000);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [active, refresh]);

  const files = mode === "checkpoint"
    ? cpPreview?.files ?? []
    : mode === "base"
      ? basePreview?.files ?? []
      : status?.files ?? [];
  const listAdded = mode === "checkpoint"
    ? cpPreview?.added ?? 0
    : mode === "base"
      ? basePreview?.added ?? 0
      : status?.added ?? 0;
  const listRemoved = mode === "checkpoint"
    ? cpPreview?.removed ?? 0
    : mode === "base"
      ? basePreview?.removed ?? 0
      : status?.removed ?? 0;
  const canPush = !!status?.isRepo && !!status.hasRemote && !!status.branch && (status.ahead > 0 || !status.hasUpstream);

  useEffect(() => {
    if (!active || !hasBridge || !status?.isRepo || !selected) {
      setDiff(null);
      return;
    }
    const seq = ++diffSeq.current;
    const keepVisible = silentDiff.current;
    silentDiff.current = false;
    if (!keepVisible) setDiff(undefined);
    const req = mode === "checkpoint" && compareRef
      ? { folder: active, path: selected, mode: "checkpoint" as const, ref: compareRef }
      : { folder: active, path: selected, mode: mode === "base" ? "base" as const : "head" as const };
    void api.gitDiff(req).then(
      (res) => { if (diffSeq.current === seq) setDiff(res); },
      (e) => { if (diffSeq.current === seq) { setDiff(null); setErr(plain(e)); } },
    );
  }, [active, status?.isRepo, selected, mode, compareRef, refreshTick]);

  // Terminate the shared highlight worker when the panel unmounts.
  useEffect(() => () => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  // Highlight diff hunks sequentially using one reusable worker.
  useEffect(() => {
    const seq = ++hlSeq.current;
    setHlLines(new Map());
    if (!diff?.hunks.length) return;
    const [, grammar] = fileLanguage(diff.path);
    if (!grammar) return;

    const queue = diff.hunks
      .map((hunk, hi) => ({ hi, joined: hunk.lines.map((l) => l.text).join("\n") }))
      .filter((item) => item.joined && item.joined.length <= 100_000);
    if (!queue.length) return;

    let cancelled = false;
    let timer = 0;

    const getWorker = () => {
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL("../lib/highlight.worker.ts", import.meta.url), { type: "module" });
      }
      return workerRef.current;
    };

    const runNext = () => {
      if (cancelled || hlSeq.current !== seq) return;
      const item = queue.shift();
      if (!item) return;
      const worker = getWorker();
      timer = window.setTimeout(() => {
        if (hlSeq.current !== seq) return;
        worker.terminate();
        if (workerRef.current === worker) workerRef.current = null;
        runNext();
      }, 2000);
      worker.onmessage = ({ data }) => {
        window.clearTimeout(timer);
        if (cancelled || hlSeq.current !== seq) return;
        if (typeof data === "string") {
          const parts = splitHighlightedLines(data);
          setHlLines((prev) => {
            const next = new Map(prev);
            next.set(String(item.hi), parts);
            return next;
          });
        }
        runNext();
      };
      worker.onerror = () => {
        window.clearTimeout(timer);
        worker.terminate();
        if (workerRef.current === worker) workerRef.current = null;
        if (!cancelled && hlSeq.current === seq) runNext();
      };
      worker.postMessage({ source: item.joined, language: grammar, size: item.joined.length });
    };

    runNext();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [diff]);

  useEffect(() => {
    if (editing) commentBox.current?.focus();
  }, [editing]);

  const toggleCheck = (path: string) => {
    touchedChecks.current = true;
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleAll = () => {
    touchedChecks.current = true;
    const list = status?.files ?? [];
    setChecked((prev) => (prev.size === list.length ? new Set() : new Set(list.map((f) => f.path))));
  };

  const pickMode = async (value: string) => {
    previewSeq.current++;
    if (value === "head") {
      setMode("head");
      setCompareRef("");
      setCpPreview(null);
      setBasePreview(null);
      setSelected((prev) => (prev && status?.files.some((f) => f.path === prev) ? prev : status?.files[0]?.path ?? ""));
      return;
    }
    if (value === "base") {
      setMode("base");
      setCompareRef("");
      setCpPreview(null);
      setBasePreview(null);
      await loadBasePreview(active);
      return;
    }
    setMode("checkpoint");
    setCompareRef(value);
    setBasePreview(null);
    setCpPreview(null);
    await loadCheckpointPreview(active, value);
  };

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setErr("");
    try { await fn(); }
    catch (e) { setErr(plain(e)); }
    finally { setBusy(""); }
  };

  const doInit = () => runAction("init", async () => {
    await api.gitInit(active);
    say("Git started in this folder.");
    await refresh(false);
  });

  const doSaveCheckpoint = () => runAction("save", async () => {
    await api.gitCheckpoint({ folder: active, label: "Saved by you" });
    say("Checkpoint saved.");
    await refresh(true);
  });

  const doRestore = (cp: CheckpointInfo) => runAction("restore", async () => {
    const res = await api.gitRestore({ folder: active, ref: cp.ref });
    if (!res) return;
    say(res.changed ? `Went back to checkpoint. ${res.changed} ${res.changed === 1 ? "file" : "files"} changed.` : "Files already matched that checkpoint.");
    setMode("head");
    setCompareRef("");
    setCpPreview(null);
    await refresh(false);
  });

  const doCommit = (andPush: boolean) => runAction(andPush ? "commit-push" : "commit", async () => {
    if (mode === "checkpoint") return;
    const list = [...checked];
    if (!list.length) throw new Error("Tick at least one file to commit.");
    if (!message.trim()) throw new Error("Write a short commit message first.");
    await api.gitCommit({ folder: active, files: list, message: message.trim() });
    setMessage("");
    touchedChecks.current = false;
    // Refresh right after commit so the panel updates even if push fails or is cancelled.
    await refresh(false);
    if (andPush) {
      const pushed = await api.gitPush({ folder: active });
      say(pushed ? `Committed and pushed ${pushed.branch}.` : "Committed. Push cancelled.");
      await refresh(false);
    } else {
      say(`Committed ${list.length} ${list.length === 1 ? "file" : "files"}.`);
    }
  });

  const doPush = () => runAction("push", async () => {
    const pushed = await api.gitPush({ folder: active });
    say(pushed ? `Pushed ${pushed.branch}.` : "Push cancelled.");
    await refresh(true);
  });

  const doOpenPr = () => runAction("pr", async () => {
    if (!prTitle.trim()) throw new Error("Write a title for the pull request.");
    const { url } = await api.gitPrCreate({ folder: active, title: prTitle.trim(), body: prBody, draft: prDraft });
    setPrOpen(false);
    setPrTitle("");
    setPrBody("");
    setPrDraft(false);
    say("Pull request opened.");
    await refresh(true);
    void api.openExternal(url).catch(() => {});
  });

  const saveComment = () => {
    if (!editing) return;
    const text = editing.text.trim();
    if (!text) return setEditing(null);
    setComments((prev) => editing.id
      ? prev.map((c) => (c.id === editing.id ? { ...c, text } : c))
      : [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, path: editing.path, side: editing.side, line: editing.line, text }]);
    setEditing(null);
  };

  const sendComments = () => runAction("comment", async () => {
    if (!leadTerm) throw new Error("Start a build in this folder first.");
    if (!comments.length) return;
    await api.gitComment({ id: leadTerm.id, message: formatComments(comments) });
    setComments([]);
    say("Comments typed into the lead terminal. Press Enter there to send them.");
  });

  const onFileListKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowDown" && idx + 1 < files.length) {
      e.preventDefault();
      setSelected(files[idx + 1].path);
    } else if (e.key === "ArrowUp" && idx > 0) {
      e.preventDefault();
      setSelected(files[idx - 1].path);
    }
  };

  if (!active) {
    return (
      <div className="chg-empty">
        <p>Add a project folder in Settings to see changes here.</p>
      </div>
    );
  }

  if (status && !status.isRepo) {
    return (
      <div className="chg-empty">
        <div>
          <h3>No Git yet</h3>
          <p>This folder is not a Git project yet.</p>
          {err && <p className="chg-err" role="alert">{err}</p>}
          <button type="button" className="btn primary" disabled={busy === "init"} onClick={() => void doInit()}>
            {busy === "init" ? "Starting..." : "Start Git here"}
          </button>
        </div>
      </div>
    );
  }

  const allChecked = !!status?.files.length && checked.size === status.files.length;
  const activeComments = comments.filter((c) => c.path === selected);
  const [langLabel] = selected ? fileLanguage(selected) : [""];

  return (
    <div className="chg-view">
      <aside className="chg-side" aria-label="Changed files and actions">
        <div className="chg-head">
          <span>Changes</span>
          <button type="button" className="btn ghost small" disabled={loading} onClick={() => void refresh(true)}>
            {loading ? "Loading" : "Refresh"}
          </button>
        </div>

        {roots.length > 1 && (
          <select className="btn small chg-select" aria-label="Project folder" value={active} onChange={(e) => onFolder(e.target.value)}>
            {roots.map((r) => <option key={r} value={r}>{r.split(/[\\/]/).filter(Boolean).at(-1) ?? r}</option>)}
          </select>
        )}

        <div className="chg-meta">
          <span className="mono">{status?.branch ?? "No branch"}</span>
          {status?.hasUpstream && (
            <span className="mono muted">
              {status.ahead > 0 ? `${status.ahead} ahead` : ""}
              {status.ahead > 0 && status.behind > 0 ? " " : ""}
              {status.behind > 0 ? `${status.behind} behind` : ""}
              {status.ahead === 0 && status.behind === 0 ? "Up to date" : ""}
            </span>
          )}
        </div>

        {pr && (
          <div className="chg-pr-card">
            <button type="button" className="chg-link" onClick={() => void api.openExternal(pr.url).catch(() => {})}>
              PR #{pr.number}: {pr.draft ? "Draft" : pr.state}
            </button>
            <span className="mono muted">
              {pr.passed} ok · {pr.failed} failed · {pr.pending} running
            </span>
          </div>
        )}

        <label className="chg-compare">
          <span className="faint">Compare to</span>
          <select
            className="btn small chg-select"
            aria-label="Compare changes to"
            value={mode === "checkpoint" ? compareRef : mode}
            onChange={(e) => void pickMode(e.target.value)}
          >
            <option value="head">Last commit</option>
            <option value="base">Branch point</option>
            {checkpoints.map((cp) => (
              <option key={cp.ref} value={cp.ref}>{shortTime(cp.at)} · {cp.label}</option>
            ))}
          </select>
        </label>

        {mode === "head" && !!status?.files.length && (
          <div className="chg-file-tools">
            <label className="chg-tick-all">
              <input type="checkbox" checked={allChecked} onChange={toggleAll} />
              <span>{checked.size} of {status.files.length} ticked</span>
            </label>
            <span className="mono">
              <b className="chg-plus">+{listAdded}</b> <b className="chg-minus">-{listRemoved}</b>
            </span>
          </div>
        )}
        {mode !== "head" && !!files.length && (
          <div className="chg-file-tools">
            <span className="muted">{files.length} {files.length === 1 ? "file" : "files"}</span>
            <span className="mono">
              <b className="chg-plus">+{listAdded}</b> <b className="chg-minus">-{listRemoved}</b>
            </span>
          </div>
        )}

        <div className="chg-files" role="listbox" aria-label="Changed files">
          {!files.length ? (
            <p className="muted chg-note">{loading ? "Checking files." : "No changes right now."}</p>
          ) : files.map((f, idx) => {
            const isSel = f.path === selected;
            const fileComments = comments.filter((c) => c.path === f.path).length;
            return (
              <div
                key={f.path}
                className={"chg-file-row" + (isSel ? " sel" : "")}
                role="option"
                aria-selected={isSel}
              >
                {mode === "head" && (
                  <input
                    type="checkbox"
                    aria-label={`Include ${f.path}`}
                    checked={checked.has(f.path)}
                    onChange={() => toggleCheck(f.path)}
                  />
                )}
                <button
                  type="button"
                  className="chg-file-btn"
                  title={f.path}
                  onClick={() => setSelected(f.path)}
                  onKeyDown={(e) => onFileListKey(e, idx)}
                >
                  <span className="chg-file-path">{f.path}</span>
                  <span className="chg-counts mono">
                    {fileComments > 0 && <b className="chg-badge">{fileComments}</b>}
                    {f.binary ? <span className="muted">bin</span> : <><b className="chg-plus">+{f.added}</b> <b className="chg-minus">-{f.removed}</b></>}
                  </span>
                </button>
              </div>
            );
          })}
        </div>

        {mode === "checkpoint" ? (
          <div className="chg-commit-box">
            <p className="muted chg-note">Switch back to Last commit to commit changes.</p>
          </div>
        ) : (
        <div className="chg-commit-box">
          <textarea
            rows={2}
            aria-label="Commit message"
            placeholder="Commit message"
            value={message}
            maxLength={4000}
            onChange={(e) => setMessage(e.target.value)}
          />
          <div className="chg-actions">
            <button type="button" className="btn small primary" disabled={!!busy || !checked.size || !message.trim()} onClick={() => void doCommit(false)}>
              {busy === "commit" ? "Saving..." : "Commit"}
            </button>
            <button type="button" className="btn small" disabled={!!busy || !checked.size || !message.trim() || !status?.hasRemote} onClick={() => void doCommit(true)}>
              {busy === "commit-push" ? "Pushing..." : "Commit and push"}
            </button>
            {canPush && (
              <button type="button" className="btn small" disabled={!!busy} onClick={() => void doPush()}>
                {busy === "push" ? "Pushing..." : "Push"}
              </button>
            )}
            <button type="button" className="btn small" disabled={!!busy || !status?.hasRemote} onClick={() => setPrOpen((v) => !v)}>
              Open pull request
            </button>
          </div>
          {prOpen && (
            <div className="chg-pr-form">
              <input
                type="text"
                aria-label="Pull request title"
                placeholder="Pull request title"
                value={prTitle}
                maxLength={256}
                onChange={(e) => setPrTitle(e.target.value)}
              />
              <textarea
                rows={3}
                aria-label="Pull request description"
                placeholder="Short description (optional)"
                value={prBody}
                maxLength={16000}
                onChange={(e) => setPrBody(e.target.value)}
              />
              <label className="chg-tick-all">
                <input type="checkbox" checked={prDraft} onChange={(e) => setPrDraft(e.target.checked)} />
                <span>Open as draft</span>
              </label>
              <div className="chg-actions">
                <button type="button" className="btn small primary" disabled={!!busy || !prTitle.trim()} onClick={() => void doOpenPr()}>
                  {busy === "pr" ? "Opening..." : "Create pull request"}
                </button>
                <button type="button" className="btn ghost small" onClick={() => setPrOpen(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
        )}

        <section className="chg-checkpoints" aria-label="Go back to">
          <div className="chg-cp-head">
            <span>Go back to</span>
            <button type="button" className="btn ghost small" disabled={!!busy} onClick={() => void doSaveCheckpoint()}>
              Save now
            </button>
          </div>
          {!checkpoints.length ? (
            <p className="muted chg-note">No checkpoints saved yet.</p>
          ) : (
            <ul className="chg-cp-list">
              {checkpoints.map((cp) => (
                <li key={cp.ref} className={compareRef === cp.ref ? "sel" : ""}>
                  <div>
                    <b className="mono">{shortTime(cp.at)}</b>
                    <span className="muted">{cp.label}</span>
                  </div>
                  <div className="chg-cp-btns">
                    <button type="button" className="btn ghost small" onClick={() => void pickMode(cp.ref)}>Diff</button>
                    <button type="button" className="btn small" disabled={!!busy} onClick={() => void doRestore(cp)}>Go back</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>

      <section className="chg-main" aria-label="File diff">
        <div className="chg-top">
          <div className="chg-top-path">
            <strong className="mono">{selected || "No file selected"}</strong>
            {diff && selected && (
              <span className="mono">
                <b className="chg-plus">+{diff.added}</b> <b className="chg-minus">-{diff.removed}</b>
                {langLabel ? <span className="muted"> · {langLabel}</span> : null}
              </span>
            )}
          </div>
          <div className="chg-top-right">
            {comments.length > 0 && (
              <button
                type="button"
                className="btn small primary"
                disabled={!!busy || !leadTerm}
                title={leadTerm ? "Types these comments into the lead terminal. Press Enter there." : "Start a build in this folder first."}
                onClick={() => void sendComments()}
              >
                Send comments to the lead ({comments.length})
              </button>
            )}
          </div>
        </div>

        {err && <p className="chg-err-bar" role="alert">{err}</p>}
        {comments.length > 0 && !leadTerm && (
          <p className="chg-hint" role="status">Start a build in this folder to send comments to the lead.</p>
        )}
        {diff?.truncated && (
          <p className="chg-hint" role="status">Only the first {MAX_LINES.toLocaleString()} lines are shown.</p>
        )}

        {!selected ? (
          <div className="chg-empty-diff"><p className="muted">Pick a file on the left to read its changes.</p></div>
        ) : diff === undefined ? (
          <div className="chg-empty-diff"><p className="muted">Reading changes.</p></div>
        ) : diff === null ? (
          <div className="chg-empty-diff"><p className="muted">Could not read changes for this file.</p></div>
        ) : !diff.hunks.length ? (
          <div className="chg-empty-diff"><p className="muted">No text changes to show.</p></div>
        ) : (
          <div className="chg-diff-scroll" tabIndex={0}>
            {diff.hunks.map((h, hi) => {
              const linesHtml = hlLines.get(String(hi));
              return (
                <section key={hi}>
                  <div className="diff-hunk">{h.header}</div>
                  {h.lines.map((line, li) => {
                    const side: "new" | "old" = line.type === "-" ? "old" : "new";
                    const lineNo = side === "old" ? line.oldNo : line.newNo;
                    const rowComments = lineNo === null ? [] : activeComments.filter((c) => c.side === side && c.line === lineNo);
                    const isEditing = editing && lineNo !== null && editing.path === selected && editing.side === side && editing.line === lineNo;
                    const cls = "chg-diff-line " + (line.type === "+" ? "plus" : line.type === "-" ? "minus" : "");
                    const markup = linesHtml?.[li];
                    return (
                      <div key={li}>
                        <div className={cls}>
                          <button
                            type="button"
                            className="chg-ln"
                            aria-label={lineNo !== null ? `Comment on ${side === "old" ? "removed " : ""}line ${lineNo}` : undefined}
                            disabled={lineNo === null}
                            onClick={() => lineNo !== null && setEditing({ path: selected, side, line: lineNo, text: "" })}
                          >
                            <span>{line.oldNo ?? ""}</span>
                            <span>{line.newNo ?? ""}</span>
                          </button>
                          <span className="chg-mark" aria-hidden="true">{line.type}</span>
                          {markup !== undefined
                            ? <code className="chg-code" dangerouslySetInnerHTML={{ __html: markup }} />
                            : <code className="chg-code">{line.text}</code>}
                        </div>
                        {rowComments.map((c) => (
                          <div key={c.id} className="chg-comment">
                            <span className="mono muted">{c.side === "old" ? `-${c.line}` : `+${c.line}`}</span>
                            <p>{c.text}</p>
                            <button type="button" className="btn ghost small" onClick={() => setEditing({ path: c.path, side: c.side, line: c.line, text: c.text, id: c.id })}>Edit</button>
                            <button type="button" className="btn ghost small" onClick={() => setComments((prev) => prev.filter((x) => x.id !== c.id))}>Remove</button>
                          </div>
                        ))}
                        {isEditing && (
                          <form className="chg-comment-form" onSubmit={(e) => { e.preventDefault(); saveComment(); }}>
                            <textarea
                              ref={commentBox}
                              rows={2}
                              aria-label={`Comment on line ${lineNo}`}
                              placeholder={`Comment on line ${lineNo}`}
                              value={editing.text}
                              maxLength={1000}
                              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") { e.preventDefault(); setEditing(null); }
                                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveComment(); }
                              }}
                            />
                            <div className="chg-actions">
                              <button type="submit" className="btn small primary">Save comment</button>
                              <button type="button" className="btn ghost small" onClick={() => setEditing(null)}>Cancel</button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
