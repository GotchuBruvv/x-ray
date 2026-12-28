import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { SERVICE_ICON } from "../lib/serviceIcons";
import { SITE_ICON } from "../lib/siteIcons";

/** Filled pictures in two tones: the first path is the pale body, the second the clear part on it. */
const ART = {
  posted: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M10.7 16.6 6.3 12.2l1.7-1.7 2.7 2.7 5.5-5.7 1.7 1.7z"],
  scheduled: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M10.8 6h2.4v5.6l3.7 2.5-1.3 2-4.8-3.2z"],
  later: ["M5 2h14v5l-5 5 5 5v5H5v-5l5-5-5-5z", "M4 2h16v2.4H4zM4 19.6h16V22H4zM8 8h8l-4 4zM8 18.6l4-4 4 4z"],
  blocked: ["M12 1.8 23 21.5H1z", "M10.8 8.5h2.4v6.2h-2.4zM10.8 16.3h2.4v2.4h-2.4z"],
  skipped: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M7 10.8h10v2.4H7z"],
  unplanned: ["M3 5h18v16H3z", "M7 2h2.4v5H7zM14.6 2H17v5h-2.4zM10.8 9.5h2.4v2.8H16v2.4h-2.8v2.8h-2.4v-2.8H8v-2.4h2.8z"],
  all: ["M2 9l10-6 10 6-10 6z", "M2 13.5l2.6-1.6L12 16.3l7.4-4.4 2.6 1.6-10 6z"],
  goal: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zm0 3.2a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6z"],
  week: ["M2 20h20v2H2z", "M4 11h4v8H4zM10 4h4v15h-4zM16 8h4v11h-4z"],
  short: ["M6 1h12v22H6z", "M10 8l5.5 4-5.5 4z"],
  video: ["M1 4h22v16H1z", "M9.5 8l6.5 4-6.5 4z"],
  series: ["M4 7h19v14H4z", "M1 3h17v2.4H3.4V17H1zM11 10l6 4-6 4z"],
  content: ["M2 8h20v13H2z", "M2 3h20v4H2zM5 3l2 4h2.5l-2-4zM11 3l2 4h2.5l-2-4zM17 3l2 4h2.5l-2-4zM10 11l5.5 3.5L10 18z"],
  browser: ["M1 3h22v18H1z", "M1 3h22v5H1zM4 4.7h1.8v1.8H4zm3.2 0H9v1.8H7.2zM10.5 4.7H20v1.8h-9.5z"],
  project: ["M2 7h20v14H2z", "M2 3h8l2 3h10v3H2z"],
  agents: ["M4 8h16v11H4zM6 20h3v2H6zM15 20h3v2h-3z", "M11 3h2v5h-2zM7.5 11.5H10V14H7.5zM14 11.5h2.5V14H14zM1 11h2v4H1zM21 11h2v4h-2z"],
  maker: ["M2 8h20v13H2z", "M2 3h20v4H2zM5 3l2 4h2.5l-2-4zM11 3l2 4h2.5l-2-4zM17 3l2 4h2.5l-2-4zM10 11l5.5 3.5L10 18z"],
  poster: ["M2 11 22 2l-5 19-6-5z", "M22 2 9 14.5V22l3.3-4.6z"],
  checker: ["M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", "M15.2 17.2l2-2L23 21l-2 2zM6 10h2v4H6zM9 6h2v8H9zM12 8.5h2V14h-2z"],
  chat: ["M2 3h20v14H11l-6 5v-5H2z", "M6 7h12v2H6zM6 11h8v2H6z"],
  play: ["M3 3h18v18H3z", "M9 7l8 5-8 5z"],
  power: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M10.8 5h2.4v7h-2.4zM8.2 7.4 9.5 9.3a4 4 0 1 0 5 0l1.3-1.9a6.3 6.3 0 1 1-7.6 0z"],
  sparkle: ["M10 5l2.2 5.8L18 13l-5.8 2.2L10 21l-2.2-5.8L2 13l5.8-2.2z", "M18.5 1.5l1.2 3.3L23 6l-3.3 1.2-1.2 3.3-1.2-3.3L14 6l3.3-1.2z"],
  open: ["M3 5h16v16H3z", "M13 2h9v9h-2.6V6.4l-7.6 7.6-1.8-1.8L17.6 4.6H13z"],
  accounts: ["M3 22a9 9 0 0 1 18 0z", "M12 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10z"],
} as const;
export type DashIconName = keyof typeof ART;

