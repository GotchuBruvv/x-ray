import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";

/** A page that the app around the shared interface adds to a menu. */
export interface AppPage {
  id: string;
  label: string;
  icon: () => JSX.Element;
  current: () => boolean;
  open: () => void;
  /** something runs there, or waits for the person */
  mark?: () => "run" | "ask" | undefined;
}

export interface AppPages {
  /** above the agents, below the agents, in the marketplace, and in the settings */
  first: readonly AppPage[];
  after: readonly AppPage[];
  marketplace: readonly AppPage[];
  settings: readonly AppPage[];
}

const NONE: AppPages = { first: [], after: [], marketplace: [], settings: [] };
const [appPages, setAppPagesSignal] = createSignal<AppPages>(NONE);

export { appPages };
export function setAppPages(pages: AppPages): void {
  setAppPagesSignal(() => pages);
}

const EXPANDED_KEY = "xray.railExpanded";
function readExpanded(): boolean {
  try {
    return localStorage.getItem(EXPANDED_KEY) === "1";
  } catch {
    return false;
  }
}
const [railExpanded, setRailExpandedSignal] = createSignal(readExpanded());

/** Whether the menu shows the names of its pages beside their icons. */
export { railExpanded };
export function setRailExpanded(expanded: boolean): void {
  setRailExpandedSignal(expanded);
  try {
    localStorage.setItem(EXPANDED_KEY, expanded ? "1" : "0");
  } catch {
    // The choice then holds until the app closes.
  }
}
