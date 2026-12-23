import { expect, it } from "vitest";
import { createEar, meansStop, pauseAfter } from "./hearing";

it("waits for a pause after speech, and gives up when nobody speaks", () => {
  const ear = createEar(() => 1000, 5000);
  const run = (level: number, from: number, to: number) => {
    let last = "";
    for (let now = from; now < to; now += 50) last = ear.hear(level, now);
    return last;
  };
  expect(run(0, 100, 3000)).toBe("go on");
  expect(run(0.5, 3000, 3100)).toBe("go on");
  expect(ear.spoke).toBe(false); // a click of the mouse is no speech
  expect(run(0, 3100, 3500)).toBe("go on");
  expect(run(0.5, 3500, 4200)).toBe("go on");
  expect(ear.spoke).toBe(true);
  expect(run(0, 4200, 5000)).toBe("go on");
  expect(run(0, 5000, 5300)).toBe("done");
  const other = createEar(() => 1000, 5000);
  let last = "";
  for (let now = 100; now < 5300; now += 50) last = other.hear(0, now);
  expect(last).toBe("nothing");
});

it("hears how people stop something, and nothing else", () => {
  for (const text of ["Stop.", "stop it", "No, wait!", "Cancel that", "okay, stop"]) expect(meansStop(text), text).toBe(true);
  for (const text of ["Yes", "allow it", "nobody", "stopwatch", "No you should open the other window and then type hello"]) expect(meansStop(text), text).toBe(false);
});

it("waits longer when a sentence is not finished", () => {
  expect(pauseAfter("Open Calculator.")).toBeLessThan(700);
  expect(pauseAfter("Open Calculator and then")).toBeGreaterThan(1200);
  expect(pauseAfter("")).toBeGreaterThan(pauseAfter("Open Calculator"));
});
