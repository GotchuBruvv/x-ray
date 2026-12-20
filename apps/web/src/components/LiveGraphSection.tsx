import { useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  AGENTS,
  CONFLICT_WINDOW,
  DEMO_EVENTS,
  GRAPH_NODES,
  NODE_MAP,
  buildEnvelopePreview,
  formatTimeMs,
  type DemoEvent,
  type GraphNode,
} from '../data/demoEvents';
import { useReducedMotion } from '../hooks/useReducedMotion';

interface LiveGraphSectionProps {
  currentTimeMs: number;
  selectedEventId: string | null;
  onSelectEvent: (id: string) => void;
}

const CONFIDENCE_COLOR: Record<string, string> = {
  exact: '#3DFFA8',
  probable: '#3DD6F5',
  ambiguous: '#F5A35C',
  unknown: '#8A90A2',
};

function makeCurvePath(a: GraphNode, b: GraphNode): { d: string; mx: number; my: number } {
  const startX = a.x + (a.kind === 'agent' ? 66 : a.kind === 'file' ? 76 : 56);
  const endX = b.x - (b.kind === 'file' ? 76 : b.kind === 'process' ? 56 : 68);
  const dx = Math.max(46, Math.abs(endX - startX) * 0.45);
  const c1x = startX + dx;
  const c2x = endX - dx;
  const d = `M ${startX} ${a.y} C ${c1x} ${a.y}, ${c2x} ${b.y}, ${endX} ${b.y}`;
  // Cubic midpoint t=0.5
  const mx = 0.125 * startX + 0.375 * c1x + 0.375 * c2x + 0.125 * endX;
  const my = 0.125 * a.y + 0.375 * a.y + 0.375 * b.y + 0.125 * b.y;
  return { d, mx, my };
}

