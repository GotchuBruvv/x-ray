import { useEffect, useState } from 'react';
import { Hero } from './components/Hero';
import { Replay } from './components/Replay';
import { BrandMark } from './components/marks';
import { useReducedMotion } from './hooks/useReducedMotion';
import { logo } from './lib/logos';
import { Get } from './components/Get';
import { Relay } from './components/Relay';
import { REPO } from './release';

const NAV = [['bots', 'Bots'], ['build', 'Build'], ['app', 'The app'], ['privacy', 'Privacy']] as const;

const SHOTS = [
  { id: 'app-map', title: 'Every step on one map', body: 'Which agent read, changed, ran and opened what, in groups you can open. Beside it, the Build panel. Made-up activity.', alt: 'The map and the Build panel of X-RAY' },
  { id: 'app-bots', title: 'A bot in a minute', body: 'Choose a face, a name, a job and a model.', alt: 'Creating a bot in X-RAY' },
  { id: 'app-connectors', title: 'Everything connected', body: 'Hundreds of apps, skills and ready-made bots, and your own accounts.', alt: 'The connectors of X-RAY' },
  { id: 'real-overlap', title: 'Two agents, one file', body: 'Claude Code and Codex both changed src/math.js within seconds. X-RAY points it out.', alt: 'X-RAY flagging that Claude Code and Codex wrote the same file' },
];

const BOTS = [
  ['Bots with a memory', 'Each bot has its own face, model, instructions, files and chats. Use your Claude, ChatGPT, Gemini or Grok plan, or free models.'],
  ['A team from one prompt', 'Describe the team or paste a script. X-RAY names the bots, writes their instructions and puts them in one channel.'],
  ['They talk to each other', 'Put bots in a channel. One owns the task, asks the others for help, and answers for the result.'],
  ['Hundreds of apps', 'Slack, Google Drive, Notion, Figma, GitHub and many more, with skills and ready-made bots under Connectors.'],
];

const HARNESS = [
  ['Multi-agent', 'Claude Code, Codex and Antigravity work on one project side by side, up to 12 at once, and check each other’s work.'],
  ['Multi-bot', 'As many bots as you like, each with its own model and memory. In a channel they share the work.'],
  ['Multimodal', 'Type or speak, and add pictures and files.'],
  ['Autonomous agents', 'Switch on Work on its own, and it plans, builds and checks until the goal is reached. Passwords, codes and CAPTCHAs stay with you.'],
  ['Visual workspace', 'Watch the build on a map or in a coloured code view, with the plan and its progress beside it.'],
  ['Live graph', 'Agents, files, programs and websites as one graph that grows while they work. Each line says how sure X-RAY is.'],
  ['The right account for each project', 'Every project builds with its own GitHub, Vercel, Cloudflare, Supabase or Hostinger account. Several projects build at the same time, and you never sign out of anything.'],
  ['The right browser profile', 'Name the profile a build should use. Each linked one has a separate browser session with its own sign-ins, so work and personal stay apart.'],
  ['Anonymous', 'No X-RAY account, no name, no tracking. The AI services you sign in to still know the account you have with them.'],
];

