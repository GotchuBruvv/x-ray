import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { MAX_LINES, type FileDiff } from "../lib/diff";

export function DiffButton({ path }: { path: string }) {
  const [allowed, setAllowed] = useState(false);
  const [diff, setDiff] = useState<FileDiff | null>();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);

  useEffect(() => {
    let active = true;
    setAllowed(false);
    api.canFileDiff(path).then(ok => { if (active) setAllowed(ok); }).catch(() => {});
    return () => { active = false; };
  }, [path]);

  if (!allowed) return null;
  const show = async () => {
    const id = ++request.current;
    setDiff(undefined);
    if (!dialog.current?.open) dialog.current?.showModal();
    const result = await api.fileDiff(path).catch(() => null);
    if (id === request.current) setDiff(result);
  };

  return <>
    <button className="btn small diff-open" onClick={show}>View diff…</button>
    <dialog className="file-diff" ref={dialog} aria-label="Working tree diff"
      onKeyDown={e => e.stopPropagation()} onClose={() => { request.current++; setDiff(undefined); }}>
      <header>
        <div className="diff-title">
          <strong>{diff?.path ?? path}</strong>
          {diff && <><b className="plus">+{diff.added}</b><b className="minus">−{diff.removed}</b></>}
          <button className="btn small" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        Read from your working tree on request. Not stored. Secrets redacted.
        {diff?.truncated && <div role="status">Diff truncated to the first {MAX_LINES.toLocaleString()} lines.</div>}
      </header>
      {diff?.hunks.length ? <div className="diff-scroll" tabIndex={0}>
        {diff.hunks.map((h, i) => <section key={i}>
          <div className="diff-hunk">{h.header}</div>
          {h.lines.map((line, j) => <div key={j} className={"diff-line " + (line.type === "+" ? "plus" : line.type === "-" ? "minus" : "")}>
            <span>{line.oldNo}</span><span>{line.newNo}</span>{line.type} {line.text}
          </div>)}
        </section>)}
      </div> : <div className="diff-message" role="status">{diff === undefined ? "Reading changes…" : diff === null
        ? "Diff unavailable. Check file access and the Git working tree." : "No text changes to display."}</div>}
    </dialog>
  </>;
}
