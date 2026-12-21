/** Persisted, configurable layout and dashboard preferences (ink-and-bone structure). */
export type Density = "comfortable" | "compact";
export type MapDetail = "compact" | "balanced" | "detailed";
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
  defaultTab: string;
  inspectorWidth: number;
  buildWidth: number;
  timelineHeight: number;
  planHeightPct: number;
  homeWidgets: HomeWidgets;
}

const KEY = "xray.layout.v1";

export const DEFAULT_LAYOUT: LayoutPrefs = {
  sidebarCollapsed: false,
  density: "comfortable",
  mapDetail: "compact",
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
};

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
      mapDetail: raw.mapDetail === "detailed" || raw.mapDetail === "balanced" ? raw.mapDetail : "compact",
      defaultTab: typeof raw.defaultTab === "string" && raw.defaultTab !== "compare" ? raw.defaultTab : "home",
      inspectorWidth: clamp(Number(raw.inspectorWidth ?? DEFAULT_LAYOUT.inspectorWidth), 260, 640),
      buildWidth: clamp(Number(raw.buildWidth ?? DEFAULT_LAYOUT.buildWidth), 360, 920),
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
