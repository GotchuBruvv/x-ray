import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import type { MachinesView } from "../apps/desktop/electron/machines";
import { destination, machineAction, MachineList, remoteApp, TakeOver, Where } from "../apps/desktop/src/components/Machines";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("../apps/desktop/src/lib/api", () => ({ api: { machines: invoke }, hasBridge: false }));
const desktop = createRequire(new URL("../apps/desktop/package.json", import.meta.url));
const { createElement } = desktop("react"), { renderToStaticMarkup } = desktop("react-dom/server");
const h = { at: 0, os: "Linux", cpus: 8, cpu: .32, memory: 16e9, free: 6e9, disk: 90e9, tools: ["git", "claude", "codex"], out: ["codex"], builds: [] } as MachinesView["here"]["health"];
const box = { id: "m12345678", name: "Office", target: "me@box", port: 22, mode: "prefer", stays: true, health: h, state: "ready", note: "", ports: [{ there: 80, here: 9000 }] } as const;
const view: MachinesView = { here: { mode: "normal", stays: false, health: h, laptop: true, lid: "sleeps" }, balance: false, ssh: true, machines: [{ ...box, ports: [...box.ports] }], found: ["home"], builds: [] };
const empty = { ...view, machines: [] };
const show = (component: unknown, data = view) => renderToStaticMarkup(createElement(component, { view: data, id: "local", onTerminal: vi.fn(), say: vi.fn() })) as string;
const withBuild = (phase: MachinesView["builds"][number]["phase"]) => ({ ...view, builds: [{
  id: "b", machine: box.id, title: "Website", folder: "/site", goal: "Add links", phase, stands: "local", branch: "xray/work", base: "", startedAt: 0,
  progress: { now: "Testing links", at: 0, notes: "", ask: "" as const, goals: [{ id: "1", text: "Links", who: "", note: "", state: "done" as const }], tasks: [] },
}] });

it("shows destinations only with machines and drops a removed destination", () => {
  expect(show(Where, empty)).toBe("");
  expect(show(Where)).toMatch(/As set under Machines.*This computer.*The one with the most room.*Office/);
  for (const id of [undefined, "auto", "here", box.id]) expect(destination(view, id)).toBe(id);
  expect(destination(empty, box.id)).toBeUndefined();
  expect(destination(view, "mffffffff")).toBeUndefined();
});

it("shows local settings, the lid warning and saved ssh names even before adding a machine", () => {
  const html = show(MachineList, empty);
  for (const text of ["32% load", "6.0 GB free memory", "Closing the lid puts it to sleep", "Open lid settings", "Only when I choose it", "Send new builds", "Add another machine", 'value="home"']) expect(html).toContain(text);
  expect(show(MachineList, { ...view, here: { ...view.here, laptop: false } })).not.toContain("Open lid settings");
});

it("offers only missing installs and sign ins and shows the local port", () => {
  const html = show(MachineList);
  for (const text of ["me@box:22", "Ready", "90.0 GB free disk", "Install tmux", "Sign in to Codex", "localhost:9000", "Close port"]) expect(html).toContain(text);
  expect(html).not.toMatch(/Install Git|Install Codex|Sign in to Claude/);
  expect(remoteApp(h, "codex")).toBe("Sign in first");
  expect(remoteApp(h, "claude-code")).toBe("Installed");
  expect(remoteApp(h, "opencode")).toBe("Not installed");
});

it("shows who stands by for this terminal and offers a move", () => {
  expect(show(TakeOver, empty)).toBe("");
  expect(show(TakeOver)).toMatch(/Let another machine take over.*Go on on another machine/);
  expect(show(TakeOver, withBuild("standby"))).toMatch(/Office is standing by.*Stop standing by/);
});

it("shows progress, the returned branch and actions for each phase", () => {
  const running = show(MachineList, withBuild("running")), done = show(MachineList, withBuild("done")), standby = show(MachineList, withBuild("standby"));
  expect(running).toMatch(/Website on Office.*1 of 1 goals done. Testing links.*xray\/work.*Add something.*Open terminal.*Stop.*Bring the work back.*Go on here/);
  expect(running).not.toContain("Remove from the list");
  expect(done).toContain("Remove from the list");
  expect(done).toContain("Open terminal"); // it says why it ended
  expect(done).not.toContain("Add something");
  expect(standby).toContain("Stop standing by");
  expect(standby).not.toMatch(/Bring the work back|Go on here|Remove from the list/);
});

it("opens returned terminals, reports branches and releases controls after a failure", async () => {
  const props = { say: vi.fn(), onTerminal: vi.fn() }, busy = vi.fn(), done = vi.fn();
  for (const action of ["setup", "install", "signin", "attach", "back", "move"] as const) {
    invoke.mockResolvedValueOnce("term");
    await machineAction(props, busy, action, { id: box.id });
    expect(invoke).toHaveBeenLastCalledWith(action, { id: box.id });
    expect(props.onTerminal).toHaveBeenLastCalledWith("term");
  }
  invoke.mockResolvedValueOnce("xray/work");
  await machineAction(props, busy, "bring");
  expect(props.say).toHaveBeenCalledWith("The work is on branch xray/work.");
  expect(props.onTerminal).toHaveBeenCalledTimes(6);
  invoke.mockRejectedValueOnce(new Error("It does not answer."));
  await machineAction(props, busy, "add-wish", {}, done);
  expect(props.say).toHaveBeenLastCalledWith("It does not answer.");
  expect(done).not.toHaveBeenCalled();
  expect(busy.mock.calls.slice(-2)).toEqual([[true], [false]]);
});
