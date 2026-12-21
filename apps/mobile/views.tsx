import React, { useState, useMemo, useEffect } from "react";
import {
  ActivityIndicator,
  Image,
  Text,
  View,
  Pressable,
  Platform,
  StyleSheet,
} from "react-native";
import Svg, {
  Path,
  Text as Label,
  Circle,
  Image as SvgImage,
  G,
  Rect,
  Defs,
  LinearGradient,
  Stop,
} from "react-native-svg";
import Slider from "@react-native-community/slider";
import { reduce, buildLanes, ts } from "@xray/graph";
import type { XEvent } from "@xray/schema";
import type { Notice, Status } from "@xray/remote/protocol";

export const bg = "#07080B",
  surface = "#0D0F14",
  surface2 = "#12151C",
  surface3 = "#181C25",
  line = "rgba(255,255,255,0.08)",
  line2 = "rgba(255,255,255,0.14)",
  white = "#E8EAF0",
  text2 = "#B4B9C6",
  muted = "#8A90A2",
  faint = "#5B6173",
  claude = "#F5A35C",
  blue = "#3DD6F5",
  antigravity = "#9B7BFF",
  live = "#3DFFA8",
  warn = "#FFC857",
  error = "#FF5C7A",
  accent = "#7AA2FF";

const LOGO: Record<string, number> = {
  "claude-code": require("./assets/brand/claude-code.png"),
  codex: require("./assets/brand/codex.png"),
  antigravity: require("./assets/brand/antigravity.png"),
  "gemini-cli": require("./assets/brand/gemini-cli.png"),
  opencode: require("./assets/brand/opencode.png"),
  cursor: require("./assets/brand/cursor.png"),
  copilot: require("./assets/brand/copilot.png"),
  ollama: require("./assets/brand/ollama.png"),
  lmstudio: require("./assets/brand/lmstudio.png"),
};
/** The tool's own logo; a plain swatch when activity has no known tool. Decorative: the name is always beside it. */
function ProviderLogo({ provider, size = 18 }: { provider: string | null; size?: number }) {
  const source = provider ? LOGO[provider] : undefined;
  return source ? (
    <Image source={source} style={{ width: size, height: size, borderRadius: size / 4 }} accessible={false} />
  ) : (
    <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: providerColor(provider) }} />
  );
}

export const PROVIDER_COLOR: Record<string, string> = {
  "claude-code": claude,
  codex: blue,
  antigravity,
  "gemini-cli": "#5EA0FF",
  opencode: "#7CE0B0",
  cursor: "#E6E6E6",
  copilot: "#C08CFF",
  ollama: "#F2F2F2",
  lmstudio: "#B4A6FF",
};

const PROVIDER_LABEL: Record<string, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  antigravity: "Antigravity",
  "gemini-cli": "Gemini CLI",
  opencode: "OpenCode",
  cursor: "Cursor",
  copilot: "Copilot",
  ollama: "Ollama",
  lmstudio: "LM Studio",
};

export const providerColor = (p: string | null) =>
  p && PROVIDER_COLOR[p] ? PROVIDER_COLOR[p] : muted;

const providerLabel = (p: string | null) =>
  p && PROVIDER_LABEL[p] ? PROVIDER_LABEL[p] : p || "Unattributed";

const monoFont = Platform.OS === "ios" ? "Menlo" : "monospace";

export function isDemoEvent(e: XEvent): boolean {
  const src = (e.source ?? "").toLowerCase();
  return (
    e.evidence?.classification === "fixture" ||
    src === "demo" ||
    src === "fixture" ||
    src.includes("demo") ||
    src.includes("fixture")
  );
}

export function isDemoCapture(status?: Status): boolean {
  const cap = (status?.capture ?? "").toLowerCase();
  return (
    cap.includes("demo") || cap.includes("fixture") || cap.includes("sample")
  );
}

