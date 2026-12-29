import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View, type NativeScrollEvent, type TextStyle } from "react-native";
import { applyTerm, SOUND, TERM_SIZE, token, type TermChange, type TermKey, type TermLine, type TermTab, type TermView } from "@xray/remote/protocol";
import { BACK, Glyph, IconButton, say, type AskFn } from "./chat";
import { keepsKeyboard } from "./keyboard";
import { bg, faint, line, line2, monoFont, muted, ProviderLogo, s, surface, surface2, warn, white } from "./views";
import { canRecord, Voice } from "./voice";

const MIC = "M9 4h6v9H9zM5 11v2a7 7 0 0 0 14 0v-2M12 20v2", UP = "M12 19V5M6 11l6-6 6 6", DOWN = "M12 5v14M6 13l6 6 6-6";
/** what a press writes on the button, and how it is read out */
const KEYS: [TermKey, string, string][] = [
  ["Esc", "Esc", "Escape"], ["Up", "↑", "Up"], ["Down", "↓", "Down"], ["Enter", "Enter", "Enter"], ["1", "1", "1"], ["2", "2", "2"], ["3", "3", "3"], ["y", "y", "y"], ["n", "n", "n"], ["ShiftTab", "Mode", "Shift and Tab: changes the mode of Claude Code"],
  ["Tab", "Tab", "Tab"], ["Left", "←", "Left"], ["Right", "→", "Right"], ["Backspace", "⌫", "Backspace"], ["CtrlC", "Ctrl C", "Control C: interrupts"], ["CtrlO", "Ctrl O", "Control O: shows more in Claude Code"], ["PageUp", "PgUp", "Page up"], ["PageDown", "PgDn", "Page down"],
];
const SIZES = [9.5, 11, 12.5, 14, 16], web = Platform.OS === "web";
let chosen = 2; // stays while the app is open
const drafts = new Map<string, string>();
/** Another computer, or not allowed any more: nothing of what was typed stays. */
export const forgetWords = () => drafts.clear();
/** a line never breaks: the computer has made it as wide as the phone */
const whole = web ? { whiteSpace: "pre", overflow: "hidden" } as unknown as TextStyle : {};

const Line = memo(function Line({ runs, size, high }: { runs: TermLine; size: number; high: number }) {
  return <Text {...(web ? {} : { numberOfLines: 1, ellipsizeMode: "clip" as const })} selectable style={[{ fontFamily: monoFont, fontSize: size, lineHeight: high, height: high, color: "#d8d8d2" }, whole]}>{runs.length ? runs.map((r, i) => {
    if (typeof r === "string") return r;
    const [text, color, back, style = 0] = r;
    return <Text key={i} style={{ ...(color ? { color } : {}), ...(back ? { backgroundColor: back } : {}), ...(style & 1 ? { fontWeight: "700" } : {}), ...(style & 2 ? { opacity: 0.6 } : {}), ...(style & 4 ? { fontStyle: "italic" } : {}), ...(style & 8 ? { textDecorationLine: "underline" } : {}) }}>{text}</Text>;
  }) : " "}</Text>;
});

