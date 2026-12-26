import { meansStop } from "@openbot/contracts/spoken-languages";
import type { DynamicIslandDisplayMode, DynamicIslandNotchSize, DynamicIslandStateChangeReason, DynamicIslandViewState } from "@openbot/ui";
import { DynamicIsland } from "@openbot/ui";
import { BlockBot } from "@openbot/ui/block-bot";
import { createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import type { DiveNews, DiveState } from "../../../xray-pages";
import { type DiveTask, follow, isEcho, meansBye, meansNothing, meansThanks, outcome, scriptLanguage, wantsToLearn } from "./dive";
import { createHearing } from "./hearing";

/** How long a result stays before the island is small again. */
const REST_MS = 6_000;
/** "Stopped." is only an answer to the person, who knows it already. */
const STOPPED_MS = 1_200;
const TEXT = {
  label: "OpenDive",
  tag: "Experimental",
  ask: "What should I do?",
  hint: "Say it, or type here",
  go: "Go",
  stop: "Stop",
  close: "Close",
  thinking: "Thinking...",
  how: "Move the mouse or type whenever you like: it waits and goes on by itself. To stop it: Stop, or Esc twice.",
  yours: "You have the mouse",
  howClick: "Move the mouse or type whenever you like: it waits and goes on by itself. To stop it: a click, Stop, or Esc twice.",
  closeName: "Close OpenDive",
  stopped: "Stopped.",
  starting: "OpenDive is starting...",
  failed: "OpenDive did not start. Open its page in X-RAY and press Start again.",
  speak: "Speak",
  listening: "Listening...",
  understanding: "One moment...",
  change: "Say or type a change",
  next: "What next?",
  confirm: "Press Confirm on the screen to allow this:",
  onward: "Go on",
  asks: "To hear you, X-RAY needs its speech files once (about 0.7 GB, and 1.3 GB more by itself where people speak languages such as Hindi or Tamil). They stay on this computer, and so does your voice. After that it listens each time you open this.",
  download: "Download and listen",
  notNow: "Not now",
  show: "Show me",
  showHint: "Points at each place, and you do it yourself",
  choose: "Choose who thinks",
  free: "No questions",
  freeHint: "Does everything you ask for without a Confirm, also sending, closing and deleting. Passwords stay with you.",
} as const;

export type Dive = ReturnType<typeof createDive>;

/** One conversation: it stays open and listens while OpenDive works and afterwards, until the person closes it. */
export function createDive(island: { open: () => void; small: () => void; expand: () => void; close: () => void }) {
  const [state, setState] = createSignal<DiveState | null>(null);
  const [task, setTask] = createSignal<DiveTask | null>(null);
  const [asking, setAsking] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const [problem, setProblem] = createSignal("");
  const [showing, setShowing] = createSignal(false);
  /** what a live model heard so far, which listens by itself */
  const [heard, setHeard] = createSignal("");
  const [talking, setTalking] = createSignal(false);
  let speaking: SpeechSynthesisUtterance | null = null;
  /** the answer that a voice cut off: the first words heard then may still be its own */
  let echo: { text: string; at: number } | null = null;
  let tooLong: ReturnType<typeof setTimeout> | undefined;
  let rest: ReturnType<typeof setTimeout> | undefined;
  /** when the person last said stop: what they say after it still counts */
  let spoken = -10_000;
  const busy = () => task() !== null && task()?.end === null;
  const ownEars = () => state()?.ears === "model";

  const hearing = createHearing(
    (text, also) => {
      setProblem("");
      const own = echo;
      echo = null;
      if (own && performance.now() - own.at < 5_000 && !meansStop(text) && isEcho(text, own.text)) return; // the loudspeaker, not the person
      if (busy() ? meansStop(text) : meansBye(text) || meansStop(text) && !meansThanks(text)) {
        if (!busy() && meansBye(text)) return close();
        spoken = performance.now();
        void act("stop", undefined, true);
      } else if (!meansNothing(text) && !meansThanks(text)) run(text, also);
      else ahead("", false); // "left" or "bigger" is a whole request, "okay" is not
    },
    ahead, () => { if (speaking) echo = { text: speaking.text, at: performance.now() }; quiet(); }, () => !showing() && !task()?.ask && state()?.running === "ready",
  );
  function ahead(text: string, rests: boolean) {
    if (!asking() || showing() || wantsToLearn(text) || meansBye(text) || meansNothing(text) || meansThanks(text)) return;
    void window.xrayHost?.dive("ahead", { text, rests }).catch(() => undefined); // it only saves time
  }
  /** The microphone is open for the whole conversation, which ends only when the person ends it. */
  function talk(download = false): void {
    setTalking(true);
    clearTimeout(rest);
    if (ownEars()) return void act("mic", true);
    void hearing.start(download).then(() => {
      // the files are missing, or there is no microphone: that has to be read and answered
      if (hearing.phase() === "asks" || hearing.problem()) island.open();
      if (download && hearing.phase() === "listening") void window.xrayHost?.dive("listen", true).catch(() => undefined);
    });
  }
  function hush(): void {
    const own = talking() && ownEars();
    setTalking(false);
    setHeard("");
    hearing.off();
    if (own) void act("mic", false);
  }
  function quiet(): void {
    speaking = null;
    clearTimeout(tooLong);
    window.speechSynthesis?.cancel();
    hearing.cover(false);
  }
  /** Reads an answer aloud with a voice of the system. Nothing leaves the computer for it. */
  function aloud(text: string): void {
    quiet();
    // the person speaks already: then the answer is only shown
    if (!talking() || ownEars() || !state()?.speak || !text || !window.speechSynthesis || hearing.amid()) return;
    const words = new SpeechSynthesisUtterance(text.slice(0, 600));
    const voices = window.speechSynthesis.getVoices().filter((voice) => voice.localService);
    const script = scriptLanguage(text);
    const voice = script ? voices.find((candidate) => candidate.lang.toLowerCase().startsWith(script)) : voices.find((candidate) => candidate.default);
    if (script && !voice) return; // a voice of another language would only read nonsense; the answer stands on the screen
    words.voice = voice ?? null;
    words.rate = 1.1;
    const over = () => {
      if (speaking !== words) return; // of an answer before this one
      speaking = null;
      clearTimeout(tooLong);
      window.speechSynthesis.cancel(); // a slow voice that was still at it
      setTimeout(() => {
        if (!speaking) hearing.cover(false);
      }, 250); // the last sound of the answer is still in the room
    };
    words.onend = words.onerror = over;
    speaking = words;
    hearing.cover(true);
    window.speechSynthesis.speak(words);
    tooLong = setTimeout(over, 4_000 + text.length * 90); // some voices never say that they are done
  }
  function run(text: string, also = ""): void {
    if (state()?.running !== "ready") return;
    quiet();
    clearTimeout(rest);
    if (text === draft().trim()) setDraft(""); // what is half typed stays when something is said
    setAsking(true);
    void act("run", { goal: text, show: showing() || wantsToLearn(text), ...(also ? { also } : {}) });
  }
  /** The person closed it. That is a stop too: nothing goes on, and nothing stays on the screen. */
  function close(): void {
    void window.xrayHost?.dive("stop").catch(() => undefined);
    hush();
    quiet();
    clearTimeout(rest);
    setAsking(false);
    setDraft("");
    setTask(null);
    island.close();
  }
  /** The island got small. The conversation goes on in it, typed or spoken; only Esc in the island ends it. */
  function leave(ended = false): void {
    if (ended && (asking() || task())) close();
  }

  /** Opens small and listening. The large form with the field is for who presses the keyboard, or has a request in it already. */
  function ask(goal: string, listen = false, keys = false): void {
    if (keys && busy()) return void act("stop"); // the keys that start it stop it too
    if (keys && asking()) return close();
    clearTimeout(rest);
    if (!busy()) setTask(null);
    setDraft(goal);
    setProblem("");
    setAsking(true);
    if (listen || (keys && state()?.listen !== false)) {
      island.small();
      talk();
    } else {
      hush();
      island.open();
    }
  }
  /** It stays there for the next wish, small and listening, until the person closes it. What is half typed keeps its field. */
  function settle(): void {
    clearTimeout(rest);
    setTask(null);
    if (!asking()) island.close();
    else if (!draft()) island.small();
  }
  function news(next: DiveNews): void {
    if ("open" in next) return ask(next.open, next.listen, next.keys);
    if ("state" in next) {
      // another model listens in another way, and a new start begins with the microphone shut
      const other = state()?.ears !== next.state.ears || next.state.running !== "ready";
      if (other && talking()) hush();
      setState(next.state);
      if (!next.state.accepted && (asking() || task())) close();
      return;
    }
    const { event } = next;
    if (event.ev === "heard") {
      setHeard(event.text ?? "");
      return;
    }
    if (performance.now() - spoken > 1_500 && (event.ev === "stopped" || event.ev === "paused" || event.verdict === "cancelled")) hearing.forget();
    if (event.ev === "clear" || event.ev === "stopped") quiet(); // the answer is not read on
    // Esc twice after the work, or while it waited: what still stands there is over as well
    if ((event.ev === "clear" || event.ev === "stopped") && task() && !busy() && task()?.end?.verdict !== "cancelled") {
      settle();
      return;
    }
    setTask((current) => follow(current, event));
    if (event.ev === "task_started") {
      clearTimeout(rest);
      setHeard("");
    }
    if (event.ev === "paused" && task()) island.expand();
    if (event.ev !== "task_done") return;
    clearTimeout(rest);
    if (task()?.paused || event.verdict === "unknown") {
      island.expand();
      return; // it waits for the person, for as long as that takes
    }
    // the answer stands on the screen under the island, see dive-canvas.ts
    const answer = event.verdict === "cancelled" ? "" : outcome(event);
    aloud(answer);
    const end = () => {
      if (busy() || speaking || draft()) {
        rest = setTimeout(end, 1_000);
        return;
      }
      settle();
    };
    if (event.verdict === "cancelled") {
      quiet();
      rest = setTimeout(settle, STOPPED_MS);
    } else rest = setTimeout(end, talking() ? 1_500 : REST_MS); // who talks sees at once that it listens
  }
  async function act(action: "run" | "stop" | "resume" | "mic" | "setup" | "free", input?: unknown, byVoice = false): Promise<boolean> {
    setProblem("");
    if (action === "stop" && !byVoice) {
      spoken = -10_000; // this stop is a new one: nothing said before it counts
      hearing.forget();
    }
    try {
      await window.xrayHost?.dive(action, input);
      return true;
    } catch (error) {
      setProblem(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/u, "") : String(error));
      island.expand();
      return false;
    }
  }
  onSettled(() => {
    const host = window.xrayHost;
    if (!host) return;
    const stop = host.onDive(news);
    void host.dive("state").then(setState, () => undefined);
    // a live model must not hear on when the island that shows it is gone
    const gone = () => {
      if (talking() && ownEars()) void host.dive("mic", false).catch(() => undefined);
    };
    window.addEventListener("pagehide", gone);
    return () => {
      gone();
      window.removeEventListener("pagehide", gone);
      stop();
    };
  });
  onCleanup(() => {
    clearTimeout(rest);
    quiet();
    hearing.off();
  });
  return {
    state,
    task,
    asking,
    draft,
    setDraft,
    problem,
    busy,
    ask,
    act,
    run,
    talk,
    talking,
    hearing,
    showing,
    setShowing,
    hush,
    close,
    /** what is being said right now */
    words: () => hearing.words() || heard(),
    ready: () => state()?.accepted === true && state()?.available === true,
    shown: () => asking() || task() !== null,
    leave,
    /** Another window has the keyboard now. Who speaks is still heard. */
    blur: () => leave(),
  };
}

