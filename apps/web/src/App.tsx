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
import { DiveDemo } from './components/Dive';
import { Relay } from './components/Relay';
import { Socials } from './components/Socials';
import { REPO, VERSION } from './release';

const NAV = [['bots', 'Bots'], ['agents', 'Agents'], ['graph', 'Graph'], ['dive', 'OpenDive'], ['harness', 'Harness'], ['privacy', 'Privacy']] as const;
type Points = [string, string][];

const NEW: [SceneId, string, string][] = [
  ['bot', 'Ask about your screen', 'Press Alt+Q in any app (Option+Space on a Mac), drag over something, and ask an agent about it. A card in Agents shows how. All shortcuts are now in one place in Settings.'],
  ['project', 'Claude’s terminal, on your phone', 'Open a build on your phone and see who is working, or open the terminal itself: watch Claude Code live, press its keys, and write or speak to it. The remote desktop scrolls now, too.'],
  ['ide', 'Changes view', 'A third view beside Visual map and IDE mode. See every changed file, send line comments to the lead, commit, push, check pull requests, and restore checkpoints. Tabs in Build can be closed and named.'],
  ['modal', 'Fits your screen, keeps your form', 'X-RAY grows and shrinks with its window, so every button can be reached. Build remembers what you wrote for each project, also after you closed X-RAY.'],
  ['account', 'AI apps in the settings', 'Install an AI app, sign in, add a second profile or a service such as DeepInfra or Command Code, in Build or on a page of the settings. Every app and model shows its logo.'],
  ['graph', 'Three agents for your videos', 'One makes films from your prompt, one posts them every day, one checks what works and asks for more. The Dashboard shows every video with its picture, and today’s goal for each site.'],
];

const MACHINES_FAQ: [string, string][] = [
  ['Is there a load balancer between machines?', 'Yes. Add computers you reach with ssh (Linux or macOS), at home or rented. With the switch on, a new build goes to the one with the most free processors and memory. Each can be Prefer, Normal, Less often, or Only when I choose it. A build runs whole on one machine; it is not split over several.'],
  ['What happens when I close my laptop?', 'A build on this computer waits while it sleeps, and goes on after you open it. A build on another machine goes on. Or let a machine stand by: it gets a copy every two minutes and takes over by itself about four minutes after this computer is gone; when you are back, the build here ends and you see the one there. If only the connection breaks, both computers may work for a while on their own copies.'],
  ['Can it balance to the cloud?', 'Yes, to a cloud computer you rent and can reach with ssh. X-RAY rents nothing, has no servers of its own and never sends your sign-ins or ssh keys there. The AI apps there need their own sign-in, once.'],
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
  ['Let them work side by side', 'The lead gives each task to the AI that suits it, or shares the work equally. A different AI checks it. Open another terminal beside it at any time: its work joins the same list.'],
  ['Pass it on at 95%', 'Limits are checked every 5 seconds once one is close. With automatic switching on, the next AI takes over at 95% with the same list, notes and context.'],
];

const DIVE: Points = [
  ['It listens as you speak', 'It acts on the first part of a sentence while you still say the rest, puts what you said last first (“open Chrome, no, Spotify”), and stops inside a sentence. Your voice interrupts it while it reads aloud.'],
  ['You are in charge', 'Moving the mouse makes its clicks wait while it still helps. A click of yours stops it while it clicks and types (you can switch that off), nothing stays on the screen after a stop, and every card and the island have an X.'],
  ['Your plan, or a live model', 'Use your Claude, Codex or OpenCode plan. Or a live voice model with your key, which hears and sees all the time. Or a server of your own.'],
  ['It asks first', 'Risky steps, such as sending or deleting, wait for a real click on a card on your screen. No AI can press it. It knows them by their names, so it can miss one. Or switch the questions off.'],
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
  ['Your layout', 'Drag the panels to any size, fold the menu, and give the map a window of its own.'],
  ['Signed updates', 'X-RAY installs an update only when you say so, and only with its own signature.'],
];

