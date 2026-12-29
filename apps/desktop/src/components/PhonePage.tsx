import type { AppState } from "../lib/api";
import { RemoteCard } from "./RemoteCard";

export function PhonePage({ app }: { app: AppState | null }) {
  return (
    <div className="view phone-page">
      <h2>Phone</h2>
      <p className="lede">Claude in its terminal, your builds and bots, and this computer's screen, wherever you are.</p>
      <RemoteCard enabled={app?.settings.remoteEnabled ?? false} away={app?.settings.remoteAway ?? false} page />
      <p className="muted">Tip: in the phone's browser choose Share, then Add to Home Screen. It then opens like an app.</p>
    </div>
  );
}
