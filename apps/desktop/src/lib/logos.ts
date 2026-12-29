import type { CSSProperties } from "react";
import { iconUrl } from "./icons";

/** Names that a service has beside the one of its logo. */
const SAME: Record<string, string> = {
  "zai-coding-plan": "zai", zhipuai: "zai", "zhipuai-coding-plan": "zai", "moonshotai-cn": "moonshotai", "kimi-for-coding": "moonshotai", "minimax-cn": "minimax", "minimax-coding-plan": "minimax",
  "google-vertex": "google", "google-vertex-anthropic": "anthropic", "ollama": "ollama", gemini: "google",
};
const SERVICE: Record<string, string> = { deepinfra: "DeepInfra", commandcode: "Command Code", cerebras: "Cerebras", togetherai: "Together AI", "fireworks-ai": "Fireworks AI", "ollama-cloud": "Ollama Cloud", deepseek: "DeepSeek", openrouter: "OpenRouter", xai: "xAI Grok", google: "Google Gemini", moonshotai: "Moonshot Kimi", zai: "Z.AI", minimax: "MiniMax", mistral: "Mistral", groq: "Groq", "github-copilot": "GitHub Copilot", openai: "OpenAI", anthropic: "Anthropic", nvidia: "Nvidia", huggingface: "Hugging Face" };
/** How a service is written, for the short name that OpenCode uses. */
export const serviceName = (id: string) => Object.hasOwn(SERVICE, id) ? SERVICE[id]! : id.charAt(0).toUpperCase() + id.slice(1);
/** The logo of a service such as DeepInfra, or null when X-RAY has none. */
export function brandOf(service: string): string | null {
  const id = Object.hasOwn(SAME, service) ? SAME[service]! : service;
  return iconUrl(`brand/${id}`) ? id : null;
}
/** Whose logo stands beside a model: OpenCode's models carry the name of the service they come from. */
export function modelBrand(agent: string, model = ""): string {
  const at = model.indexOf("/");
  return (agent === "opencode" && at > 0 && brandOf(model.slice(0, at))) || agent;
}
/** For a select.logos, or the options and groups in it: the logo that is drawn before the text. */
export const logoStyle = (brand: string | null) => ({ "--logo": brand && iconUrl(`brand/${brand}`) ? `url("${iconUrl(`brand/${brand}`)}")` : "none" }) as CSSProperties;
