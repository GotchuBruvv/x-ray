import { useRef, useState } from 'react';
import { useClock } from '../hooks/useClock';
import { CREW } from '../lib/scenes';
import { BotFace } from './Pixels';

const PROMPT = 'A small studio for my channel: one finds topics, one writes, one checks facts, one plans the week.';
const TEAM = [['Nova', 'Finds topics'], ['Quill', 'Writes the scripts'], ['Vera', 'Checks the facts'], ['Otto', 'Plans the week']];
const TYPED = 3.2, PLANNED = 4.1, GAP = 0.45, TALK = PLANNED + GAP * 4 + 0.3;
const CHAT: [number, string][] = [[1, 'Nova, which topic is first?'], [0, 'Small robots. Three sources are in the channel.'], [2, 'Two of them hold up. I marked the third.']];

/** One prompt becomes a team, step by step on one clock. */
export function TeamDemo() {
  const box = useRef<HTMLElement>(null), [t, setT] = useState(0);
  useClock(box, (s) => setT(Math.round(s * 20) / 20), 11, 12.5);
  const typed = PROMPT.slice(0, Math.round((t / TYPED) * PROMPT.length)), step = t < TYPED ? 0 : t < PLANNED ? 1 : t < TALK ? 2 : 3;
  return (
    <figure className="frame demo team" ref={box}>
      <figcaption><span>Example</span><ol>{['Prompt', 'Plan', 'Bots', 'Channel'].map((x, i) => <li key={x} data-on={i <= step || undefined}>{x}</li>)}</ol></figcaption>
      <div className="team-body" aria-hidden="true">
        <div className="team-prompt"><small>Describe your team, or paste a script</small><p>{typed}<i data-on={t < TYPED || undefined} /></p><b data-on={step > 0 || undefined}>{step === 1 ? 'Planning the team...' : 'Create bots'}</b></div>
        <ul className="team-bots">{TEAM.map(([name, job], i) => (
          <li key={name} data-in={t > PLANNED + i * GAP || undefined}><BotFace shape={CREW[i][0]} color={CREW[i][1]} seed={i} /><div><strong>{name}</strong><span>{job}</span></div></li>
        ))}</ul>
        <ol className="team-chat"><li className="team-name" data-in={step === 3 || undefined}># Studio</li>{CHAT.map(([who, text], i) => (
          <li key={text} data-in={t > TALK + 0.5 + i * 0.9 || undefined}><b style={{ color: CREW[who][1] }}>{TEAM[who][0]}</b> {text}</li>
        ))}</ol>
      </div>
    </figure>
  );
}

type Kind = 'k' | 's' | 'f' | 'c' | 'n' | 't' | '';
const FILES: { name: string; state: 'M' | 'A' | ''; code: [Kind, string][][] }[] = [
  { name: 'jwt.ts', state: 'M', code: [
    [['k', 'import'], ['', ' { sign } '], ['k', 'from'], ['s', " 'jose'"]], [],
    [['c', '// written by Codex, checked by Claude Code']],
    [['k', 'export async function'], ['f', ' createToken'], ['', '(user: '], ['t', 'User'], ['', ') {']],
    [['k', '  const'], ['', ' claims = { sub: user.id }']], [['k', '  return'], ['f', ' sign'], ['', '(claims, {']],
    [['', '    expiresIn: '], ['s', "'15m'"], ['', ',']], [['', '    retries: '], ['n', '3'], ['', ',']], [['', '  })']], [['', '}']] ] },
  { name: 'routes.ts', state: 'A', code: [
    [['k', 'import'], ['', ' { createToken } '], ['k', 'from'], ['s', " './jwt'"]], [],
    [['f', 'app'], ['', '.post('], ['s', "'/login'"], ['', ', '], ['k', 'async'], ['', ' (req) => {']],
    [['k', '  const'], ['', ' user = '], ['k', 'await'], ['f', ' find'], ['', '(req.body)']],
    [['k', '  if'], ['', ' (!user) '], ['k', 'throw new'], ['t', ' NotFound'], ['', '()']],
    [['k', '  return'], ['', ' { token: '], ['k', 'await'], ['f', ' createToken'], ['', '(user) }']], [['', '})']] ] },
];
const TREE: [number, string, number][] = [[0, 'src', -1], [1, 'auth', -1], [2, 'jwt.ts', 0], [1, 'api', -1], [2, 'routes.ts', 1], [0, 'tests', -1], [1, 'auth.test.ts', -1], [0, 'package.json', -1]];
const TURN = 6.4;

/** The files as X-RAY's IDE mode shows them, written while you watch. */
export function IdeDemo() {
  const box = useRef<HTMLElement>(null), [t, setT] = useState(0);
  useClock(box, (s) => setT(Math.round(s * 20) / 20), TURN - 0.1, TURN * 2);
  const at = Math.floor(t / TURN) % 2, file = FILES[at], time = t % TURN;
  let left = Math.round(time * 70), lines = 0;
  return (
    <figure className="frame demo ide" ref={box}>
      <figcaption><span>Example</span><span>{at ? 'Claude Code' : 'Codex'} is writing {file.name}</span></figcaption>
      <div className="ide-body" aria-hidden="true">
        <ul className="ide-tree">{TREE.map(([deep, name, f]) => { const state = f >= 0 && (f < at || (f === at && time > 1) || (f === 0 && at === 1)) ? FILES[f].state : ''; return <li key={name} data-on={f === at || undefined} data-git={state || undefined} style={{ paddingLeft: 14 + deep * 14 }}><span>{name}</span><b>{state}</b></li>; })}</ul>
        <div className="ide-main">
          <div className="ide-tabs">{FILES.map((f, i) => <span key={f.name} data-on={i === at || undefined}>{f.name}</span>)}</div>
          <pre>{file.code.map((line, i) => {
            if (left <= 0 && i) return <div key={i}><i>{i + 1}</i></div>;
            lines = i; const parts = line.map(([kind, text], n) => { const cut = text.slice(0, Math.max(0, left)); left -= text.length; return <span key={n} data-t={kind || undefined}>{cut}</span>; }); left -= 4;
            return <div key={i} data-now={left <= 0 || undefined}><i>{i + 1}</i>{parts}{left <= 0 && <u />}</div>;
          })}</pre>
          <div className="ide-foot"><span>main</span><span>Line {lines + 1}</span><span>Read only</span><span>Open in VS Code</span></div>
        </div>
      </div>
    </figure>
  );
}
