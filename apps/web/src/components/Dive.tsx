import { useRef, useState } from 'react';
import { useClock } from '../hooks/useClock';

const FIRST = 'Open the calculator and press seven', CHANGE = 'Then add five', ANSWER = 'Done. It says twelve.';
const TYPED = 1.6, OPEN = 2.9, SEVEN = 4.1, CHANGED = 4.4, SAID = 5.3, FIVE = 6.6, DONE = 7.4;
const KEYS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '-', '0', '.', '=', '+'];

/** One conversation on one clock: a request, a change while it works, and an answer. */
export function DiveDemo() {
  const box = useRef<HTMLElement>(null), [t, setT] = useState(0);
  useClock(box, (s) => setT(Math.round(s * 30) / 30), 8.6, 10.6);
  const part = (text: string, from: number, to: number) => text.slice(0, Math.max(0, Math.round(((t - from) / (to - from)) * text.length)));
  const said = t > CHANGED ? part(CHANGE, CHANGED, SAID) : part(FIRST, 0, TYPED);
  const steps: [string, number, number][] = [['Opening Calculator', TYPED + 0.3, OPEN], ['Pressing 7', OPEN + 0.2, SEVEN], ['Pressing + 5 =', SAID + 0.2, FIVE]];
  const hit = (k: string) => (k === '7' && Math.abs(t - SEVEN) < 0.25) || ('+5='.includes(k) && Math.abs(t - FIVE + 0.2) < 0.3);
  return (
    <figure className="frame demo dive-demo" ref={box}>
      <figcaption><span>Example</span><span>Shown faster than it is</span></figcaption>
      <div className="dive-desk" aria-hidden="true">
        <div className="dive-glass" data-going data-done={t > DONE || undefined}>
          <b>{t > DONE ? ANSWER : t > CHANGED || t < TYPED ? `"${said}"` : 'Listening'}</b>
          <ol>{steps.map(([name, from, to]) => t > from && <li key={name} data-state={t > to ? 'done' : 'now'}><i />{name}</li>)}</ol>
        </div>
        <div className="dive-calc" data-in={t > OPEN - 0.25 || undefined}>
          <strong>{t > FIVE ? 12 : t > SEVEN ? 7 : 0}</strong>
          <div>{KEYS.map((k) => <span key={k} data-hit={hit(k) || undefined}>{k}</span>)}</div>
        </div>
      </div>
    </figure>
  );
}
