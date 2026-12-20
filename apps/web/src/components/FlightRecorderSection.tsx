import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import {
  AGENTS,
  CONFLICT_WINDOW,
  DEMO_EVENTS,
  SPEED_OPTIONS,
  TIMELINE_DURATION_MS,
  formatShortSec,
  formatTimeMs,
  type SpeedOption,
} from '../data/demoEvents';
import { useReducedMotion } from '../hooks/useReducedMotion';

interface FlightRecorderSectionProps {
  currentTimeMs: number;
  isPlaying: boolean;
  speed: SpeedOption;
  selectedEventId: string | null;
  onTimeChange: (ms: number) => void;
  onTogglePlay: () => void;
  onSpeedChange: (speed: SpeedOption) => void;
  onReset: () => void;
  onSelectEvent: (id: string) => void;
}

export function FlightRecorderSection({
  currentTimeMs,
  isPlaying,
  speed,
  selectedEventId,
  onTimeChange,
  onTogglePlay,
  onSpeedChange,
  onReset,
  onSelectEvent,
}: FlightRecorderSectionProps) {
  const reducedMotion = useReducedMotion();
  const progressPct = (currentTimeMs / TIMELINE_DURATION_MS) * 100;
  const conflictLeftPct = (CONFLICT_WINDOW.startMs / TIMELINE_DURATION_MS) * 100;
  const conflictWidthPct =
    ((CONFLICT_WINDOW.endMs - CONFLICT_WINDOW.startMs) / TIMELINE_DURATION_MS) * 100;

  const recentEvents = useMemo(() => {
    return DEMO_EVENTS.filter((e) => e.startMs <= currentTimeMs)
      .slice(-5)
      .reverse();
  }, [currentTimeMs]);

  return (
    <section id="recorder" className="section section-tight">
      <div className="container">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '20px',
            marginBottom: '28px',
          }}
        >
          <div>
            <div className="eyebrow">
              <span className="eyebrow-index">02</span>
              <span>Flight recorder</span>
            </div>
            <h2 className="section-title">Scrub any session at 1x to 20x.</h2>
            <p className="section-lead">
              The timeline below drives the activity graph above and the swimlanes below. Replay
              fast to find where two agents collided, then step down to 1x to inspect each call.
            </p>
          </div>
          <span className="demo-pill">
            <span className="demo-dot" aria-hidden="true" />
            Synced illustrative timeline
          </span>
        </div>

        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="panel panel-ticks"
          style={{ padding: '20px 22px', background: '#0A0C10' }}
        >
          {/* Transport bar */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '14px',
              marginBottom: '20px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
                className="btn btn-primary btn-sm"
                style={{ minWidth: '88px' }}
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => onTimeChange(Math.max(0, currentTimeMs - 2500))}
                aria-label="Step back 2.5 seconds"
                className="btn btn-secondary btn-sm"
                style={{ width: 34, padding: 0 }}
              >
                <SkipBack size={14} />
              </button>
              <button
                type="button"
                onClick={() =>
                  onTimeChange(Math.min(TIMELINE_DURATION_MS, currentTimeMs + 2500))
                }
                aria-label="Step forward 2.5 seconds"
                className="btn btn-secondary btn-sm"
                style={{ width: 34, padding: 0 }}
              >
                <SkipForward size={14} />
              </button>
              <button
                type="button"
                onClick={onReset}
                aria-label="Reset replay to start"
                className="btn btn-secondary btn-sm"
                style={{ width: 34, padding: 0 }}
              >
                <RotateCcw size={13} />
              </button>

              <div
                className="mono"
                style={{
                  marginLeft: '8px',
                  fontSize: '13px',
                  color: 'var(--text)',
                }}
              >
                <span>{formatTimeMs(currentTimeMs)}</span>
                <span style={{ color: 'var(--dim)' }}> / 01:00.000</span>
              </div>
            </div>

            {/* Speed chips */}
            <div
              role="group"
              aria-label="Playback speed"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '4px',
                padding: '3px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: '#07080B',
              }}
            >
              {SPEED_OPTIONS.map((opt) => {
                const active = opt === speed;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onSpeedChange(opt)}
                    aria-pressed={active}
                    className="mono"
                    style={{
                      height: '26px',
                      padding: '0 9px',
                      borderRadius: '5px',
                      border: active ? '1px solid rgba(255,255,255,0.22)' : '1px solid transparent',
                      background: active ? 'rgba(255,255,255,0.1)' : 'transparent',
                      color: active ? '#FFFFFF' : 'var(--muted)',
                      fontSize: '11.5px',
                      fontWeight: active ? 600 : 400,
                      cursor: 'pointer',
                      transition: 'background-color 120ms ease, color 120ms ease',
                    }}
                  >
                    {opt}x
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrubber track with colored event ticks & conflict window */}
          <div style={{ position: 'relative', paddingTop: '12px', paddingBottom: '8px' }}>
            <div
              aria-hidden="true"
              style={{
                position: 'relative',
                height: '40px',
                borderRadius: '7px',
                border: '1px solid var(--border)',
                background: '#07080B',
                overflow: 'hidden',
              }}
            >
              {/* Conflict window highlight */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${conflictLeftPct}%`,
                  width: `${conflictWidthPct}%`,
                  background: 'rgba(248, 113, 113, 0.14)',
                  borderLeft: '1px solid rgba(248, 113, 113, 0.45)',
                  borderRight: '1px solid rgba(248, 113, 113, 0.45)',
                }}
              />

              {/* Played fill */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  width: `${progressPct}%`,
                  background: 'linear-gradient(90deg, rgba(61,214,245,0.06), rgba(232,234,240,0.09))',
                }}
              />

              {/* Event ticks grouped into 3 subtle horizontal rows */}
              {DEMO_EVENTS.map((ev) => {
                const left = (ev.startMs / TIMELINE_DURATION_MS) * 100;
                const width = Math.max(0.8, ((ev.endMs - ev.startMs) / TIMELINE_DURATION_MS) * 100);
                const top =
                  ev.agentId === 'claude-code' ? 7 : ev.agentId === 'codex' ? 17 : 27;
                const color = ev.conflictGroup ? '#F87171' : AGENTS[ev.agentId].color;
                return (
                  <div
                    key={ev.id}
                    style={{
                      position: 'absolute',
                      left: `${left}%`,
                      width: `${width}%`,
                      top: `${top}px`,
                      height: '5px',
                      borderRadius: '2px',
                      background: color,
                      opacity: ev.startMs <= currentTimeMs ? 0.92 : 0.28,
                    }}
                  />
                );
              })}

              {/* Playhead vertical hairline */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${progressPct}%`,
                  width: '1.5px',
                  background: '#FFFFFF',
                  boxShadow: '0 0 10px rgba(255,255,255,0.6)',
                }}
              />
            </div>

            {/* Interactive range overlay */}
            <input
              type="range"
              min={0}
              max={TIMELINE_DURATION_MS}
              step={100}
              value={currentTimeMs}
              onChange={(e) => onTimeChange(Number(e.target.value))}
              aria-label="Flight recorder timeline position in milliseconds"
              className="scrubber-input"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: '14px',
                height: '38px',
              }}
            />

            {/* Ruler labels */}
            <div
              className="mono"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginTop: '8px',
                fontSize: '10.5px',
                color: 'var(--dim)',
              }}
            >
              {[0, 15_000, 30_000, 45_000, 60_000].map((t) => (
                <span key={t}>{formatShortSec(t)}</span>
              ))}
            </div>
          </div>

          {/* Rolling event tail */}
          <div
            style={{
              marginTop: '16px',
              borderTop: '1px solid var(--border)',
              paddingTop: '14px',
            }}
          >
            <div
              className="mono"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '10.5px',
                color: 'var(--dim)',
                marginBottom: '8px',
                letterSpacing: '0.06em',
              }}
            >
              <span>RECENT EVENTS UP TO PLAYHEAD</span>
              <span>{DEMO_EVENTS.filter((e) => e.startMs <= currentTimeMs).length} / {DEMO_EVENTS.length}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {recentEvents.length === 0 ? (
                <div
                  className="mono"
                  style={{ fontSize: '12px', color: 'var(--dim)', padding: '8px 0' }}
                >
                  Move playhead past 00:01.200 to view illustrative events.
                </div>
              ) : (
                recentEvents.map((ev) => {
                  const selected = selectedEventId === ev.id;
                  const agent = AGENTS[ev.agentId];
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => onSelectEvent(ev.id)}
                      className="mono event-row"
                      style={{
                        width: '100%',
                        display: 'grid',
                        gridTemplateColumns: '74px 96px 96px minmax(0, 1fr) 84px',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '7px 10px',
                        borderRadius: '6px',
                        border: selected
                          ? `1px solid ${agent.color}55`
                          : '1px solid transparent',
                        background: selected ? 'rgba(255,255,255,0.045)' : 'transparent',
                        fontSize: '11.5px',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ color: 'var(--dim)' }}>{formatShortSec(ev.startMs)}</span>
                      <span style={{ color: agent.color }}>{ev.agentId}</span>
                      <span style={{ color: ev.conflictGroup ? 'var(--conflict)' : 'var(--text-secondary)' }}>
                        {ev.verb}
                      </span>
                      <span
                        style={{
                          color: 'var(--muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {ev.detail}
                      </span>
                      <span
                        style={{
                          textAlign: 'right',
                          color:
                            ev.confidence === 'exact'
                              ? 'var(--green)'
                              : ev.confidence === 'probable'
                                ? 'var(--cyan)'
                                : ev.confidence === 'ambiguous'
                                  ? 'var(--amber)'
                                  : 'var(--dim)',
                        }}
                      >
                        {ev.confidence}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </motion.div>
      </div>

      <style>{`
        @media (max-width: 720px) {
          .event-row {
            grid-template-columns: 58px 88px minmax(0, 1fr) !important;
          }
          .event-row > span:nth-child(4),
          .event-row > span:nth-child(5) {
            display: none;
          }
        }
      `}</style>
    </section>
  );
}
