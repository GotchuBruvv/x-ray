import type { JSX } from "@solidjs/web";

/** Small pixel pictures in the look of the bots. They stand where the original app shows emoji. */
const PIXELS = {
  hi: { w: 7, h: 5, d: "M0 0h1v1h-1zM4 0h1v1h-1zM6 0h1v1h-1zM0 1h1v1h-1zM4 1h1v1h-1zM0 2h5v1h-5zM6 2h1v1h-1zM0 3h1v1h-1zM4 3h1v1h-1zM6 3h1v1h-1zM0 4h1v1h-1zM4 4h1v1h-1zM6 4h1v1h-1z" },
  wave: { w: 11, h: 10, d: "M0 0h2v1h-2zM9 0h2v1h-2zM0 1h3v1h-3zM8 1h3v1h-3zM1 2h9v1h-9zM2 3h7v1h-7zM2 4h1v1h-1zM4 4h3v1h-3zM8 4h1v1h-1zM2 5h1v1h-1zM4 5h3v1h-3zM8 5h1v1h-1zM2 6h7v1h-7zM1 7h9v1h-9zM0 8h3v1h-3zM8 8h3v1h-3zM0 9h2v1h-2zM9 9h2v1h-2z" },
  heart: { w: 7, h: 6, d: "M1 0h2v1h-2zM4 0h2v1h-2zM0 1h7v1h-7zM0 2h7v1h-7zM1 3h5v1h-5zM2 4h3v1h-3zM3 5h1v1h-1z" },
  smile: { w: 7, h: 5, d: "M1 0h1v1h-1zM5 0h1v1h-1zM1 1h1v1h-1zM5 1h1v1h-1zM0 3h1v1h-1zM6 3h1v1h-1zM1 4h5v1h-5z" },
  grin: { w: 7, h: 5, d: "M1 0h1v1h-1zM5 0h1v1h-1zM1 1h1v1h-1zM5 1h1v1h-1zM0 2h7v1h-7zM0 3h1v1h-1zM6 3h1v1h-1zM1 4h5v1h-5z" },
  cheer: { w: 7, h: 7, d: "M0 0h1v1h-1zM3 0h1v1h-1zM6 0h1v1h-1zM1 1h1v1h-1zM3 1h1v1h-1zM5 1h1v1h-1zM0 3h2v1h-2zM5 3h2v1h-2zM1 5h1v1h-1zM3 5h1v1h-1zM5 5h1v1h-1zM0 6h1v1h-1zM3 6h1v1h-1zM6 6h1v1h-1z" },
  bolt: { w: 5, h: 6, d: "M3 0h2v1h-2zM2 1h2v1h-2zM1 2h4v1h-4zM2 3h2v1h-2zM1 4h2v1h-2zM0 5h2v1h-2z" },
  spark: { w: 5, h: 5, d: "M2 0h1v1h-1zM2 1h1v1h-1zM0 2h5v1h-5zM2 3h1v1h-1zM2 4h1v1h-1z" },
} as const;

export type PixelName = keyof typeof PIXELS;

export function PixelPicture(props: { name: PixelName }): JSX.Element {
  const picture = () => PIXELS[props.name];
  return (
    <svg
      class="pixel-picture"
      viewBox={`0 0 ${picture().w} ${picture().h}`}
      fill="currentColor"
      shape-rendering="crispEdges"
      aria-hidden="true"
    >
      <path d={picture().d} />
    </svg>
  );
}
