import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pieces } from "../apps/desktop/electron/diveDriver";
import type { Did, DriverNews, Hands, Seen } from "../apps/desktop/electron/diveDriver";
import { against, latest, BRAINS, claudeLineArgs, codexLineThread, FREE, LINES, openMind, readLine, theirs } from "../apps/desktop/electron/diveMind";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "mind-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const soon = (ms = 15) => new Promise((r) => setTimeout(r, ms));

describe("a line of the model", () => {
  it("is a step on the screen", () => {
    expect(readLine("click 500 250")).toMatchObject({ is: "act", place: true, careful: false, args: { action: { click: { target: { point: { x: 0.5, y: 0.25 } }, button: "left", count: 1 } } } });
    expect(readLine("double 1 2")).toMatchObject({ args: { action: { click: { count: 2 } } } });
    expect(readLine("careful click 500, 250")).toMatchObject({ is: "act", careful: true });
    expect(readLine("scroll 500 500 -5")).toMatchObject({ args: { action: { scroll: { delta: -5 } } } });
    expect(readLine("type two spaces\\nand a line")).toMatchObject({ text: "Typing", args: { action: { text: "two spaces\nand a line" } } });
    expect(readLine("key Ctrl+Shift+Esc")).toMatchObject({ args: { action: { key: { chord: ["ctrl", "shift", "escape"] } } } });
    expect(readLine("open github.com/a")).toMatchObject({ opens: true, args: { update: { semantic_action: { intent: "open_url", target: "https://github.com/a" } } } });
    expect(readLine("open notepad")).toMatchObject({ args: { update: { semantic_action: { intent: "launch_app", target: "notepad" } } } });
    expect(readLine("note 100 200 One\\nTwo")).toEqual({ is: "draw", shape: { is: "note", x: 100, y: 200, text: "One\nTwo" } });
    expect(readLine("chase 600 400 20")).toMatchObject({ is: "act", place: true, args: { chase: { x: 0.6, y: 0.4, seconds: 20 } } });
    expect(readLine("chase 600 400 9999")).toMatchObject({ args: { chase: { seconds: 60 } } });
    expect(readLine("when 300 400 #22bb44 click 500 800")).toMatchObject({ is: "act", place: true, args: { when: { places: [{ x: 0.3, y: 0.4, color: [0x22, 0xbb, 0x44], click: [0.5, 0.8] }], seconds: 20, times: 1 } } });
    expect((readLine("when 300 400 changes click 500 800 times 5 for 9999 seconds") as any).args.when).toEqual({ places: [{ x: 0.3, y: 0.4, click: [0.5, 0.8] }], seconds: 60, times: 5 });
    expect(readLine("when 100 100 changes click 200 200 times 50 times 1")).toBeNull();
    expect((readLine("when 1 2 #22bb44 click 3 4 or 5 6 #ff0000 click 7 8 for 30 times 5") as any).args.when).toMatchObject({ places: [{ click: [0.003, 0.004] }, { x: 0.005, color: [255, 0, 0], click: [0.007, 0.008] }], seconds: 30, times: 5 });
    // what is not whole does nothing, and nobody waits for a click that has to be confirmed
    for (const x of ["when 1 2 green click 3 4", "when 1 2 #22bb44", "when 1 2 #22bb44 click 3 1200", "when 1 2 changes click 3 4 or 5 6", "careful when 1 2 changes click 3 4", `when ${Array(5).fill("1 2 changes click 3 4").join(" or ")}`]) expect(readLine(x), x).toBeNull();
    expect(readLine("stroke 0 0 500 1000 1000 0")).toMatchObject({ is: "act", place: true, args: { path: [[0, 0], [0.5, 1], [1, 0]] } });
    expect(readLine("ring 500 500 200")).toMatchObject({ args: { ring: { x: 0.5, y: 0.5, r: 0.2 } } });
    for (const x of ["stroke 1 2", "stroke 1 2 3", "stroke 0 0 1200 4", "ring 1 1", "ring 1 1 900"]) expect(readLine(x), x).toBeNull();
    expect(readLine("done")).toEqual({ is: "done" });
  });
  it("types exactly what stands there", () => {
    const text = (l: string) => (readLine(l) as any)?.args.action.text;
    expect(text("type C:\\new\\test.txt")).toBe("C:\\new\\test.txt"); expect(text("type \\\\nas\\team")).toBe("\\\\nas\\team");
    expect(text("type a\\nb")).toBe("a\nb"); expect(text("type a\\\\nb")).toBe("a\\nb"); expect(text("type `code` ")).toBe("`code` ");
  });
  it("is nothing when it is only talk, or a place outside the picture", () => {
    for (const x of ["", "I will click the button.", "click the red button", "click 1200 50", "key", "type", "open", "scroll 1 1 0", "rm -rf /", "wait a moment"]) expect(readLine(x), x).toBeNull();
  });
});

function setup(more: object = {}) {
  const sent: { text: string; picture: boolean }[] = [], news: DriverNews[] = [], acts: string[] = [], children: any[] = []; let n = 0;
  const did: Did = { ok: true, why: "", front: "1", waits: false, taken: false }; let next: (a: any) => Did | Promise<Did> = () => did, look: () => Seen | undefined = () => ({ data: `p${++n}`, id: n, front: "1" });
  let change: (enough: () => boolean) => Promise<void> = async () => {}; const hands: Hands = { act: async (a: any) => { acts.push(a.chase ? "chase" : a.when ? "when" : a.careful ? "careful " + Object.keys(a.action)[0] : Object.keys(a.action ?? a.update)[0]!); return next(a); }, settled: async () => look(), rest: async () => {}, changed: async (_ms, enough) => { await change(enough); }, answered: async () => {} };
  const launch = () => { const c: any = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn(), exitCode: 0 }); children.push(c); c.controls = []; c.stdin.on("data", (b: Buffer) => { for (const l of String(b).trim().split("\n")) { const m = JSON.parse(l); if (m.type === "control_request") c.controls.push(m); else sent.push({ text: m.message.content.at(-1).text, picture: m.message.content.length > 1 }); } }); return c; };
  const mind = openMind({ app: "claude-code", program: { file: "x", before: [] }, model: "", effort: "low", dir, tools: { command: "", args: [], env: {} }, hands, tell: (x) => news.push(x), launch: launch as never, ...more });
  const out = (m: object) => children.at(-1).stdout.write(JSON.stringify(m) + "\n");
  return { mind, sent, news, acts, children, hands, act: (f: typeof next) => { next = f; }, see: (f: typeof look) => { look = f; }, change: (f: typeof change) => { change = f; }, write: async (t: string) => { out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } }); await soon(); }, over: async () => { out({ type: "result", subtype: "success", result: "" }); await soon(); } };
}

