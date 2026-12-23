import type { DynamicIslandDisplayMode, DynamicIslandNotchSize, DynamicIslandStateChangeReason, DynamicIslandViewState } from "@openbot/ui";
import { DynamicIsland } from "@openbot/ui";
import { BlockBot } from "@openbot/ui/block-bot";
import { createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import type { DiveNews, DiveState } from "../../../xray-pages";
import { afterFirst, type DiveTask, duration, firstStep, follow, outcome, reply, steer, wantsToLearn } from "./dive";
import { createHearing, meansStop } from "./hearing";

/** How long the result stays before the island is itself again. */
const REST_MS = 6_000;
const TEXT = {
  label: "OpenDive",
  tag: "Experimental",
  ask: "What should I do?",
  hint: "Open Notepad, then type \"Hello\"",
  go: "Go",
  stop: "Stop",
  allow: "Allow once",
  no: "No",
  thinking: "Thinking...",
  how: "Esc twice stops it.",
  more: "New",
  starting: "OpenDive is starting...",
  failed: "OpenDive did not start. Open its page in X-RAY and press Start again.",
  speak: "Speak",
  listening: "Listening...",
  understanding: "One moment...",
  change: "Say or type a change, or say \"stop\"",
  asks: "To hear you, X-RAY needs its speech files once (about 0.7 GB). They stay on this computer, and so does what you say. After that it listens each time you open this.",
  download: "Download and listen",
  notNow: "Not now",
  show: "Show me",
  showHint: "Points at each place, and you do it yourself",
  again: "Try again",
  connect: "Connect a model",
  answer: "Type or say your answer",
} as const;

export type Dive = ReturnType<typeof createDive>;

export function createDive(island: { open: () => void; small: () => void; expand: () => void; close: () => void }) {
  const [state, setState] = createSignal<DiveState | null>(null);
  const [task, setTask] = createSignal<DiveTask | null>(null);
  const [asking, setAsking] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const [problem, setProblem] = createSignal("");
  const [showing, setShowing] = createSignal(false);
  /** what OpenDive asked about, so that the answer goes on from there */
  let open: { goal: string; why: string } | null = null;
  /** the person speaks with it, so it keeps listening while it works and for a moment afterwards */
  let talking = false;
  /** the step that was begun while the person still spoke */
  let early: string | null = null;
  /** a changed request takes the place of the one that runs, so its end is not the end */
  let replaced = false;
  /** goes up with every stop and every request, so that nothing older goes on */
  let turn = 0;
  const hearing = createHearing(
    (text) => {
      const begun = early;
      early = null;
      if (begun && !meansStop(text)) {
        const rest = afterFirst(text, begun);
        const own = turn;
        void idle().then(() => {
          // stopped or changed in between, or the first step did not work: then nothing follows it
          if (own !== turn || task()?.end?.verdict !== "verified" || rest === "") return;
          setDraft(rest ?? text);
          run(rest ?? text);
        });
        return;
      }
      if (busy()) {
        if (meansStop(text)) void act("stop");
        else if (text.trim().includes(" ")) run(text);
        else if (talking) void hearing.start(); // a single word is mostly noise
        return;
      }
      if (meansStop(text)) {
        leave();
        setTask(null);
        island.close();
        return;
      }
      setDraft(text);
      run(text);
    },
    () => {
      // nothing was said: while it works it goes on listening for a stop
      if (busy() && talking) void hearing.start();
      else {
        talking = false;
        if (asking() && !draft()) {
          leave();
          island.close();
        }
      }
    },
    (text) => {
      // the first step begins while the person still speaks
      if (early || busy() || open || showing() || state()?.running !== "ready") return;
      early = firstStep(text);
      if (early) void act("run", { goal: early });
    },
  );
  /** until nothing runs any more */
  async function idle(): Promise<void> {
    for (let i = 0; i < 200 && busy(); i += 1) await new Promise((next) => setTimeout(next, 50));
  }
  function run(text: string): void {
    if (state()?.running !== "ready") return;
    const changes = busy();
    const before = task()?.goal ?? "";
    const goal = open ? reply(open.goal, open.why, text) : changes && state()?.model.name ? steer(before, text) : text;
    replaced = changes;
    turn += 1;
    if (!changes) setAsking(true);
    void act("run", { goal, show: showing() || wantsToLearn(text) }).then((taken) => {
      if (!taken) replaced = false;
    });
  }
  function talk(download = false): void {
    talking = true;
    clearTimeout(rest);
    void hearing.start(download).then(() => {
      // the files are missing, or there is no microphone: that has to be read and answered
      if (asking() && (hearing.phase() === "asks" || hearing.problem())) island.open();
      if (download && hearing.phase() === "listening") void window.xrayHost?.dive("listen", true).catch(() => undefined);
    });
  }
  /** Another window has the keyboard now. Who speaks is still heard: then the island only gets small. */
  function blur(): void {
    if (!hearing.active()) leave();
  }
  function leave(): void {
    turn += 1;
    setAsking(false);
    early = null;
    if (busy()) return;
    talking = false;
    open = null;
    hearing.off();
  }
  let rest: ReturnType<typeof setTimeout> | undefined;
  const busy = () => task() !== null && task()?.end === null;

  /** Opens small and listening. The large form with the field is for who presses the keyboard, or has a request in it already. */
  function ask(goal: string, listen = false, keys = false): void {
    if (keys && busy()) return void act("stop"); // the keys that start it stop it too
    if (keys && asking() && hearing.active()) {
      leave();
      island.close();
      return;
    }
    clearTimeout(rest);
    if (!busy()) {
      open = null;
      setTask(null);
    }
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
  function hush(): void {
    talking = false;
    hearing.off();
  }
  /** The keyboard was pressed: now it is typed. */
  function type(): void {
    if (!asking()) return;
    setDraft(hearing.words() || draft());
    hush();
  }
  function news(next: DiveNews): void {
    if ("open" in next) return ask(next.open, next.listen, next.keys);
    if ("state" in next) {
      setState(next.state);
      return;
    }
    const { event } = next;
    // answered, so the island makes room again for the work
    if (event.ev === "acted" && task()?.ask) island.close();
    setTask((current) => follow(current, event));
    if (event.ev === "task_started") {
      clearTimeout(rest);
      setAsking(false);
      open = null;
      replaced = false;
      setDraft("");
      if (talking && !hearing.active()) void hearing.start();
    }
    if (event.ev === "needs_person") open = state()?.model.name ? { goal: task()?.goal ?? "", why: event.why ?? "" } : null;
    if (event.ev === "approval_needed" || event.ev === "needs_person") island.expand();
    if (event.ev === "task_done") {
      clearTimeout(rest);
      if (event.verdict === "cancelled" && !replaced) {
        turn += 1;
        early = null;
        talking = false;
        hearing.off();
      }
      const end = () => {
        if (asking() || busy()) return;
        // somebody is just saying the next thing
        if (hearing.words() || hearing.phase() === "understanding") {
    rest = setTimeout(end, 1_000);
          return;
        }
        leave();
        setTask(null);
        island.close();
      };
      // an answer, or what went wrong, is more than the small island can say
      if (event.verdict !== "cancelled" && !early && event.note && event.note !== "Done.") island.expand();
      rest = setTimeout(end, (event.verdict === "verified" ? REST_MS : REST_MS * (open ? 5 : 2)) + Math.min(45_000, (event.note?.length ?? 0) * 60));
    }
  }
  async function act(action: "run" | "stop" | "answer" | "setup", input?: unknown): Promise<boolean> {
    setProblem("");
    if (action === "stop") {
      turn += 1;
      early = null;
      replaced = talking = false;
      hearing.off();
    }
    try {
      await window.xrayHost?.dive(action, input);
      return true;
    } catch (error) {
      setProblem(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/u, "") : String(error));
      return false;
    }
  }
  onSettled(() => {
    const host = window.xrayHost;
    if (!host) return;
    const stop = host.onDive(news);
    void host.dive("state").then(setState, () => undefined);
    return stop;
  });
  onCleanup(() => {
    clearTimeout(rest);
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
    hearing,
    showing,
    setShowing,
    hush,
    type,
    asked: () => task()?.end?.verdict === "unknown" && open !== null,
    ready: () => state()?.accepted === true && state()?.available === true,
    shown: () => asking() || task() !== null,
    /** The island was closed: a question that nobody finished is over, work goes on. */
    leave,
    blur,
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
  const last = () => task()?.lines.at(-1);
  const mood = () => {
    const end = task()?.end;
    if (!end) return "now";
    return end.verdict === "cancelled" ? "failed" : (end.verdict ?? "unknown");
  };
  return (
    <DynamicIsland
      label={TEXT.label}
      state={props.state}
      displayMode={props.displayMode}
      notchSize={props.notchSize}
      compactWidth={task() || props.dive.hearing.words() ? 230 : 164}
      hoverBehavior="grow"
      extendedHoverArea
      ariaLive="polite"
      onStateChange={props.onStateChange}
      compactLeading={
        <span class="dive-ear" style={{ "--dive": props.dive.state()?.color ?? "#ffb84d" }}>
          <BlockBot shape="losange" color={props.dive.state()?.color ?? "#ffb84d"} expression={task()?.end ? "heureux" : "attentif"} busy={props.dive.busy()} />
          <span>{task()?.ask ? "Needs you" : (props.dive.hearing.words().slice(-26) || (last()?.text ?? (task() ? TEXT.thinking : props.dive.hearing.phase() === "loading" ? `${Math.round(props.dive.hearing.progress())}%` : props.dive.hearing.active() ? "Listening" : TEXT.label)))}</span>
        </span>
      }
      compactTrailing={
        <span class="dive-ear" data-state={mood()}>
          <Show when={props.dive.hearing.active()}>
            <Level level={props.dive.hearing.level()} />
          </Show>
          <Show when={task()} fallback={<Keyboard />}>
            <span>{task()?.end ? duration((task()?.end?.ms ?? 0) * 1000) : ""}</span>
            <i />
          </Show>
        </span>
      }
      expandedContent={<DivePanel dive={props.dive} />}
    />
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
      aria-pressed={hearing().active() ? "true" : "false"}
      onClick={() => {
        if (hearing().phase() === "listening" && hearing().words()) hearing().done();
        else if (hearing().active()) props.dive.hush();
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

/** The next request, or the answer to what OpenDive asked. */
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
        props.dive.hush();
        props.dive.run(goal);
      }}
    >
      <Speak dive={props.dive} />
      <input
        ref={(element) => {
          field = element;
        }}
        value={props.dive.hearing.words() || props.dive.draft()}
        maxlength={4000}
        aria-label={props.label}
        placeholder={props.dive.hearing.phase() === "listening" ? TEXT.listening : props.dive.hearing.phase() === "understanding" ? TEXT.understanding : props.hint}
        onInput={(event) => {
          const text = event.currentTarget.value;
          props.dive.hush(); // who types does not speak
          props.dive.setDraft(text);
        }}
      />
      <button type="submit" data-main="" disabled={!ready() || !(props.dive.hearing.words() || props.dive.draft()).trim()}>
        {TEXT.go}
      </button>
    </form>
  );
}

function DivePanel(props: { dive: Dive }) {
  const task = () => props.dive.task();
  const ready = () => props.dive.state()?.running === "ready";
  return (
    <div class="dive-island" style={{ "--dive": props.dive.state()?.color ?? "#ffb84d" }}>
      <Show
        when={task()}
        fallback={
          <>
            <div class="dive-island-head">
              <strong>{TEXT.ask}</strong>
              <span class="dive-island-tag">{TEXT.tag}</span>
            </div>
            <Line dive={props.dive} label={TEXT.ask} hint={TEXT.hint} />
            <Heard dive={props.dive} />
            <div class="dive-island-row">
              <span class="dive-island-quiet">{ready() ? TEXT.how : props.dive.state()?.running === "failed" ? TEXT.failed : TEXT.starting}</span>
              <button type="button" title={TEXT.showHint} aria-pressed={props.dive.showing() ? "true" : "false"} onClick={() => props.dive.setShowing(!props.dive.showing())}>
                {TEXT.show}
              </button>
            </div>
          </>
        }
      >
        {(current) => (
          <>
            <div class="dive-island-head">
              <strong>{current().goal.split("\n")[0]}</strong>
              <Show
                when={current().end}
                fallback={
                  <button type="button" data-stop="" onClick={() => void props.dive.act("stop")}>
                    {TEXT.stop}
                  </button>
                }
              >
                <button type="button" onClick={() => props.dive.ask("")}>
                  {TEXT.more}
                </button>
              </Show>
            </div>
            <ol>
              <For each={current().lines} keyed={false}>
                {(line) => (
                  <li data-state={line().state}>
                    <i aria-hidden="true" />
                    <span>{line().text}</span>
                    <span class="dive-island-quiet">{line().state === "now" ? "" : duration(line().us)}</span>
                  </li>
                )}
              </For>
            </ol>
            <Show when={current().ask}>
              {(ask) => (
                <div class="dive-island-row">
                  <p>{ask().why}</p>
                  <button type="button" onClick={() => void props.dive.act("answer", { approval: ask().approval, yes: false })}>
                    {TEXT.no}
                  </button>
                  <button type="button" data-main="" onClick={() => void props.dive.act("answer", { approval: ask().approval, yes: true })}>
                    {TEXT.allow}
                  </button>
                </div>
              )}
            </Show>
            <Show when={current().end} fallback={<><Show when={!current().lines.length}><p class="dive-island-quiet">{TEXT.thinking}</p></Show><Show when={!current().ask}><Line dive={props.dive} label={TEXT.change} hint={TEXT.change} /></Show></>}>
              {(end) => (
                <>
                  <div class="dive-island-row">
                    <p>
                      {outcome(end())} <span class="dive-island-quiet">{duration((end().ms ?? 0) * 1000)}</span>
                    </p>
                    <Show when={end().verdict !== "verified" && !props.dive.asked()}>
                      <Show when={!props.dive.state()?.model.name}>
                        <button type="button" data-main="" onClick={() => void props.dive.act("setup")}>
                          {TEXT.connect}
                        </button>
                      </Show>
                      <button type="button" onClick={() => props.dive.run(current().goal)}>
                        {TEXT.again}
                      </button>
                    </Show>
                  </div>
                  <Show when={props.dive.asked()}>
                    <Line dive={props.dive} label={TEXT.answer} hint={TEXT.answer} />
                  </Show>
                  <Heard dive={props.dive} />
                </>
              )}
            </Show>
          </>
        )}
      </Show>
      <Show when={props.dive.problem()}>{(text) => <p role="alert">{text()}</p>}</Show>
    </div>
  );
}