export function DiveIsland(props: {
  dive: Dive;
  state: DynamicIslandViewState;
  displayMode: DynamicIslandDisplayMode;
  notchSize?: DynamicIslandNotchSize | undefined;
  onStateChange: (state: DynamicIslandViewState, reason: DynamicIslandStateChangeReason) => void;
}) {
  const task = () => props.dive.task();
  const mood = () => {
    const end = task()?.end;
    if (!end) return task()?.paused ? "unknown" : "now";
    return end.verdict === "cancelled" ? "failed" : (end.verdict ?? "unknown");
  };
  const small = () => {
    if (task()?.ask) return "Needs you";
    if (task()?.paused) return "You have the mouse";
    if (props.dive.words()) return props.dive.words().slice(-26);
    if (task()?.end?.verdict === "cancelled") return TEXT.stopped;
    if (task()?.yours) return TEXT.yours;
    if (props.dive.busy()) return task()?.status || task()?.lines.at(-1)?.text || TEXT.thinking;
    if (props.dive.hearing.understanding()) return TEXT.understanding;
    if (props.dive.hearing.phase() === "loading") return `${Math.round(props.dive.hearing.progress())}%`;
    return props.dive.talking() ? "Listening" : TEXT.label;
  };
  return (
    <>
      {/* the ears of the small island are only a picture for a screen reader, so their X has its name here */}
      <Show when={props.state === "compact"}>
        <button type="button" class="dive-close-named" tabindex={-1} onClick={() => props.dive.close()}>
          {TEXT.closeName}
        </button>
      </Show>
      <DynamicIsland
        label={TEXT.label}
        state={props.state}
        displayMode={props.displayMode}
        notchSize={props.notchSize}
        compactWidth={task() || props.dive.words() ? 256 : 190}
        hoverBehavior="grow"
        extendedHoverArea
        ariaLive="polite"
        onStateChange={props.onStateChange}
        compactLeading={
          <span class="dive-ear" style={{ "--dive": props.dive.state()?.color ?? "#ffb84d" }}>
            <BlockBot shape="losange" color={props.dive.state()?.color ?? "#ffb84d"} expression={task()?.end ? "heureux" : "attentif"} busy={props.dive.busy()} />
            <span>{small()}</span>
          </span>
        }
        compactTrailing={
          <span class="dive-ear" data-state={mood()}>
            <Show when={props.dive.talking()}>
              <Level level={props.dive.state()?.ears === "model" ? 0.4 : props.dive.hearing.level()} />
            </Show>
            <Show when={props.dive.busy()} fallback={<Keyboard />}>
              <StopSquare dive={props.dive} />
            </Show>
            <CloseCross dive={props.dive} />
          </span>
        }
        expandedContent={<DivePanel dive={props.dive} />}
      />
    </>
  );
}

