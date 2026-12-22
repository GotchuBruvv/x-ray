import React, { memo, useMemo, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import Svg, { G, Path, Rect, Text as Label } from "react-native-svg";
import { reduce } from "@xray/graph";
import type { PhoneBot } from "@xray/remote/protocol";
import type { XEvent } from "@xray/schema";
import { BotBody, type Look } from "./bot";
import { line, line2, muted, providerColor, s, surface2, white } from "./views";

const KIND: Record<string, [name: string, color: string]> = { file: ["Files", "#7CE0B0"], tool: ["Tools", "#FFB84D"], host: ["Internet", "#5EA0FF"], web: ["Pages", "#5EA0FF"], process: ["Programs", "#C08CFF"] };
const SHAPE_OF = ["cercle", "squircle", "hexagone", "losange", "triangle", "pentagone"];
const short = (t: string, n: number) => t.length > n ? t.slice(0, n - 1) + "…" : t;
const FRESH = 12_000, FONT = Platform.OS === "web" ? "system-ui, sans-serif" : undefined;

/** Who works on what, as it happens: the block bots on the left, what they touch on the right. */
export const LiveMap = memo(function LiveMap({ events, online, bots, most = 14 }: { bots?: PhoneBot[] | null; events: XEvent[]; online: boolean; /** how many rows at most */ most?: number }) {
  const [only, setOnly] = useState(""), [width, setWidth] = useState(340);
  const { agents, targets, edges, now } = useMemo(() => {
    const graph = reduce(events.slice(-1500)), nodes = [...graph.nodes.values()], links = [...graph.edges.values()];
    // The same program or page many times is one row, addresses without a name are one too, and files and tools say more than programs.
    const touched = new Set(links.map((e) => e.to)), rows = new Map<string, { type: string; label: string; lastAt: number }>(), rowOf = new Map<string, string>();
    for (const n of nodes) {
      if (!Object.hasOwn(KIND, n.type) || (only && n.type !== only && !(only === "host" && n.type === "web")) || !touched.has(n.id) || n.label === "conhost.exe") continue; // Windows opens that one for every terminal
      const label = n.type === "host" && /^[\[\d]/.test(n.label) ? "Internet, no name" : n.label, key = n.type === "file" ? n.id : n.type + label, had = rows.get(key);
      rowOf.set(n.id, key);
      if (!had || had.lastAt < n.lastAt) rows.set(key, { type: n.type, label, lastAt: n.lastAt });
    }
    const last = (n: { type: string; lastAt: number }) => n.lastAt - (n.type === "process" ? 3600_000 : 0);
    const targets = [...rows].map(([id, n]) => ({ id, ...n })).sort((a, b) => last(b) - last(a)).slice(0, most), shown = new Set(targets.map((n) => n.id));
    const paths = new Map<string, { id: string; from: string; to: string; lastAt: number; writes: boolean }>();
    for (const e of links) { const to = rowOf.get(e.to); if (!to || !shown.has(to)) continue; const id = e.from + ">" + to, had = paths.get(id), writes = /WRITE|MODIF|PRODUCE/.test(e.verb); paths.set(id, { id, from: e.from, to, lastAt: Math.max(e.lastAt, had?.lastAt ?? 0), writes: writes || !!had?.writes }); }
    const edges = [...paths.values()];
    const agents = nodes.filter((n) => !Object.hasOwn(KIND, n.type) && edges.some((e) => e.from === n.id)).sort((a, b) => b.lastAt - a.lastAt).slice(0, most < 10 ? 4 : 6);
    return { agents, targets, edges, now: Math.max(0, ...nodes.map((n) => n.lastAt)) };
  }, [events, only, most]);
  const row = 40, height = Math.max(most < 10 ? 180 : 230, targets.length * row + 16, agents.length * 80), y = (i: number, n: number) => (height * (i + 0.5)) / Math.max(1, n), right = Math.max(150, width * 0.47);
  return <View style={{ gap: 10 }} onLayout={(e) => setWidth(Math.max(260, Math.round(e.nativeEvent.layout.width)))}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{[["", "All"], ["file", "Files"], ["tool", "Tools"], ["host", "Internet"]].map(([id, name]) => <Pressable key={name} accessibilityRole="radio" accessibilityState={{ checked: only === id }} onPress={() => setOnly(id)} style={{ paddingHorizontal: 11, minHeight: 34, justifyContent: "center", borderWidth: 1, borderColor: only === id ? white : line2 }}><Text style={{ color: only === id ? white : muted, fontSize: 13 }}>{name}</Text></Pressable>)}</View>
    {!targets.length ? <Text style={[s.bodyMuted, { paddingVertical: 24 }]}>{online ? "Nothing here yet. The map fills as soon as an AI app or a bot works on your computer." : "Not connected to your computer."}</Text> :
      <View accessible accessibilityRole="image" accessibilityLabel={`${agents.map((a) => a.label).join(", ")} working on ${targets.slice(0, 5).map((t) => t.label).join(", ")}`}>
        <Svg width={width} height={height}>
          {edges.map((e) => { const a = agents.findIndex((n) => n.id === e.from), b = targets.findIndex((n) => n.id === e.to); if (a < 0 || b < 0) return null; const from = y(a, agents.length), to = y(b, targets.length), hot = now - e.lastAt < FRESH; return <Path key={e.id} d={`M58 ${from} C${right * 0.7} ${from} ${right * 0.6} ${to} ${right} ${to}`} fill="none" stroke={providerColor(agents[a].provider)} strokeWidth={hot ? 2.2 : 1.2} opacity={hot ? 0.95 : 0.35} strokeDasharray={e.writes ? undefined : "4 5"} />; })}
          {agents.map((n, i) => { const color = providerColor(n.provider), look: Look = bots?.find(b => "agent:bot:" + b.id === n.id)?.look ?? { shape: SHAPE_OF[i % SHAPE_OF.length], color, expression: "attentif", phase: (i * 0.37) % 1 }; return <G key={n.id} x={6} y={y(i, agents.length) - 28}><G scale={3}><BotBody look={look} busy={online && now - n.lastAt < FRESH} /></G><Label x={0} y={62} fontSize={12} fontFamily={FONT} fill={white}>{short(n.label, 14)}</Label></G>; })}
          {targets.map((n, i) => { const hot = now - n.lastAt < FRESH; return <G key={n.id} x={right} y={y(i, targets.length)}><Rect x={0} y={-15} width={Math.max(60, width - right - 1)} height={30} fill={hot ? surface2 : "#0B0B0B"} stroke={hot ? KIND[n.type][1] : line} /><Rect x={9} y={-4} width={8} height={8} fill={KIND[n.type][1]} /><Label x={25} y={4.5} fontSize={12.5} fontFamily={FONT} fill={hot ? white : "#C9C9C5"}>{short(n.label, Math.max(8, Math.floor((width - right - 34) / 7.2)))}</Label></G>; })}
        </Svg>
      </View>}
  </View>;
});