const SHOTS = [
  { id: 'app-home', title: 'Home', body: 'One question, three doors, and one short menu with your usage at the bottom.', alt: 'The Home page of X-RAY: Ask a bot, Build something, Use this computer' },
  { id: 'app-opendive', title: 'OpenDive', body: 'Experimental. Off until you switch it on. Then talk to it, or type.', alt: 'The OpenDive page of X-RAY before it is switched on: what it sees, when it asks and how to stop it' },
  { id: 'app-accounts', title: 'Accounts', body: 'A profile for work, one for home, each with its own WhatsApp, Gmail and more.', alt: 'The Accounts page of X-RAY with a list of apps to connect' },
  { id: 'app-bots', title: 'A bot in a minute', body: 'Choose a face, a name, a job and a model, or create a whole team from one prompt.', alt: 'Creating a bot in X-RAY' },
  { id: 'phone', title: 'On your phone', body: 'Scan the code once. Follow a build, use Claude’s terminal, and chat with your bots.', alt: 'Three screens of the X-RAY phone app' },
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

const TOTAL = 11;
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
      <div className="nav-start"><a href="#top" className="nav-name">X-RAY</a><Socials /></div>
      <nav aria-label="Sections">
        {NAV.slice(0, 3).map((x, i) => link(x, i))}
        <a href="#top" className="nav-mark" aria-label="Back to top"><BrandMark size={28} /></a>
        {NAV.slice(3).map((x, i) => link(x, i + 3))}
      </nav>
      <div className="nav-end"><a href="#download" className="on">Download</a></div>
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

        <Section id="new" n={1} tag={`New in ${VERSION}`} title={<>What’s <span className="outline">new</span></>} lead="See on one page what you have published and what comes next, use Claude’s terminal from your phone, ask one about anything on your screen with Alt+Q, review every change in a new Changes view, and use X-RAY in a window of any size.">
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

        <Section id="machines" n={4} tag="Machines" title={<>Build on <span className="outline">any machine</span></>} lead="Add Linux or macOS computers you reach with ssh, at home or rented, and X-RAY sends work where there is room.">
          <dl className="faq">
            {MACHINES_FAQ.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}
          </dl>
          <p className="fine">What Git ignores, such as .env, stays here. X-RAY asks once for each project and machine before anything is sent, and the whole Git history goes along. Unmerged helper branches stay behind on a move. Work comes back as branches of its own, and your open files are not touched. Each machine needs Git, tmux and an AI app; X-RAY offers to install them. Windows machines cannot be such a machine yet. Tested with real ssh and tmux on Linux at GitHub, not with a rented cloud computer.</p>
        </Section>

        <Section id="graph" n={5} tag="Graph" title={<>See every <span className="outline">step</span></>} lead="Files, programs and websites as one graph that grows while your agents work. Scroll to play a minute of three agents.">{null}</Section>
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

        <Section id="ide" n={6} tag="IDE & Changes" title={<>Read it as it’s <span className="outline">written</span></>} lead="Switch from the map to a coloured code view, or open Changes to review every line, send comments to the lead, commit, push, check pull requests, and go back to a checkpoint. It never forces a push.">
          <IdeDemo />
        </Section>

        <Section id="dive" n={7} tag="OpenDive" title={<>It uses your <span className="outline">computer</span><span className="exp">Experimental</span></>} lead="Talk to the island at the top of your screen. OpenDive sees the screen, clicks and types for you, and listens the whole time.">
          <DiveDemo />
          <Four points={DIVE} />
          <p className="fine">Experimental: it can click the wrong thing, so stay at the computer. It ends by itself only when your plan’s limit is used up, when you have to sign in, or when the AI does not answer or keeps failing. While it works, pictures of your screen go to the AI you chose. For Windows only. In a simulation without a model, acting on the first part of a sentence took 0.55 seconds instead of 1.9 seconds. It also waits for a change on the screen and clicks without asking the AI. In our own trials with Claude Sonnet the first step came 1.1 to 1.8 seconds after the request, and a form of 14 steps took 4 to 5 seconds. The hands and eyes are <a href="https://github.com/lymvista/DeskDive">DeskDive</a>, open source. Skydive belongs to OpenAI, which has nothing to do with X-RAY. <a href={`${REPO}/blob/main/opendive/README.md`}>How it works</a></p>
        </Section>

        <Section id="harness" n={8} tag="Harness" title={<>One harness, <span className="outline">all your AIs</span></>} lead="Made to be the best multimodal, multi-agent, multi-bot tool for efficient coding and automation.">
          <ul className="duo">{HARNESS.map((x) => <li key={x.title}><Scene id={x.id} /><div><strong>{x.title}</strong><p>{x.text}</p></div></li>)}</ul>
          <ul className="cells more">{MORE.map(([t, d], i) => <li key={t}><small>{String(i + 1).padStart(2, '0')}</small><strong>{t}</strong><p>{d}</p></li>)}</ul>
        </Section>

        <Section id="app" n={9} tag="The app" title="Seen for real" lead="Pictures of the version you download.">
          <Shots />
        </Section>

        <Section id="privacy" n={10} tag="Privacy" title={<>It stays <span className="outline">here</span></>} lead="No X-RAY account, no name and no tracking. Live activity is shown and not saved. Your bots, chats and files are kept on your computer.">
          <div className="two">
            <div><h3>On the map</h3><ul>{KEPT.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h3 className="outline">Never on the map</h3><ul>{NEVER.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <p className="fine">The AI services you sign in to get what you send them, and know the account you have with them. Passwords and keys X-RAY recognises are blanked out. It can miss unusual ones, so check a report before you share it. <a href={`${REPO}/blob/main/docs/PRIVACY.md`}>Full privacy notes</a></p>
        </Section>

        <Section id="download" n={11} tag="Download" title={<>Get it on <span className="outline">everything</span></>} lead="The app runs on your computer. Your phone and your browser connect to it." last>
          <Get />
        </Section>
      </main>
      <footer>
        <span><BrandMark size={22} /> X-RAY</span><Socials /><span>Free for noncommercial use</span><a href="#top">Back to top ↑</a>
      </footer>
    </>
  );
}
