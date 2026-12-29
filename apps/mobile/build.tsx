import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { agents, token, type Action, type Answer, type BuildAgent, type Builds, type Edit, type Step, type StepState, type Working, type PhoneBuilder, type PhoneFile } from "@xray/remote/protocol";
import { firstModel, modelsOf, serviceName, serviceOf, servicesIn, type XEvent } from "@xray/schema";
import { Glyph, ModelPicker, NotAllowed, say, type AskFn } from "./chat";
import { keepsKeyboard } from "./keyboard";
import { LiveMap } from "./map";
import { seat } from "./usage";
import { bg, Button, error, faint, line, line2, monoFont, muted, providerColor, ProviderLogo, s, surface, surface2, text2, warn, white } from "./views";

export const agentNames: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };
const when = (time: number) => new Date(time).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
type Build = Builds["builds"][number];
type Choice = { agent?: BuildAgent; model?: string; helpers?: { agent: BuildAgent; model: string }[] };
type Send = (request: string, projects: string[], choice: Choice) => boolean;

function Segments<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", alignSelf: "flex-start", borderWidth: 1, borderColor: line2 }}>{options.map(([id, name]) => <Pressable key={id} accessibilityRole="radio" aria-checked={id === value} onPress={() => onChange(id)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 13, backgroundColor: id === value ? white : "transparent" }}><Text style={{ color: id === value ? bg : white, fontSize: 14 }}>{name}</Text></Pressable>)}</View>;
}

const WORDS = /(\/\/.*$|^\s*#.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b(?:import|export|from|const|let|var|function|return|if|else|for|while|class|new|async|await|def|type|interface|public|private|static|void|try|catch|throw|switch|case|break|true|false|null|undefined|None|True|False|in|of|as)\b|\b\d+(?:\.\d+)?\b)/gm;
const tint = (w: string) => /^(\/\/|\s*#)/.test(w) ? "#7D7D78" : /^["'`]/.test(w) ? "#7CE0B0" : /^\d/.test(w) ? "#FFB84D" : "#C08CFF";
/** One look at a file, with numbers and light colours; long files are cut on the computer. */
function Code({ file }: { file: PhoneFile }) {
  const lines = file.text.split(/\r?\n/), shown = lines.slice(0, 1500), text = shown.join("\n"), colour = text.length < 40_000;
  return <ScrollView style={{ flex: 1 }} nestedScrollEnabled><ScrollView horizontal nestedScrollEnabled contentContainerStyle={{ flexDirection: "row", paddingVertical: 10 }}>
    <Text accessible={false} style={{ fontFamily: monoFont, fontSize: 12, lineHeight: 18, color: faint, textAlign: "right", paddingHorizontal: 10 }}>{shown.map((_, i) => i + 1).join("\n")}</Text>
    <Text selectable style={{ fontFamily: monoFont, fontSize: 12, lineHeight: 18, color: text2, paddingRight: 24 }}>{colour ? text.split(WORDS).map((w, i) => i % 2 ? <Text key={i} style={{ color: tint(w) }}>{w}</Text> : w) : text}</Text>
  </ScrollView>{(file.cut || lines.length > shown.length) && <Text style={{ color: muted, fontSize: 13, padding: 12 }}>Only the beginning is shown here.</Text>}</ScrollView>;
}

type Entry = NonNullable<Answer["entries"]>[number];
const STATE = { M: ["M", warn], U: ["N", "#7CE0B0"] } as const;
/** The files of a project: what changed is marked, and every text file can be read. */
export function Ide({ project, ask, height }: { project: string; ask: AskFn; height: number }) {
  const [path, setPath] = useState(""), [entries, setEntries] = useState<Entry[] | null>(null), [file, setFile] = useState<PhoneFile | null>(null), [err, setErr] = useState(""), seq = useRef(0);
  const load = (to: string, quiet = false) => { const n = ++seq.current; if (!quiet) { setEntries(null); setFile(null); } setErr(""); setPath(to); ask({ what: "files", project, path: to }).then((a) => { if (n === seq.current) setEntries(a.entries ?? []); }).catch((e) => { if (n === seq.current) { setErr(say(e)); setEntries((x) => x ?? []); } }); };
  const show = (to: string) => { const n = ++seq.current; setErr(""); ask({ what: "file", project, path: to }).then((a) => { if (n === seq.current && a.file) setFile(a.file); }).catch((e) => { if (n === seq.current) setErr(say(e)); }); };
  useEffect(() => { load(""); return () => { seq.current++; }; }, [project]);
  useEffect(() => { const t = setInterval(() => { if (file) show(file.path); else load(path, true); }, 10_000); return () => clearInterval(t); }, [project, path, file?.path]);
  const parts = (file?.path ?? path).split("/").filter(Boolean);
  return <View style={{ height, borderWidth: 1, borderColor: line2, backgroundColor: surface }}>
    <ScrollView horizontal style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: line }} contentContainerStyle={{ alignItems: "center", paddingHorizontal: 6 }}>{["Project", ...parts].map((name, i) => { const to = parts.slice(0, i).join("/"), last = i === parts.length; return <Pressable key={i} accessibilityRole="button" disabled={last} onPress={() => load(to)} style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 6 }}><Text style={{ color: last ? white : muted, fontSize: 13.5 }}>{i ? "/ " : ""}{name}</Text></Pressable>; })}</ScrollView>
    {!!err && <Text accessibilityRole="alert" style={{ color: error, fontSize: 14, padding: 12 }}>{err}</Text>}
    {file ? <Code file={file} /> : !entries ? <ActivityIndicator color={muted} style={{ padding: 30 }} /> :
      <ScrollView nestedScrollEnabled style={{ flex: 1 }}>{!entries.length && !err && <Text style={[s.bodyMuted, { padding: 14 }]}>This folder is empty.</Text>}{entries.map((e) => <Pressable key={e.path} accessibilityRole="button" accessibilityLabel={`${e.name}${e.dir ? ", folder" : ""}${e.state ? e.state === "M" ? ", changed" : ", new" : ""}`} onPress={() => e.dir ? load(e.path) : show(e.path)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 42, paddingHorizontal: 12, backgroundColor: pressed ? surface2 : "transparent" })}><View style={{ width: 9, height: 9, backgroundColor: e.dir ? "#FFB84D" : "#5EA0FF" }} /><Text numberOfLines={1} style={{ flex: 1, color: e.state ? STATE[e.state][1] : white, fontSize: 14.5 }}>{e.name}{e.dir ? "/" : ""}</Text>{e.state && <Text style={{ color: STATE[e.state][1], fontFamily: monoFont, fontSize: 12 }}>{STATE[e.state][0]}</Text>}</Pressable>)}</ScrollView>}
  </View>;
}