export const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  card: {
    padding: 15,
    borderRadius: 12,
    gap: 8,
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
  },
  cardWarn: {
    borderColor: "rgba(255,200,87,0.45)",
    backgroundColor: "rgba(255,200,87,0.06)",
  },
  cardError: {
    borderColor: "rgba(255,92,122,0.45)",
    backgroundColor: "rgba(255,92,122,0.07)",
  },
  cardInfo: {
    borderColor: "rgba(61,214,245,0.35)",
    backgroundColor: "rgba(61,214,245,0.06)",
  },
  cardLive: {
    borderColor: "rgba(61,255,168,0.35)",
    backgroundColor: "rgba(61,255,168,0.06)",
  },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: "#0A0C10",
    borderWidth: 1,
    borderColor: line2,
    color: white,
    fontFamily: monoFont,
    fontSize: 13,
  },
  body: { color: white, fontSize: 14, lineHeight: 20 },
  bodyMuted: { color: text2, fontSize: 13, lineHeight: 19 },
  mono: {
    color: muted,
    fontFamily: monoFont,
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  kicker: {
    color: faint,
    fontFamily: monoFont,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.2,
    fontWeight: "600",
    textTransform: "uppercase",
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.8,
    color: white,
  },
  subtitle: {
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: -0.2,
    color: white,
  },
  button: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    minHeight: 38,
    borderRadius: 9,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: surface2,
    borderWidth: 1,
    borderColor: line,
  },
  buttonActive: {
    backgroundColor: white,
    borderColor: white,
  },
  buttonDanger: {
    backgroundColor: "rgba(255,92,122,0.08)",
    borderColor: "rgba(255,92,122,0.4)",
  },
  buttonGhost: {
    backgroundColor: "transparent",
    borderColor: "transparent",
  },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: 34,
    borderRadius: 7,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "transparent",
  },
  tabActive: {
    backgroundColor: surface3,
    borderColor: line2,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: line2,
    backgroundColor: surface2,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statGrid: {
    flexDirection: "row",
    gap: 8,
  },
  statBox: {
    flex: 1,
    padding: 12,
    borderRadius: 10,
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
    gap: 2,
  },
  statVal: {
    fontSize: 18,
    fontWeight: "600",
    color: white,
    fontFamily: monoFont,
  },
  statLabel: {
    fontSize: 10,
    color: muted,
    fontFamily: monoFont,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
});

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Defs>
        <LinearGradient id="xg" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={accent} />
          <Stop offset="1" stopColor={antigravity} />
        </LinearGradient>
      </Defs>
      <Rect
        x="1.5"
        y="1.5"
        width="21"
        height="21"
        rx="6"
        fill="none"
        stroke="url(#xg)"
        strokeWidth="1.6"
      />
      <Path
        d="M7 7l10 10M17 7L7 17"
        stroke={white}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <Circle cx="12" cy="12" r="2.2" fill={live} />
    </Svg>
  );
}