/** Ends the work and nothing else: it goes on listening. Inside the island's own button, so it is not one itself. */
function StopSquare(props: { dive: Dive }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a button may not stand in a button
    <span
      class="dive-stop"
      role="button"
      tabindex={-1}
      aria-label={TEXT.stop}
      title={TEXT.stop}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        void props.dive.act("stop");
      }}
      onKeyDown={(event) => event.key === "Enter" && void props.dive.act("stop")}
    >
      <b />
    </span>
  );
}

/** Closes the island, in every state of it. Inside the island's own button, like the square. */
function CloseCross(props: { dive: Dive }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a button may not stand in a button
    <span
      class="dive-stop dive-cross"
      role="button"
      tabindex={-1}
      aria-label={TEXT.closeName}
      title={TEXT.close}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        props.dive.close();
      }}
      onKeyDown={(event) => event.key === "Enter" && props.dive.close()}
    >
      <Cross />
    </span>
  );
}

function Cross() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** In the small island: a press on it opens the field for typing. */
function Keyboard() {
  return (
    <svg class="dive-keyboard" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" role="img" aria-label="Type instead">
      <rect x="2" y="5" width="20" height="14" rx="3" />
      <path d="M6 9.500h.01M10 9.500h.01M14 9.500h.01M18 9.500h.01M7 14.500h10" />
    </svg>
  );
}

