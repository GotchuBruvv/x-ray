import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";
import "./block-bot.css";

/** One rectangle of a bot, in blocks: x, y, width, height. The picture is 16 blocks wide and high. */
type Block = readonly [x: number, y: number, w: number, h: number];
interface Shape {
  body: readonly Block[];
  /** two groups, so that a bot can walk */
  legs: readonly [readonly Block[], readonly Block[]];
}

const LEGS: Shape["legs"] = [
  [
    [4, 13, 2, 2],
    [9, 13, 1, 2],
  ],
  [
    [6, 13, 1, 2],
    [10, 13, 2, 2],
  ],
];
const TWO_LEGS: Shape["legs"] = [[[4, 13, 3, 2]], [[9, 13, 3, 2]]];
const BOX: Block = [3, 4, 10, 9];
const ARMS: readonly Block[] = [
  [1, 8, 2, 2],
  [13, 8, 2, 2],
];

/** The shapes keep the names under which bots were saved, so every bot keeps a shape of its own. */
const SHAPES: Readonly<Record<string, Shape>> = {
  cercle: { body: [BOX, ...ARMS], legs: LEGS },
  galet: { body: [[2, 6, 12, 7], [0, 8, 2, 2], [14, 8, 2, 2]], legs: LEGS },
  squircle: { body: [BOX, [3, 2, 3, 2], [10, 2, 3, 2]], legs: TWO_LEGS },
  capsule: { body: [[4, 2, 8, 11], [2, 8, 2, 3], [12, 8, 2, 3]], legs: [[[4, 13, 3, 2]], [[9, 13, 3, 2]]] },
  triangle: { body: [BOX, [5, 2, 6, 2], [7, 0, 2, 2]], legs: TWO_LEGS },
  hexagone: { body: [BOX, [7, 2, 2, 2], [6, 0, 4, 2], ...ARMS], legs: LEGS },
  nuage: { body: [BOX, [2, 6, 12, 5], [4, 2, 3, 2], [8, 1, 4, 3]], legs: LEGS },
  carre: { body: [[2, 3, 12, 10]], legs: TWO_LEGS },
  losange: { body: [BOX, [2, 1, 2, 4], [12, 1, 2, 4]], legs: LEGS },
  pentagone: { body: [BOX, [2, 3, 12, 2], [5, 1, 6, 2]], legs: TWO_LEGS },
  fantome: { body: [[3, 3, 10, 10], [4, 2, 8, 1]], legs: [[[3, 13, 2, 2], [11, 13, 2, 2]], [[7, 13, 2, 2]]] },
  meduse: { body: [[2, 4, 12, 7], [4, 2, 8, 2]], legs: [[[3, 11, 2, 4], [9, 11, 1, 3]], [[6, 11, 1, 3], [11, 11, 2, 4]]] },
  poulpe: { body: [[3, 3, 10, 9]], legs: [[[1, 11, 2, 4], [9, 12, 2, 3]], [[5, 12, 2, 3], [13, 11, 2, 4]]] },
};
const PLAIN: Shape = { body: [BOX, ...ARMS], legs: LEGS };

interface Face {
  left: Block;
  right: Block;
  mouth?: Block;
}
const eyes = (y: number, height: number, shift = 0): Face => ({ left: [5 + shift, y, 2, height], right: [9 + shift, y, 2, height] });

function face(expression: string, state: string): Face {
  if (state === "asleep" || state === "sleep") return eyes(8, 1);
  if (state === "failed") return { ...eyes(7, 1), mouth: [6, 10, 4, 1] };
  if (state === "wink") return { left: [5, 8, 2, 1], right: [9, 7, 2, 2], mouth: [7, 10, 2, 1] };
  if (state === "wide" || state === "notify") return eyes(6, 3);
  switch (expression) {
    case "attentif":
      return eyes(7, 2, 1);
    case "curieux":
    case "confus":
    case "mefiant":
      return { left: [5, 6, 2, 3], right: [9, 7, 2, 2] };
    case "surpris":
    case "effraye":
      return { ...eyes(6, 3), mouth: [7, 10, 2, 2] };
    case "heureux":
    case "hilare":
      return { ...eyes(7, 1), mouth: [6, 9, 4, 2] };
    case "excite":
      return { ...eyes(6, 2), mouth: [6, 9, 4, 2] };
    case "fier":
    case "blase":
    case "somnolent":
      return eyes(8, 1);
    case "colere":
      return { ...eyes(7, 2), mouth: [6, 11, 4, 1] };
    case "triste":
    case "timide":
      return { ...eyes(8, 2, -1), mouth: [7, 11, 2, 1] };
    default:
      return eyes(7, 2);
  }
}

