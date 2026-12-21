import type { AppState } from "../lib/api";
import { RemoteCard } from "./RemoteCard";

const STEPS: [string, string[]][] = [
  ["Android", ["Turn on Your phone, then press Pair a phone.", "Point the camera at the code and open the link in Chrome.", "Compare the code on both screens and press Approve here.", "In Chrome's menu choose Add to Home screen."]],
  ["iPhone", ["Turn on Your phone, then press Pair a phone.", "Point the Camera app at the code and open the link in Safari.", "Compare the code on both screens and press Approve here.", "Tap Share, then Add to Home Screen."]],
];

/** Everything about using X-RAY from a phone. */
export function PhonePage({ app }: { app: AppState | null }) {
  return (
    <div className="view phone-page">
      <h2>Phone</h2>
      <p className="lede">Follow your agents from anywhere. X-RAY has to stay open on this computer.</p>
      <div className="phone-cols">
        <RemoteCard enabled={app?.settings.remoteEnabled ?? false} away={app?.settings.remoteAway ?? false} />
        <div className="phone-how">{STEPS.map(([name, list]) => <section key={name}><h3>{name}</h3><ol>{list.map((s) => <li key={s}>{s}</li>)}</ol></section>)}</div>
      </div>
      <p className="muted">There is also an Android app to install yourself. You find it on the website under Download.</p>
    </div>
  );
}