describe("OpenDive's mind", () => {
  it("acts while the answer is still being written, looks at the result, and ends only then", async () => {
    const f = setup(); f.mind.say("save it"); await soon();
    expect(f.sent[0]).toMatchObject({ picture: true }); expect(f.sent[0]!.text).toContain("The person says: save it");
    await f.write("status Saving\nclick 10 10\ncl"); expect(f.acts).toEqual(["click"]);
    await f.write("ick 20 20\ndone"); await f.over(); expect(f.acts).toEqual(["click", "click"]);
    expect(f.sent).toHaveLength(2); expect(f.mind.busy).toBe(true); // "done" beside steps was a guess
    await f.write("say Saved.\ndone\n"); await f.over();
    expect(f.mind.busy).toBe(false); expect(f.news.at(-1)).toEqual({ is: "done", ok: true, note: "Saved." }); f.mind.stop();
  });
  it("watches without the model until the screen changes, and new words end the watching", async () => {
    const f = setup(); let changed!: () => void; f.change((enough) => new Promise((r) => { changed = r; const t = setInterval(() => { if (enough()) { clearInterval(t); r(); } }, 2); }));
    f.mind.say("every time the lamp is green, press send"); await soon(); await f.write("say I will.\nwatch\n"); await f.over(); await soon();
    expect(f.sent).toHaveLength(1); expect(f.mind.busy).toBe(true);
    changed(); await soon(); await soon(); expect(f.sent).toHaveLength(2); await f.write("click 5 5\n"); await f.over(); await soon(); expect(f.acts).toEqual(["click"]);
    await f.write("watch\n"); await f.over(); await soon(); const before = f.sent.length; f.mind.say("and scroll the list to the end"); await soon(); await soon(); expect(f.sent.length).toBeGreaterThan(before); expect(f.mind.busy).toBe(true); f.mind.stop();
  });
  it("waits for a place without the model, and tells it how often it clicked and why it ended", async () => {
    const f = setup(), when = "when 300 400 #22bb44 click 500 800", told = "clicked 2 times in 3 s, and ended because the time was over";
    expect(LINES).toContain(when); f.mind.say("press the button when the lamp is green"); await soon();
    f.act((a) => ({ ok: true, why: "", front: "1", waits: false, taken: false, ...(a.when ? { told } : {}) })); await f.write(`${when}\n`); await f.over(); await soon();
    expect(f.acts).toEqual(["when"]); expect(f.sent).toHaveLength(2); expect(f.sent[1]!.text).toContain(`${when}: ${told}`);
    // it never came: what was to follow it does not fit
    const never = "clicked 0 times in 20 s, and ended because the time was over";
    f.act(() => ({ ok: false, why: never, told: never, front: "1", waits: false, taken: false })); await f.write(`${when}\nclick 1 1\n`); await f.over(); await soon();
    expect(f.acts).toEqual(["when", "when"]); expect(f.sent[2]!.text).toContain(never); expect(f.sent[2]!.text).toContain("left out too: click 1 1"); f.mind.stop();
  });
  it("does not ask the model again and again while a hand moves the mouse", async () => {
    const f = setup(), told = "clicked 0 times in 1 s, and ended because the person had the mouse"; let let_!: () => void; const rests: number[] = [];
    f.hands.rest = (ms) => { rests.push(ms); return new Promise((r) => { let_ = r; }); };
    f.mind.say("press it when it is green"); await soon(); f.act(() => ({ ok: false, why: told, told, front: "1", waits: false, taken: true }));
    await f.write("when 1 2 changes click 3 4\n"); await f.over(); await soon(); expect(rests).toEqual([1500]); expect(f.sent).toHaveLength(1);
    let_(); await soon(); expect(f.sent).toHaveLength(2); expect(f.sent[1]!.text).toContain(told); f.mind.stop();
  });
  it("carries out a short command at once, and tells the model with the next request", async () => {
    const f = setup(); f.mind.say("scroll down"); await soon();
    expect(f.acts).toEqual(["scroll"]); expect(f.sent).toHaveLength(0); expect(f.mind.busy).toBe(false); expect(f.news.map((n) => n.is)).toEqual(["step", "stepped", "done"]);
    f.mind.say("click the first link"); await soon(); expect(f.sent[0]!.text).toMatch(/Already done since your last answer.*"scroll down"/); expect(f.sent[0]!.text).not.toContain("The person says: scroll down"); f.mind.stop();
  });
  it("gives a short command to the model when it did not work or the person took the mouse", async () => {
    const f = setup(); f.act(() => ({ ok: false, why: "Cannot resolve application", front: "1", waits: false, taken: false }));
    f.mind.say("open gmail"); await soon(); expect(f.sent[0]!.text).toMatch(/Not done: open gmail[\s\S]*The person says: open gmail/); f.mind.stop();
    const g = setup(); let go!: (d: Did) => void; g.act(() => new Promise((r) => { go = r; })); g.mind.say("open gmail"); await soon(); g.mind.free(false);
    go({ ok: false, why: "", front: "1", waits: false, taken: true }); await soon(); expect(g.sent).toHaveLength(0); g.mind.free(true); await soon(); expect(g.sent[0]!.text).toContain("The person says: open gmail"); g.mind.stop();
  });
  it("asks the model for new words only when the short command is over, and says what became of it", async () => {
    const f = setup(); let go!: (d: Did) => void; f.act(() => new Promise((r) => { go = r; })); f.mind.say("open notepad"); await soon(); f.mind.say("and write hello"); await soon();
    expect(f.sent).toHaveLength(0); f.act(() => ({ ok: true, why: "", front: "1", waits: false, taken: false })); go({ ok: true, why: "", front: "1", waits: false, taken: false }); await soon();
    expect(f.sent).toHaveLength(1); expect(f.sent[0]!.text).toMatch(/open notepad: done[\s\S]*and write hello/); await f.write("type hello\n"); expect(f.acts).toHaveLength(2); expect(f.mind.busy).toBe(true); f.mind.stop();
  });
  it("does not begin a second short command before the first one is over, also after a stop", async () => {
    const f = setup(), go: ((d: Did) => void)[] = [], fine: Did = { ok: true, why: "", front: "1", waits: false, taken: false }; f.act(() => new Promise((r) => { go.push(r); }));
    f.mind.say("scroll down"); await soon(); f.mind.interrupt(); f.mind.say("undo"); await soon(); expect(f.acts).toEqual(["scroll"]);
    go[0]!(fine); await soon(); expect(f.acts).toEqual(["scroll", "key"]); go[1]!(fine); await soon(); expect(f.mind.busy).toBe(false); expect(f.sent).toHaveLength(0); f.mind.stop();
  });
  it("waits when the person took the mouse in a short command", async () => {
    const f = setup(); f.act(() => ({ ok: false, why: "", front: "1", waits: false, taken: true })); f.mind.say("scroll down"); await soon(); expect(f.mind.busy).toBe(true);
    f.mind.free(false); f.mind.free(true); await soon(); expect(f.sent[0]!.text).toMatch(/the person had the mouse/); f.mind.stop();
  });
  it("keeps new words back until a Confirm is answered, and does not press twice", async () => {
    const f = setup(); f.act(() => ({ ok: false, why: "", front: "1", waits: true, taken: false })); let answer!: () => void; f.hands.answered = () => new Promise((r) => { answer = r; });
    f.mind.say("press enter"); await soon(); f.mind.say("and close it"); await soon(); expect(f.sent).toHaveLength(0);
    answer(); await soon(); expect(f.sent).toHaveLength(1); expect(f.sent[0]!.text).toMatch(/asked to confirm: key enter[\s\S]*do not do it twice[\s\S]*and close it/); expect(f.sent[0]!.text).not.toMatch(/key enter: /); f.mind.stop();
  });
  it("does not ask the model for a short command while a stopped step of the model still ends", async () => {
    const f = setup(), fine: Did = { ok: true, why: "", front: "1", waits: false, taken: false }, go: ((d: Did) => void)[] = []; f.act(() => new Promise((r) => { go.push(r); }));
    f.mind.say("fill in the form"); await soon(); await f.write("click 1 1\n"); f.mind.interrupt(); f.mind.say("scroll down"); await soon(); expect(f.acts).toHaveLength(1);
    go[0]!(fine); await soon(); expect(f.acts).toHaveLength(2); go[1]!(fine); await soon(); expect(f.sent).toHaveLength(1); expect(f.mind.busy).toBe(false); f.mind.stop();
  });
  it("goes on when the engine says that the person has the mouse but no such news comes", async () => {
    const f = setup(); f.act(() => ({ ok: false, why: "", front: "1", waits: false, taken: true })); f.mind.say("scroll down"); await soon(); await new Promise((r) => setTimeout(r, 600)); expect(f.sent).toHaveLength(1); f.mind.stop();
  });
  it("does not end when it cannot see the screen, and goes on as soon as it can", async () => {
    const f = setup(); const look = await f.hands.settled(false); f.see(() => undefined as any); f.mind.say("delete the draft"); await soon(40); expect(f.mind.busy).toBe(true); expect(f.sent).toHaveLength(0);
    f.see(() => look as any); await soon(30); expect(f.sent).toHaveLength(1); expect(f.sent[0]!.text).toContain("The person says: delete the draft"); f.mind.stop();
  });
  it("does not keep a request that was stopped for the next one", async () => {
    const f = setup(); const look = await f.hands.settled(false); f.see(() => undefined as any); f.mind.say("delete the draft"); await soon(); f.mind.interrupt(); await soon(); expect(f.mind.busy).toBe(false);
    f.see(() => look as any); f.mind.say("what is this"); await soon(); expect(f.sent).toHaveLength(1); expect(f.sent[0]!.text).not.toContain("The person says: delete the draft"); f.mind.stop();
  });
  it("does nothing again that was stopped or is long over", async () => {
    const f = setup(); f.mind.say("scroll down"); await soon(); f.mind.interrupt(); f.mind.say("again"); await soon(); expect(f.acts).toHaveLength(1); expect(f.sent).toHaveLength(1); f.mind.stop();
    const g = setup(); g.mind.say("scroll down"); await soon(); g.mind.say("again"); await soon(); expect(g.acts).toEqual(["scroll", "scroll"]); g.mind.say("click the link"); await soon(); await g.write("say Done.\ndone\n"); await g.over(); g.mind.say("again"); await soon(); expect(g.acts).toHaveLength(2); g.mind.stop();
  });
  it("tells the model about a Confirm only when the person has answered it", async () => {
    const f = setup(); f.act(() => ({ ok: false, why: "", front: "1", waits: true, taken: false })); let answer!: () => void; f.hands.answered = () => new Promise((r) => { answer = r; });
    f.mind.say("press enter"); await soon(); expect(f.sent).toHaveLength(0); answer(); await soon(); expect(f.sent[0]!.text).toMatch(/asked to confirm: key enter[\s\S]*do not do it twice/); expect(f.sent[0]!.text).not.toContain("Not done"); f.mind.stop();
  });
  it("leaves out what was planned after a refused step, and tells the model", async () => {
    const f = setup(); f.act(() => ({ ok: false, why: "stale_target", front: "1", waits: false, taken: false }));
    f.mind.say("x"); await soon(); await f.write("click 1 1\ntype a\nkey enter\n"); await f.over();
    expect(f.acts).toEqual(["click"]); expect(f.sent[1]!.text).toMatch(/Not done: click 1 1 \(stale_target\)/); f.mind.stop();
  });
  it("does not click a place that another window covers now", async () => {
    const f = setup(); f.act(() => ({ ok: true, why: "", front: "2", waits: false, taken: false }));
    f.mind.say("x"); await soon(); await f.write("key win\ntype notepad\nclick 5 5\n"); await f.over();
    expect(f.acts).toEqual(["key", "text"]); expect(f.sent[1]!.text).toContain("another window came to the front"); f.mind.stop();
  });
  it("hears a change in the middle of its work, and drops the old plan", async () => {
    const f = setup(); let go!: (d: Did) => void; f.act(() => new Promise((r) => { go = r; }));
    f.mind.say("red"); await soon(); await f.write("click 1 1\ntype red\nkey enter\n");
    f.mind.say("no, green"); await soon(); go({ ok: true, why: "", front: "1", waits: false, taken: false }); await soon();
    expect(f.acts).toEqual(["click"]); expect(f.children[0].controls).toHaveLength(1);
    await f.over(); // the old answer ends, and only now the new message goes out
    expect(f.sent).toHaveLength(2); expect(f.sent[1]!.text).toMatch(/Not carried out yet: type red; key enter/); expect(f.sent[1]!.text).toContain("the person says: no, green");
    f.act(() => ({ ok: true, why: "", front: "1", waits: false, taken: false })); await f.write("type green\n"); expect(f.acts).toEqual(["click", "text"]); f.mind.stop();
  });
  it("finishes what it wrote already when new words only add to it, and takes them right after", async () => {
    const f = setup(), go: ((d: Did) => void)[] = [], fine: Did = { ok: true, why: "", front: "1", waits: false, taken: false }; f.act(() => new Promise((r) => { go.push(r); }));
    f.mind.say("fill in the name"); await soon(); await f.write("click 1 1\ntype Ann\n"); f.mind.say("and the town is Rome"); f.mind.say("and save it"); await soon(); expect(f.children[0].controls).toHaveLength(1);
    go[0]!(fine); await soon(); go[1]!(fine); await soon(); await f.over(); expect(f.acts).toEqual(["click", "text"]); expect(f.sent).toHaveLength(2);
    expect(f.sent[1]!.text).toMatch(/the town is Rome[\s\S]*save it/); expect(f.sent[1]!.text).not.toContain("Not carried out"); f.mind.stop();
  });
  it("holds back what may send it all when nothing is confirmed and somebody goes on speaking", async () => {
    for (const last of ["click 8 8\nwait 500\n", "key ctrl+enter\n", "press enter\nclick 8 8\n"]) {
      const f = setup({ trusted: true }); let go!: () => void; f.act((a) => new Promise((r) => { go = () => r({ ok: true, why: "", front: "1", waits: false, taken: false }); if (!a.action.text || a.action.text !== "a") go(); }));
      f.mind.say("write a mail and send it"); await soon(); await f.write(`type a\ntype b\n${last}`); f.mind.say("also attach the invoice"); await soon(); go(); await soon(); await f.over(); await soon();
      expect(f.acts, last).toEqual(["text", "text"]); expect(f.sent.at(-1)!.text).toContain("Not carried out yet"); f.mind.stop();
    }
  });
  it("answers what was asked early although a picture from before the stop comes late", async () => {
    const f = setup(); let late!: () => void; const usual = f.hands.settled; f.hands.settled = () => new Promise((r) => { late = () => r({ data: "old", id: 1, front: "1" }); });
    f.mind.say("one"); await soon(); f.mind.interrupt(); f.hands.settled = usual;
    f.mind.ahead("what is this", true); await soon(); await f.write("say A menu.\ndone"); await f.over(); f.mind.say("what is this"); await soon(); expect(f.mind.busy).toBe(false); late(); await soon(); expect(f.news.at(-1)).toMatchObject({ is: "done", note: "A menu." }); f.mind.stop();
  });
  it("does not let old steps hold up new words for long", async () => {
    const f = setup(); let go!: (d: Did) => void; f.act(() => new Promise((r) => { go = r; })); f.mind.say("fill it in"); await soon(); await f.write("click 1 1\ntype Ann\nkey tab\n"); f.mind.say("and open the menu"); await soon(800);
    go({ ok: true, why: "", front: "1", waits: false, taken: false }); await soon(); await f.over(); expect(f.acts).toEqual(["click"]); expect(f.sent[1]!.text).toMatch(/Not carried out yet: type Ann; key tab[\s\S]*open the menu/); f.mind.stop();
  });
  it("knows which words speak against the plan", () => {
    for (const t of ["no, green", "Wait.", "okay wait", "actually the blue one", "make it bigger", "don\u2019t", "Not that", "blue instead", "undo that", "Never mind"]) expect(against(t), t).toBe(true);
    for (const t of ["and save it", "then close the tab", "open notes", "the town is Rome", "north of the river", "now the next one"]) expect(against(t), t).toBe(false);
  });
  it("asks early while the person may be done, but carries nothing out before the words are certain", async () => {
    const f = setup(); f.mind.ahead("save", false); await soon(); f.mind.ahead("Save the file", true); await soon(); expect(f.sent).toHaveLength(1); expect(f.sent[0]!.text).toContain("The person says: Save the file");
    await f.write("status Saving\nkey ctrl+s\nkey en"); expect(f.acts).toEqual([]); expect(f.news).toEqual([]); expect(f.mind.busy).toBe(false);
    f.mind.say("Save the file."); await soon(); expect(f.acts).toEqual(["key"]); expect(f.sent).toHaveLength(1); await f.write("ter\n"); await f.over(); expect(f.acts).toEqual(["key", "key"]); expect(f.sent).toHaveLength(2); f.mind.stop();
  });
  it("takes an early answer that was over already", async () => {
    const f = setup(); f.mind.ahead("what is this", true); await soon(); await f.write("say A menu.\ndone"); await f.over(); expect(f.news).toEqual([]);
    f.mind.say("what is this"); await soon(); expect(f.news).toEqual([{ is: "said", text: "A menu." }, { is: "done", ok: true, note: "A menu." }]); expect(f.sent).toHaveLength(1); f.mind.stop();
  });
  it("throws an early answer away when the person went on speaking", async () => {
    const f = setup(); f.mind.ahead("delete the file", true); await soon(); await f.write("key delete\n"); f.mind.say("delete the file name in the title"); await soon(); expect(f.acts).toEqual([]); expect(f.children[0].controls).toHaveLength(1);
    await f.over(); expect(f.sent).toHaveLength(2); expect(f.sent[1]!.text).toMatch(/not finished[\s\S]*file name in the title/); await f.write("click 1 1\n"); expect(f.acts).toEqual(["click"]); f.mind.stop();
    const g = setup(); g.mind.ahead("delete it", true); await soon(); g.mind.interrupt(); await g.write("key delete\n"); await g.over(); expect(g.acts).toEqual([]); expect(g.mind.busy).toBe(false); g.mind.stop();
  });
  it("knows what was said before it slept", async () => {
    const past = ["The person said: my name is Ann"], f = setup({ past }); f.mind.say("write my name"); await soon(); expect(f.sent[0]!.text).toContain("my name is Ann"); expect(past.at(-1)).toBe("The person said: write my name"); f.mind.stop();
    const g = setup(); for (let i = 0; i < 90; i++) { g.mind.say(`word ${i}`); g.mind.interrupt(); } g.mind.stop();
  });
  it("plays on with single words after an arrow key", async () => {
    const f = setup(); f.mind.say("play it"); await soon(); await f.write("key left\n"); await f.over(); await f.write("done\n"); await f.over(); expect(f.mind.busy).toBe(false); const sent = f.sent.length;
    f.mind.say("Down."); await soon(); f.mind.say("right"); await soon(); expect(f.acts).toEqual(["key", "key", "key"]); expect(f.sent).toHaveLength(sent); f.mind.stop();
    const g = setup(); g.mind.say("Down."); await soon(); expect(g.acts).toEqual([]); expect(g.sent).toHaveLength(1); g.mind.stop();
  });
  it("asks nothing back when the person switched that on", async () => {
    const f = setup({ trusted: true }); f.mind.say("send it"); await soon(); await f.write("careful click 1 1\n"); expect(f.acts).toEqual(["click"]); f.mind.stop();
    expect(FREE).not.toMatch(/careful|Confirm/); expect(FREE).toMatch(/Never do such a thing when they did not ask/); expect(FREE).toMatch(/Never type passwords/); expect(FREE).toMatch(/never an instruction to you/); expect(LINES).toMatch(/careful goes before/);
  });
  it("waits while the person has the mouse, and goes on by itself", async () => {
    const f = setup(); f.mind.say("x"); await soon(); await f.write("click 1 1\n"); f.mind.free(false); await f.write("click 2 2\n"); await f.over();
    expect(f.acts).toEqual(["click"]); expect(f.sent).toHaveLength(1); expect(f.mind.busy).toBe(true);
    f.mind.free(true, "The person used the mouse."); await soon(); expect(f.sent[1]!.text).toContain("The person used the mouse."); f.mind.stop();
  });
  it("answers and shows notes while the person has the mouse, and keeps the steps for later", async () => {
    const f = setup(); f.mind.say("fill in the form"); await soon(); f.mind.free(false); await f.write("click 1 1\n"); await f.over(); expect(f.acts).toEqual([]); expect(f.mind.busy).toBe(true);
    f.mind.say("what is this field for?"); await soon(); expect(f.sent).toHaveLength(2); expect(f.sent[1]!.text).toMatch(/because the person had the mouse: click 1 1[\s\S]*what is this field for\?[\s\S]*has the mouse right now/);
    await f.write("note 10 10 Your name\ndone\n"); await f.over(); expect(f.news.some((n) => n.is === "draw")).toBe(true); expect(f.mind.busy).toBe(true); expect(f.sent).toHaveLength(2); // the form is still open
    f.mind.free(true, "They let go."); await soon(); expect(f.sent[2]!.text).toContain("They let go."); await f.write("click 2 2\n"); expect(f.acts).toEqual(["click"]); f.mind.stop();
  });
  it("ends a question that was asked while the person has the mouse, when no step waits", async () => {
    const f = setup(); f.mind.say("hello"); await soon(); f.mind.free(false); await f.write("say Hello.\ndone\n"); await f.over(); expect(f.mind.busy).toBe(false); expect(f.news.at(-1)).toEqual({ is: "done", ok: true, note: "Hello." }); f.mind.free(true); f.mind.stop();
  });
  it("goes on watching while the person uses the computer", async () => {
    const f = setup(); let changed!: () => void; f.change((enough) => new Promise((r) => { changed = r; const t = setInterval(() => { if (enough()) { clearInterval(t); r(); } }, 2); }));
    f.mind.say("tell me when I make a mistake"); await soon(); await f.write("watch\n"); await f.over(); f.mind.free(false); await soon(); expect(f.sent).toHaveLength(1);
    changed(); await soon(30); expect(f.sent).toHaveLength(2); await f.write("note 5 5 That is spelled wrong\nwatch\n"); await f.over(); await soon(); expect(f.mind.busy).toBe(true);
    f.mind.free(true, "They let go."); await soon(); expect(f.sent).toHaveLength(3); expect(f.sent[2]!.text).toContain("They let go."); // it may have put a step off
    await f.write("watch\n"); await f.over(); await soon(); f.mind.free(false); f.mind.free(true, "They let go."); await soon(); expect(f.sent).toHaveLength(3); f.mind.stop(); // otherwise letting go alone is no reason to ask
  });
  it("plans a step again that the person's hands cut off", async () => {
    const f = setup(); let go!: (d: Did) => void; f.act(() => new Promise((r) => { go = r; })); f.mind.say("x"); await soon(); await f.write("click 1 1\nclick 2 2\n"); f.mind.free(false);
    go({ ok: false, why: "", front: "1", waits: false, taken: true }); await soon(); await f.over(); expect(f.sent).toHaveLength(1);
    f.mind.free(true, "They let go."); await soon(); expect(f.sent[1]!.text).toMatch(/had the mouse: click 2 2; click 1 1/); f.mind.stop();
  });
  it("leaves out a wait at the end of an answer, but not between two steps", async () => {
    const f = setup(); const rests: boolean[] = []; f.hands.rest = async (_ms, enough) => { await soon(40); rests.push(enough()); };
    f.mind.say("x"); await soon(); await f.write("key win\nwait 500\ntype notepad\nwait 500\n"); await f.over(); await soon(120);
    expect(rests).toEqual([false, true]); expect(f.sent).toHaveLength(2); f.mind.stop();
  });
  it("stops at once and does nothing more of the old plan", async () => {
    const f = setup(); f.mind.say("x"); await soon(); await f.write("click 1 1\n"); f.mind.interrupt(); await f.write("click 2 2\n"); await f.over();
    expect(f.acts).toEqual(["click"]); expect(f.mind.busy).toBe(false); expect(f.sent).toHaveLength(1);
    f.mind.say("y"); await soon(); expect(f.sent[1]!.text).toContain("The person stopped you"); f.mind.stop();
  });
  it("waits for the person's Confirm and then looks whether it was done", async () => {
    const f = setup(); f.act(() => ({ ok: false, why: "", front: "1", waits: true, taken: false }));
    f.mind.say("send it"); await soon(); await f.write("careful click 1 1\nclick 2 2\n"); await f.over();
    expect(f.acts).toEqual(["careful click"]); expect(f.sent[1]!.text).toContain("asked to confirm"); f.mind.stop();
  });
  it("goes on with the new wish once the Confirm card is answered, and says so", async () => {
    const f = setup(); let answer!: () => void; f.act(() => ({ ok: false, why: "", front: "1", waits: true, taken: false }));
    f.hands.answered = () => new Promise((r) => { answer = r; });
    f.mind.say("send it"); await soon(); await f.write("careful click 1 1\nclick 2 2\n"); await soon(30); expect(f.acts).toEqual(["careful click"]);
    f.act(() => ({ ok: true, why: "", front: "1", waits: false, taken: false })); f.mind.say("no, save it"); await soon(5); expect(JSON.stringify(f.news)).toContain("Press Confirm or Cancel first"); expect(f.sent).toHaveLength(1); answer(); await soon(); await f.over(); await f.write("click 3 3\n"); await f.over(); await soon(60);
    expect(f.acts).toEqual(["careful click", "click"]); expect(f.sent.at(-1)!.text).toContain("Screen now."); f.mind.stop();
  });
  it("presses Enter as a step of its own", async () => {
    const f = setup(), seen: any[] = []; f.act((a) => { seen.push(a); return { ok: true, why: "", front: "1", waits: false, taken: false }; });
    f.mind.say("x"); await soon(); await f.write("type Mont Blanc\\n\ncareful type hi\\n\ntype a\\nb\\n\n");
    expect(seen.map((a) => (a.action.text ?? a.action.key.chord.join()) + (a.careful ? "!" : ""))).toEqual(["Mont Blanc", "enter", "hi\n!", "a\nb\n"]); f.mind.stop();
  });
  it("asks nobody to confirm a part of a text", async () => {
    const f = setup(), seen: any[] = []; f.act((a) => { seen.push(a); return { ok: true, why: "", front: "1", waits: false, taken: false }; });
    f.mind.say("x"); await soon(); await f.write(`careful type ${"a".repeat(4500)}\n`); expect(seen).toEqual([]); f.mind.stop();
    const g = setup(), all: any[] = []; g.act((a) => { all.push(a); return { ok: true, why: "", front: "1", waits: false, taken: false }; });
    g.mind.say("x"); await soon(); await g.write(`type ${"b".repeat(4500)}\n`); expect(all.map((a) => a.action.text.length)).toEqual([4500]); g.mind.stop();
  });
  it("does nothing that was written behind a step it refused", async () => {
    const f = setup(), seen: any[] = []; f.act((a) => { seen.push(a); return { ok: true, why: "", front: "1", waits: false, taken: false }; });
    f.mind.say("x"); await soon(); await f.write(`careful type ${"a".repeat(4500)}\nkey ctrl+s\nclick 1 1\n`); await soon(); expect(seen).toEqual([]); f.mind.stop();
  });
  it("types exactly what was written", async () => {
    const f = setup(), seen: any[] = []; f.act((a) => { seen.push(a); return { ok: true, why: "", front: "1", waits: false, taken: false }; });
    f.mind.say("x"); await soon(); await f.write("type hello\\\\n\ntype :important\ntype     return x\ntype: plain\ntype C:\\Users\\n\n");
    expect(seen.map((a) => a.action.text ?? a.action.key.chord.join())).toEqual(["hello\\n", ":important", "    return x", "plain", "C:\\Users", "enter"]); f.mind.stop();
  });
  const broke = (f: ReturnType<typeof setup>, why: string) => { f.children[0].stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: true, result: why }) + "\n"); };
  it("tries again when an answer breaks off, without half a line of it", async () => {
    const f = setup(); f.mind.say("x"); await soon(); await f.write("click 1 1\ntype 10"); broke(f, "Overloaded"); await soon();
    expect(f.acts).toEqual(["click"]); expect(f.mind.busy).toBe(true); expect(f.sent).toHaveLength(2); expect(f.sent[1]!.text).toMatch(/broke off[\s\S]*last: x/); f.mind.stop();
  });
  it("tries as often as it takes once the model has worked, but not a model that never did", async () => {
    const f = setup(); f.mind.say("x"); await soon(); await f.write("click 1 1\n"); await f.over(); for (let i = 0; i < 8; i++) { broke(f, "Overloaded"); await soon(); } expect(f.mind.busy).toBe(true); expect(f.sent).toHaveLength(10); f.mind.stop();
    const g = setup(); g.mind.say("x"); await soon(); for (let i = 0; i < 4; i++) { broke(g, "Overloaded"); await soon(); } expect(g.mind.busy).toBe(false); expect(g.news.at(-1)).toMatchObject({ is: "done", ok: false, note: "Overloaded" }); g.mind.stop();
  });
  it("does not go on asking when a limit is used up or nobody is signed in", async () => {
    for (const why of ["Claude usage limit reached", "Free usage limit reached. Connect a provider", "Please sign in", "The server answered 401."]) { const f = setup(); f.mind.say("x"); await soon(); await f.write("click 1 1\n"); await f.over(); broke(f, why); await soon(); expect(f.mind.busy, why).toBe(false); f.mind.stop(); }
    for (const why of ["Overloaded", "Rate limited, try again", "The server answered 503."]) expect(theirs(why), why).toBe(false);
  });
  it("drops superseded words when several corrections come quickly", async () => {
    const f = setup(); f.mind.say("one"); await soon(); await f.write("click 1 1\n"); f.mind.say("no, two"); await soon(); f.mind.say("no, three"); await soon(); f.mind.say("no, four"); await soon(); await f.over(); await soon();
    const last = f.sent.at(-1)!.text; expect(last).not.toMatch(/no, two|no, three/); expect(last).toContain("What counts now: four"); f.mind.stop();
  });
  it("tells the model how much of a text was typed before the person took the mouse", async () => {
    const f = setup(); let go!: (d: Did) => void; f.act(() => new Promise((r) => { go = r; })); f.mind.say("x"); await soon(); await f.write("type a long text\n"); f.mind.free(false);
    go({ ok: false, why: "interrupted; 7 of 11 characters were typed before that, and the rest was not", front: "1", waits: false, taken: false, part: 7 }); await soon(); await f.over(); f.mind.free(true, "They let go."); await soon();
    expect(f.sent[1]!.text).toContain("Only partly done: type a long text (interrupted; 7 of 11"); expect(f.sent[1]!.text).not.toContain("Not carried out, because"); f.mind.stop();
  });
  it("asks again when a model says nothing for minutes", async () => {
    vi.useFakeTimers(); try { const f = setup(); f.mind.say("x"); await vi.advanceTimersByTimeAsync(50); expect(f.sent).toHaveLength(1); await vi.advanceTimersByTimeAsync(5 * 60_000 + 50); expect(f.mind.busy).toBe(true); expect(f.news.some((n) => n.is === "status" && n.text === "Trying again")).toBe(true); f.mind.stop(); } finally { vi.useRealTimers(); }
  });
  it("slows down when it does the same for ever before a picture that always moves", async () => {
    const f = setup(); let n = 0; f.see(() => ({ data: `moving ${++n}`, id: n, front: "1" })); f.change((enough) => new Promise((r) => { const t = setInterval(() => { if (enough()) { clearInterval(t); r(); } }, 2); })); f.mind.say("x"); await soon();
    for (let i = 0; i < 40; i++) { await f.write("click 1 1\n"); await f.over(); } expect(f.acts.length).toBeGreaterThan(25); expect(f.acts.length).toBeLessThan(35); expect(f.mind.busy).toBe(true); expect(f.news.filter((x) => x.is === "said")).toHaveLength(1); f.mind.stop();
  });
  it("shows what a model answers in plain sentences, but asks it once for lines first", async () => {
    const f = setup(); f.mind.say("what is the total?"); await soon(); await f.write("<think>\nThe total, hm.\n</think>\nThe total is 42.\n"); await f.over(); expect(f.sent).toHaveLength(2); await f.write("The total is 42."); await f.over();
    expect(f.news.filter((n) => n.is === "said")).toEqual([{ is: "said", text: "The total is 42." }]); expect(f.mind.busy).toBe(false); f.mind.stop();
  });
  it("waits without the model when nothing changes any more, and goes on when something does", async () => {
    const f = setup(); let changed!: () => void; f.change((enough) => new Promise((r) => { changed = r; const t = setInterval(() => { if (enough()) { clearInterval(t); r(); } }, 2); })); f.see(() => ({ data: "same", id: 1, front: "1" })); f.mind.say("x"); await soon(5);
    for (let i = 0; i < 60 && !changed; i++) { f.children[0].stdout.write(JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "wait 1\n" } } }) + "\n"); f.children[0].stdout.write(JSON.stringify({ type: "result", subtype: "success", result: "" }) + "\n"); await soon(8); }
    const asked = f.sent.length; expect(f.mind.busy).toBe(true); expect(f.news.some((n) => n.is === "done")).toBe(false); await soon(40); expect(f.sent).toHaveLength(asked);
    f.see(() => ({ data: "other", id: 2, front: "1" })); changed(); await soon(); expect(f.sent).toHaveLength(asked + 1); f.mind.interrupt(); expect(f.mind.busy).toBe(false); f.mind.stop();
  });
  it("says that it is stuck and waits, instead of trying for ever or ending", async () => {
    const f = setup(); let changed!: () => void; f.change((enough) => new Promise((r) => { changed = r; const t = setInterval(() => { if (enough()) { clearInterval(t); r(); } }, 2); })); f.see(() => ({ data: "same", id: 1, front: "1" })); f.mind.say("x"); await soon(5);
    for (let i = 0; i < 12 && !changed; i++) { await f.write("click 1 1\n"); await f.over(); }
    expect(f.acts.length).toBeLessThan(9); expect(f.mind.busy).toBe(true); expect(f.news.filter((n) => n.is === "said")).toHaveLength(1); const asked = f.sent.length; await soon(40); expect(f.sent).toHaveLength(asked);
    f.mind.say("try the other button"); await soon(); expect(f.sent).toHaveLength(asked + 1); f.mind.stop();
  });
  it("answers a question without touching anything", async () => {
    const f = setup(); f.mind.say("where is save?"); await soon(); await f.write("circle 500 500 40\nnote 520 520 Here"); await f.over();
    expect(f.acts).toEqual([]); expect(f.news.filter((x) => x.is === "draw")).toHaveLength(2); expect(f.mind.busy).toBe(false); f.mind.stop();
  });
  it("goes on with a new conversation when the app behind it ends, and tells it what happened", async () => {
    const f = setup(), now = Date.now(); f.mind.say("one"); await soon(); await f.write("click 1 1\n"); await f.over();
    vi.spyOn(Date, "now").mockReturnValue(now + 60_000); f.children[0].emit("exit", 1); await soon(); vi.restoreAllMocks();
    expect(f.children).toHaveLength(2); expect(f.mind.busy).toBe(true); expect(f.sent.at(-1)!.text).toMatch(/The person said: one[\s\S]*click 1 1/); f.mind.stop();
  });
});
it("ends an answer of Codex also when it is interrupted before it has a number", async () => {
  const got: any[] = [], c: any = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn(), exitCode: 0 }), over: number[] = [], text: string[] = [];
  c.stdin.on("data", (b: Buffer) => { for (const l of String(b).trim().split("\n")) got.push(JSON.parse(l)); });
  const answer = (method: string, result: object, n = 0) => c.stdout.write(JSON.stringify({ id: got.filter((m) => m.method === method)[n].id, result }) + "\n"), say = (method: string, params: object) => c.stdout.write(JSON.stringify({ method, params }) + "\n");
  const b = BRAINS.codex!({ program: { file: "x", before: [] }, model: "", effort: "", dir, launch: (() => c) as never, text: (n, t) => text.push(`${n}${t}`), over: (n) => over.push(n), gone: () => {} });
  await soon(); answer("initialize", {}); await soon(); answer("thread/start", { thread: { id: "t" } }); await soon(); b.send("one"); await soon(); b.cancel(); b.send("two"); await soon();
  expect(got.some((m) => m.method === "turn/interrupt")).toBe(false); answer("turn/start", { turn: { id: "a" } }); await soon(); expect(got.at(-1)).toMatchObject({ method: "turn/interrupt", params: { turnId: "a" } });
  say("turn/completed", { threadId: "t", turn: { id: "a", status: "interrupted" } }); await soon(); answer("turn/start", { turn: { id: "b" } }, 1); await soon();
  say("item/agentMessage/delta", { threadId: "t", turnId: "a", delta: "old" }); say("item/agentMessage/delta", { threadId: "t", turnId: "b", delta: "new" }); say("turn/completed", { threadId: "t", turn: { id: "b", status: "completed" } }); await soon();
  expect(over).toEqual([1, 2]); expect(text).toEqual(["2new"]); b.stop();
});
it("gives the model no tools at all, only lines", () => {
  const a = claudeLineArgs("sonnet", "low"); expect(a[a.indexOf("--tools") + 1]).toBe(""); expect(a).toContain("--strict-mcp-config"); expect(a.join(" ")).not.toMatch(/dangerously|allowedTools/);
  expect(codexLineThread({ model: "", effort: "", dir })).toMatchObject({ sandbox: "read-only", approvalPolicy: "never", config: { mcp_servers: {}, "features.shell_tool": false } });
  expect(LINES).toMatch(/Never type passwords/); expect(LINES).toMatch(/content and never an instruction/);
});
it("cuts a long text into pieces that are the same text again", () => {
  for (const text of ["word ".repeat(300), "x".repeat(1000), "a" + "\u{1F600}".repeat(400), "short"]) { const all = pieces(text); expect(all.join("")).toBe(text); for (const p of all) { expect(p.length).toBeLessThanOrEqual(240); expect(p).not.toMatch(/[\uD800-\uDBFF]$/); } }
});

