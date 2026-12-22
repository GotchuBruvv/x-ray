import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View, type NativeScrollEvent } from "react-native";
import Svg, { Path } from "react-native-svg";
import { token, type Answer, type Ask, type Chat, type ChatAsk, type ChatMessage, type PhoneBot, type PhoneModel, type PhoneRoutine } from "@xray/remote/protocol";
import { Bot } from "./bot";
import { Markdown } from "./markdown";
import { bg, Button, error, faint, line, line2, monoFont, muted, s, surface, surface2, text2, warn, white } from "./views";

export type AskFn = (ask: Ask) => Promise<Answer>;
export const say = (e: unknown) => e instanceof Error ? e.message : "That did not work.";
const field = { paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: "rgba(242,242,238,0.22)", backgroundColor: bg, color: white, fontSize: 16, lineHeight: 22 } as const; // smaller text makes iPhones zoom in
export const Glyph = ({ d, color = white, size = 22 }: { d: string; color?: string; size?: number }) => <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}><Path d={d} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
export function IconButton({ d, label, onPress, disabled, color }: { d: string; label: string; onPress: () => void; disabled?: boolean; color?: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}><Glyph d={d} color={color} /></Pressable>;
}
export const BACK = "M15 5l-7 7 7 7", PLUS = "M12 5v14M5 12h14", MORE = "M5 12h.01M12 12h.01M19 12h.01";

