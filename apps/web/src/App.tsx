import { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Navbar } from './components/Navbar';
import { CommandPalette } from './components/CommandPalette';
import { HeroSection } from './components/HeroSection';
import { LiveGraphSection } from './components/LiveGraphSection';
import { FlightRecorderSection } from './components/FlightRecorderSection';
import { EvidenceSection } from './components/EvidenceSection';
import { MultiAgentLanesSection } from './components/MultiAgentLanesSection';
import { PrivacySection } from './components/PrivacySection';
import { MobileCompanionSection } from './components/MobileCompanionSection';
import { SupportedAgentsSection } from './components/SupportedAgentsSection';
import { DownloadFooterSection } from './components/DownloadFooterSection';
import { RealCaptureSection } from './components/RealCaptureSection';
import {
  CONFLICT_WINDOW,
  TIMELINE_DURATION_MS,
  type SpeedOption,
} from './data/demoEvents';
import { useReducedMotion } from './hooks/useReducedMotion';

export default function App() {
  const reducedMotion = useReducedMotion();
  // Start inside the interesting middle window so the live graph looks rich on first view
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(33_400);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<SpeedOption>(1);
  const [selectedEventId, setSelectedEventId] = useState<string | null>('evt_01JFX11');
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);

  const lastFrameRef = useRef<number | null>(null);

  // Drive playback deterministically with speed multiplier (1x..20x)
  useEffect(() => {
    if (!isPlaying) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      } else {
        const dt = Math.min(now - lastFrameRef.current, 100);
        lastFrameRef.current = now;
        setCurrentTimeMs((prev) => {
          const next = prev + dt * speed;
          if (next >= TIMELINE_DURATION_MS) return 0;
          return next;
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed]);

  // Auto-pause only when user explicitly prefers reduced motion
  useEffect(() => {
    if (reducedMotion) {
      setIsPlaying(false);
    }
  }, [reducedMotion]);

  // Global keyboard shortcuts: Cmd/Ctrl+K for command palette, Space for replay toggle
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (e.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false);
      } else if (
        e.key === ' ' &&
        !paletteOpen &&
        !(
          e.target instanceof HTMLElement &&
          ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(e.target.tagName)
        )
      ) {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen]);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  const handleTimeChange = useCallback((ms: number) => {
    setCurrentTimeMs(Math.max(0, Math.min(TIMELINE_DURATION_MS, ms)));
  }, []);

  const handleReset = useCallback(() => {
    setIsPlaying(false);
    setCurrentTimeMs(0);
    setSelectedEventId('evt_01JFX01');
  }, []);

  const handleJumpConflict = useCallback(() => {
    setCurrentTimeMs(CONFLICT_WINDOW.startMs + 2200);
    setSelectedEventId('evt_01JFX11');
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text)' }}>
        <a
          href="#graph"
          style={{
            position: 'fixed',
            top: '-48px',
            left: '16px',
            zIndex: 120,
            padding: '8px 14px',
            borderRadius: '6px',
            background: '#FFFFFF',
            color: '#07080B',
            fontSize: '13px',
            fontWeight: 600,
          }}
          onFocus={(e) => (e.currentTarget.style.top = '12px')}
          onBlur={(e) => (e.currentTarget.style.top = '-48px')}
        >
          Skip to live graph
        </a>

        <Navbar onOpenPalette={() => setPaletteOpen(true)} />

        <main>
          <HeroSection />
          <RealCaptureSection />
          <LiveGraphSection
            currentTimeMs={currentTimeMs}
            selectedEventId={selectedEventId}
            onSelectEvent={(id) => setSelectedEventId(id)}
          />
          <FlightRecorderSection
            currentTimeMs={currentTimeMs}
            isPlaying={isPlaying}
            speed={speed}
            selectedEventId={selectedEventId}
            onTimeChange={handleTimeChange}
            onTogglePlay={handleTogglePlay}
            onSpeedChange={setSpeed}
            onReset={handleReset}
            onSelectEvent={(id) => setSelectedEventId(id)}
          />
          <EvidenceSection />
          <MultiAgentLanesSection
            currentTimeMs={currentTimeMs}
            onJumpToTime={handleTimeChange}
            onSelectEvent={(id) => setSelectedEventId(id)}
          />
          <PrivacySection />
          <MobileCompanionSection />
          <SupportedAgentsSection />
          <DownloadFooterSection />
        </main>

        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          isPlaying={isPlaying}
          onTogglePlay={handleTogglePlay}
          onSetSpeed={setSpeed}
          onJumpConflict={handleJumpConflict}
        />
      </div>
    </MotionConfig>
  );
}
