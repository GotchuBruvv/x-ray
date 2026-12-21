import { useEffect, useState } from 'react';
import { Hero } from './components/Hero';
import { Replay } from './components/Replay';
import { BrandMark } from './components/marks';
import { useReducedMotion } from './hooks/useReducedMotion';
import { logo } from './lib/logos';
import { DOWNLOAD_URL, RELEASE_PAGE, REPO, SHA256, SIZE, VERSION } from './release';

const NAV = [['replay', 'Replay'], ['app', 'The app'], ['evidence', 'Evidence'], ['privacy', 'Privacy']] as const;

const SHOTS = [
  { id: 'overlap', title: 'Two agents, one file', body: 'Claude Code and Codex both changed src/math.js within seconds. X-RAY points it out.', alt: 'X-RAY flagging that Claude Code and Codex wrote the same file' },
  { id: 'split', title: 'Then beside now', body: 'Replay an old session on one side while the other follows what is happening live.', alt: 'X-RAY with a replayed recording and a live view side by side' },
  { id: 'files', title: 'Where the work went', body: 'Every file by how often it was read or changed, and by which agent.', alt: 'X-RAY file view sized by activity' },
  { id: 'web', title: 'What it looked up', body: 'The searches an agent made, the pages it opened and what it asked them.', alt: 'X-RAY listing the searches and web pages used by an agent' },
];

const LEVELS = [
  ['Exact', 'The agent reported it, or Windows tied it to one program.', 1],
  ['Probable', 'The timing or the parent program fits.', 0.55],
  ['Ambiguous', 'More than one agent could have done it.', 0.25],
  ['Unknown', 'It happened. X-RAY can’t say who did it, and says so.', 0.06],
] as const;

const AGENTS = [
  ['claude-code', 'Claude Code', 'Hooks'], ['codex', 'Codex', 'Event stream'], ['antigravity', 'Antigravity', 'Windows + imports'], ['gemini-cli', 'Gemini CLI', 'Windows'],
  ['cursor', 'Cursor', 'Windows'], ['opencode', 'OpenCode', 'Windows'], ['ollama', 'Ollama', 'Windows'], ['lmstudio', 'LM Studio', 'Windows'],
];

const KEPT = ['Files read and changed', 'Programs and commands run', 'Addresses connected to', 'Searches and pages opened', 'Plans an agent shares'];
const NEVER = ['What your files say', 'Your full prompts', 'Full web pages', 'Hidden model reasoning', 'Anything sent to us'];

function Tag({ n, children }: { n: number; children: string }) {
  return <p className="tag"><b>[ {String(n).padStart(2, '0')} / 06 ]</b> {children}</p>;
}

function Header() {
  const [at, setAt] = useState('');
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setAt(e.target.id); }), { rootMargin: '-45% 0px -50% 0px' });
    document.querySelectorAll('section[id]').forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);
  const link = ([id, label]: readonly [string, string], i: number) => (
    <a key={id} href={`#${id}`} aria-current={at === id ? 'true' : undefined}><small>0{i + 1}</small>{label}</a>
  );
  return (
    <header className="nav">
      <a href="#top" className="nav-name">X-RAY</a>
      <nav aria-label="Sections">
        {NAV.slice(0, 2).map((x, i) => link(x, i))}
        <a href="#top" className="nav-mark" aria-label="Back to top"><BrandMark size={28} /></a>
        {NAV.slice(2).map((x, i) => link(x, i + 2))}
      </nav>
      <div className="nav-end"><a href={REPO}>GitHub</a><a href="#download" className="on">Download</a></div>
    </header>
  );
}

function Verbs() {
  const words = ['Reads', 'Writes', 'Runs', 'Connects'];
  return (
    <div className="verbs dither" aria-hidden="true">
      <div>{[0, 1, 2, 3].flatMap((r) => words.map((w, i) => <span key={`${r}${w}`} className={(r * 4 + i) % 2 ? 'outline' : ''}>{w}</span>))}</div>
      <p>Four things an agent does to your computer</p>
    </div>
  );
}