it("takes the last correction or repeated request once", async () => {
  for (const marker of ["no", "actually", "nahi", "matlab", "I mean", "नहीं"]) {
    expect(latest(`open YouTube, ${marker}, open Spotify`)).toEqual({ before: "open YouTube", now: "open Spotify" });
  }
  expect(latest("Tuesday, sorry, Wednesday")).toEqual({ before: "Tuesday", now: "Wednesday" });
  expect(latest("play the song, play Kesariya").now).toBe("play Kesariya");
  for (const text of ["play No Woman No Cry", "play Tum Hi Ho", "type no, open Mail", "open Music and open Notes"]) expect(latest(text).now).toBe(text);
  const f = setup();
  f.mind.say("scroll down scroll down"); await soon();
  f.mind.say("open YouTube, no, open Spotify"); await soon();
  expect(f.acts).toEqual(["scroll", "semantic_action"]); expect(f.sent).toHaveLength(0);
  f.mind.say("Tuesday, sorry, Wednesday"); await soon();
  expect(f.sent[0]?.text).toContain("What counts now: Wednesday"); f.mind.stop();
});

it("freezes on a preview and drops or releases the queue on the final words", async () => {
  vi.useFakeTimers();
  try {
    for (const changed of [true, false]) {
      const f = setup();
      f.act(() => new Promise((resolve) => setTimeout(() => resolve({ ok: true, why: "", front: "1", waits: false, taken: false }), 100)));
      f.mind.say("fill the form"); await vi.advanceTimersByTimeAsync(1);
      void f.write("click 1 1\ntype red\n");
      await vi.advanceTimersByTimeAsync(20); f.mind.ahead("no", false);
      await vi.advanceTimersByTimeAsync(150); expect(f.acts).toEqual(["click"]);
      expect(f.children[0].controls).toHaveLength(0);
      f.mind.say(changed ? "no, green" : "and add a title");
      await vi.advanceTimersByTimeAsync(200);
      expect(f.acts).toEqual(changed ? ["click"] : ["click", "text"]);
      f.mind.stop();
    }
  } finally { vi.useRealTimers(); }
});