/** Shows that the microphone is open, and how loud it hears. */
function Level(props: { level: number }) {
  return (
    <span class="dive-level" role="img" aria-label="The microphone is on">
      <For each={[0.5, 1, 0.7]}>{(share) => <i style={{ height: `${Math.round(3 + Math.min(1, props.level * 1.4) * 11 * share)}px` }} />}</For>
    </span>
  );
}

/** The microphone: press to speak, press again when done. */
function Speak(props: { dive: Dive }) {
  const hearing = () => props.dive.hearing;
  return (
    <button
      type="button"
      class="dive-speak"
      aria-label={TEXT.speak}
      title={TEXT.speak}
      aria-pressed={props.dive.talking() ? "true" : "false"}
      onClick={() => {
        if (props.dive.talking()) props.dive.hush();
        else props.dive.talk();
      }}
    >
      <Show when={hearing().phase() === "listening"} fallback={<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 4h6v9H9zM5 11v2a7 7 0 0 0 14 0v-2M12 20v2" /></svg>}>
        <Level level={hearing().level()} />
      </Show>
    </button>
  );
}

function Heard(props: { dive: Dive }) {
  const hearing = () => props.dive.hearing;
  return (
    <>
      <Show when={hearing().phase() === "asks"}>
        <div class="dive-island-row dive-island-question">
          <p>{TEXT.asks}</p>
          <button type="button" onClick={() => props.dive.hush()}>
            {TEXT.notNow}
          </button>
          <button type="button" data-main="" onClick={() => props.dive.talk(true)}>
            {TEXT.download}
          </button>
        </div>
      </Show>
      <Show when={hearing().phase() === "loading"}>
        <p class="dive-island-quiet">{`Getting the speech files... ${Math.round(hearing().progress())}%`}</p>
      </Show>
      <Show when={hearing().problem()}>{(text) => <p role="alert">{text()}</p>}</Show>
    </>
  );
}

/** The next request, a change, or the answer to what OpenDive asked. */
function Line(props: { dive: Dive; label: string; hint: string }) {
  let field: HTMLInputElement | undefined;
  const ready = () => props.dive.state()?.running === "ready";
  onSettled(() => {
    const timer = setTimeout(() => field?.focus(), 60); // the window takes the keyboard only a moment after it was asked to
    return () => clearTimeout(timer);
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const goal = props.dive.draft().trim();
        if (!goal || !ready()) return;
        props.dive.run(goal);
      }}
    >
      <Speak dive={props.dive} />
      <input
        ref={(element) => {
          field = element;
        }}
        value={props.dive.draft() || props.dive.words()}
        maxlength={4000}
        aria-label={props.label}
        placeholder={props.dive.hearing.phase() === "listening" ? TEXT.listening : props.dive.hearing.understanding() ? TEXT.understanding : props.hint}
        onInput={(event) => {
          props.dive.setDraft(event.currentTarget.value);
        }}
      />
      <button type="submit" data-main="" disabled={!ready() || !props.dive.draft().trim()}>
        {TEXT.go}
      </button>
    </form>
  );
}

