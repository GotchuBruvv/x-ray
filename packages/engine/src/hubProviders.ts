import { AI_PROVIDERS, providersShownFirst, ENDPOINT_PRESETS } from "./openbot/providers.ts";
import type { ProviderRow, ProviderInput } from "./hubTypes.ts";
import { hubText, hubUrl } from "./mcpServers.ts";

const defaults: Record<string, { baseUrl: string; keyUrl: string }> = {
  openai: { baseUrl: "https://api.openai.com/v1", keyUrl: "https://platform.openai.com/api-keys" },
  anthropic: { baseUrl: "https://api.anthropic.com/v1", keyUrl: "https://console.anthropic.com/settings/keys" },
};
const { first, more } = providersShownFirst(AI_PROVIDERS);
export const providerRows = [...first, ...more].map((p): ProviderRow => {
  const preset = ENDPOINT_PRESETS[p.id], custom = p.id === "openai-compatible" || p.id === "litellm";
  return { id: p.id, name: p.name, summary: p.id === "cloudflare" ? "Enter your AI Gateway address and token." : p.keySummary,
    mark: p.mark, first: first.includes(p), needsKey: !custom, ownAddress: custom || p.id === "cloudflare",
    baseUrl: preset?.baseUrl ?? defaults[p.id]?.baseUrl ?? "", model: preset?.model ?? "", keyUrl: preset?.keyUrl ?? defaults[p.id]?.keyUrl ?? "",
    saved: false, checked: "unknown", builds: false };
});

export function providerSettings(input: ProviderInput, prior: ProviderRow) {
  const baseUrl = hubUrl(input.baseUrl === undefined ? prior.baseUrl : input.baseUrl), model = hubText(input.model === undefined ? prior.model : input.model, 200, true);
  if ((!prior.ownAddress && baseUrl !== prior.baseUrl) || (input.key !== undefined && typeof input.key !== "string")) throw new Error("Check the provider address and key.");
  if (!input.key && (baseUrl !== prior.baseUrl || !prior.saved) && prior.needsKey) throw new Error("Enter the provider key.");
  if (input.key && (!/^[\x21-\x7e]{1,4096}$/.test(input.key) || [baseUrl, model].some(s => s.includes(input.key!)))) throw new Error("Check the key and keep it out of the address and model.");
  return { ...prior, baseUrl, model, saved: true, builds: baseUrl === prior.baseUrl && prior.builds };
}

export async function checkProvider(row: ProviderRow, key: string): Promise<ProviderRow["checked"]> {
  const headers: Record<string, string> = {};
  if (row.id === "anthropic") Object.assign(headers, { "x-api-key": key, "anthropic-version": "2023-06-01" });
  else if (key) headers.Authorization = "Bearer " + key;
  try {
    const r = await fetch(hubUrl(row.baseUrl).replace(/\/+$/, "") + "/models", { headers, signal: AbortSignal.timeout(10000), redirect: "error" });
    await r.body?.cancel();
    return r.ok ? "ok" : [401, 403].includes(r.status) ? "refused" : "unknown";
  } catch { return "unknown"; }
}

const variables: Record<string, string> = { google: "GEMINI_API_KEY", bedrock: "AWS_BEARER_TOKEN_BEDROCK", cloudflare: "CLOUDFLARE_API_TOKEN", "openai-compatible": "OPENAI_API_KEY" };
export function providerEnv(row: ProviderRow, key: string): Record<string, string> {
  if (!row.builds || !row.saved) return {};
  const env: Record<string, string> = {};
  if (key) env[variables[row.id] ?? row.id.toUpperCase() + "_API_KEY"] = key;
  if (row.id === "openai") env.OPENAI_BASE_URL = row.baseUrl;
  if (row.id === "anthropic") env.ANTHROPIC_BASE_URL = new URL(row.baseUrl).origin;
  if (row.id === "openai-compatible") {
    env.OPENAI_BASE_URL = row.baseUrl;
    // Never pair an inherited OpenAI key with a custom destination.
    if (!key) env.OPENAI_API_KEY = "";
  }
  if (row.id === "litellm") env.LITELLM_BASE_URL = row.baseUrl;
  return env;
}
