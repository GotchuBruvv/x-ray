// From OpenBot (https://github.com/CopilotKit/openbot), MIT License, Copyright (c) 2026 CopilotKit
import {
  type EndpointPreset,
  ENDPOINT_PRESETS as SHARED_PRESETS,
  shownFirst,
} from "./ai-providers.ts";
type AiConnectionProvider = string;
type AiConnectionLogin = string;

/**
 * The providers Settings offers for the AI connection, in the setup window's order and words: the
 * six it shows first, then the ones behind "Show more" (`providersShownFirst`).
 *
 * The same list as Desktop's setup window (`catalogue()` in desktop/src-tauri/src/provider.rs), so
 * a person sees the same rows in the app as at setup; ai-connection-providers.test.ts holds the two
 * in step. Kept here as well because a plain browser has no Desktop to ask.
 */
export type AiProvider = {
  id: AiConnectionProvider;
  name: string;
  summary: string;
  /**
   * What the row says where only keys and addresses are offered (a plain browser): the setup
   * window's summary names plans and sign-ins this page can't offer there.
   */
  keySummary: string;
  /** The ways in, in the order the setup window offers them. The first one a page can offer is its default. */
  logins: AiConnectionLogin[];
  /** The vendored mark's id (shared/marks), or null for the row that stands for every provider. */
  mark: string | null;
  /**
   * Its name where one word has to fit the room a mark would take (the model picker's providers
   * rail and row), for a provider named alone. `name` when absent.
   */
  shortName?: string;
};

export const AI_PROVIDERS: AiProvider[] = [
  {
    id: "openai",
    name: "OpenAI",
    summary: "Sign in with ChatGPT Plus, Pro, Team or Enterprise.",
    keySummary: "Use an OpenAI API key.",
    logins: ["plan", "api-key"],
    mark: "openai",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    summary: "Sign in with a Claude Pro, Max, Team or Enterprise plan.",
    keySummary: "Use an Anthropic API key.",
    logins: ["plan", "api-key"],
    mark: "anthropic",
  },
  {
    id: "google",
    name: "Google Gemini",
    summary: "Use a Google AI Studio key for the Gemini API.",
    keySummary: "Use a Google AI Studio key for the Gemini API.",
    // An API key only: a Google sign-in saved before reads `sign-in-retired` (GOOGLE_SIGN_IN_ENDED).
    logins: ["endpoint"],
    mark: null,
    shortName: "Gemini",
  },
  {
    id: "xai",
    name: "Grok",
    summary: "Use a Grok API key or sign in to your Grok account.",
    keySummary: "Use a Grok API key.",
    logins: ["endpoint", "oauth"],
    mark: null,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    summary: "Use an OpenRouter API key for models from many providers.",
    keySummary: "Use an OpenRouter API key for models from many providers.",
    logins: ["endpoint"],
    mark: "openrouter",
  },
  {
    id: "openai-compatible",
    name: "Any OpenAI-compatible endpoint",
    summary: "Azure, Bedrock, Mistral, DeepSeek, Ollama, vLLM or your own.",
    keySummary: "Azure, Bedrock, Mistral, DeepSeek, Ollama, vLLM or your own.",
    logins: ["endpoint"],
    mark: null,
  },
  {
    id: "litellm",
    name: "LiteLLM",
    summary: "Use your own LiteLLM proxy for models from many providers.",
    keySummary: "Use your own LiteLLM proxy for models from many providers.",
    logins: ["endpoint"],
    mark: "litellm",
  },
  {
    id: "trustedrouter",
    name: "TrustedRouter",
    summary: "Use a TrustedRouter API key for models from many providers.",
    keySummary: "Use a TrustedRouter API key for models from many providers.",
    logins: ["endpoint"],
    mark: "trustedrouter",
  },
  {
    id: "privatemode",
    name: "Privatemode AI",
    summary:
      "Use a Privatemode AI API key for models run in confidential computing.",
    keySummary:
      "Use a Privatemode AI API key for models run in confidential computing.",
    logins: ["endpoint"],
    mark: "privatemode",
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    summary:
      "Sign in with Cloudflare to use AI Gateway models on your credits.",
    // Never drawn: the row has no key or address to offer, so a plain browser does not list it.
    keySummary:
      "Sign in with Cloudflare to use AI Gateway models on your credits.",
    logins: ["oauth"],
    mark: "cloudflare",
  },
  {
    id: "bedrock",
    name: "Amazon Bedrock",
    summary: "Use an Amazon Bedrock API key for models in your AWS account.",
    keySummary: "Use an Amazon Bedrock API key for models in your AWS account.",
    logins: ["endpoint"],
    mark: null,
    shortName: "Bedrock",
  },
];

/**
 * The address, model and key page a named provider's endpoint row fills in, the same ones the
 * setup window fills (shared/ai-providers.ts). The person types only the key, except where the
 * address is their own (`ownAddress`: a LiteLLM proxy), where the row starts from the provider's
 * default address and asks for the address, the model and, if it needs one, the key.
 */
export const ENDPOINT_PRESETS = SHARED_PRESETS as Partial<
  Record<AiConnectionProvider, EndpointPreset>
>;

/** A named provider's preset whose address is the provider's own: the row asks for the key alone. */
export function fixedPreset(
  id: AiConnectionProvider | null | undefined,
): EndpointPreset | undefined {
  const preset = id ? ENDPOINT_PRESETS[id] : undefined;
  return preset && !preset.ownAddress ? preset : undefined;
}

/**
 * The rows a list shows before "Show more", in order, and the rest after it (shared/ai-providers.ts
 * `PROVIDERS_SHOWN_FIRST`).
 */
export function providersShownFirst<Row extends { id: string }>(
  rows: readonly Row[],
): { first: Row[]; more: Row[] } {
  return shownFirst(rows);
}

