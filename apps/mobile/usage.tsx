import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { Builds } from "@xray/remote/protocol";
import { error, muted, providerColor, ProviderLogo, white } from "./views";

type Limit = Builds["limits"][number];
const NAMES: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };
/** A second sign-in of an app comes as "claude-code:claude2". */
export const seat = (key: string) => { const [app = "", profile] = key.split(":"); return { app, profile, name: `${NAMES[app] ?? app}${profile ? ` ${profile}` : ""}` }; };
const length = (name: string) => /hour/i.test(name) ? 0 : /day/i.test(name) ? 1 : /week/i.test(name) ? 2 : 3;
/** What is left of a limit; one that started again since it was read is full. */
export const left = (l: Pick<Limit, "used" | "resetsAt">, now = Date.now()) => l.resetsAt > 0 && l.resetsAt < now ? 100 : Math.max(0, Math.min(100, Math.round(100 - l.used)));

/** The usage rings of the desktop's left bar: outside the shortest limit, inside the longest. */
export function UsageStrip({ limits, onPress }: { limits: Limit[] | undefined; onPress: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const by = new Map<string, Limit[]>();
  for (const l of limits ?? []) by.set(l.agent, [...(by.get(l.agent) ?? []), l]);
  if (!by.size) return null;
  const all = [...by].map(([agent, list]) => ({ agent, least: Math.min(...list.map((l) => left(l))), list: list.sort((a, b) => length(a.name) - length(b.name)).slice(0, 2) }));
  return <View style={{ borderBottomWidth: 1, borderBottomColor: "rgba(242,242,238,0.08)" }}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18, gap: 18 }}>
      {all.map(({ agent, list, least }) => <Pressable key={agent} accessibilityRole="button" onPress={onPress}
        accessibilityLabel={`${seat(agent).name}: ${list.map((l) => `${l.name}, ${left(l)}% left`).join("; ")}. Open usage`} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 }}>
        <View style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center" }}>
          <Svg width={34} height={34} viewBox="0 0 34 34" style={{ position: "absolute" }}>{list.map((l, i) => { const r = 15 - i * 4.5, round = 2 * Math.PI * r, have = left(l); return <React.Fragment key={l.name}>
            <Circle cx={17} cy={17} r={r} fill="none" stroke="rgba(242,242,238,0.14)" strokeWidth={2.25} />
            {have > 0 && <Circle cx={17} cy={17} r={r} fill="none" stroke={have <= 10 ? error : providerColor(seat(agent).app)} strokeWidth={2.25} strokeDasharray={[round * have / 100, round]} transform="rotate(-90 17 17)" />}
          </React.Fragment>; })}</Svg>
          <ProviderLogo provider={seat(agent).app} size={13} />
        </View>
        <Text style={{ color: least <= 10 ? error : least < 100 ? white : muted, fontSize: 14 }}>{seat(agent).profile ? `${seat(agent).profile} ` : ""}{least}%</Text>
      </Pressable>)}
    </ScrollView>
  </View>;
}
