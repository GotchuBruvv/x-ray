import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";

/** A page that the app around the shared interface adds to a menu. */
export interface AppPage {
  id: string;
  label: string;
  icon: () => JSX.Element;
  current: () => boolean;
  open: () => void;
  /** opens it in a window of its own */
  openWindow?: () => void;
  /** something runs there, or waits for the person */
  mark?: () => "run" | "ask" | undefined;
}

export interface AppPages {
  /** above the agents, below the agents, in the marketplace, and in the settings */
  first: readonly AppPage[];
  after: readonly AppPage[];
  /** behind the button with three dots */
  more: readonly AppPage[];
  marketplace: readonly AppPage[];
  settings: readonly AppPage[];
}

const NONE: AppPages = { first: [], after: [], more: [], marketplace: [], settings: [] };
const [appPages, setAppPagesSignal] = createSignal<AppPages>(NONE);

export { appPages };
export function setAppPages(pages: AppPages): void {
  setAppPagesSignal(() => pages);
}

const PINNED_KEY = "xray.railPinned";
function readPinned(): readonly string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(PINNED_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
const [pinnedAppPages, setPinnedAppPages] = createSignal<readonly string[]>(readPinned());

/** Pages behind the three dots that the person also wants in the menu itself. */
export { pinnedAppPages };
export function pinAppPage(id: string, pinned: boolean): void {
  const next = [...readPinned().filter((kept) => kept !== id), ...(pinned ? [id] : [])];
  setPinnedAppPages(next);
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(next));
  } catch {
    // The choice then holds until the app closes.
  }
}

const EXPANDED_KEY = "xray.railExpanded";
function readExpanded(): boolean {
  try {
    return localStorage.getItem(EXPANDED_KEY) !== "0";
  } catch {
    return true;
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

/** The avatar seed of the app's own Build Manager, which gets a star in the list. The same as BUILD_MANAGER_SEED in src/xray-pages.ts. */
export const STARRED_SEED = "xray-build-manager";
