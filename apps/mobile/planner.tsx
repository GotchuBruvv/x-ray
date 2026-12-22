import React, { useState } from "react";
import { Text, View } from "react-native";
import { agents, type Builds, type BuildAgent, type PhoneBot, type PhoneRoutine } from "@xray/remote/protocol";
import { Button, s } from "./views";
import { NotAllowed, type AskFn } from "./chat";
import { Field, useRequest } from "./phone";

type Props = { ask: AskFn; bots: PhoneBot[] | null; builds: Builds | null; mayStart: boolean; mayAsk: boolean };
export function Planner(props: Props) {
  return <View style={{ gap: 18 }}>
    <Text style={s.subtitle}>Bot routines</Text>
    {props.mayAsk ? <Jobs {...props} build={false} /> : <NotAllowed what="Bot routines" />}
    <Text style={s.subtitle}>Planned builds</Text>
    {props.mayStart ? <Jobs {...props} build /> : <NotAllowed start what="Planning builds" />}
  </View>;
}

const keyOf = (r: { id: string; bot?: string }) => r.bot ? `${r.bot} ${r.id}` : r.id;
function Jobs({ ask, build, bots, builds }: Props & { build: boolean }) {
  const load = build ? "plans" : "routines";
  const { data, busy, status, run } = useRequest(ask, { what: load });
  const [edit, select] = useState<string>(), [name, title] = useState(""), [text, write] = useState(""), [time, clock] = useState("09:00");
  const [target, pick] = useState(""), [lead, choose] = useState<BuildAgent>("codex"), [remove, confirm] = useState("");
  const options = build ? builds?.projects : bots;
  const rows = build ? data?.plans : data?.routines;
  const current = rows?.find(r => keyOf(r) === edit);
  const timed = !edit || !!current?.repeat;
  const change = (r: PhoneRoutine, set: "on" | "off" | "run") => run({ what: "routine", bot: r.bot, routine: r.id, set });
  const done = () => { select(undefined); confirm(""); };
  const save = () => {
    const changed = timed && time !== current?.time ? time : undefined;
    if (build) void run({ what: "savePlan", project: target, name, goal: text.trim() ? text : undefined, time: changed, lead, ...(edit ? { plan: current?.id ?? edit } : {}) }, done);
    else void run({ what: "saveRoutine", bot: target, name, instruction: text.trim() ? text : undefined, time: changed, ...(edit ? { routine: current?.id ?? edit } : {}) }, done);
  };
  return <View style={{ gap: 12 }}>
    {status}
    {edit !== undefined ? <>
      <Text style={s.body}>{timed ? current?.repeat === "weekdays" ? "Weekdays at this time on your computer" : "Daily at this time on your computer" : current?.when + ". Change the schedule on your computer."}</Text>
      <Field label="Name" value={name} set={title} max={60} />
      {timed && <Field label="Time (HH:MM)" value={time} set={clock} max={5} />}
      <Text style={s.bodyMuted}>{build ? "Project" : "Bot"}</Text>
      <View style={s.row}>{options?.filter(o => !edit || o.id === target).map(o => <Button key={o.id} label={o.name} active={target === o.id} action={() => pick(o.id)} />)}</View>
      {build && <View style={s.row}>{agents.map(a => <Button key={a} label={a} active={lead === a} action={() => choose(a)} />)}</View>}
      <Field label={edit ? "Leave blank to keep the current instructions" : build ? "Build goal" : "Instructions"} value={text} set={write} />
      <Button active label="Save" disabled={busy || !target || !name.trim() || (!edit && !text.trim()) || timed && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)} action={save} />
      <Button disabled={busy} label="Cancel" action={done} />
    </> : <>
      {options?.length ? <Button label={build ? "Plan a build" : "Add routine"} action={() => { done(); select(""); pick(options[0].id); title(""); clock("09:00"); write(""); }} /> :
        <Text style={s.bodyMuted}>{build ? "No projects available." : "Create a bot first."}</Text>}
      {rows?.length === 0 && <Text style={s.bodyMuted}>Nothing planned.</Text>}
      {rows?.map(r => <View key={keyOf(r)} style={[s.card, { gap: 8 }]}>
        <Text style={s.body}>{r.name}</Text>
        <Text style={s.bodyMuted}>{"bot" in r ? r.botName : options?.find(o => o.id === r.project)?.name} / {r.when}{r.on ? "" : " (off)"}</Text>
        <View style={s.row}>
          {"bot" in r && <><Button disabled={busy} label="Run now" action={() => change(r, "run")} />
            <Button disabled={busy} label={r.on ? "Turn off" : "Turn on"} action={() => change(r, r.on ? "off" : "on")} /></>}
          <Button disabled={busy} label="Edit" action={() => {
            select(keyOf(r)); title(r.name); write(""); pick("bot" in r ? r.bot : r.project);
            clock(r.time ?? "");
            if ("lead" in r) choose(agents.find(a => a === r.lead) ?? "codex");
          }} />
          {remove === keyOf(r) ? <><Button disabled={busy} danger label="Confirm delete" action={() => run("bot" in r ?
            { what: "removeRoutine", bot: r.bot, routine: r.id } : { what: "removePlan", plan: r.id }, done)} />
            <Button label="Cancel" action={done} /></> : <Button disabled={busy} danger label="Delete" action={() => confirm(keyOf(r))} />}
        </View>
      </View>)}
      {!rows && !busy && <Button label="Try again" action={() => run({ what: load })} />}
    </>}
  </View>;
}