function Composer({ data, online, mayStart, answer, send, ask }: { ask: AskFn; data: Builds | null; online: boolean; mayStart: boolean; answer: string; send: Send }) {
  const [text, setText] = useState(typedAdds.get("new") ?? ""), [picked, setPicked] = useState<string[]>([]), [agent, setAgent] = useState<BuildAgent | "">(""), [model, setModel] = useState("");
  const [builders, setBuilders] = useState<PhoneBuilder[] | null>(null), [helpers, setHelpers] = useState<string[]>([]);
  useEffect(() => { typedAdds.set("new", text); }, [text]);
  useEffect(() => { if (!online || !mayStart) return; let on = true; ask({ what: "builders" }).then((a) => { if (on) setBuilders(a.builders ?? []); }).catch(() => {}); return () => { on = false; }; }, [online, mayStart]);
  /** "app|model": every model of every app that is ready; an empty model is the usual one of that app */
  const every = (builders ?? []).flatMap((b) => [{ id: b.agent + "|", name: `${agentNames[b.agent]}: usual model`, provider: agentNames[b.agent] }, ...b.models.map((m) => ({ id: `${b.agent}|${m.id}`, name: m.name, provider: agentNames[b.agent] }))]);
  const split = (id: string) => { const at = id.indexOf("|"); return { agent: id.slice(0, at) as BuildAgent, model: id.slice(at + 1) }; };
  /** the model chosen for each app and service stays with it while another one is looked at */
  const picks = useRef<Record<string, string>>({}), pickKey = (a: string, by: string) => by ? `${a}/${by}` : a;
  const lead = (a: BuildAgent | "", by = "") => {
    if (a === agent && by === service) return;
    if (agent) picks.current[pickKey(agent, service)] = model;
    const last = picks.current[pickKey(a, by)], from = a === "opencode" ? modelsOf(by, own) : builders?.find((b) => b.agent === a)?.models ?? [];
    setAgent(a); setModel(last && from.some((m) => m.id === last) ? last : by ? firstModel(by, own) : "");
  };
  /** services that the person connected in OpenCode, such as DeepInfra: each one can lead like an app */
  const own = builders?.find((b) => b.agent === "opencode")?.models ?? [], service = agent ? serviceOf(agent, model) : "";
  useEffect(() => { if (builders && service && !servicesIn(own).includes(service)) lead(""); }, [builders]); // its key was taken out on the computer
  const projects = data?.projects ?? [], there = picked.filter((id) => projects.some((p) => p.id === id && !p.building)), lost = there.length < picked.length;
  const chip = (key: string, name: React.ReactNode, on: boolean, press: () => void, off = false, role: "radio" | "checkbox" = "radio") => <Pressable key={key} accessibilityRole={role} aria-checked={on} aria-disabled={off} disabled={off} onPress={press} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 13, borderWidth: 1, borderColor: on ? white : "rgba(242,242,238,0.2)", backgroundColor: on ? white : "transparent", opacity: off && !on ? 0.5 : 1 }}>{typeof name === "string" ? <Text style={{ color: on ? bg : white, fontSize: 14 }}>{name}</Text> : name}</Pressable>;
  return <View style={[s.card, { gap: 13 }]}>
    <TextInput value={text} onChangeText={setText} multiline rows={Math.max(4, rowsFor(text, 9))} maxLength={4000} accessibilityLabel="What should be built" placeholder="What should be built? For example: add dark mode to the shop, and fix the sign-in of the blog" placeholderTextColor={faint} style={{ minHeight: 104, color: white, fontSize: 16, lineHeight: 23, textAlignVertical: "top", outlineWidth: 0 } as object} />
    <View style={{ gap: 8 }}><Text style={s.bodyMuted}>Led by</Text><View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{chip("", "Whoever has most left", !agent, () => lead(""))}{agents.filter((a) => !builders || builders.some((b) => b.agent === a)).map((a) => chip(a, <><ProviderLogo provider={a} size={16} /><Text style={{ color: agent === a && !service ? bg : white, fontSize: 14 }}>{agentNames[a]}</Text></>, agent === a && !service, () => lead(a)))}{servicesIn(own).map((by) => chip("opencode/" + by, <><ProviderLogo provider="opencode" size={16} /><Text style={{ color: service === by ? bg : white, fontSize: 14 }}>{serviceName(by)}</Text></>, service === by, () => lead("opencode", by)))}</View>
      {!!agent && <ModelPicker label="Model of the lead" models={(agent === "opencode" && builders ? modelsOf(service, own) : builders?.find((b) => b.agent === agent)?.models)?.map((m) => ({ ...m, provider: "" })) ?? null} value={model} onChange={setModel} none={service ? undefined : agent === "opencode" ? "A free model" : "Its usual model"} />}</View>
    {!!builders && <View style={{ gap: 8 }}><Text style={s.bodyMuted}>{helpers.length ? "Only these may help" : "It chooses its helpers itself, or name them"}</Text>
      {helpers.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{helpers.map((h) => chip(h, `${every.find((m) => m.id === h)?.name ?? h}  ✕`, false, () => setHelpers(helpers.filter((x) => x !== h)), false, "checkbox"))}</View>}
      {helpers.length < 12 && <ModelPicker label="Add a helper" models={every.filter((m) => !helpers.includes(m.id) && m.id !== `${agent}|${model}`)} value="" onChange={(id) => { if (id) setHelpers([...helpers, id]); }} none="Add a helper" />}</View>}
    {projects.length > 0 && <View style={{ gap: 8 }}><Text style={s.bodyMuted}>{there.length ? "Only in these projects" : "It chooses the projects itself, or tap them"}</Text><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{projects.slice(0, 24).map((p) => { const on = there.includes(p.id); return chip(p.id, p.name + (p.building ? ", building" : ""), on, () => setPicked(on ? there.filter((x) => x !== p.id) : [...there, p.id]), p.building || (!on && there.length >= 6), "checkbox"); })}</View></View>}
    {lost && <Button label="Go on without the project that is busy" action={() => setPicked(there)} />}
    {online && !mayStart && <Text style={[s.bodyMuted, { color: warn }]}>On your computer, open Phone in X-RAY and turn on "May start builds" for this phone.</Text>}
    <Button active label={there.length > 1 ? `Start in ${there.length} projects` : "Start building"} disabled={!online || !mayStart || lost || !text.trim()} action={() => { if (send(text.trim(), there, { ...(agent ? { agent, ...(model ? { model } : {}) } : {}), ...(helpers.length ? { helpers: helpers.map(split) } : {}) })) { setText(""); setPicked([]); } }} />
    {!!answer && <Text accessibilityRole="alert" style={s.body}>{answer}</Text>}
  </View>;
}

