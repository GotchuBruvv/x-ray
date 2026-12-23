import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Hero } from './components/Hero';
import { Replay } from './components/Replay';
import { BrandMark } from './components/marks';
import { useSeen } from './hooks/useClock';
import type { SceneId } from './lib/scenes';
import { Scene } from './components/Pixels';
import { IdeDemo, TeamDemo } from './components/Demos';
import { logo } from './lib/logos';
import { Get } from './components/Get';
import { DiveDemo, DiveRace } from './components/Dive';
import { Relay } from './components/Relay';
import { REPO, VERSION } from './release';

const NAV = [['bots', 'Bots'], ['agents', 'Agents'], ['graph', 'Graph'], ['dive', 'OpenDive'], ['harness', 'Harness'], ['privacy', 'Privacy']] as const;
type Points = [string, string][];

const NEW: [SceneId, string, string][] = [
  ['modal', 'Talk to OpenDive', 'A small island listens. It opens the first program while you still speak, and stops when you say stop. Experimental.'],
  ['agent', 'Your phone connects by itself', 'Scan the code once. Remote desktop, bots and builds are there, and fill the screen when you turn the phone.'],
  ['account', 'Two WhatsApps, three Gmails', 'Profiles keep your accounts apart, and your bots write from the right one.'],
  ['project', 'Everything installed for you', 'The first start gets what is missing: AI apps, speech and more. Settings can show it again.'],
  ['bot', 'Soft and clear', 'Light glass and round corners. The bots stay blocky.'],
];

const BOTS: Points = [
  ['Bots with a memory', 'Each bot has its own face, model, instructions, files and chats. Use your Claude, ChatGPT, Gemini or Grok plan, or free models.'],
  ['They talk to each other', 'Put bots in a channel. One owns the task, asks the others for help, and answers for the result.'],
  ['Many apps', 'Notion, Figma, Linear, GitHub and many more, with skills and ready-made bots under Connectors.'],
  ['Work that repeats', 'Workflows and a schedule run while X-RAY is open. The library keeps every file they make.'],
];

const BUILD: Points = [
  ['Open a project', 'X-RAY finds what Claude Code, Codex, Antigravity or Gemini CLI already did there. Pick the sessions to carry on from.'],
  ['Agree on the plan', 'One AI leads. It shows you its goals and tasks and waits. Change them, or switch on Work on its own.'],
  ['Let them work side by side', 'The lead gives each task to the AI that suits it, or shares the work equally. A different AI checks it.'],
  ['Pass it on at 95%', 'Limits are checked every 5 seconds. With automatic switching on, the next AI takes over at 95% with the same list, notes and context.'],
];

/** opendive/docs/benchmarks/clicks.json, rounded */
const DECIDING = 57;
const DIVE: Points = [
  ['It listens', 'What you say is written down on your computer. Change your mind while it works, and it follows. Or let it show you where to click.'],
  ['Fast because it reads', 'Programs tell Windows about their own buttons. OpenDive asks for those, not for a picture, and looks again only where something changed.'],
  ['Your model, or none', 'Plain requests need no model. For free ones use a local model, Ollama, LM Studio, or your Claude, Codex, Gemini or OpenCode subscription, with the model and effort you choose.'],
  ['It asks first', 'Before it sends, buys or deletes something. Passwords stay with you, and it never opens a command line by itself.'],
];

const HARNESS: { id: SceneId; title: string; text: string }[] = [
  { id: 'account', title: 'The right account for each project', text: 'Every project builds with its own GitHub, Vercel, Cloudflare, Supabase or Hostinger account, and in the linked browser profile you name. You never sign out of anything.' },
  { id: 'project', title: 'Projects in parallel', text: 'Several projects build at the same time, each in its own folder with its own agents, plan and accounts.' },
  { id: 'agent', title: 'Autonomous agents', text: 'Switch on Work on its own, and they plan, build and check until the goal is reached. Passwords and CAPTCHAs stay with you.' },
  { id: 'modal', title: 'Multimodal', text: 'Type or speak, and add pictures and files.' },
];
const MORE: Points = [
  ['Any service', 'DeepSeek, OpenRouter, Grok, Kimi and more through OpenCode. You type the key there, and X-RAY does not see it.'],
  ['Live limits', 'How much is left of every AI’s limit, and how many tokens each model used.'],
  ['Browser automation', 'Builds use Hutch, a separate Chrome, for work on websites. One switch in Settings turns it off.'],
  ['Schedule', 'Run builds once, hourly, daily, weekly or monthly while X-RAY is open.'],
  ['Your layout', 'Drag the panels to any size, fold the menu, and choose what Home shows.'],
  ['Signed updates', 'X-RAY installs an update only when you say so, and only with its own signature.'],
];

