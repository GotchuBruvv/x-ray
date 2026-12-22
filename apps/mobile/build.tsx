import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { agents, token, type Action, type Answer, type BuildAgent, type Builds, type PhoneBuilder, type PhoneFile } from "@xray/remote/protocol";
import type { XEvent } from "@xray/schema";
import { ModelPicker, NotAllowed, say, type AskFn } from "./chat";
import { LiveMap } from "./map";
import { bg, Button, error, faint, line, line2, monoFont, muted, ProviderLogo, s, surface, surface2, text2, warn, white } from "./views";

export const agentNames: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };
const when = (time: number) => new Date(time).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
type Build = Builds["builds"][number];
type Choice = { agent?: BuildAgent; model?: string; helpers?: { agent: BuildAgent; model: string }[] };
type Send = (request: string, projects: string[], choice: Choice) => boolean;

function Segments<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", alignSelf: "flex-start", borderWidth: 1, borderColor: line2 }}>{options.map(([id, name]) => <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: id === value }} onPress={() => onChange(id)} style={{ minHeight: 38, justifyContent: "center", paddingHorizontal: 15, backgroundColor: id === value ? white : "transparent" }}><Text style={{ color: id === value ? bg : white, fontSize: 14 }}>{name}</Text></Pressable>)}</View>;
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
  const [text, setText] = useState(""), [picked, setPicked] = useState<string[]>([]), [agent, setAgent] = useState<BuildAgent | "">(""), [model, setModel] = useState("");
  const [builders, setBuilders] = useState<PhoneBuilder[] | null>(null), [helpers, setHelpers] = useState<string[]>([]);
  useEffect(() => { if (!online || !mayStart) return; let on = true; ask({ what: "builders" }).then((a) => { if (on) setBuilders(a.builders ?? []); }).catch(() => {}); return () => { on = false; }; }, [online, mayStart]);
  /** "app|model": every model of every app that is ready; an empty model is the usual one of that app */
  const every = (builders ?? []).flatMap((b) => [{ id: b.agent + "|", name: `${agentNames[b.agent]}: usual model`, provider: agentNames[b.agent] }, ...b.models.map((m) => ({ id: `${b.agent}|${m.id}`, name: m.name, provider: agentNames[b.agent] }))]);
  const split = (id: string) => { const at = id.indexOf("|"); return { agent: id.slice(0, at) as BuildAgent, model: id.slice(at + 1) }; };
  const lead = (a: BuildAgent | "") => { setAgent(a); setModel(""); };
  const projects = data?.projects ?? [], there = picked.filter((id) => projects.some((p) => p.id === id && !p.building)), lost = there.length < picked.length;
  const chip = (key: string, name: React.ReactNode, on: boolean, press: () => void, off = false, role: "radio" | "checkbox" = "radio") => <Pressable key={key} accessibilityRole={role} accessibilityState={{ checked: on, disabled: off }} disabled={off} onPress={press} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 13, borderWidth: 1, borderColor: on ? white : "rgba(242,242,238,0.2)", backgroundColor: on ? white : "transparent", opacity: off && !on ? 0.5 : 1 }}>{typeof name === "string" ? <Text style={{ color: on ? bg : white, fontSize: 14 }}>{name}</Text> : name}</Pressable>;
  return <View style={[s.card, { gap: 13 }]}>
    <TextInput value={text} onChangeText={setText} multiline maxLength={4000} accessibilityLabel="What should be built" placeholder="What should be built? For example: add dark mode to the shop, and fix the sign-in of the blog" placeholderTextColor={faint} style={{ minHeight: 104, color: white, fontSize: 16, lineHeight: 23, textAlignVertical: "top", outlineWidth: 0 } as object} />
    <View style={{ gap: 8 }}><Text style={s.bodyMuted}>Led by</Text><View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{chip("", "Whoever has most left", !agent, () => lead(""))}{agents.filter((a) => !builders || builders.some((b) => b.agent === a)).map((a) => chip(a, <><ProviderLogo provider={a} size={16} /><Text style={{ color: agent === a ? bg : white, fontSize: 14 }}>{agentNames[a]}</Text></>, agent === a, () => lead(a)))}</View>
      {!!agent && <ModelPicker label="Model of the lead" models={builders?.find((b) => b.agent === agent)?.models.map((m) => ({ ...m, provider: "" })) ?? null} value={model} onChange={setModel} none={agent === "opencode" ? "A free model" : "Its usual model"} />}</View>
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

const MARK = { todo: ["☐", muted], doing: ["▸", white], done: ["☑", "#7CE0B0"], blocked: ["!", error] } as const, WORD = { todo: "to do", doing: "being done", done: "done", blocked: "stuck" };
function Steps({ title, list }: { title: string; list: Build["goals"] }) {
  if (!list.length) return null;
  return <View style={{ gap: 9 }}><Text accessibilityRole="header" style={{ color: white, fontSize: 16, fontWeight: "600" }}>{title} <Text style={{ color: muted, fontWeight: "400" }}>{list.filter((x) => x.state === "done").length} of {list.length}</Text></Text>
    {list.map((x, i) => <View key={i} accessible accessibilityLabel={`${x.text}, ${WORD[x.state]}`} style={{ flexDirection: "row", gap: 10 }}><Text style={{ color: MARK[x.state][1], fontSize: 15, width: 16 }}>{MARK[x.state][0]}</Text><Text style={{ flex: 1, color: x.state === "done" ? muted : white, fontSize: 15, lineHeight: 21 }}>{x.text}{!!x.who && <Text style={{ color: faint }}>  {x.who}</Text>}</Text></View>)}</View>;
}
const status = (b: Build) => b.waitUntil !== null ? b.waitUntil > 0 ? `Waits until ${when(b.waitUntil)}` : "Waits for a limit" : b.asking ? "Asks you something on your computer" : b.paused ? "Paused" : b.running ? b.now || "Starting" : b.share === 100 ? "Finished" : "Ended";
const Bar = ({ share }: { share: number }) => <View style={{ height: 6, backgroundColor: "rgba(242,242,238,0.14)" }}><View style={{ height: 6, width: `${share}%`, backgroundColor: white }} /></View>;

