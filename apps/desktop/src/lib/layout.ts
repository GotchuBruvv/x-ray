/** Persisted, configurable layout and dashboard preferences (ink-and-bone structure). */
export type Density = "comfortable" | "compact";
export type MapDetail = "simple" | "compact" | "balanced" | "detailed";
export type HomeWidgets = {
  actions: boolean;
  activeBuilds: boolean;
  limits: boolean;
  earlier: boolean;
  schedules: boolean;
  recordings: boolean;
  watching: boolean;
};

export interface LayoutPrefs {
  sidebarCollapsed: boolean;
  density: Density;
  mapDetail: MapDetail;
  /** false until the person chooses a level, so that a new usual level reaches everyone else */
  mapChosen: boolean;
  defaultTab: string;
  inspectorWidth: number;
  buildWidth: number;
  timelineHeight: number;
  planHeightPct: number;
  homeWidgets: HomeWidgets;
  /** the order of the panels on Home */
  homeOrder: (keyof HomeWidgets)[];
  /** pages that the menu leaves out; Home, Build and Settings always stay */
  hiddenPages: string[];
}
/** Every page and its name, in the order of the menu */
export const PAGES: [string, string][] = [["home", "Home"], ["graph", "Map"], ["usage", "Usage"], ["pc", "Whole PC"], ["hardware", "AI computer use"], ["connectors", "Connectors"], ["schedule", "Schedule"], ["phone", "Phone"], ["settings", "Settings"]];
export const FIXED_PAGES = ["home", "settings"];

const KEY = "xray.layout.v1";

export const DEFAULT_LAYOUT: LayoutPrefs = {
  sidebarCollapsed: false,
  density: "comfortable",
  mapDetail: "simple",
  mapChosen: false,
  defaultTab: "home",
  inspectorWidth: 344,
  buildWidth: 520,
  timelineHeight: 190,
  planHeightPct: 48,
  homeWidgets: {
    actions: true,
    activeBuilds: true,
    limits: true,
    earlier: true,
    schedules: true,
    recordings: true,
    watching: true,
  },
  homeOrder: ["actions", "activeBuilds", "limits", "earlier", "schedules", "recordings", "watching"],
  hiddenPages: [],
};

export function movePanel(order: (keyof HomeWidgets)[], key: keyof HomeWidgets, by: -1 | 1) {
  const from = order.indexOf(key), to = from + by;
  if (from < 0 || to < 0 || to >= order.length) return order;
  const next = [...order]; [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export const clamp = (v: number, min: number, max: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : min;

export function loadLayout(): LayoutPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!raw || typeof raw !== "object") return DEFAULT_LAYOUT;
    const hw = raw.homeWidgets && typeof raw.homeWidgets === "object" ? raw.homeWidgets : {};
    return {
      sidebarCollapsed: raw.sidebarCollapsed === true,
      density: raw.density === "compact" ? "compact" : "comfortable",
      mapDetail: raw.mapDetail === "detailed" || raw.mapDetail === "balanced" || (raw.mapChosen === true && raw.mapDetail === "compact") ? raw.mapDetail : "simple",
      mapChosen: raw.mapChosen === true,
      defaultTab: typeof raw.defaultTab === "string" && PAGES.some(([p]) => p === raw.defaultTab) ? raw.defaultTab : "home",
      inspectorWidth: clamp(Number(raw.inspectorWidth ?? DEFAULT_LAYOUT.inspectorWidth), 260, 640),
      buildWidth: clamp(Number(raw.buildWidth ?? DEFAULT_LAYOUT.buildWidth), 360, 6000),
      timelineHeight: clamp(Number(raw.timelineHeight ?? DEFAULT_LAYOUT.timelineHeight), 92, 420),
      planHeightPct: clamp(Number(raw.planHeightPct ?? DEFAULT_LAYOUT.planHeightPct), 24, 76),
      homeWidgets: {
        actions: hw.actions !== false,
        activeBuilds: hw.activeBuilds !== false,
        limits: hw.limits !== false,
        earlier: hw.earlier !== false,
        schedules: hw.schedules !== false,
        recordings: hw.recordings !== false,
        watching: hw.watching !== false,
      },
      homeOrder: [...new Set([...(Array.isArray(raw.homeOrder) ? raw.homeOrder : []), ...DEFAULT_LAYOUT.homeOrder])].filter((k): k is keyof HomeWidgets => DEFAULT_LAYOUT.homeOrder.includes(k)),
      hiddenPages: Array.isArray(raw.hiddenPages) ? raw.hiddenPages.filter((p: unknown) => typeof p === "string" && !FIXED_PAGES.includes(p)) : [],
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function saveLayout(next: LayoutPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* ignore storage errors */ }
  applyLayoutAttrs(next);
}

export function applyLayoutAttrs(layout: LayoutPrefs) {
  if (typeof document === "undefined") return;
  const ds = document.documentElement.dataset;
  ds.density = layout.density;
  ds.sidebar = layout.sidebarCollapsed ? "collapsed" : "open";
}

export function resetLayout(): LayoutPrefs {
  try {
    localStorage.removeItem(KEY);
  } catch { /* ignore */ }
  applyLayoutAttrs(DEFAULT_LAYOUT);
  return DEFAULT_LAYOUT;
}