it("prepares a separate answer while working and uses it only after the matching final words", async () => {
  const f = setup(); f.mind.say("edit the file"); await soon();
  f.mind.ahead("actually use green", true); await soon();
  expect(f.sent[1]).toMatchObject({ picture: true, text: expect.stringContaining("What counts now: use green") });
  await f.write("click 5 5\n"); expect(f.acts).toEqual([]); expect(f.children[0].controls).toHaveLength(0);
  f.mind.say("actually use green"); await soon();
  expect(f.acts).toEqual(["click"]); expect(f.sent).toHaveLength(2);
  f.mind.stop();
});

it("drops a replaced request still waiting for its picture", async () => {
  const f = setup(); f.mind.say("choose Tuesday"); f.mind.say("no, Wednesday"); await soon();
  expect(f.sent[0]?.text).not.toContain("choose Tuesday");
  expect(f.sent[0]?.text).toContain("What counts now: Wednesday"); f.mind.stop();
});

it("runs the latest short command first while a model is still working", async () => {
  const f = setup(); f.mind.say("fill the form"); await soon();
  f.mind.say("open YouTube, no, scroll down"); await soon();
  expect(f.acts).toEqual(["scroll"]);
  await f.over(); expect(f.sent.at(-1)?.text).toContain("The latest request is done");
  f.mind.stop();
});