/** A terminal of the computer: what Claude or another AI shows there, with keys, a box to write in, and the voice. */
export function Terminal({ build, visible, ask, inbox, back }: { /** empty: whichever is open */ build: string; /** connected, and the app is in front */ visible: boolean; ask: AskFn; inbox: { current: (change: /** or the terminal that was closed */ TermChange | string) => void }; back: () => void }) {
  const [id, choose] = useState(build), [view, show] = useState<TermView | null>(null), [note, tell] = useState(""), [level, pick] = useState(chosen), [wide, measure] = useState(0), [box, room] = useState({ w: 0, h: 0 });
  const [away, leave] = useState(false), [round, again] = useState(0), /** what is seen is what is there now, over this connection */ [fresh, renew] = useState(false), /** stays while one is opened, and after one was closed */ [tabs, keep] = useState<TermTab[]>([]);
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null), had = useRef<TermView | null>(null), /** the one that is meant, also after the first answer */ at = useRef(build), here = useRef(true), down = useRef(true);
  const size = SIZES[level], high = Math.round(size * 1.42), put = (v: TermView | null) => { had.current = v; show(v); if (v) keep(v.tabs); };
  const clamp = (n: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, n));
  const cols = wide && box.w ? clamp(Math.floor((box.w - 16) / wide), TERM_SIZE.cols) : 0, rows = box.h ? clamp(Math.floor((box.h - 12) / high), TERM_SIZE.rows) : 0;
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => { inbox.current = (change) => {
    const now = had.current; if (!now) return;
    if (typeof change === "string") { if (change === now.id) { put(null); renew(false); keep((all) => all.filter((t) => t.id !== change)); tell("That terminal was closed on your computer."); } return; }
    if (now.id !== change.id) return;
    const next = applyTerm(now, change);
    if (next) put(next); else { renew(false); again((n) => n + 1); } // something in between is missing: all of it comes again
  }; return () => { inbox.current = () => {}; }; }, []);
  useEffect(() => {
    if (!visible || !cols || !rows) return;
    let live = true;
    const timer = setTimeout(() => ask({ what: "term", ...(at.current ? { build: at.current } : {}), cols, rows }).then((a) => { if (live && a.term) { at.current = a.term.id; tell(""); put(a.term); renew(true); } }).catch((e) => { if (live) { renew(false); tell(say(e)); } }), 120); // while the phone is turned round, the size changes a few times
    return () => { live = false; clearTimeout(timer); };
  }, [visible, id, cols, rows, round]);
  useEffect(() => { if (!visible) return; return () => { renew(false); void ask({ what: "termLeave" }).catch(() => {}); }; }, [visible]);
  const now = view && (!id || view.id === id) ? view : null, tab = tabs.find((t) => t.id === (now?.id ?? at.current)), can = visible && fresh && !!now?.running;
  const press = (key: TermKey) => { if (!now) return; tell(""); down.current = true; leave(false); ask({ what: "termKey", build: now.id, press: key }).catch((e) => { if (here.current) tell(say(e)); }); };
  const scrolled = ({ contentOffset, contentSize, layoutMeasurement }: NativeScrollEvent) => { const far = contentSize.height - contentOffset.y - layoutMeasurement.height > high * 3; down.current = !far; leave(far); };
  const end = (animated = false) => list.current?.scrollToEnd({ animated });
  const state = !visible ? "Not connected" : !now ? note ? "Closed" : "Opening" : !now.running ? "Ended" : now.private ? "Asks for a password" : tab?.asks ? "Asks you something" : "Live", tone = tab?.asks || now?.private ? warn : now?.running && visible ? "#5EE0A0" : muted;
  return <View style={{ flex: 1, minHeight: 0 }}>
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, minHeight: 58, gap: 4, borderBottomWidth: 1, borderBottomColor: line }}>
      <IconButton d={BACK} label="Back to the build" onPress={back} />
      {tab?.agent && <ProviderLogo provider={tab.agent} size={22} />}
      <View style={{ flex: 1, minWidth: 0, paddingLeft: 6 }}><Text accessibilityRole="header" numberOfLines={1} style={{ color: white, fontSize: 16.5, fontWeight: "600" }}>{tab?.title ?? "Terminal"}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><View style={{ width: 7, height: 7, backgroundColor: tone }} /><Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ color: muted, fontSize: 13, flexShrink: 1 }}>{state}{tab?.project ? ` · ${tab.project}` : ""}</Text></View></View>
      <IconButton d="M4 18l5-12 5 12M5.6 14h6.8M17 12h5" label="Smaller text" disabled={!level} onPress={() => pick(chosen = level - 1)} />
      <IconButton d="M3 18l5-12 5 12M4.6 14h6.8M19.5 9v6M16.5 12h6" label="Larger text" disabled={level === SIZES.length - 1} onPress={() => pick(chosen = level + 1)} />
    </View>
    {(tabs.length > 1 || !now && tabs.length > 0) && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: line }} contentContainerStyle={{ paddingHorizontal: 6 }}><View accessibilityRole="tablist" style={{ flexDirection: "row" }}>
      {tabs.map((t) => { const on = t.id === (now?.id ?? at.current); return <Pressable key={t.id} accessibilityRole="tab" aria-selected={on} accessibilityLabel={`${t.title}, ${t.project}${t.asks ? ", asks you something" : t.running ? "" : ", ended"}`} onPress={() => { if (on) return; down.current = true; leave(false); put(null); renew(false); tell(""); at.current = t.id; choose(t.id); }}
        style={{ flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44, paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: on ? white : "transparent", opacity: t.running ? 1 : 0.55 }}>
        {t.agent && <ProviderLogo provider={t.agent} size={15} />}<Text numberOfLines={1} style={{ color: on ? white : muted, fontSize: 14, maxWidth: 150 }}>{t.project}</Text>{t.asks && <View style={{ width: 8, height: 8, backgroundColor: warn }} />}
      </Pressable>; })}</View></ScrollView>}
    <View style={{ flex: 1, minHeight: 0, backgroundColor: "#050505" }} onLayout={({ nativeEvent: { layout } }) => room((old) => old.w === layout.width ? { w: old.w, h: Math.max(old.h, layout.height) } : { w: layout.width, h: layout.height })/* an open keyboard hides rows, it does not take them away */}>
      <Text accessible={false} aria-hidden onLayout={(e) => measure(e.nativeEvent.layout.width / 20)} style={[{ position: "absolute", opacity: 0, top: 0, left: 0, fontFamily: monoFont, fontSize: size }, web ? { whiteSpace: "pre", pointerEvents: "none" } as unknown as TextStyle : {}]}>{"0".repeat(20)}</Text>
      {!now ? <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>{note ? <Text accessibilityRole="alert" style={[s.body, { textAlign: "center" }]}>{note}</Text> : <ActivityIndicator color={muted} />}</View>
        : <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ padding: 8, paddingBottom: 4 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={64} onScroll={(e) => scrolled(e.nativeEvent)} onContentSizeChange={() => { if (down.current) end(); }} onLayout={() => { if (down.current) end(); }}>
          {now.lines.map((l, i) => <Line key={i} runs={l} size={size} high={high} />)}
          {now.cursor && <View accessible={false} style={{ position: "absolute", left: 8 + now.cursor[1] * wide, top: 8 + now.cursor[0] * high, width: wide, height: high, backgroundColor: "rgba(242,242,238,0.45)", pointerEvents: "none" }} />}
        </ScrollView>}
      {away && now && <Pressable accessibilityRole="button" accessibilityLabel="Go to the newest line" onPress={() => { down.current = true; leave(false); end(true); }} style={{ position: "absolute", right: 14, bottom: 14, width: 44, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: surface2, borderWidth: 1, borderColor: line2 }}><Glyph d={DOWN} size={20} /></Pressable>}
    </View>
    {!!note && !!now && <Text accessibilityRole="alert" style={{ color: "#FF806B", fontSize: 14, lineHeight: 20, paddingHorizontal: 14, paddingTop: 8 }}>{note}</Text>}
    {now?.private && <Text style={{ color: warn, fontSize: 14, lineHeight: 20, paddingHorizontal: 14, paddingTop: 8 }}>It asks for a password or a code. Type that on your computer.</Text>}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ flexGrow: 0, borderTopWidth: 1, borderTopColor: line }} contentContainerStyle={{ gap: 6, paddingHorizontal: 10, paddingVertical: 8 }}>
      {KEYS.map(([key, name, words]) => <Pressable key={key} {...keepsKeyboard(web)} accessibilityRole="button" accessibilityLabel={words} disabled={!can || now?.private && key !== "Esc" && key !== "CtrlC"} onPress={() => press(key)}
        style={({ pressed }) => ({ minWidth: 44, height: 44, paddingHorizontal: 11, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? line2 : surface, borderWidth: 1, borderColor: line, opacity: can && !(now?.private && key !== "Esc" && key !== "CtrlC") ? 1 : 0.4 })}><Text style={{ color: white, fontSize: 14.5 }}>{name}</Text></Pressable>)}
    </ScrollView>
    <Write key={now?.id ?? "none"} id={now?.id ?? ""} name={tab?.agent ? tab.title : "the terminal"} can={can && !now?.private} visible={visible} ask={ask} tell={(t) => { if (here.current) tell(t); }} sent={() => { down.current = true; leave(false); end(true); }} />
  </View>;
}