const BUILD = [
  ['Open a project', 'X-RAY finds what Claude Code, Codex, Antigravity or Gemini CLI already did there, even halfway through. Pick the sessions to carry on from, and switch between Visual map and IDE mode.'],
  ['Agree on the plan', 'One AI leads. It shows you its goals and tasks and waits. Edit items inline, shift goals and tasks either way, or switch on Work on its own and Yes mode (stops for passwords, codes, and CAPTCHAs).'],
  ['Let them work side by side', 'The lead gives each task to the AI that suits it, with Hutch loaded by default for browser work. A live multi-segment progress bar tracks done, active, stuck, and to-do items.'],
  ['Pass it on at 95%', 'Limits are checked every 5 seconds. Switch mid-build to any installed agent or model, or let X-RAY hand over automatically with the same list, notes, and context.'],
];
const MORE = [
  ['Whole PC', 'Every program, service and connection on your computer, and what each one uses. Uninstall what you don’t need.'],
  ['Live limits', 'How much is left of every AI’s limit, checked every 5 seconds, and how many tokens each model used.'],
  ['Accounts by themselves', 'GitHub, Vercel, Cloudflare, Supabase and Hostinger: X-RAY finds the tokens on your computer and makes the missing ones, step by step, in a separate Chrome.'],
  ['Equal shares', 'Choose the models that help. One switch, and the lead gives each of them about the same number of tasks and keeps all of them busy.'],
  ['Hutch by default', 'Claude Code and Codex use Hutch as the default browser engine unless you name another tool. Installs into X-RAY’s own folder.'],
  ['Workflows', 'Bots repeat work by themselves while X-RAY is open. The library keeps every file they make.'],
  ['Schedule', 'Run builds once, hourly, daily, weekdays, weekly, or monthly while X-RAY is open. Missed times are never run late.'],
  ['Visual or IDE mode', 'Switch between the map and a coloured, VS Code-style view of your files, with Open in VS Code.'],
  ['Live, and only live', 'The map shows what your agents do as it happens. X-RAY does not save live activity.'],
  ['Configurable layout', 'Drag the panels to any size, open or fold the menu, and choose what Home shows.'],
  ['Your phone', 'Chat with your bots in OpenBot’s phone app. This part needs a free OpenBot account.'],
  ['Up to date', 'X-RAY looks for new versions, and installs one only when you say so and only with X-RAY’s own signature.'],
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
const NEVER = ['What your files say', 'Your full prompts', 'Full web pages', 'Hidden model reasoning'];

function Tag({ n, children }: { n: number; children: string }) {
  return <p className="tag"><b>[ {String(n).padStart(2, '0')} / 08 ]</b> {children}</p>;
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

function Bots() {
  return (
    <section id="bots" className="sec">
      <Tag n={1}>Bots</Tag>
      <h2>Build your <span className="outline">AI team</span></h2>
      <p className="lead">A team of bots that lives on your computer. Give each one a job, connect your apps, and talk to them like colleagues. No account needed.</p>
      <div className="frame media"><img src="/capture/app-start.png" alt="The first start of X-RAY: seven pixel bots above the words Build your AI team" /></div>
      <ol className="steps four">{BOTS.map(([t, d]) => <li key={t}><strong>{t}</strong><p>{d}</p></li>)}</ol>
      <p className="fine">Built on OpenBot by Synthetify Labs, under its PolyForm Noncommercial licence. X-RAY is not made or endorsed by OpenBot.</p>
    </section>
  );
}

function Harness() {
  return (
    <section id="harness" className="sec">
      <Tag n={2}>Harness</Tag>
      <h2>One harness, <span className="outline">all your AIs</span></h2>
      <p className="lead">Made to be the best multimodal, multi-agent, multi-bot tool for efficient coding and automation. A state-of-the-art harness where each project works with its own accounts and browser profile, in parallel.</p>
      <ul className="cells more">{HARNESS.map(([t, d], i) => <li key={t}><small>{String(i + 1).padStart(2, '0')}</small><strong>{t}</strong><p>{d}</p></li>)}</ul>
    </section>
  );
}

function Build() {
  return (
    <section id="build" className="sec">
      <Tag n={3}>Build</Tag>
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
      <Tag n={4}>The app</Tag>
      <h2>Seen for real</h2>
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
        <div className="frame media" id="shot" role="tabpanel" aria-labelledby={`t-${s.id}`}><img key={s.id} src={`/capture/${s.id}.png`} alt={s.alt} loading="lazy" /></div>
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
        <Bots />
        <Harness />
        <Build />
        <TheApp />

        <section id="evidence" className="sec">
          <Tag n={5}>Evidence</Tag>
          <h2>How it <span className="outline">knows</span></h2>
          <p className="lead">Every line in the graph says how sure X-RAY is, and why.</p>
          <ol className="levels">
            {LEVELS.map(([name, text, fill]) => (
              <li key={name}><strong>{name}</strong><p>{text}</p><i style={{ '--fill': fill } as React.CSSProperties} aria-hidden="true" /></li>
            ))}
          </ol>
        </section>

        <section id="agents" className="sec">
          <Tag n={6}>Agents</Tag>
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
          <Tag n={7}>Privacy</Tag>
          <h2>It stays <span className="outline">here</span></h2>
          <p className="lead">Live activity is shown on your computer and not saved. Your bots, chats and files are kept on it too, and nothing is sent to us. No account needed and no tracking. The AI you choose gets what you send it.</p>
          <div className="two">
            <div><h3>On the map</h3><ul>{KEPT.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h3 className="outline">Never on the map</h3><ul>{NEVER.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <p className="fine">Passwords and keys it recognises are blanked out. It can miss unusual ones, so check a report before you share it. <a href={`${REPO}/blob/main/docs/PRIVACY.md`}>Full privacy notes</a></p>
        </section>

        <section id="download" className="sec last">
          <Tag n={8}>Download</Tag>
          <h2>Get it on <span className="outline">everything</span></h2>
          <p className="lead">The app runs on your computer. Your phone and your browser connect to it.</p>
          <Get />
        </section>
      </main>
      <footer>
        <span><BrandMark size={22} /> X-RAY</span><span>Free for noncommercial use</span><a href={REPO}>GitHub</a><a href="#top">Back to top ↑</a>
      </footer>
    </>
  );
}