const SHOTS = [
  { id: 'app-home', title: 'Home', body: 'One question, three doors, and one short menu with your usage at the bottom.', alt: 'The Home page of X-RAY: Ask a bot, Build something, Use this computer' },
  { id: 'app-opendive', title: 'OpenDive', body: 'Experimental. Off until you switch it on. Then talk to it, or type.', alt: 'The OpenDive page of X-RAY with the buttons Talk to it and Type instead' },
  { id: 'app-accounts', title: 'Accounts', body: 'A profile for work, one for home, each with its own WhatsApp, Gmail and more.', alt: 'The Accounts page of X-RAY with a list of apps to connect' },
  { id: 'app-bots', title: 'A bot in a minute', body: 'Choose a face, a name, a job and a model, or create a whole team from one prompt.', alt: 'Creating a bot in X-RAY' },
  { id: 'phone', title: 'On your phone', body: 'Scan the code once. Home, bots and everything else fill the screen.', alt: 'Three screens of the X-RAY phone app' },
  { id: 'app-start', title: 'The first start', body: 'Choose free models or your own plan. No account is needed.', alt: 'The first start of X-RAY' },
  { id: 'app-tour', title: 'Every part, in motion', body: 'Building, agents, OpenDive and the phone: each step of the first start plays an example.', alt: 'The phone step of the first start, with a computer and a phone that steers it' },
];

const LEVELS = [
  ['Exact', 'The agent reported it, or your computer tied it to one program.', 1],
  ['Probable', 'The timing or the parent program fits.', 0.55],
  ['Ambiguous', 'More than one agent could have done it.', 0.25],
  ['Unknown', 'It happened. X-RAY can’t say who did it, and says so.', 0.06],
] as const;

const AGENTS = [
  ['claude-code', 'Claude Code', 'Hooks'], ['codex', 'Codex', 'Event stream'], ['antigravity', 'Antigravity', 'Watched + imports'], ['gemini-cli', 'Gemini CLI', 'Watched'],
  ['cursor', 'Cursor', 'Watched'], ['opencode', 'OpenCode', 'Builds + watched'], ['ollama', 'Ollama', 'Watched'], ['lmstudio', 'LM Studio', 'Watched'],
];

const KEPT = ['Files read and changed', 'Programs and commands run', 'Addresses connected to', 'Searches and pages opened', 'Plans an agent shares'];
const NEVER = ['What your files say', 'Your full prompts', 'Full web pages', 'Hidden model reasoning'];

const TOTAL = 10;
/** Every section is built the same way: number, title, one sentence, then what there is to see. */
function Section({ id, n, tag, title, lead, children, last }: { id: string; n: number; tag: string; title: ReactNode; lead: string; children: ReactNode; last?: boolean }) {
  const box = useRef<HTMLElement>(null), seen = useSeen(box);
  return (
    <section id={id} className={`sec${last ? ' last' : ''}`} ref={box} data-in={seen || undefined}>
      <header className="sec-head">
        <p className="tag"><b>[ {String(n).padStart(2, '0')} / {String(TOTAL).padStart(2, '0')} ]</b> {tag}</p>
        <h2>{title}</h2>
        <p className="lead">{lead}</p>
      </header>
      {children}
    </section>
  );
}
const Four = ({ points }: { points: Points }) => <ol className="steps four">{points.map(([t, d]) => <li key={t}><strong>{t}</strong><p>{d}</p></li>)}</ol>;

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
        {NAV.slice(0, 3).map((x, i) => link(x, i))}
        <a href="#top" className="nav-mark" aria-label="Back to top"><BrandMark size={28} /></a>
        {NAV.slice(3).map((x, i) => link(x, i + 3))}
      </nav>
      <div className="nav-end"><a href={REPO}>GitHub</a><a href="#download" className="on">Download</a></div>
    </header>
  );
}

function Shots() {
  const [on, setOn] = useState(0);
  const s = SHOTS[on];
  return (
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
      <div className="frame media" id="shot" role="tabpanel" aria-labelledby={`t-${s.id}`}><img key={s.id} src={`/capture/${s.id}.png`} alt={s.alt} width="1380" height="860" loading="lazy" /></div>
    </div>
  );
}

