import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  ScrollView,
  TextInput,
  StatusBar,
  Platform,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Secure from "expo-secure-store";
import {
  RemoteClient,
  parseOffer,
  keyPair,
  encode,
  decode,
  type Target,
  type Status,
  type Notice,
} from "@xray/remote/protocol";
import { compareEvents } from "@xray/graph";
import type { XEvent } from "@xray/schema";
import { Monitor, s, Button, blue, muted } from "./views";

type Saved = { target: Target; secret: string };
const storage = "xray.phone.v1",
  native = Platform.OS !== "web";
const tabs = [
  "Live",
  "Graph",
  "Replay",
  "Changes",
  "Hardware",
  "Alerts",
  "Settings",
];
function localAddress(host: string) {
  const parts = host.split(".");
  if (
    parts.length !== 4 ||
    parts.some((p) => !/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255)
  )
    return false;
  const [a, b] = parts.map(Number);
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}
export default function App() {
  const [saved, save] = useState<Saved>(),
    [link, input] = useState(""),
    [scan, camera] = useState(false);
  const [permission, ask] = useCameraPermissions();
  const [message, info] = useState(""),
    [online, connected] = useState(false),
    [fp, compare] = useState("");
  const [tab, select] = useState("Live"),
    [events, update] = useState<XEvent[]>([]),
    [frozen, freeze] = useState<XEvent[]>([]);
  const [alerts, notify] = useState<Notice[]>([]),
    [status, setStatus] = useState<Status>();
  const current = useRef<RemoteClient | null>(null);
  function stop() {
    const c = current.current;
    current.current = null;
    c?.close();
    connected(false);
    compare("");
    info("");
    camera(false);
  }
  function connect(data: Saved, code?: string) {
    stop();
    if (!localAddress(data.target.host)) {
      info("Use the private IPv4 address of your desktop.");
      return;
    }
    const c = (current.current = new RemoteClient(
      keyPair.fromSecretKey(decode(data.secret, 32)),
    ));
    info("Connecting…");
    let pages: XEvent[] = [];
    let incoming: XEvent[] | undefined = [];
    c.onClose = () => {
      if (current.current === c) {
        stop();
        info("Disconnected. Check desktop approval and LAN access.");
      }
    };
    c.onMessage = (m) => {
      if (current.current !== c) return;
      switch (m.t) {
        case "hello":
          if (code && native)
            Secure.setItemAsync(storage, JSON.stringify(data), {
              keychainAccessible: Secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
            }).catch(() =>
              info("Could not save keys. This session is temporary."),
            );
          save(data);
          connected(true);
          compare("");
          info("");
          select("Live");
          c.send({ t: "subscribe" });
          c.send({ t: "snapshot_request", live: true });
          break;
        case "snapshot":
          pages.push(...m.events);
          if (!m.more) {
            update(
              [
                ...new Map(
                  [...pages, ...(incoming ?? [])].map((e) => [
                    e.source_event_id,
                    e,
                  ]),
                ).values(),
              ]
                .sort(compareEvents)
                .slice(-5000),
            );
            incoming = undefined;
            pages = [];
          }
          break;
        case "events":
          if (incoming) {
            incoming = incoming.concat(m.batch).slice(-5000);
            break;
          }
          update((old) =>
            [
              ...new Map(
                [...old, ...m.batch].map((e) => [e.source_event_id, e]),
              ).values(),
            ]
              .sort(compareEvents)
              .slice(-5000),
          );
          break;
        case "notification":
          notify((old) => [m, ...old].slice(0, 100));
          break;
        case "status":
          setStatus(m);
      }
    };
    const digits = c.connect(data.target, code, Platform.OS + " phone");
    if (code) {
      compare(digits);
      info("Compare these digits on your desktop before approving.");
    }
  }
  useEffect(() => {
    let active = true;
    if (native)
      Secure.getItemAsync(storage)
        .then((value) => {
          if (active && value && !current.current) {
            const restored: Saved = JSON.parse(value);
            save(restored);
            connect(restored);
          }
        })
        .catch(() => info("Unable to read saved pairing."));
    return () => {
      active = false;
      current.current?.close();
      current.current = null;
    };
  }, []);
  function pair(raw: string) {
    if (current.current) return;
    camera(false);
    try {
      const { host, port, pk, code } = parseOffer(raw);
      input("");
      connect(
        { target: { host, port, pk }, secret: encode(keyPair().secretKey) },
        code,
      );
    } catch {
      stop();
      info("Could not pair. Use a fresh X-RAY link.");
    }
  }
  async function forget() {
    stop();
    update([]);
    freeze([]);
    notify([]);
    setStatus(undefined);
    try {
      if (native) await Secure.deleteItemAsync(storage);
      save(undefined);
      select("Live");
    } catch {
      info("Key removal failed. Please retry.");
    }
  }
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#07080B" }}>
        <StatusBar barStyle="light-content" />
        <View style={{ padding: 20, gap: 18 }}>
          <View style={[s.row, { justifyContent: "space-between" }]}>
            <Text
              style={[
                s.mono,
                { color: blue, letterSpacing: 3, fontWeight: "700" },
              ]}
            >
              X-RAY / MOBILE
            </Text>
            <Text style={[s.mono, { color: online ? blue : muted }]}>
              ● {online ? "CONNECTED" : "OFFLINE"}
            </Text>
          </View>
          <Text style={s.title}>{saved ? tab : "Pair desktop"}</Text>
          {saved && (
            <View style={s.row}>
              {tabs.map((t) => (
                <Button
                  key={t}
                  active={t === tab}
                  label={t}
                  action={() => {
                    if (t === "Replay") freeze(events);
                    select(t);
                  }}
                />
              ))}
            </View>
          )}
        </View>
        <ScrollView
          key={tab}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingBottom: 48,
            gap: 12,
          }}
        >
          {!!message && <Text style={s.body}>{message}</Text>}
          {!saved ? (
            <View style={s.card}>
              {fp ? (
                <>
                  <Text style={[s.title, { letterSpacing: 6, color: blue }]}>
                    {fp}
                  </Text>
                  <Button label="Cancel" action={stop} />
                </>
              ) : (
                <>
                  <Text style={s.mono}>01 / LOCAL NETWORK</Text>
                  <Text style={s.body}>
                    No desktop paired. Enable Remote in X-RAY on the same Wi-Fi,
                    then scan its code or paste the pairing link.
                  </Text>
                  {scan && permission?.granted ? (
                    <>
                      <CameraView
                        style={{ height: 300 }}
                        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                        onBarcodeScanned={(e) => pair(e.data)}
                      />
                      <Button
                        label="Cancel scan"
                        action={() => camera(false)}
                      />
                    </>
                  ) : (
                    <>
                      <Button
                        active
                        label="Scan QR code"
                        action={async () => {
                          if (permission?.granted || (await ask()).granted)
                            camera(true);
                          else info("Allow camera access or paste the link.");
                        }}
                      />
                      <TextInput
                        accessibilityLabel="Pairing link"
                        autoCorrect={false}
                        autoCapitalize="none"
                        secureTextEntry
                        style={[s.card, s.body]}
                        placeholderTextColor={muted}
                        placeholder="xray://pair?…"
                        value={link}
                        onChangeText={input}
                      />
                      <Button
                        label="Pair with link"
                        action={() => pair(link)}
                      />
                    </>
                  )}
                  {!native && (
                    <Text style={s.mono}>
                      Web preview · keys last only for this session.
                    </Text>
                  )}
                </>
              )}
            </View>
          ) : (
            <>
              {!online && (
                <Button
                  active
                  label="Reconnect"
                  action={() => connect(saved)}
                />
              )}
              {tab === "Settings" ? (
                <View style={s.card}>
                  <Text style={s.mono}>
                    {saved.target.host} · {saved.target.port}
                  </Text>
                  <Text style={s.body}>
                    Read-only · Nothing leaves your LAN. The desktop decides
                    what is shared.
                  </Text>
                  <Text style={s.mono}>
                    Unpair removes local keys. Revoke this phone on the desktop
                    too.
                  </Text>
                  <Button label="Unpair" action={forget} />
                </View>
              ) : (
                <Monitor
                  tab={tab}
                  events={tab === "Replay" ? frozen : events}
                  alerts={alerts}
                  status={status}
                />
              )}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