export interface BlockBotProps {
  shape?: string | undefined;
  color?: string | undefined;
  expression?: string | undefined;
  state?: string | undefined;
  size?: number | undefined;
  /** also decides the pattern of the blocks, so that each bot has one of its own */
  phase?: number | undefined;
  /** plain blocks, without light, shade and pattern */
  flat?: boolean | undefined;
  /** walks while it works; otherwise it stands and blinks */
  busy?: boolean | undefined;
  still?: boolean | undefined;
  class?: string | undefined;
}

/** A bot built from blocks. All of it is a handful of rectangles, and only the browser's own animations move them. */
export function BlockBot(props: BlockBotProps): JSX.Element {
  const shape = createMemo(() => SHAPES[props.shape ?? ""] ?? PLAIN);
  const looks = createMemo(() => face(props.expression ?? "neutre", props.state ?? "idle"));
  const pattern = createMemo((): Block[] => {
    if (props.flat) return [];
    let seed = Math.floor((props.phase ?? 0.5) * 9973) + 7;
    const next = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const [x, y, w, h] = shape().body[0] ?? BOX;
    return Array.from({ length: 7 }, (): Block => [x + next(w - 1), y + 1 + next(h - 2), 1, 1]);
  });
  const main = () => shape().body[0] ?? BOX;
  return (
    <svg
      class={`block-bot ${props.class ?? ""}`}
      viewBox="0 0 16 16"
      width={props.size}
      height={props.size}
      shape-rendering="crispEdges"
      style={{ "--bot": props.color ?? "#a3a3a3", "--bot-phase": `${-(props.phase ?? 0) * 3}s` }}
      data-busy={props.busy && !props.still ? "" : undefined}
      data-still={props.still ? "" : undefined}
      data-state={props.state}
      aria-hidden="true"
    >
      <For each={shape().legs}>
        {(leg) => (
          <g class="block-bot-leg">
            <For each={leg}>{(b) => <Rect block={b} />}</For>
          </g>
        )}
      </For>
      <g class="block-bot-body">
        <For each={shape().body}>{(b) => <Rect block={b} />}</For>
        <Show when={!props.flat}>
          <g class="block-bot-pattern">
            <For each={pattern()}>{(b) => <Rect block={b} />}</For>
          </g>
          <g class="block-bot-light">
            <Rect block={[main()[0], main()[1], main()[2], 1]} />
          </g>
          <g class="block-bot-shade">
            <Rect block={[main()[0] + main()[2] - 1, main()[1] + 1, 1, main()[3] - 1]} />
            <Rect block={[main()[0], main()[1] + main()[3] - 1, main()[2] - 1, 1]} />
          </g>
        </Show>
        <g class="block-bot-eyes">
          <Rect block={looks().left} />
          <Rect block={looks().right} />
        </g>
        <Show when={looks().left[3] > 1}>
          <g class="block-bot-glint">
            <Rect block={[looks().left[0], looks().left[1], 1, 1]} />
            <Rect block={[looks().right[0], looks().right[1], 1, 1]} />
          </g>
        </Show>
        <Show when={looks().mouth}>
          {(mouth) => (
            <g class="block-bot-mouth">
              <Rect block={mouth()} />
            </g>
          )}
        </Show>
      </g>
    </svg>
  );
}

function Rect(props: { block: Block }): JSX.Element {
  return <rect x={props.block[0]} y={props.block[1]} width={props.block[2]} height={props.block[3]} />;
}
