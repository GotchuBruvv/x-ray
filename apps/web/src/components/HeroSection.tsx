import { RELEASED } from '../release';
import { Component, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowDown, Download } from 'lucide-react';
import { GitHubMark } from './BrandMark';
import { useReducedMotion } from '../hooks/useReducedMotion';

const XRayScene = lazy(() => import('./XRayScene'));

class WebGLErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function LatticeFallback() {
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        background:
          'radial-gradient(ellipse 60% 55% at 72% 48%, rgba(61, 214, 245, 0.08), transparent 65%), radial-gradient(ellipse 40% 40% at 62% 35%, rgba(155, 123, 255, 0.07), transparent 65%)',
      }}
    >
      <svg
        viewBox="0 0 800 600"
        fill="none"
        style={{
          position: 'absolute',
          right: '-4%',
          top: '50%',
          transform: 'translateY(-50%)',
          width: 'min(74vw, 820px)',
          height: 'auto',
          opacity: 0.48,
        }}
      >
        <g stroke="rgba(232,234,240,0.22)" strokeWidth="1">
          <polygon points="400,70 660,195 660,425 400,545 140,425 140,195" />
          <polygon points="400,145 620,245 400,345 180,245" stroke="rgba(155,123,255,0.26)" />
          <polygon points="400,215 620,315 400,415 180,315" stroke="rgba(61,214,245,0.3)" />
          <polygon points="400,285 620,385 400,485 180,385" stroke="rgba(245,163,92,0.22)" />
          <line x1="400" y1="70" x2="400" y2="545" strokeDasharray="3 5" />
        </g>
        <circle cx="315" cy="240" r="7" fill="#F5A35C" />
        <circle cx="498" cy="312" r="7" fill="#3DD6F5" />
        <circle cx="418" cy="402" r="7" fill="#9B7BFF" />
        <rect x="394" y="308" width="12" height="12" fill="#3DFFA8" />
      </svg>
    </div>
  );
}

export function HeroSection() {
  const reducedMotion = useReducedMotion();
  const [contextLost, setContextLost] = useState(false);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(() =>
    typeof document === 'undefined' ? true : !document.hidden,
  );
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { threshold: 0.01 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  const sceneActive = !reducedMotion && inView && pageVisible;

  return (
    <section
      ref={sectionRef}
      id="top"
      style={{
        position: 'relative',
        minHeight: '100svh',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        paddingTop: 'var(--nav-height)',
        overflow: 'hidden',
        background: 'var(--bg)',
      }}
    >
      {/* Subtle architectural background grid */}
      <div
        className="bg-grid-subtle"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          maskImage: 'radial-gradient(ellipse 80% 75% at 50% 45%, black 15%, transparent 82%)',
          WebkitMaskImage: 'radial-gradient(ellipse 80% 75% at 50% 45%, black 15%, transparent 82%)',
          pointerEvents: 'none',
        }}
      />

      {/* Full-bleed lazy-loaded 3D X-Ray lattice */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 1,
          pointerEvents: 'none',
        }}
      >
        {contextLost ? (
          <LatticeFallback />
        ) : (
          <WebGLErrorBoundary fallback={<LatticeFallback />}>
            <Suspense fallback={<LatticeFallback />}>
              <XRayScene
                reducedMotion={reducedMotion}
                active={sceneActive}
                onContextLost={() => setContextLost(true)}
              />
            </Suspense>
          </WebGLErrorBoundary>
        )}
      </div>

      {/* Contrast scrims so hero typography reads sharply over 3D scene */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 2,
          pointerEvents: 'none',
          background:
            'linear-gradient(90deg, rgba(7,8,11,0.92) 0%, rgba(7,8,11,0.72) 42%, rgba(7,8,11,0.16) 76%, rgba(7,8,11,0.28) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 'auto 0 0 0',
          height: '190px',
          zIndex: 2,
          pointerEvents: 'none',
          background: 'linear-gradient(to top, #07080b 0%, rgba(7,8,11,0) 100%)',
        }}
      />

      {/* Foreground hero copy */}
      <div
        className="container"
        style={{
          position: 'relative',
          zIndex: 3,
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          paddingTop: '56px',
          paddingBottom: '48px',
        }}
      >
        <div style={{ maxWidth: '640px' }}>
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '10px',
              padding: '5px 12px',
              borderRadius: '999px',
              border: '1px solid var(--border-strong)',
              background: 'rgba(13, 15, 20, 0.72)',
              backdropFilter: 'blur(10px)',
              fontFamily: 'var(--font-mono)',
              fontSize: '11px',
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
              color: 'var(--text-secondary)',
            }}
          >
            <span className="live-dot live-dot-pulse" aria-hidden="true" />
            <span>Open Source · Local-First · Desktop</span>
          </motion.div>

          <motion.h1
            initial={reducedMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            style={{
              margin: '24px 0 0',
              fontSize: 'clamp(2.75rem, 6.2vw, 5.15rem)',
              fontWeight: 600,
              lineHeight: 0.99,
              letterSpacing: '-0.035em',
              color: 'var(--text)',
            }}
          >
            See what your AI is{' '}
            <span style={{ color: '#FFFFFF' }}>actually doing.</span>
          </motion.h1>

          <motion.p
            initial={reducedMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
            style={{
              margin: '24px 0 0',
              maxWidth: '50ch',
              fontSize: 'clamp(1.02rem, 1.5vw, 1.2rem)',
              lineHeight: 1.58,
              color: 'var(--text-secondary)',
            }}
          >
            A local-first desktop flight recorder and live activity graph for coding agents.
            Inspect every file read, write, spawned process, and network host — backed by
            evidence, with nothing uploaded.
          </motion.p>

          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
            style={{
              marginTop: '34px',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '12px',
              alignItems: 'center',
            }}
          >
            <a href="#download" className="btn btn-primary">
              <Download size={16} aria-hidden="true" />
              <span>{RELEASED ? 'Download for Windows' : 'Windows app coming soon'}</span>
            </a>
            <a
              href="https://github.com/GotchuBruvv/x-ray"
              target="_blank"
              rel="noreferrer noopener"
              className="btn btn-secondary"
            >
              <GitHubMark size={16} />
              <span>Star on GitHub</span>
            </a>
          </motion.div>

          {/* Subtle legend for the 3 orbs in the 3D scene */}
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.38 }}
            style={{
              marginTop: '32px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '16px',
              fontFamily: 'var(--font-mono)',
              fontSize: '11px',
              color: 'var(--muted)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--amber)' }}
              />
              claude-code
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--cyan)' }}
              />
              codex
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--violet)' }}
              />
              antigravity
            </span>
            <span style={{ color: 'var(--dim)' }}>·</span>
            <span style={{ color: 'var(--dim)' }}>Illustrative 3D lattice</span>
          </motion.div>
        </div>
      </div>

      {/* Bottom diagnostic rail */}
      <div
        className="container"
        style={{
          position: 'relative',
          zIndex: 3,
          paddingBottom: '26px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          paddingTop: '18px',
          fontFamily: 'var(--font-mono)',
          fontSize: '11px',
          color: 'var(--dim)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '18px' }}>
          <span>schema_version: 1</span>
          <span>process_key: device:pid:start_ms</span>
          <span>content_retained: false</span>
        </div>
        <a
          href="#graph"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            color: 'var(--muted)',
            transition: 'color 150ms ease',
          }}
        >
          <span>Inspect live graph</span>
          <ArrowDown size={13} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
