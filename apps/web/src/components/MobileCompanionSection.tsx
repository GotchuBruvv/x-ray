import { motion } from 'framer-motion';
import { Lock, QrCode, Smartphone } from 'lucide-react';
import { useReducedMotion } from '../hooks/useReducedMotion';

const PHONE_LANES = [
  {
    name: 'claude-code',
    color: '#F5A35C',
    action: 'WRITES routes.ts',
    confidence: 'exact',
    bars: [12, 34, 62, 86],
  },
  {
    name: 'codex',
    color: '#3DD6F5',
    action: 'WRITES routes.ts',
    confidence: 'exact',
    bars: [22, 46, 62, 78],
  },
  {
    name: 'antigravity',
    color: '#9B7BFF',
    action: 'SPAWNS git.exe',
    confidence: 'exact',
    bars: [18, 42, 70, 92],
  },
];

export function MobileCompanionSection() {
  const reducedMotion = useReducedMotion();

  return (
    <section id="mobile" className="section">
      <div className="container">
        <div
          className="mobile-layout"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 0.95fr)',
            gap: '56px',
            alignItems: 'center',
          }}
        >
          <div>
            <div className="eyebrow">
              <span className="eyebrow-index">06</span>
              <span>Mobile companion</span>
            </div>
            <h2 className="section-title">Keep an eye on long runs from across the room.</h2>
            <p className="section-lead">
              Pair a phone directly to your desktop session for live read-only lanes and conflict
              alerts while agents keep working.
            </p>

            <div
              style={{
                marginTop: '28px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              {[
                {
                  icon: Lock,
                  title: 'Encrypted pairing, read-only by default',
                  desc: 'End-to-end encrypted link between your phone and desktop host. No write actions, no remote shell.',
                },
                {
                  icon: QrCode,
                  title: 'No account required',
                  desc: 'Pair directly with a one-time local token. Revoke the paired device in one click.',
                },
                {
                  icon: Smartphone,
                  title: 'Live lane status & conflict pings',
                  desc: 'See which agent is active, whether a write collided, and when a run finishes.',
                },
              ].map((row) => {
                const Icon = row.icon;
                return (
                  <div
                    key={row.title}
                    style={{
                      display: 'flex',
                      gap: '14px',
                      alignItems: 'flex-start',
                      padding: '14px 16px',
                      borderRadius: '10px',
                      border: '1px solid var(--border)',
                      background: '#0A0C10',
                    }}
                  >
                    <Icon
                      size={16}
                      style={{ color: 'var(--cyan)', marginTop: '3px', flexShrink: 0 }}
                      aria-hidden="true"
                    />
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text)' }}>
                        {row.title}
                      </div>
                      <div style={{ marginTop: '3px', fontSize: '13px', color: 'var(--muted)' }}>
                        {row.desc}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* CSS-built phone hardware mockup */}
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 26, rotate: 1.5 }}
              whileInView={{ opacity: 1, y: 0, rotate: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              style={{
                position: 'relative',
                width: '296px',
                borderRadius: '42px',
                padding: '10px',
                background:
                  'linear-gradient(155deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.04) 45%, rgba(255,255,255,0.1) 100%)',
                boxShadow:
                  '0 32px 80px rgba(0,0,0,0.65), 0 0 0 1px rgba(255,255,255,0.06)',
              }}
            >
              {/* Screen bezel */}
              <div
                style={{
                  borderRadius: '33px',
                  background: '#07080B',
                  border: '1px solid rgba(255,255,255,0.07)',
                  padding: '14px 16px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                  minHeight: '530px',
                }}
              >
                {/* Dynamic island / status bar */}
                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '10px',
                    color: 'var(--text-secondary)',
                    padding: '0 4px',
                  }}
                >
                  <span>09:41</span>
                  <div
                    aria-hidden="true"
                    style={{
                      width: '74px',
                      height: '20px',
                      borderRadius: '999px',
                      background: '#030405',
                      border: '1px solid rgba(255,255,255,0.06)',
                    }}
                  />
                  <span style={{ color: 'var(--green)' }}>E2EE</span>
                </div>

                {/* App header */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: '4px',
                  }}
                >
                  <div>
                    <div
                      className="mono"
                      style={{ fontSize: '10px', color: 'var(--dim)', letterSpacing: '0.08em' }}
                    >
                      HOST · WS01
                    </div>
                    <div style={{ fontSize: '17px', fontWeight: 600, letterSpacing: '-0.02em' }}>
                      Live lanes
                    </div>
                  </div>
                  <span
                    className="mono"
                    style={{
                      fontSize: '9.5px',
                      padding: '3px 7px',
                      borderRadius: '999px',
                      border: '1px solid rgba(61,255,168,0.3)',
                      background: 'rgba(61,255,168,0.08)',
                      color: 'var(--green)',
                    }}
                  >
                    read-only
                  </span>
                </div>

                {/* Conflict banner */}
                <div
                  className="mono"
                  style={{
                    padding: '10px 11px',
                    borderRadius: '10px',
                    border: '1px solid rgba(248,113,113,0.45)',
                    background: 'rgba(248,113,113,0.1)',
                    fontSize: '10.5px',
                    color: '#FECACA',
                    lineHeight: 1.45,
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: '2px' }}>CONFLICT · 00:31.2s</div>
                  <div style={{ opacity: 0.85 }}>2 agents writing apps/api/routes.ts</div>
                </div>

                {/* Mini lanes */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {PHONE_LANES.map((lane) => (
                    <div
                      key={lane.name}
                      style={{
                        padding: '11px',
                        borderRadius: '10px',
                        border: '1px solid var(--border)',
                        background: '#0D0F14',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: '8px',
                        }}
                      >
                        <span
                          className="mono"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontSize: '11px',
                            color: 'var(--text)',
                            fontWeight: 500,
                          }}
                        >
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              background: lane.color,
                            }}
                          />
                          {lane.name}
                        </span>
                        <span className="mono" style={{ fontSize: '9.5px', color: 'var(--green)' }}>
                          {lane.confidence}
                        </span>
                      </div>
                      <div
                        style={{
                          position: 'relative',
                          height: '8px',
                          borderRadius: '4px',
                          background: '#07080B',
                          border: '1px solid rgba(255,255,255,0.05)',
                          overflow: 'hidden',
                          marginBottom: '7px',
                        }}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            left: `${lane.bars[0]}%`,
                            width: `${lane.bars[1] - lane.bars[0]}%`,
                            top: 0,
                            bottom: 0,
                            background: `${lane.color}55`,
                          }}
                        />
                        <div
                          style={{
                            position: 'absolute',
                            left: `${lane.bars[2]}%`,
                            width: `${lane.bars[3] - lane.bars[2]}%`,
                            top: 0,
                            bottom: 0,
                            background: lane.color,
                          }}
                        />
                      </div>
                      <div className="mono" style={{ fontSize: '10px', color: 'var(--muted)' }}>
                        {lane.action}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Footer disclaimer inside phone */}
                <div
                  className="mono"
                  style={{
                    marginTop: 'auto',
                    textAlign: 'center',
                    fontSize: '9.5px',
                    color: 'var(--dim)',
                    paddingTop: '6px',
                  }}
                >
                  Illustrative demo data · encrypted link
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </div>

      <style>{`
        @media (max-width: 880px) {
          .mobile-layout {
            grid-template-columns: 1fr !important;
            gap: 40px !important;
          }
        }
      `}</style>
    </section>
  );
}
