import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, ExternalLink, FastForward, Play, Pause, Search, X } from 'lucide-react';
import type { SpeedOption } from '../data/demoEvents';

interface PaletteAction {
  id: string;
  group: 'Navigate' | 'Playback' | 'External';
  label: string;
  hint: string;
  kind: 'nav' | 'play' | 'speed' | 'external' | 'conflict';
  value?: string | number;
}

const BASE_ACTIONS: PaletteAction[] = [
  { id: 'nav-graph', group: 'Navigate', label: 'Live activity graph', hint: '#graph', kind: 'nav', value: '#graph' },
  { id: 'nav-recorder', group: 'Navigate', label: 'Flight recorder timeline', hint: '#recorder', kind: 'nav', value: '#recorder' },
  { id: 'nav-evidence', group: 'Navigate', label: 'Evidence & confidence model', hint: '#evidence', kind: 'nav', value: '#evidence' },
  { id: 'nav-lanes', group: 'Navigate', label: 'Multi-agent lanes & conflict', hint: '#lanes', kind: 'nav', value: '#lanes' },
  { id: 'nav-privacy', group: 'Navigate', label: 'Privacy & redaction rules', hint: '#privacy', kind: 'nav', value: '#privacy' },
  { id: 'nav-mobile', group: 'Navigate', label: 'Mobile companion preview', hint: '#mobile', kind: 'nav', value: '#mobile' },
  { id: 'nav-agents', group: 'Navigate', label: 'Supported agents', hint: '#agents', kind: 'nav', value: '#agents' },
  { id: 'nav-download', group: 'Navigate', label: 'Download / Open source', hint: '#download', kind: 'nav', value: '#download' },
  { id: 'jump-conflict', group: 'Playback', label: 'Jump to overlapping write conflict', hint: '00:31.2s', kind: 'conflict' },
  { id: 'toggle-play', group: 'Playback', label: 'Toggle demo playback', hint: 'Space', kind: 'play' },
  { id: 'speed-1', group: 'Playback', label: 'Set replay speed to 1x', hint: 'realtime', kind: 'speed', value: 1 },
  { id: 'speed-5', group: 'Playback', label: 'Set replay speed to 5x', hint: 'fast', kind: 'speed', value: 5 },
  { id: 'speed-20', group: 'Playback', label: 'Set replay speed to 20x', hint: 'scrub', kind: 'speed', value: 20 },
  { id: 'ext-gh', group: 'External', label: 'Star on GitHub', hint: 'xray-ai', kind: 'external', value: 'https://github.com/GotchuBruvv/xray-ai' },
  { id: 'ext-rel', group: 'External', label: 'GitHub Releases', hint: 'Windows', kind: 'external', value: 'https://github.com/GotchuBruvv/xray-ai/releases' },
];

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSetSpeed: (s: SpeedOption) => void;
  onJumpConflict: () => void;
}

export function CommandPalette({
  open,
  onClose,
  isPlaying,
  onTogglePlay,
  onSetSpeed,
  onJumpConflict,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const actions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = BASE_ACTIONS.map((a) =>
      a.id === 'toggle-play'
        ? { ...a, label: isPlaying ? 'Pause demo playback' : 'Play demo playback' }
        : a,
    );
    if (!q) return list;
    return list.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.hint.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q),
    );
  }, [query, isPlaying]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const execute = (action: PaletteAction) => {
    if (action.kind === 'nav' && typeof action.value === 'string') {
      const el = document.querySelector(action.value);
      el?.scrollIntoView({ behavior: 'smooth' });
    } else if (action.kind === 'play') {
      onTogglePlay();
    } else if (action.kind === 'speed' && typeof action.value === 'number') {
      onSetSpeed(action.value as SpeedOption);
    } else if (action.kind === 'conflict') {
      onJumpConflict();
      document.querySelector('#lanes')?.scrollIntoView({ behavior: 'smooth' });
    } else if (action.kind === 'external' && typeof action.value === 'string') {
      window.open(action.value, '_blank', 'noopener,noreferrer');
    }
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            paddingTop: '12vh',
            paddingLeft: '16px',
            paddingRight: '16px',
            background: 'rgba(4, 5, 8, 0.72)',
            backdropFilter: 'blur(8px)',
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '540px',
              background: '#0D0F14',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '12px',
              boxShadow: '0 24px 80px rgba(0, 0, 0, 0.65)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '12px 14px',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <Search size={16} style={{ color: 'var(--muted)', flexShrink: 0 }} aria-hidden="true" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    onClose();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveIndex((i) => (actions.length ? (i + 1) % actions.length : 0));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveIndex((i) => (actions.length ? (i - 1 + actions.length) % actions.length : 0));
                  } else if (e.key === 'Enter' && actions[activeIndex]) {
                    e.preventDefault();
                    execute(actions[activeIndex]);
                  }
                }}
                placeholder="Jump to section, set replay speed, inspect conflict…"
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: 0,
                  outline: 'none',
                  color: 'var(--text)',
                  fontSize: '14px',
                  fontFamily: 'var(--font-sans)',
                }}
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close command palette"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 24,
                  height: 24,
                  borderRadius: 5,
                  border: '1px solid var(--border)',
                  background: 'transparent',
                  color: 'var(--muted)',
                  cursor: 'pointer',
                }}
              >
                <X size={13} />
              </button>
            </div>

            <div style={{ maxHeight: '340px', overflowY: 'auto', padding: '6px' }}>
              {actions.length === 0 ? (
                <div
                  className="mono"
                  style={{
                    padding: '28px 16px',
                    textAlign: 'center',
                    fontSize: '12px',
                    color: 'var(--dim)',
                  }}
                >
                  No matching commands.
                </div>
              ) : (
                actions.map((action, idx) => {
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => execute(action)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        padding: '9px 11px',
                        borderRadius: '7px',
                        border: 0,
                        background: active ? 'rgba(255,255,255,0.065)' : 'transparent',
                        color: active ? 'var(--text)' : 'var(--text-secondary)',
                        fontSize: '13.5px',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                        {action.kind === 'play' ? (
                          isPlaying ? <Pause size={13} /> : <Play size={13} />
                        ) : action.kind === 'speed' ? (
                          <FastForward size={13} />
                        ) : action.kind === 'external' ? (
                          <ExternalLink size={13} />
                        ) : (
                          <ArrowRight size={13} style={{ opacity: active ? 1 : 0.45 }} />
                        )}
                        <span>{action.label}</span>
                      </span>
                      <span
                        className="mono"
                        style={{ fontSize: '11px', color: 'var(--dim)' }}
                      >
                        {action.hint}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div
              className="mono"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 14px',
                borderTop: '1px solid var(--border)',
                fontSize: '10.5px',
                color: 'var(--dim)',
              }}
            >
              <span>↑↓ navigate · ↵ select · esc close</span>
              <span>local index · 0 network calls</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
