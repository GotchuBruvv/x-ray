import React, { useMemo } from "react";
import {
  ActivityIndicator,
  Image,
  Text,
  View,
  Pressable,
  Platform,
  StyleSheet,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import type { XEvent } from "@xray/schema";
import type { Notice, Status } from "@xray/remote/protocol";

export const bg = "#050505",
  surface = "#0B0B0B",
  surface2 = "#131312",
  surface3 = "#20201E",
  line = "rgba(242,242,238,0.08)",
  line2 = "rgba(242,242,238,0.14)",
  white = "#F2F2EE",
  text2 = "#C9C9C5",
  muted = "#9B9B96",
  faint = "#7D7D78",
  claude = "#F5A35C",
  blue = "#3DD6F5",
  antigravity = "#9B7BFF",
  live = "#F2F2EE",
  warn = "#FFB84D",
  error = "#FF6B57",
  accent = "#F2F2EE";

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
export function ProviderLogo({ provider, size = 18 }: { provider: string | null; size?: number }) {
  const source = provider ? LOGO[provider] : undefined;
  return source ? (
    <Image source={source} style={{ width: size, height: size, borderRadius: 0 }} accessible={false} />
  ) : (
    <View style={{ width: 8, height: 8, backgroundColor: providerColor(provider) }} />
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

export const providerColor = (p: string | null) =>
  p && PROVIDER_COLOR[p] ? PROVIDER_COLOR[p] : muted;

export const monoFont = "GeistMono";
export const displayFont = "BigShoulders";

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
    gap: 8,
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
  },
  cardWarn: {
    borderColor: "rgba(255,184,77,0.45)",
    backgroundColor: "rgba(255,184,77,0.06)",
  },
  cardError: {
    borderColor: "rgba(255,107,87,0.45)",
    backgroundColor: "rgba(255,107,87,0.07)",
  },
  cardInfo: {
    borderColor: "rgba(242,242,238,0.35)",
    backgroundColor: "rgba(242,242,238,0.06)",
  },
  cardLive: {
    borderColor: "rgba(242,242,238,0.35)",
    backgroundColor: "rgba(242,242,238,0.06)",
  },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 44,
    backgroundColor: "#050505",
    borderWidth: 1,
    borderColor: line2,
    color: white,
    fontFamily: monoFont,
    fontSize: 16, // smaller text makes iPhones zoom in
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
    fontSize: 52,
    lineHeight: 52,
    fontFamily: displayFont,
    textTransform: "uppercase",
    color: white,
  },
  subtitle: {
    fontSize: 24,
    lineHeight: 26,
    fontFamily: displayFont,
    color: white,
  },
  button: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    minHeight: 38,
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
    backgroundColor: "rgba(255,107,87,0.08)",
    borderColor: "rgba(255,107,87,0.4)",
  },
  buttonGhost: {
    backgroundColor: "transparent",
    borderColor: "transparent",
  },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: 34,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "transparent",
  },
  tabActive: {
    backgroundColor: white,
    borderColor: white,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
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
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
    gap: 2,
  },
  statVal: {
    fontSize: 32,
    lineHeight: 34,
    color: white,
    fontFamily: displayFont,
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
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={white} accessible={false}>
      <Path d="M.75 .75h22.5v22.5H.75z" strokeWidth="1.5" />
      <Path d="M5.5 5.5l4 4M18.5 5.5l-4 4M5.5 18.5l4-4M18.5 18.5l-4-4" strokeWidth="2.5" />
      <Path d="M9.5 9.5h5v5h-5z" strokeWidth="1.5" />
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
      ? "rgba(242,242,238,0.4)"
      : tone === "warn"
        ? "rgba(255,184,77,0.45)"
        : tone === "error"
          ? "rgba(255,107,87,0.45)"
          : tone === "info"
            ? "rgba(242,242,238,0.4)"
            : tone === "pairing"
              ? "rgba(242,242,238,0.45)"
              : line2;
  const bgColor =
    tone === "warn"
      ? "rgba(255,184,77,0.08)"
      : tone === "error"
        ? "rgba(255,107,87,0.08)"
        : tone === "live"
          ? "rgba(242,242,238,0.08)"
          : tone === "pairing"
            ? "rgba(242,242,238,0.08)"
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
      aria-selected={active} aria-disabled={disabled}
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
          fontSize: 12,
          fontFamily: monoFont,
          letterSpacing: 0.8,
          textTransform: "uppercase",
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

export function Alerts({ events, alerts, status }: { events: XEvent[]; alerts: Notice[]; status?: Status }) {
  const hasDemoEvents = useMemo(() => events.some(isDemoEvent), [events]);
  const demoMode = isDemoCapture(status) || hasDemoEvents;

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
