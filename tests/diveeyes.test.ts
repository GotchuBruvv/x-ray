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