function DivePanel(props: { dive: Dive }) {
  const task = () => props.dive.task();
  const running = () => props.dive.state()?.running;
  return (
    <div class="dive-island" style={{ "--dive": props.dive.state()?.color ?? "#ffb84d" }}>
      <div class="dive-island-head">
        <strong>{task()?.goal.split("\n")[0] || TEXT.ask}</strong>
        <Show when={!task()}>
          <span class="dive-island-tag">{TEXT.tag}</span>
        </Show>
        <Show when={props.dive.busy()}>
          <button type="button" data-stop="" onClick={() => void props.dive.act("stop")}>
            {TEXT.stop}
          </button>
        </Show>
        <button type="button" class="dive-panel-cross" aria-label={TEXT.closeName} title={TEXT.close} onClick={() => props.dive.close()}>
          <Cross />
        </button>
      </div>
      <Show when={task()}>
        {(current) => (
          <>
            <Show when={current().lines.length > 0}>
              <ol>
                <For each={current().lines.slice(-4)} keyed={false}>
                  {(line) => (
                    <li data-state={line().state}>
                      <i aria-hidden="true" />
                      <span>{line().text}</span>
                    </li>
                  )}
                </For>
              </ol>
            </Show>
            <Show when={props.dive.busy() && !current().lines.length}>
              <p class="dive-island-quiet">{TEXT.thinking}</p>
            </Show>
            <Show when={current().ask}>
              <p role="alert">
                {TEXT.confirm} <b>{current().ask}</b>
              </p>
            </Show>
            <Show when={current().paused}>
              <div class="dive-island-row">
                <p>{current().paused}</p>
                <button type="button" data-main="" onClick={() => void props.dive.act("resume")}>
                  {TEXT.onward}
                </button>
              </div>
            </Show>
            <Show when={!current().paused && current().end}>{(end) => <p>{outcome(end())}</p>}</Show>
          </>
        )}
      </Show>
      <Line dive={props.dive} label={props.dive.busy() ? TEXT.change : TEXT.ask} hint={props.dive.busy() ? TEXT.change : task() ? TEXT.next : TEXT.hint} />
      <Heard dive={props.dive} />
      <Show when={!task()}>
        <div class="dive-island-row">
          <span class="dive-island-quiet">{running() === "ready" ? (props.dive.state()?.click ? TEXT.howClick : TEXT.how) : running() === "failed" ? TEXT.failed : TEXT.starting}</span>
          <button type="button" title={TEXT.showHint} aria-pressed={props.dive.showing() ? "true" : "false"} onClick={() => props.dive.setShowing(!props.dive.showing())}>
            {TEXT.show}
          </button>
          <button type="button" title={TEXT.freeHint} aria-pressed={props.dive.state()?.free ? "true" : "false"} onClick={() => void props.dive.act("free", !props.dive.state()?.free)}>
            {TEXT.free}
          </button>
        </div>
      </Show>
      <Show when={props.dive.state()?.model.name === "" && running() === "ready"}>
        <button type="button" data-main="" onClick={() => void props.dive.act("setup")}>
          {TEXT.choose}
        </button>
      </Show>
      <Show when={props.dive.problem()}>{(text) => <p role="alert">{text()}</p>}</Show>
    </div>
  );
}
