import { useEffect, useState } from "react";
import type { Builder } from "@xray/engine";
import { NAME } from "../../../../packages/engine/src/team";
import type { Seat } from "../../../../packages/engine/src/seat";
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

/** Every app, each followed by its other profiles. */
export const seats = (profiles: { agent: Builder; name: string }[] | null): Seat[] =>
  (Object.keys(NAME) as Builder[]).flatMap((agent) => [{ agent }, ...(profiles ?? []).filter((p) => p.agent === agent).map((p) => ({ agent, profile: p.name }))]);
