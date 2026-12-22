import React, { memo } from "react";
import { Linking, ScrollView, Text, View, type TextStyle } from "react-native";
import { line2, monoFont, muted, surface2, white } from "./views";

const open = (url: string) => { if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => {}); };
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+)/g;
function Line({ text, style }: { text: string; style: TextStyle }) {
  return <Text selectable style={style}>{text.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part[0] === "`") return <Text key={i} style={{ fontFamily: monoFont, fontSize: 13.5, backgroundColor: "rgba(242,242,238,0.1)" }}>{part.slice(1, -1)}</Text>;
    if (part[0] === "*") return <Text key={i} style={{ fontWeight: "700", color: white }}>{part.slice(2, -2)}</Text>;
    const link = /^\[([^\]]+)\]\((.+)\)$/.exec(part), url = link?.[2] ?? part;
    return <Text key={i} accessibilityRole="link" onPress={() => open(url)} style={{ textDecorationLine: "underline", color: white }}>{link?.[1] ?? part}</Text>;
  })}</Text>;
}

/** What bots write most: headings, lists, code, bold, links. Anything else stays as it was written. */
export const Markdown = memo(function Markdown({ text, color = white }: { text: string; color?: string }) {
  const body: TextStyle = { color, fontSize: 15.5, lineHeight: 23 }, out: React.ReactNode[] = [], lines = text.split(/\r?\n/);
  let para: string[] = [];
  const flush = () => { if (para.length) out.push(<Line key={out.length} text={para.join("\n")} style={body} />); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], fence = /^\s*(```|~~~)/.exec(l), head = /^(#{1,4})\s+(.*)$/.exec(l), item = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/.exec(l);
    if (fence || (l.trim().startsWith("|") && lines[i + 1]?.trim().startsWith("|"))) {
      flush();
      const code: string[] = [];
      if (fence) while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
      else { for (; lines[i]?.trim().startsWith("|"); i++) if (!/^[\s|:-]+$/.test(lines[i])) code.push(lines[i].trim()); i--; }
      out.push(<ScrollView key={out.length} horizontal style={{ backgroundColor: surface2, borderWidth: 1, borderColor: line2 }} contentContainerStyle={{ padding: 11 }}><Text selectable style={{ fontFamily: monoFont, fontSize: 12.5, lineHeight: 18, color: white }}>{code.join("\n")}</Text></ScrollView>);
    } else if (head) { flush(); out.push(<Line key={out.length} text={head[2]} style={{ ...body, color: white, fontWeight: "700", fontSize: head[1].length < 3 ? 18 : 16 }} />); }
    else if (item) { flush(); out.push(<View key={out.length} style={{ flexDirection: "row", gap: 9, paddingLeft: Math.min(4, Math.floor(item[1].length / 2)) * 14 }}><Text style={{ ...body, color: muted, minWidth: 12 }}>{/\d/.test(item[2]) ? item[2] : "•"}</Text><View style={{ flex: 1 }}><Line text={item[3].replace(/^\[ \]\s/, "☐ ").replace(/^\[x\]\s/i, "☑ ")} style={body} /></View></View>); }
    else if (!l.trim()) flush();
    else para.push(l.replace(/^>\s?/, ""));
  }
  flush();
  return <View style={{ gap: 9 }}>{out}</View>;
});
