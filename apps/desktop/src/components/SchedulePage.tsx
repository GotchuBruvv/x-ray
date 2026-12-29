// Schedule page UI modelled on OpenBot (https://github.com/CopilotKit/openbot), MIT License, Copyright (c) 2026 CopilotKit
import { useEffect, useRef, useState } from "react";
import type { Builder } from "@xray/engine";
import { seatName } from "../../../../packages/engine/src/team";
import { seatOf } from "../../../../packages/engine/src/seat";
import { seats, useProfiles, useTitles } from "../lib/profiles";
import { selectTeam, ShareSwitch, WorkerPicker, type Team, type Models } from "./WorkerPicker";
import { api, type AppState } from "../lib/api";
import { choiceBrand, choiceFrom, choiceKey, choiceModel, choiceModels, choiceName, choiceOf, choices, choiceSeat, keepModel } from "../lib/choices";
import { logoStyle } from "../lib/logos";
import { ModelSelect } from "./ModelSelect";
import { getHub, plainErr, type Schedule, type ScheduleInput, type When } from "../lib/hub";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LEAD_OPTIONS = [
  { id: "claude-code", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "antigravity", name: "Antigravity" },
  { id: "opencode", name: "OpenCode" },
];

const lastPart = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;

function describeWhen(when: When): string {
  switch (when.every) {
    case "once": {
      if (!when.at) return "Once (date needed)";
      const d = new Date(when.at);
      return Number.isFinite(d.getTime()) ? `Once at ${d.toLocaleString()}` : "Once (date needed)";
    }
    case "hour":
      return `Every hour at :${String(when.minute).padStart(2, "0")}`;
    case "day":
      return when.time ? `Every day at ${when.time}` : "Every day (time needed)";
    case "weekdays":
      return when.time ? `Every weekday at ${when.time}` : "Every weekday (time needed)";
    case "week": {
      const days = when.days.length ? when.days.slice().sort().map((d) => DAY_NAMES[d] ?? String(d)).join(", ") : "no days picked";
      return when.time ? `Every week (${days}) at ${when.time}` : `Every week (${days}, time needed)`;
    }
    case "month":
      return when.time ? `Every month on day ${when.day} at ${when.time}` : `Every month on day ${when.day} (time needed)`;
  }
}

function validTime(t: string): boolean {
  return /^\d{2}:\d{2}$/.test(t);
}

