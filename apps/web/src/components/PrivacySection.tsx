import { motion } from 'framer-motion';
import { EyeOff, HardDrive, Lock, ShieldCheck } from 'lucide-react';
import { useReducedMotion } from '../hooks/useReducedMotion';

const PRIVACY_PILLARS = [
  {
    icon: HardDrive,
    tag: 'LOCAL-FIRST',
    title: 'Nothing leaves your machine.',
    body: 'Collection, indexing, graph state, and replay run locally on your desktop. There is no cloud collector, telemetry beacon, or upload pipeline.',
  },
  {
    icon: Lock,
    tag: 'CONTENT_RETAINED: FALSE',
    title: 'Metadata only — never file contents.',
    body: 'X-RAY records authorized paths, operation verbs, byte counts, and exit codes. File bodies are never stored. The optional diff viewer reads one file only when you ask.',
  },
  {
    icon: ShieldCheck,
    tag: 'INGEST REDACTION',
    title: 'Secrets scrubbed before storage.',
    body: 'Environment variables, cookies, auth headers, and token-shaped strings (Bearer, sk-…, ghp_…, --token=, KEY=) are redacted at ingest.',
  },
  {
    icon: EyeOff,
    tag: 'HONEST BOUNDARY',
    title: 'No chain-of-thought claims.',
    body: 'X-RAY observes real OS side effects and provider-reported events. It does not claim to read or reconstruct hidden model reasoning.',
  },
];

export function PrivacySection() {
  const reducedMotion = useReducedMotion();

  return (
    <section id="privacy" className="section">
      <div className="container">
        <div
          className="privacy-layout"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1fr)',
            gap: '48px',
            alignItems: 'start',
          }}
        >
          <div>
            <div className="eyebrow">
              <span className="eyebrow-index">05</span>
              <span>Privacy by architecture</span>
            </div>
            <h2 className="section-title">Inspect agents without feeding a cloud.</h2>
            <p className="section-lead">
              A tool that watches your coding agents has to earn trust at the schema level. These
              rules are enforced in the normalized event envelope before anything hits disk.
            </p>

            {/* Compact redaction preview panel */}
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="panel"
              style={{
                marginTop: '30px',
                overflow: 'hidden',
                background: '#090B0F',
              }}
            >
              <div
                className="mono"
                style={{
                  padding: '10px 14px',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '10.5px',
                  color: 'var(--dim)',
                }}
              >
                <span>redaction_filter.ndjson</span>
                <span style={{ color: 'var(--green)' }}>enforced at ingest</span>
              </div>
              <pre
                className="mono"
                style={{
                  margin: 0,
                  padding: '14px 16px',
                  fontSize: '11.5px',
                  lineHeight: 1.62,
                  color: '#9AA3B5',
                  overflowX: 'auto',
                }}
              >
                <span style={{ color: '#F87171', opacity: 0.85 }}>
                  - curl -H &quot;Authorization: Bearer sk-proj-9f2…&quot;
                </span>
                {'\n'}
                <span style={{ color: '#3DFFA8' }}>
                  + &quot;detail&quot;: &quot;curl -H &apos;Authorization: Bearer [REDACTED]&apos;&quot;
                </span>
                {'\n'}
                <span style={{ color: '#6E768A' }}>
                  &nbsp; &quot;privacy&quot;: {'{'} &quot;redacted&quot;: true, &quot;content_retained&quot;: false {'}'}
                </span>
              </pre>
            </motion.div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '12px',
            }}
            className="privacy-grid"
          >
            {PRIVACY_PILLARS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.tag}
                  initial={reducedMotion ? false : { opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.45, delay: idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
                  className="panel"
                  style={{
                    padding: '22px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                    background: '#0A0C10',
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
                    <Icon size={17} style={{ color: 'var(--green)' }} aria-hidden="true" />
                    <span className="mono" style={{ fontSize: '9.5px', color: 'var(--dim)', letterSpacing: '0.06em' }}>
                      {item.tag}
                    </span>
                  </div>
                  <h3
                    style={{
                      margin: 0,
                      fontSize: '15.5px',
                      fontWeight: 600,
                      letterSpacing: '-0.015em',
                      color: 'var(--text)',
                    }}
                  >
                    {item.title}
                  </h3>
                  <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: 'var(--muted)' }}>
                    {item.body}
                  </p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>

      <style>{`
        @media (max-width: 960px) {
          .privacy-layout {
            grid-template-columns: 1fr !important;
            gap: 32px !important;
          }
        }
        @media (max-width: 560px) {
          .privacy-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </section>
  );
}
