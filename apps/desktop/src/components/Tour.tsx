import { useEffect, useRef, useState } from "react";
import { NEWS, TOUR, type Page } from "../lib/news";
import { HutchSetupStep, ProfilesSetupStep } from "./hub/HubSetupSteps";

/** Walks through the real pages, one at a time. After an update it begins with what is new. */
export function Tour({ news, go, onDone }: { news: boolean; go: (p: Page) => void; onDone: () => void }) {
  const [i, setI] = useState(news ? -1 : 0);
  const [hutchOn, setHutchOn] = useState(true);
  const next = useRef<HTMLButtonElement>(null);
  const s = TOUR[i];
  useEffect(() => { if (s) go(s.page); next.current?.focus(); }, [i]);
  return (
    <div className="tour" role="dialog" aria-label={s ? "Tour of X-RAY" : "What is new"} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onDone(); if (e.key === "ArrowRight" && i < TOUR.length - 1) setI(i + 1); if (e.key === "ArrowLeft" && i > 0) setI(i - 1); }}>
      {s ? (
        <div aria-live="polite">
          <small>{i + 1} of {TOUR.length}</small>
          <h2>{s.title}</h2>
          <p>{s.text}</p>
          {s.title === "Hutch is your browser engine" && (
            <div style={{ marginTop: 12 }}>
              <HutchSetupStep on={hutchOn} onChange={setHutchOn} interactive />
            </div>
          )}
          {s.title === "Connect your browser profiles" && (
            <div style={{ marginTop: 12 }}>
              <ProfilesSetupStep />
            </div>
          )}
        </div>
      ) : (
        <div><small>{NEWS[0].version}</small><h2>What is new</h2><ul>{NEWS[0].items.map((x) => <li key={x}>{x}</li>)}</ul></div>
      )}
      <div className="tour-bar" aria-hidden="true">{TOUR.map((_, n) => <i key={n} data-on={n <= i || undefined} />)}</div>
      <div className="actions">
        <button ref={next} className="btn primary" onClick={() => (i === TOUR.length - 1 ? onDone() : setI(i + 1))}>{!s ? "Show me around" : i === TOUR.length - 1 ? "Done" : "Next"}</button>
        {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>Back</button>}
        {i < TOUR.length - 1 && <button className="btn ghost" onClick={onDone}>{s ? "Skip the tour" : "Close"}</button>}
      </div>
    </div>
  );
}