function parseOnceIso(value: string): string | null {
  if (!value.trim()) return null;
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function defaultOnceValue() {
  const d = new Date(Date.now() + 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toInputValue(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return defaultOnceValue();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function freshSchedule(roots: string[]): ScheduleInput {
  return {
    name: "",
    folder: roots[0] ?? "",
    goal: "",
    lead: "claude-code",
    when: { every: "weekdays", time: "09:00" },
    on: true,
  };
}

/** Scheduled builds page: list with next run, on/off, Run now, edit, remove, last runs, and editor. */
export function SchedulePage({ app, say }: { app: AppState | null; say: (m: string) => void }) {
  const hub = getHub();
  const roots = app?.settings.roots ?? [];
  const [list, setList] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState<ScheduleInput | null>(null);
  const [openRuns, setOpenRuns] = useState<string | null>(null);

  const load = async () => {
    if (!hub) { setLoading(false); return; }
    try {
      setList(await hub.schedules());
      setErr("");
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    if (!hub) return;
    return hub.onChange(() => void load());
  }, []);

  if (!hub) {
    return (
      <div className="view">
        <h2>Schedule</h2>
        <p className="muted">Schedules are not available here.</p>
      </div>
    );
  }

  if (editing) {
    return (
      <div className="view hub-page">
        <ScheduleEditor
          initial={editing}
          roots={roots}
          busy={busy}
          error={err}
          onCancel={() => { setEditing(null); setErr(""); }}
          onSave={async (input) => {
            setBusy(true); setErr("");
            try {
              setList(await hub.scheduleSave(input));
              setEditing(null);
              say(input.id ? "Schedule updated." : "Schedule saved.");
            } catch (e) {
              setErr(plainErr(e));
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
    );
  }

  const toggle = async (s: Schedule) => {
    setBusy(true); setErr("");
    try {
      setList(await hub.scheduleSave({ id: s.id, name: s.name, folder: s.folder, goal: s.goal, lead: s.lead, when: s.when, on: !s.on }));
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const runNow = async (s: Schedule) => {
    setBusy(true); setErr("");
    try {
      setList(await hub.scheduleRun(s.id));
      say(`Started ${s.name}.`);
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: Schedule) => {
    setBusy(true); setErr("");
    try {
      setList(await hub.scheduleRemove(s.id));
      say(`Removed ${s.name}.`);
    } catch (e) {
      setErr(plainErr(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="view hub-page">
      <div className="pc-head">
        <h2>Schedule</h2>
        <span className="spacer" />
        <button type="button" className="btn primary small" onClick={() => { setErr(""); setEditing(freshSchedule(roots)); }}>
          New schedule
        </button>
      </div>
      <p className="lede">
        Start builds automatically on a timer. Schedules run only while X-RAY is open. Missed times while X-RAY was closed are noted as missed and not run late.
      </p>

      {err && <p className="callout err" role="alert">{err}</p>}

      {loading ? (
        <p className="muted">Loading schedules...</p>
      ) : list.length === 0 ? (
        <div className="card hub-empty-card">
          <h3>No schedules yet</h3>
          <p className="muted">Create one to run a build every weekday, once a week, or at any time you pick.</p>
          <button type="button" className="btn small" onClick={() => { setErr(""); setEditing(freshSchedule(roots)); }}>
            Create your first schedule
          </button>
        </div>
      ) : (
        <div className="hub-list" role="list" aria-label="Schedules">
          {list.map((s) => {
            const leadName = seatName({ agent: s.lead as Builder, profile: s.leadProfile });
            const showRuns = openRuns === s.id;
            return (
              <article className="hub-card" role="listitem" key={s.id}>
                <div className="hub-row-plain">
                  <div className="hub-row-main">
                    <div className="hub-row-title">
                      <b>{s.name}</b>
                      <span className="badge">{leadName}</span>
                      {!s.on && <span className="badge">Paused</span>}
                    </div>
                    <div className="muted hub-row-sub">
                      {describeWhen(s.when)}
                      {s.on && s.next ? ` · Next: ${new Date(s.next).toLocaleString()}` : ""}
                    </div>
                    <small className="mono muted">{lastPart(s.folder)}: {s.folder}</small>
                    <small className="muted hub-goal-preview">{s.goal}</small>
                  </div>
                  <div className="hub-row-actions">
                    <button
                      type="button"
                      className="switch"
                      role="switch"
                      aria-checked={s.on}
                      aria-label={`Enable ${s.name}`}
                      disabled={busy}
                      onClick={() => void toggle(s)}
                    >
                      <i />
                    </button>
                    <button type="button" className="btn small" disabled={busy} onClick={() => void runNow(s)}>Run now</button>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => { setErr(""); setEditing(s); }}
                    >
                      Edit
                    </button>
                    <button type="button" className="btn ghost small danger" disabled={busy} onClick={() => void remove(s)}>Remove</button>
                  </div>
                </div>

                {s.runs.length > 0 && (
                  <div className="hub-runs-wrap">
                    <button type="button" className="btn ghost small" aria-expanded={showRuns} onClick={() => setOpenRuns(showRuns ? null : s.id)}>
                      {showRuns ? "Hide last runs" : `Last runs (${s.runs.length})`}
                    </button>
                    {showRuns && (
                      <ul className="hub-runs">
                        {s.runs.map((r, i) => (
                          <li key={i}>
                            <span className="mono muted">{new Date(r.at).toLocaleString()}</span>
                            <span className={"badge " + (r.state === "started" ? "ok" : r.state === "failed" ? "err" : "limited")}>{r.state}</span>
                            <span className="muted">{r.note}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ScheduleEditor({
  initial,
  roots,
  busy,
  error,
  onCancel,
  onSave,
}: {
  initial: ScheduleInput;
  roots: string[];
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSave: (input: ScheduleInput) => Promise<void>;
}) {
  const [name, setName] = useState(initial.name);
  const [folder, setFolder] = useState(initial.folder || roots[0] || "");
  const [goal, setGoal] = useState(initial.goal);
  const [lead, setLead] = useState(initial.lead || "claude-code");
  const [model, setModel] = useState(initial.leadModel ?? "");
  const [profile, setProfile] = useState(initial.leadProfile), profiles = useProfiles(), title = useTitles();
  const leader = { agent: lead as Builder, model, ...(profile ? { profile } : {}) }, leads = choiceOf(leader);
  /** the model each lead had in this form */
  const had = useRef<Record<string, string>>({});
  const [models, setModels] = useState<Models>({});
  const [team, setTeam] = useState<Team>(() => selectTeam({ workers: initial.workers ?? [], atOnce: initial.atOnce ?? 1, shareEqually: initial.shareEqually }, leader));
  const change = (patch: Partial<Team>) => setTeam({ ...team, ...patch });
  useEffect(() => {
    for (const { id } of LEAD_OPTIONS) void api.buildModels(id).then(list => setModels(m => ({ ...m, [id]: list }))).catch(() => {});
  }, []);
  const [on, setOn] = useState(initial.on);
  const [every, setEvery] = useState<When["every"]>(initial.when.every);
  const [onceAt, setOnceAt] = useState(initial.when.every === "once" ? toInputValue(initial.when.at) : defaultOnceValue());
  const [minute, setMinute] = useState(initial.when.every === "hour" ? initial.when.minute : 0);
  const [time, setTime] = useState("time" in initial.when ? initial.when.time : "09:00");
  const [days, setDays] = useState<number[]>(initial.when.every === "week" ? initial.when.days : [1, 3, 5]);
  const [monthDay, setMonthDay] = useState(initial.when.every === "month" ? initial.when.day : 1);

  const onceIso = every === "once" ? parseOnceIso(onceAt) : null;
  const previewWhen: When | null =
    every === "once"
      ? (onceIso ? { every: "once", at: onceIso } : null)
      : every === "hour"
        ? { every: "hour", minute: Math.min(59, Math.max(0, Math.round(minute))) }
        : every === "day"
          ? { every: "day", time }
          : every === "weekdays"
            ? { every: "weekdays", time }
            : every === "week"
              ? { every: "week", days: days.slice().sort(), time }
              : { every: "month", day: Math.min(31, Math.max(1, Math.round(monthDay))), time };

  const toggleDay = (d: number) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  };

  const folderValid = roots.includes(folder);
  const whenValid =
    every === "once"
      ? onceIso !== null
      : every === "hour"
        ? Number.isFinite(minute) && minute >= 0 && minute <= 59
        : validTime(time) && (every !== "week" || days.length > 0) && (every !== "month" || (Number.isFinite(monthDay) && monthDay >= 1 && monthDay <= 31));
  const canSave = name.trim().length > 0 && folderValid && goal.trim().length > 0 && whenValid;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave || busy || !previewWhen) return;
    await onSave({
      ...(initial.id ? { id: initial.id } : {}),
      name: name.trim(),
      folder,
      goal: goal.trim(),
      lead, leadModel: model, leadProfile: profile, ...team,
      when: previewWhen,
      on,
    });
  };

  return (
    <form className="hub-form" onSubmit={(e) => void submit(e)}>
      <div className="pc-head">
        <h2>{initial.id ? "Edit schedule" : "New schedule"}</h2>
        <span className="spacer" />
        <button type="button" className="btn ghost small" onClick={onCancel} disabled={busy}>Back</button>
      </div>
      <p className="lede">Schedules run only while X-RAY is open, in one of your watched folders.</p>

      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="For example: Morning test run" required />
      </label>

      <label className="field">
        <span>Folder</span>
        {roots.length > 0 ? (
          <select className="btn small" value={folder} onChange={(e) => setFolder(e.target.value)}>
            {!folderValid && (
              <option value={folder} disabled>{folder ? `${folder} (not watched)` : "Choose a watched folder"}</option>
            )}
            {roots.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        ) : (
          <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Add a watched folder in Settings first" readOnly />
        )}
        {!folderValid && <small className="hub-err">Choose a folder from your watched folders in Settings before saving.</small>}
      </label>

      <label className="field">
        <span>What to build</span>
        <textarea rows={4} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Describe the goal the lead should run." required />
      </label>

      <label className="field">
        <span>Which AI leads</span>
        <select className="btn small logos" style={logoStyle(choiceBrand(leads))} value={choiceKey(leads)} onChange={(e) => { had.current[choiceKey(leads)] = model; const c = choiceFrom(e.target.value), s = choiceSeat(c), first = had.current[choiceKey(c)] ?? choiceModel(c, models); setLead(s.agent); setProfile(s.profile); setModel(first); setTeam(selectTeam(team, { ...s, model: first })); }}>
          {profile && !profiles?.some((x) => x.agent === lead && x.name === profile) && <option value={seatOf(leader)}>{seatName(leader)}</option>}
          {choices(seats(profiles), models, [leader]).map((s) => <option key={choiceKey(s)} value={choiceKey(s)} style={logoStyle(choiceBrand(s))}>{choiceName(s, title)}</option>)}
        </select>
      </label>
      <label className="field">Lead model
        <ModelSelect agent={lead} models={choiceModels(leads, models)} must={!!leads.service} value={model} onChange={(id) => { keepModel(leads, id); setModel(id); setTeam(selectTeam(team, { ...leader, model: id })); }} />
      </label>
      <ShareSwitch team={team} change={change} />
      <WorkerPicker team={team} lead={leader} models={models} change={change} />


      <fieldset className="hub-fieldset">
        <legend>When</legend>
        <div className="hub-when-row">
          <select
            className="btn small"
            aria-label="How often"
            value={every}
            onChange={(e) => setEvery(e.target.value as When["every"])}
          >
            <option value="once">Once</option>
            <option value="hour">Every hour</option>
            <option value="day">Every day</option>
            <option value="weekdays">Every weekday</option>
            <option value="week">Every week</option>
            <option value="month">Every month</option>
          </select>

          {every === "once" && (
            <input type="datetime-local" aria-label="Date and time" value={onceAt} onChange={(e) => setOnceAt(e.target.value)} />
          )}

          {every === "hour" && (
            <label className="hub-inline-field">
              <span>Minute</span>
              <input type="number" min={0} max={59} value={minute} onChange={(e) => setMinute(Number(e.target.value))} />
            </label>
          )}

          {every === "month" && (
            <label className="hub-inline-field">
              <span>Day</span>
              <input type="number" min={1} max={31} value={monthDay} onChange={(e) => setMonthDay(Number(e.target.value))} />
            </label>
          )}

          {every !== "once" && every !== "hour" && (
            <input type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} />
          )}
        </div>

        {every === "week" && (
          <div className="hub-chips" role="group" aria-label="Days of the week">
            {DAY_NAMES.map((dName, idx) => (
              <button
                key={dName}
                type="button"
                className="btn small"
                aria-pressed={days.includes(idx)}
                onClick={() => toggleDay(idx)}
              >
                {dName}
              </button>
            ))}
          </div>
        )}

        <p className="muted">Runs: <b>{previewWhen ? describeWhen(previewWhen) : "Choose a valid date and time"}</b> (local time)</p>
      </fieldset>

      <div className="auto-row small">
        <button type="button" className="switch" role="switch" aria-checked={on} aria-label="Schedule enabled" onClick={() => setOn((v) => !v)}>
          <i />
        </button>
        <span>{on ? "Enabled" : "Paused"}</span>
      </div>

      {error && <p className="callout err" role="alert">{error}</p>}

      <div className="actions">
        <button type="submit" className="btn primary" disabled={!canSave || busy}>
          {busy ? "Saving..." : initial.id ? "Save changes" : "Save schedule"}
        </button>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
