import { expect, it } from "vitest";
import { meansStop } from "@openbot/contracts/spoken-languages";
import { createEar, pauseAfter, RATE } from "./hearing";

/** a hum as loud as asked, in decibels */
const sound = (db: number, ms: number) => {
  const amplitude = 10 ** (db / 20) * Math.SQRT2;
  return Array.from({ length: Math.round((ms / 1000) * (RATE / 1024)) }, () => Float32Array.from({ length: 1024 }, (_, n) => amplitude * Math.sin(n / 3)));
};
const play = (ear: ReturnType<typeof createEar>, blocks: Float32Array[]) => blocks.map((block) => ear.hear(block).said).filter((said) => said !== null);
const ms = (said: readonly Float32Array[] | undefined) => ((said?.length ?? 0) * 1024 * 1000) / RATE;

it.each([["loud", -20, -55], ["quiet", -46, -72], ["in a noisy room", -22, -38]])("hears a %s voice, sentence after sentence, without a break", (_name, voice, room) => {
  const ear = createEar(() => 500);
  const said = play(ear, [...sound(room, 1500), ...sound(voice, 1200), ...sound(room, 900), ...sound(voice, 800), ...sound(room, 900)]);
  expect(said).toHaveLength(2);
  expect(ms(said[0])).toBeGreaterThan(1200 + 300); // with a little from before the first word
  expect(ms(said[1])).toBeGreaterThan(800 + 300);
});

it("hears somebody who speaks already when the microphone opens", () => {
  expect(play(createEar(() => 500), [...sound(-24, 1500), ...sound(-58, 800)])).toHaveLength(1);
});

it("takes no click, no silence and no steady hum for speech, and keeps no endless recording of them", () => {
  const ear = createEar(() => 500);
  expect(play(ear, [...sound(-60, 2000), ...sound(-20, 64), ...sound(-60, 3000), ...sound(-100, 1000)])).toHaveLength(0);
  expect(ms(ear.blocks)).toBeLessThan(700);
  expect(play(createEar(() => 500), sound(-40, 20_000))).toHaveLength(0);
});

it("does not let a video that talks on and on fill the memory", () => {
  expect(play(createEar(() => 500, 5000), [...sound(-60, 1000), ...sound(-20, 11_000)]).length).toBeGreaterThanOrEqual(2);
});

it("hears how people stop something, and nothing else", () => {
  for (const text of ["Stop.", "stop it", "No, stop!", "Stop stop stop", "Stop everything now", "Cancel that", "okay, stop"]) expect(meansStop(text), text).toBe(true);
  for (const text of ["No, the other one", "Wait", "No, make it green", "Stop scrolling", "Yes", "allow it", "nobody", "stopwatch", "No you should open the other window and then type hello"]) expect(meansStop(text), text).toBe(false);
});

it("waits longer when a sentence is not finished", () => {
  expect(pauseAfter("Open Calculator.")).toBeLessThan(700);
  expect(pauseAfter("Open Calculator and then")).toBeGreaterThan(1200);
  expect(pauseAfter("")).toBeGreaterThan(pauseAfter("Open Calculator"));
});

it("carries out a short command sooner, but only when those are all the words", () => {
  expect(pauseAfter("Scroll down.", true)).toBeLessThan(pauseAfter("Scroll down."));
  expect(pauseAfter("Scroll down to the comments", true)).toBe(pauseAfter("Scroll down to the comments"));
  expect(pauseAfter("Open", true)).toBeGreaterThan(1200);
});

it("tells how much voice was in a sentence, so that a text of all of it can be used", () => {
  const ear = createEar(() => 500);
  play(ear, [...sound(-60, 1000), ...sound(-20, 900), ...sound(-60, 200)]);
  const { loud } = ear;
  expect(ear.quiet).toBeGreaterThan(150);
  const end = sound(-60, 600).map((block) => ear.hear(block)).find((heard) => heard.said);
  expect(end?.loud).toBe(loud);
});

it("does not use the text from the pause when a word still ended quietly after it", () => {
  const ear = createEar(() => 500);
  play(ear, [...sound(-60, 1000), ...sound(-20, 900), ...sound(-60, 200)]);
  const { loud } = ear;
  const end = [...sound(-52, 64), ...sound(-60, 600)].map((block) => ear.hear(block)).find((heard) => heard.said);
  expect(end?.loud).toBeGreaterThan(loud);
});
