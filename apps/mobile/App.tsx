import React, { useState, useRef, useEffect } from "react";
import {
  ActivityIndicator,
  Pressable,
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
import { useFonts } from "expo-font";
import { BigShoulders_300Light } from "@expo-google-fonts/big-shoulders/300Light";
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono/400Regular";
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
  "Live",
  "Graph",
  "Replay",
  "Changes",
  "Hardware",
  "Alerts",
  "Settings",
] as const;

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
      native ? "restoring" : "offline",
    ),
    [loadingSnapshot, setLoadingSnapshot] = useState(false),
    [fp, compare] = useState(""),
    [confirmUnpair, setConfirmUnpair] = useState(false);
  const [tab, select] = useState<(typeof tabs)[number]>("Live"),
    [events, update] = useState<XEvent[]>([]),
    [frozen, freeze] = useState<XEvent[]>([]);
  const [alerts, notify] = useState<Notice[]>([]),
    [status, setStatus] = useState<Status>();
  const current = useRef<RemoteClient | null>(null);
  const scanLock = useRef(false);

  const online = connState === "connected";
  const busy =
    connState === "restoring" ||
    connState === "connecting" ||
    connState === "awaiting_approval";

  function stop(nextState: ConnState = "offline") {
    const c = current.current;
    current.current = null;
    c?.close();
    setConnState(nextState);
    setLoadingSnapshot(false);
    compare("");
    setNotice(null);
    camera(false);
    scanLock.current = false;
  }

  function connect(data: Saved, code?: string) {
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
            body: `Reaching ${data.target.host}:${data.target.port} over your local network…`,
          },
    );
    let pages: XEvent[] = [];
    let incoming: XEvent[] | undefined = [];
    client.onClose = () => {
      if (current.current === client) {
        current.current = null;
        setConnState("offline");
        setLoadingSnapshot(false);
        compare("");
        camera(false);
        scanLock.current = false;
        setNotice({
          tone: "error",
          title: code ? "PAIRING DISCONNECTED" : "DISCONNECTED",
          body: code
            ? "Pairing was rejected, expired, or blocked on the LAN. Generate a new code on desktop."
            : "Connection closed. Verify X-RAY Desktop is running, this phone is still approved, and both devices share a network.",
        });
      }
    };
    client.onMessage = (m) => {
      if (current.current !== client) return;
      switch (m.t) {
        case "hello":
          if (code && native) {
            Secure.setItemAsync(storage, JSON.stringify(data), {
              keychainAccessible: Secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
            }).catch(() =>
              setNotice({
                tone: "warn",
                title: "TEMPORARY SESSION",
                body: "Could not save pairing keys in secure storage. You will need to pair again next time.",
              }),
            );
          }
          save(data);
          setDesktopName(m.device || "Desktop");
          setConnState("connected");
          setLoadingSnapshot(true);
          compare("");
          setConfirmUnpair(false);
          setNotice(null);
          select("Live");
          client.send({ t: "subscribe" });
          client.send({ t: "snapshot_request", live: true });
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
    if (native) {
      Secure.getItemAsync(storage)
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
      const { host, port, pk, code } = parseOffer(trimmed);
      input("");
      connect(
        { target: { host, port, pk }, secret: encode(keyPair().secretKey) },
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
      if (native) await Secure.deleteItemAsync(storage);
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
                MOBILE · READ-ONLY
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
                      s.tab,
                      active && s.tabActive,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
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
                  <Text style={s.kicker}>01 / LOCAL NETWORK PAIRING</Text>
                  <Text style={s.bodyMuted}>
                    No desktop paired yet. Enable Remote companion in X-RAY
                    Desktop on the same trusted Wi-Fi, then scan its QR code or
                    paste the pairing link.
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
                          style={{ height: 280 }}
                          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                          onBarcodeScanned={(e) => pair(e.data)}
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
                          if (permission?.granted || (await ask()).granted) {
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
                      End-to-end encrypted · Read-only · No cloud relay
                    </Text>
                    {!native && (
                      <Text style={[s.mono, { color: muted }]}>
                        Web preview · keys last only for this browser session.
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
              {tab === "Settings" ? (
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
                      Read-only companion. Nothing leaves your local network,
                      and this app cannot modify files or send commands. The
                      desktop decides what redacted metadata is shared.
                    </Text>
                    {!native && (
                      <Text style={[s.mono, { color: muted }]}>
                        Web preview · credentials are not persisted after reload.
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
