const NS = "http://www.w3.org/2000/svg";
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** The threshold of each cell, as a small picture that the filter repeats. */
function thresholds(cell: number): string {
  const size = BAYER.length * cell;
  const cells = BAYER.flatMap((row, y) =>
    row.map((value, x) => {
      const grey = Math.round(((value + 0.5) / 16) * 255);
      return `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}" fill="rgb(${grey},${grey},${grey})"/>`;
    }),
  ).join("");
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="${NS}" width="${size}" height="${size}" shape-rendering="crispEdges">${cells}</svg>`)}`;
}

function element(name: string, attributes: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

/** A pixel is either there or not, so that the edge of a bot goes in steps instead of a smooth line. */
function hardEdge(source: string, result: string): SVGElement {
  const transfer = element("feComponentTransfer", { in: source, result });
  transfer.append(element("feFuncA", { type: "discrete", tableValues: "0 1" }));
  return transfer;
}

/** The eyes become black. They are white in the drawing: all three channels are high there, and not in the coloured body. */
function eyes(grow: number): SVGElement[] {
  const channel = (index: number, result: string): SVGElement => {
    const row = [0, 1, 2].map((other) => (other === index ? 1 : 0)).join(" ");
    return element("feColorMatrix", {
      in: "colourSamples",
      type: "matrix",
      values: `${row} 0 0 ${row} 0 0 ${row} 0 0 0 0 0 1 0`,
      result,
    });
  };
  return [
    channel(0, "red"),
    channel(1, "green"),
    channel(2, "blue"),
    element("feBlend", { in: "red", in2: "green", mode: "darken", result: "lower" }),
    element("feBlend", { in: "lower", in2: "blue", mode: "darken", result: "lowest" }),
    // the lowest channel becomes the opacity of ink: nothing below 0.68, everything above 0.75
    element("feColorMatrix", {
      in: "lowest",
      type: "matrix",
      values: "0 0 0 0 .02 0 0 0 0 .02 0 0 0 0 .02 14 0 0 0 -9.5",
      result: "eyeSamples",
    }),
    element("feMorphology", { in: "eyeSamples", operator: "dilate", radius: grow, result: "eyes" }),
  ];
}

/**
 * Grey, then one sample for each cell of the grid, then an ordered dither to three tones of bone, with eyes of ink. It works on
 * the drawn bot, so the bots keep their shapes, faces and movements.
 */
function ditherFilter(id: string, cell: number): SVGElement {
  const filter = element("filter", {
    id,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    "color-interpolation-filters": "sRGB",
  });
  const size = BAYER.length * cell;
  const middle = Math.floor(cell / 2);
  const grow = Math.max(1, middle);
  const tones = "0.4 0.68 0.95";
  filter.append(
    element("feColorMatrix", {
      in: "SourceGraphic",
      type: "matrix",
      values: ".45 .5 .15 0 -.08 .45 .5 .15 0 -.08 .45 .5 .15 0 -.08 0 0 0 1 0",
      result: "grey",
    }),
    element("feFlood", { x: middle, y: middle, width: 1, height: 1, "flood-color": "#fff", result: "point" }),
    element("feOffset", { in: "point", x: 0, y: 0, width: cell, height: cell, dx: 0, dy: 0, result: "pointCell" }),
    element("feTile", { in: "pointCell", result: "points" }),
    element("feComposite", { in: "grey", in2: "points", operator: "in", result: "softSamples" }),
    hardEdge("softSamples", "samples"),
    element("feComposite", { in: "SourceGraphic", in2: "points", operator: "in", result: "softColours" }),
    hardEdge("softColours", "colourSamples"),
    element("feMorphology", { in: "samples", operator: "dilate", radius: grow, result: "pixels" }),
    element("feImage", { href: thresholds(cell), x: 0, y: 0, width: size, height: size, result: "bayerCell" }),
    element("feTile", { in: "bayerCell", result: "bayer" }),
    element("feComposite", {
      in: "pixels",
      in2: "bayer",
      operator: "arithmetic",
      k1: 0,
      k2: 1,
      k3: 0.28,
      k4: -0.14,
      result: "mixed",
    }),
  );
  const levels = element("feComponentTransfer", { in: "mixed", result: "tones" });
  for (const channel of ["feFuncR", "feFuncG", "feFuncB"])
    levels.append(element(channel, { type: "discrete", tableValues: tones }));
  filter.append(
    levels,
    element("feComposite", { in: "tones", in2: "pixels", operator: "in", result: "body" }),
    ...eyes(grow),
    element("feComposite", { in: "eyes", in2: "body", operator: "over", result: "bot" }),
    // the outline keeps the colour of the bot, in the same pixels
    element("feMorphology", { in: "colourSamples", operator: "dilate", radius: grow, result: "colourPixels" }),
    element("feColorMatrix", { in: "colourPixels", type: "saturate", values: 1.35, result: "colour" }),
    element("feMorphology", { in: "pixels", operator: "erode", radius: cell, result: "inside" }),
    element("feComposite", { in: "colour", in2: "inside", operator: "out", result: "outline" }),
    element("feComposite", { in: "outline", in2: "bot", operator: "over" }),
  );
  return filter;
}

/** Adds the filters that skin.css uses for the bots. */
export function addDitherFilters(): void {
  const holder = element("svg", { width: 0, height: 0, "aria-hidden": "true" });
  holder.style.position = "absolute";
  // odd sizes only: the pixels are grown evenly from their middle
  holder.append(...[3, 5, 7].map((cell) => ditherFilter(`xray-dither-${cell}`, cell)));
  document.body.append(holder);
}
