import { agentNames } from "./build";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import type { Answer, Ask, Builds, PhoneBot } from "@xray/remote/protocol";
import { Bot } from "./bot";
import { Button, ProviderLogo, s, white, muted, line2 } from "./views";
import { Limits } from "./build";
import { say, type AskFn } from "./chat";

const NAMES: Record<string, string> = { ...agentNames, "gemini-cli": "Gemini CLI", ollama: "Ollama", github: "GitHub", vercel: "Vercel", supabase: "Supabase", cloudflare: "Cloudflare", hostinger: "Hostinger" };
export function useRequest(ask: AskFn, initial?: Ask) {
  const [data, setData] = useState<Answer>(), [error, fail] = useState(""), [busy, wait] = useState(false);
  const request = React.useRef(0);
  async function run(q: Ask, done?: (a: Answer) => void) {
    const id = ++request.current;
    wait(true); fail("");
    try { const a = await ask(q); if (id !== request.current) return; setData(a); done?.(a); }
    catch (e) { if (id === request.current) fail(say(e)); } finally { if (id === request.current) wait(false); }
  }
  useEffect(() => { if (initial) void run(initial); return () => { request.current++; }; }, []);
  const status = busy ? <ActivityIndicator color={white} /> : error ? <Text accessibilityRole="alert" style={{ color: "#FF806B" }}>{error}</Text> : null;
  return { data, busy, run, status };
}

export function Field({ label, value, set, max = 4000 }: { label: string; value: string; set: (v: string) => void; max?: number }) {
  return <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={muted} value={value} onChangeText={set} maxLength={max} multiline={max > 60}
    style={{ color: white, fontSize: 16, minHeight: max > 60 ? 94 : 46, padding: 12, borderColor: line2, borderWidth: 1 }} />;
}

type Props = { bots: PhoneBot[] | null; open: (id: string) => void };
export function People({ bots, open }: Props) {
  if (!bots) return <ActivityIndicator color={white} />;
  if (!bots.length) return <Text style={s.bodyMuted}>No bots here yet.</Text>;
  return <View style={s.row}>{bots.map(b => <Pressable key={b.id} accessibilityRole="button" onPress={() => open(b.id)}
    style={[s.card, { flexGrow: 1, flexBasis: 140, alignItems: "center", gap: 6 }]}>
    <View><Bot size={58} look={b.look} busy={b.busy} /><View style={{ position: "absolute", bottom: 0, right: -5 }}><ProviderLogo provider={b.provider} size={16} /></View></View>
    <Text style={s.body}>{b.name}</Text><Text style={s.bodyMuted}>{b.asks ? "Needs you" : b.busy ? b.doing || "Working" : "Ready"}</Text>
  </Pressable>)}</View>;
}

export function Home({ mayAsk, bots, open, builds, create, team, build }: Props & { mayAsk: boolean; builds: Builds | null; create: () => void; team: () => void; build: () => void }) {
  return <View style={{ gap: 16 }}>
    <View style={s.row}>{mayAsk && <><Button active label="New bot" action={create} /><Button label="New team" action={team} /></>}<Button label="New build" action={build} /></View>
    {[true, false].map(asks => {
      const people = mayAsk ? bots?.filter(b => asks ? b.asks : b.busy && !b.asks) : [];
      const jobs = builds?.builds.filter(b => asks ? b.asking : b.running && !b.asking);
      return <View key={String(asks)} style={{ gap: 10 }}>
        <Text style={s.subtitle}>{asks ? "Needs you" : "Running now"}</Text>
        {mayAsk && !bots ? <ActivityIndicator /> : !people?.length && !jobs?.length ? <Text style={s.bodyMuted}>{asks ? "Nothing needs your attention." : "Nothing running."}</Text> : null}
        {!!people?.length && <People bots={people} open={open} />}
        {jobs?.map(b => <Button key={b.id} label={b.project || b.title} action={build} />)}
      </View>;
    })}
    <Limits data={builds} />
  </View>;
}