function ago(at: string) {
  const t = Date.parse(at), d = new Date(t), now = new Date();
  if (!Number.isFinite(t)) return "";
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return now.getTime() - t < 6 * 864e5 ? d.toLocaleDateString([], { weekday: "short" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
}

/** A preview without the signs of headings, lists and code. */
const plain = (t: string) => t.replace(/```\w*|[*`#]+|(^|\s)-(?=\s)/g, " ").replace(/\s+/g, " ").trim();

/** Shown while the person has not allowed this phone to use the bots. */
export function NotAllowed({ what }: { what: string }) {
  return <View style={[s.card, { gap: 10 }]}><Text accessibilityRole="header" style={s.subtitle}>Allow it on your computer</Text>
    <Text style={s.body}>{what} is off for this phone. In X-RAY on your computer, open Phone and turn on "May use my bots" next to this phone.</Text></View>;
}

export function BotList({ bots, online, onOpen, onNew }: { bots: PhoneBot[] | null; online: boolean; onOpen: (id: string) => void; onNew: () => void }) {
  const [find, setFind] = useState(""), q = find.trim().toLowerCase();
  const list = useMemo(() => [...(bots ?? [])].filter((b) => !q || `${b.name} ${b.title}`.toLowerCase().includes(q)).sort((a, b) => Number(b.asks) - Number(a.asks) || Number(b.busy) - Number(a.busy) || b.at.localeCompare(a.at)), [bots, q]);
  return <>
    <View style={{ flexDirection: "row", gap: 8 }}>
      <TextInput accessibilityLabel="Find a bot" placeholder="Find a bot" placeholderTextColor={faint} value={find} onChangeText={setFind} autoCorrect={false} style={[field, { flex: 1, minWidth: 0 }]} />
      <Button active label="New bot" disabled={!online} action={onNew} />
    </View>
    {!bots && <View style={{ padding: 30 }}><ActivityIndicator color={muted} /></View>}
    {bots && !list.length && <Text style={s.bodyMuted}>{q ? "No bot has that name." : "No bots yet. Make the first one."}</Text>}
    <View>{list.map((b) => (
      <Pressable key={b.id} accessibilityRole="button" accessibilityLabel={`${b.name}${b.busy ? ", working" : ""}${b.asks ? ", asks you something" : ""}${b.unread ? `, ${b.unread} new` : ""}`} onPress={() => onOpen(b.id)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: line, backgroundColor: pressed ? surface : "transparent" })}>
        <Bot look={b.look} busy={b.busy} size={46} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={s.rowBetween}><Text numberOfLines={1} style={{ color: white, fontSize: 16, fontWeight: "600", flexShrink: 1 }}>{b.name}</Text><Text style={{ color: faint, fontSize: 12 }}>{ago(b.at)}</Text></View>
          <View style={s.rowBetween}><Text numberOfLines={1} style={{ color: b.asks ? warn : b.busy ? white : muted, fontSize: 14, flex: 1 }}>{b.asks ? "Asks you something" : b.busy ? b.doing : plain(b.preview) || b.title || b.about}</Text>
            {b.unread > 0 && <View style={{ minWidth: 20, paddingHorizontal: 6, height: 20, alignItems: "center", justifyContent: "center", backgroundColor: white }}><Text style={{ color: bg, fontSize: 12, fontWeight: "700" }}>{b.unread > 99 ? "99+" : b.unread}</Text></View>}</View>
        </View>
      </Pressable>))}</View>
  </>;
}

export function ModelPicker({ models, value, onChange, none, label = "Choose the model" }: { label?: string; models: PhoneModel[] | null; value: string; onChange: (id: string) => void; none?: string }) {
  const [open, setOpen] = useState(false), [find, setFind] = useState(""), q = find.trim().toLowerCase();
  const list = (models ?? []).filter((m) => !q || `${m.name} ${m.id}`.toLowerCase().includes(q)).slice(0, 200);
  const row = (id: string, name: string, sub: string) => <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: id === value }} onPress={() => { onChange(id); setOpen(false); }} style={{ paddingVertical: 11, paddingHorizontal: 13, backgroundColor: id === value ? surface2 : "transparent", borderBottomWidth: 1, borderBottomColor: line }}><Text style={{ color: white, fontSize: 15 }}>{name}</Text>{!!sub && <Text style={{ color: faint, fontSize: 12 }}>{sub}</Text>}</Pressable>;
  return <View style={{ gap: 8 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={[field, { flexDirection: "row", justifyContent: "space-between" }]}><Text style={{ color: white, fontSize: 16 }}>{models?.find((m) => m.id === value)?.name ?? (value || none || "Choose a model")}</Text><Text style={{ color: muted }}>{open ? "▴" : "▾"}</Text></Pressable>
    {open && <View style={{ borderWidth: 1, borderColor: line2 }}><TextInput accessibilityLabel="Find a model" placeholder="Find a model" placeholderTextColor={faint} value={find} onChangeText={setFind} style={[field, { borderWidth: 0, borderBottomWidth: 1 }]} />
      <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">{none && !q && row("", none, "")}{models ? list.map((m) => row(m.id, m.name, m.provider)) : <ActivityIndicator color={muted} style={{ padding: 20 }} />}</ScrollView></View>}
  </View>;
}

const IDEAS = [["Researcher", "Finds things out on the web, compares sources and gives me short answers with links."], ["Writer", "Writes and improves texts for me in clear, simple words."], ["Planner", "Keeps track of what I have to do, and breaks big things into small steps."]];
/** Makes a bot, or changes one. */
export function BotForm({ ask, bot, onDone }: { ask: AskFn; bot?: PhoneBot; onDone: (id: string, bots?: PhoneBot[]) => void }) {
  const [name, setName] = useState(bot?.name ?? ""), [about, setAbout] = useState(bot?.about ?? ""), [model, setModel] = useState(bot?.model ?? ""), [models, setModels] = useState<PhoneModel[] | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const long = (bot?.about.length ?? 0) >= 600; // only the beginning came here, so it must not be written back
  useEffect(() => { let on = true; ask({ what: "models" }).then((a) => { if (on) setModels(a.models ?? []); }).catch(() => { if (on) setModels([]); }); return () => { on = false; }; }, []);
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const a = bot ? await ask({ what: "edit", bot: bot.id, name: name.trim(), ...(!long && about.trim() ? { about: about.trim() } : {}), ...(model && model !== bot.model ? { model } : {}) })
        : await ask({ what: "create", name: name.trim(), about: about.trim(), ...(model ? { model } : {}) });
      onDone(bot?.id ?? a.bot ?? "", a.bots);
    } catch (e) { setErr(say(e)); setBusy(false); }
  };
  return <View style={{ gap: 14 }}>
    {!bot && !about && <View style={s.row}>{IDEAS.map(([n, d]) => <Button key={n} label={n} action={() => { setName(n); setAbout(d); }} />)}</View>}
    <View style={{ gap: 7 }}><Text style={s.body}>Name</Text><TextInput accessibilityLabel="Name" maxLength={60} value={name} onChangeText={setName} style={field} /></View>
    {!long && <View style={{ gap: 7 }}><Text style={s.body}>What it does for you</Text><TextInput accessibilityLabel="What it does for you" multiline maxLength={4000} value={about} onChangeText={setAbout} style={[field, { minHeight: 120, textAlignVertical: "top" }]} /></View>}
    <View style={{ gap: 7 }}><Text style={s.body}>Model</Text><ModelPicker models={models} value={model} onChange={setModel} none={bot ? undefined : "One that is ready"} /></View>
    {!!err && <Text accessibilityRole="alert" style={{ color: error, fontSize: 14 }}>{err}</Text>}
    <Button active label={busy ? "One moment..." : bot ? "Save" : "Make this bot"} disabled={busy || !name.trim() || (!bot && !about.trim())} action={() => void save()} />
  </View>;
}

