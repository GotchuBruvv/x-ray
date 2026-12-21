import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { logo } from '../lib/logos';

/** An example afternoon: who leads, who helps, and where the lead passes the work on. Minutes from the start. */
const LEN = 300, STEP = 1.1;
const WHO = [
  { id: 'claude-code', name: 'Claude Code', lead: [[0, 96], [262, 300]], help: [], from: 22, full: 96, reset: 262 },
  { id: 'codex', name: 'Codex', lead: [[96, 196]], help: [[14, 60], [70, 92]], from: 8, full: 196, reset: 999 },
  { id: 'antigravity', name: 'Antigravity', lead: [[196, 242]], help: [[34, 88], [120, 170]], from: 4, full: 242, reset: 999 },
] as const;
const TASKS = [18, 40, 58, 84, 110, 131, 152, 178, 205, 226, 270, 290];
const NOTE: [number, string][] = [[0, 'Claude Code leads. Codex and Antigravity work beside it.'], [96, 'Claude Code reached 98%. Codex takes over with the same list.'], [196, 'Codex reached 98%. Antigravity takes over.'], [242, 'Every limit is used up. X-RAY waits for the first one to start again.'], [262, 'Claude Code has a new limit and carries on.']];
const used = (w: (typeof WHO)[number], t: number) => t >= w.reset ? Math.min(98, (t - w.reset) * 0.5) : Math.min(98, w.from + (98 - w.from) * (t / w.full) ** 1.15);
const at = (m: number) => `${(m / LEN) * 100}%`;

export function Relay() {
  const reduced = useReducedMotion(), box = useRef<HTMLElement>(null);
  const [t, setT] = useState(108), [held, setHeld] = useState(false);
  useEffect(() => {
    if (reduced || held) return;
    let seen = false;
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; }); io.observe(box.current!);
    const id = setInterval(() => { if (seen) setT((x) => (x + STEP > LEN + 25 ? 0 : x + STEP)); }, 60);
    return () => { clearInterval(id); io.disconnect(); };
  }, [reduced, held]);
  const now = Math.min(t, LEN), done = TASKS.filter((x) => x <= now).length, share = Math.round((done / TASKS.length) * 100);
  const lead = WHO.find((w) => w.lead.some(([a, b]) => now >= a && now < b)) ?? (now >= 262 ? WHO[0] : null);
  return (
    <figure className="frame relay" ref={box}>
      <figcaption><span>Example</span><span>{done} of {TASKS.length} tasks</span></figcaption>
      <div className="relay-top"><b>{share}%</b><p aria-live="off">{NOTE.filter(([m]) => m <= now).at(-1)![1]}</p></div>
      <div className="relay-rows">
        {WHO.map((w) => { const u = Math.round(used(w, now)); return (
          <div key={w.id} className="relay-row" data-lead={lead === w || undefined}>
            <img src={logo(w.id)} width="26" height="26" alt="" /><span>{w.name}</span>
            <div className="relay-lane" aria-hidden="true">
              {w.help.map(([a, b]) => <i key={a} style={{ left: at(a), width: at(b - a) }} data-past={a <= now || undefined} />)}
              {w.lead.map(([a, b]) => <i key={a} className="lead-part" style={{ left: at(a), width: at(b - a) }} data-past={a <= now || undefined}><em style={{ width: `${Math.max(0, Math.min(1, (now - a) / (b - a))) * 100}%` }} /></i>)}
              <u style={{ left: at(now) }} />
            </div>
            <small>{u}% used</small>
          </div>); })}
      </div>
      <div className="relay-foot"><input type="range" min={0} max={LEN} value={now} onChange={(e) => { setHeld(true); setT(Number(e.target.value)); }} aria-label="Move through the example" aria-valuetext={NOTE.filter(([m]) => m <= now).at(-1)![1]} style={{ '--p': at(now) } as React.CSSProperties} /><span><i className="key solid" /> Leads</span><span><i className="key" /> Helps</span></div>
    </figure>
  );
}