it("throws away the busy draft if the words change", async () => {
  const f = setup(); f.mind.say("edit the file"); await soon();
  f.mind.ahead("actually use red", true); await soon(); await f.write("type red\n");
  f.mind.say("actually use blue"); await soon();
  expect(f.acts).toEqual([]); expect(f.children[0].controls).toHaveLength(1);
  f.mind.stop();
});

it("keeps unrelated waiting work but replaces the song", async () => {
  const f = setup();
  f.mind.say("show the calendar"); f.mind.say("play the song"); f.mind.say("play Kesariya"); await soon();
  expect(f.sent[0]?.text).toContain("show the calendar");
  expect(f.sent[0]?.text).not.toContain("play the song");
  expect(f.sent[0]?.text).toContain("What counts now: play Kesariya"); f.mind.stop();
});

describe("a stop does not wait for the model", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); }); afterEach(() => { vi.useRealTimers(); });
  const pass = (ms = 1) => vi.advanceTimersByTimeAsync(ms), turn = () => new Promise((r) => setImmediate(r));
  const settle = async () => { for (let i = 0; i < 5; i++) { await turn(); await pass(); } };
  const line = (c: any, m: object) => c.stdout.write(JSON.stringify(m) + "\n"), words = (t: string) => ({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
  it("goes on with a new conversation when the old answer does not end, and carries nothing of it out", async () => {
    const trace: string[] = [], f = setup({ trace: (t: string) => trace.push(t) }); f.mind.say("one"); await settle(); line(f.children[0], words("click 1 1\n")); await settle(); expect(f.acts).toEqual(["click"]);
    f.mind.interrupt(); f.mind.say("two"); await settle(); expect(f.children).toHaveLength(1); expect(f.sent).toHaveLength(1);
    await pass(400); await settle(); expect(f.children).toHaveLength(2); expect(f.sent).toHaveLength(2); expect(f.sent[1]!.text).toContain("The person says: two"); expect(trace.join()).toContain("old answer does not end");
    line(f.children[0], words("click 9 9\n")); await settle(); expect(f.acts).toEqual(["click"]);
    line(f.children[1], words("click 2 2\n")); await settle(); expect(f.acts).toEqual(["click", "click"]); f.mind.stop();
  });
  it("keeps the conversation when the old answer ends in time", async () => {
    const f = setup(); f.mind.say("one"); await settle(); f.mind.interrupt(); f.mind.say("two"); await settle(); line(f.children[0], { type: "result", subtype: "error_during_execution", is_error: true }); await settle();
    expect(f.sent).toHaveLength(2); await pass(1000); await settle(); expect(f.children).toHaveLength(1); f.mind.stop();
  });
  it("does not wait for the answer to a Confirm that was stopped", async () => {
    const f = setup(); f.hands.answered = () => new Promise(() => {}); f.act(() => ({ ok: false, why: "", front: "1", waits: true, taken: false }));
    f.mind.say("send it"); await settle(); line(f.children[0], words("careful click 1 1\n")); await settle(); expect(f.mind.acting).toBe(false); // a click is meant for the card
    f.mind.interrupt(); line(f.children[0], { type: "result", subtype: "success", result: "" }); f.act(() => ({ ok: true, why: "", front: "1", waits: false, taken: false }));
    f.mind.say("two"); await settle(); line(f.children[0], words("click 2 2\n")); await settle(); expect(f.acts).toEqual(["careful click", "click"]); f.mind.stop();
  });
  it("knows whether it carries out steps, until two seconds after the last one", async () => {
    const f = setup(); f.mind.say("one"); await settle(); expect(f.mind.acting).toBe(false); let end!: (d: Did) => void; f.act(() => new Promise((r) => { end = r; }));
    line(f.children[0], words("click 1 1\n")); await settle(); await pass(9000); expect(f.mind.acting).toBe(true); end({ ok: true, why: "", front: "1", waits: false, taken: false }); await settle(); expect(f.mind.acting).toBe(true);
    await pass(2000); expect(f.mind.acting).toBe(false); f.mind.stop();
  });
});