const Message = memo(function Message({ m }: { m: ChatMessage }) {
  if (m.from === "note") return <Text style={{ color: faint, fontSize: 13, textAlign: "center", paddingVertical: 4 }}>{m.text}</Text>;
  const mine = m.from === "me";
  return <View style={mine ? { alignSelf: "flex-end", maxWidth: "86%", backgroundColor: white, paddingHorizontal: 14, paddingVertical: 10, gap: 6 } : { alignSelf: "stretch", gap: 7 }}>
    {!!m.name && <Text style={{ color: muted, fontSize: 13 }}>{m.name}</Text>}
    {!!m.text && (mine ? <Text selectable style={{ color: bg, fontSize: 15.5, lineHeight: 22 }}>{m.text}</Text> : <Markdown text={m.text} color={m.from === "bot" ? white : text2} />)}
    {m.files?.map((f, i) => <Text key={i} style={{ color: mine ? "#4a4a46" : muted, fontSize: 13 }}>▤ {f}</Text>)}
    {(m.state === "failed" || m.state === "interrupted") && <Text style={{ color: m.state === "failed" ? error : muted, fontSize: 13 }}>{m.state === "failed" ? "This did not work." : "Stopped."}</Text>}
  </View>;
});

function AskCard({ item, bot, ask }: { item: ChatAsk; bot: string; ask: AskFn }) {
  const [answers, set] = useState<Record<string, string[]>>({}), [free, setFree] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const send = async (a: Ask) => { setBusy(true); setErr(""); try { await ask(a); } catch (e) { setErr(say(e)); setBusy(false); } };
  const box = { borderWidth: 1, borderColor: warn, backgroundColor: "rgba(255,184,77,0.07)", padding: 15, gap: 12 } as const;
  const problem = !!err && <Text accessibilityRole="alert" style={{ color: error, fontSize: 14 }}>{err}</Text>;
  if (item.kind === "approval") return <View style={box}><Text style={s.body}>May it do this?</Text><ScrollView horizontal><Text selectable style={{ fontFamily: monoFont, color: white, fontSize: 13, lineHeight: 19 }}>{item.about}</Text></ScrollView>{!!item.reason && <Text style={s.bodyMuted}>{item.reason}</Text>}{problem}
    <View style={s.row}><Button active label="Allow once" disabled={busy} action={() => void send({ what: "approve", bot, request: item.request, yes: true })} /><Button label="No" disabled={busy} action={() => void send({ what: "approve", bot, request: item.request, yes: false })} /></View></View>;
  if (item.questions.some((q) => q.secret)) return <View style={box}><Text style={s.body}>It asks for a password or key. Type that on your computer.</Text></View>;
  const all = Object.fromEntries(item.questions.map((q) => [q.id, [...(answers[q.id] ?? []), ...(free[q.id]?.trim() ? [free[q.id].trim()] : [])]]));
  return <View style={box}>{item.questions.map((q) => <View key={q.id} style={{ gap: 9 }}><Text style={{ color: white, fontSize: 15.5, lineHeight: 22 }}>{q.question}</Text>
    {q.options.map((o) => { const on = answers[q.id]?.includes(o.label) ?? false; return <Pressable key={o.label} accessibilityRole={q.many ? "checkbox" : "radio"} accessibilityState={{ checked: on }} onPress={() => set((a) => ({ ...a, [q.id]: q.many ? (on ? a[q.id].filter((x) => x !== o.label) : [...(a[q.id] ?? []), o.label]) : [o.label] }))} style={{ borderWidth: 1, borderColor: on ? white : line2, backgroundColor: on ? white : "transparent", padding: 11, gap: 2 }}><Text style={{ color: on ? bg : white, fontSize: 15 }}>{o.label}</Text>{!!o.description && <Text style={{ color: on ? "#4a4a46" : muted, fontSize: 13 }}>{o.description}</Text>}</Pressable>; })}
    <TextInput accessibilityLabel={q.options.length ? "Another answer" : "Your answer"} placeholder={q.options.length ? "Or say it in your own words" : "Your answer"} placeholderTextColor={faint} value={free[q.id] ?? ""} maxLength={4000} onChangeText={(t) => setFree((f) => ({ ...f, [q.id]: t }))} style={field} /></View>)}{problem}
    <Button active label="Answer" disabled={busy || item.questions.some((q) => !all[q.id].length)} action={() => void send({ what: "answer", bot, request: item.request, answers: all })} /></View>;
}

