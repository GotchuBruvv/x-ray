import React, { useEffect, useRef, useState } from "react";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import { Image, PanResponder, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { token, type RemoteClient, type ScreenReply } from "@xray/remote/protocol";
import { Glyph } from "../chat";
import { bg, line, line2, muted, surface, text2, white } from "../views";
import { Bridge, type State } from "./bridge";
import { viewerDocument } from "./document";
import { Frame } from "./frame";
import { respond, type FrameProps } from "./messages";
import { typedChange } from "./remote-keys";
import { viewerTouchModeValue, type ViewerQuality, type ViewerTouchMode } from "./viewer-page-script";

export type DesktopReply = ScreenReply | { t: "desktop"; jpeg: string };
type Props = { onFull: (full: boolean) => void; client: RemoteClient; inbox: { current: (m: DesktopReply) => void } };
const ended = "Session ended";
const direct = "No direct connection from this network. The same Wi-Fi works.";
const reasons = {
  "not-allowed": 'On your computer, open X-RAY, go to Phone and turn on "May use remote desktop".',
  declined: "Your computer declined the request.",
  "no-runtime": "The desktop streaming software is missing on your computer.",
  busy: "Your computer is sharing its screen with someone else.",
  host: "Could not start the desktop viewer.",
  closed: ended,
};
const row = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 } as const;
const label = { color: white, fontSize: 15, lineHeight: 21 }, panel = "rgba(8,9,11,0.94)";
function Button({ title, active, run }: { title: string; active?: boolean; run: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} aria-selected={!!active} onPress={run}
    style={({ pressed }) => ({ backgroundColor: active ? white : pressed ? line2 : surface, borderWidth: 1, borderColor: active ? white : line2, minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 })}>
    <Text numberOfLines={1} style={{ ...label, color: active ? bg : white }}>{title}</Text>
  </Pressable>;
}
const ICON = {
  keyboard: "M3 6h18v12H3zM6.5 9.5h.01M10 9.5h.01M13.5 9.5h.01M17 9.5h.01M6.5 14.5h.01M17 14.5h.01M9.5 14.5h5", touch: "M9 11V5.5a1.5 1.5 0 0 1 3 0V11l5 1.2c1.2.3 2 1.4 1.8 2.6L18 20h-7l-4.6-5.4c-1-1.2.6-2.8 1.9-1.8z",
  mouse: "M12 3a5 5 0 0 1 5 5v8a5 5 0 0 1-10 0V8a5 5 0 0 1 5-5zM12 7v3", fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", more: "M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4", hide: "M6 9l6 6 6-6", show: "M6 15l6-6 6 6", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6", end: "M12 3v9M7 6.5a8 8 0 1 0 10 0",
};
/** One place in the bar: a picture with its name below it. */
function Tool({ d, title, name = title, active, danger, run }: { d: string; title: string; /** read out, when it says more than the title */ name?: string; active?: boolean; danger?: boolean; run: () => void }) {
  const color = danger ? "#FF806B" : active ? bg : white;
  return <Pressable accessibilityRole="button" accessibilityLabel={name} aria-selected={!!active} onPress={run} style={({ pressed }) => ({ flexGrow: 1, flexBasis: 0, minWidth: 52, minHeight: 54, alignItems: "center", justifyContent: "center", gap: 3, backgroundColor: active ? white : pressed ? line2 : "transparent" })}>
    <Glyph d={d} color={color} size={21} /><Text numberOfLines={1} style={{ color, fontSize: 11.5 }}>{title}</Text>
  </Pressable>;
}
/** Beside the picture: hold an end to go on in that direction, or pull the middle like the bar beside a page. */
function Scroller({ call }: { call: Command }) {
  const [held, hold] = useState(false), timer = useRef<ReturnType<typeof setInterval>>(undefined), last = useRef(0), latest = useRef(call);
  latest.current = call;
  const stop = () => { clearInterval(timer.current); timer.current = undefined; };
  useEffect(() => stop, []);
  const pull = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { last.current = 0; hold(true); }, onPanResponderMove: (_, g) => { const by = Math.round(g.dy - last.current); if (!by) return; last.current += by; latest.current("scroll", 0, by * -9); },
    onPanResponderRelease: () => hold(false), onPanResponderTerminate: () => hold(false),
  })).current;
  const end = (title: string, d: string, by: number) => <Pressable accessibilityRole="button" accessibilityLabel={title} delayLongPress={250} onPress={() => call("scroll", 0, by)} onLongPress={() => { stop(); timer.current = setInterval(() => latest.current("scroll", 0, by), 90); }} onPressOut={stop}
    style={({ pressed }) => ({ height: 46, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? line2 : "transparent" })}><Glyph d={d} size={20} /></Pressable>;
  return <View style={{ width: 48, backgroundColor: panel, borderWidth: 1, borderColor: line2 }}>
    {end("Scroll up", ICON.up, 120)}
    <View {...pull.panHandlers} accessible={false} style={[{ height: 92, alignItems: "center", justifyContent: "center", gap: 5, borderTopWidth: 1, borderBottomWidth: 1, borderColor: line, backgroundColor: held ? line2 : "transparent" }, Platform.OS === "web" ? { touchAction: "none", cursor: "ns-resize" } as object : null]}>{[0, 1, 2].map((i) => <View key={i} style={{ width: 16, height: 2, backgroundColor: held ? white : muted }} />)}</View>
    {end("Scroll down", ICON.down, -120)}
  </View>;
}

