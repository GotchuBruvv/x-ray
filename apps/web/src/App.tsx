import { useEffect, useState } from 'react';
import { Hero } from './components/Hero';
import { Replay } from './components/Replay';
import { BrandMark } from './components/marks';
import { useReducedMotion } from './hooks/useReducedMotion';
import { logo } from './lib/logos';
import { Get } from './components/Get';
import { Relay } from './components/Relay';
import { REPO } from './release';

const NAV = [['replay', 'Replay'], ['build', 'Build'], ['app', 'The app'], ['privacy', 'Privacy']] as const;

const SHOTS = [
  { id: 'overlap', title: 'Two agents, one file', body: 'Claude Code and Codex both changed src/math.js within seconds. X-RAY points it out.', alt: 'X-RAY flagging that Claude Code and Codex wrote the same file' },
  { id: 'split', title: 'Then beside now', body: 'Replay an old session on one side while the other follows what is happening live.', alt: 'X-RAY with a replayed recording and a live view side by side' },
  { id: 'files', title: 'Where the work went', body: 'Every file by how often it was read or changed, and by which agent.', alt: 'X-RAY file view sized by activity' },
  { id: 'web', title: 'What it looked up', body: 'The searches an agent made, the pages it opened and what it asked them.', alt: 'X-RAY listing the searches and web pages used by an agent' },
];

const BUILD = [
  ['Open a project', 'X-RAY finds what Claude Code, Codex, Antigravity or Gemini CLI already did there, even halfway through. Pick the sessions to carry on from, and toggle Visual map or IDE mode with Live only or Record.'],
  ['Agree on the plan', 'One AI leads. It shows you its goals and tasks and waits. Edit items inline, shift goals and tasks either way, or switch on Work on its own and Yes mode (stops for passwords, codes, and CAPTCHAs).'],
  ['Let them work side by side', 'The lead gives each task to the AI that suits it, with Hutch loaded by default for browser work. A live multi-segment progress bar tracks done, active, stuck, and to-do items.'],
  ['Pass it on at 95%', 'Limits are checked every 5 seconds. Switch mid-build to any installed agent or model, or let X-RAY hand over automatically with the same list, notes, and context.'],
];
const MORE = [
  ['Whole PC', 'Every program, service and connection on your computer, and what each one uses. Uninstall what you don’t need.'],
  ['Live limits', 'How much is left of every AI’s limit, checked every 5 seconds, and how many tokens each model used.'],
  ['Connectors hub', 'Accounts, custom MCP servers, OpenBot AI providers, browser profiles, and the Marketplace directory in one place.'],
  ['Hutch by default', 'Claude Code and Codex use Hutch as the default browser engine unless you name another tool. Installs into X-RAY’s own folder.'],
  ['Schedule', 'Run builds once, hourly, daily, weekdays, weekly, or monthly while X-RAY is open. Missed times are never run late.'],
  ['Visual or IDE mode', 'Switch between the lightweight collapsible map and a VS Code-style explorer with file preview and Open in VS Code.'],
  ['Live only or Record', 'Show the live map without saving live events for replay, or turn on Record when you want replay.'],
  ['Browser profiles', 'Links Chrome, Edge, Brave, or Safari profiles with random X-RAY tokens and isolated Hutch sessions, without reading cookies or passwords.'],
  ['Configurable layout', 'Draggable panel and timeline splitters, collapsible sidebar, compact density, and toggleable Home dashboard widgets.'],
  ['Steps in sections', 'Abbreviated collapsible sections keep long recordings lightweight until you click to expand them.'],
  ['Your phone', 'Follow your builds from anywhere with encrypted QR pairing and optional build control.'],
  ['Up to date', 'The version stands beside the name, and an interactive tour walks you through new features after each update.'],
];

const LEVELS = [
  ['Exact', 'The agent reported it, or your computer tied it to one program.', 1],
  ['Probable', 'The timing or the parent program fits.', 0.55],
  ['Ambiguous', 'More than one agent could have done it.', 0.25],
  ['Unknown', 'It happened. X-RAY can’t say who did it, and says so.', 0.06],
] as const;

