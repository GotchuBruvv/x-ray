import { DOWNLOAD_URL, RELEASED, RELEASE_PAGE, VERSION } from '../release';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Download } from 'lucide-react';
import { BrandMark, GitHubMark } from './BrandMark';
import { useReducedMotion } from '../hooks/useReducedMotion';

const CLONE_CMD = 'git clone https://github.com/GotchuBruvv/x-ray.git';

export function DownloadFooterSection() {
  const reducedMotion = useReducedMotion();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(CLONE_CMD);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in non-secure contexts
    }
  };

  return (
    <>
      <section id="download" className="section">
        <div className="container">
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="panel panel-ticks"
            style={{
              padding: 'clamp(36px, 6vw, 68px) clamp(24px, 5vw, 56px)',
              background:
                'radial-gradient(ellipse 70% 80% at 80% 0%, rgba(61, 214, 245, 0.08), transparent 62%), #0A0C10',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: '24px',
            }}
          >
            <div className="eyebrow">
              <span className="eyebrow-index">08</span>
              <span>Open source · Windows desktop</span>
            </div>

            <h2
              style={{
                margin: 0,
                fontSize: 'clamp(2.1rem, 4.4vw, 3.6rem)',
                fontWeight: 600,
                lineHeight: 1.04,
                letterSpacing: '-0.032em',
                maxWidth: '16ch',
                color: 'var(--text)',
              }}
            >
              Run it locally. Read every line.
            </h2>

            <p style={{ margin: 0, maxWidth: '54ch', fontSize: '1.05rem', color: 'var(--muted)' }}>
              {RELEASED
                ? 'X-RAY is open source. Download the Windows installer, or build it from source on your own machine.'
                : 'X-RAY is open source. The first Windows installer and the source code are being prepared and are not published yet. Watch the GitHub repository to hear when they are.'}
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
              {RELEASED && (
                <a
                  href={DOWNLOAD_URL}
                  className="btn btn-primary"
                >
                  <Download size={16} aria-hidden="true" />
                  <span>Download for Windows</span>
                </a>
              )}
              <a
                href="https://github.com/GotchuBruvv/x-ray"
                target="_blank"
                rel="noreferrer noopener"
                className={RELEASED ? 'btn btn-secondary' : 'btn btn-primary'}
              >
                <GitHubMark size={16} />
                <span>{RELEASED ? 'Star on GitHub' : 'Watch on GitHub'}</span>
              </a>
            </div>

            {RELEASED && (
              <p style={{ margin: 0, maxWidth: '60ch', fontSize: '13px', color: 'var(--muted)' }}>
                Version {VERSION}, Windows x64, 116 MB. This is an early test release and isn't code-signed yet, so
                Windows will warn you: choose More info, then Run anyway.{' '}
                <a href={RELEASE_PAGE} target="_blank" rel="noreferrer noopener" style={{ textDecoration: 'underline' }}>
                  Portable zip, checksums and notes
                </a>
              </p>
            )}

            {/* Copyable clone strip */}
            {RELEASED && (
            <div
              className="mono"
              style={{
                display: 'inline-flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '12px',
                maxWidth: '100%',
                padding: '10px 14px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: '#07080B',
                fontSize: '12px',
                color: 'var(--text-secondary)',
              }}
            >
              <span style={{ color: 'var(--green)' }}>$</span>
              <code style={{ wordBreak: 'break-all' }}>{CLONE_CMD}</code>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Copy git clone command"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 8px',
                  borderRadius: '5px',
                  border: '1px solid var(--border)',
                  background: 'rgba(255,255,255,0.04)',
                  color: copied ? 'var(--green)' : 'var(--muted)',
                  fontSize: '11px',
                  cursor: 'pointer',
                }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            )}
          </motion.div>
        </div>
      </section>

      <footer
        style={{
          borderTop: '1px solid var(--border)',
          padding: '32px 0 44px',
          background: '#07080B',
        }}
      >
        <div
          className="container"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '20px',
            fontSize: '13px',
            color: 'var(--muted)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BrandMark size={18} />
            <span style={{ color: 'var(--text)', fontWeight: 500 }}>X-RAY</span>
            <span className="mono" style={{ fontSize: '11px', color: 'var(--dim)' }}>
              · Open source
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '20px',
              fontSize: '12.5px',
            }}
          >
            <a href="#graph">Graph</a>
            <a href="#recorder">Recorder</a>
            <a href="#evidence">Evidence</a>
            <a href="#lanes">Lanes</a>
            <a href="#privacy">Privacy</a>
            <a href="#agents">Agents</a>
            <a
              href="https://github.com/GotchuBruvv/x-ray"
              target="_blank"
              rel="noreferrer noopener"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
