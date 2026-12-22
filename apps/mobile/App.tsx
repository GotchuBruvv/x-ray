import React, { useState, useRef, useEffect } from "react";
import {
  ActivityIndicator, AppState, Image, Linking,
  Pressable,
  View,
  Text,
  ScrollView,
  TextInput,
  StatusBar,
  Platform,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Secure from "expo-secure-store";
import { useFonts } from "expo-font";

/** Where the pairing is kept: the phone's own key store in the app, this browser's storage in the web version. */
const keep = Platform.OS !== "web" ? {
  get: () => Secure.getItemAsync(storage), clear: () => Secure.deleteItemAsync(storage),
  set: (v: string) => Secure.setItemAsync(storage, v, { keychainAccessible: Secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
} : { get: async () => localStorage.getItem(storage), set: async (v: string) => localStorage.setItem(storage, v), clear: async () => localStorage.removeItem(storage) };
import { BigShoulders_300Light } from "@expo-google-fonts/big-shoulders/300Light";
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono/400Regular";
import {
  RemoteClient,
  agents,
  token,
  type Action,
  type BuildAgent,
  parseOffer,
  isRoom,
  keyPair,
  encode,
  decode,
  type Builds,
  type Target,
  type Status,
  type Notice,
} from "@xray/remote/protocol";
import { compareEvents } from "@xray/graph";
import type { XEvent } from "@xray/schema";
import {
  Monitor,
  Logo,
  monoFont,
  Badge,
  Banner,
  Button,
  s,
  bg,
  antigravity,
  muted,
  faint,
  white,
} from "./views";

type Saved = { target: Target; secret: string };
type ConnState =
  | "restoring"
  | "offline"
  | "connecting"
  | "awaiting_approval"
  | "connected"
  | "error";
type NoticeBanner = { tone: "info" | "warn" | "error"; title: string; body?: string };

const storage = "xray.phone.v1",
  native = Platform.OS !== "web";
const tabs = [
  "Manager",
  "Builds",
  "Live",
  "Desktop",
  "Graph",
  "Replay",
  "Changes",
  "Hardware",
  "Alerts",
  "Settings",
] as const;

const symbols = {
  Manager: "M11 2h2v5h7v2h-3v3h-2v3h2v5h-3v-2h-4v2H7v-5h2v-3H7V9H4V7h7z",
  Live: "M2 12h5l3-8 4 16 3-8h5",
  Desktop: "M3 4h18v13H3z M12 17v4m-5 0h10",
  Builds: "M5 6l6 6-6 6m8 0h7",
  Graph: "M4 4h5v5H4z M15 15h5v5h-5z M6 9v9h9",
  Replay: "M4 10a8 8 0 1 1 1 7M4 4v6h6m2-2v5l3 2",
  Changes: "M3 7h18m-4-4 4 4-4 4M21 17H3l4-4m-4 4 4 4",
  Hardware: "M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3",
  Alerts: "M5 17h14l-2-4V9a5 5 0 0 0-10 0v4z M10 20h4",
  Settings: "M3 7h6m4 0h8M3 17h10m4 0h4M9 5h4v4H9z M13 15h4v4h-4z",
};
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

function isValidSaved(value: unknown): value is Saved {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<Saved>;
  const t = v.target;
  return Boolean(
    t &&
      typeof t.host === "string" &&
      typeof t.port === "number" &&
      t.port > 0 &&
      t.port <= 65535 &&
      typeof t.pk === "string" &&
      (t.room === undefined || isRoom(t.room)) &&
      typeof v.secret === "string",
  );
}

export default function App() {
  // text falls back to the system font until these load
  useFonts({ BigShoulders: BigShoulders_300Light, GeistMono: GeistMono_400Regular });
  const [saved, save] = useState<Saved>(),
    [desktopName, setDesktopName] = useState(""),
    [link, input] = useState(""),
    [scan, camera] = useState(false);
  const [permission, ask] = useCameraPermissions();
  const [notice, setNotice] = useState<NoticeBanner | null>(null),
    [connState, setConnState] = useState<ConnState>(
      "restoring",
    ),
    [loadingSnapshot, setLoadingSnapshot] = useState(false),
    [fp, compare] = useState(""),
    [confirmUnpair, setConfirmUnpair] = useState(false);
  const [builds, setBuilds] = useState<Builds | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [mayStart, setMayStart] = useState(false);
  const [frame, setFrame] = useState("");
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [supportsView, setSupportsView] = useState(false);
  const watching = useRef(false);
  const [answer, setAnswer] = useState("");
  const resetBuilds = () => {
    setFrame("");
    setSupportsView(false);
    setBuilds(null);
    setAllowed(false);
    setMayStart(false);
    setAnswer("");
  };
  const [tab, select] = useState<(typeof tabs)[number]>("Manager"),
    [events, update] = useState<XEvent[]>([]),
    [frozen, freeze] = useState<XEvent[]>([]);
  const [alerts, notify] = useState<Notice[]>([]),
    [status, setStatus] = useState<Status>();
  const current = useRef<RemoteClient | null>(null);
  const scanLock = useRef(false), lastScan = useRef(0);
  const again = useRef<{ timer?: ReturnType<typeof setTimeout>; wait: number }>({ wait: 2000 });

  const online = connState === "connected";
  const busy =
    connState === "restoring" ||
    connState === "connecting" ||
    connState === "awaiting_approval";

  function stop(nextState: ConnState = "offline") {
    clearTimeout(again.current.timer);
    const c = current.current;
    current.current = null;
    c?.close();
    resetBuilds();
    setConnState(nextState);
    setLoadingSnapshot(false);
    compare("");
    setNotice(null);
    camera(false);
    scanLock.current = false;
  }

  // A secure page may only use the relay; the page that the computer hands out itself, only the local network.
  const ways = (data: Saved): ("local" | "relay")[] =>
    native ? (data.target.room ? ["local", "relay"] : ["local"]) : location.protocol === "https:" ? ["relay"] : ["local"];

  function connect(data: Saved, code?: string, way = 0) {
    clearTimeout(again.current.timer);
    const reach = ways(data)[way] ?? "local";
    if (reach === "relay" && !data.target.room) {
      stop("error");
      setNotice({ tone: "error", title: "AWAY FROM HOME IS OFF", body: "In X-RAY on your computer, open Phone, turn on Away from home, and pair again." });
      return;
    }
    stop("connecting");
    if (!localAddress(data.target.host)) {
      setConnState("error");
      setNotice({
        tone: "error",
        title: "INVALID ADDRESS",
        body: "Use the private IPv4 address of your desktop on the same LAN.",
      });
      return;
    }
    let client: RemoteClient;
    try {
      client = new RemoteClient(
        keyPair.fromSecretKey(decode(data.secret, 32)),
        undefined,
        reach,
      );
    } catch {
      setConnState("error");
      setNotice({
        tone: "error",
        title: "INVALID KEY MATERIAL",
        body: "Stored device key could not be decoded. Unpair and scan a fresh QR code.",
      });
      return;
    }
    current.current = client;
    setNotice(
      code
        ? null
        : {
            tone: "info",
            title: "CONNECTING",
            body: reach === "relay" ? "Reaching your computer over the internet…" : "Reaching your computer over this Wi-Fi…",
          },
    );
    let pages: XEvent[] = [];
    let incoming: XEvent[] | undefined = [];
    let heard = false;
    const next = way + 1 < ways(data).length;
    // Not at home: the local address then never answers, so do not wait for the phone to give up on it.
    const slow = next ? setTimeout(() => { if (!heard && current.current === client) client.close(); }, 3500) : undefined;
    client.onClose = () => {
      clearTimeout(slow);
      if (current.current === client) {
        current.current = null;
        if (!heard && next) return connect(data, code, way + 1);
        if (!code) {
          again.current.timer = setTimeout(() => { if (!current.current) connect(data); }, again.current.wait);
          again.current.wait = Math.min(again.current.wait * 2, 60_000);
        }
        resetBuilds();
        setConnState("offline");
        setLoadingSnapshot(false);
        compare("");
        camera(false);
        scanLock.current = false;
        setNotice({
          tone: "error",
          title: code ? "PAIRING DISCONNECTED" : "DISCONNECTED",
          body: code
            ? "Pairing was rejected or expired. Make a new code on your computer."
            : "Trying again by itself. X-RAY must be open on your computer, with Your phone turned on in Settings.",
        });
      }
    };
    client.onMessage = (m) => {
      if (current.current !== client) return;
      heard = true;
      again.current.wait = 2000;
      switch (m.t) {
        case "hello":
          if (code) {
            keep.set(JSON.stringify(data)).catch(() =>
              setNotice({
                tone: "warn",
                title: "TEMPORARY SESSION",
                body: "Could not save pairing keys in secure storage. You will need to pair again next time.",
              }),
            );
          }
          save(data);
          resetBuilds();
          setSupportsView(m.desktop === true);
          setDesktopName(m.device || "Desktop");
          setConnState("connected");
          setLoadingSnapshot(true);
          compare("");
          setConfirmUnpair(false);
          setNotice(null);
          if (code) select("Manager");
          client.send({ t: "subscribe" });
          client.send({ t: "snapshot_request", live: true });
          break;
        case "desktop":
          if (watching.current && typeof m.jpeg === "string" && m.jpeg.length <= 150000)
            setFrame(m.jpeg);
          break;
        case "control":
          setAllowed(m.allowed === true);
          setMayStart(m.start === true);
          setAnswer("");
          break;
        case "acted":
          if (typeof m.message === "string") setAnswer(m.message.slice(0, 160));
          break;
        case "builds":
          setBuilds(m);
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
            setLoadingSnapshot(false);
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
          break;
      }
    };
    try {
      const digits = client.connect(
        data.target,
        code,
        Platform.OS + " phone",
      );
      if (code) {
        compare(digits);
        setConnState("awaiting_approval");
        setNotice({
          tone: "warn",
          title: "WAITING FOR DESKTOP APPROVAL",
          body: "Confirm all six digits match your desktop screen before approving.",
        });
      }
    } catch {
      current.current = null;
      setConnState("error");
      setNotice({
        tone: "error",
        title: "CONNECTION FAILED",
        body: "Could not open the local WebSocket. Check the address, firewall, and desktop Remote setting.",
      });
    }
  }

  useEffect(() => {
    let active = true;
    // a link scanned with the phone's camera arrives behind the #; it is used once and taken out of the address
    const opened = !native && location.hash.startsWith("#xray://") ? location.hash.slice(1) : "";
    if (opened) { history.replaceState(null, "", location.pathname); setTimeout(() => active && pair(opened), 0); }
    else {
      keep.get()
        .then((value) => {
          if (!active || current.current) return;
          if (!value) {
            setConnState("offline");
            return;
          }
          const restored: unknown = JSON.parse(value);
          if (!isValidSaved(restored)) {
            setConnState("error");
            setNotice({
              tone: "error",
              title: "SAVED PAIRING INVALID",
              body: "Stored credentials could not be read. Pair again with a fresh QR code.",
            });
            return;
          }
          save(restored);
          connect(restored);
        })
        .catch(() => {
          if (!active) return;
          setConnState("error");
          setNotice({
            tone: "error",
            title: "STORAGE ERROR",
            body: "Unable to read saved pairing from secure storage.",
          });
        });
    }
    return () => {
      active = false;
      current.current?.close();
      current.current = null;
    };
  }, []);

  function cameraFailed() {
    camera(false);
    setNotice({ tone: "warn", title: "CAMERA UNAVAILABLE", body: "Allow camera access and use HTTPS in a browser, or paste the pairing link below." });
  }

  function pair(raw: string) {
    if (current.current || scanLock.current) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      setNotice({
        tone: "warn",
        title: "PASTE A PAIRING LINK",
        body: "Copy the xray://pair?… link shown in X-RAY Desktop or scan its QR code.",
      });
      return;
    }
    scanLock.current = true;
    camera(false);
    try {
      const { host, port, pk, code, room } = parseOffer(trimmed);
      input("");
      connect(
        { target: { host, port, pk, ...(room ? { room } : {}) }, secret: encode(keyPair().secretKey) },
        code,
      );
    } catch {
      stop("error");
      setNotice({
        tone: "error",
        title: "INVALID OR EXPIRED LINK",
        body: "Pairing links expire after two minutes. Generate a fresh QR code in X-RAY Desktop.",
      });
    } finally {
      scanLock.current = false;
    }
  }

  async function forget() {
    stop("offline");
    setConfirmUnpair(false);
    setDesktopName("");
    update([]);
    freeze([]);
    notify([]);
    setStatus(undefined);
    try {
      await keep.clear();
      save(undefined);
      select("Live");
    } catch {
      setConnState("error");
      setNotice({
        tone: "error",
        title: "KEY REMOVAL FAILED",
        body: "Could not remove saved keys from secure storage. Please retry.",
      });
    }
  }

  useEffect(() => {
    const sub = AppState.addEventListener("change", state => {
      setForeground(state === "active");
      if (state !== "active") setFrame("");
      else if (saved && !current.current && connState === "offline") connect(saved);
    });
    return () => sub.remove();
  }, [saved, connState]);

  useEffect(() => {
    const client = current.current;
    if (!client || !supportsView || !foreground || !online || tab !== "Desktop") return;
    try { client.send({ t: "watchDesktop", on: true }); } catch { return; }
    watching.current = true;
    return () => {
      watching.current = false;
      setFrame("");
      try { client.send({ t: "watchDesktop", on: false }); } catch { /* already offline */ }
    };
  }, [supportsView, foreground, online, tab]);

  const statusBadge: {
    label: string;
    tone: "live" | "warn" | "error" | "muted" | "pairing";
  } =
    connState === "connected"
      ? { label: "LIVE", tone: "live" }
      : connState === "awaiting_approval"
        ? { label: "PAIRING", tone: "pairing" }
        : connState === "connecting"
          ? { label: "CONNECTING", tone: "warn" }
          : connState === "restoring"
            ? { label: "LOADING", tone: "muted" }
            : connState === "error"
              ? { label: "ERROR", tone: "error" }
              : { label: "OFFLINE", tone: "muted" };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: bg }}>
        <StatusBar barStyle="light-content" />
        <View
          style={{
            paddingHorizontal: 18,
            paddingTop: 14,
            paddingBottom: 12,
            gap: 12,
            borderBottomWidth: 1,
            borderBottomColor: "rgba(242,242,238,0.08)",
          }}
        >
          <View style={s.rowBetween}>
            <View style={[s.row, { gap: 8 }]}>
              <Logo size={20} />
              <Text
                style={[
                  s.mono,
                  {
                    color: white,
                    letterSpacing: 2.2,
                    fontWeight: "700",
                    fontSize: 12,
                  },
                ]}
              >
                X-RAY
              </Text>
              <Text style={[s.mono, { color: faint, fontSize: 10 }]}>
                {mayStart ? "MAY START BUILDS" : allowed ? "BUILD CONTROL" : "READ-ONLY"}
              </Text>
            </View>
            <Badge
              label={statusBadge.label}
              tone={statusBadge.tone}
              dot
              accessibilityLabel={`Connection status: ${statusBadge.label}`}
            />
          </View>
          <Text accessibilityRole="header" style={s.title}>
            {saved ? tab : "Pair desktop"}
          </Text>
          {saved && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              accessibilityRole="tablist"
              contentContainerStyle={{ gap: 6, paddingVertical: 2 }}
            >
              {tabs.map((t) => {
                const active = t === tab;
                const badgeCount = t === "Alerts" ? alerts.length : 0;
                return (
                  <Pressable
                    key={t}
                    accessibilityRole="tab"
                    accessibilityLabel={
                      badgeCount ? `${t}, ${badgeCount} alerts` : t
                    }
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      if (t === "Replay") freeze(events);
                      if (t !== "Settings") setConfirmUnpair(false);
                      select(t);
                    }}
                    style={({ pressed }) => [
                      s.tab, { flexDirection: "row", alignItems: "center", gap: 6 },
                      active && s.tabActive,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Svg accessible={false} width={16} height={16} viewBox="0 0 24 24">
                      <Path d={symbols[t]} fill="none" stroke={active ? bg : muted} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
                    </Svg>
                    <Text
                      style={{
                        fontSize: 12,
                        fontFamily: monoFont,
                        letterSpacing: 0.8,
                        textTransform: "uppercase",
                        color: active ? bg : muted,
                      }}
                    >
                      {badgeCount ? `${t} (${badgeCount})` : t}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>
        <ScrollView
          key={saved ? tab : "pair"}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 18,
            paddingTop: 14,
            paddingBottom: 48,
            gap: 12,
          }}
        >
          {notice && (
            <Banner
              tone={notice.tone}
              title={notice.title}
              body={notice.body}
              busy={connState === "connecting" || connState === "awaiting_approval"}
              actionLabel={
                connState === "connecting" ? "Cancel" : "Dismiss"
              }
              onAction={() => {
                if (connState === "connecting") stop("offline");
                else setNotice(null);
              }}
            />
          )}

          {connState === "restoring" && !saved ? (
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel="Restoring saved pairing"
              style={[
                s.card,
                { alignItems: "center", paddingVertical: 32, gap: 10 },
              ]}
            >
              <ActivityIndicator color={muted} />
              <Text style={s.mono}>Checking saved desktop pairing…</Text>
            </View>
          ) : !saved ? (
            <View style={s.card}>
              {fp ? (
                <View style={{ alignItems: "center", gap: 14, paddingVertical: 8 }}>
                  <Text style={s.kicker}>02 / COMPARE VERIFICATION CODE</Text>
                  <Text
                    accessible
                    accessibilityRole="text"
                    accessibilityLiveRegion="polite"
                    accessibilityLabel={`Verification code ${fp.split("").join(" ")}`}
                    style={[
                      s.title,
                      {
                        fontSize: 38,
                        letterSpacing: 8,
                        color: white,
                        fontFamily: monoFont,
                      },
                    ]}
                  >
                    {fp}
                  </Text>
                  <Text style={[s.bodyMuted, { textAlign: "center" }]}>
                    Approve on X-RAY Desktop only if all six digits match. Reject
                    if anything differs.
                  </Text>
                  <Button
                    label="Cancel pairing"
                    danger
                    action={() => stop("offline")}
                  />
                </View>
              ) : (
                <>
                  <Text style={s.kicker}>CONNECT YOUR COMPUTER</Text>
                  <Text style={s.bodyMuted}>
                    Open Phone in X-RAY on your computer and choose Enable and pair a phone, or Pair a phone if already enabled. Scan the QR code or paste the link here. Compare the six digits before approving. This phone reconnects automatically.
                  </Text>
                  {scan && permission?.granted ? (
                    <View style={{ gap: 10 }}>
                      <View
                        style={{
                          overflow: "hidden",
                          borderWidth: 1,
                          borderColor: "rgba(242,242,238,0.14)",
                        }}
                      >
                        <CameraView
                          style={{ width: "100%", height: 280 }}
                          facing="back"
                          onMountError={cameraFailed}
                          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                          onBarcodeScanned={(e) => {
                            const now = Date.now();
                            if (now - lastScan.current < 1500) return;
                            lastScan.current = now;
                            pair(e.data);
                          }}
                        />
                      </View>
                      <Button
                        label="Cancel scan"
                        action={() => camera(false)}
                      />
                    </View>
                  ) : (
                    <>
                      <Button
                        active
                        label="Scan QR code"
                        accessibilityHint="Opens the camera to scan your desktop pairing QR code"
                        action={async () => {
                          if (Platform.OS === "web" && !globalThis.isSecureContext) return cameraFailed();
                          if (permission?.granted || (await ask().catch(() => null))?.granted) {
                            setNotice(null);
                            camera(true);
                          } else {
                            setNotice({
                              tone: "warn",
                              title: "CAMERA PERMISSION DENIED",
                              body: "Allow camera access in system settings or paste the pairing link below.",
                            });
                          }
                        }}
                      />
                      <Text style={[s.kicker, { marginTop: 4 }]}>
                        OR PASTE PAIRING LINK
                      </Text>
                      <TextInput
                        accessibilityLabel="Pairing link"
                        accessibilityHint="Paste an xray pair link copied from X-RAY Desktop"
                        autoCorrect={false}
                        autoCapitalize="none"
                        returnKeyType="go"
                        onSubmitEditing={() => pair(link)}
                        secureTextEntry
                        style={s.input}
                        placeholderTextColor={faint}
                        placeholder="xray://pair?…"
                        value={link}
                        onChangeText={input}
                      />
                      <Button
                        label="Pair with link"
                        disabled={!link.trim()}
                        action={() => pair(link)}
                      />
                    </>
                  )}
                  <View
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: "rgba(242,242,238,0.08)",
                      paddingTop: 10,
                      gap: 4,
                    }}
                  >
                    <Text style={s.mono}>
                      End-to-end encrypted · {allowed ? "Build control on" : "Read-only"}
                    </Text>
                    {!native && (
                      <Text style={[s.mono, { color: muted }]}>
                        Use a trusted browser. This device saves your pairing for automatic reconnect.
                      </Text>
                    )}
                  </View>
                </>
              )}
            </View>
          ) : (
            <>
              {!online && !busy && (
                <Button
                  active
                  label="Reconnect to desktop"
                  accessibilityHint="Attempts to resume the encrypted link to your paired desktop"
                  action={() => connect(saved)}
                />
              )}
              {tab === "Desktop" ? (
                <View style={[s.card, {gap: 14}]}>
                  <Text style={s.kicker}>{frame ? "LIVE DISPLAY" : "REMOTE DESKTOP"}</Text>
                  {frame ? <ScrollView horizontal maximumZoomScale={3}>
                    <Image accessibilityLabel="Shared desktop" resizeMode="contain" style={{width: 820, height: 480}} source={{uri: "data:image/jpeg;base64," + frame}} />
                  </ScrollView> : <Text style={s.bodyMuted}>On your computer, open Phone and choose Share screen next to this device. Leave this tab to stop sharing. Sessions last up to five minutes.</Text>}
                  <Text style={s.bodyMuted}>For keyboard and mouse access, set up Chrome Remote Desktop on the computer first. It uses its own sign-in and permission settings.</Text>
                  <Button label="Open Chrome Remote Desktop" action={() => {
                    void Linking.openURL("https://remotedesktop.google.com/access").catch(() => setNotice({tone:"error", title:"Open remotedesktop.google.com/access in your browser"}));
                  }} />
                </View>
              ) : tab === "Manager" ? <ManagerView data={builds} online={online} mayStart={mayStart} answer={answer} open={() => select("Builds")} send={(request, projects) => {
                if (!mayStart || !current.current) return false;
                try {
                  current.current.send({ t: "build", id: token(), request, projects });
                  setAnswer("Sent. Your computer chooses who builds and starts...");
                  return true;
                } catch { setAnswer("Could not send. Reconnect and try again."); return false; }
              }} /> : tab === "Builds" ? <BuildView data={builds} allowed={allowed} answer={answer} send={action => {
                if (!allowed || !current.current) return;
                try {
                  current.current.send(action);
                  setAnswer("Sent.");
                } catch { setAnswer("Could not send. Reconnect and try again."); }
              }} /> : tab === "Settings" ? (
                <>
                  <View style={s.card}>
                    <Text style={s.kicker}>PAIRED DESKTOP</Text>
                    <Text style={s.subtitle}>
                      {desktopName || "X-RAY Desktop"}
                    </Text>
                    <Text style={s.mono}>
                      {saved.target.host}:{saved.target.port}
                    </Text>
                    <Text style={[s.mono, { color: faint }]}>
                      KEY {saved.target.pk.slice(0, 12)}…
                    </Text>
                  </View>
                  <View style={s.statGrid}>
                    <View style={s.statBox}>
                      <Text style={s.statLabel}>Events</Text>
                      <Text style={s.statVal}>{events.length}</Text>
                    </View>
                    <View style={s.statBox}>
                      <Text style={s.statLabel}>Alerts</Text>
                      <Text style={s.statVal}>{alerts.length}</Text>
                    </View>
                    <View style={s.statBox}>
                      <Text style={s.statLabel}>Cap</Text>
                      <Text style={s.statVal}>5,000</Text>
                    </View>
                  </View>
                  <View style={s.card}>
                    <Text style={s.kicker}>PRIVACY & LIMITS</Text>
                    <Text style={s.bodyMuted}>
                      Your computer decides what to share and whether this
                      phone can control builds. You can change access under Phone.
                    </Text>
                    {!native && (
                      <Text style={[s.mono, { color: muted }]}>
                        This browser remembers your pairing. Unpair before sharing this device.
                      </Text>
                    )}
                  </View>
                  <View style={s.card}>
                    <Text style={s.kicker}>UNPAIR DEVICE</Text>
                    <Text style={s.mono}>
                      Unpairing deletes local keys on this device. Also revoke
                      this phone in X-RAY Desktop settings.
                    </Text>
                    {confirmUnpair ? (
                      <View style={s.row}>
                        <Button
                          label="Confirm unpair"
                          danger
                          action={forget}
                        />
                        <Button
                          label="Cancel"
                          ghost
                          action={() => setConfirmUnpair(false)}
                        />
                      </View>
                    ) : (
                      <Button
                        label="Unpair"
                        danger
                        action={() => setConfirmUnpair(true)}
                      />
                    )}
                  </View>
                </>
              ) : (
                <Monitor
                  tab={tab}
                  events={tab === "Replay" ? frozen : events}
                  alerts={alerts}
                  status={status}
                  loadingSnapshot={loadingSnapshot}
                  online={online}
                />
              )}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** One request from anywhere: the computer finds the projects and starts the builds. */
function ManagerView({ data, online, mayStart, answer, send, open }: { data: Builds | null; online: boolean; mayStart: boolean; answer: string; send: (request: string, projects: string[]) => boolean; open: () => void }) {
  const [text, setText] = useState(""), [picked, setPicked] = useState<string[]>([]);
  const projects = data?.projects ?? [], there = picked.filter((id) => projects.some((p) => p.id === id && !p.building)), lost = there.length < picked.length;
  const running = data?.builds.filter((b) => b.running) ?? [];
  const ready = online && mayStart && !lost && !!text.trim();
  return <>
    <View style={[s.card, { gap: 12 }]}>
      <Text accessibilityRole="header" style={s.subtitle}>What should be built?</Text>
      <TextInput value={text} onChangeText={setText} multiline maxLength={4000} accessibilityLabel="What should be built" placeholder="Add dark mode to the shop, and fix the sign-in of the blog" placeholderTextColor={faint}
        style={{ minHeight: 110, padding: 14, borderWidth: 1, borderColor: "rgba(242,242,238,0.26)", backgroundColor: bg, color: white, fontSize: 16, lineHeight: 23, textAlignVertical: "top" }} />
      {projects.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {projects.slice(0, 24).map((p) => { const on = there.includes(p.id); return (
          <Pressable key={p.id} accessibilityRole="checkbox" accessibilityLabel={p.name + (p.building ? ", building now" : "")} accessibilityState={{ checked: on, disabled: p.building }} disabled={p.building || (!on && there.length >= 6)}
            onPress={() => setPicked(on ? there.filter((x) => x !== p.id) : [...there, p.id])}
            style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 13, borderWidth: 1, borderColor: on ? white : "rgba(242,242,238,0.2)", backgroundColor: on ? white : "transparent", opacity: p.building ? 0.5 : 1 }}>
            <Text style={{ color: on ? bg : white, fontSize: 14 }}>{p.name}{p.building ? " · building" : ""}</Text>
          </Pressable>); })}
      </View>}
      {lost && <Button label="Go on without the project that is busy" action={() => setPicked(there)} />}
      <Text style={s.bodyMuted}>{lost ? "A project you chose is being built in now, or is gone." : !mayStart ? "On your computer, open Phone in X-RAY and turn on May start builds for this phone." : there.length ? "Only in the projects you chose." : "It chooses the projects itself, or tap them above."}</Text>
      <Button label={there.length > 1 ? `Start in ${there.length} projects` : "Start building"} disabled={!ready} action={() => { if (send(text.trim(), there)) { setText(""); setPicked([]); } }} />
      {!!answer && <Text accessibilityRole="alert" style={s.subtitle}>{answer}</Text>}
    </View>
    {running.map((b) => (
      <Pressable key={b.id} accessibilityRole="button" accessibilityLabel={`${b.project}, ${b.share}% done. Open builds`} onPress={open} style={s.card}>
        <View style={s.rowBetween}><Text style={s.subtitle}>{b.project}</Text><Text style={s.subtitle}>{b.share}%</Text></View>
        <View style={{ backgroundColor: "rgba(242,242,238,0.14)", height: 6 }}><View style={{ backgroundColor: white, height: 6, width: `${b.share}%` }} /></View>
        <Text numberOfLines={2} style={s.bodyMuted}>{b.asking ? "Asks you something on your computer." : b.now || "Starting"}</Text>
      </Pressable>
    ))}
  </>;
}

const when = (time: number) => new Date(time).toLocaleString();

const agentNames = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity" };
type SendAction = (action: Action) => void;

function BuildControls({ build, send }: { build: Builds["builds"][number]; send: SendAction }) {
  const [confirm, setConfirm] = useState<{ key: string; until: number } | null>(null);
  useEffect(() => {
    if (!confirm) return;
    const timer = setTimeout(() => setConfirm(null), Math.max(0, confirm.until - Date.now()));
    return () => clearTimeout(timer);
  }, [confirm]);
  const press = (what: "pause" | "resume" | "stop" | BuildAgent) => {
    if (what !== "pause" && what !== "resume" && (confirm?.key !== what || Date.now() >= confirm.until)) {
      setConfirm({ key: what, until: Date.now() + 5000 });
      return;
    }
    setConfirm(null);
    const base = { t: "act" as const, id: token(), build: build.id };
    send(what === "pause" || what === "resume" || what === "stop"
      ? { ...base, what } : { ...base, what: "handover", agent: what });
  };
  return <>
    <Button label={build.paused ? "Resume" : "Pause"} action={() => press(build.paused ? "resume" : "pause")} />
    <Button danger label={confirm?.key === "stop" ? "Tap again to stop" : "Stop"} action={() => press("stop")} />
    {agents.filter(a => build.helpers?.includes(a)).map(a => <Button key={a}
      label={(confirm?.key === a ? "Tap again to hand over to " : "Hand over to ") + agentNames[a]}
      action={() => press(a)} />)}
  </>;
}

function BuildView({ data, allowed, answer, send }: { data: Builds | null; allowed: boolean; answer: string; send: SendAction }) {
  if (!data) return <Text style={s.bodyMuted}>Build status is unavailable.</Text>;
  return <>
    {!allowed && <Text style={s.bodyMuted}>To control builds from here, allow it on the computer under Phone.</Text>}
    {allowed && !!answer && <Text accessibilityRole="alert" style={s.subtitle}>{answer}</Text>}
    {!data.builds.length && <Text style={s.bodyMuted}>No build is open.</Text>}
    {data.builds.map((b, index) => (
      <View key={b.id + "-" + index} style={s.card}>
        <Text accessibilityRole="header" style={s.subtitle}>{b.title} · {b.project}</Text>
        <Text style={s.kicker}>{b.paused ? "PAUSED" : b.running ? "RUNNING" : "STOPPED"}{b.auto ? " · ON ITS OWN" : ""}</Text>
        <Text style={[s.statVal, { fontSize: 42, lineHeight: 48 }]} accessibilityLabel={b.share + "% done"}>{b.share}%</Text>
        <View style={{ backgroundColor: faint, height: 6 }}>
          <View style={{ backgroundColor: white, height: 6, width: `${b.share}%` }} />
        </View>
        {b.asking && <Text accessibilityRole="alert" style={s.subtitle}>Asks you: answer on your computer.</Text>}
        {b.waitUntil !== null && <Text style={s.subtitle}>
          {b.waitUntil > 0 ? "Waits until " + when(b.waitUntil) : b.waitUntil === 0 ? "Waits until limits reset." : "Waiting to retry."}
        </Text>}
        <Text style={s.bodyMuted}>{b.now || (b.running ? "Starting" : "Stopped")}</Text>
        {allowed && b.running && <BuildControls build={b} send={send} />}
        {(["goals", "tasks"] as const).map(kind => (
          <View key={kind} style={{ gap: 8 }}>
            <Text accessibilityRole="header" style={s.kicker}>{kind.toUpperCase()}</Text>
            {!b[kind].length && <Text style={s.bodyMuted}>None yet</Text>}
            {b[kind].map((item, i) => (
              <Text key={i} style={s.bodyMuted}>
                <Text style={{ color: white }}>{({ todo: "To do", doing: "Working on it", done: "Done", blocked: "Stuck" })[item.state]} · </Text>
                {item.text}{item.who ? " · " + item.who : ""}
              </Text>
            ))}
          </View>
        ))}
      </View>
    ))}
    {!!data.limits.length && <View style={s.card}>
      <Text accessibilityRole="header" style={s.kicker}>LIMITS</Text>
      {data.limits.map((l, i) => (
        <Text key={i} style={s.bodyMuted}>{({ "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity" } as Record<string, string>)[l.agent] ?? l.agent} · {l.name} · {Math.round(l.used)}% used
          {l.resetsAt ? " · starts again " + when(l.resetsAt) : ""}
        </Text>
      ))}
    </View>}
  </>;
}