type Command = (method: "key" | "modifier" | "type" | "touchMode" | "fit" | "scroll", ...args: unknown[]) => void;
function Keyboard({ call, wide }: { wide: boolean; call: Command }) {
  const [held, hold] = useState<string[]>([]), down = useRef(new Set<string>());
  /** never empty: with nothing in front of the cursor, the phone reports no more presses on delete */
  const [value, write] = useState(" "), typed = useRef(" ");
  const release = () => {
    down.current.forEach(code => call("modifier", code, false));
    down.current.clear();
    hold([]);
  };
  useEffect(() => () => {
    for (const code of ["ControlLeft", "AltLeft", "MetaLeft"]) call("modifier", code, false);
  }, []);
  return <ScrollView horizontal={wide} keyboardShouldPersistTaps="always" style={{ flexGrow: 0 }}
    contentContainerStyle={{ gap: 6, backgroundColor: panel, padding: 6 }}>
    <TextInput autoFocus autoCapitalize="none" autoCorrect={false} accessibilityLabel="Type on computer" placeholder="Type here" placeholderTextColor={muted}
      style={{ ...label, fontSize: 16, minHeight: 44, width: wide ? 180 : undefined, backgroundColor: bg, borderWidth: 1, borderColor: line2, padding: 10 }} value={value} blurOnSubmit={false}
      onSubmitEditing={() => { call("key", "Enter", "Enter"); release(); }}
      onChangeText={value => {
        const change = typedChange(typed.current, value);
        write(typed.current = value || " ");
        for (let i = 0; i < change.backspaces; i++) call("key", "Backspace", "Backspace");
        if (change.text) call("type", change.text, true);
        release();
      }} />
    <View style={[row, wide && { flexWrap: "nowrap" }]}>
      {Object.entries({ Esc: "Escape", Tab: "Tab", Ctrl: "ControlLeft", Alt: "AltLeft", Win: "MetaLeft",
        "←": "ArrowLeft", "↑": "ArrowUp", "↓": "ArrowDown", "→": "ArrowRight", Del: "Delete" })
        .map(([title, code]) => <Button key={code} title={title} active={held.includes(code)} run={() => {
          if (["Ctrl", "Alt", "Win"].includes(title)) {
            const press = !down.current.has(code);
            call("modifier", code, press);
            if (press) down.current.add(code); else down.current.delete(code);
            hold([...down.current]);
          } else { call("key", code, code); release(); }
        }} />)}
    </View>
  </ScrollView>;
}

/** On its side or not. In a browser an open keyboard makes the page wider than high, which must not count. */
function useLandscape(measured: boolean) {
  const media = Platform.OS === "web" ? window.matchMedia("(orientation: landscape)") : null, typing = Platform.OS === "web" && !!document.activeElement?.matches("input, textarea"), last = useRef(measured);
  if (!typing) last.current = media ? media.matches : measured;
  return last.current;
}

