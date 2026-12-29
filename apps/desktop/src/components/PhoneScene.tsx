import { useEffect, useState } from "react";
import { LinkIcon } from "./LinkIcon";

/** What a phone can do here. The drawn phone shows each of them in turn. */
export const PHONE_CAN = [
  { id: "terminal", icon: "terminal", title: "Terminals", about: "Watch Claude Code work, and write or speak to it" },
  { id: "screen", icon: "screen", title: "Remote desktop", about: "See this computer and use its mouse and keyboard" },
  { id: "build", icon: "build", title: "Builds", about: "Start one, follow its goals and tasks, stop it" },
  { id: "bots", icon: "bots", title: "Bots and OpenDive", about: "Chat with your bots and say what the computer should do" },
] as const;
export type PhoneCan = (typeof PHONE_CAN)[number]["id"];
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced";

/** Which of them is shown. It goes on by itself until the person points at one, and stands still where less motion is wanted. */
export function usePhoneTour(on: boolean) {
  const [now, show] = useState<PhoneCan>("terminal"), [held, hold] = useState(false);
  useEffect(() => {
    if (!on || held || still()) return;
    const timer = setInterval(() => { if (!document.hidden) show((x) => PHONE_CAN[(PHONE_CAN.findIndex((p) => p.id === x) + 1) % PHONE_CAN.length].id); }, 4200);
    return () => clearInterval(timer);
  }, [on, held]);
  return { now, held, point: (id: PhoneCan | null) => { if (id) show(id); hold(!!id); } };
}

/** A phone, drawn with lines: the code to scan, a tick when one is connected, or what it can do. */
export function PhoneScene({ now, qr, done }: { now: PhoneCan; qr?: string; done?: string }) {
  return <div className={"phone-scene" + (qr ? " offers" : "")} aria-hidden={qr ? undefined : true}>
    <div className="phone-body"><i className="phone-ear" />
      <div className="phone-glass" key={qr ? "qr" : done ? "done" : now}>
        {qr ? <><div className="phone-qr"><img width="196" height="196" alt="Code to connect a phone" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(qr)} /><i /></div></>
          : done ? <div className="phone-done"><svg viewBox="0 0 48 48" width="64" height="64"><path d="M10 25l10 10 19-22" pathLength="1" /></svg><b>{done}</b><span>is connected</span></div>
          : now === "terminal" ? <div className="scene-term"><p><s>&gt;</s> Fix the cart</p><p><em>●</em> <b>Update</b>(cart.ts)</p><p className="add">+ total = sum(items)</p><p className="del">- total = items[0]</p><p><em>●</em> <b>Bash</b>(npm test)</p><p className="dim">12 passed</p><p>Done. The cart adds up.</p><div className="scene-box"><span>Now the prices</span><i /><LinkIcon name="mic" size={13} /></div></div>
          : now === "screen" ? <div className="scene-desk"><div className="scene-monitor"><i /><i /><svg viewBox="0 0 16 16" width="13" height="13"><path d="M3 1l10 7-5 1-2 5z" /></svg></div><div className="scene-tools"><LinkIcon name="keyboard" size={15} /><LinkIcon name="screen" size={15} /><LinkIcon name="settings" size={15} /></div></div>
          : now === "build" ? <div className="scene-build"><b>shop</b><i className="scene-bar" />{["Open the shop", "Make the title bigger", "Fix the cart", "Sell the first plant"].map((t) => <p key={t}><i />{t}</p>)}</div>
          : <div className="scene-chat"><p className="me">Any new mails?</p><p>Two. One needs an answer today.</p><p className="me">Open it for me</p><div className="scene-voice">{[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} />)}</div></div>}
      </div>
    </div>
  </div>;
}
