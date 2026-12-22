import type { AppState } from "../lib/api";
import { RemoteCard } from "./RemoteCard";
import { LinkIcon } from "./LinkIcon";

export function PhonePage({ app }: { app: AppState | null }) {
  return (
    <div className="view phone-page">
      <h2>Phone</h2>
      <p className="lede">Pair once to follow builds, control your desktop and reconnect when X-RAY is open.</p>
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
            <p>Turn on May use remote desktop for a phone you trust. Open Desktop on that phone and approve the request here.</p>
            <p className="muted">The phone can see your screen and use your keyboard and mouse. Choose Stop to end a session. Turn off the permission to block new requests.</p>
            <p className="muted">Share screen sends a view-only preview of the primary display for up to five minutes.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
