import { useState } from 'react';
import { motion } from 'framer-motion';
import { useReducedMotion } from '../hooks/useReducedMotion';

type ConfidenceKey = 'exact' | 'probable' | 'ambiguous' | 'unknown';
type ClassKey = 'provider-reported' | 'os-observed' | 'inferred';

const CONFIDENCE_ROWS: {
  key: ConfidenceKey;
  color: string;
  bars: number;
  summary: string;
}[] = [
  {
    key: 'exact',
    color: '#3DFFA8',
    bars: 4,
    summary: 'Verified identity and resource attribution — no guessing required.',
  },
  {
    key: 'probable',
    color: '#3DD6F5',
    bars: 3,
    summary: 'Strong timing or parent-child match with minor correlation uncertainty.',
  },
  {
    key: 'ambiguous',
    color: '#F5A35C',
    bars: 2,
    summary: 'Multiple plausible actors or shared sockets could own the event.',
  },
  {
    key: 'unknown',
    color: '#8A90A2',
    bars: 1,
    summary: 'Activity happened, but attribution data was missing or unavailable.',
  },
];

const CLASS_COLS: { key: ClassKey; label: string; desc: string }[] = [
  {
    key: 'provider-reported',
    label: 'provider-reported',
    desc: 'Emitted directly by an agent hook or JSON stream.',
  },
  {
    key: 'os-observed',
    label: 'os-observed',
    desc: 'Captured from kernel ETW or OS process/file/network APIs.',
  },
  {
    key: 'inferred',
    label: 'inferred',
    desc: 'Correlated heuristically when direct links are absent.',
  },
];

const MATRIX: Record<ConfidenceKey, Record<ClassKey, string>> = {
  exact: {
    'provider-reported': 'Hook tool_use_id paired with explicit path argument.',
    'os-observed': 'ETW file.write tied to verified process_key (device:pid:start_ms).',
    inferred: 'Never assigned exact without direct OS or hook proof.',
  },
  probable: {
    'provider-reported': 'Imported transcript entry matched to an authorized repo root.',
    'os-observed': 'Snapshot poll caught child ppid within 250ms of tool.start.',
    inferred: 'Socket polled during an active single-agent model turn.',
  },
  ambiguous: {
    'provider-reported': 'Relative path matches more than one open workspace folder.',
    'os-observed': 'Short-lived helper process exited before image metadata resolved.',
    inferred: 'Shared child socket pool could belong to parallel tasks.',
  },
  unknown: {
    'provider-reported': 'Adapter reported an opaque tool with no resource target.',
    'os-observed': 'Unattributed FileSystemWatcher mtime touch inside root.',
    inferred: 'Capture gap detected; surrounding context could not be linked.',
  },
};

