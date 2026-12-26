import type { AppState } from "../lib/api";
import { RemoteCard } from "./RemoteCard";

export function PhonePage({ app }: { app: AppState | null }) {
  return (
    <div className="view phone-page">
      <h2>Phone</h2>
      <p className="lede">Your bots, your builds, OpenDive and this computer's screen, on your phone.</p>
      <RemoteCard enabled={app?.settings.remoteEnabled ?? false} away={app?.settings.remoteAway ?? false} />
      <p className="muted">Tip: in the phone's browser choose Share, then Add to Home Screen. It then opens like an app.</p>
    </div>
  );
}
