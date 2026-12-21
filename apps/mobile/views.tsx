import React, { useState, useMemo, useEffect } from "react";
import { Text, View, Pressable, Platform, StyleSheet } from "react-native";
import Svg, { Path, Text as Label, Circle, G } from "react-native-svg";
import Slider from "@react-native-community/slider";
import { reduce, buildLanes, ts } from "@xray/graph";
import type { XEvent } from "@xray/schema";
import type { Notice, Status } from "@xray/remote/protocol";

export const blue = "#3DD6F5",
  muted = "#8A90A2",
  white = "#E8EAF0";
const color = (p: string | null) =>
  p === "claude-code"
    ? "#F5A35C"
    : p === "codex"
      ? blue
      : p === "antigravity"
        ? "#9B7BFF"
        : muted;
export const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  card: {
    padding: 16,
    borderRadius: 15,
    gap: 9,
    backgroundColor: "#0D0F14",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  body: { color: white, fontSize: 15, lineHeight: 22 },
  mono: {
    color: muted,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 12,
    lineHeight: 18,
  },
  title: { fontSize: 32, fontWeight: "700", letterSpacing: -1, color: white },
  button: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: "#161922",
  },
});
export function Button({
  label,
  action,
  active = false,
}: {
  label: string;
  action: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={action}
      style={({ pressed }) => [
        s.button,
        active && { backgroundColor: blue },
        pressed && { opacity: 0.65 },
      ]}
    >
      <Text style={{ fontWeight: "600", color: active ? "#07080B" : white }}>
        {label}
      </Text>
    </Pressable>
  );
}
function Empty({ name }: { name: string }) {
  return <Text style={s.mono}>No {name} received yet.</Text>;
}
const time = (n: number) => new Date(n).toLocaleTimeString();
function Feed({ events }: { events: XEvent[] }) {
  return (
    <>
      {events
        .slice(-60)
        .reverse()
        .map((e) => (
          <View key={e.event_id} style={s.card}>
            <View style={s.row}>
              <Text style={[s.mono, { color: color(e.actor.provider) }]}>
                {e.actor.provider || "Unattributed"}
              </Text>
              <Text style={s.mono}>{time(ts(e))}</Text>
            </View>
            <Text style={s.body}>
              {e.kind} · {e.operation.status}
            </Text>
            {!!e.resource.display && (
              <Text style={s.mono}>{e.resource.display}</Text>
            )}
          </View>
        ))}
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
    duration = end - start;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () => seek((x) => Math.min(duration, x + speed * 200)),
      200,
    );
    return () => clearInterval(timer);
  }, [playing, speed, duration]);
  useEffect(() => {
    if (pos >= duration) play(false);
  }, [pos, duration]);
  const visible = events.filter((e) => ts(e) >= start && ts(e) <= start + pos);
  return (
    <>
      <View style={s.card}>
        <Text style={s.mono}>RANGE · ENDING AT {time(end)}</Text>
        <View style={s.row}>
          {[1, 5, 30, 60].map((n) => (
            <Button
              label={n + "m"}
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
          {time(start + pos)} · {visible.length} events
        </Text>
        <Slider
          accessibilityLabel="Replay time"
          minimumTrackTintColor={blue}
          thumbTintColor={blue}
          maximumValue={duration || 1}
          disabled={!duration}
          value={pos}
          onSlidingStart={() => play(false)}
          onValueChange={seek}
        />
        <View style={s.row}>
          <Button
            label={playing ? "Pause" : "Play"}
            active
            action={() => {
              if (pos >= duration) seek(0);
              play(!playing);
            }}
          />
          {[1, 5, 10, 20].map((n) => (
            <Button
              label={n + "×"}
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
}: {
  tab: string;
  events: XEvent[];
  alerts: Notice[];
  status?: Status;
}) {
  const graph = useMemo(
    () => (tab === "Graph" || tab === "Changes" ? reduce(events) : null),
    [events, tab],
  );
  if (tab === "Alerts")
    return alerts.length ? (
      <>
        {alerts.map((a, i) => (
          <View style={s.card} key={i}>
            <Text style={[s.mono, { color: blue }]}>
              {a.level.toUpperCase()}
            </Text>
            <Text style={s.body}>{a.title}</Text>
            <Text style={s.mono}>{a.body}</Text>
          </View>
        ))}
      </>
    ) : (
      <Empty name="alerts" />
    );
  if (tab === "Hardware") {
    const samples = [
      ...events
        .filter((e) => e.kind === "resource.sample")
        .map((e) => e.operation),
      ...(status?.samples ?? []),
    ]
      .slice(-40)
      .reverse();
    return (
      <>
        {status && (
          <Text style={s.mono}>
            {status.capture} · {status.collectors.join(", ")}
          </Text>
        )}
        {samples.length ? (
          samples.map((p, i) => (
            <View key={i} style={s.card}>
              <Text style={s.body}>
                CPU {p.cpu_pct?.toFixed(1) ?? "—"}% RAM{" "}
                {p.working_set == null
                  ? "—"
                  : (p.working_set / 1048576).toFixed(1)}{" "}
                MiB
              </Text>
              <View style={{ height: 4, backgroundColor: "#202530" }}>
                <View
                  style={{
                    backgroundColor: blue,
                    height: 4,
                    width: (Math.min(100, p.cpu_pct ?? 0) +
                      "%") as `${number}%`,
                  }}
                />
              </View>
            </View>
          ))
        ) : (
          <Empty name="samples" />
        )}
      </>
    );
  }
  if (!events.length) return <Empty name="events" />;
  if (tab === "Replay") return <Replay events={events} />;
  if (graph) {
    const nodes = [...graph.nodes.values()].sort((a, b) => b.lastAt - a.lastAt);
    if (tab === "Changes") {
      const files = nodes.filter((n) => n.type === "file" && n.meta.writes);
      return files.length ? (
        <>
          {files.slice(0, 100).map((f) => (
            <View style={s.card} key={f.id}>
              <Text style={s.body}>{f.label}</Text>
              <Text style={s.mono}>{f.sublabel}</Text>
              <Text style={[s.mono, { color: blue }]}>
                +{f.meta.lines_added ?? "—"} −{f.meta.lines_removed ?? "—"} ·{" "}
                {f.meta.writes} changes
              </Text>
            </View>
          ))}
        </>
      ) : (
        <Empty name="file changes" />
      );
    }
    const targets = nodes
      .filter((n) => ["tool", "file", "host"].includes(n.type))
      .slice(0, 24);
    if (!targets.length) return <Empty name="resources" />;
    const edges = [...graph.edges.values()].filter((e) =>
      targets.some((n) => n.id === e.to),
    );
    const agents = nodes
      .filter((n) => edges.some((e) => e.from === n.id))
      .slice(0, 24);
    const height = Math.max(180, Math.max(targets.length, agents.length) * 48);
    const y = (i: number, count: number) => (height * (i + 0.5)) / count;
    return (
      <View style={s.card}>
        <Text style={s.mono}>AGENTS → RECENT RESOURCES</Text>
        <Svg width="100%" height={height} viewBox={"0 0 320 " + height}>
          {edges.map((e) => {
            const a = agents.findIndex((n) => n.id === e.from);
            if (a < 0) return null;
            const from = y(a, agents.length),
              to = y(
                targets.findIndex((n) => n.id === e.to),
                targets.length,
              );
            return (
              <Path
                key={e.id}
                d={`M104 ${from} C143 ${from} 136 ${to} 174 ${to}`}
                fill="none"
                stroke={color(agents[a].provider)}
                opacity={0.55}
              />
            );
          })}
          {[agents, targets].map((list, k) =>
            list.map((n, i) => (
              <G key={n.id} y={y(i, list.length)}>
                <Circle
                  cx={k ? 174 : 104}
                  r={4}
                  fill={k ? white : color(n.provider)}
                />
                <Label
                  x={k ? 185 : 0}
                  fill={k ? white : color(n.provider)}
                  fontSize={12}
                >
                  {n.label.slice(0, k ? 19 : 14)}
                </Label>
                <Label x={k ? 185 : 0} y={14} fill={muted} fontSize={10}>
                  {k ? n.type : n.sessionId?.slice(0, 8)}
                </Label>
              </G>
            )),
          )}
        </Svg>
      </View>
    );
  }
  const start = ts(events[0]),
    span = Math.max(1, ts(events[events.length - 1]) - start);
  return (
    <>
      <View style={s.card}>
        <Text style={s.mono}>ACTIVITY / {events.length} EVENTS</Text>
        {buildLanes(events)
          .slice(0, 12)
          .map((l) => (
            <View key={l.id}>
              <Text style={[s.mono, { color: color(l.provider) }]}>
                {l.label} {l.segments.length}
              </Text>
              <View
                style={{
                  height: 14,
                  backgroundColor: "#181B24",
                  marginVertical: 5,
                }}
              >
                {[
                  ...new Set(
                    l.segments.map((p) =>
                      Math.round((99 * (p.start - start)) / span),
                    ),
                  ),
                ].map((x) => (
                  <View
                    key={x}
                    style={{
                      position: "absolute",
                      left: `${x}%`,
                      width: 3,
                      height: 14,
                      backgroundColor: color(l.provider),
                    }}
                  />
                ))}
              </View>
            </View>
          ))}
      </View>
      <Feed events={events} />
    </>
  );
}
