import type { AppLogoVariant } from "@openbot/brand";
import type { AgentModelId, AgentProviderId, AppSetupState, DesktopPlatform } from "@openbot/contracts/ipc";
import { Button, ErrorReference } from "@openbot/ui";
import { BlockBot } from "@openbot/ui/block-bot";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, createStore, createUniqueId, For, Match, Show, Switch, untrack } from "solid-js";
import { desktopAnalytics } from "../../analytics";
import { XrayEmbed } from "../../xray/XrayEmbed";
import { Welcome } from "../../xray/Welcome";
import { xrayAvailable } from "../../xray/xray-pages";
import { ComputerUseSetup } from "../computer-use/ComputerUseSetup";
import type { FirstRunServer } from "./FirstRunExistingServers";
import { FirstRunLaunch } from "./FirstRunLaunch";
import { FirstRunPlanStep } from "./FirstRunPlanStep";
import { firstRunTransition } from "./first-run-transition";
import { OnboardingComputerVisual } from "./OnboardingComputerVisual";
import { createOnboardingAvatarVariant, createOnboardingTeam, onboardingSessionSeed } from "./onboarding-avatars";
import type { OnboardingJourney } from "./onboarding-context";
import { onboardingPort } from "./onboarding-port";
import { FREE_PROVIDER } from "./onboarding-provider-rows";
import { createSetupProviders, type SetupProviderProps } from "./SetupProviderPicker";
import { createSetupNext } from "./setup-next";

export interface FirstRunFlowProps extends SetupProviderProps {
  state: AppSetupState;
  platform: DesktopPlatform;
  onSave: (provider: AgentProviderId, model: AgentModelId | null, journey: OnboardingJourney) => Promise<void>;
  onAnalyticsChoice: (enabled: boolean, chosen: boolean) => void;
  onProviderStepShown?: () => void;
  logoVariant?: AppLogoVariant;
  existingServers?: readonly FirstRunServer[];
  onOpenServer?: (serverId: string, provider: AgentProviderId) => Promise<boolean>;
}

const TEAM_SIZE = 7;
const STEP_NAMES = {
  choose: "Welcome",
  plan: "Your AI apps",
  computer: "This computer",
  install: "Install",
  build: "Build",
  accounts: "Agents",
  opendive: "OpenDive",
  phone: "Phone",
} as const satisfies Record<FirstRunStep, string>;

type FirstRunStep = "choose" | "plan" | "computer" | "install" | "build" | "accounts" | "opendive" | "phone";
function ownPage(step: FirstRunStep): "setup-install" | "setup-build" | "setup-accounts" | "setup-opendive" | "setup-phone" | undefined {
  if (step === "install" || step === "build" || step === "accounts" || step === "opendive" || step === "phone") return `setup-${step}`;
  return undefined;
}

type FirstRunPath = "free" | "plan" | null;

interface FirstRunState {
  step: FirstRunStep;
  path: FirstRunPath;
  saving: boolean;
  finishWhenReady: boolean;
  skipped: boolean;
  analytics: boolean;
  analyticsAsked: boolean;
  analyticsTouched: boolean;
}