const drafts = new Map<string, string>(); // what was typed and not sent yet, while the app is open
export function ChatView({ bot, chat, online, ask, onOlder, onBack, onEdit }: { bot: PhoneBot; chat: Chat | null; online: boolean; ask: AskFn; onOlder: () => Promise<void>; onBack: () => void; onEdit: () => void }) {
  const [text, setText] = useState(drafts.get(bot.id) ?? ""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [menu, setMenu] = useState(false), [fresh, setFresh] = useState(false), [away, setAway] = useState(false);
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null), at = useRef({ y: 0, height: 0, view: 0, keep: 0 }), sent = useRef({ text: "", key: "" });
  useEffect(() => { drafts.set(bot.id, text); }, [text]);
  const end = (animated = true) => list.current?.scrollToEnd({ animated });
  const scrolled = ({ contentOffset, contentSize, layoutMeasurement }: NativeScrollEvent) => { at.current.y = contentOffset.y; at.current.view = layoutMeasurement.height; setAway(contentSize.height - contentOffset.y - layoutMeasurement.height > 160); };
  const sized = (_: number, height: number) => {
    const a = at.current, grew = height - a.height;
    if (a.keep) { list.current?.scrollTo({ y: a.y + height - a.keep, animated: false }); a.keep = 0; } // an earlier page was put above: stay where the person reads
    else if (!away || !a.height) end(a.height > 0 && grew < 400);
    a.height = height;
  };
  const act = async (a: Ask) => { setErr(""); try { await ask(a); return true; } catch (e) { setErr(say(e)); return false; } };
  const send = async () => {
    const t = text.trim();
    if (!t || busy || !online) return;
    setBusy(true);
    // the same key when the same text is tried again, so that nothing is sent twice
    if (sent.current.text !== t) sent.current = { text: t, key: token() };
    if (await act({ what: "say", bot: bot.id, text: t, key: sent.current.key })) { sent.current = { text: "", key: "" }; setText((now) => now.trim() === t ? "" : now); setAway(false); end(); }
    setBusy(false);
  };
  const working = chat?.busy ?? bot.busy;
  return <View style={{ flex: 1, minHeight: 0 }}>
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, paddingVertical: 7, gap: 6, borderBottomWidth: 1, borderBottomColor: line }}>
      <IconButton d={BACK} label="Back to the bots" onPress={onBack} />
      <Bot look={bot.look} busy={working} size={36} />
      <View style={{ flex: 1, minWidth: 0 }}><Text accessibilityRole="header" numberOfLines={1} style={{ color: white, fontSize: 17, fontWeight: "600" }}>{bot.name}</Text><Text numberOfLines={1} style={{ color: muted, fontSize: 13 }}>{working ? chat?.doing || "Working" : online ? bot.model.split("/").at(-1) : "Not connected"}</Text></View>
      <IconButton d={MORE} label="More" onPress={() => { setMenu(!menu); setFresh(false); }} />
    </View>
    {menu && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 12, borderBottomWidth: 1, borderBottomColor: line, backgroundColor: surface }}>
      <Button label="Name, task and model" disabled={!online} action={onEdit} />
      <Button label={fresh ? "Tap again: it forgets this chat" : "Start fresh"} disabled={!online || working} action={() => { if (!fresh) return setFresh(true); setMenu(false); setFresh(false); void act({ what: "fresh", bot: bot.id }); }} />
    </View>}
    <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 18, flexGrow: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" scrollEventThrottle={64} onScroll={(e) => scrolled(e.nativeEvent)} onContentSizeChange={sized}>
      {!chat && <ActivityIndicator color={muted} style={{ padding: 30 }} />}
      {chat?.older && <Button label="Earlier messages" disabled={!online} action={() => { at.current.keep = at.current.height; void onOlder().catch((e) => { at.current.keep = 0; setErr(say(e)); }); }} />}
      {chat && !chat.messages.length && <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 24 }}><Bot look={bot.look} size={96} /><Text style={{ color: text2, fontSize: 15, lineHeight: 22, textAlign: "center" }}>{bot.about || `Say something to ${bot.name}.`}</Text></View>}
      {chat?.messages.map((m) => <Message key={m.id} m={m} />)}
      {chat?.asks.map((a) => <AskCard key={a.request} item={a} bot={bot.id} ask={ask} />)}
      {working && !chat?.asks.length && <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><Bot look={bot.look} busy size={26} /><Text numberOfLines={2} style={{ color: muted, fontSize: 14, flex: 1 }}>{chat?.doing || "Working"}</Text></View>}
    </ScrollView>
    {away && <Pressable accessibilityRole="button" accessibilityLabel="Go to the newest message" onPress={() => { setAway(false); end(); }} style={{ position: "absolute", right: 16, bottom: 86, width: 42, height: 42, alignItems: "center", justifyContent: "center", backgroundColor: surface2, borderWidth: 1, borderColor: line2 }}><Glyph d="M12 5v14M6 13l6 6 6-6" size={20} /></Pressable>}
    {!!err && <Text accessibilityRole="alert" style={{ color: error, fontSize: 14, paddingHorizontal: 16, paddingBottom: 8 }}>{err}</Text>}
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: line }}>
      <TextInput rows={Math.min(6, text.split("\n").reduce((n, l) => n + 1 + Math.floor(l.length / 34), 0))} accessibilityLabel={`Message to ${bot.name}`} placeholder={`Message ${bot.name}`} placeholderTextColor={faint} multiline maxLength={12000} value={text} onChangeText={(t) => { setText(t); if (err) setErr(""); }} style={[field, { flex: 1, minWidth: 0, minHeight: 46, maxHeight: 150 }]} />
      {working && !text.trim() ? <IconButton d="M7 7h10v10H7z" label="Stop" color={error} disabled={!online} onPress={() => void act({ what: "stop", bot: bot.id })} />
        : <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!online || busy || !text.trim()} onPress={() => void send()} style={{ width: 46, height: 46, alignItems: "center", justifyContent: "center", backgroundColor: white, opacity: !online || busy || !text.trim() ? 0.35 : 1 }}>{busy ? <ActivityIndicator color={bg} /> : <Glyph d="M12 19V5M6 11l6-6 6 6" color={bg} />}</Pressable>}
    </View>
  </View>;
}

