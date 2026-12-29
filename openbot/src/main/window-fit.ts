import type { BrowserWindow, Rectangle } from "electron";
import { screen } from "electron";

interface Size {
  width: number;
  height: number;
}

/**
 * The place for a window that came from one screen to another: it takes the same share of the new screen as of the old
 * one, so it never hangs over the edge. `grip` is where the person holds it; that point of the window stays there.
 */
export function boundsOnOtherScreen(
  bounds: Rectangle,
  from: Size,
  to: Rectangle,
  minimum: Size,
  grip: { x: number; y: number } | null,
): Rectangle {
  const share = (length: number, before: number, now: number, least: number) =>
    Math.min(now, Math.max(least, Math.round(Math.min(1, length / before) * now)));
  const width = share(bounds.width, from.width, to.width, minimum.width);
  const height = share(bounds.height, from.height, to.height, minimum.height);
  const x = grip ? grip.x - ((grip.x - bounds.x) / bounds.width) * width : bounds.x + (bounds.width - width) / 2;
  const inside = (at: number, start: number, room: number) => Math.round(Math.max(start, Math.min(at, start + room)));
  return {
    x: inside(x, to.x, to.width - width),
    y: inside(bounds.y, to.y, to.height - height),
    width,
    height,
  };
}

/** From this size on (of the content, at the usual zoom) every page has room for all of its parts. */
const FULL_LAYOUT: Size = { width: 1080, height: 660 };
const SMALLEST_SCALE = 0.75;

/** How large everything is drawn in a window of this size: smaller on a small screen, so that the same parts fit on it. */
export function windowScale(content: Size): number {
  if (content.width <= 0 || content.height <= 0) return 1;
  const share = Math.min(1, content.width / FULL_LAYOUT.width, content.height / FULL_LAYOUT.height);
  return Math.max(SMALLEST_SCALE, Math.round(share * 50) / 50); // in steps, so that a resize does not lay out every pixel again
}

/**
 * Keeps the scale of a window in step with its size. `chosen` adds the size from the settings to it; a window without
 * that keeps what the person changed in it with the zoom keys. Returns what applies it again after the choice changed.
 */
export function scaleWithWindow(window: BrowserWindow, chosen?: (scale: number) => number): () => void {
  // by default Chromium shares the zoom among all windows of one origin, and each of these has a size of its own
  window.webContents.setZoomMode("isolated");
  let last = 1;
  let own = 1;
  const apply = (page?: "new") => {
    if (window.isDestroyed() || window.isMinimized()) return;
    const now = window.webContents.getZoomFactor();
    if (!chosen && page !== "new" && Math.abs(now - last) > 0.001) own *= now / last;
    const scale = windowScale(window.getContentBounds());
    const zoom = chosen ? chosen(scale) : scale * own;
    last = zoom;
    if (Math.abs(now - zoom) > 0.001) window.webContents.setZoomFactor(zoom);
  };
  window.on("resize", () => apply());
  window.on("restore", () => apply());
  window.webContents.on("did-navigate", () => apply("new"));
  return () => apply();
}

const SETTLE_MS = 200;

/**
 * Windows keeps the size of a window that is moved to another screen, also when it is larger than that screen. This gives
 * it a size that suits the new one, once the person lets go of it. Only Windows says when that is.
 */
export function followScreens(window: BrowserWindow): void {
  if (process.platform !== "win32") return;
  const displayOf = () => screen.getDisplayMatching(window.getBounds());
  let last = displayOf();
  let held = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Beside another window or in a corner, Windows has chosen the size itself. */
  const plain = () => {
    if (window.isMaximized() || window.isMinimized() || window.isFullScreen()) return false;
    const [now, normal] = [window.getBounds(), window.getNormalBounds()];
    return Math.abs(now.width - normal.width) < 3 && Math.abs(now.height - normal.height) < 3;
  };
  const settle = (dragged: boolean) => {
    if (window.isDestroyed() || held || !plain()) return;
    // a large window still lies mostly on the old screen when the person lets go of it on a smaller one
    const cursor = dragged ? screen.getCursorScreenPoint() : null;
    const at = window.getBounds();
    const grip =
      cursor && cursor.x >= at.x && cursor.y >= at.y && cursor.x < at.x + at.width && cursor.y < at.y + at.height
        ? cursor
        : null;
    const display = grip ? screen.getDisplayNearestPoint(grip) : displayOf();
    const before = last;
    last = display;
    if (display.id === before.id) return;
    const [width = 0, height = 0] = window.getMinimumSize();
    const next = boundsOnOtherScreen(at, before.workArea, display.workArea, { width, height }, grip);
    window.setBounds(next);
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => settle(false), SETTLE_MS);
  };

  window.on("will-move", () => {
    held = true;
  });
  window.on("moved", () => {
    held = false;
    clearTimeout(timer);
    settle(true);
  });
  // with the keys, by another program, or because a screen was taken away
  window.on("move", () => {
    if (!held) later();
  });
  window.on("restore", later);
  window.on("unmaximize", later);
  window.once("closed", () => clearTimeout(timer));
}