/** The Build pane: what is built, and the visual map or the files right beside it. */
export function BuildView({ data, online, mayStart, allowed, mayAsk, answer, send, act, ask, events }: { data: Builds | null; online: boolean; mayStart: boolean; allowed: boolean; mayAsk: boolean; answer: string; send: Send; act: (a: Action) => void; ask: AskFn; events: XEvent[] }) {
  const { width, height } = useWindowDimensions(), wide = width >= 820;
  const [open, setOpen] = useState(""), [side, setSide] = useState<"map" | "ide">("map"), [picked, setPicked] = useState("");
  const builds = data?.builds ?? [], build = builds.find((b) => b.id === open), projects = data?.projects ?? [];
  const project = (build && projects.find((p) => p.name === build.project)?.id) || projects.find((p) => p.id === picked)?.id || projects[0]?.id;
  const pane = <View style={wide ? { flex: 1.25, minWidth: 0, gap: 12 } : { gap: 12 }}>
    <Segments label="Beside the build" value={side} options={[["map", "Visual map"], ["ide", "IDE"]]} onChange={setSide} />
    {side === "map" ? <LiveMap events={events} online={online} most={build && !wide ? 7 : 14} /> : !online ? null : !mayAsk ? <NotAllowed what="Looking at files" /> : <>
      {!build && projects.length > 1 && <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>{projects.map((p) => <Button key={p.id} label={p.name} active={p.id === project} action={() => setPicked(p.id)} />)}</ScrollView>}
      {project ? <Ide key={project} project={project} ask={ask} height={wide ? Math.max(420, height - 210) : Math.max(280, Math.round(height * 0.44))} /> : <Text style={s.bodyMuted}>On your computer, choose a folder with projects on X-RAY's Home page.</Text>}</>}
  </View>;
  const plan = <View style={wide ? { flex: 1, minWidth: 0, gap: 14 } : { gap: 14 }}>
    {build ? <>
      <View style={s.rowBetween}><Button label="‹ All builds" action={() => setOpen("")} /><Text style={{ color: white, fontSize: 28, fontFamily: s.title.fontFamily }}>{build.share}%</Text></View>
      <View style={{ gap: 6 }}><Text accessibilityRole="header" style={s.subtitle}>{build.project}</Text><Text style={{ color: build.asking ? warn : text2, fontSize: 15, lineHeight: 21 }}>{status(build)}</Text></View>
      <Bar share={build.share} />
      {allowed && build.running && <Controls build={build} act={act} />}
      {!!answer && <Text accessibilityRole="alert" style={s.body}>{answer}</Text>}
      <Steps title="Goals" list={build.goals} /><Steps title="Tasks" list={build.tasks} />
      {!build.goals.length && !build.tasks.length && <Text style={s.bodyMuted}>The lead is writing its plan. It appears here.</Text>}
    </> : <>
      <Composer data={data} online={online} mayStart={mayStart} answer={answer} send={send} ask={ask} />
      {builds.map((b) => <Pressable key={b.id} accessibilityRole="button" accessibilityLabel={`${b.project}, ${b.share}% done`} onPress={() => setOpen(b.id)} style={({ pressed }) => [s.card, { gap: 9, opacity: pressed ? 0.7 : 1 }]}>
        <View style={s.rowBetween}><View style={[s.row, { flex: 1 }]}><ProviderLogo provider={b.agent ?? null} size={20} /><Text numberOfLines={1} style={{ color: white, fontSize: 17, fontWeight: "600", flexShrink: 1 }}>{b.project}</Text></View><Text style={{ color: white, fontSize: 15 }}>{b.share}%</Text></View>
        <Bar share={b.share} /><Text numberOfLines={2} style={{ color: b.asking ? warn : text2, fontSize: 14, lineHeight: 20 }}>{status(b)}</Text></Pressable>)}
    </>}
  </View>;
  // While a build is open on a phone, the map or the files stay above its plan; otherwise the request comes first.
  return wide ? <View style={{ flexDirection: "row", gap: 22, alignItems: "flex-start" }}>{plan}{pane}</View> : <View style={{ gap: 22 }}>{build ? <>{pane}{plan}</> : <>{plan}{pane}</>}</View>;
}

export function Limits({ data }: { data: Builds | null }) {
  const by = new Map<string, Builds["limits"]>();
  for (const l of data?.limits ?? []) by.set(l.agent, [...(by.get(l.agent) ?? []), l]);
  if (!by.size) return <Text style={s.body}>No limits are known yet. They appear while your AI apps are signed in on your computer.</Text>;
  return <>{[...by].map(([agent, list]) => <View key={agent} style={[s.card, { gap: 13 }]}><View style={s.row}><ProviderLogo provider={agent} size={22} /><Text style={{ color: white, fontSize: 17, fontWeight: "600" }}>{agentNames[agent] ?? agent}</Text></View>
    {list.map((l) => <View key={l.name} style={{ gap: 6 }}><View style={s.rowBetween}><Text style={s.body}>{l.name}</Text><Text style={{ color: l.used >= 90 ? error : white, fontSize: 14 }}>{Math.round(l.used)}% used</Text></View><Bar share={l.used} />{!!l.resetsAt && <Text style={{ color: muted, fontSize: 13 }}>Starts again {when(l.resetsAt)}</Text>}</View>)}</View>)}</>;
}
