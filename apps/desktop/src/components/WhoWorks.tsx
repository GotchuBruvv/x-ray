import { useMemo } from "react";
import type { GraphState } from "@xray/graph";
import { useTitles } from "../lib/profiles";
import { seatName } from "../../../../packages/engine/src/team";
import { seatOf } from "../../../../packages/engine/src/seat";
import type { TermInfo } from "../lib/api";
import { whoWorks } from "../lib/working";
import { ProviderIcon } from "./Icon";

/** What X-RAY sees live, and a value that changes at most twice a second when there is something new in it. */
export interface Live { live: GraphState | null; beat: string }

/** Always open beside a build: who works, on which task, and what they changed last. */
export function WhoWorks({ info, paused, live, beat }: { info: TermInfo; paused: boolean } & Live) {
  const on = info.exit === null, waits = info.asking || info.progress?.ask === "plan" || info.waitUntil !== null, plan = info.plan!, tasks = info.progress?.tasks;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the graph is changed in place, `beat` says when; a build that is over stays as it was
  const rows = useMemo(() => whoWorks(plan, tasks ?? [], live, info.folder, info.startedAt), [plan, tasks, live, on ? beat : "", info.folder, info.startedAt]);
  const title = useTitles();
  return <section className="who-works" aria-label="Who is working"><h4>Who is working</h4><ul>
    {rows.map((r) => {
      const busy = on && !paused && info.waitUntil === null && (r.lead ? !waits : r.doing.length > 0 || !!r.tool);
      return <li key={seatOf(r)} data-busy={busy || undefined}><ProviderIcon provider={r.agent} live={busy} profile={r.profile} size={20} />
        <div>
          <p className="who-name"><b>{plan.machine && plan.machine !== "here" && plan.machine !== "auto" ? seatName(r) : title(r)}</b> <span className="muted">{[r.lead ? "leads" : "", r.models.join(", ")].filter(Boolean).join(" · ")}</span>
            <span className="who-state">{!on ? "stopped" : paused ? "paused" : !busy ? r.lead && info.waitUntil === null ? "waits for you" : "waiting" : r.tool ? `using ${r.tool}` : "working"}{r.total ? ` · ${r.done}/${r.total}` : ""}</span></p>
          {r.doing.map((t) => <p key={t.id} className="who-task" title={t.text}>{t.text}</p>)}
          {r.changes.length > 0 && <p className="who-files"><span className="muted">Changed</span>{r.changes.map((c) => <span key={c.path} className="mono" title={c.path}>{c.name}{c.added !== undefined && <em className="plus"> +{c.added}</em>}{c.removed !== undefined && <em className="minus"> −{c.removed}</em>}</span>)}{r.files > r.changes.length && <span className="muted">and {r.files - r.changes.length} more</span>}</p>}
        </div></li>;
    })}
  </ul></section>;
}