function TheApp() {
  const reduced = useReducedMotion();
  const [on, setOn] = useState(0);
  const s = SHOTS[on];
  return (
    <section id="app" className="sec">
      <Tag n={2}>The app</Tag>
      <h2>Recorded for real</h2>
      <p className="lead">Three agents were given small tasks in one project at the same time. This is X-RAY playing back what it recorded, at 10× speed.</p>
      <div className="frame media">
        {reduced
          ? <img src="/capture/real-graph.png" alt="X-RAY showing a recorded graph of three agents" />
          : <video src="/capture/replay.mp4" poster="/capture/real-graph.png" autoPlay muted loop playsInline aria-label="X-RAY replaying a real recorded session" />}
      </div>
      <div className="shots">
        <div className="shot-list" role="tablist" aria-label="Screenshots" aria-orientation="vertical">
          {SHOTS.map((x, i) => (
            <button key={x.id} id={`t-${x.id}`} role="tab" aria-selected={i === on} aria-controls="shot" tabIndex={i === on ? 0 : -1} onClick={() => setOn(i)}
              onKeyDown={(e) => {
                const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
                if (!d) return;
                e.preventDefault();
                const n = (i + d + SHOTS.length) % SHOTS.length;
                setOn(n); document.getElementById(`t-${SHOTS[n].id}`)?.focus();
              }}>
              <strong>{x.title}</strong><span>{x.body}</span>
            </button>
          ))}
        </div>
        <div className="frame media" id="shot" role="tabpanel" aria-labelledby={`t-${s.id}`}><img key={s.id} src={`/capture/real-${s.id}.png`} alt={s.alt} loading="lazy" /></div>
      </div>
    </section>
  );
}

export function App() {
  return (
    <>
      <a href="#replay" className="skip">Skip to content</a>
      <div className="edge-frame" aria-hidden="true" />
      <Header />
      <main>
        <Hero />
        <Verbs />
        <Replay />
        <TheApp />

        <section id="evidence" className="sec">
          <Tag n={3}>Evidence</Tag>
          <h2>How it <span className="outline">knows</span></h2>
          <p className="lead">Every line in the graph says how sure X-RAY is, and why.</p>
          <ol className="levels">
            {LEVELS.map(([name, text, fill]) => (
              <li key={name}><strong>{name}</strong><p>{text}</p><i style={{ '--fill': fill } as React.CSSProperties} aria-hidden="true" /></li>
            ))}
          </ol>
        </section>

        <section id="agents" className="sec">
          <Tag n={4}>Agents</Tag>
          <h2>Who it watches</h2>
          <p className="lead">Some agents tell X-RAY what they do. For the rest, it watches what they do to Windows.</p>
          <ul className="cells">
            {AGENTS.map(([id, name, how], i) => (
              <li key={id}><small>{String(i + 1).padStart(2, '0')}</small><img src={logo(id)} width="44" height="44" alt="" /><strong>{name}</strong><span>{how}</span></li>
            ))}
          </ul>
          <p className="fine">Tested in real sessions: Claude Code, Codex and Antigravity. Logos belong to their owners, who don’t endorse X-RAY.</p>
        </section>

        <section id="privacy" className="sec">
          <Tag n={5}>Privacy</Tag>
          <h2>It stays <span className="outline">here</span></h2>
          <p className="lead">Recordings live on your computer. No account, no cloud and no tracking.</p>
          <div className="two">
            <div><h3>Recorded</h3><ul>{KEPT.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h3 className="outline">Never recorded</h3><ul>{NEVER.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <p className="fine">Passwords and keys it recognises are blanked out before saving. It can miss unusual ones, so check a recording before you share it. <a href={`${REPO}/blob/main/docs/PRIVACY.md`}>Full privacy notes</a></p>
        </section>

        <section id="download" className="sec last">
          <Tag n={6}>Download</Tag>
          <h2>Open the box</h2>
          <div className="get">
            <a className="get-link" href={DOWNLOAD_URL}>Download for Windows<i aria-hidden="true">↓</i></a>
            <dl className="frame spec">
              <div><dt>Version</dt><dd>{VERSION}</dd></div>
              <div><dt>For</dt><dd>Windows, 64-bit</dd></div>
              <div><dt>Size</dt><dd>{SIZE}</dd></div>
              <div><dt>Status</dt><dd>Early test release</dd></div>
              <div><dt>SHA-256</dt><dd title={SHA256}>{SHA256.slice(0, 12)}…{SHA256.slice(-6)}</dd></div>
              <div className="row"><a className="btn" href={RELEASE_PAGE}>Zip and release notes</a><a className="btn" href={REPO}>Source code</a></div>
            </dl>
          </div>
          <p className="fine">The installer isn’t signed yet, so Windows will warn you. Choose <b>More info</b>, then <b>Run anyway</b>.</p>
        </section>
      </main>
      <footer>
        <span><BrandMark size={22} /> X-RAY</span><span>Free and open source</span><a href={REPO}>GitHub</a><a href="#top">Back to top ↑</a>
      </footer>
    </>
  );
}
