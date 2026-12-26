import { expect, it } from "vitest";
import type { DiveEvent } from "../../../xray-pages";
import { type DiveTask, follow, isEcho, meansBye, meansNothing, meansThanks, outcome, wantsToLearn } from "./dive";

const play = (events: DiveEvent[]) => events.reduce<DiveTask | null>(follow, null);

it("shows the steps as they happen, and ends what was open", () => {
  const events: DiveEvent[] = [{ ev: "acting", text: "too early" }, { ev: "task_started", goal: "g" }, { ev: "acting", text: "Click A" }, { ev: "acted", verdict: "verified" }, { ev: "acting", text: "Click Send" }, { ev: "approval_needed", why: "Send" }];
  const task = play(events);
  expect(task?.lines.map((line) => line.state)).toEqual(["verified", "now"]);
  expect(task?.ask).toBe("Send");
  expect(play([...events, { ev: "approval_over" }])?.ask).toBe("");
  const end = follow(task, { ev: "task_done", verdict: "cancelled", note: "Stopped." });
  expect([end?.ask, end?.lines[1]?.state]).toEqual(["", "failed"]);
  expect(outcome(end?.end ?? { ev: "" })).toBe("Stopped.");
});

it("takes a change without losing what was done, and says when the person has the mouse", () => {
  const task = play([{ ev: "task_started", goal: "open Notepad" }, { ev: "acting", text: "Opening Notepad" }, { ev: "added", text: "and write hello" }]);
  expect([task?.goal, task?.lines.length, task?.end]).toEqual(["and write hello", 1, null]);
  const paused = follow(task, { ev: "paused", why: "You took over." });
  expect(paused?.paused).toBe("You took over.");
  expect(follow(paused, { ev: "acting", text: "Typing" })?.paused).toBe("");
});

it("keeps only the last steps of a long conversation", () => {
  expect(play([{ ev: "task_started", goal: "g" }, ...Array.from({ length: 90 }, (_, n) => ({ ev: "acting", text: String(n) }))])?.lines.length).toBe(40);
});

it("knows when somebody is finished, and when they want something", () => {
  for (const text of ["That's all.", "Thanks, bye", "Okay, stop listening", "Goodbye", "Close"]) expect(meansBye(text), text).toBe(true);
  for (const text of ["Thanks!", "Never mind", "Cancel", "Close Notepad", "Stop the music", "Thanks, now open Mail", "Cancel my meeting"]) expect(meansBye(text), text).toBe(false);
});

it("takes a thank you for no wish and no goodbye", () => {
  for (const text of ["Thanks!", "Okay, thank you.", "Never mind"]) expect(meansThanks(text), text).toBe(true);
  for (const text of ["Yes", "Thanks, now open Mail", "Cancel my meeting"]) expect(meansThanks(text), text).toBe(false);
});

it("knows a wish to be shown from a wish to have it done", () => {
  for (const text of ["Teach me how to use layer masks", "Can you show me how to print?", "How do I turn on Bluetooth", "Where is the volume"]) expect(wantsToLearn(text), text).toBe(true);
  for (const text of ["Show me something nice", "Open Settings", "How cold is it"]) expect(wantsToLearn(text), text).toBe(false);
});

it("knows a sound beside the work from a request of one word", () => {
  for (const text of ["Okay.", "Um", "Yeah, nice", "Thank you.", "Oh, okay, cool", "Hmm", "There we go."]) expect(meansNothing(text), text).toBe(true);
  for (const text of ["Left", "Bigger", "Faster.", "Send", "Okay, now close it", "Yes, press send", "Good morning in Spanish"]) expect(meansNothing(text), text).toBe(false);
});

it("knows its own voice from the person's", () => {
  expect(isEcho("Chrome is open now", "Done. Chrome is open now, and the mail is sent.")).toBe(true);
  expect(isEcho("open the second one", "Shall I open Chrome?")).toBe(false);
  expect(isEcho(" . ", "Shall I open Chrome?")).toBe(false);
});
