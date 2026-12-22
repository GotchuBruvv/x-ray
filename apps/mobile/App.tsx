import React, { useState, useRef, useEffect } from "react";
import {
  ActivityIndicator, AppState, Image, KeyboardAvoidingView, Linking,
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
import { Scanner, useScanner } from "./scanner";
import { BACK, BotForm, BotList, ChatView, IconButton, NotAllowed, type AskFn } from "./chat";
import { Home, People, Team, Channels, Report } from "./phone";
import { Planner } from "./planner";
import { BuildView, Limits } from "./build";
import { LiveMap } from "./map";
import { UsageStrip } from "./usage";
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
  applyChange,
  token,
  type Answer,
  type Chat,
  type PhoneBot,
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
/** The five at the bottom, and what More opens. */
const main = ["Home", "Bots", "Build", "Agents map", "More"] as const, others = ["Schedule", "New team", "Channels", "Accounts", "Usage", "Desktop", "Alerts", "Live", "Replay", "Changes", "Hardware", "Settings"] as const;
type Tab = (typeof main)[number] | (typeof others)[number];
const symbols: Record<Tab, [path: string, color: string, about: string]> = {
  Bots: ["M7 8h10v9H7zM12 8V4M9.5 12v1.5M14.5 12v1.5M4 11v3M20 11v3M9 17v3M15 17v3", "#FF7AA8", ""],
  Build: ["M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5L15 12l-3-3z", "#3DD6F5", ""],
  Home: ["M3 11L12 3l9 8v10h-6v-7H9v7H3z", "#5EE0A0", ""],
  Channels: ["M4 5h16v12H9l-5 4z", "#5EA0FF", "Group chats"],
  Accounts: ["M4 20a8 8 0 0 1 16 0M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0", "#FFB84D", "Connected apps and services"],
  "New team": ["M12 4v16M4 12h16", "#FF7AA8", "Make bots from one prompt"],
  "Agents map": ["M4 4h5v5H4zM15 15h5v5h-5zM15 4h5v5h-5zM9 6.5h6M6.5 9v8.5H15", "#B48CFF", ""],
  Schedule: ["M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", "#FF6B57", ""],
  More: ["M4 7h16M4 12h16M4 17h16", "#C9C9C5", ""],
  Usage: ["M4 20h16M7 20v-7M12 20V5M17 20v-10", "#5EE0A0", "What is left of your plans"],
  Desktop: ["M3 4h18v13H3zM12 17v4M7 21h10", "#5EA0FF", "Look at your computer's screen"],
  Alerts: ["M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 20h4", "#FFB84D", "What your computer reported"],
  Live: ["M2 12h5l3-8 4 16 3-8h5", "#3DD6F5", "Every step as it happens"],
  Replay: ["M4 10a8 8 0 1 1 1 7M4 4v6h6M12 8v5l3 2", "#B48CFF", "Go back in what you saw"],
  Changes: ["M3 7h18M17 3l4 4-4 4M21 17H3l4-4M3 17l4 4", "#5EE0A0", "Files that were changed"],
  Hardware: ["M5 5h14v14H5zM9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3", "#FF9F5A", "Processor and memory"],
  Settings: ["M3 7h6M13 7h8M3 17h10M17 17h4M9 5h4v4H9zM13 15h4v4h-4z", "#C9C9C5", "This phone and your computer"],
};
/** Safari keeps the page as high as before when the keyboard opens; this follows what is really visible. */
function useVisibleHeight() {
  const [h, set] = useState<number | undefined>(() => native ? undefined : globalThis.visualViewport?.height);
  useEffect(() => { const v = native ? null : globalThis.visualViewport; if (!v) return; const on = () => { set(v.height); if (v.scale === 1) window.scrollTo(0, 0); }; v.addEventListener("resize", on); return () => v.removeEventListener("resize", on); }, []);
  return h;
}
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
  const cameraAllowed = useScanner(), visible = useVisibleHeight();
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
  const [mayAsk, setMayAsk] = useState(false);
  const [bots, setBots] = useState<PhoneBot[] | null>(null), [chat, setChat] = useState<Chat | null>(null);
  /** which bot is open: its chat, its form, or the form for a new one */
  const [bot, openBot] = useState<{ id: string; form?: boolean } | null>(null);
  const waiting = useRef(new Map<string, { done: (a: Answer) => void; fail: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>());
  const forgetQuestions = () => { for (const w of waiting.current.values()) { clearTimeout(w.timer); w.fail(new Error("The connection was lost. Try again.")); } waiting.current.clear(); };
  const ask = useRef<AskFn>((question) => new Promise((done, fail) => {
    const id = token(), client = current.current;
    if (!client) return fail(new Error("Not connected to your computer."));
    const timer = setTimeout(() => { waiting.current.delete(id); fail(new Error("Your computer did not answer. Try again.")); }, question.what === "team" || question.what === "makeTeam" ? 180_000 : 45_000);
    waiting.current.set(id, { done, fail, timer });
    try { client.send({ t: "ask", id, ask: question }); } catch { clearTimeout(timer); waiting.current.delete(id); fail(new Error("Not connected to your computer.")); }
  })).current;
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
    setMayAsk(false);
    forgetQuestions();
    setAnswer("");
  };
  const [tab, select] = useState<Tab>("Home"),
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
          if (code) select("Build");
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
          setMayAsk(m.bots === true);
          if (m.bots !== true) { setBots(null); setChat(null); openBot(null); }
          setAnswer("");
          break;
        case "acted":
          if (typeof m.message === "string") setAnswer(m.message.slice(0, 160));
          break;
        case "builds":
          setBuilds(m);
          break;
        case "answer": {
          const w = waiting.current.get(m.id);
          if (!w) break;
          waiting.current.delete(m.id);
          clearTimeout(w.timer);
          if (m.ok) w.done(m.data ?? {}); else w.fail(new Error(m.message || "That did not work."));
          break;
        }
        case "bots":
          setBots(m.bots);
          break;
        case "chat":
          setChat((old) => old && applyChange(old, m.change));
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
      clearTimeout(again.current.timer);
      const client = current.current;
      current.current = null;
      client?.close();
    };
  }, []);

  function cameraFailed() {
    camera(false);
    setNotice({ tone: "warn", title: "CAMERA UNAVAILABLE", body: native ? "Allow the camera for X-RAY in the settings of your phone, or paste the pairing link below." : globalThis.isSecureContext ? "Allow the camera for this page: on iPhone, tap the page menu in the address bar, then Website Settings. Or paste the pairing link below." : "Browsers only open the camera on secure pages. Point your phone's own camera app at the code instead, or paste the pairing link below." });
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
      select("Home");
      setBots(null);
      setChat(null);
      openBot(null);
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

  useEffect(() => {
    if (!online || !mayAsk || !foreground) return;
    let on = true;
    ask({ what: "bots" }).then((a) => { if (on) setBots(a.bots ?? []); }).catch(() => { if (on) setBots((b) => b ?? []); });
    return () => { on = false; };
  }, [online, mayAsk, foreground]);
  const reading = bot && !bot.form ? bot.id : "";
  useEffect(() => {
    if (!reading) return setChat(null);
    setChat((c) => c?.bot === reading ? c : null);
    if (!online || !mayAsk || !foreground) return;
    let on = true;
    ask({ what: "chat", bot: reading }).then((a) => { if (on && a.chat) setChat(a.chat); }).catch((e) => { if (on) setNotice({ tone: "error", title: "The chat did not open", body: e instanceof Error ? e.message : undefined }); });
    return () => { on = false; void ask({ what: "leave" }).catch(() => {}); };
  }, [reading, online, mayAsk, foreground]);
  const paging = useRef(false);
  const older = async () => {
    const before = chat?.older;
    if (!chat || !before || paging.current) return;
    paging.current = true;
    let a: Chat | undefined;
    try { a = (await ask({ what: "chat", bot: chat.bot, before })).chat; } finally { paging.current = false; }
    if (a) setChat((c) => { if (c?.bot !== a.bot || c.older !== before) return c; /* it was opened again or emptied since */ const have = new Set(c.messages.map((m) => m.id)); return { ...c, older: a.older, messages: [...a.messages.filter((m) => !have.has(m.id)), ...c.messages] }; });
  };
  const go = (t: Tab) => { if (t === "Replay") freeze(events); if (t !== "Settings") setConfirmUnpair(false); setNotice((n) => n?.tone === "info" ? n : null); select(t); };
  const opened = bot && bots?.find((b) => b.id === bot.id), talking = !!saved && tab === "Bots" && !!opened && !bot?.form;
  const place = !saved ? "Pair desktop" : tab === "Bots" && bot?.form ? (opened ? opened.name : "New bot") : tab;
  const visit = (id: string) => { openBot({ id, form: !id }); go("Bots"); };
  const asks = bots?.filter((b) => b.asks).length ?? 0;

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
      <SafeAreaView style={[{ backgroundColor: bg }, visible ? { height: visible } : { flex: 1 }]}>
        <StatusBar barStyle="light-content" />
        <KeyboardAvoidingView style={{ flex: 1, minHeight: 0 }} enabled={Platform.OS === "ios"} behavior="padding">
        {talking && opened ? <ChatView key={opened.id} bot={opened} chat={chat?.bot === opened.id ? chat : null} online={online && mayAsk} ask={ask} onOlder={older} onBack={() => openBot(null)} onEdit={() => openBot({ id: opened.id, form: true })} /> : <>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 10, minHeight: 64, borderBottomWidth: 1, borderBottomColor: "rgba(242,242,238,0.08)" }}>
          {saved && ((others as readonly string[]).includes(tab) || (tab === "Bots" && bot?.form)) ? <View style={{ marginLeft: -12 }}><IconButton d={BACK} label="Back" onPress={() => tab === "Bots" ? openBot(opened ? { id: opened.id } : null) : go("More")} /></View> : <Logo size={22} />}
          <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { fontSize: 34, lineHeight: 40, flex: 1 }]}>{place}</Text>
          <Badge label={statusBadge.label} tone={statusBadge.tone} dot accessibilityLabel={`Connection status: ${statusBadge.label}`} />
        </View>
        {saved && tab !== "Usage" && <UsageStrip limits={builds?.limits} onPress={() => go("Usage")} />}
        <ScrollView
          key={saved ? tab + (bot?.form ? "form" : "") : "pair"}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 18,
            paddingTop: 14,
            paddingBottom: 48,
            gap: 12,
            width: "100%",
            maxWidth: tab === "Build" ? 1500 : 760,
            alignSelf: "center",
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
                  {scan ? (
                    <View style={{ gap: 10 }}>
                      <View style={{ overflow: "hidden", borderWidth: 1, borderColor: "rgba(242,242,238,0.14)" }}>
                        <Scanner onFail={cameraFailed} onCode={(text) => {
                          const now = Date.now();
                          if (now - lastScan.current < 1500) return;
                          lastScan.current = now;
                          pair(text);
                        }} />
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
                          if (await cameraAllowed()) { setNotice(null); camera(true); }
                          else cameraFailed();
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
                      End-to-end encrypted. You choose on your computer what this phone may do.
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
              ) : tab === "Bots" ? (!mayAsk && !busy && online ? <NotAllowed what="Using your bots" /> : bot?.form ? <BotForm ask={ask} bot={opened || undefined} onDone={(id, list) => { if (list) setBots(list); openBot(id ? { id } : null); }} />
                : <BotList bots={bots} online={online && mayAsk} onOpen={(id) => openBot({ id })} onNew={() => openBot({ id: "", form: true })} />
              ) : tab === "Build" ? <BuildView data={builds} online={online} mayStart={mayStart} allowed={allowed} mayAsk={mayAsk} answer={answer} ask={ask} events={events} send={(request, projects, choice) => {
                if (!mayStart || !current.current) return false;
                try {
                  current.current.send({ t: "build", id: token(), request, projects, ...choice });
                  setAnswer("Sent. Your computer starts it now...");
                  return true;
                } catch { setAnswer("Could not send. Reconnect and try again."); return false; }
              }} act={action => {
                if (!allowed || !current.current) return;
                try {
                  current.current.send(action);
                  setAnswer("Sent.");
                } catch { setAnswer("Could not send. Reconnect and try again."); }
              }} /> : tab === "Schedule" ? !online || busy ? null : <Planner key={String(online)} ask={ask} bots={bots} builds={builds} mayAsk={mayAsk} mayStart={mayStart} />
              : ["New team", "Accounts", "Channels"].includes(tab) && !mayAsk ? !online || busy ? null : <NotAllowed what={tab} />
              : tab === "Home" ? <Home mayAsk={mayAsk} bots={bots} open={visit} builds={builds} create={() => visit("")} team={() => go("New team")} build={() => go("Build")} />
              : tab === "New team" ? <Team ask={ask} done={list => { setBots(list); go("Channels"); }} />
              : tab === "Channels" ? <Channels ask={ask} />
              : tab === "Agents map" ? <View style={{ gap: 16 }}>{mayAsk && <People bots={bots} open={visit} />}<LiveMap events={events} online={online} bots={bots} /></View>
              : tab === "Usage" && !mayAsk ? <Limits data={builds} />
              : tab === "Usage" || tab === "Accounts" ? <Report key={tab} ask={ask} accounts={tab === "Accounts"} builds={builds} />
              : tab === "More" ? <View>{others.map((t) => <Pressable key={t} accessibilityRole="button" onPress={() => go(t)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 16, minHeight: 66, borderBottomWidth: 1, borderBottomColor: "rgba(242,242,238,0.08)", opacity: pressed ? 0.6 : 1 })}>
                <Svg accessible={false} width={24} height={24} viewBox="0 0 24 24"><Path d={symbols[t][0]} fill="none" stroke={symbols[t][1]} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /></Svg>
                <View style={{ flex: 1 }}><Text style={{ color: white, fontSize: 17 }}>{t}{t === "Alerts" && alerts.length ? ` (${alerts.length})` : ""}</Text><Text style={{ color: muted, fontSize: 13.5 }}>{symbols[t][2]}</Text></View></Pressable>)}</View>
              : tab === "Settings" ? (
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
        {saved && <View accessibilityRole="tablist" style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: "rgba(242,242,238,0.1)", backgroundColor: bg }}>{main.map((t) => { const on = t === tab || (t === "More" && (others as readonly string[]).includes(tab)); return (
          <Pressable key={t} accessibilityRole="tab" accessibilityLabel={t === "Bots" && asks ? `Bots, ${asks} ask you something` : t} accessibilityState={{ selected: on }} onPress={() => { if (t === "Bots" && on) openBot(null); go(t); }} style={{ flex: 1, minHeight: 58, alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: on ? "rgba(242,242,238,0.07)" : "transparent" }}>
            <Svg accessible={false} width={23} height={23} viewBox="0 0 24 24"><Path d={symbols[t][0]} fill="none" stroke={symbols[t][1]} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" opacity={on ? 1 : 0.75} /></Svg>
            <Text style={{ color: on ? white : muted, fontSize: 11.5 }}>{t}</Text>
            {t === "Bots" && asks > 0 && <View style={{ position: "absolute", top: 8, left: "58%", width: 9, height: 9, backgroundColor: "#FFB84D" }} />}
          </Pressable>); })}</View>}
        </>}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