function Controls({ build, act }: { build: Build; act: (action: Action) => void }) {
  const [confirm, setConfirm] = useState("");
  useEffect(() => { if (!confirm) return; const t = setTimeout(() => setConfirm(""), 5000); return () => clearTimeout(t); }, [confirm]);
  const press = (what: "pause" | "resume" | "stop" | BuildAgent) => {
    const now = what === "pause" || what === "resume";
    if (!now && confirm !== what) return setConfirm(what);
    setConfirm("");
    const base = { t: "act" as const, id: token(), build: build.id };
    act(now || what === "stop" ? { ...base, what } : { ...base, what: "handover", agent: what });
  };
  return <View style={s.row}><Button label={build.paused ? "Resume" : "Pause"} action={() => press(build.paused ? "resume" : "pause")} /><Button danger label={confirm === "stop" ? "Tap again to stop" : "Stop"} action={() => press("stop")} />
    {agents.filter((a) => build.helpers?.includes(a)).map((a) => <Button key={a} label={(confirm === a ? "Tap again: " : "Hand over to ") + agentNames[a]} action={() => press(a)} />)}</View>;
}

const MARK = { todo: ["☐", muted], doing: ["▸", white], done: ["☑", "#7CE0B0"], blocked: ["!", error] } as const, WORD = { todo: "To do", doing: "Being done", done: "Done", blocked: "Stuck" };
const box = { color: white, fontSize: 16, lineHeight: 23, paddingHorizontal: 12, paddingVertical: 11, borderWidth: 1, borderColor: line2, backgroundColor: bg, textAlignVertical: "top", outlineWidth: 0 } as object;
const rowsFor = (text: string, most: number) => Math.min(most, Math.max(1, Math.ceil(text.length / 34)));
/** one line only: a list has no lines inside an entry */
const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, " ");
const typedAdds = new Map<string, string>(); // what was typed for the list and not sent yet, while the app is open
/** additions whose answer is not known: sent again with the same id, the computer knows them */
const unsure = new Map<string, { text: string; id: string }>();
/** Another computer must not see, or get, what was meant for this one. */
export const forgetTyped = () => { typedAdds.clear(); unsure.clear(); };
type Change = (edit: Edit, id?: string) => Promise<string>;

