import { describe, expect, it } from "vitest";
import { PcModel, type Snapshot } from "@xray/engine";
import { describeDestination } from "@xray/graph";

const base = (x: Partial<Snapshot> = {}): Snapshot => ({
  t: 1000, cores: 8, cpu: 12, memUsed: 4, memTotal: 16, netIn: 10, netOut: 5, info: [], conns: [], names: [],
  procs: [[10, 1, "chrome.exe", 100, 3, 200, 5, 1, 0], [11, 10, "chrome.exe", 110, 2, 100, 0, 0, 0], [20, 1, "claude.exe", 120, 1, 50, 0, 0, 1], [30, 4, "svchost.exe", 5, 0, 9, 0, 0, 0]], ...x,
});

describe("whole-computer view", () => {
  it("adds up a program's processes and shows its proper name, services and agent", () => {
    const v = new PcModel().add(base({ info: [[10, "C:\\Chrome\\chrome.exe", "Google Chrome"], [11, "C:\\Chrome\\chrome.exe", "Google Chrome"]], services: [["Dnscache", "DNS Client", "Running", 30, "Auto"]] }));
    const chrome = v.apps.find((a) => a.title === "Google Chrome")!;
    expect(chrome).toMatchObject({ cpu: 5, mem: 300, disk: 6, provider: null });
    expect(chrome.processes.map((p) => p.pid)).toEqual([10, 11]);
    const claude = v.apps.find((a) => a.program === "claude.exe")!;
    expect(claude.provider).toBe("claude-code");
    expect(claude.processes[0].paused).toBe(true);
    expect(v.apps.find((a) => a.program === "svchost.exe")!.services).toEqual(["DNS Client"]);
  });

  it("names a site from its lookup, names the owner otherwise, and says so when neither is known", () => {
    const m = new PcModel();
    m.add(base({ conns: [[10, "tcp", "140.82.112.3", 443, "open", 0, 0], [10, "udp", "99.99.1.1", 443, "moved", 1, 1], [10, "tcp", "127.0.0.1", 80, "open", 0, 0]] }));
    const at = (ip: string) => m.view.sites.find((x) => x.address === ip)!;
    expect(at("140.82.112.3")).toMatchObject({ name: null, owner: "GitHub", local: false });
    expect(at("99.99.1.1")).toMatchObject({ name: null, owner: null });
    expect(at("127.0.0.1").local).toBe(true);
    m.add(base({ t: 2000, names: [["140.82.112.3", "api.github.com", 0]], conns: [[10, "tcp", "140.82.112.3", 443, "open", 100, 20]] }));
    expect(at("140.82.112.3")).toMatchObject({ name: "api.github.com", owner: "GitHub", in: 100, out: 20, open: true });
    expect(at("99.99.1.1").open).toBe(false);
    expect(m.view.sites.filter((x) => x.address === "140.82.112.3")).toHaveLength(1);
  });

  it("never gives one program's site name to another when a shared address has several", () => {
    const m = new PcModel(), row = (pid: number, bytes: number) => [pid, "tcp", "104.18.1.1", 443, "open", bytes, 0] as Snapshot["conns"][number];
    m.add(base({ names: [["104.18.1.1", "a.example", 10], ["104.18.1.1", "b.example", 20]], conns: [row(10, 5), row(20, 7), row(30, 9)] }));
    expect(m.view.sites.map((s) => [s.app, s.name, s.owner, s.in]).sort()).toEqual([["chrome.exe", "a.example", "Cloudflare", 5], ["claude.exe", "b.example", "Cloudflare", 7], ["svchost.exe", null, "Cloudflare", 9]]);
    m.add(base({ names: [["104.18.1.1", "c.example", 10]], conns: [row(10, 1)] }));
    expect(m.view.sites.filter((s) => s.app === "chrome.exe").map((s) => [s.name, s.in, s.open]).sort()).toEqual([["a.example", 5, false], ["c.example", 1, true]]);
  });

  it("turns bytes since the last look into a rate, however long ago that was", () => {
    const v = new PcModel().add(base({ span: 4, conns: [[10, "tcp", "140.82.112.3", 443, "moved", 400, 40]] }));
    expect(v.apps.find((a) => a.program === "chrome.exe")).toMatchObject({ netIn: 100, netOut: 10, totalIn: 400 });
    expect(v.sites[0].open).toBe(false);
  });

  it("keeps totals after a connection or program has gone, and forgets nothing it cannot know", () => {
    const m = new PcModel();
    m.add(base({ conns: [[10, "tcp", "140.82.112.3", 443, "moved", 100, 1]] }));
    const v = m.add(base({ t: 2000, conns: [[10, "tcp", "140.82.112.3", 443, "moved", 50, 1]], events: [[1, 1500, 40, 20, "git.exe", 0], [0, 1600, 40, 20, "", 3]] }));
    expect(v.apps.find((a) => a.program === "chrome.exe")).toMatchObject({ netIn: 50, totalIn: 150, totalOut: 2 });
    expect(v.events).toMatchObject([{ started: true, program: "git.exe", by: "claude.exe" }, { started: false, program: "git.exe", exit: 3 }]);
  });

  it("stays bounded on a busy computer", () => {
    const m = new PcModel();
    for (let n = 0; n < 6; n++) m.add(base({ t: n, conns: Array.from({ length: 1000 }, (_, i) => [10, "tcp", `99.${n}.${i >> 8}.${i & 255}`, 443, "open", 1, 1]), files: Array.from({ length: 1000 }, (_, i) => [10, `C:\\${n}\\${i}`, 1, 1]) }));
    expect(m.view.sites.length).toBe(4000);
    expect(m.view.sites[0].address.startsWith("99.5.")).toBe(true);
    expect(m.view.files.length).toBe(300);
  });
});

describe("site owners", () => {
  it.each([["3.146.253.31:443", "Amazon"], ["[2607:6bc0::10]:443", "Anthropic"], ["104.18.32.47:443", "Cloudflare"], ["clients4.google.com:443", "Google"], ["rr1.googlevideo.com", "YouTube"], ["notgoogle.com", undefined]])("%s is %s", (address, owner) => {
    expect(describeDestination(address)?.owner).toBe(owner);
  });
});
