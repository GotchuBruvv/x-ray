import {
  type AppAppearance,
  type AppAppearancePreference,
  DEFAULT_APP_APPEARANCE,
  DEFAULT_TRANSPARENT_WINDOW,
  selectedThemePalette,
} from "@openbot/contracts/app-appearance";
import { type BrowserWindow, nativeTheme } from "electron";

const LIGHT_WINDOW_BACKGROUND = "#f2f2ee";
/** The strip at the top of the main window on Windows. The page leaves this height free: env(titlebar-area-height) in skin.css. */
const TITLE_BAR_HEIGHT = 36;
const INK = "#050505";

const GLASS_VIBRANCY = "under-window";

const NATIVE_FRAME_FOLLOWS_THEME = process.platform === "win32";

let current: AppAppearancePreference = {
  appearance: DEFAULT_APP_APPEARANCE,
  transparentWindow: DEFAULT_TRANSPARENT_WINDOW,
  palette: null,
  palettes: [],
  chatBackgroundLight: null,
  chatBackgroundDark: null,
  interfaceFont: null,
  codeFont: null,
};
const listeners = new Set<() => void>();

export function setWindowAppearance(preference: AppAppearancePreference): void {
  current = { ...preference };
  const appearance = selectedThemePalette(preference)?.scheme ?? preference.appearance;
  nativeTheme.themeSource = preference.transparentWindow || NATIVE_FRAME_FOLLOWS_THEME ? appearance : "system";
  for (const listener of listeners) listener();
}

export function windowBackgroundColor(darkColor: string): string {
  const palette = selectedThemePalette(current);
  if (palette !== null) return palette.colors.canvas.slice(0, 7);
  const dark = current.appearance === "system" ? nativeTheme.shouldUseDarkColors : current.appearance === "dark";
  return dark ? darkColor : LIGHT_WINDOW_BACKGROUND;
}

export function followAppearance(window: BrowserWindow, darkColor: string): void {
  const update = () => {
    if (!window.isDestroyed()) window.setBackgroundColor(windowBackgroundColor(darkColor));
  };
  follow(window, update);
}

export function setInitialNativeFrameTheme(appearance: AppAppearance): void {
  if (NATIVE_FRAME_FOLLOWS_THEME) nativeTheme.themeSource = appearance;
}

export function setInitialWindowGlass(transparentWindow: boolean): void {
  current = { ...current, transparentWindow };
}

export function glassWindowOptions(
  darkColor: string,
): { vibrancy: typeof GLASS_VIBRANCY } | { backgroundColor: string } {
  return current.transparentWindow
    ? { vibrancy: GLASS_VIBRANCY }
    : { backgroundColor: windowBackgroundColor(darkColor) };
}

function titleBarOverlay(): { color: string; symbolColor: string; height: number } {
  const color = windowBackgroundColor(INK);
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  return { color, symbolColor: red * 0.3 + green * 0.6 + blue * 0.1 > 128 ? "#1c1c1a" : "#e8e8e3", height: TITLE_BAR_HEIGHT };
}

/** Windows' own title bar has a grey of its own in every theme. This one has the colour of the app and changes with it. */
export function ownTitleBar(): { titleBarStyle: "hidden"; titleBarOverlay: ReturnType<typeof titleBarOverlay> } | object {
  return process.platform === "win32" ? { titleBarStyle: "hidden", titleBarOverlay: titleBarOverlay() } : {};
}

export function followTitleBar(window: BrowserWindow): void {
  if (process.platform !== "win32") return;
  follow(window, () => {
    if (!window.isDestroyed()) window.setTitleBarOverlay(titleBarOverlay());
  });
}

export function followWindowGlass(window: BrowserWindow, darkColor: string): void {
  let glass = current.transparentWindow;
  const update = () => {
    if (window.isDestroyed()) return;
    if (current.transparentWindow !== glass) {
      glass = current.transparentWindow;
      window.setVibrancy(glass ? GLASS_VIBRANCY : null);
    }
    window.setBackgroundColor(glass ? "#00000000" : windowBackgroundColor(darkColor));
  };
  update();
  follow(window, update);
}

function follow(window: BrowserWindow, update: () => void): void {
  nativeTheme.on("updated", update);
  listeners.add(update);
  window.once("closed", () => {
    nativeTheme.off("updated", update);
    listeners.delete(update);
  });
}