/** Only decoration: the words are always beside it, or in the label of what it stands in. */
export function DashIcon({ name, size = 16 }: { name: DashIconName; size?: number }) {
  return <svg className={`dash-icon di-${name}`} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path opacity=".32" d={ART[name][0]} /><path d={ART[name][1]} /></svg>;
}

/** The site's own mark on its own colour, as people know it from their phone. */
export function SiteLogo({ name, size = 28 }: { name: string; size?: number }) {
  const known = Object.hasOwn(SITE_ICON, name) ? SITE_ICON[name] : undefined;
  return <span className="site-logo" aria-hidden="true" data-site={name.toLowerCase()} style={{ width: size, height: size, ...(known && known[1] !== "currentColor" ? { background: known[1] } : {}) }}>
    {known ? <svg width={size * .62} height={size * .62} viewBox="0 0 24 24" fill="currentColor"><path d={known[0]} /></svg> : <b style={{ fontSize: size * .5 }}>{name[0]?.toUpperCase()}</b>}
  </span>;
}
export const ServiceLogo = ({ id, size = 14 }: { id: string; size?: number }) =>
  Object.hasOwn(SERVICE_ICON, id) ? <svg aria-hidden="true" className={`dash-icon sv-${id}`} width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d={SERVICE_ICON[id]} /></svg> : null;

export const kindIcon = (kind: string): DashIconName => /short|reel/i.test(kind) ? "short" : /16:9|video|long/i.test(kind) ? "video" : /behind|series|episode/i.test(kind) ? "series" : /text/i.test(kind) ? "chat" : /link/i.test(kind) ? "open" : "content";

/** What went out today, as a ring that closes at the goal. */
export function GoalRing({ done, goal, size = 76 }: { done: number; goal: number; size?: number }) {
  const r = 32, round = 2 * Math.PI * r, share = goal > 0 ? Math.min(1, done / goal) : 0;
  return <span className="goal-ring" data-full={share === 1 || undefined} style={{ width: size, height: size }}>
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 76 76" fill="none" strokeWidth="8"><circle cx="38" cy="38" r={r} className="ring-rest" />{share > 0 && <circle cx="38" cy="38" r={r} className="ring-done" strokeDasharray={`${round * share} ${round}`} transform="rotate(-90 38 38)" />}</svg>
  </span>;
}

/** The film's own picture. It is asked for only once the row comes into sight. */
export function FilmPicture({ folder, file, kind, there = true }: { folder: string; file: string; kind: string; /** false while the film still misses its thumbnail */ there?: boolean }) {
  const place = useRef<HTMLSpanElement>(null), [picture, setPicture] = useState("");
  useEffect(() => {
    setPicture("");
    const box = place.current;
    if (!box || !folder || !file || !there) return;
    let on = true;
    const sight = new IntersectionObserver((seen) => {
      if (!seen.some((x) => x.isIntersecting)) return;
      sight.disconnect();
      void api.filmPicture(folder, file).then((x) => { if (on) setPicture(x); }).catch(() => { /* the icon stays */ });
    }, { rootMargin: "200px" });
    sight.observe(box);
    return () => { on = false; sight.disconnect(); };
  }, [folder, file, there]);
  return <span ref={place} className="film-picture" aria-hidden="true">{picture ? <img src={picture} alt="" draggable={false} /> : <DashIcon name={kindIcon(kind)} size={24} />}</span>;
}