function useChange(change: Change) {
  const [busy, wait] = useState(false), [note, tell] = useState<{ text: string; bad?: boolean } | null>(null), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const run = async (edit: Edit, id?: string) => {
    wait(true); tell(null);
    try { const text = await change(edit, id); if (here.current) tell({ text }); return true; }
    catch (e) { if (here.current) tell({ text: say(e), bad: true }); return (e as { refused?: boolean })?.refused ? null : false; } finally { if (here.current) wait(false); }
  };
  return { busy, note, tell, run };
}

function EditItem({ item, kind, run, busy, problem, close }: { problem: string; item: Step & { id: string }; kind: "goal" | "task"; run: (edit: Edit) => Promise<boolean | null>; busy: boolean; close: () => void }) {
  const [text, write] = useState(item.text), [state, choose] = useState<StepState>(item.state), [sure, confirm] = useState(false), from = useRef(item).current;
  useEffect(() => { if (!sure) return; const t = setTimeout(() => confirm(false), 5000); return () => clearTimeout(t); }, [sure]);
  const base = { kind, item: item.id } as const, next = oneLine(text).trim(), words = next !== from.text, moved = state !== from.state;
  const go = async (edit: Edit) => { if (await run(edit)) close(); };
  const remove = <Button danger disabled={busy} label={sure ? "Tap again to remove" : "Remove"} action={() => sure ? void go({ what: "remove", ...base }) : confirm(true)} />;
  // above the buttons: below them it would be behind the bar, and Save would seem to do nothing
  const why = !!problem && <Text accessibilityRole="alert" style={{ color: error, fontSize: 14, lineHeight: 20 }}>{problem}</Text>;
  if (item.waits) return <View style={{ gap: 10, paddingTop: 4 }}><Text style={s.bodyMuted}>The lead has not put this into its list yet.</Text>{why}<View style={s.row}>{remove}<Button label="Close" action={close} /></View></View>;
  return <View style={{ gap: 12, paddingTop: 4 }}>
    {item.cut ? <Text style={s.bodyMuted}>A part of this text is hidden on the phone. Change the words on your computer.</Text>
      : <TextInput accessibilityLabel={kind === "goal" ? "Words of this goal" : "Words of this task"} multiline maxLength={400} rows={Math.max(2, rowsFor(text, 6))} value={text} onChangeText={(t) => write(oneLine(t))} style={box} />}
    <Segments label="State" value={state} onChange={choose} options={(["todo", "doing", "blocked", "done"] as const).map((x) => [x, x === "doing" ? "Doing" : WORD[x]])} />
    {why}
    <View style={s.row}><Button active disabled={busy || !next || (!words && !moved)} label={busy ? "Saving..." : "Save"} action={() => void go({ what: "edit", ...base, ...(words && !item.cut ? { text: next } : {}), ...(moved ? { state } : {}) })} />
      <Button disabled={busy} label={kind === "goal" ? "Make it a task" : "Make it a goal"} action={() => void go({ what: "move", ...base })} />{remove}<Button label="Cancel" action={close} /></View>
  </View>;
}

