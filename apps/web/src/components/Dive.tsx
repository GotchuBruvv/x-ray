import { useRef, useState } from 'react';
import { useClock } from '../hooks/useClock';

const ASK = 'open Calculator then press 7';
const TYPED = 1.7, OPEN = 2.1, READY = 3.0, PRESSED = 3.5, DONE = 3.7;
const KEYS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '-', '0', '.', '=', '+'];

/** The island does a small task on a desktop, on one clock. */
export function DiveDemo() {
  const box = useRef<HTMLElement>(null), [t, setT] = useState(0);
  useClock(box, (s) => setT(Math.round(s * 30) / 30), 4.4, 6.4);
  const typed = ASK.slice(0, Math.round((t / TYPED) * ASK.length)), going = t > OPEN;
  const steps: [string, number, number, string][] = [['Open Calculator', OPEN, READY, '0.7 s'], ['Press 7', READY + 0.1, PRESSED, '54 ms']];
  return (
    <figure className="frame demo dive-demo" ref={box}>
      <figcaption><span>Example</span><span>Real runs took 0.8 seconds, nearly all of it Calculator starting</span></figcaption>
      <div className="dive-desk" aria-hidden="true">
        <div className="dive-glass" data-going={going || undefined} data-done={t > DONE || undefined}>
          {!going ? <><b>What should I do?</b><p>{typed}<i data-on={t < TYPED || undefined} /></p><span data-on={t > TYPED + 0.15 || undefined}>Go</span></>
            : <ol>{steps.map(([name, from, to, time]) => t > from && <li key={name} data-state={t > to ? 'done' : 'now'}><i />{name}<small>{t > to ? time : ''}</small></li>)}</ol>}
        </div>
        <div className="dive-calc" data-in={t > READY - 0.25 || undefined}>
          <strong>{t > PRESSED ? 7 : 0}</strong>
          <div>{KEYS.map((k) => <span key={k} data-hit={(k === '7' && t > PRESSED - 0.15 && t < PRESSED + 0.3) || undefined}>{k}</span>)}</div>
        </div>
      </div>
    </figure>
  );
}

/** Median times from "the button is there" to "it was pressed": opendive/docs/benchmarks/clicks.json. */
const LANES: [name: string, how: string, ms: number, shown: string][] = [
  ['The usual way', 'Picture, model, click', 659, '659 ms'],
  ['OpenDive, the same model deciding', 'Reads the controls, not a picture', 0, ''],
  ['OpenDive, from pixels alone', 'No model needed', 24, '24 ms'],
  ['OpenDive, through the controls', 'No model needed', 3.9, '3.9 ms'],
];
export function DiveRace({ deciding }: { deciding: number }) {
  const box = useRef<HTMLElement>(null), [t, setT] = useState(0);
  useClock(box, (s) => setT(s), 3.4, 5);
  const slow = 4; // a second on the page is a quarter of a second in truth
  return (
    <figure className="frame demo dive-race" ref={box}>
      <figcaption><span>Measured</span><span>From the button appearing to the press, four times slower than real</span></figcaption>
      <ol>{LANES.map(([name, how, own, label]) => {
        const ms = own || deciding, at = Math.min(1, (t * 1000) / slow / ms), part = (ms / 659) * 100;
        return <li key={name} data-done={at >= 1 || undefined}><div><strong>{name}</strong><span>{how}</span></div><div className="dive-lane"><i style={{ width: `${Math.max(0.6, part * at)}%` }} /></div><b>{at >= 1 ? label || `${ms} ms` : ''}</b></li>;
      })}</ol>
    </figure>
  );
}
