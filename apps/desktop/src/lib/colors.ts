import { hashString } from "@xray/schema";
import type { GNode } from "@xray/graph";

export const PROVIDER_COLOR: Record<string, string> = {
  "claude-code": "#F5A35C",
  codex: "#3DD6F5",
  antigravity: "#9B7BFF",
  "gemini-cli": "#5EA0FF",
  opencode: "#7CE0B0",
  cursor: "#E6E6E6",
  copilot: "#C08CFF",
  ollama: "#F2F2F2",
  lmstudio: "#B4A6FF",
};
export const UNATTRIBUTED = "#8A90A2";

function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h * 360, s * 100, l * 100];
}

/**
 * Accent for a session. The OS-observed actor keeps the provider's own colour; each reported session gets a nearby shade
 * derived from its id, so a session looks the same after a restart and in every recording. Two sessions can occasionally
 * share a shade, which is why the session id is always shown next to it.
 */
export function agentColor(id: string, provider: string | null): string {
  if (!provider || id === "unattributed") return UNATTRIBUTED;
  const base = PROVIDER_COLOR[provider] ?? "#C08CFF";
  if (!id.startsWith("agent:") || id.includes(":os:")) return base;
  const n = parseInt(hashString(id).slice(-6), 36) % 12;
  const [h, s, l] = hexToHsl(base);
  const dh = [-24, -12, 12, 24][n % 4], dl = [-9, 0, 9][Math.floor(n / 4)];
  return `hsl(${Math.round((h + dh + 360) % 360)} ${Math.round(s)}% ${Math.round(Math.max(35, Math.min(80, l + dl)))}%)`;
}

export function nodeColor(n: GNode): string {
  if (n.type === "agent") return agentColor(n.id, n.provider);
  if (n.type === "unattributed") return UNATTRIBUTED;
  if (n.status === "error") return "#FF5C7A";
  switch (n.type) {
    case "file": return "#C9CEDB";
    case "directory": return "#A9B0C2";
    case "process": return "#7AA2FF";
    case "tool": return "#9FB8FF";
    case "host": return "#4FE3C1";
    case "web": return "#4FE3C1";
    case "artifact": return "#FFD27A";
    case "repo": return "#FF9F7A";
    default: return "#C9CEDB";
  }
}

export function withAlpha(color: string, a: number): string {
  if (color.startsWith("#")) {
    const n = parseInt(color.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  if (color.startsWith("hsl(")) return color.replace(")", ` / ${a})`);
  return color;
}
