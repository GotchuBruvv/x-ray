import { afterEach, beforeEach, expect, it, vi } from "vitest";

const made: FakeWindow[] = [];
const mouse = { x: 0, y: 0 };
const area = { x: 0, y: 0, width: 1000, height: 1000 };
/** Runs what is sent to the page in this test's own document. */
class FakeWindow {
  visible = false;
  through = true;
  constructor() {
    made.push(this);
  }
  webContents = {
    setWindowOpenHandler: () => undefined,
    on: () => undefined,
    executeJavaScript: async (code: string) =>
      new Function("dive", `return ${code}`)(Reflect.get(window, "dive")),
  };
  loadURL = async () => undefined;
  isDestroyed = () => false;
  isVisible = () => this.visible;
  getBounds = () => area;
  setBounds = () => undefined;
  setAlwaysOnTop = () => undefined;
  setContentProtection = () => undefined;
  destroy = () => undefined;
  showInactive = () => {
    this.visible = true;
  };
  hide = () => {
    this.visible = false;
  };
  setIgnoreMouseEvents = (on: boolean) => {
    this.through = on;
  };
}
vi.mock("electron", () => ({
  BrowserWindow: FakeWindow,
  screen: {
    getPrimaryDisplay: () => ({ id: 1, bounds: area }),
    getDisplayMatching: () => ({ id: 1, bounds: area }),
    screenToDipRect: (_: unknown, r: unknown) => r,
    getCursorScreenPoint: () => mouse,
  },
}));
const { DiveCanvas, PAGE } = await import("./dive-canvas");

const under = () => 44;
const pass = (ms = 1) => vi.advanceTimersByTimeAsync(ms);
const count = (what: string) => document.querySelectorAll(what).length;
let canvas: InstanceType<typeof DiveCanvas>;
const tell = (event: Parameters<typeof canvas.tell>[0]) => canvas.tell(event, under);
const draw = () => {
  tell({ ev: "draw", shape: { is: "box", x: 1, y: 1, x2: 50, y2: 50 } });
  tell({ ev: "draw", shape: { is: "label", x: 5, y: 5, text: "Here" } });
  tell({ ev: "draw", shape: { is: "note", x: 500, y: 500, text: "Read this" } });
};

beforeEach(() => {
  vi.useFakeTimers();
  made.length = 0;
  mouse.x = mouse.y = 0;
  document.documentElement.className = "";
  document.body.innerHTML = PAGE.slice(PAGE.indexOf("<svg id"), PAGE.indexOf("<script>"));
  new Function(PAGE.slice(PAGE.indexOf("<script>") + 8, PAGE.indexOf("</script>")))();
  canvas = new DiveCanvas();
});
afterEach(() => {
  canvas.stop();
  vi.useRealTimers();
});

for (const ev of ["clear", "stopped", "paused"]) {
  it(`leaves nothing on the screen after "${ev}", also when nothing works`, async () => {
    draw();
    tell({ ev: "said", text: "An answer" });
    tell({ ev: "acting", at: { x: 5, y: 5 } });
    await pass();
    expect([count(".note"), count(".label"), count("#marks > *"), count(".say"), count(".ripple")]).toEqual([
      1, 1, 1, 1, 1,
    ]);
    tell({ ev });
    expect(made[0]?.visible).toBe(false); // at once
    await pass();
    expect(count(".note,.label,.say,.ripple,#marks > *")).toBe(0);
  });
}

it("does not draw what was asked for before a stop", async () => {
  draw(); // the page is still loading
  tell({ ev: "clear" });
  await pass();
  expect(count(".note,.label,#marks > *")).toBe(0);
});

it("lets marks and labels fade after the work, and keeps the cards", async () => {
  tell({ ev: "task_started", goal: "g" });
  draw();
  tell({ ev: "task_done", verdict: "verified" });
  await pass(11_000);
  expect([count(".label"), count("#marks > *")]).toEqual([1, 1]);
  await pass(1_500);
  expect([count(".label"), count("#marks > *"), count(".note")]).toEqual([0, 0, 1]);
});

it("has an X on every card and one button for all, and only when the work is over", async () => {
  tell({ ev: "task_started", goal: "g" });
  draw();
  tell({ ev: "said", text: "An answer" });
  await pass();
  expect(document.documentElement.classList.contains("free")).toBe(false);
  tell({ ev: "task_done", verdict: "verified" });
  await pass();
  expect(document.documentElement.classList.contains("free")).toBe(true);
  tell({ ev: "task_started", goal: "next" });
  tell({ ev: "task_done", verdict: "cancelled" }); // a stopped one leaves no card without its X behind either
  tell({ ev: "said", text: "An answer" });
  tell({ ev: "draw", shape: { is: "note", x: 500, y: 500, text: "Read this" } });
  tell({ ev: "draw", shape: { is: "label", x: 5, y: 5, text: "Here" } });
  await pass();
  expect(document.documentElement.classList.contains("free")).toBe(true);
  const all = document.querySelector<HTMLButtonElement>("#all");
  expect([count(".note > button[aria-label=Close]"), count(".say > button[aria-label=Close]"), all?.hidden]).toEqual([
    1,
    1,
    false,
  ]);
  document.querySelector<HTMLButtonElement>(".note > button")?.click();
  expect([count(".note"), count(".say"), all?.hidden]).toEqual([0, 1, false]);
  all?.click();
  expect([count(".say,.label,#marks > *"), all?.hidden]).toEqual([0, true]);
});

it("catches the mouse on a button only, and nowhere while it works", async () => {
  tell({ ev: "task_started", goal: "g" });
  draw();
  await pass();
  const x = document.querySelector<HTMLButtonElement>(".note > button");
  if (!x) throw new Error("no X");
  x.getBoundingClientRect = () => new DOMRect(490, 490, 24, 24);
  mouse.x = mouse.y = 500;
  await pass(300);
  expect(made[0]?.through).toBe(true);
  tell({ ev: "task_done", verdict: "verified" });
  await pass(300);
  expect(made[0]?.through).toBe(false);
  mouse.x = 600; // on the card, beside its X
  await pass(300);
  expect(made[0]?.through).toBe(true);
  mouse.x = 500;
  await pass(300);
  tell({ ev: "task_started", goal: "next" });
  expect(made[0]?.through).toBe(true);
});
