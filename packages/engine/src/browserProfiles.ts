import { providerRows } from "./hubProviders.ts";
import type { TokenService } from "./hubTypes.ts";

export function profileNames(state: string) {
  try {
    const cache = JSON.parse(state)?.profile?.info_cache;
    if (!cache || typeof cache !== "object" || Array.isArray(cache)) return [];
    const label = (s: unknown) => typeof s === "string" ? s.replace(/\p{C}/gu, "").slice(0, 128) : "";
    return Object.entries<any>(cache).filter(([dir]) => /^(Default|Profile \d{1,8})$/.test(dir))
      .map(([dir, row]) => ({ dir, name: label(row?.name) || dir, account: label(row?.user_name) }));
  } catch { return []; }
}

const shapes = new Map<string, RegExp>([
  ["github", /^(?:ghp_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{82})$/],
  ["supabase", /^sbp_[a-f0-9]{40}$/],
  ["vercel", /^vcp_[a-zA-Z0-9_-]{24,128}$/],
  ["openai", /^sk-(?:(?:proj|svcacct)-[a-zA-Z0-9_-]{40,250}|[a-zA-Z0-9]{48})$/],
  ["anthropic", /^sk-ant-api\d{2}-[a-zA-Z0-9_-]{40,200}$/],
  ["google", /^AIza[a-zA-Z0-9_-]{35}$/],
  ["xai", /^xai-[a-zA-Z0-9_-]{40,128}$/],
  ["openrouter", /^sk-or-v1-[a-f0-9]{64}$/],
  ["bedrock", /^ABSK[a-zA-Z0-9+/=_-]{40,2048}$/],
]);
export const matchesToken = (id: string, text: string) => shapes.get(id)?.test(text) === true;
export const tokenServices: TokenService[] = [
  { id: "github", name: "GitHub", url: "https://github.com/settings/personal-access-tokens/new" },
  { id: "vercel", name: "Vercel", url: "https://vercel.com/account/tokens" },
  { id: "supabase", name: "Supabase", url: "https://supabase.com/dashboard/account/tokens" },
  ...providerRows.filter(p => p.keyUrl && shapes.has(p.id)).map(p => ({ id: p.id, name: p.name, url: p.keyUrl })),
];
