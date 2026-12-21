import { spawn } from "node:child_process";
import { createServer, connect } from "node:net";
import { describe, expect, it } from "vitest";
import { providerForImage } from "@xray/schema";
import { cpuSeconds, macAct, macApp, macConnections, macProcesses, MacSnapshots, parseLaunchctl, parseLsof, parseNetstat, parsePs, PcModel } from "@xray/engine";
import { Terminals } from "../apps/desktop/electron/terminals";

describe("reading what macOS says", () => {
  it("programs", () => {
    const [a, b, c] = parsePs(`    1     0 Ss    14320   1:02.50 Mon Dec 21 09:00:01 2026     /sbin/launchd
  812     1 T    204800 1-02:03:04.00 Mon Dec  7 10:11:12 2026     /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
 9001   812 S+     1024   0:00.10 Mon Dec 21 16:00:00 2026     /Users/a/.local/share/claude/versions/2.1.353\nnonsense\n`);
    expect(a).toMatchObject({ pid: 1, name: "launchd", cpu: 62.5, mem: 14320 * 1024, paused: false });
    expect(b).toMatchObject({ parent: 1, name: "Google Chrome", paused: true, start: new Date(2026, 11, 7, 10, 11, 12).getTime() });
    expect(providerForImage(c.name)).toBe("claude-code");
    expect(cpuSeconds("1-02:03:04.00")).toBe(93784);
    expect(macApp("/Applications/Google Chrome.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper")).toEqual({ path: "/Applications/Google Chrome.app", title: "Google Chrome" });
  });
  it("connections, services and traffic", () => {
    expect(parseLsof("p812\nf20\nn192.168.1.5:50000->140.82.112.3:443\nn[2001:db8::5]:50001->[2607:6bc0::10]:443\np9\nn*:80\n")).toEqual([{ pid: 812, local: 50000, address: "140.82.112.3", port: 443 }, { pid: 812, local: 50001, address: "2607:6bc0::10", port: 443 }]);
    expect(parseLaunchctl("PID\tStatus\tLabel\n501\t0\tcom.apple.trustd\n-\t0\tcom.apple.idle\n77\t0\tapplication.com.x.1\n").map((s) => [s[0], s[2], s[3]])).toEqual([["com.apple.trustd", "Running", 501], ["com.apple.idle", "Stopped", 0]]);
    expect(parseNetstat("Name Mtu Network Address Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll\nlo0 16384 <Link#1> 5 0 999 5 0 999 0\nen0 1500 <Link#4> aa:bb:cc:dd:ee:ff 10 0 1000 20 0 2000 0\nen0 1500 192.168.1 192.168.1.5 10 - 1000 20 - 2000 -\n")).toEqual({ in: 1000, out: 2000 });
  });
});

describe.skipIf(process.platform !== "darwin")("on a real Mac", () => {
  it("sees programs, connections and its own use", async () => {
    const server = createServer().listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
    const port = (server.address() as { port: number }).port, socket = connect(port, "127.0.0.1"); await new Promise((r) => socket.once("connect", r));
    expect((await macProcesses()).find((p) => p.pid === process.pid)?.name).toMatch(/node/);
    expect((await macConnections()).some((c) => c.pid === process.pid && c.port === port)).toBe(true);
    const from = new MacSnapshots(), model = new PcModel(); model.add(await from.take()); await new Promise((r) => setTimeout(r, 1000));
    const v = model.add(await from.take());
    expect(v.apps.length).toBeGreaterThan(20); expect(v.services.length).toBeGreaterThan(20); expect(v.memTotal).toBeGreaterThan(2e9); expect(v.memUsed).toBeGreaterThan(1e8); expect(v.memUsed).toBeLessThan(v.memTotal);
    socket.destroy(); server.close();
  }, 30_000);

  it("pauses, resumes and stops exactly the program it was asked to", async () => {
    const child = spawn("/bin/sleep", ["100"]), me = async () => (await macProcesses()).find((p) => p.pid === child.pid && !p.name.includes("defunct"));
    const start = (await me())!.start;
    expect(await macAct("pause", child.pid!, start)).toBe("ok"); expect((await me())!.paused).toBe(true);
    expect(await macAct("resume", child.pid!, start)).toBe("ok"); expect((await me())!.paused).toBe(false);
    expect(await macAct("stop", child.pid!, start - 60_000)).toBe("gone");
    const ended = new Promise((r) => child.once("exit", r)); expect(await macAct("stop", child.pid!, start)).toBe("ok"); await ended;
  }, 30_000);

  it("opens a real terminal", async () => {
    let ended = false; const t = new Terminals(() => {}, () => { ended = t.list().every((x) => x.exit !== null); });
    const id = t.open({ title: "t", agent: null, folder: "/tmp", file: "/bin/zsh", args: ["-c", "echo hello from the mac"] });
    for (let i = 0; i < 100 && !ended; i++) await new Promise((r) => setTimeout(r, 50));
    expect(t.text(id).text).toContain("hello from the mac");
  }, 15_000);
});