const AGENTS = [
  ['claude-code', 'Claude Code', 'Hooks'], ['codex', 'Codex', 'Event stream'], ['antigravity', 'Antigravity', 'Watched + imports'], ['gemini-cli', 'Gemini CLI', 'Watched'],
  ['cursor', 'Cursor', 'Watched'], ['opencode', 'OpenCode', 'Watched'], ['ollama', 'Ollama', 'Watched'], ['lmstudio', 'LM Studio', 'Watched'],
];

const KEPT = ['Files read and changed', 'Programs and commands run', 'Addresses connected to', 'Searches and pages opened', 'Plans an agent shares'];
const NEVER = ['What your files say', 'Your full prompts', 'Full web pages', 'Hidden model reasoning', 'Anything sent to us'];

function Tag({ n, children }: { n: number; children: string }) {
  return <p className="tag"><b>[ {String(n).padStart(2, '0')} / 07 ]</b> {children}</p>;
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

function Build() {
  return (
    <section id="build" className="sec">
      <Tag n={2}>Build</Tag>
      <h2>Work that <span className="outline">doesn’t stop</span></h2>
      <p className="lead">A visual workspace where several AIs build one project together. You set the goal and see everything. They pass the work on to each other until it is done.</p>
      <Relay />
      <ol className="steps four">{BUILD.map(([t, d]) => <li key={t}><strong>{t}</strong><p>{d}</p></li>)}</ol>
      <p className="fine">It uses the AI apps and accounts you already have, and never goes around a limit. The lead can be Claude Code, Codex or Antigravity. X-RAY has to stay open while they work.</p>
    </section>
  );
}

function TheApp() {
  const reduced = useReducedMotion();
  const [on, setOn] = useState(0);
  const s = SHOTS[on];
  return (
    <section id="app" className="sec">
      <Tag n={3}>The app</Tag>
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
      <ul className="cells more">{MORE.map(([t, d], i) => <li key={t}><small>{String(i + 1).padStart(2, '0')}</small><strong>{t}</strong><p>{d}</p></li>)}</ul>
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
        <Build />
        <TheApp />

        <section id="evidence" className="sec">
          <Tag n={4}>Evidence</Tag>
          <h2>How it <span className="outline">knows</span></h2>
          <p className="lead">Every line in the graph says how sure X-RAY is, and why.</p>
          <ol className="levels">
            {LEVELS.map(([name, text, fill]) => (
              <li key={name}><strong>{name}</strong><p>{text}</p><i style={{ '--fill': fill } as React.CSSProperties} aria-hidden="true" /></li>
            ))}
          </ol>
        </section>

        <section id="agents" className="sec">
          <Tag n={5}>Agents</Tag>
          <h2>Who it watches</h2>
          <p className="lead">Some agents tell X-RAY what they do. For the rest, it watches what they do on your computer.</p>
          <ul className="cells">
            {AGENTS.map(([id, name, how], i) => (
              <li key={id}><small>{String(i + 1).padStart(2, '0')}</small><img src={logo(id)} width="44" height="44" alt="" /><strong>{name}</strong><span>{how}</span></li>
            ))}
          </ul>
          <p className="fine">Tested in real sessions: Claude Code, Codex and Antigravity. Logos belong to their owners, who don’t endorse X-RAY.</p>
        </section>

        <section id="privacy" className="sec">
          <Tag n={6}>Privacy</Tag>
          <h2>It stays <span className="outline">here</span></h2>
          <p className="lead">Recordings live on your computer. No account and no tracking. If you connect your phone over the internet, the messages are encrypted before they leave.</p>
          <div className="two">
            <div><h3>Recorded</h3><ul>{KEPT.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h3 className="outline">Never recorded</h3><ul>{NEVER.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <p className="fine">Passwords and keys it recognises are blanked out before saving. It can miss unusual ones, so check a recording before you share it. <a href={`${REPO}/blob/main/docs/PRIVACY.md`}>Full privacy notes</a></p>
        </section>

        <section id="download" className="sec last">
          <Tag n={7}>Download</Tag>
          <h2>Get it on <span className="outline">everything</span></h2>
          <p className="lead">The app runs on your computer. Your phone and your browser connect to it.</p>
          <Get />
        </section>
      </main>
      <footer>
        <span><BrandMark size={22} /> X-RAY</span><span>Free and open source</span><a href={REPO}>GitHub</a><a href="#top">Back to top ↑</a>
      </footer>
    </>
  );
}
