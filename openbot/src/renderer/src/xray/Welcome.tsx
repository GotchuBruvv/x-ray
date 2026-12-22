import { ProviderLogo, type ProviderLogoVariant } from "@openbot/brand";
import { Spinner } from "@openbot/ui";
import { BlockBot } from "@openbot/ui/block-bot";
import { For, Show } from "solid-js";

const TEXT = {
  title: "One team. All your AIs.",
  text: "Claude Code, Codex and Antigravity build your projects together. Bots do the rest. All of it runs on this computer, without an account.",
  apps: "Use my AI apps",
  appsMore: "With the plans you already pay for",
  free: "Start with free models",
  freeMore: "No subscription needed",
  loading: "Opening",
} as const;
const APPS: readonly ProviderLogoVariant[] = ["claude", "codex", "antigravity"];
const PARADE = [
  { shape: "losange", color: "#a855f7", expression: "neutre" },
  { shape: "cercle", color: "#e0785a", expression: "heureux" },
  { shape: "hexagone", color: "#3b82f6", expression: "attentif" },
  { shape: "poulpe", color: "#22c55e", expression: "surpris" },
  { shape: "squircle", color: "#f5b942", expression: "excite" },
  { shape: "fantome", color: "#e5e5e0", expression: "curieux" },
] as const;

/** The first page of X-RAY: what it is, and the one choice that has to be made. */
export function Welcome(props: { disabled: boolean; loading: boolean; reason: string; onApps: () => void; onFree: () => void }) {
  return (
    <section class="xray-welcome" aria-labelledby="onboarding-title">
      <div class="xray-parade" aria-hidden="true">
        <For each={PARADE}>
          {(bot, index) => (
            <span style={{ "--at": String(index()) }}>
              <BlockBot {...bot} busy phase={(index() * 0.37) % 1.4} />
            </span>
          )}
        </For>
      </div>
      <h1 id="onboarding-title">{TEXT.title}</h1>
      <p>{TEXT.text}</p>
      <div class="xray-welcome-choice">
        <button type="button" class="xray-welcome-main" disabled={props.disabled} onClick={() => props.onApps()}>
          <span class="xray-welcome-logos" aria-hidden="true">
            <For each={APPS}>{(app) => <ProviderLogo provider={app} />}</For>
          </span>
          <strong>{TEXT.apps}</strong>
          <span>{TEXT.appsMore}</span>
        </button>
        <button type="button" disabled={props.disabled || props.loading} onClick={() => props.onFree()}>
          <strong>{TEXT.free}</strong>
          <span>{TEXT.freeMore}</span>
          <Show when={props.loading}>
            <Spinner size="sm" label={TEXT.loading} />
          </Show>
        </button>
      </div>
      <Show when={props.reason}>{(reason) => <p role="status">{reason()}</p>}</Show>
    </section>
  );
}