/** the same build and no other, also after X-RAY was closed and counts from one again */
const buildKey = (b: Build) => `${b.id} ${b.began ?? ""} ${b.project}`;
/** The goals or the tasks of a build. With the right to control builds they can be added, changed and removed, as on the computer. */
function Steps({ title, kind, list, build, may, change }: { title: string; kind: "goal" | "task"; list: Build["goals"]; build: Build; may: boolean; change: Change }) {
  const key = `${buildKey(build)} ${kind}`, [open, setOpen] = useState(""), [text, write] = useState(typedAdds.get(key) ?? ""), { busy, note, tell, run } = useChange(change);
  useEffect(() => { typedAdds.set(key, text); }, [key, text]);
  const [all, showAll] = useState(false), ended = list.filter((x) => x.state === "done"), shown = all || ended.length < 6 ? list : list.filter((x) => x.state !== "done" || x.id === open);
  const adding = may && build.running;
  if (!list.length && !adding) return null;
  const add = async () => {
    const t = text.trim(), last = unsure.get(key);
    if (!t || busy) return;
    const id = last?.text === t ? last.id : token(); unsure.set(key, { text: t, id });
    const added = await run({ what: "add", kind, text: t }, id);
    if (added !== false) unsure.delete(key); // it was done, or refused: the next one is a new one
    if (added) write((now) => now.trim() === t ? "" : now);
  };
  return <View style={{ gap: 6 }}><Text accessibilityRole="header" style={{ color: white, fontSize: 16, fontWeight: "600" }}>{title} <Text style={{ color: muted, fontWeight: "400" }}>{ended.length} of {list.length}</Text></Text>
    {shown.map((x, i) => {
      const row = <><Text style={{ color: MARK[x.state][1], fontSize: 15, width: 16 }}>{MARK[x.state][0]}</Text><View style={{ flex: 1, gap: 2 }}><Text style={{ color: x.state === "done" ? muted : white, fontSize: 15, lineHeight: 21 }}>{x.text}{!!x.who && <Text style={{ color: faint }}>  {x.who}</Text>}</Text>
        {x.waits ? <Text style={{ color: muted, fontSize: 13 }}>Waiting for the lead to pick it up</Text> : x.state === "blocked" && <Text style={{ color: warn, fontSize: 13.5, lineHeight: 19 }}>Stuck. The reason is on your computer.</Text>}</View></>;
      const label = `${x.text}, ${x.waits ? "waiting for the lead" : WORD[x.state].toLowerCase()}`, id = x.id;
      return !may || !id ? <View key={id ?? i} accessible accessibilityLabel={label} style={{ flexDirection: "row", gap: 10, paddingVertical: 5 }}>{row}</View>
        : <View key={id} style={open === id ? { borderWidth: 1, borderColor: line2, padding: 12, gap: 6 } : null}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${label}. Change it`} aria-expanded={open === id} onPress={() => { tell(null); setOpen(open === id ? "" : id); }} style={({ pressed }) => ({ flexDirection: "row", gap: 10, minHeight: 44, alignItems: "center", opacity: pressed ? 0.6 : 1 })}>{row}{open !== id && <Text accessible={false} style={{ color: muted, fontSize: 14 }}>Edit</Text>}</Pressable>
          {open === id && <EditItem item={{ ...x, id }} kind={kind} run={run} busy={busy} problem={note?.bad ? note.text : ""} close={() => setOpen("")} />}</View>;
    })}
    {ended.length >= 6 && <Button label={all ? "Hide what is done" : `Show ${ended.length} that are done`} action={() => showAll(!all)} />}
    {!!note && !(note.bad && shown.some((x) => x.id && x.id === open)) && <Text accessibilityRole="alert" style={{ color: note.bad ? error : text2, fontSize: 14, lineHeight: 20 }}>{note.text}</Text>}
    {adding && <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
      <TextInput accessibilityLabel={kind === "goal" ? "New goal" : "New task"} placeholder={kind === "goal" ? "Add a goal" : "Add a task"} placeholderTextColor={faint} multiline rows={rowsFor(text, 5)} maxLength={400} value={text} onChangeText={(t) => write(oneLine(t))} style={[box, { flex: 1, minWidth: 0, minHeight: 46 }] as object} />
      <View {...keepsKeyboard(Platform.OS === "web")}><Button active={!!text.trim()} label="Add" disabled={busy || !text.trim()} action={() => void add()} /></View></View>}
  </View>;
}

/** The name of a build, and taking an ended one off the list. */
function Manage({ build, change, gone }: { build: Build; change: Change; gone: () => void }) {
  const [naming, setNaming] = useState(false), [name, write] = useState(""), [sure, confirm] = useState(false), { busy, note, run } = useChange(change);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => confirm(false), 5000); return () => clearTimeout(t); }, [sure]);
  return <View style={{ gap: 10 }}>
    {naming ? <View style={{ gap: 10 }}>{build.nameCut && <Text style={s.bodyMuted}>A part of its name is hidden on the phone. What you write replaces the whole name.</Text>}<TextInput autoFocus accessibilityLabel="Name of this build" maxLength={60} value={name} placeholder={build.project} placeholderTextColor={faint} onChangeText={write} style={box} />
      <View style={s.row}><Button active disabled={busy || name.trim() === (build.nameCut ? "" : build.name ?? "")} label="Save" action={async () => { if (await run({ what: "rename", text: name.trim() })) setNaming(false); }} /><Button label="Cancel" action={() => setNaming(false)} /></View></View>
      : <View style={s.row}><Button label="Rename" action={() => { write(build.nameCut ? "" : build.name ?? ""); setNaming(true); }} />
        {!build.running && <Button danger disabled={busy} label={sure ? "Tap again to take it off the list" : "Remove from the list"} action={async () => { if (!sure) return confirm(true); confirm(false); if (await run({ what: "close" })) gone(); }} />}</View>}
    {sure && <Text style={s.bodyMuted}>The project, its files and its list of goals stay on your computer.</Text>}
    {!!note?.bad && <Text accessibilityRole="alert" style={{ color: error, fontSize: 14 }}>{note.text}</Text>}
  </View>;
}
const status = (b: Build) => b.waitUntil !== null ? b.waitUntil > 0 ? `Waits until ${when(b.waitUntil)}` : "Waits for a limit" : b.asking ? "Asks you something on your computer" : b.paused ? "Paused" : b.running ? b.now || "Starting" : b.share === 100 ? "Finished" : "Ended";
const Bar = ({ share }: { share: number }) => <View style={{ height: 6, backgroundColor: "rgba(242,242,238,0.14)" }}><View style={{ height: 6, width: `${share}%`, backgroundColor: white }} /></View>;

const good = "#7CE0B0", WORKS: Record<Working["state"], [word: string, color: string]> = { working: ["Working", good], waiting: ["Waiting", muted], asks: ["Waits for you", warn], paused: ["Paused", muted], stopped: ["Stopped", muted] };
/** a second profile of Claude Code is red, as on the computer */
const toneOf = (w: Working) => w.agent === "claude-code" && w.profile ? error : providerColor(w.agent);
const nameOf = (w: Working) => agentNames[w.agent] + (w.profile ? ` ${w.profile}` : "");
const nowOf = (w: Working) => w.state === "working" && w.tool ? `Using ${w.tool}` : WORKS[w.state][0];
function Face({ who, size = 38 }: { who: Working; size?: number }) {
  return <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center", backgroundColor: surface2, borderWidth: 1, borderColor: who.state === "working" ? toneOf(who) : line2 }}><ProviderLogo provider={who.agent} size={Math.round(size * 0.58)} />
    <View style={{ position: "absolute", right: -3, bottom: -3, width: 10, height: 10, borderWidth: 2, borderColor: bg, backgroundColor: WORKS[who.state][1] }} /></View>;
}
/** Who works on a build, on what, and what they changed last, as beside the build on the computer. */
export function Team({ team }: { team: Working[] }) {
  const busy = team.filter((w) => w.state === "working").length;
  return <View style={[s.card, { gap: 14 }]}>
    <View style={s.rowBetween}><Text accessibilityRole="header" style={{ color: white, fontSize: 16, fontWeight: "600" }}>Who is working</Text><View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{busy > 0 && <ActivityIndicator size="small" color={good} />}<Text style={{ color: busy ? good : muted, fontSize: 13.5 }}>{busy} of {team.length}</Text></View></View>
    {team.map((w) => <View key={w.agent + (w.profile ?? "")} style={{ flexDirection: "row", gap: 12, opacity: w.state === "working" || w.state === "asks" ? 1 : 0.62 }}>
      <Face who={w} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}><Text style={{ color: white, fontSize: 15, fontWeight: "600", flexShrink: 1 }}>{nameOf(w)}</Text><Text numberOfLines={1} style={{ color: WORKS[w.state][1], fontSize: 13, flexShrink: 1 }}>{nowOf(w)}</Text></View>
        {(w.lead || w.models.length > 0) && <Text numberOfLines={1} style={{ color: muted, fontSize: 13 }}>{[w.lead ? "leads" : "", ...w.models].filter(Boolean).join(" · ")}</Text>}
        {w.doing.map((t, i) => <Text key={i} numberOfLines={2} style={{ color: text2, fontSize: 14, lineHeight: 19 }}>{t}</Text>)}
        {w.total > 0 && <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><View style={{ flex: 1, height: 5, backgroundColor: "rgba(242,242,238,0.14)" }}><View style={{ height: 5, width: `${Math.min(100, w.done / w.total * 100)}%`, backgroundColor: toneOf(w) }} /></View><Text style={{ color: muted, fontSize: 12.5 }}>{w.done} of {w.total} tasks</Text></View>}
        {w.changes.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2 }}>{w.changes.map((c, i) => <Text key={i} style={{ fontFamily: monoFont, color: text2, fontSize: 12 }}>{c.name}{c.added !== undefined && <Text style={{ color: good }}> +{c.added}</Text>}{c.removed !== undefined && <Text style={{ color: error }}> −{c.removed}</Text>}</Text>)}{w.files > w.changes.length && <Text style={{ color: muted, fontSize: 12 }}>and {w.files - w.changes.length} more</Text>}</View>}
      </View></View>)}
  </View>;
}
/** A build at a glance: how far it is, what happens now and who is at it. */
export function BuildCard({ build: b, open }: { build: Build; open: () => void }) {
  const busy = b.running ? (b.team ?? []).filter((w) => w.state === "working") : [];
  return <Pressable accessibilityRole="button" accessibilityLabel={`${b.name || b.project || b.title}, ${b.share}% done${busy.length ? `, working: ${busy.map(nameOf).join(", ")}` : ""}`} onPress={open} style={({ pressed }) => [s.card, { gap: 9, opacity: pressed ? 0.7 : 1 }]}>
    <View style={s.rowBetween}><View style={[s.row, { flex: 1 }]}><ProviderLogo provider={b.agent ?? null} size={20} /><Text numberOfLines={1} style={{ color: white, fontSize: 17, fontWeight: "600", flexShrink: 1 }}>{b.name || b.project || b.title}</Text></View><Text style={{ color: white, fontSize: 15 }}>{b.share}%</Text></View>
    <Bar share={b.share} /><Text numberOfLines={2} style={{ color: b.asking ? warn : text2, fontSize: 14, lineHeight: 20 }}>{status(b)}</Text>
    {busy.map((w) => <View key={w.agent + (w.profile ?? "")} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><Face who={w} size={26} /><Text numberOfLines={1} style={{ flex: 1, color: text2, fontSize: 13.5 }}><Text style={{ color: white }}>{nameOf(w)}</Text>  {w.doing[0] ?? nowOf(w)}</Text></View>)}
  </Pressable>;
}

function TerminalButton({ label, about, open }: { label: string; about: string; open: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={about} onPress={open} style={({ pressed }) => [s.card, { flexDirection: "row", alignItems: "center", gap: 13, opacity: pressed ? 0.7 : 1 }]}>
    <Glyph d="M4 5h16v14H4zM7.5 9.5l3 2.5-3 2.5M12.5 15h4" size={26} /><View style={{ flex: 1, minWidth: 0, gap: 1 }}><Text style={{ color: white, fontSize: 16, fontWeight: "600" }}>{label}</Text><Text style={s.bodyMuted}>{about}</Text></View><Glyph d="M9 5l7 7-7 7" color={muted} size={18} />
  </Pressable>;
}

/** This phone may not see the terminals yet: one press asks for it, and the person allows it at the computer. */
function WantTerminal({ canWant, ask, build, wanted }: { canWant: boolean; ask: AskFn; build: string; /** opened as soon as it is allowed, while this is still in sight */ wanted: { current: string | null } }) {
  useEffect(() => () => { wanted.current = null; }, []);
  const [state, set] = useState<"" | "asking" | "asked">(""), [note, tell] = useState("");
  const want = () => { set("asking"); tell(""); wanted.current = build; ask({ what: "wantTerm" }).then(() => set("asked"), (e) => { set(""); tell(say(e)); }); };
  return <View style={[s.card, { gap: 12 }]}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 13 }}><Glyph d="M4 5h16v14H4zM7.5 9.5l3 2.5-3 2.5M12.5 15h4" size={26} /><View style={{ flex: 1, minWidth: 0, gap: 1 }}><Text style={{ color: white, fontSize: 16, fontWeight: "600" }}>See the terminal and reply</Text>
      <Text accessibilityLiveRegion="polite" style={s.bodyMuted}>{state === "asked" ? "Now press Allow in X-RAY on your computer. The terminal then appears here." : canWant ? "This phone may not see the terminals yet. Your computer asks you once." : "This phone may not see the terminals yet. In X-RAY on your computer, open Phone and turn on Terminals."}</Text></View></View>
    {canWant && <Button label={state === "asked" ? "Ask again" : "Ask my computer"} disabled={state === "asking"} action={want} />}
    {!!note && <Text accessibilityRole="alert" style={s.body}>{note}</Text>}
  </View>;
}

/** The Build pane: what is built, and the visual map or the files right beside it. */
export function BuildView({ terminal, mayTerm, canWant, answers, wanted, open, setOpen, change, data, online, mayStart, allowed, mayAsk, answer, send, act, ask, events }: { /** opens the terminal of a build, or whichever is open */ terminal: (build: string) => void; mayTerm: boolean; /** the computer can be asked for the terminals */ canWant: boolean; /** counts what the computer said about the rights */ answers: number; wanted: { current: string | null }; /** the build that is looked at; empty: the list */ open: string; setOpen: (build: string) => void; change: (build: string, edit: Edit, id?: string) => Promise<string>; data: Builds | null; online: boolean; mayStart: boolean; allowed: boolean; mayAsk: boolean; answer: string; send: Send; act: (a: Action) => void; ask: AskFn; events: XEvent[] }) {
  const { width, height } = useWindowDimensions(), wide = width >= 820;
  const [side, setSide] = useState<"list" | "map" | "ide">("list"), [picked, setPicked] = useState("");
  const builds = data?.builds ?? [], build = builds.find((b) => b.id === open), projects = data?.projects ?? [];
  const project = (build && projects.find((p) => p.name === build.project)?.id) || projects.find((p) => p.id === picked)?.id || projects[0]?.id;
  const look = side === "list" ? "map" : side; // beside a list, on a wide screen or below the builds, there is always something to see
  const pane = <View style={wide ? { flex: 1.25, minWidth: 0, gap: 12 } : { gap: 12 }}>
    {(wide || !build) && <Segments label="Beside the build" value={look} options={[["map", "Visual map"], ["ide", "IDE"]]} onChange={setSide} />}
    {look === "map" ? <LiveMap events={events} online={online} most={build && !wide ? 7 : 14} /> : !online ? null : !mayAsk ? <NotAllowed what="Looking at files" /> : <>
      {!build && projects.length > 1 && <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>{projects.map((p) => <Button key={p.id} label={p.name} active={p.id === project} action={() => setPicked(p.id)} />)}</ScrollView>}
      {project ? <Ide key={project} project={project} ask={ask} height={wide ? Math.max(420, height - 210) : Math.max(280, Math.round(height * 0.44))} /> : <Text style={s.bodyMuted}>On your computer, choose a folder with projects on X-RAY's Home page.</Text>}</>}
  </View>;
  const may = allowed && mayStart && !!build?.edit, edit: Change = (e, id) => change(build!.id, e, id);
  const plan = <View style={wide ? { flex: 1, minWidth: 0, gap: 14 } : { gap: 14 }}>
    {build ? <>
      <View style={s.rowBetween}><Button label="‹ All builds" action={() => setOpen("")} /><Text style={{ color: white, fontSize: 28, fontFamily: s.title.fontFamily }}>{build.share}%</Text></View>
      <View style={{ gap: 6 }}><Text accessibilityRole="header" style={s.subtitle}>{build.name || build.project}</Text>{!!build.name && <Text style={s.bodyMuted}>{build.project}</Text>}<Text style={{ color: build.asking ? warn : text2, fontSize: 15, lineHeight: 21 }}>{status(build)}</Text></View>
      <Bar share={build.share} />
      {online && (mayTerm ? <TerminalButton label={build.running ? "Open the terminal" : "Look at the terminal"} about={build.running ? "See what it does, and write or speak to it" : "What it showed until it ended"} open={() => terminal(build.id)} /> : <WantTerminal key={answers} canWant={canWant} ask={ask} build={build.id} wanted={wanted} />)}
      {allowed && build.running && <Controls build={build} act={act} />}
      {!!answer && <Text accessibilityRole="alert" style={s.body}>{answer}</Text>}
      {build.running && !!build.team?.length && <Team team={build.team} />}
      {!wide && <Segments label="What to see of this build" value={side} options={[["list", "Goals and tasks"], ["map", "Map"], ["ide", "Files"]]} onChange={setSide} />}
      {!wide && side !== "list" ? pane : <>
        <Steps key={buildKey(build) + "g"} title="Goals" kind="goal" list={build.goals} build={build} may={may} change={edit} /><Steps key={buildKey(build) + "t"} title="Tasks" kind="task" list={build.tasks} build={build} may={may} change={edit} />
        {!build.goals.length && !build.tasks.length && <Text style={s.bodyMuted}>The lead is writing its plan. It appears here.</Text>}
        {online && (!allowed || !mayStart) && build.edit && <Text style={s.bodyMuted}>To change this list from here, open Phone in X-RAY on your computer and turn on "May control builds" and "May start builds" for this phone.</Text>}
        {online && allowed && !build.edit && <Text style={s.bodyMuted}>To change this list from here, update X-RAY on your computer.</Text>}
        {allowed && build.edit && <Manage key={buildKey(build) + "m"} build={build} change={edit} gone={() => setOpen("")} />}
      </>}
    </> : <>
      <Composer data={data} online={online} mayStart={mayStart} answer={answer} send={send} ask={ask} />
      {builds.map((b) => <BuildCard key={b.id} build={b} open={() => setOpen(b.id)} />)}
      {online && (mayTerm ? <TerminalButton label="Terminals" about="Claude and everything else that runs in X-RAY's terminals" open={() => terminal("")} /> : <WantTerminal key={answers} canWant={canWant} ask={ask} build="" wanted={wanted} />)}
    </>}
  </View>;
  // While a build is open on a phone, its goals and tasks come first, and the map and the files are a tap away.
  return wide ? <View style={{ flexDirection: "row", gap: 22, alignItems: "flex-start" }}>{plan}{pane}</View> : <View style={{ gap: 22 }}>{plan}{!build && pane}</View>;
}

export function Limits({ data }: { data: Builds | null }) {
  const by = new Map<string, Builds["limits"]>();
  for (const l of data?.limits ?? []) by.set(l.agent, [...(by.get(l.agent) ?? []), l]);
  if (!by.size) return <Text style={s.body}>No limits are known yet. They appear while your AI apps are signed in on your computer.</Text>;
  return <>{[...by].map(([agent, list]) => <View key={agent} style={[s.card, { gap: 13 }]}><View style={s.row}><ProviderLogo provider={seat(agent).app} size={22} /><Text style={{ color: white, fontSize: 17, fontWeight: "600" }}>{seat(agent).name}</Text></View>
    {list.map((l) => <View key={l.name} style={{ gap: 6 }}><View style={s.rowBetween}><Text style={s.body}>{l.name}</Text><Text style={{ color: l.used >= 90 ? error : white, fontSize: 14 }}>{Math.round(l.used)}% used</Text></View><Bar share={l.used} />{!!l.resetsAt && <Text style={{ color: muted, fontSize: 13 }}>Starts again {when(l.resetsAt)}</Text>}</View>)}</View>)}</>;
}