/** The box to write in, and the microphone. What was said lands in the box first, so that nothing is sent by a mistake of the ear. */
function Write({ id, name, can, visible, ask, tell, sent }: { id: string; name: string; can: boolean; visible: boolean; ask: AskFn; tell: (text: string) => void; sent: () => void }) {
  const [text, write] = useState(drafts.get(id) ?? ""), [busy, wait] = useState(false), [recording, record] = useState(false), [level, loud] = useState(0);
  const finish = useRef(() => {}), last = useRef({ text: "", key: "" }), here = useRef(true), hidden = useRef(0), seen = useRef(visible), sounding = useRef(false);
  seen.current = visible;
  const quiet = () => { record(false); loud(0); };
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => { if (id) { drafts.delete(id); if (text) drafts.set(id, text); if (drafts.size > 20) drafts.delete(drafts.keys().next().value!); } }, [text]);
  useEffect(() => { if (!visible && sounding.current) quiet(); }, [visible]); // the question for the microphone also covers the app: that does not end it
  const send = async () => {
    const words = text.trim(); if (!words || busy || !can) return;
    if (last.current.text !== words) last.current = { text: words, key: token() }; // the same again after a lost answer is typed once
    wait(true); tell("");
    try { await ask({ what: "termType", build: id, text: words, enter: true, key: last.current.key }); last.current = { text: "", key: "" }; if (here.current) { write((t) => t.trim() === words ? "" : t); sent(); } else if (drafts.get(id)?.trim() === words) drafts.delete(id); }
    catch (e) { tell(say(e)); } finally { if (here.current) wait(false); }
  };
  const sound = async (data: string) => {
    quiet(); if (!data) return tell("Nothing was heard. Please try again.");
    wait(true); tell("");
    try {
      const key = token(), parts = Math.ceil(data.length / SOUND.part);
      for (let part = 0; part < parts; part++) {
        const { heard } = await ask({ what: "termSound", sound: key, part, last: part === parts - 1, data: data.slice(part * SOUND.part, (part + 1) * SOUND.part) });
        if (!here.current) return;
        if (heard) write((t) => (t.trim() ? `${t.trimEnd()} ${heard}` : heard).slice(0, 12_000));
      }
    } catch (e) { tell(say(e)); } finally { if (here.current) wait(false); }
  };
  const typed = !!text.trim(), rows = useMemo(() => Math.min(5, text.split("\n").reduce((n, l) => n + 1 + Math.floor(l.length / 32), 0)), [text]);
  return <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 10, paddingBottom: 10 }}>
    <TextInput rows={rows} accessibilityLabel={`Write to ${name}`} placeholder={recording ? "Listening..." : `Write to ${name}`} placeholderTextColor={faint} multiline maxLength={12000} value={text} onChangeText={write} editable={!recording && !!id}
      style={{ flex: 1, minWidth: 0, minHeight: 48, maxHeight: 130, paddingHorizontal: 13, paddingVertical: 12, fontSize: 16, color: white, backgroundColor: bg, borderWidth: 1, borderColor: line2 }} />
    {canRecord() && <Pressable accessibilityRole="button" accessibilityLabel={recording ? "I am done speaking" : "Speak"} aria-selected={recording} disabled={busy || !can} onPress={() => { if (recording) finish.current(); else { sounding.current = false; hidden.current = 0; tell(""); record(true); } }}
      style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: recording ? warn : line2, backgroundColor: recording ? warn : surface, opacity: busy || !can ? 0.4 : 1 }}>
      {recording ? <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>{[0.5, 1, 0.7].map((share) => <View key={share} style={{ width: 4, height: 6 + Math.min(1, level * 1.4) * 22 * share, backgroundColor: bg }} />)}</View> : <Glyph d={MIC} size={24} />}
    </Pressable>}
    <Pressable {...keepsKeyboard(web)} accessibilityRole="button" accessibilityLabel="Send" disabled={!can || busy || !typed || recording} onPress={() => void send()} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center", backgroundColor: white, opacity: busy || can && typed && !recording ? 1 : 0.35 }}>{busy ? <ActivityIndicator color={bg} /> : <Glyph d={UP} color={bg} />}</Pressable>
    {recording && <Voice finish={finish} level={(n) => {
      sounding.current = true; loud(n);
      if (seen.current) hidden.current = 0; else if (!(hidden.current ||= Date.now()) || Date.now() - hidden.current > 1500) quiet(); // never listens while the app is not in front
    }} done={(data) => void sound(data)} fail={(why) => { quiet(); tell(why); }} />}
  </View>;
}
