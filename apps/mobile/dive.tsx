import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SOUND, token, type DiveView } from "@xray/remote/protocol";
import { Glyph, say, type AskFn } from "./chat";
import { Button, bg, line, line2, muted, s, surface, text2, warn, white } from "./views";
import { canRecord, Voice } from "./voice";

const MIC = "M9 4h6v9H9zM5 11v2a7 7 0 0 0 14 0v-2M12 20v2", MARK = { now: warn, verified: "#5EE0A0", failed: "#FF6B57" } as const;
const TRY = ["Play a song on YouTube", "Open Notepad and write a haiku", "What is on my screen?"];
const WAITS: Partial<Record<DiveView["state"], string>> = {
  off: "OpenDive is not switched on yet. In X-RAY on your computer, open OpenDive, read what it does and press the button there.",
  none: "This computer has no OpenDive. It works on Windows only so far.",
  starting: "OpenDive is starting on your computer...",
  failed: "OpenDive did not start. Open its page in X-RAY on your computer and press Start again.",
  choose: "Choose who thinks first, on OpenDive's page in X-RAY on your computer.",
};
const END: Record<string, string> = { verified: "Done", cancelled: "Stopped", failed: "That did not work", unknown: "It waits for you" };

/** OpenDive from the phone: say or type a wish, and watch each step with a picture of the screen after it. */
export function Dive({ visible, ask, view, set, desktop }: { /** the app is in front */ visible: boolean; ask: AskFn; view: DiveView | null; set: (v: DiveView) => void; /** opens the remote desktop */ desktop: () => void }) {
  const [draft, write] = useState(""), [note, tell] = useState(""), [busy, wait] = useState(false), [recording, record] = useState(false), [level, setLevel] = useState(0), [heard, hear] = useState("");
  const [shots, keep] = useState<Record<number, string>>({}), [picked, pick] = useState<number | null>(null), [shape, setShape] = useState(16 / 9);
  const finish = useRef(() => {}), here = useRef(true), sounding = useRef(false), seen = useRef(visible), hidden = useRef(0), loading = useRef(new Set<number>());
  seen.current = visible;
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => {
    if (!visible) {
      if (sounding.current) { record(false); setLevel(0); } // the question for the microphone also covers the app: that does not end it
      return;
    }
    ask({ what: "dive" }).then((a) => { if (here.current && a.dive) set(a.dive); }).catch((e) => { if (here.current) tell(say(e)); });
    return () => { void ask({ what: "diveLeave" }).catch(() => {}); };
  }, [visible]);
  const load = async (n: number) => {
    if (shots[n] || loading.current.has(n)) return;
    loading.current.add(n);
    try {
      const { shot } = await ask({ what: "diveShot", shot: n });
      if (shot && here.current) keep((all) => Object.fromEntries([...Object.entries(all), [n, `data:image/jpeg;base64,${shot}`]].slice(-24)));
    } catch { /* the next picture comes */ } finally { loading.current.delete(n); }
  };
  const newest = view?.shot;
  useEffect(() => { if (newest) void load(newest); }, [newest]);
  useEffect(() => { pick(null); }, [view?.goal]);
  /** the last picture that is here, so that nothing blinks while the next one is on its way */
  const shown = picked && shots[picked] ? picked : Math.max(0, ...Object.keys(shots).map(Number).filter((n) => !newest || n <= newest)), uri = view?.shot ? shots[shown] : undefined;
  useEffect(() => { if (uri) Image.getSize(uri, (w, h) => { if (h) setShape(w / h); }, () => {}); }, [uri]);
  const run = async (q: Parameters<AskFn>[0]) => {
    wait(true); tell("");
    try { const a = await ask(q); if (here.current && a.dive) set(a.dive); return true; } catch (e) { if (here.current) tell(say(e)); return false; } finally { if (here.current) wait(false); }
  };
  const go = async (text: string) => { if (!text.trim()) return; hear(""); if (await run({ what: "diveRun", text: text.trim() })) write(""); };
  const sound = async (data: string) => {
    record(false); setLevel(0);
    if (!data) return tell("Nothing was heard. Please try again.");
    wait(true); tell("");
    try {
      const id = token(), parts = Math.ceil(data.length / SOUND.part);
      for (let part = 0; part < parts; part++) {
        const a = await ask({ what: "diveSound", sound: id, part, last: part === parts - 1, data: data.slice(part * SOUND.part, (part + 1) * SOUND.part) });
        if (!here.current) return;
        if (a.heard) hear(a.heard); if (a.dive) set(a.dive);
      }
    } catch (e) { if (here.current) tell(say(e)); } finally { if (here.current) wait(false); }
  };
  if (!view) return note ? <Text accessibilityRole="alert" style={s.body}>{note}</Text> : <ActivityIndicator color={white} />;
  const waits = WAITS[view.state], working = view.busy;
  return <View style={{ gap: 16 }}>
    {waits ? <View style={[s.card, s.cardWarn]}><Text style={s.body}>{waits}</Text></View> : <>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "stretch" }}>
        <TextInput accessibilityLabel="What should it do?" placeholder={recording ? "Listening..." : working ? "Say or type a change" : "What should it do?"} placeholderTextColor={muted} value={draft} onChangeText={write} maxLength={4000} editable={!recording}
          onSubmitEditing={() => void go(draft)} returnKeyType="go" style={{ flex: 1, minWidth: 0, minHeight: 56, paddingHorizontal: 14, borderWidth: 1, borderColor: line2, backgroundColor: bg, color: white, fontSize: 16 }} />
        {draft.trim() || !canRecord() ? <Button active label="Go" disabled={busy || !draft.trim()} action={() => void go(draft)} />
          : <Pressable accessibilityRole="button" accessibilityLabel={recording ? "Send what I said" : "Speak"} accessibilityState={{ selected: recording }} disabled={busy} onPress={() => { if (recording) finish.current(); else { sounding.current = false; hidden.current = 0; tell(""); hear(""); record(true); } }}
            style={{ width: 64, alignItems: "center", justifyContent: "center", backgroundColor: recording ? warn : white, opacity: busy ? 0.5 : 1 }}>
            {busy ? <ActivityIndicator color={bg} /> : recording ? <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>{[0.5, 1, 0.7].map((share) => <View key={share} style={{ width: 5, height: 6 + Math.min(1, level * 1.4) * 24 * share, backgroundColor: bg }} />)}</View> : <Glyph d={MIC} color={bg} size={26} />}
          </Pressable>}
      </View>
      {recording && <Voice finish={finish} level={(n) => {
        sounding.current = true; setLevel(n);
        if (seen.current) hidden.current = 0; else if (!(hidden.current ||= Date.now()) || Date.now() - hidden.current > 1500) { record(false); setLevel(0); } // never listens while the app is not in front
      }} done={(data) => void sound(data)} fail={(why) => { record(false); tell(why); }} />}
      {!canRecord() && !working && !view.goal && <Text style={s.bodyMuted}>To speak, use the microphone of your keyboard. The X-RAY app for Android and the page away from home have their own.</Text>}
      {!!heard && heard !== view.goal && <Text style={s.bodyMuted}>Heard: {heard}</Text>}
      {!!note && <Text accessibilityRole="alert" style={{ color: "#FF806B", fontSize: 14, lineHeight: 20 }}>{note}</Text>}
      {!view.goal && !working && <View style={s.row}>{TRY.map((t) => <Button key={t} label={t} disabled={busy} action={() => void go(t)} />)}</View>}
    </>}
    {!!view.goal && <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}><Text accessibilityRole="header" style={{ color: white, fontSize: 20, lineHeight: 26 }}>{view.goal.split("\n").at(-1)}</Text>
          <Text accessibilityLiveRegion="polite" style={{ color: working ? warn : muted, fontSize: 14 }}>{working ? view.status || view.steps.at(-1)?.text || "Thinking..." : END[view.end] ?? "Ready"}</Text></View>
        {working ? <Button danger label="Stop" action={() => void run({ what: "diveStop" })} /> : <Button label="New" disabled={busy} action={() => { keep({}); hear(""); void run({ what: "diveFresh" }); }} />}
      </View>
      {!!view.ask && <View accessibilityRole="alert" style={[s.card, s.cardWarn]}><Text style={s.body}>It wants to do this: {view.ask}</Text><Text style={s.bodyMuted}>Only a press on Confirm at the computer allows it. Nothing happens until then.</Text><Button label="Look at the desktop" action={desktop} /></View>}
      {!!view.paused && <View style={[s.card, s.cardInfo]}><Text style={s.body}>{view.paused}</Text>{!working && <Button label="Go on" disabled={busy} action={() => void run({ what: "diveGo" })} />}</View>}
      {uri ? <View style={{ gap: 6 }}>{(() => {
        // several monitors side by side would be a thin strip: they are shown large, to be moved with a finger
        const wide = shape > 2.2, picture = <Image accessibilityLabel={picked ? "The screen after this step" : "The screen of your computer"} source={{ uri }} resizeMode="contain" style={{ ...(wide ? { height: 230 } : { width: "100%" as const }), aspectRatio: shape, borderWidth: 1, borderColor: line2, backgroundColor: surface }} />;
        return wide ? <><ScrollView horizontal>{picture}</ScrollView><Text style={{ color: muted, fontSize: 13 }}>Swipe to see all your monitors.</Text></> : picture;
      })()}
        {picked ? <Button ghost label="Back to the newest picture" action={() => pick(null)} /> : null}</View> : working ? <View style={{ aspectRatio: 16 / 9, borderWidth: 1, borderColor: line, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={muted} /></View> : null}
      {!!view.said && <Text selectable style={{ color: white, fontSize: 16, lineHeight: 23 }}>{view.said}</Text>}
      {view.steps.length > 0 && <View>
        <Text style={[s.bodyMuted, { paddingBottom: 6 }]}>{view.steps.length === 1 ? "1 step" : `${view.steps.length} steps`}</Text>
        {[...view.steps].reverse().map((step) => <Pressable key={step.n} accessibilityRole="button" accessibilityLabel={`${step.text}${step.shot ? ", show the screen after it" : ""}`} disabled={!step.shot} onPress={() => { pick(step.shot!); void load(step.shot!); }}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingVertical: 8, borderTopWidth: 1, borderTopColor: line, backgroundColor: picked === step.shot && picked ? surface : undefined }}>
          <View style={{ width: 9, height: 9, backgroundColor: MARK[step.state] }} />
          <Text style={{ flex: 1, color: step.state === "now" ? white : text2, fontSize: 15, lineHeight: 21 }}>{step.text}</Text>
          {step.shot && shots[step.shot] ? <Image accessible={false} source={{ uri: shots[step.shot] }} resizeMode="cover" style={{ width: 78, height: 44, borderWidth: 1, borderColor: line2 }} /> : step.shot ? <Text style={{ color: muted, fontSize: 13 }}>Picture</Text> : null}
        </Pressable>)}
      </View>}
    </View>}
    {view.state === "ready" && <Text style={{ color: muted, fontSize: 13, lineHeight: 19 }}>It uses your computer with {view.model || "your AI"}. Pictures of the screen come here encrypted and are not kept.{Platform.OS === "web" ? "" : " What you say is written down on your computer."}</Text>}
  </View>;
}
