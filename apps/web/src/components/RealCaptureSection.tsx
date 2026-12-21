import { motion } from 'framer-motion';
import { useReducedMotion } from '../hooks/useReducedMotion';

const SHOTS = [
  { src: '/capture/real-overlap.png', title: 'A real overlap, caught', body: 'Claude Code and Codex both wrote src/math.js within seconds. X-RAY flags the overlap with ownership uncertainty, never a fake merge conflict.' },
  { src: '/capture/split-replay.png', title: 'History beside live', body: 'Replay a recorded session in one pane while another follows live activity. Graphs are rebuilt from the event log, not from screen recordings.' },
  { src: '/capture/real-files.png', title: 'File intelligence', body: 'Heatmap by writes, reads or changed lines. Line counts come from provider-reported edits or Git, never from byte counts.' },
];

export function RealCaptureSection() {
  const reduced = useReducedMotion();
  return (
    <section id="real" className="section">
      <div className="container">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, marginBottom: 36 }}>
          <div>
            <div className="eyebrow"><span className="eyebrow-index">00</span><span>Not a mockup</span></div>
            <h2 className="section-title">Three agents. One project. Recorded for real.</h2>
            <p className="section-lead">
              Claude Code, Codex and Antigravity were given small tasks in the same repository at the same time.
              This is the X-RAY desktop app replaying what it actually recorded at 10×: hook-reported tool calls,
              the Codex JSON event stream, and OS-observed process trees, connections and file changes.
            </p>
          </div>
          <span className="real-chip"><i /> Real capture · Windows 11</span>
        </div>

        <motion.div
          className="real-frame"
          initial={reduced ? false : { opacity: 0, y: 40, rotateX: 8 }}
          whileInView={{ opacity: 1, y: 0, rotateX: 0 }}
          viewport={{ once: true, margin: '-80px' }}
          transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <div className="real-bar"><span /><span /><span /><em>X-RAY · Replay · Capture 21 Dec 2026</em></div>
          {reduced ? (
            <img src="/capture/real-graph.png" alt="X-RAY desktop showing a recorded graph of Claude Code, Codex and Antigravity activity" />
          ) : (
            <video src="/capture/replay.mp4" poster="/capture/real-graph.png" autoPlay muted loop playsInline aria-label="X-RAY replaying a real recorded multi-agent session at 10x speed" />
          )}
        </motion.div>

        <div className="real-grid">
          {SHOTS.map((s, i) => (
            <motion.figure
              key={s.src}
              className="real-card"
              initial={reduced ? false : { opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: 0.6, delay: i * 0.08, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <div className="real-thumb"><img src={s.src} alt={s.title} loading="lazy" /></div>
              <figcaption><b>{s.title}</b><span>{s.body}</span></figcaption>
            </motion.figure>
          ))}
        </div>
      </div>
      <style>{`
        .real-chip { display:inline-flex; align-items:center; gap:8px; font: 500 12px 'JetBrains Mono', monospace; color:#3DFFA8; border:1px solid rgba(61,255,168,.3); border-radius:999px; padding:6px 12px; background:rgba(61,255,168,.05); }
        .real-chip i { width:7px; height:7px; border-radius:50%; background:#3DFFA8; box-shadow:0 0 12px #3DFFA8; }
        .real-frame { perspective: 1200px; border:1px solid rgba(255,255,255,.1); border-radius:16px; overflow:hidden; background:#0D0F14;
          box-shadow: 0 40px 120px -20px rgba(122,162,255,.18), 0 0 0 1px rgba(255,255,255,.02) inset; transform-origin: 50% 0; }
        .real-bar { display:flex; align-items:center; gap:7px; padding:10px 14px; border-bottom:1px solid rgba(255,255,255,.07); background:#0A0C10; }
        .real-bar span { width:10px; height:10px; border-radius:50%; background:rgba(255,255,255,.12); }
        .real-bar em { margin-left:10px; font: 500 11.5px 'JetBrains Mono', monospace; color:#8A90A2; font-style:normal; }
        .real-frame video, .real-frame img { display:block; width:100%; height:auto; }
        .real-grid { display:grid; grid-template-columns: repeat(3, 1fr); gap:16px; margin-top:20px; }
        .real-card { margin:0; border:1px solid rgba(255,255,255,.08); border-radius:14px; overflow:hidden; background:#0D0F14; transition: border-color .25s, transform .25s; }
        .real-card:hover { border-color: rgba(255,255,255,.18); transform: translateY(-3px); }
        .real-thumb { aspect-ratio: 16/10; overflow:hidden; border-bottom:1px solid rgba(255,255,255,.06); }
        .real-thumb img { width:100%; height:100%; object-fit:cover; object-position: 30% 20%; transition: transform .6s cubic-bezier(.2,.8,.2,1); }
        .real-card:hover .real-thumb img { transform: scale(1.04); }
        .real-card figcaption { padding:14px 16px 16px; display:flex; flex-direction:column; gap:6px; }
        .real-card b { color:#E8EAF0; font-weight:600; font-size:15px; }
        .real-card span { color:#8A90A2; font-size:13.5px; line-height:1.55; }
        @media (max-width: 900px) { .real-grid { grid-template-columns: 1fr; } }
      `}</style>
    </section>
  );
}