export function LiveGraphSection({
  currentTimeMs,
  selectedEventId,
  onSelectEvent,
}: LiveGraphSectionProps) {
  const reducedMotion = useReducedMotion();

  const { activeEvents, seenEvents, activeNodeIds, conflictActive } = useMemo(() => {
    const active: DemoEvent[] = [];
    const seen: DemoEvent[] = [];
    const nodeIds = new Set<string>();
    for (const ev of DEMO_EVENTS) {
      if (ev.startMs <= currentTimeMs) {
        seen.push(ev);
      }
      if (ev.startMs <= currentTimeMs && currentTimeMs <= ev.endMs) {
        active.push(ev);
        nodeIds.add(ev.from);
        nodeIds.add(ev.to);
        nodeIds.add(ev.agentId);
      }
    }
    const isConflict =
      currentTimeMs >= CONFLICT_WINDOW.startMs && currentTimeMs <= CONFLICT_WINDOW.endMs;
    return {
      activeEvents: active,
      seenEvents: seen,
      activeNodeIds: nodeIds,
      conflictActive: isConflict,
    };
  }, [currentTimeMs]);

  const inspectedEvent = useMemo(() => {
    if (selectedEventId) {
      const found = DEMO_EVENTS.find((e) => e.id === selectedEventId);
      if (found) return found;
    }
    return activeEvents[activeEvents.length - 1] ?? seenEvents[seenEvents.length - 1] ?? DEMO_EVENTS[0];
  }, [selectedEventId, activeEvents, seenEvents]);

  const envelope = useMemo(() => buildEnvelopePreview(inspectedEvent), [inspectedEvent]);

  return (
    <section id="graph" className="section">
      <div className="container">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '20px',
            marginBottom: '36px',
          }}
        >
          <div>
            <div className="eyebrow">
              <span className="eyebrow-index">01</span>
              <span>Live activity graph</span>
            </div>
            <h2 className="section-title">Agents, files, processes, hosts — one graph.</h2>
            <p className="section-lead">
              Every relationship is a typed edge backed by a normalized event envelope. Click any
              edge below or scrub the Flight Recorder to inspect what happened and how X-RAY knows.
            </p>
          </div>
          <span className="demo-pill">
            <span className="demo-dot" aria-hidden="true" />
            Illustrative demo data
          </span>
        </div>

        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="graph-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.7fr) minmax(0, 1fr)',
            gap: '16px',
            alignItems: 'stretch',
          }}
        >
          {/* Graph Canvas Panel */}
          <div
            className="panel panel-ticks"
            style={{
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              background: '#0A0C10',
            }}
          >
            {/* Panel header */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '12px 16px',
                borderBottom: '1px solid var(--border)',
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
                color: 'var(--muted)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="live-dot live-dot-pulse" aria-hidden="true" />
                <span>t = {formatTimeMs(currentTimeMs)}</span>
                <span style={{ color: 'var(--dim)' }}>|</span>
                <span>{activeEvents.length} active edges</span>
              </div>
              {conflictActive ? (
                <span
                  style={{
                    color: 'var(--conflict)',
                    border: '1px solid rgba(248,113,113,0.4)',
                    background: 'var(--conflict-soft)',
                    padding: '2px 8px',
                    borderRadius: '4px',
                  }}
                >
                  CONFLICT · {CONFLICT_WINDOW.fileLabel}
                </span>
              ) : (
                <span style={{ color: 'var(--dim)' }}>READS · WRITES · SPAWNS · CONNECTS_TO</span>
              )}
            </div>

            {/* Interactive SVG Graph */}
            <div style={{ flex: 1, padding: '12px', overflowX: 'auto' }}>
              <svg
                viewBox="0 0 920 430"
                role="img"
                aria-label="Illustrative directed activity graph connecting AI agents to files, processes, and remote hosts"
                style={{
                  width: '100%',
                  minWidth: '640px',
                  height: 'auto',
                  display: 'block',
                }}
              >
                <defs>
                  <pattern id="xray-dot-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                    <circle cx="1" cy="1" r="0.7" fill="rgba(255,255,255,0.08)" />
                  </pattern>
                </defs>
                <rect width="920" height="430" fill="url(#xray-dot-grid)" rx="6" />

                {/* Column labels */}
                {[
                  { x: 96, label: 'AGENTS' },
                  { x: 368, label: 'FILES' },
                  { x: 632, label: 'PROCESSES' },
                  { x: 836, label: 'HOSTS' },
                ].map((col) => (
                  <text
                    key={col.label}
                    x={col.x}
                    y={24}
                    textAnchor="middle"
                    fill="#5C6375"
                    fontFamily="JetBrains Mono, monospace"
                    fontSize="10"
                    letterSpacing="0.14em"
                  >
                    {col.label}
                  </text>
                ))}

                {/* Edges */}
                {DEMO_EVENTS.map((ev) => {
                  const a = NODE_MAP[ev.from];
                  const b = NODE_MAP[ev.to];
                  if (!a || !b) return null;
                  const { d, mx, my } = makeCurvePath(a, b);
                  const isActive = ev.startMs <= currentTimeMs && currentTimeMs <= ev.endMs;
                  const isSeen = ev.startMs <= currentTimeMs;
                  const isSelected = inspectedEvent.id === ev.id;
                  const isConflictEdge = Boolean(ev.conflictGroup && conflictActive && isActive);
                  const stroke = isConflictEdge ? '#F87171' : AGENTS[ev.agentId].color;

                  return (
                    <g
                      key={ev.id}
                      onClick={() => onSelectEvent(ev.id)}
                      style={{ cursor: 'pointer' }}
                      role="button"
                      tabIndex={0}
                      aria-label={`${ev.agentId} ${ev.verb} ${b.label}`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectEvent(ev.id);
                        }
                      }}
                    >
                      {/* Wide hit area */}
                      <path d={d} fill="none" stroke="transparent" strokeWidth={14} />

                      {/* Base line */}
                      <path
                        d={d}
                        fill="none"
                        stroke={isActive || isSelected ? stroke : 'rgba(255,255,255,0.1)'}
                        strokeOpacity={isActive ? 0.5 : isSelected ? 0.85 : isSeen ? 0.24 : 0.08}
                        strokeWidth={isSelected ? 2 : isActive ? 1.5 : 1}
                      />

                      {/* Animated pulse dash on active edges */}
                      {isActive && (
                        <path
                          d={d}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={isConflictEdge ? 2.2 : 1.75}
                          strokeDasharray="6 22"
                          strokeLinecap="round"
                          className="edge-flow"
                        />
                      )}

                      {/* Verb pill shown when active or selected */}
                      {(isActive || isSelected) && (
                        <g transform={`translate(${mx}, ${my})`}>
                          <rect
                            x={-36}
                            y={-9}
                            width={72}
                            height={18}
                            rx={4}
                            fill="#0D0F14"
                            stroke={stroke}
                            strokeOpacity={isSelected ? 0.9 : 0.45}
                            strokeWidth={1}
                          />
                          <text
                            x={0}
                            y={3.5}
                            textAnchor="middle"
                            fill={stroke}
                            fontFamily="JetBrains Mono, monospace"
                            fontSize="8.5"
                            fontWeight="600"
                            letterSpacing="0.06em"
                          >
                            {ev.verb}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Nodes */}
                {GRAPH_NODES.map((node) => {
                  const isActive = activeNodeIds.has(node.id);
                  const isConflictNode = conflictActive && node.id === CONFLICT_WINDOW.fileId;
                  const accent = isConflictNode
                    ? '#F87171'
                    : node.agentId
                      ? AGENTS[node.agentId].color
                      : isActive
                        ? '#3DFFA8'
                        : '#8A90A2';

                  const w =
                    node.kind === 'agent'
                      ? 132
                      : node.kind === 'file'
                        ? 152
                        : node.kind === 'process'
                          ? 112
                          : 136;
                  const h = 46;

                  return (
                    <g key={node.id} transform={`translate(${node.x - w / 2}, ${node.y - h / 2})`}>
                      <rect
                        width={w}
                        height={h}
                        rx={7}
                        fill={isActive || isConflictNode ? '#11151E' : '#0D0F14'}
                        stroke={
                          isConflictNode
                            ? 'rgba(248, 113, 113, 0.78)'
                            : isActive
                              ? accent
                              : 'rgba(255,255,255,0.12)'
                        }
                        strokeOpacity={isConflictNode ? 1 : isActive ? 0.7 : 1}
                        strokeWidth={isConflictNode || isActive ? 1.25 : 1}
                      />
                      <circle cx={12} cy={17} r={3.5} fill={accent} opacity={isActive || node.kind === 'agent' ? 1 : 0.45} />
                      <text
                        x={22}
                        y={20}
                        fill="#E8EAF0"
                        fontFamily="JetBrains Mono, monospace"
                        fontSize="10.5"
                        fontWeight="500"
                      >
                        {node.label}
                      </text>
                      <text
                        x={12}
                        y={35}
                        fill={isConflictNode ? '#F87171' : '#737A8E'}
                        fontFamily="JetBrains Mono, monospace"
                        fontSize="9"
                      >
                        {isConflictNode ? 'overlapping writes' : node.sublabel}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Live Normalized Envelope Inspector */}
          <div
            className="panel"
            style={{
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              background: '#090B0F',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderBottom: '1px solid var(--border)',
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>EVENT ENVELOPE</span>
              <span style={{ color: 'var(--dim)' }}>{inspectedEvent.id}</span>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px',
                padding: '12px 16px',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <span
                className="mono"
                style={{
                  fontSize: '10.5px',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  background: AGENTS[inspectedEvent.agentId].softBg,
                  color: AGENTS[inspectedEvent.agentId].color,
                }}
              >
                {inspectedEvent.agentId}
              </span>
              <span
                className="mono"
                style={{
                  fontSize: '10.5px',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  border: '1px solid var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                {inspectedEvent.classification}
              </span>
              <span
                className="mono"
                style={{
                  fontSize: '10.5px',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  border: `1px solid ${CONFIDENCE_COLOR[inspectedEvent.confidence]}44`,
                  color: CONFIDENCE_COLOR[inspectedEvent.confidence],
                }}
              >
                confidence: {inspectedEvent.confidence}
              </span>
            </div>

            <pre
              className="mono"
              style={{
                margin: 0,
                padding: '14px 16px',
                fontSize: '11px',
                lineHeight: 1.55,
                color: '#B7BDC9',
                overflowX: 'auto',
                flex: 1,
                maxHeight: '360px',
              }}
            >
              {JSON.stringify(envelope, null, 2)}
            </pre>

            <div
              className="mono"
              style={{
                padding: '10px 16px',
                borderTop: '1px solid var(--border)',
                fontSize: '10.5px',
                color: 'var(--dim)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <span>docs/EVENT_SCHEMA.md</span>
              <span style={{ color: 'var(--green)' }}>redacted: true</span>
            </div>
          </div>
        </motion.div>
      </div>

      <style>{`
        @media (max-width: 980px) {
          .graph-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </section>
  );
}