export function EvidenceSection() {
  const reducedMotion = useReducedMotion();
  const [selected, setSelected] = useState<{ row: ConfidenceKey; col: ClassKey }>({
    row: 'exact',
    col: 'os-observed',
  });

  return (
    <section id="evidence" className="section">
      <div className="container">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '20px',
            marginBottom: '40px',
          }}
        >
          <div>
            <div className="eyebrow">
              <span className="eyebrow-index">03</span>
              <span>Evidence, not guesses</span>
            </div>
            <h2 className="section-title">Every edge carries how it was known.</h2>
            <p className="section-lead">
              Most agent dashboards flatten guesswork into certainty. X-RAY records both the
              evidence source and the confidence level on every normalized envelope — and marks
              ambiguity openly.
            </p>
          </div>
          <div className="mono" style={{ fontSize: '11px', color: 'var(--dim)' }}>
            also in schema: unavailable · fixture
          </div>
        </div>

        {/* Confidence x Classification Matrix */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, clipPath: 'inset(0 0 100% 0)' }}
          whileInView={{ opacity: 1, clipPath: 'inset(0 0 0% 0)' }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="panel"
          style={{ overflowX: 'auto', background: '#0A0C10' }}
        >
          <div
            style={{
              minWidth: '760px',
              display: 'grid',
              gridTemplateColumns: '210px repeat(3, minmax(0, 1fr))',
            }}
          >
            {/* Header corner */}
            <div
              className="mono"
              style={{
                padding: '16px 18px',
                borderBottom: '1px solid var(--border)',
                borderRight: '1px solid var(--border)',
                fontSize: '10.5px',
                letterSpacing: '0.1em',
                color: 'var(--dim)',
                display: 'flex',
                alignItems: 'flex-end',
              }}
            >
              CONFIDENCE \ SOURCE
            </div>

            {CLASS_COLS.map((col, idx) => (
              <div
                key={col.key}
                style={{
                  padding: '16px 18px',
                  borderBottom: '1px solid var(--border)',
                  borderRight: idx < 2 ? '1px solid var(--border)' : 'none',
                }}
              >
                <div
                  className="mono"
                  style={{ fontSize: '12px', color: 'var(--text)', fontWeight: 500 }}
                >
                  {col.label}
                </div>
                <p style={{ margin: '6px 0 0', fontSize: '12.5px', color: 'var(--muted)', lineHeight: 1.45 }}>
                  {col.desc}
                </p>
              </div>
            ))}

            {/* Matrix Rows */}
            {CONFIDENCE_ROWS.map((row, rIdx) => {
              const isLast = rIdx === CONFIDENCE_ROWS.length - 1;
              return (
                <div key={row.key} style={{ display: 'contents' }}>
                  <div
                    style={{
                      padding: '18px',
                      borderBottom: isLast ? 'none' : '1px solid var(--border)',
                      borderRight: '1px solid var(--border)',
                      background: selected.row === row.key ? 'rgba(255,255,255,0.025)' : 'transparent',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <span
                        className="mono"
                        style={{ fontSize: '12.5px', fontWeight: 600, color: row.color }}
                      >
                        {row.key}
                      </span>
                      <span
                        aria-hidden="true"
                        style={{ display: 'inline-flex', gap: '3px', alignItems: 'flex-end' }}
                      >
                        {[1, 2, 3, 4].map((n) => (
                          <span
                            key={n}
                            style={{
                              width: '3px',
                              height: `${5 + n * 2.5}px`,
                              borderRadius: '1px',
                              background: n <= row.bars ? row.color : 'rgba(255,255,255,0.1)',
                            }}
                          />
                        ))}
                      </span>
                    </div>
                    <p style={{ margin: '8px 0 0', fontSize: '12px', color: 'var(--muted)', lineHeight: 1.45 }}>
                      {row.summary}
                    </p>
                  </div>

                  {CLASS_COLS.map((col, cIdx) => {
                    const active = selected.row === row.key && selected.col === col.key;
                    const neverCell = row.key === 'exact' && col.key === 'inferred';
                    return (
                      <button
                        key={`${row.key}-${col.key}`}
                        type="button"
                        onClick={() => setSelected({ row: row.key, col: col.key })}
                        aria-pressed={active}
                        style={{
                          padding: '18px',
                          textAlign: 'left',
                          border: 0,
                          borderBottom: isLast ? 'none' : '1px solid var(--border)',
                          borderRight: cIdx < 2 ? '1px solid var(--border)' : 'none',
                          background: active ? `${row.color}12` : 'transparent',
                          boxShadow: active ? `inset 0 0 0 1px ${row.color}66` : 'none',
                          cursor: 'pointer',
                          transition: 'background-color 140ms ease',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: '10px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '13px',
                            lineHeight: 1.5,
                            color: neverCell ? 'var(--dim)' : active ? 'var(--text)' : 'var(--text-secondary)',
                          }}
                        >
                          {MATRIX[row.key][col.key]}
                        </span>
                        <span
                          className="mono"
                          style={{
                            fontSize: '10px',
                            color: active ? row.color : 'var(--dim)',
                          }}
                        >
                          {col.key} / {row.key}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </motion.div>

        {/* Active selection readout strip */}
        <div
          className="mono"
          style={{
            marginTop: '14px',
            padding: '12px 16px',
            borderRadius: '8px',
            border: '1px solid var(--border)',
            background: '#090B0F',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '11.5px',
            color: 'var(--muted)',
          }}
        >
          <span>
            evidence: {'{'} classification: <strong style={{ color: 'var(--text)' }}>&quot;{selected.col}&quot;</strong>, confidence:{' '}
            <strong
              style={{
                color: CONFIDENCE_ROWS.find((r) => r.key === selected.row)?.color ?? 'var(--text)',
              }}
            >
              &quot;{selected.row}&quot;
            </strong>{' '}
            {'}'}
          </span>
          <span style={{ color: 'var(--dim)' }}>process_key never relies on PID alone</span>
        </div>
      </div>
    </section>
  );
}
