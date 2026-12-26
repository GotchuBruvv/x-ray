import React, { useEffect, useRef, useState } from "react";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import { Image, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { token, type RemoteClient, type ScreenReply } from "@xray/remote/protocol";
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
const label = { color: "#f2f2ee", fontSize: 15, lineHeight: 21 };
function Button({ title, active, run }: { title: string; active?: boolean; run: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} aria-selected={!!active} onPress={run}
    style={{ backgroundColor: active ? "#5EA0FF" : "#202226", minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, borderRadius: 9 }}>
    <Text numberOfLines={1} style={{ ...label, color: active ? "#050505" : label.color }}>{title}</Text>
  </Pressable>;
}

type Command = (method: "key" | "modifier" | "type" | "touchMode" | "fit", ...args: unknown[]) => void;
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
    contentContainerStyle={{ gap: 6, backgroundColor: "#090909ed", padding: 4 }}>
    <TextInput autoFocus autoCapitalize="none" autoCorrect={false} accessibilityLabel="Type on computer"
      style={{ ...label, fontSize: 16, minHeight: 44, width: wide ? 180 : undefined, backgroundColor: "#151619", padding: 8 }} value={value} blurOnSubmit={false}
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
  const [open, expand] = useState(true);
  React.useLayoutEffect(() => {
    onFull(ready);
    return () => onFull(false);
  }, [ready, onFull]);
  useEffect(() => { expand(true); }, [wide]);
  useEffect(() => {
    if (!ready || !wide || !open) return;
    const timer = setTimeout(() => expand(false), 4000);
    return () => clearTimeout(timer);
  }, [ready, wide, open]);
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
  const bottom = safe.bottom + 6, right = safe.right + 6;
  return <View style={{ flex: 1 }}>
    <Frame html={html} token={secret} output={output} receive={receive} />
    <View style={{ position: "absolute", bottom: bottom + (!wide && keyboard ? 174 : 0), right,
      ...(wide ? { top: safe.top + 6 } : { left: safe.left + 6 }), flexDirection: wide ? "column" : "row",
      alignItems: "center", justifyContent: "flex-end", gap: 4 }} pointerEvents="box-none">
      {open && <ScrollView horizontal={!wide} keyboardShouldPersistTaps="always"
        style={{ flexGrow: 0, maxWidth: wide ? 104 : undefined, backgroundColor: "rgba(10,12,16,0.78)", borderRadius: 16 }}
        contentContainerStyle={{ gap: 4, padding: 4 }}>
        <Button title="Keyboard" active={keyboard} run={() => toggle(!keyboard)} />
        <Button title={mode === "direct" ? "Touch" : "Trackpad"} active={mode === "trackpad"} run={() => {
          const next = mode === "direct" ? "trackpad" : "direct";
          setMode(next);
          call("touchMode", viewerTouchModeValue(next));
        }} />
        <Button title="Fit" run={() => call("fit")} />
        <Button title="End" run={() => finish.current(ended)} />
        {state.displays?.map(d => <Button title={d.name || "Display"} key={d.id} active={state.display === d.id} run={() => {
          try { client.send({ t: "screen", do: "display", id: token(), display: d.id }); }
          catch { finish.current(ended); }
        }} />)}
        {(["fast", "smooth", "saver"] as const).map(q => <Button title={{ fast: "Fast", smooth: "Smooth", saver: "Saver" }[q]}
          key={q} active={quality === q} run={() => { if (quality !== q) reconnect(q); }} />)}
      </ScrollView>}
      <Pressable accessibilityRole="button" accessibilityLabel={open ? "Hide controls" : "Show controls"}
        onPress={() => expand(!open)} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: "#202226dc", alignItems: "center", justifyContent: "center" }}>
        <Text style={label}>{open ? "-" : "..."}</Text>
      </Pressable>
    </View>
    {keyboard && <View style={{ position: "absolute", left: safe.left + 6, right: right + (wide ? 112 : 0), bottom, maxHeight: wide ? 56 : 170 }}>
      <Keyboard call={call} wide={wide} />
    </View>}
  </View>;
}