export function App() {
  return (
    <>
      <a href="#new" className="skip">Skip to content</a>
      <div className="edge-frame" aria-hidden="true" />
      <Header />
      <main>
        <Hero />

        <Section id="new" n={1} tag={`New in ${VERSION}`} title={<>What’s <span className="outline">new</span></>} lead="It uses your computer for you, connects your phone by itself, and got much simpler.">
          <ul className="news">{NEW.map(([id, t, d]) => <li key={t}><Scene id={id} /><strong>{t}</strong><p>{d}</p></li>)}</ul>
          <p className="fine"><a href={`${REPO}/blob/main/CHANGELOG.md`}>Everything that changed</a></p>
        </Section>

        <Section id="bots" n={2} tag="Bots" title={<>Build your <span className="outline">AI team</span></>} lead="A team of bots that lives on your computer. Describe it once, and X-RAY names the bots, writes their instructions and puts them in one channel.">
          <TeamDemo />
          <Four points={BOTS} />
          <p className="fine">Built on OpenBot by Synthetify Labs, under its PolyForm Noncommercial licence. X-RAY is not made or endorsed by OpenBot.</p>
        </Section>

        <Section id="agents" n={3} tag="Agents" title={<>Work that <span className="outline">doesn’t stop</span></>} lead="Several AIs build one project together. You set the goal and see everything. They pass the work on to each other until it is done.">
          <Relay />
          <Four points={BUILD} />
          <p className="fine">It uses the AI apps and accounts you already have, and never goes around a limit. The lead can be Claude Code, Codex, Antigravity or OpenCode. X-RAY has to stay open while they work.</p>
        </Section>

        <Section id="graph" n={4} tag="Graph" title={<>See every <span className="outline">step</span></>} lead="Files, programs and websites as one graph that grows while your agents work. Scroll to play a minute of three agents.">{null}</Section>
        <Replay />
        <div className="sec after">
          <h3 className="sub">How it knows</h3>
          <p className="fine">Every line in the graph says how sure X-RAY is, and why.</p>
          <ol className="levels">
            {LEVELS.map(([name, text, fill]) => (
              <li key={name}><strong>{name}</strong><p>{text}</p><i style={{ '--fill': fill } as React.CSSProperties} aria-hidden="true" /></li>
            ))}
          </ol>
          <h3 className="sub">Who it watches</h3>
          <ul className="watch">{AGENTS.map(([id, name, how]) => <li key={id}><img src={logo(id)} width="28" height="28" alt="" /><strong>{name}</strong><span>{how}</span></li>)}</ul>
          <p className="fine">Tested in real sessions: Claude Code, Codex, Antigravity and OpenCode. Logos belong to their owners, who don’t endorse X-RAY.</p>
        </div>

        <Section id="ide" n={5} tag="IDE" title={<>Read it as it’s <span className="outline">written</span></>} lead="Switch from the map to a coloured code view: your files, tabs and what changed in Git, while the agents write.">
          <IdeDemo />
        </Section>

        <Section id="dive" n={6} tag="OpenDive" title={<>It uses your <span className="outline">computer</span><span className="exp">Experimental</span></>} lead="Say it in the island at the top of your screen. OpenDive clicks and types it, proves every step, and stops when you say so or touch the mouse.">
          <DiveDemo />
          <DiveRace deciding={DECIDING} />
          <Four points={DIVE} />
          <p className="fine">Experimental: it can click the wrong thing, so stay at the computer. Measured on a laptop with an RTX 4060, on OpenDive’s own practice window. OpenAI’s Skydive reports 17 to 26 times faster answers than its older way of using a computer, and gives no times in milliseconds, so nobody can compare the two directly. OpenDive has not run OSWorld, the test that Skydive reports. <a href={`${REPO}/blob/main/opendive/docs/performance.md`}>All numbers and how they were measured</a></p>
        </Section>

        <Section id="harness" n={7} tag="Harness" title={<>One harness, <span className="outline">all your AIs</span></>} lead="Made to be the best multimodal, multi-agent, multi-bot tool for efficient coding and automation.">
          <ul className="duo">{HARNESS.map((x) => <li key={x.title}><Scene id={x.id} /><div><strong>{x.title}</strong><p>{x.text}</p></div></li>)}</ul>
          <ul className="cells more">{MORE.map(([t, d], i) => <li key={t}><small>{String(i + 1).padStart(2, '0')}</small><strong>{t}</strong><p>{d}</p></li>)}</ul>
        </Section>

        <Section id="app" n={8} tag="The app" title="Seen for real" lead="Pictures of the version you download.">
          <Shots />
        </Section>

        <Section id="privacy" n={9} tag="Privacy" title={<>It stays <span className="outline">here</span></>} lead="No X-RAY account, no name and no tracking. Live activity is shown and not saved. Your bots, chats and files are kept on your computer.">
          <div className="two">
            <div><h3>On the map</h3><ul>{KEPT.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h3 className="outline">Never on the map</h3><ul>{NEVER.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <p className="fine">The AI services you sign in to get what you send them, and know the account you have with them. Passwords and keys X-RAY recognises are blanked out. It can miss unusual ones, so check a report before you share it. <a href={`${REPO}/blob/main/docs/PRIVACY.md`}>Full privacy notes</a></p>
        </Section>

        <Section id="download" n={10} tag="Download" title={<>Get it on <span className="outline">everything</span></>} lead="The app runs on your computer. Your phone and your browser connect to it." last>
          <Get />
        </Section>
      </main>
      <footer>
        <span><BrandMark size={22} /> X-RAY</span><span>Free for noncommercial use</span><a href={REPO}>GitHub</a><a href="#top">Back to top ↑</a>
      </footer>
    </>
  );
}
