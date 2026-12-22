import type { DynamicIslandDisplayMode, DynamicIslandNotchSize, DynamicIslandStateChangeReason, DynamicIslandViewState } from "@openbot/ui";
import { DynamicIsland } from "@openbot/ui";
import { BlockBot } from "@openbot/ui/block-bot";
import { createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import type { DiveNews, DiveState } from "../../../xray-pages";
import { type DiveTask, duration, follow, outcome } from "./dive";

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
  how: "Click, type or press Esc twice to stop it.",
  more: "Something else",
  starting: "OpenDive is starting...",
} as const;

export type Dive = ReturnType<typeof createDive>;

export function createDive(island: { open: () => void; expand: () => void; close: () => void }) {
  const [state, setState] = createSignal<DiveState | null>(null);
  const [task, setTask] = createSignal<DiveTask | null>(null);
  const [asking, setAsking] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const [problem, setProblem] = createSignal("");
  let rest: ReturnType<typeof setTimeout> | undefined;
  const busy = () => task() !== null && task()?.end === null;

  function ask(goal: string): void {
    clearTimeout(rest);
    if (!busy()) setTask(null);
    setDraft(goal);
    setProblem("");
    setAsking(true);
    island.open();
  }
  function news(next: DiveNews): void {
    if ("open" in next) return ask(next.open);
    if ("state" in next) {
      setState(next.state);
      return;
    }
    const { event } = next;
    setTask((current) => follow(current, event));
    if (event.ev === "task_started") {
      clearTimeout(rest);
      setAsking(false);
    }
    if (event.ev === "approval_needed" || event.ev === "needs_person") island.expand();
    if (event.ev === "task_done") {
      clearTimeout(rest);
      rest = setTimeout(() => {
        if (asking()) return;
        setTask(null);
        island.close();
      }, event.verdict === "verified" ? REST_MS : REST_MS * 2);
    }
  }
  async function act(action: "run" | "stop" | "answer", input?: unknown): Promise<void> {
    setProblem("");
    try {
      await window.xrayHost?.dive(action, input);
    } catch (error) {
      setProblem(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/u, "") : String(error));
    }
  }
  onSettled(() => {
    const host = window.xrayHost;
    if (!host) return;
    const stop = host.onDive(news);
    void host.dive("state").then(setState, () => undefined);
    return stop;
  });
  onCleanup(() => clearTimeout(rest));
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
    ready: () => state()?.accepted === true && state()?.available === true,
    shown: () => asking() || task() !== null,
    /** The island was closed: a question that nobody finished is over, work goes on. */
    leave: () => setAsking(false),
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
      compactWidth={task() ? 380 : 230}
      hoverBehavior="grow"
      extendedHoverArea
      ariaLive="polite"
      onStateChange={props.onStateChange}
      compactLeading={
        <span class="dive-ear">
          <BlockBot shape="losange" color="#ffb84d" expression={task()?.end ? "heureux" : "attentif"} busy={props.dive.busy()} />
          <span>{task()?.ask ? "Needs you" : (last()?.text ?? (task() ? TEXT.thinking : TEXT.label))}</span>
        </span>
      }
      compactTrailing={
        <span class="dive-ear" data-state={mood()}>
          <span>{task()?.end ? duration((task()?.end?.ms ?? 0) * 1000) : ""}</span>
          <i />
        </span>
      }
      expandedContent={<DivePanel dive={props.dive} />}
    />
  );
}

function DivePanel(props: { dive: Dive }) {
  let field: HTMLInputElement | undefined;
  const task = () => props.dive.task();
  const ready = () => props.dive.state()?.running === "ready";
  onSettled(() => {
    const timer = setTimeout(() => field?.focus(), 60); // the window takes the keyboard only a moment after it was asked to
    return () => clearTimeout(timer);
  });
  return (
    <div class="dive-island">
      <Show
        when={task()}
        fallback={
          <>
            <div class="dive-island-head">
              <strong>{TEXT.ask}</strong>
              <span class="dive-island-tag">{TEXT.tag}</span>
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const goal = props.dive.draft().trim();
                if (goal && ready()) void props.dive.act("run", { goal });
              }}
            >
              <input
                ref={(element) => {
                  field = element;
                }}
                value={props.dive.draft()}
                maxlength={4000}
                aria-label={TEXT.ask}
                placeholder={TEXT.hint}
                onInput={(event) => {
                  props.dive.setDraft(event.currentTarget.value);
                }}
              />
              <button type="submit" data-main="" disabled={!ready() || !props.dive.draft().trim()}>
                {TEXT.go}
              </button>
            </form>
            <span class="dive-island-quiet">{ready() ? TEXT.how : TEXT.starting}</span>
          </>
        }
      >
        {(current) => (
          <>
            <div class="dive-island-head">
              <strong>{current().goal}</strong>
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
            <Show when={current().end} fallback={<Show when={!current().lines.length}><p class="dive-island-quiet">{TEXT.thinking}</p></Show>}>
              {(end) => (
                <p>
                  {outcome(end())} <span class="dive-island-quiet">{duration((end().ms ?? 0) * 1000)}</span>
                </p>
              )}
            </Show>
          </>
        )}
      </Show>
      <Show when={props.dive.problem()}>{(text) => <p role="alert">{text()}</p>}</Show>
    </div>
  );
}
