import { randomUUID } from "node:crypto";
import { checkWhen, hubText, nextRun, type Schedule, type ScheduleInput, type BuildPlan } from "@xray/engine";

export function scheduleRunner(rows: Schedule[], save: () => void, planIn: (raw: unknown) => BuildPlan, launch: (p: BuildPlan) => Promise<unknown>) {
  const plan = ({ folder, goal, lead, leadModel = "", leadProfile, workers = [], atOnce = 1, shareEqually }: ScheduleInput) => planIn({
    folder: hubText(folder, 4096), goal, lead: { agent: lead, model: leadModel, ...(leadProfile ? { profile: leadProfile } : {}), effort: "" },
    workers, atOnce, shareEqually, freedom: "edits", auto: true,
  });
  function get(id: string) {
    const row = rows.find(s => s.id === id);
    if (!row) throw new Error("Choose a schedule.");
    return row;
  }
  async function run(row: Schedule, due?: string) {
    const at = new Date(), missed = due && +at - Date.parse(due) > 600000;
    if (due) {
      // A long sleep can span a missed run and a second, still timely occurrence.
      row.next = nextRun(row.when, missed ? new Date(+at - 600001) : at);
      if (!row.next) row.on = false;
      save();
    }
    const entry: Schedule["runs"][number] = { at: due ?? at.toISOString(), state: "missed", note: "X-RAY was unavailable at the scheduled time." };
    if (!missed) try {
      await launch(plan(row));
      entry.state = "started"; entry.note = "The build started.";
    } catch { entry.state = "failed"; entry.note = "Could not start the build. Check the folder, other builds and the lead."; }
    row.runs.unshift(entry); row.runs.length = Math.min(row.runs.length, 20);
    save();
  }
  function tick() {
    for (const row of rows) if (row.on && row.next && Date.parse(row.next) <= Date.now()) void run(row, row.next).catch(() => {});
  }
  const timer = setInterval(tick, 15000);
  return {
    stop: () => clearInterval(timer),
    api: {
      schedules: async () => rows,
      scheduleRun: async (id: string) => { await run(get(id)); return rows; },
      scheduleRemove: async (id: string) => { rows.splice(rows.indexOf(get(id)), 1); save(); return rows; },
      scheduleSave: async (s: ScheduleInput) => {
        if (typeof s?.on !== "boolean" || !s.id && rows.length >= 100) throw new Error("Check the schedule or remove an old one.");
        const old = s.id === undefined ? undefined : get(s.id), p = plan({ ...old, ...s }), when = checkWhen(s.when);
        const next = s.on ? nextRun(when) : null;
        if (s.on && !next) throw new Error("Choose a time in the future.");
        const row = { name: hubText(s.name), folder: p.folder, goal: p.goal, lead: p.lead.agent, leadModel: p.lead.model, leadProfile: p.lead.profile, workers: p.workers, atOnce: p.atOnce, shareEqually: p.shareEqually, when, on: s.on, next };
        if (old) Object.assign(old, row);
        else rows.push({ ...row, id: randomUUID(), runs: [] });
        save(); return rows;
      },
    },
  };
}
