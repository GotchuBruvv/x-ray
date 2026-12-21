import { useEffect, useReducer } from "react";
import { iconUrl, onIconChanged } from "../lib/icons";

/** An icon on a dark tile. `color` draws the session ring, so two sessions of one tool stay distinguishable. */
export function Icon({ name, color, live, size = 20, label }: { name: string | null; color?: string; live?: boolean; size?: number; label?: string }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const url = iconUrl(name);
  useEffect(() => {
    if (!name || !name.startsWith("win/")) return;
    const unsub = onIconChanged(name, redraw);
    if (iconUrl(name) !== url) redraw();
    return unsub;
  }, [name, url]);
  return (
    <span className={"icon-tile" + (live ? " live" : "")} style={{ width: size, height: size, color, borderColor: color }} title={label} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {url ? <img src={url} alt="" draggable={false} /> : <b>?</b>}
    </span>
  );
}

export const ProviderIcon = ({ provider, ...rest }: { provider: string | null } & Omit<Parameters<typeof Icon>[0], "name">) =>
  <Icon name={provider && provider !== "unknown" ? `brand/${provider}` : null} {...rest} />;
