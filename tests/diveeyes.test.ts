import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
import { openEyes } from "../apps/desktop/electron/diveDriver";

it("starts what looks at the screen again when it ended, and does not wait for its answer", async () => {
  const children: any[] = [], launch = vi.fn(() => {
    const c: any = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn() }), first = !children.length; children.push(c);
    c.stdin.on("data", (b: Buffer) => { for (const l of String(b).trim().split("\n")) { const m = JSON.parse(l); if (m.method === "tools/call" && !first) c.stdout.write(JSON.stringify({ id: m.id, result: { content: [{ type: "text", text: JSON.stringify({ envelope: { observation_id: 7 }, active_window: { id: 1, app: "a" } }) }, { type: "image", data: "pic" }] } }) + "\n"); } });
    return c;
  });
  const eyes = openEyes({ command: "x", args: [], env: {} }, launch as never), t = Date.now(), one = eyes.settled(false); children[0].emit("exit", 1);
  expect(await one).toBeUndefined(); expect(Date.now() - t).toBeLessThan(500); expect(await eyes.settled(false)).toMatchObject({ data: "pic", id: 7 }); expect(launch).toHaveBeenCalledTimes(2);
  eyes.stop(); children[1].emit("exit", 0); expect(await eyes.settled(false)).toBeUndefined(); expect(launch).toHaveBeenCalledTimes(2);
});
it("says how much of a long text was typed when it is interrupted", async () => {
  let typed = 0; const launch = () => { const c: any = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn() }); c.stdin.on("data", (b: Buffer) => { for (const l of String(b).trim().split("\n")) { const m = JSON.parse(l); if (m.method === "tools/call") { typed += m.params.arguments.action.text.length; c.stdout.write(JSON.stringify({ id: m.id, result: { content: [{ type: "text", text: '{"status":"done"}' }] } }) + "\n"); } } }); return c; };
  const eyes = openEyes({ command: "x", args: [], env: {} }, launch as never), text = "word ".repeat(200), r = await eyes.act({ action: { text } }, () => typed > 300); expect(r).toMatchObject({ ok: false, part: typed }); expect(typed).toBeLessThan(text.length); expect(r.why).toContain(`${typed} of 1000`);
  typed = 0; expect(await eyes.act({ action: { text } })).toMatchObject({ ok: true }); expect(typed).toBe(1000); eyes.stop();
});
/** An engine that shows one picture and then answers what `reply` says. */
const engine = (reply: (args: any, n: number) => object) => { const calls: any[] = [], launch = () => { const c: any = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn() });
  c.stdin.on("data", (b: Buffer) => { for (const l of String(b).trim().split("\n")) { const m = JSON.parse(l); if (m.method !== "tools/call") continue; const text = (x: object) => ({ type: "text", text: JSON.stringify(x) });
    const answer = m.params.name === "desktop_observe" ? { result: { content: [text({ envelope: { observation_id: 7 }, active_window: { id: "w", app: "a" }, bounds: { x: 0, y: 0, width: 100, height: 100 } }), { type: "image", data: "pic" }] } } : (calls.push(m.params.arguments), reply(m.params.arguments, calls.length));
    c.stdout.write(JSON.stringify({ id: m.id, ...answer }) + "\n"); } }); return c; }; return { calls, eyes: openEyes({ command: "x", args: [], env: {} }, launch as never) }; };
const looked = (when: object, status = "executed", more = {}) => ({ result: { isError: status !== "executed", content: [{ type: "text", text: JSON.stringify({ status, when, ...more }) }, { type: "text", text: '{"front":"w"}' }] } });
const lamp = { when: { places: [{ x: 0.1, y: 0.1, click: [0.5, 0.5] }], seconds: 20, times: 3 } };
it("looks at a place in short calls that go on from each other, until it has clicked often enough", async () => {
  const f = engine((_, n) => looked({ acted: n === 1 ? 0 : 1, over: false, places: [{ was: `after ${n}` }] })); await f.eyes.look();
  const r = await f.eyes.act(lamp); expect(r).toMatchObject({ ok: true, front: "w" }); expect(r.told).toMatch(/^clicked 3 times in .* all it had to do$/);
  expect(f.calls.map((c) => [c.when.first, c.when.left, c.when.places[0].was, c.when.window])).toEqual([[true, 3, undefined, "w"], [false, 3, "after 1", "w"], [false, 2, "after 2", "w"], [false, 1, "after 3", "w"]]);
  expect(f.calls.every((c) => c.when.ms <= 500)).toBe(true); f.eyes.stop();
});
it("ends the looking on new words, another window, a click that is not made, and the hand of the person", async () => {
  const run = async (reply: (n: number) => object, enough?: () => boolean) => { const f = engine((_, n) => reply(n)); await f.eyes.look(); const r = await f.eyes.act(lamp, enough); f.eyes.stop(); return { r, calls: f.calls.length }; };
  const one = { acted: 1, over: false, places: [] }, none = { ...one, acted: 0 };
  expect(await run(() => looked(none), () => true)).toMatchObject({ calls: 1, r: { ok: false, told: expect.stringMatching(/^clicked 0 times .*something new was said$/) } });
  expect(await run(() => looked({ ...one, over: true }))).toMatchObject({ calls: 1, r: { ok: false, part: 1, told: expect.stringMatching(/^clicked 1 time in .*another window came to the front$/) } }); // the next lines do not fit there
  expect(await run(() => looked({ ...none, over: true }, "failed", { reason: "the person has to confirm that click" }))).toMatchObject({ calls: 1, r: { ok: false, waits: false, why: expect.stringContaining("has to confirm that click") } });
  const f = engine((_, n) => looked({ ...none, hand: [n, 5], over: n === 2 })); await f.eyes.look(); await f.eyes.act(lamp); f.eyes.stop();
  expect(f.calls.map((c: any) => (c.when ?? c.arguments?.when ?? c.params?.arguments?.when)?.hand)).toEqual([undefined, [1, 5]]); // a move between two calls is seen
  expect(await run((n) => n === 1 ? looked(one) : { error: { code: -32001, message: "x", data: { acted: 1 } } })).toMatchObject({ calls: 2, r: { ok: false, taken: true, part: 2, told: expect.stringMatching(/^clicked 2 times .*the person had the mouse$/) } });
});
