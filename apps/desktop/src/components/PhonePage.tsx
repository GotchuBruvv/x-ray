import type { AppState } from "../lib/api";
import { RemoteCard } from "./RemoteCard";
import { LinkIcon } from "./LinkIcon";

export function PhonePage({ app }: { app: AppState | null }) {
  return (
    <div className="view phone-page">
      <h2>Phone</h2>
      <p className="lede">Pair once to follow builds, view your desktop and reconnect when X-RAY is open.</p>
      <div className="phone-cols">
        <RemoteCard enabled={app?.settings.remoteEnabled ?? false} away={app?.settings.remoteAway ?? false} />
        <div className="phone-how" style={{gridTemplateColumns:"minmax(0,1fr)", gap:26}}>
          <section>
            <h3 style={{display:"flex", alignItems:"center", gap:9}}><LinkIcon name="qr" /> Connect Android or iPhone</h3>
            <ol>
              <li>Join the same Wi-Fi as this computer and choose {app?.settings.remoteEnabled ? "Pair a phone" : "Enable and pair a phone"}.</li>
              <li>Scan the code with your camera. Open the link in Chrome on Android or Safari on iPhone.</li>
              <li>Compare the six digits on both screens. Approve only if they match.</li>
            </ol>
            <p className="muted">For quick access, choose Add to Home Screen from Chrome's menu or Safari's Share menu.</p>
            <p className="muted">Prefer the Android app? Find it under Download on the X-RAY website.</p>
          </section>
          <section>
            <h3 style={{display:"flex", alignItems:"center", gap:9}}><LinkIcon name="screen" /> Remote desktop</h3>
            <p>Open Desktop on your paired phone. Choose Share screen beside its name here to share your primary display for up to five minutes.</p>
            <p className="muted">For full keyboard and mouse control, set up Chrome Remote Desktop separately on this computer.</p>
            <a className="btn small" href="https://remotedesktop.google.com/access" target="_blank" rel="noopener noreferrer">Set up Chrome Remote Desktop ↗</a>
          </section>
        </div>
      </div>
    </div>
  );
}