export function Badge({
  label,
  tone = "muted",
  dot = false,
  accessibilityLabel,
}: {
  label: string;
  tone?: "muted" | "live" | "warn" | "error" | "info" | "pairing";
  dot?: boolean;
  accessibilityLabel?: string;
}) {
  const toneColor =
    tone === "live"
      ? live
      : tone === "warn"
        ? warn
        : tone === "error"
          ? error
          : tone === "info"
            ? blue
            : tone === "pairing"
              ? antigravity
              : muted;
  const borderColor =
    tone === "live"
      ? "rgba(61,255,168,0.4)"
      : tone === "warn"
        ? "rgba(255,200,87,0.45)"
        : tone === "error"
          ? "rgba(255,92,122,0.45)"
          : tone === "info"
            ? "rgba(61,214,245,0.4)"
            : tone === "pairing"
              ? "rgba(155,123,255,0.45)"
              : line2;
  const bgColor =
    tone === "warn"
      ? "rgba(255,200,87,0.08)"
      : tone === "error"
        ? "rgba(255,92,122,0.08)"
        : tone === "live"
          ? "rgba(61,255,168,0.08)"
          : tone === "pairing"
            ? "rgba(155,123,255,0.08)"
            : surface2;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel ?? label}
      style={[s.badge, { borderColor, backgroundColor: bgColor }]}
    >
      {dot && <View style={[s.dot, { backgroundColor: toneColor }]} />}
      <Text
        style={[
          s.mono,
          {
            color: toneColor,
            fontSize: 10,
            lineHeight: 14,
            fontWeight: "600",
            letterSpacing: 0.6,
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

export function Button({
  label,
  action,
  active = false,
  danger = false,
  ghost = false,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
}: {
  label: string;
  action: () => void;
  active?: boolean;
  danger?: boolean;
  ghost?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={action}
      style={({ pressed }) => [
        s.button,
        active && s.buttonActive,
        danger && s.buttonDanger,
        ghost && s.buttonGhost,
        disabled && { opacity: 0.45 },
        pressed && !disabled && { opacity: 0.72 },
      ]}
    >
      <Text
        style={{
          fontSize: 13,
          fontWeight: "600",
          color: active ? bg : danger ? error : ghost ? muted : white,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Banner({
  title,
  body,
  tone = "info",
  actionLabel,
  onAction,
  busy = false,
}: {
  title: string;
  body?: string;
  tone?: "info" | "warn" | "error" | "live";
  actionLabel?: string;
  onAction?: () => void;
  busy?: boolean;
}) {
  const toneStyle =
    tone === "warn"
      ? s.cardWarn
      : tone === "error"
        ? s.cardError
        : tone === "live"
          ? s.cardLive
          : s.cardInfo;
  const titleColor =
    tone === "warn"
      ? warn
      : tone === "error"
        ? error
        : tone === "live"
          ? live
          : blue;
  return (
    <View
      accessible
      accessibilityRole={tone === "error" ? "alert" : "text"}
      accessibilityLiveRegion={tone === "error" ? "assertive" : "polite"}
      style={[s.card, toneStyle, { padding: 12, gap: 6 }]}
    >
      <View style={s.rowBetween}>
        <View style={[s.row, { flex: 1 }]}>
          {busy && <ActivityIndicator size="small" color={titleColor} />}
          <Text
            style={[
              s.mono,
              {
                color: titleColor,
                fontWeight: "700",
                letterSpacing: 0.7,
                flexShrink: 1,
              },
            ]}
          >
            {title}
          </Text>
        </View>
        {actionLabel && onAction && (
          <Button
            label={actionLabel}
            action={onAction}
            ghost
            accessibilityLabel={actionLabel}
          />
        )}
      </View>
      {!!body && <Text style={s.bodyMuted}>{body}</Text>}
    </View>
  );
}

export function Empty({
  kicker,
  title,
  detail,
}: {
  kicker: string;
  title: string;
  detail: string;
}) {
  return (
    <View
      accessible
      accessibilityLabel={`${title}. ${detail}`}
      style={[s.card, { alignItems: "center", paddingVertical: 28, gap: 6 }]}
    >
      <Text style={s.kicker}>{kicker}</Text>
      <Text style={s.subtitle}>{title}</Text>
      <Text style={[s.bodyMuted, { textAlign: "center", maxWidth: 320 }]}>
        {detail}
      </Text>
    </View>
  );
}

function LoadingCard({ label }: { label: string }) {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      style={[
        s.card,
        { alignItems: "center", paddingVertical: 28, gap: 10 },
      ]}
    >
      <ActivityIndicator color={blue} />
      <Text style={s.mono}>{label}</Text>
    </View>
  );
}

const time = (n: number) =>
  Number.isFinite(n)
    ? new Date(n).toLocaleTimeString([], { hour12: false })
    : "—";

function Feed({ events }: { events: XEvent[] }) {
  if (!events.length) {
    return (
      <Empty
        kicker="FEED"
        title="No events at this position"
        detail="Move the replay slider forward or press Play to inspect events."
      />
    );
  }
  return (
    <>
      {events
        .slice(-60)
        .reverse()
        .map((e) => {
          const demo = isDemoEvent(e);
          const pColor = providerColor(e.actor.provider);
          const pName = providerLabel(e.actor.provider);
          const isErr = e.operation.status === "error";
          return (
            <View
              key={e.event_id}
              accessible
              accessibilityLabel={`${demo ? "Demo event. " : ""}${pName}, ${e.kind}, ${e.operation.status}${e.resource.display ? `, ${e.resource.display}` : ""}, at ${time(ts(e))}`}
              style={[s.card, demo && s.cardWarn, { gap: 5 }]}
            >
              <View style={s.rowBetween}>
                <View style={s.row}>
                  <ProviderLogo provider={e.actor.provider} />
                  <Text
                    style={[
                      s.mono,
                      { color: pColor, fontWeight: "600" },
                    ]}
                  >
                    {pName}
                  </Text>
                  {demo && <Badge label="DEMO" tone="warn" />}
                </View>
                <Text style={[s.mono, { color: faint }]}>{time(ts(e))}</Text>
              </View>
              <View style={s.rowBetween}>
                <Text style={[s.body, { flexShrink: 1 }]}>{e.kind}</Text>
                <Badge
                  label={e.operation.status.toUpperCase()}
                  tone={isErr ? "error" : "muted"}
                />
              </View>
              {!!e.resource.display && (
                <Text style={s.mono} numberOfLines={2}>
                  {e.resource.display}
                </Text>
              )}
              <Text style={[s.kicker, { fontSize: 9.5 }]}>
                {e.evidence.classification} · {e.evidence.confidence}
              </Text>
            </View>
          );
        })}
    </>
  );
}

function Replay({ events }: { events: XEvent[] }) {
  const [minutes, setMinutes] = useState(5),
    [speed, setSpeed] = useState(1),
    [playing, play] = useState(false);
  const [pos, seek] = useState(0);
  const end = ts(events[events.length - 1]),
    start = Math.max(end - minutes * 60000, ts(events[0])),
    duration = Math.max(0, end - start);

  useEffect(() => {
    seek((prev) => (prev > duration ? 0 : prev));
  }, [end, duration]);

  useEffect(() => {
    if (!playing) return;
    if (!duration) {
      play(false);
      return;
    }
    const timer = setInterval(
      () => seek((x) => Math.min(duration, x + speed * 200)),
      200,
    );
    return () => clearInterval(timer);
  }, [playing, speed, duration]);

  useEffect(() => {
    if (pos >= duration && playing) play(false);
  }, [pos, duration, playing]);

  const clampedPos = Math.min(pos, duration);
  const visible = events.filter(
    (e) => ts(e) >= start && ts(e) <= start + clampedPos,
  );
  return (
    <>
      <View style={s.card}>
        <View style={s.rowBetween}>
          <Text style={s.kicker}>FROZEN REPLAY · ENDING {time(end)}</Text>
          <Text style={[s.mono, { color: faint }]}>READ-ONLY</Text>
        </View>
        <View style={s.row}>
          {[1, 5, 30, 60].map((n) => (
            <Button
              label={n + "m"}
              accessibilityLabel={`Trailing ${n} minute window`}
              key={n}
              active={minutes === n}
              action={() => {
                setMinutes(n);
                seek(0);
                play(false);
              }}
            />
          ))}
        </View>
        <Text style={s.body}>
          {time(start + clampedPos)} · {visible.length} of {events.length} events
        </Text>
        <Slider
          accessibilityLabel="Replay timeline position"
          accessibilityValue={{
            min: 0,
            max: duration || 1,
            now: Math.round(clampedPos),
          }}
          minimumTrackTintColor={blue}
          maximumTrackTintColor={surface3}
          thumbTintColor={white}
          minimumValue={0}
          maximumValue={duration || 1}
          disabled={!duration}
          value={clampedPos}
          onSlidingStart={() => play(false)}
          onValueChange={seek}
        />
        <View style={s.row}>
          <Button
            label={playing ? "Pause" : "Play"}
            accessibilityLabel={playing ? "Pause replay" : "Play replay"}
            active
            disabled={!duration}
            action={() => {
              if (clampedPos >= duration) seek(0);
              play(!playing);
            }}
          />
          {[1, 5, 10, 20].map((n) => (
            <Button
              label={n + "×"}
              accessibilityLabel={`Playback speed ${n} times`}
              key={n}
              action={() => setSpeed(n)}
              active={n === speed}
            />
          ))}
        </View>
      </View>
      <Feed events={visible} />
    </>
  );
}

export function Monitor({
  tab,
  events,
  alerts,
  status,
  loadingSnapshot = false,
  online = false,
}: {
  tab: string;
  events: XEvent[];
  alerts: Notice[];
  status?: Status;
  loadingSnapshot?: boolean;
  online?: boolean;
}) {
  const hasDemoEvents = useMemo(() => events.some(isDemoEvent), [events]);
  const demoMode = isDemoCapture(status) || hasDemoEvents;

  const graph = useMemo(
    () => (tab === "Graph" || tab === "Changes" ? reduce(events) : null),
    [events, tab],
  );

  const demoBanner = demoMode ? (
    <Banner
      tone="warn"
      title="DEMO / FIXTURE DATA"
      body={
        isDemoCapture(status)
          ? "Desktop is reporting a demo or fixture capture. Events shown here are synthetic, not live system activity."
          : "One or more events in this view are marked as fixture or demo data and do not represent live OS or agent activity."
      }
    />
  ) : null;

  const offlineBanner =
    !online && events.length > 0 && tab !== "Alerts" ? (
      <Banner
        tone="info"
        title="OFFLINE SNAPSHOT"
        body="Showing the last events received before disconnecting. Reconnect to resume live updates."
      />
    ) : null;

  if (tab === "Alerts") {
    return (
      <>
        {demoBanner}
        {alerts.length ? (
          alerts.map((a, i) => {
            const lvl = a.level.toLowerCase();
            const tone =
              lvl === "error"
                ? "error"
                : lvl === "warning" || lvl === "warn"
                  ? "warn"
                  : "info";
            const accentColor =
              tone === "error" ? error : tone === "warn" ? warn : blue;
            return (
              <View
                key={`${a.level}-${a.title}-${i}`}
                accessible
                accessibilityLabel={`${a.level} alert: ${a.title}. ${a.body}`}
                style={[
                  s.card,
                  tone === "error"
                    ? s.cardError
                    : tone === "warn"
                      ? s.cardWarn
                      : undefined,
                ]}
              >
                <View style={s.rowBetween}>
                  <Badge label={a.level.toUpperCase()} tone={tone} />
                  <Text style={[s.kicker, { color: accentColor }]}>
                    DESKTOP NOTICE
                  </Text>
                </View>
                <Text style={s.body}>{a.title}</Text>
                <Text style={s.mono}>{a.body}</Text>
              </View>
            );
          })
        ) : (
          <Empty
            kicker="ALERTS"
            title="No alerts received"
            detail="Write overlaps and tool errors reported by your desktop will appear here. Up to 100 notices are retained in memory."
          />
        )}
      </>
    );
  }

  if (tab === "Hardware") {
    const samples = [
      ...events
        .filter((e) => e.kind === "resource.sample")
        .map((e) => e.operation),
      ...(status?.samples ?? []),
    ]
      .slice(-40)
      .reverse();
    const latest = samples[0];
    return (
      <>
        {demoBanner}
        {offlineBanner}
        {status && (
          <View style={s.card}>
            <Text style={s.kicker}>DESKTOP CAPTURE</Text>
            <View style={s.row}>
              <Badge
                label={status.capture.toUpperCase()}
                tone={
                  isDemoCapture(status)
                    ? "warn"
                    : status.capture === "live" || status.capture === "running"
                      ? "live"
                      : "muted"
                }
                dot
              />
              <Text style={s.mono}>
                {status.collectors.length
                  ? status.collectors.join(" · ")
                  : "No active collectors reported"}
              </Text>
            </View>
          </View>
        )}
        {samples.length ? (
          <>
            <View style={s.statGrid}>
              <View style={s.statBox}>
                <Text style={s.statLabel}>CPU</Text>
                <Text style={s.statVal}>
                  {latest?.cpu_pct != null && Number.isFinite(latest.cpu_pct)
                    ? `${latest.cpu_pct.toFixed(1)}%`
                    : "—"}
                </Text>
              </View>
              <View style={s.statBox}>
                <Text style={s.statLabel}>Memory</Text>
                <Text style={s.statVal}>
                  {latest?.working_set != null &&
                  Number.isFinite(latest.working_set)
                    ? `${(latest.working_set / 1048576).toFixed(0)} MiB`
                    : "—"}
                </Text>
              </View>
              <View style={s.statBox}>
                <Text style={s.statLabel}>Samples</Text>
                <Text style={s.statVal}>{samples.length}</Text>
              </View>
            </View>
            {samples.map((p, i) => {
              const rawCpu =
                p.cpu_pct != null && Number.isFinite(p.cpu_pct)
                  ? Math.max(0, Math.min(100, p.cpu_pct))
                  : 0;
              const barColor =
                rawCpu >= 90 ? error : rawCpu >= 70 ? warn : live;
              const cpuLabel =
                p.cpu_pct != null && Number.isFinite(p.cpu_pct)
                  ? `${p.cpu_pct.toFixed(1)}%`
                  : "—";
              const ramLabel =
                p.working_set != null && Number.isFinite(p.working_set)
                  ? `${(p.working_set / 1048576).toFixed(1)} MiB`
                  : "—";
              return (
                <View key={i} style={s.card}>
                  <View style={s.rowBetween}>
                    <Text style={s.body}>CPU {cpuLabel}</Text>
                    <Text style={s.mono}>RAM {ramLabel}</Text>
                  </View>
                  <View
                    accessibilityRole="progressbar"
                    accessibilityLabel={`CPU usage ${cpuLabel}`}
                    accessibilityValue={{
                      min: 0,
                      max: 100,
                      now: Math.round(rawCpu),
                    }}
                    style={{
                      height: 5,
                      borderRadius: 3,
                      backgroundColor: surface3,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: barColor,
                        height: 5,
                        borderRadius: 3,
                        width: `${rawCpu}%` as `${number}%`,
                      }}
                    />
                  </View>
                </View>
              );
            })}
          </>
        ) : loadingSnapshot ? (
          <LoadingCard label="Loading hardware samples…" />
        ) : (
          <Empty
            kicker="HARDWARE"
            title="No resource samples yet"
            detail="CPU and memory usage samples from your desktop will appear here while capture is running."
          />
        )}
      </>
    );
  }

  if (loadingSnapshot && !events.length) {
    return (
      <>
        {demoBanner}
        <LoadingCard label="Loading desktop snapshot…" />
      </>
    );
  }

  if (!events.length) {
    return (
      <>
        {demoBanner}
        <Empty
          kicker={tab.toUpperCase()}
          title="No events received yet"
          detail={
            online
              ? "Connected and waiting for your desktop to stream redacted activity. Start capture or load a recording on desktop."
              : "Reconnect to your desktop to load the latest snapshot and live stream."
          }
        />
      </>
    );
  }

  if (tab === "Replay") {
    return (
      <>
        {demoBanner}
        {offlineBanner}
        <Replay events={events} />
      </>
    );
  }

  if (graph) {
    const nodes = [...graph.nodes.values()].sort((a, b) => b.lastAt - a.lastAt);
    if (tab === "Changes") {
      const files = nodes.filter((n) => n.type === "file" && n.meta.writes);
      return (
        <>
          {demoBanner}
          {offlineBanner}
          {files.length ? (
            <>
              <View style={s.rowBetween}>
                <Text style={s.kicker}>
                  CHANGED FILES · {Math.min(files.length, 100)} OF {files.length}
                </Text>
                <Text style={[s.mono, { color: faint }]}>
                  — = line diff unavailable
                </Text>
              </View>
              {files.slice(0, 100).map((f) => (
                <View
                  key={f.id}
                  accessible
                  accessibilityLabel={`${f.label}, ${f.sublabel ?? ""}, ${f.meta.writes} changes`}
                  style={s.card}
                >
                  <Text style={s.body}>{f.label}</Text>
                  {!!f.sublabel && <Text style={s.mono}>{f.sublabel}</Text>}
                  <View style={s.row}>
                    <Text style={[s.mono, { color: live }]}>
                      +{f.meta.lines_added ?? "—"}
                    </Text>
                    <Text style={[s.mono, { color: error }]}>
                      −{f.meta.lines_removed ?? "—"}
                    </Text>
                    <Text style={s.mono}>
                      · {f.meta.writes}{" "}
                      {Number(f.meta.writes) === 1 ? "change" : "changes"}
                    </Text>
                  </View>
                </View>
              ))}
            </>
          ) : (
            <Empty
              kicker="CHANGES"
              title="No file changes recorded"
              detail="Files written or modified by agents in your authorized desktop folders will appear here."
            />
          )}
        </>
      );
    }

    const targets = nodes
      .filter((n) => ["tool", "file", "host"].includes(n.type))
      .slice(0, 24);
    if (!targets.length) {
      return (
        <>
          {demoBanner}
          {offlineBanner}
          <Empty
            kicker="GRAPH"
            title="No resource relationships yet"
            detail="File, tool, and network host relationships will appear as agents interact with resources."
          />
        </>
      );
    }
    const edges = [...graph.edges.values()].filter((e) =>
      targets.some((n) => n.id === e.to),
    );
    const agents = nodes
      .filter((n) => edges.some((e) => e.from === n.id))
      .slice(0, 24);
    const height = Math.max(180, Math.max(targets.length, agents.length) * 48);
    const y = (i: number, count: number) =>
      (height * (i + 0.5)) / Math.max(1, count);
    return (
      <>
        {demoBanner}
        {offlineBanner}
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Relationship graph with ${agents.length} agents connected to ${targets.length} recent resources`}
          style={s.card}
        >
          <View style={s.rowBetween}>
            <Text style={s.kicker}>AGENTS → RECENT RESOURCES</Text>
            <Text style={[s.mono, { color: faint }]}>
              {agents.length} · {targets.length}
            </Text>
          </View>
          <Svg width="100%" height={height} viewBox={"0 0 320 " + height}>
            {edges.map((e) => {
              const a = agents.findIndex((n) => n.id === e.from);
              const b = targets.findIndex((n) => n.id === e.to);
              if (a < 0 || b < 0) return null;
              const from = y(a, agents.length),
                to = y(b, targets.length);
              return (
                <Path
                  key={e.id}
                  d={`M104 ${from} C143 ${from} 136 ${to} 174 ${to}`}
                  fill="none"
                  stroke={providerColor(agents[a].provider)}
                  strokeWidth={1.5}
                  opacity={0.55}
                />
              );
            })}
            {[agents, targets].map((list, k) =>
              list.map((n, i) => (
                <G key={n.id} y={y(i, list.length)}>
                  {!k && n.provider && LOGO[n.provider] ? (
                    <SvgImage href={LOGO[n.provider]} x={95} y={-9} width={18} height={18} />
                  ) : (
                    <Circle cx={k ? 174 : 104} r={4} fill={k ? white : providerColor(n.provider)} />
                  )}
                  <Label
                    x={k ? 185 : 0}
                    fill={k ? white : providerColor(n.provider)}
                    fontSize={12}
                  >
                    {n.label.slice(0, k ? 19 : 14)}
                  </Label>
                  <Label x={k ? 185 : 0} y={14} fill={muted} fontSize={10}>
                    {k ? n.type : (n.sessionId?.slice(0, 8) ?? "")}
                  </Label>
                </G>
              )),
            )}
          </Svg>
          <View style={[s.row, { paddingTop: 4 }]}>
            {[
              ["Claude", claude],
              ["Codex", blue],
              ["Antigravity", antigravity],
              ["Unattributed", muted],
            ].map(([lbl, hex]) => (
              <View key={lbl} style={[s.row, { gap: 4 }]}>
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: hex,
                  }}
                />
                <Text style={[s.mono, { fontSize: 10 }]}>{lbl}</Text>
              </View>
            ))}
          </View>
        </View>
      </>
    );
  }

  const start = ts(events[0]),
    span = Math.max(1, ts(events[events.length - 1]) - start);
  const lanes = buildLanes(events).slice(0, 12);
  return (
    <>
      {demoBanner}
      {offlineBanner}
      <View style={s.card}>
        <View style={s.rowBetween}>
          <Text style={s.kicker}>ACTIVITY · {events.length} EVENTS</Text>
          {loadingSnapshot && <ActivityIndicator size="small" color={blue} />}
        </View>
        {lanes.map((l) => {
          const lColor = providerColor(l.provider);
          return (
            <View
              key={l.id}
              accessible
              accessibilityLabel={`${l.label}, ${l.segments.length} segments`}
            >
              <View style={s.rowBetween}>
                <View style={s.row}>
                  <ProviderLogo provider={l.provider} size={16} />
                  <Text style={[s.mono, { color: lColor, fontWeight: "600" }]}>{l.label}</Text>
                </View>
                <Text style={[s.mono, { color: faint }]}>
                  {l.segments.length}
                </Text>
              </View>
              <View
                style={{
                  height: 12,
                  borderRadius: 4,
                  backgroundColor: surface3,
                  marginVertical: 4,
                  overflow: "hidden",
                }}
              >
                {[
                  ...new Set(
                    l.segments.map((p) =>
                      Math.max(
                        0,
                        Math.min(99, Math.round((99 * (p.start - start)) / span)),
                      ),
                    ),
                  ),
                ].map((x) => (
                  <View
                    key={x}
                    style={{
                      position: "absolute",
                      left: `${x}%`,
                      width: 3,
                      height: 12,
                      backgroundColor: lColor,
                    }}
                  />
                ))}
              </View>
            </View>
          );
        })}
      </View>
      <View style={s.rowBetween}>
        <Text style={s.kicker}>RECENT EVENTS</Text>
        <Text style={[s.mono, { color: faint }]}>
          NEWEST {Math.min(events.length, 60)}
        </Text>
      </View>
      <Feed events={events} />
    </>
  );
}
