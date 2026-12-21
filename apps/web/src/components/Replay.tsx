import { useEffect, useMemo, useRef, useState } from 'react';
import { AGENTS, AGENT_LIST, CONFLICT_WINDOW, DEMO_EVENTS, GRAPH_NODES, NODE_MAP, TIMELINE_DURATION_MS, type AgentId, type GraphNode } from '../data/demoEvents';
import { logo } from '../lib/logos';

/** One colour only, so each agent is told apart by its logo and its line. */
const DASH: Record<AgentId, string | undefined> = { 'claude-code': undefined, codex: '10 5', antigravity: '2 5' };
const HALF: Record<GraphNode['kind'], number> = { agent: 74, file: 86, process: 58, host: 82 };
const VERB = { READS: 'read', WRITES: 'changed', SPAWNS: 'started', CONNECTS_TO: 'connected to' } as const;
const START = 1500;

function edge(from: string, to: string) {
  const a = NODE_MAP[from], b = NODE_MAP[to];
  const x0 = a.x + HALF[a.kind], x1 = b.x - HALF[b.kind], dx = Math.max(30, (x1 - x0) * 0.5);
  return `M${x0} ${a.y}C${x0 + dx} ${a.y} ${x1 - dx} ${b.y} ${x1} ${b.y}`;
}
const pct = (ms: number) => `${(ms / TIMELINE_DURATION_MS) * 100}%`;

export function Replay() {
  const wrap = useRef<HTMLElement>(null);
  const [ms, setMs] = useState(START);

  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const b = wrap.current!.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, -b.top / (b.height - innerHeight)));
      setMs(Math.round((START + p * (TIMELINE_DURATION_MS - START)) / 50) * 50);
    };
    const on = () => { raf ||= requestAnimationFrame(read); };
    addEventListener('scroll', on, { passive: true }); addEventListener('resize', on);
    read();
    return () => { cancelAnimationFrame(raf); removeEventListener('scroll', on); removeEventListener('resize', on); };
  }, []);

  /** The slider moves the page, so there is only ever one position. */
  const seek = (v: number) => {
    const b = wrap.current!.getBoundingClientRect();
    scrollTo({ top: scrollY + b.top + ((v - START) / (TIMELINE_DURATION_MS - START)) * (b.height - innerHeight), behavior: 'instant' });
  };

  const { seen, active, touched } = useMemo(() => {
    const seen = DEMO_EVENTS.filter((e) => e.startMs <= ms);
    const active = seen.filter((e) => ms <= e.endMs);
    return { seen, active, touched: new Set(active.flatMap((e) => [e.from, e.to])) };
  }, [ms]);
  const clash = ms >= CONFLICT_WINDOW.startMs && ms <= CONFLICT_WINDOW.endMs;
  const sec = Math.floor(ms / 1000);

  return (
    <section className="replay" id="replay" ref={wrap} aria-labelledby="replay-h">
      <div className="stage">
        <div className="replay-text">
          <p className="tag"><b>[ 01 / 06 ]</b> Replay</p>
          <h2 id="replay-h" className="sr">Scroll to replay a minute of three agents working</h2>
          <p className="clock" aria-hidden="true">{String(sec).padStart(2, '0')}<span className="outline">sec</span></p>
          <input type="range" min={START} max={TIMELINE_DURATION_MS} step={500} value={ms} onChange={(e) => seek(Number(e.target.value))} aria-label="Replay position" aria-valuetext={`${sec} seconds`} style={{ '--p': pct(ms) } as React.CSSProperties} />
          <ol className="log">
            {seen.slice(-4).reverse().map((e) => (
              <li key={e.id} data-now={ms <= e.endMs || undefined}>
                <img src={logo(e.agentId)} width="18" height="18" alt="" />
                <span>{AGENTS[e.agentId].label} {VERB[e.verb]} <b>{NODE_MAP[e.to].label}</b></span>
                <time>{String(Math.floor(e.startMs / 1000)).padStart(2, '0')}s</time>
              </li>
            ))}
          </ol>
          <p className="clash" data-on={clash || undefined}>Two agents are changing the same file</p>
        </div>

        <figure className="frame graph">
          <figcaption><span>Example session</span><span>{seen.length} of {DEMO_EVENTS.length} events</span></figcaption>
          <svg viewBox="0 0 930 430" role="img" aria-label="Graph of agents, files, programs and websites, drawn as the replay advances">
            {seen.map((e) => <path key={e.id} d={edge(e.from, e.to)} className="edge" strokeDasharray={DASH[e.agentId]} data-now={active.includes(e) || undefined} />)}
            {GRAPH_NODES.map((n) => {
              const w = HALF[n.kind], h = n.kind === 'agent' ? 24 : 17;
              const hot = clash && n.id === CONFLICT_WINDOW.fileId;
              return (
                <g key={n.id} className="node" transform={`translate(${n.x} ${n.y})`} data-seen={seen.some((e) => e.from === n.id || e.to === n.id) || n.kind === 'agent' || undefined} data-now={touched.has(n.id) || undefined}>
                  {hot && <rect x={-w - 6} y={-h - 6} width={2 * w + 12} height={2 * h + 12} className="hot" />}
                  <rect x={-w} y={-h} width={2 * w} height={2 * h} />
                  {n.agentId && <image href={logo(n.agentId)} x={-w + 10} y={-10} width="20" height="20" />}
                  <text x={n.agentId ? -w + 38 : 0} y="4" textAnchor={n.agentId ? 'start' : 'middle'}>{n.agentId ? AGENTS[n.agentId].label : n.label}</text>
                </g>
              );
            })}
          </svg>
          <div className="lanes" aria-hidden="true">
            {AGENT_LIST.map((a) => (
              <div key={a.id} className="lane"><span>{a.label}</span><div>
                {DEMO_EVENTS.filter((e) => e.agentId === a.id).map((e) => <i key={e.id} data-w={e.verb === 'WRITES' || undefined} data-past={e.startMs <= ms || undefined} style={{ left: pct(e.startMs), width: pct(e.endMs - e.startMs) }} />)}
                <b style={{ left: pct(ms) }} />
              </div></div>
            ))}
          </div>
        </figure>
      </div>
    </section>
  );
}