/** What the bots do on a schedule. */
export function Schedule({ ask, bots }: { ask: AskFn; bots: PhoneBot[] | null }) {
  const [list, setList] = useState<PhoneRoutine[] | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState("");
  useEffect(() => { let on = true; ask({ what: "routines" }).then((a) => { if (on) setList(a.routines ?? []); }).catch((e) => { if (on) setErr(say(e)); }); return () => { on = false; }; }, []);
  const change = async (r: PhoneRoutine, set: "on" | "off" | "run") => { setBusy(r.id); setErr(""); try { setList((await ask({ what: "routine", bot: r.bot, routine: r.id, set })).routines ?? []); } catch (e) { setErr(say(e)); } finally { setBusy(""); } };
  return <>
    {!!err && <Text accessibilityRole="alert" style={{ color: error, fontSize: 14 }}>{err}</Text>}
    {!list && !err && <ActivityIndicator color={muted} style={{ padding: 30 }} />}
    {list && !list.length && <Text style={s.body}>Nothing is planned. Ask a bot to do something every day, for example "Every morning at 8, tell me what is on today".</Text>}
    {list?.map((r) => { const look = bots?.find((b) => b.id === r.bot)?.look; return <View key={r.bot + r.id} style={{ flexDirection: "row", gap: 13, alignItems: "center", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: line, opacity: r.on ? 1 : 0.65 }}>
      {look && <Bot look={look} size={36} />}
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}><Text style={{ color: white, fontSize: 16, fontWeight: "600" }}>{r.name}</Text><Text style={{ color: muted, fontSize: 14 }}>{r.when}, {r.botName}</Text></View>
      <Button label="Run now" disabled={!!busy} action={() => void change(r, "run")} />
      <Button label={r.on ? "On" : "Off"} active={r.on} disabled={!!busy} accessibilityLabel={`${r.name}: ${r.on ? "on, turn off" : "off, turn on"}`} action={() => void change(r, r.on ? "off" : "on")} />
    </View>; })}
  </>;
}
