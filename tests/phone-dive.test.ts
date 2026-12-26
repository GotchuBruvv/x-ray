import { expect, it, vi } from "vitest";
import { fromMuLaw, isDiveAsk, muLaw, parseAsk, SOUND } from "../packages/remote/src/index";
import { phoneDive, wav } from "../apps/desktop/electron/phoneDive";
import { speaking, type DiveState } from "../apps/desktop/electron/opendive";

const ready = { available: true, accepted: true, running: "ready", model: { kind: "app", name: "Claude, sonnet" } } as DiveState;
const make = (hear?: Parameters<typeof phoneDive>[0]["hear"]) => {
  const act = vi.fn(async () => {}), changed = vi.fn();
  const d = phoneDive({ act, changed, hear, small: (x) => x });
  d.state(ready);
  return { d, act, changed, view: async () => (await d.ask({ what: "dive" })).dive! };
};
const id = "A".repeat(22);

it("lets a phone ask only what it may, in the right form", () => {
  expect(parseAsk({ what: "diveRun", text: "Play Kesariya" })).toBeTruthy();
  for (const bad of [{ what: "diveRun", text: " " }, { what: "diveRun", text: "x", free: true }, { what: "diveFree", on: true }, { what: "diveShot", shot: -1 }, { what: "diveSound", sound: id, part: 11, last: true, data: "" },
    { what: "diveSound", sound: id, part: 0, last: true, data: "../x" }, { what: "diveSound", sound: id, part: 0, last: true, data: "A".repeat(SOUND.part + 4) }]) expect(parseAsk(bad), JSON.stringify(bad)).toBeNull();
  expect(isDiveAsk("diveSound")).toBe(true);
  expect(isDiveAsk("bots")).toBe(false);
});

it("shows each step with the picture of the screen after it", async () => {
  const { d, view } = make();
  d.event({ ev: "task_started", goal: "Play Kesariya" });
  d.event({ ev: "acting", text: "Opening youtube.com" });
  d.event({ ev: "acted", verdict: "verified" });
  d.picture("one");
  d.event({ ev: "acting", text: "Clicking" });
  d.picture("two");
  d.event({ ev: "acted", verdict: "failed" });
  let v = await view();
  expect(v).toMatchObject({ state: "ready", goal: "Play Kesariya", busy: true, shot: 2 });
  expect(v.steps).toMatchObject([{ text: "Opening youtube.com", state: "verified", shot: 1 }, { text: "Clicking", state: "failed", shot: 2 }]);
  expect(await d.ask({ what: "diveShot", shot: 1 })).toEqual({ shot: "one" });
  d.event({ ev: "approval_needed", why: "Send this message" });
  expect((await view()).ask).toBe("Send this message");
  d.event({ ev: "task_done", verdict: "verified", note: "It plays." });
  v = await view();
  expect(v).toMatchObject({ busy: false, end: "verified", said: "It plays.", ask: "" });
  d.forget();
  expect(await d.ask({ what: "diveShot", shot: 1 })).toEqual({ shot: "" });
  expect((await view()).steps.every((s) => s.shot === undefined)).toBe(true);
});

it("writes down what was said in parts and carries it out, with both hearings", async () => {
  const tone = Float32Array.from({ length: 100_000 }, (_, n) => 0.4 * Math.sin(n / 9)), data = Buffer.from(muLaw(tone)).toString("base64");
  const hear = vi.fn(async (_: Uint8Array) => ({ text: "Play Channamedia", also: "चन्ना मेरिया", stop: false })), { d, act } = make(hear);
  const parts = [data.slice(0, SOUND.part), data.slice(SOUND.part)];
  expect(await d.ask({ what: "diveSound", sound: id, part: 0, last: false, data: parts[0] })).toEqual({});
  expect(await d.ask({ what: "diveSound", sound: id, part: 1, last: true, data: parts[1] })).toMatchObject({ heard: "Play Channamedia" });
  expect(hear.mock.calls[0][0].length).toBe(44 + 200_000);
  expect(act).toHaveBeenCalledWith("run", { goal: "Play Channamedia", show: false, also: "चन्ना मेरिया" });
  // a part is missing
  await d.ask({ what: "diveSound", sound: id, part: 0, last: false, data: parts[0] });
  await expect(d.ask({ what: "diveSound", sound: id, part: 2, last: true, data: parts[1] })).rejects.toThrow("whole");
  hear.mockResolvedValue({ text: "रुको", also: "", stop: true });
  await d.ask({ what: "diveSound", sound: id, part: 0, last: true, data });
  expect(act).toHaveBeenLastCalledWith("stop");
});

it("does nothing for a phone that lost its right while its words were written down, and keeps two phones apart", async () => {
  const data = Buffer.from(muLaw(new Float32Array(20_000).fill(0.2))).toString("base64"), { d, act } = make(async () => ({ text: "Delete it", also: "", stop: false }));
  await expect(d.ask({ what: "diveSound", sound: id, part: 0, last: true, data }, "one", () => false)).rejects.toThrow("may not");
  expect(act).not.toHaveBeenCalled();
  const other = "B".repeat(22);
  await d.ask({ what: "diveSound", sound: id, part: 0, last: false, data }, "one");
  await d.ask({ what: "diveSound", sound: other, part: 0, last: false, data }, "two");
  await expect(d.ask({ what: "diveSound", sound: id, part: 1, last: true, data }, "one")).resolves.toMatchObject({ heard: "Delete it" });
  await expect(d.ask({ what: "diveSound", sound: other, part: 1, last: true, data }, "two")).resolves.toMatchObject({ heard: "Delete it" });
});

it("says why OpenDive cannot be used yet", async () => {
  const { d, view } = make();
  for (const [state, as] of [[{ available: false }, "none"], [{ accepted: false }, "off"], [{ running: "starting" }, "starting"], [{ running: "failed" }, "failed"], [{ model: { kind: "none", name: "" } }, "choose"]] as const) {
    d.state({ ...ready, ...state } as DiveState);
    expect((await view()).state).toBe(as);
  }
});

it("keeps a voice clear in one byte per sample", () => {
  const samples = Float32Array.from({ length: 4000 }, (_, n) => 0.3 * Math.sin(n / 7) + 0.01 * Math.sin(n / 3)), back = fromMuLaw(muLaw(samples));
  expect(Math.max(...samples.map((x, i) => Math.abs(x - back[i])))).toBeLessThan(0.015);
  expect(Buffer.from(wav(samples).subarray(0, 4)).toString()).toBe("RIFF");
});

it("tells the model which languages are spoken here, and nothing when it is one", () => {
  expect(speaking(["en"], "US")).toBe("");
  expect(speaking(["en", "hi", "ta"], "IN")).toContain("lives in India and may speak English, Hindi or Tamil");
  expect(speaking(["ja", "en"], "")).toContain("The person may speak Japanese or English");
});
