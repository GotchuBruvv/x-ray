import { useEffect, useState } from "react";
import type { Builder } from "@xray/engine";
import { NAME, seatName } from "../../../../packages/engine/src/team";
import { seatOf, type Seat } from "../../../../packages/engine/src/seat";
import { api, hasBridge, type AiProfileRow } from "./api";

/** The last answer, so that a page shows them at once when it is opened again. */
let latest: AiProfileRow[] | null = null;

/** The second sign-ins of the AI apps on this computer. Null until they are known. */
export function useProfiles(): AiProfileRow[] | null {
  const [list, setList] = useState(latest);
  useEffect(() => {
    if (!hasBridge || typeof api.aiProfiles !== "function") return;
    let on = true;
    const read = () => void api.aiProfiles().then((r) => { latest = r.list; if (on) setList(r.list); }).catch(() => {});
    read();
    const off = api.onAiChanged(read);
    return () => { on = false; off(); };
  }, []);
  return list;
}

let mails: Record<string, string> = {};
/** Names a sign-in for the person, with the address it belongs to: "Claude Code claude2 (me@gmail.com)". Only for the screen: a build,
 *  its files and its instructions use seatName, which holds no address. */
export function useTitles(): (s: Seat) => string {
  const profiles = useProfiles(), [usual, setUsual] = useState(mails);
  useEffect(() => {
    if (!hasBridge || typeof api.buildAgents !== "function") return;
    let on = true;
    const read = () => void api.buildAgents().then((all) => { mails = Object.fromEntries(all.flatMap((a) => a.mail ? [[a.id, a.mail]] : [])); if (on) setUsual(mails); }).catch(() => {});
    read();
    const off = api.onAiChanged(read);
    return () => { on = false; off(); };
  }, []);
  return (s) => {
    const mail = s.profile ? profiles?.find((p) => seatOf({ agent: p.agent, profile: p.name }) === seatOf(s))?.mail : usual[s.agent];
    return mail ? `${seatName(s)} (${mail})` : seatName(s);
  };
}

/** Every app, each followed by its other profiles. */
export const seats = (profiles: { agent: Builder; name: string }[] | null): Seat[] =>
  (Object.keys(NAME) as Builder[]).flatMap((agent) => [{ agent }, ...(profiles ?? []).filter((p) => p.agent === agent).map((p) => ({ agent, profile: p.name }))]);