export function FirstRunFlow(props: FirstRunFlowProps) {
  const { t, errorMessage } = useText();
  const [state, setState] = createStore<FirstRunState>({
    step: "choose",
    path: null,
    saving: false,
    finishWhenReady: false,
    skipped: false,
    analytics: false,
    analyticsAsked: false,
    analyticsTouched: false,
  });
  void onboardingPort()
    .getAnalyticsDefault()
    .then(({ enabled }) =>
      setState((current) => {
        if (current.analyticsTouched) return;
        current.analytics = enabled;
        current.analyticsAsked = !enabled;
      }),
    )
    .catch(() =>
      setState((current) => {
        current.analyticsAsked = true;
      }),
    );
  const [screenElement, setScreenElement] = createSignal<HTMLElement | undefined>();
  const providers = createSetupProviders(props, undefined, { includeFree: () => state.path !== "plan" });
  const next = createSetupNext(providers);
  const nextReasonId = createUniqueId();
  const computerAvatar = createOnboardingAvatarVariant(onboardingSessionSeed(), "computer");
  const team = createOnboardingTeam(onboardingSessionSeed(), TEAM_SIZE);
  let freeDownloadRequested = false;
  let freeStartRequested = false;

  const stepsFor = (path: FirstRunPath): FirstRunStep[] => {
    // X-RAY's own steps: each shows what a part does, and asks for the one thing that part needs. OpenDive exists for Windows only.
    const dive: FirstRunStep[] = props.platform === "win32" ? ["opendive"] : [];
    const own: FirstRunStep[] = xrayAvailable() ? ["install", "build", "accounts", ...dive, "phone"] : [];
    return path === "plan" ? ["choose", "plan", ...own] : ["choose", ...own];
  };
  const steps = () => stepsFor(state.path);
  const stepNumber = () => steps().indexOf(state.step) + 1;
  const lastStep = () => stepNumber() === steps().length;
  const option = (provider: AgentProviderId | null) =>
    providers.options().find((candidate) => candidate.id === provider);

  createEffect(
    () => state.step === "plan",
    (shown) => {
      if (shown) untrack(() => props.onProviderStepShown?.());
    },
  );

  createEffect(
    () => {
      const free = option(FREE_PROVIDER);
      return free?.state === "not-installed" && free.runtimeStatus?.phase === "not-downloaded";
    },
    (missing) => {
      if (!missing || freeDownloadRequested) return;
      freeDownloadRequested = true;
      untrack(() => void Promise.resolve(props.onDownloadProvider?.(FREE_PROVIDER)).catch(() => undefined));
    },
  );

  createEffect(
    () => {
      const free = state.path === "free" ? option(FREE_PROVIDER) : undefined;
      return Boolean(
        free &&
          !props.refreshingProviders &&
          (free.runtimeStatus?.phase ?? "ready") === "ready" &&
          free.state !== "available" &&
          free.connectionState !== "connecting",
      );
    },
    (startable) => {
      if (!startable || freeStartRequested) return;
      freeStartRequested = true;
      untrack(() => void providers.connectProvider(FREE_PROVIDER).then(stopWaitUnlessSent));
    },
  );

  createEffect(
    () => ({
      waiting: state.finishWhenReady,
      ready: providers.selectedProviderConnected(),
      failed:
        option(providers.selectedProvider())?.runtimeStatus?.phase === "download-error" ||
        option(providers.selectedProvider())?.state === "error",
    }),
    ({ waiting, ready, failed }) => {
      if (!waiting) return;
      if (ready) untrack(() => void finish());
      else if (failed)
        setState((current) => {
          current.finishWhenReady = false;
        });
    },
  );

  const shownStep = () => state.step;

  function trackStep(
    action: "viewed" | "next" | "back" | "skipped",
    path: FirstRunPath = state.path,
  ): void {
    desktopAnalytics.track("onboarding_step", { step: shownStep(), action, ...(path ? { path } : {}) });
  }
  createEffect(shownStep, () => untrack(() => trackStep("viewed")));

  function moveTo(step: FirstRunStep): void {
    providers.clearErrors();
    void firstRunTransition("step", () => {
      setState((current) => {
        current.step = step;
      });
    });
  }

  function startFree(): void {
    const fromPlan = state.step === "plan";
    if (!fromPlan) props.onAnalyticsChoice(state.analytics, state.analyticsTouched);
    trackStep(fromPlan ? "skipped" : "next", "free");
    providers.chooseProvider(FREE_PROVIDER);
    setState((current) => {
      current.path = "free";
      if (fromPlan) current.skipped = true;
    });
    retryFree();
    const following = stepsFor("free")[1];
    if (following) {
      moveTo(following);
      return;
    }
    if (state.step !== "choose") moveTo("choose");
    setState((current) => {
      current.finishWhenReady = true;
    });
  }

  function usePlan(): void {
    if (providers.selectedProvider() === FREE_PROVIDER && !providers.customSelected()) providers.clearChoice();
    props.onAnalyticsChoice(state.analytics, state.analyticsTouched);
    trackStep("next", "plan");
    setState((current) => {
      current.path = "plan";
    });
    moveTo("plan");
  }

  function nextStep(): void {
    const following = steps()[stepNumber()];
    if (following && state.step === "plan" && !providers.selectedProviderConnected()) {
      next.connectSelected();
      return;
    }
    trackStep("next");
    if (following) moveTo(following);
    else openWhenReady();
  }

  function openWhenReady(): void {
    if (providers.selectedProviderConnected()) {
      void finish();
      return;
    }
    if (state.path !== "free") {
      next.connectSelected();
      return;
    }
    retryFree();
    setState((current) => {
      current.finishWhenReady = true;
    });
  }

  function retryFree(): void {
    const free = option(FREE_PROVIDER);
    const phase = free?.runtimeStatus?.phase;
    if (phase === "not-downloaded" || phase === "download-error") {
      freeDownloadRequested = true;
      void providers.downloadProvider(FREE_PROVIDER).then(stopWaitUnlessSent);
      return;
    }
    if (free?.state === "error") {
      freeStartRequested = true;
      void providers.connectProvider(FREE_PROVIDER).then(stopWaitUnlessSent);
    }
  }

  function stopWaitUnlessSent(sent: boolean): void {
    if (sent) return;
    setState((current) => {
      current.finishWhenReady = false;
    });
  }

  function previousStep(): void {
    const previous = steps()[stepNumber() - 2];
    if (!previous) return;
    trackStep("back");
    if (previous === "choose")
      setState((current) => {
        current.path = null;
      });
    moveTo(previous);
  }

  async function finish(): Promise<void> {
    const provider = providers.selectedProvider();
    if (!provider || !providers.selectedProviderConnected() || state.saving) return;
    setState((current) => {
      current.saving = true;
      current.finishWhenReady = false;
    });
    providers.setError("");
    try {
      await props.onSave(provider, providers.customSelected() ? providers.customModel() : null, {
        ...(state.path ? { path: state.path } : {}),
        skipped: state.skipped,
      });
    } catch (cause) {
      providers.setError(errorMessage(cause, t("onboarding.error.finish")), cause);
      setState((current) => {
        current.saving = false;
      });
    }
  }

  const busy = () => state.saving || state.finishWhenReady;
  const [launchShown, setLaunchShown] = createSignal(false);
  createEffect(busy, (waiting) => {
    if (waiting === launchShown()) return;
    void firstRunTransition("open", () => {
      setLaunchShown(busy());
    });
  });
  const stepsShown = () => !launchShown();
  const freeStatus = () => (state.path === "free" ? option(FREE_PROVIDER)?.runtimeStatus : undefined);
  const logoVariant = () => props.logoVariant ?? "production";
  const freeDownloading = () => freeStatus()?.phase === "downloading";
  const freeProgress = () => freeStatus()?.progress ?? null;
  const mainLabel = () => {
    if (lastStep()) return t("onboarding.action.open");
    if (state.step === "plan" && !providers.selectedProviderConnected()) {
      const phase = option(providers.selectedProvider())?.runtimeStatus?.phase;
      return phase === "not-downloaded" || phase === "download-error"
        ? t("common.download")
        : t("onboarding.action.connect");
    }
    return t("onboarding.action.next");
  };
  const blockedReason = () => {
    if (state.step === "choose" ? state.path !== "free" || !lastStep() : state.path === "free" && !lastStep()) {
      return "";
    }
    return next.blockedReason();
  };

  return (
    <main
      class="onboarding-screen first-run-screen"
      data-step={state.step}
      ref={(element) => setScreenElement(element)}
    >
      <Show
        when={stepsShown()}
        fallback={
          <FirstRunLaunch
            team={team}
            variant={logoVariant()}
            downloading={freeDownloading()}
            progress={freeProgress()}
          />
        }
      >
        <div class="onboarding-shell">
          <Show when={state.step !== "choose"}>
            <nav
              class="xray-steps"
              aria-label={t("onboarding.progress", { step: stepNumber(), total: steps().length })}
            >
              <ol>
                <For each={steps().slice(1)}>
                  {(item, index) => (
                    <li
                      aria-current={index() + 2 === stepNumber() ? "step" : undefined}
                      data-done={index() + 2 < stepNumber() ? "" : undefined}
                    >
                      <Show when={index() + 2 === stepNumber()} fallback={<i aria-hidden="true" />}>
                        <BlockBot shape="cercle" color="#e0785a" expression="attentif" busy />
                      </Show>
                      {STEP_NAMES[item]}
                    </li>
                  )}
                </For>
              </ol>
            </nav>
          </Show>

          <div class="onboarding-step" data-step={shownStep()}>
            <Switch>
              <Match when={state.step === "choose"}>
                <Welcome
                  disabled={busy()}
                  loading={busy()}
                  reason={blockedReason()}
                  onApps={usePlan}
                  onFree={startFree}
                />
              </Match>

              <Match when={state.step === "plan"}>
                <FirstRunPlanStep providers={providers} disabled={busy()} menuMount={screenElement()} />
              </Match>

              <Match when={ownPage(state.step)}>
                <section class="onboarding-panel xray-onboarding">
                  <XrayEmbed page={ownPage(state.step)} />
                </section>
              </Match>

              <Match when={state.step === "computer"}>
                <section class="onboarding-panel onboarding-panel-computer" aria-labelledby="onboarding-title">
                  <h1 id="onboarding-title">{t("onboarding.computer.title")}</h1>
                  <OnboardingComputerVisual avatar={computerAvatar} />
                  <ComputerUseSetup variant="compact" />
                </section>
              </Match>
            </Switch>
          </div>

          <Show when={providers.error()}>
            <p class="onboarding-error" role="alert">
              {providers.error()}
              <ErrorReference reference={providers.errorReference()} />
            </p>
          </Show>

          <Show when={state.step !== "choose"}>
            <div class="onboarding-actions">
              <Button type="button" variant="outline" class="onboarding-back" disabled={busy()} onClick={previousStep}>
                {t("common.back")}
              </Button>
              <Button
                type="button"
                variant="default"
                class="onboarding-next"
                aria-describedby={blockedReason() ? nextReasonId : undefined}
                loading={busy()}
                loadingLabel={t("onboarding.opening")}
                onClick={nextStep}
              >
                {mainLabel()}
              </Button>
              <Show when={blockedReason()}>
                {(reason) => (
                  <p class="onboarding-next-reason" id={nextReasonId}>
                    {reason()}
                  </p>
                )}
              </Show>
              <Show when={state.step === "plan"}>
                <Button type="button" variant="ghost" disabled={busy()} onClick={startFree}>
                  {t("onboarding.choice.startFreeInstead")}
                </Button>
              </Show>
            </div>
          </Show>
        </div>
      </Show>
    </main>
  );
}