export function Team({ ask, done }: { ask: AskFn; done: (bots: PhoneBot[]) => void }) {
  const [prompt, set] = useState("");
  const { data, busy, run, status } = useRequest(ask), team = data?.team;
  return <View style={{ gap: 14 }}>
    <Field label="What should the team do?" value={prompt} set={set} />
    <Button label="Suggest a team" disabled={busy || !prompt.trim()} action={() => run({ what: "team", prompt })} />
    {status}
    {team && <><Text style={s.subtitle}>{team.channel}</Text><Text style={s.body}>{team.instructions}</Text>
      {team.members.map((m, i) => <View key={i} style={s.card}><Text style={s.body}>{m.name} · {m.title}</Text><Text style={s.bodyMuted}>{m.description}</Text></View>)}
      <Button active disabled={busy} label="Create team and channel" action={() => run({ what: "makeTeam", draft: team.draft }, a => done(a.bots ?? []))} /></>}
  </View>;
}

export function Channels({ ask }: { ask: AskFn }) {
  const { data, busy, run, status } = useRequest(ask, { what: "channels" });
  const [room, choose] = useState<{ name: string; id: string }>(), [text, set] = useState("");
  return <View style={{ gap: 12 }}>{status}
    {!room ? <>
      {!data?.channels?.length && !busy && <Text style={s.bodyMuted}>No channels available.</Text>}
      {data?.channels?.map(c => <Button key={c.id} disabled={busy} label={c.name} action={() => run({ what: "channel", channel: c.id }, () => choose(c))} />)}
      <Button disabled={busy} label="Refresh" action={() => run({ what: "channels" })} /></> : <>
      <Text style={s.subtitle}>{room.name}</Text>
      <View style={s.row}><Button disabled={busy} label="All channels" action={() => run({ what: "channels" }, () => { choose(undefined); set(""); })} />
        <Button disabled={busy} label="Refresh" action={() => run({ what: "channel", channel: room.id })} /></View>
      {!data?.posts?.length && <Text style={s.bodyMuted}>No messages yet.</Text>}
      {data?.posts?.map((p, i) => <View key={i}><Text style={s.bodyMuted}>{p.name}</Text><Text selectable style={s.body}>{p.text}</Text></View>)}
      <Field label="Message" value={text} set={set} />
      <Button active label="Send" disabled={busy || !text.trim()} action={() => run({ what: "channel", channel: room.id, text }, () => set(""))} />
    </>}
  </View>;
}

export function Report({ ask, accounts, builds }: { ask: AskFn; accounts: boolean; builds: Builds | null }) {
  const [days, pick] = useState<1 | 7 | 30>(7);
  const { data, busy, run, status } = useRequest(ask, accounts ? { what: "accounts" } : { what: "usage", days });
  const total = data?.usage?.reduce((n, m) => n + m.input + m.output + m.cachedInput + m.cacheWrite, 0);
  return <View style={{ gap: 14 }}>
    {accounts ? <Button label="Refresh" disabled={busy} action={() => run({ what: "accounts" })} /> :
      <View style={s.row}>{([1, 7, 30] as const).map(d => <Button key={d} label={d === 1 ? "Today" : d + " days"} active={days === d} disabled={busy} action={() => run({ what: "usage", days: d }, () => pick(d))} />)}</View>}
    {status}
    {data && !data.accounts?.length && !data.usage?.length && <Text style={s.bodyMuted}>{accounts ? "No accounts found." : "No usage recorded."}</Text>}
    {data?.accounts?.map((a, i) => <View style={s.rowBetween} key={i}><Text style={[s.body, { flexShrink: 1 }]}>{NAMES[a.name] ?? a.name}</Text><Text style={s.bodyMuted}>{a.state}</Text></View>)}
    {total !== undefined && <Text style={s.subtitle}>{total.toLocaleString()} tokens</Text>}
    {days > 1 && !!data?.daily?.length && <View style={s.card}>
      <Text style={s.body}>Daily tokens from local logs</Text>
      {data.daily.map(d => <View key={d.day} style={s.rowBetween}><Text style={s.bodyMuted}>{d.day}</Text><Text style={s.body}>{d.tokens.toLocaleString()}</Text></View>)}
    </View>}
    {data?.usage?.map((m, i) => <View key={i} style={s.card}><Text style={s.body}>{m.provider} · {m.model}</Text>
      <Text style={s.bodyMuted}>{(m.input + m.output + m.cachedInput + m.cacheWrite).toLocaleString()} tokens / {m.requests} requests · {m.input} in · {m.output} out{"\n"}{m.cachedInput} cached · {m.cacheWrite} written{m.cost != null ? " · $" + m.cost.toFixed(2) : ""}</Text></View>)}
    {!accounts && <Limits data={builds} />}
  </View>;
}
