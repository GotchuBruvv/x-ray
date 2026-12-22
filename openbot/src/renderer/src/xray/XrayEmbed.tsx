import { Button } from "@openbot/ui";
import { createEffect, createSignal, onCleanup, onSettled, Show, untrack } from "solid-js";
import type { XrayPage } from "../../../xray-pages";

const PARTITION = "persist:xray";

export function currentXrayTheme(): "dark" | "light" {
  return document.documentElement.dataset.openbotColorScheme === "light" ? "light" : "dark";
}

/** One view of X-RAY's own interface. The main process lets nothing else into a webview. */
export function XrayEmbed(props: { page: XrayPage | undefined }) {
  const [problem, setProblem] = createSignal<string | null>(null);
  let place: HTMLDivElement | undefined;

  /** A page keeps the size it was opened with when only its place changes, so it is told the size in pixels each time. */
  function fit(): void {
    const view = place?.firstElementChild;
    if (!(view instanceof HTMLElement) || !place?.clientWidth) return;
    view.style.width = `${place.clientWidth}px`;
    view.style.height = `${place.clientHeight}px`;
  }

  let attempt = 0;
  async function load(): Promise<void> {
    const host = window.xrayHost;
    if (!host) return;
    const own = ++attempt;
    const current = () => own === attempt && place !== undefined;
    setProblem(null);
    try {
      await host.setTheme(currentXrayTheme());
      const info = await host.info();
      if (!info.url) throw new Error(info.problem ?? "X-RAY's pages did not start.");
      const page = untrack(() => props.page);
      if (page) await host.open(page);
      if (!current()) return;
      const view = document.createElement("webview");
      view.setAttribute("partition", PARTITION);
      view.setAttribute("src", info.url);
      view.className = "xray-frame-view";
      place?.replaceChildren(view);
      fit();
    } catch (error) {
      if (current()) setProblem(error instanceof Error ? error.message : String(error));
    }
  }

  createEffect(
    () => props.page,
    (page) => {
      if (page) void window.xrayHost?.open(page).catch(() => undefined);
    },
  );
  onSettled(() => {
    void load();
    const size = new ResizeObserver(fit);
    if (place) size.observe(place);
    return () => size.disconnect();
  });
  onCleanup(() => {
    attempt += 1;
    place?.replaceChildren();
    place = undefined;
  });

  return (
    <>
      <Show when={problem()}>
        {(text) => (
          <div class="xray-frame-problem" role="alert">
            <p>{text()}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}
      </Show>
      <div class="xray-frame-place" ref={(element) => (place = element)} />
    </>
  );
}
