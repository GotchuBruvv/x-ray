import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ screen: {} }));

const { boundsOnOtherScreen, scaleWithWindow, windowScale } = await import("./window-fit");

const large = { x: 0, y: 0, width: 2560, height: 1392 };
const laptop = { x: 2560, y: 0, width: 1707, height: 1019 };
const small = { x: -1920, y: 184, width: 1920, height: 1032 };
const minimum = { width: 720, height: 480 };

const inside = (window: typeof large, screen: typeof large) =>
  window.x >= screen.x &&
  window.y >= screen.y &&
  window.x + window.width <= screen.x + screen.width &&
  window.y + window.height <= screen.y + screen.height;

describe("boundsOnOtherScreen", () => {
  it("keeps the share of the screen and stays on it", () => {
    for (const to of [laptop, small]) {
      const next = boundsOnOtherScreen(
        { x: to.x + 200, y: to.y + 90, width: 2048, height: 1200 },
        large,
        to,
        minimum,
        null,
      );
      expect(next.width / to.width).toBeCloseTo(0.8, 2);
      expect(inside(next, to)).toBe(true);
    }
  });

  it("comes back to the size it had", () => {
    const there = boundsOnOtherScreen({ x: 2600, y: 20, width: 1600, height: 1000 }, large, laptop, minimum, null);
    const back = boundsOnOtherScreen({ ...there, x: 300 }, laptop, large, minimum, null);
    expect(Math.abs(back.width - 1600)).toBeLessThan(3);
    expect(Math.abs(back.height - 1000)).toBeLessThan(3);
  });

  it("stays under the hand that drags it", () => {
    const grip = { x: 3600, y: 10 };
    const before = { x: 2700, y: 5, width: 1800, height: 1000 };
    const next = boundsOnOtherScreen(before, large, laptop, minimum, grip);
    expect((grip.x - next.x) / next.width).toBeCloseTo(0.5, 1);
  });

  it("never goes below the smallest size, or above the screen", () => {
    expect(boundsOnOtherScreen({ x: 0, y: 0, width: 720, height: 480 }, large, laptop, minimum, null)).toMatchObject({
      width: 720,
      height: 480,
    });
    const next = boundsOnOtherScreen({ x: 0, y: 0, width: 4000, height: 3000 }, large, small, minimum, null);
    expect(next).toEqual(small);
  });
});

describe("windowScale", () => {
  it("leaves a window with room as it is, and draws a small one smaller, down to a size one can read", () => {
    expect(windowScale({ width: 2560, height: 1528 })).toBe(1);
    expect(windowScale({ width: 1280, height: 680 })).toBe(1);
    expect(windowScale({ width: 1093, height: 575 })).toBeCloseTo(0.88, 5);
    expect(windowScale({ width: 911, height: 485 })).toBe(0.75);
    expect(windowScale({ width: 480, height: 640 })).toBe(0.75);
    expect(windowScale({ width: 0, height: 0 })).toBe(1);
  });

  const fake = () => {
    const [on, heard] = [new Map<string, () => void>(), new Map<string, () => void>()];
    const at = { size: { width: 1400, height: 900 }, zoom: 1 };
    const setZoomMode = vi.fn();
    const window = {
      on: (name: string, act: () => void) => on.set(name, act),
      isDestroyed: () => false,
      isMinimized: () => false,
      getContentBounds: () => at.size,
      webContents: {
        setZoomMode,
        getZoomFactor: () => at.zoom,
        setZoomFactor: (next: number) => (at.zoom = next),
        on: (name: string, act: () => void) => heard.set(name, act),
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: only the few parts that are used
    return { at, on, heard, setZoomMode, window: window as any };
  };

  it("follows the window and the size that the person chose", () => {
    const { at, on, heard, setZoomMode, window } = fake();
    let chosen = 1;
    const apply = scaleWithWindow(window, (scale) => scale * chosen);
    expect(setZoomMode).toHaveBeenCalledWith("isolated");
    at.size = { width: 911, height: 485 };
    on.get("resize")?.();
    expect(at.zoom).toBe(0.75);
    chosen = 1.2;
    apply();
    expect(at.zoom).toBeCloseTo(0.9, 5);
    at.size = { width: 1400, height: 900 };
    heard.get("did-navigate")?.();
    expect(at.zoom).toBe(1.2);
  });

  it("keeps what the zoom keys changed in a window of its own, also on its next page", () => {
    const { at, on, heard, window } = fake();
    scaleWithWindow(window);
    at.zoom = 1.2;
    at.size = { width: 911, height: 485 };
    on.get("resize")?.();
    expect(at.zoom).toBeCloseTo(0.9, 5);
    at.zoom = 1;
    heard.get("did-navigate")?.();
    expect(at.zoom).toBeCloseTo(0.9, 5);
  });
});