export function Desktop({ foreground, ...props }: Props & { foreground: boolean }) {
  const [generation, restart] = useState(0);
  const [paused, pause] = useState(!foreground);
  const [quality, choose] = useState<ViewerQuality>("smooth");
  const [mode, setMode] = useState<ViewerTouchMode>("direct");
  useEffect(() => { if (!foreground) pause(true); }, [foreground]);
  if (paused || !foreground) return <View style={row}><Text style={label}>{ended}</Text>
    <Button title="Reconnect" run={() => pause(false)} /></View>;
  return <Session key={generation} {...props} quality={quality} mode={mode} setMode={setMode}
    reconnect={(next = quality) => { choose(next); restart(n => n + 1); }} />;
}

/** the hint about fingers is shown once */
let taught = false;

function Session({ onFull, client, inbox, quality, mode, setMode, reconnect }: Props & {
  quality: ViewerQuality; mode: ViewerTouchMode; setMode: (mode: ViewerTouchMode) => void;
  reconnect: (quality?: ViewerQuality) => void;
}) {
  const [secret] = useState(token);
  const [bridge] = useState(() => new Bridge(request => client.send(request)));
  const [state, update] = useState<State>({ t: "screen", is: "state", state: "starting" });
  const [html, load] = useState("");
  const [status, show] = useState("Connecting");
  const [keyboard, toggle] = useState(false);
  const safe = useSafeAreaInsets(), { width, height } = useSafeAreaFrame();
  const wide = useLandscape(width > height), ready = state.state === "ready" && !!html;
  const [open, expand] = useState(true), /** hidden by hand: then nothing at all covers the picture */ [bare, strip] = useState(false), [used, use] = useState(0), [sheet, unfold] = useState(false), [hint, teach] = useState(!taught);
  React.useLayoutEffect(() => {
    onFull(ready);
    return () => onFull(false);
  }, [ready, onFull]);
  useEffect(() => { expand(true); strip(false); }, [wide]);
  useEffect(() => { if (!ready || !hint) return; taught = true; const timer = setTimeout(() => teach(false), 9000); return () => clearTimeout(timer); }, [ready, hint]);
  useEffect(() => {
    if (!ready || !wide || !open || sheet || keyboard) return;
    const timer = setTimeout(() => expand(false), 5000);
    return () => clearTimeout(timer);
  }, [ready, wide, open, sheet, keyboard, used]); // a touch on the bar starts the five seconds again
  const [jpeg, view] = useState("");
  const [watching, watch] = useState(false);
  const output = useRef<(data: object) => void>(() => {});
  const finish = useRef<(reason: string) => void>(() => {});
  const call: Command = (method, ...args) => output.current({ kind: "command", method, args });

  useEffect(() => {
    let alive = true, loading = false;
    const stop = () => {
      if (!alive) return;
      alive = false;
      bridge.dispose();
      try { client.send({ t: "screen", do: "end" }); } catch { /* offline */ }
    };
    finish.current = reason => {
      if (!alive) return;
      stop();
      show(reason);
      update({ t: "screen", is: "state", state: "ended" });
    };
    bridge.onSignal = data => output.current(data);
    bridge.onState = next => {
      update(next);
      if (next.state === "failed" || next.state === "ended") {
        show(next.code ? reasons[next.code] : next.state === "ended" ? ended : reasons.host);
        alive = false;
        bridge.dispose();
      } else if (next.state === "ready" && !loading) {
        loading = true;
        viewerDocument(bridge, secret, quality, mode).then(page => {
          if (alive) load(page);
        }, () => finish.current(reasons.host));
      }
    };
    inbox.current = m => { if (m.t === "screen") bridge.receive(m); };
    try { client.send({ t: "screen", do: "start", id: token() }); }
    catch { finish.current(ended); }
    return () => { inbox.current = () => {}; stop(); };
  }, [client, bridge]);

  useEffect(() => {
    if (!watching) return;
    inbox.current = m => {
      if (m.t === "desktop" && typeof m.jpeg === "string" && m.jpeg.length <= 150000) view(m.jpeg);
    };
    try { client.send({ t: "watchDesktop", on: true }); } catch { watch(false); }
    return () => {
      inbox.current = () => {};
      try { client.send({ t: "watchDesktop", on: false }); } catch { /* offline */ }
    };
  }, [watching, client]);

  const receive: FrameProps["receive"] = m => {
    if (m.kind === "network" && m.state === "failed") finish.current(direct);
    else if (m.kind === "error" || (m.kind === "state" && m.state === "error")) finish.current(reasons.host);
    else if (m.kind === "state" && m.state === "connected")
      show(m.transport === "p2p" ? "Connected directly" : m.transport === "relay" ? "Connected through relay" : "Connected");
    else if (m.kind === "state" && m.state === "connecting") show("Connecting");
    else void respond(bridge, m, output.current).catch(() => finish.current(ended));
  };

  if (state.state === "ended" || state.state === "failed") return <View style={{ gap: 12 }}>
    <Text style={label}>{status}</Text>
    <View style={row}>
      <Button title="Reconnect" run={() => reconnect()} />
      {state.code === "no-runtime" && <Button title="View only" active={watching} run={() => { view(""); watch(!watching); }} />}
    </View>
    {watching && (jpeg ? <ScrollView horizontal maximumZoomScale={3}>
      <Image accessibilityLabel="Shared desktop" resizeMode="contain" style={{ width: 820, height: 480 }}
        source={{ uri: "data:image/jpeg;base64," + jpeg }} />
    </ScrollView> : <Text style={label}>On your computer, open Phone and choose Share screen next to this device.</Text>)}
  </View>;
  if (state.state !== "ready" || !html) return <View style={row}>
    <Text style={label}>{state.state === "asking" ? "Say yes on your computer" : "Starting desktop…"}</Text>
    <Button title="Cancel" run={() => finish.current(ended)} />
  </View>;
  const touch = () => { const next = mode === "direct" ? "trackpad" : "direct"; setMode(next); call("touchMode", viewerTouchModeValue(next)); };
  const tools = <>
    <Tool d={ICON.keyboard} title="Keyboard" active={keyboard} run={() => { unfold(false); toggle(!keyboard); }} />
    <Tool d={mode === "direct" ? ICON.touch : ICON.mouse} title={mode === "direct" ? "Touch" : "Trackpad"} name={mode === "direct" ? "Touch: change to trackpad" : "Trackpad: change to touch"} run={touch} />
    <Tool d={ICON.fit} title="Fit" name="Fit to the screen" run={() => call("fit")} />
    <Tool d={ICON.more} title="Screen" name="Screens and picture" active={sheet} run={() => { toggle(false); unfold(!sheet); }} />
    <Tool d={ICON.end} title="End" danger run={() => finish.current(ended)} />
  </>;
  const options = <ScrollView style={{ flexGrow: 0, maxHeight: wide ? undefined : 380, backgroundColor: panel, borderTopWidth: 1, borderColor: line2 }} contentContainerStyle={{ padding: 16, gap: 18 }}>
    {(state.displays?.length ?? 0) > 1 && <Choice title="Which screen">{state.displays!.map((d, i) => <Button title={d.name || `Screen ${i + 1}`} key={d.id} active={state.display === d.id} run={() => {
      try { client.send({ t: "screen", do: "display", id: token(), display: d.id }); }
      catch { finish.current(ended); }
    }} />)}</Choice>}
    <Choice title="Picture">{(["fast", "smooth", "saver"] as const).map((q) => <Button title={{ fast: "Fast", smooth: "Smooth", saver: "Saves data" }[q]} key={q} active={quality === q} run={() => { if (quality !== q) reconnect(q); }} />)}</Choice>
    <View style={{ gap: 7 }}><Text accessibilityRole="header" style={{ ...label, fontWeight: "600" }}>Your fingers</Text>
      {([["Tap", mode === "direct" ? "click there" : "click where the arrow is"], ["Hold, or tap with two", "right click"], ["Two fingers, or the bar at the side", "scroll"], ["Pinch", "make it larger"], ["Three fingers", "move the enlarged picture"]]).map(([what, does]) => <Text key={what} style={{ color: text2, fontSize: 14, lineHeight: 20 }}><Text style={{ color: white }}>{what}:</Text> {does}</Text>)}</View>
  </ScrollView>;
  const handle = (d: string, name: string, on: boolean) => <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={() => { unfold(false); strip(false); expand(on); }} style={{ width: 44, height: 44, backgroundColor: panel, borderWidth: 1, borderColor: line2, alignItems: "center", justifyContent: "center" }}><Glyph d={d} size={20} /></Pressable>;
  const quiet = <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, minHeight: 44 }}><View style={{ width: 7, height: 7, backgroundColor: status.startsWith("Connected") ? "#5EE0A0" : "#FFB84D" }} /><Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ flex: 1, color: text2, fontSize: 13.5 }}>{status}</Text></View>;
  const fingers = hint && <View style={{ position: "absolute", left: 12, right: 64, bottom: 12, pointerEvents: "none", alignItems: "center" }}><Text style={{ color: white, fontSize: 14, lineHeight: 20, backgroundColor: panel, borderWidth: 1, borderColor: line2, paddingHorizontal: 12, paddingVertical: 8 }}>Two fingers scroll, pinch to zoom. Or use the bar at the side.</Text></View>;
  const right = safe.right + 6, bottom = safe.bottom + 6, hide = <Tool d={ICON.hide} title="Hide" name="Hide controls" run={() => { unfold(false); toggle(false); strip(true); expand(false); }} />;
  // Upright there is room below the picture, so nothing covers it. On its side the bar lies over the right edge.
  // The picture has the same place in both, so that turning the phone does not start it again.
  return <View style={{ flex: 1, paddingTop: wide ? 0 : safe.top }}>
    {!wide && open ? <View style={{ borderBottomWidth: 1, borderBottomColor: line }}>{quiet}</View> : null}
    <View key="picture" style={{ flex: 1, minHeight: 0 }}>
      <Frame html={html} token={secret} output={output} receive={receive} />
      {open && !sheet && fingers}
      {wide ? <>
        {open && sheet && <View style={{ position: "absolute", top: safe.top + 6, bottom, right: right + 128, width: 340, borderWidth: 1, borderColor: line2 }}>{options}</View>}
        <View style={{ position: "absolute", top: safe.top + 6, bottom, right, flexDirection: "row", alignItems: "flex-end", gap: 6, pointerEvents: "box-none" }} onTouchStart={() => use((n) => n + 1)} onTouchEnd={() => use((n) => n + 1)}>
          {!bare && <Scroller call={call} />}
          {open ? <ScrollView style={{ width: 66, flexGrow: 0, maxHeight: "100%", backgroundColor: panel, borderWidth: 1, borderColor: line2 }}>{tools}{hide}</ScrollView> : handle(ICON.show, "Show controls", true)}
        </View>
        {open && keyboard && <View style={{ position: "absolute", left: safe.left + 6, right: right + 128, bottom, maxHeight: 60 }}><Keyboard call={call} wide /></View>}
      </> : <>
        <View style={{ position: "absolute", right: 6, bottom: 12 + (open ? 0 : safe.bottom) }}>{!bare && <Scroller call={call} />}</View>
        {!open && <View style={{ position: "absolute", left: 6, bottom: 12 + safe.bottom }}>{handle(ICON.show, "Show controls", true)}</View>}
      </>}
    </View>
    {!wide && open && sheet && options}
    {!wide && open && keyboard && <Keyboard call={call} wide={false} />}
    {!wide && open && <View style={{ flexDirection: "row", alignItems: "stretch", paddingBottom: safe.bottom, backgroundColor: bg, borderTopWidth: 1, borderTopColor: line2 }}>{tools}{hide}</View>}
  </View>;
}
function Choice({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={{ gap: 9 }}><Text accessibilityRole="header" style={{ ...label, fontWeight: "600" }}>{title}</Text><View style={row}>{children}</View></View>;
}
