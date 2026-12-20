import { motion } from 'framer-motion';
import { AlertTriangle } from 'lucide-react';
import {
  AGENT_LIST,
  CONFLICT_WINDOW,
  DEMO_EVENTS,
  TIMELINE_DURATION_MS,
  formatShortSec,
  type AgentId,
} from '../data/demoEvents';
import { useReducedMotion } from '../hooks/useReducedMotion';

interface MultiAgentLanesSectionProps {
  currentTimeMs: number;
  onJumpToTime: (ms: number) => void;
  onSelectEvent: (id: string) => void;
}

const LANE_LABEL_MAP: Record<string, string> = {
  'file-auth': 'jwt.ts',
  'file-routes': 'routes.ts',
  'file-schema': 'schema.prisma',
  'file-pkg': 'package.json',
  'proc-node': 'node.exe',
  'proc-pnpm': 'pnpm.cmd',
  'proc-git': 'git.exe',
  'host-anthropic': 'anthropic',
  'host-openai': 'openai',
  'host-npm': 'npmjs.org',
};

export function MultiAgentLanesSection({
  currentTimeMs,
  onJumpToTime,
  onSelectEvent,
}: MultiAgentLanesSectionProps) {
  const reducedMotion = useReducedMotion();
  const playheadPct = (currentTimeMs / TIMELINE_DURATION_MS) * 100;
  const conflictLeftPct = (CONFLICT_WINDOW.startMs / TIMELINE_DURATION_MS) * 100;
  const conflictWidthPct =
    ((CONFLICT_WINDOW.endMs - CONFLICT_WINDOW.startMs) / TIMELINE_DURATION_MS) * 100;

  return (
    <section id="lanes" className="section">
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
              <span className="eyebrow-index">04</span>
              <span>Multi-agent lanes</span>
            </div>
            <h2 className="section-title">Spot overlapping writes before they collide.</h2>
            <p className="section-lead">
              Run Claude Code, Codex, and Antigravity side by side without guessing who touched a
              file last. Parallel swimlanes expose overlapping edits on one shared clock.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onJumpToTime(CONFLICT_WINDOW.startMs + 2200)}
            className="btn btn-secondary btn-sm mono"
            style={{
              borderColor: 'rgba(248, 113, 113, 0.4)',
              color: '#FCA5A5',
              background: 'rgba(248, 113, 113, 0.08)',
              fontSize: '11.5px',
            }}
          >
            <AlertTriangle size={13} aria-hidden="true" />
            <span>Jump to conflict · 00:31.2s</span>
          </button>
        </div>

        <motion.div
          initial={reducedMotion ? false : { opacity: 0, x: -14 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="panel panel-ticks"
          style={{ overflowX: 'auto', background: '#0A0C10' }}
        >
          <div style={{ minWidth: '720px' }}>
            {/* Top time ruler */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '170px minmax(0, 1fr)',
                borderBottom: '1px solid var(--border)',
                background: '#080A0E',
              }}
            >
              <div
                className="mono"
                style={{
                  padding: '10px 16px',
                  fontSize: '10.5px',
                  color: 'var(--dim)',
                  borderRight: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                ACTOR LANE
              </div>
              <div
                className="mono"
                style={{
                  position: 'relative',
                  padding: '10px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '10.5px',
                  color: 'var(--dim)',
                }}
              >
                {[0, 15_000, 30_000, 45_000, 60_000].map((t) => (
                  <span key={t}>{formatShortSec(t)}</span>
                ))}
              </div>
            </div>

            {/* Swimlanes container with vertical conflict band + playhead */}
            <div style={{ position: 'relative' }}>
              {/* Conflict marker band across all lanes */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: '170px',
                  right: 0,
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${conflictLeftPct}%`,
                    width: `${conflictWidthPct}%`,
                    background:
                      'repeating-linear-gradient(-45deg, rgba(248,113,113,0.11), rgba(248,113,113,0.11) 6px, rgba(248,113,113,0.04) 6px, rgba(248,113,113,0.04) 12px)',
                    borderLeft: '1px solid rgba(248, 113, 113, 0.55)',
                    borderRight: '1px solid rgba(248, 113, 113, 0.55)',
                  }}
                >
                  <span
                    className="mono"
                    style={{
                      position: 'absolute',
                      top: '6px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      padding: '1px 6px',
                      borderRadius: '3px',
                      background: '#240E10',
                      border: '1px solid rgba(248,113,113,0.55)',
                      color: '#FCA5A5',
                      fontSize: '9px',
                      whiteSpace: 'nowrap',
                      letterSpacing: '0.06em',
                    }}
                  >
                    CONFLICT
                  </span>
                </div>

                {/* Synced playhead */}
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${playheadPct}%`,
                    width: '1.5px',
                    background: 'rgba(255,255,255,0.82)',
                    boxShadow: '0 0 8px rgba(255,255,255,0.45)',
                    zIndex: 5,
                  }}
                />
              </div>

              {/* Individual lanes */}
              {AGENT_LIST.map((agent, laneIdx) => {
                const events = DEMO_EVENTS.filter((e) => e.agentId === (agent.id as AgentId));
                const isLast = laneIdx === AGENT_LIST.length - 1;
                return (
                  <div
                    key={agent.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '170px minmax(0, 1fr)',
                      borderBottom: isLast ? 'none' : '1px solid var(--border)',
                    }}
                  >
                    <div
                      style={{
                        padding: '20px 16px',
                        borderRight: '1px solid var(--border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        background: 'rgba(255,255,255,0.01)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          style={{
                            width: '7px',
                            height: '7px',
                            borderRadius: '50%',
                            background: agent.color,
                          }}
                        />
                        <span style={{ fontSize: '13.5px', fontWeight: 500, color: 'var(--text)' }}>
                          {agent.label}
                        </span>
                      </div>
                      <span className="mono" style={{ fontSize: '10.5px', color: 'var(--dim)' }}>
                        pid {agent.pid} · {agent.adapter}
                      </span>
                    </div>

                    <div
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        onJumpToTime(Math.round(ratio * TIMELINE_DURATION_MS));
                      }}
                      style={{
                        position: 'relative',
                        height: '92px',
                        cursor: 'crosshair',
                      }}
                    >
                      {events.map((ev, i) => {
                        const left = (ev.startMs / TIMELINE_DURATION_MS) * 100;
                        const width = Math.max(
                          7,
                          ((ev.endMs - ev.startMs) / TIMELINE_DURATION_MS) * 100,
                        );
                        const rowTop = i % 2 === 0 ? 22 : 52;
                        const isConflict = Boolean(ev.conflictGroup);
                        const active =
                          ev.startMs <= currentTimeMs && currentTimeMs <= ev.endMs;
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectEvent(ev.id);
                              onJumpToTime(ev.startMs + 800);
                            }}
                            title={`${ev.verb} ${LANE_LABEL_MAP[ev.to] ?? ev.to} (${ev.detail})`}
                            className="mono"
                            style={{
                              position: 'absolute',
                              left: `${left}%`,
                              width: `${width}%`,
                              top: `${rowTop}px`,
                              height: '24px',
                              padding: '0 7px',
                              borderRadius: '4px',
                              border: `1px solid ${
                                isConflict ? 'rgba(248,113,113,0.75)' : `${agent.color}66`
                              }`,
                              background: isConflict
                                ? 'rgba(248,113,113,0.2)'
                                : active
                                  ? `${agent.color}30`
                                  : `${agent.color}16`,
                              color: isConflict ? '#FECACA' : agent.color,
                              fontSize: '10px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              overflow: 'hidden',
                              whiteSpace: 'nowrap',
                              cursor: 'pointer',
                              zIndex: 3,
                            }}
                          >
                            <span style={{ opacity: 0.72 }}>{ev.verb === 'CONNECTS_TO' ? 'NET' : ev.verb}</span>
                            <span style={{ color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {LANE_LABEL_MAP[ev.to] ?? ev.to}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </motion.div>

        <div
          className="mono"
          style={{
            marginTop: '12px',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '11px',
            color: 'var(--dim)',
          }}
        >
          <span>Illustrative demo data · click any bar to jump and inspect</span>
          <span style={{ color: '#FCA5A5' }}>
            {CONFLICT_WINDOW.summary}
          </span>
        </div>
      </div>
    </section>
  );
}
