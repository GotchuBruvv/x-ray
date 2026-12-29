import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir, type NetworkInterfaceInfo } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { makeEvent } from "@xray/schema";
import { RemoteClient, keyPair, parseOffer } from "../packages/remote/src/index";
import * as remote from "../apps/desktop/electron/remote";
import { XRayService } from "../apps/desktop/electron/service";

it("chooses the first external RFC1918 IPv4 and refuses a public-only network", () => {
  const nic = (address: string, internal = false) => ({ family: "IPv4", address, internal } as NetworkInterfaceInfo);
  const skip = [nic("10.0.0.1", true), nic("172.15.0.1"), nic("172.32.0.1"), nic("192.169.1.1")];
  expect(() => remote.lanAddress({ skip })).toThrow();
  expect(remote.lanAddress({ skip, lan: [nic("172.31.1.8"), nic("192.168.1.2")] })).toBe("172.31.1.8");
});

it("alerts once per overlap and keeps only fresh metrics without copying event details", () => {
  const activity = new remote.RemoteActivity();
  const event = makeEvent({
    source: "fixture", kind: "file.write", actor: { provider: "codex" },
    resource: { type: "file", id: "private", display: "private" },
    evidence: { classification: "fixture", confidence: "exact", reason: "test" },
  });
  const other = { ...event, actor: { ...event.actor, provider: "claude-code" as const } };
  expect(activity.ingest([event, event])).toEqual([]);
  const alerts = activity.ingest([other, event, { ...event, kind: "tool.error" }]);
  expect(alerts.map(n => n.level)).toEqual(["warning", "error"]);
  expect(JSON.stringify(alerts)).not.toContain("private");
  const sample = { ...event, kind: "resource.sample" as const };
  activity.ingest([sample, { ...sample, operation: { ...sample.operation, cpu_pct: 5 } }]);
  const at = Date.parse(event.occurred_at);
  expect(activity.samples(at)).toEqual([{ cpu_pct: 5 }]);
  expect(activity.samples(at + 7000)).toEqual([]);
});

it("connects a phone that scanned the code with every right, keeps what is unticked, and revokes offline", async () => {
  const dir = mkdtempSync(join(tmpdir(), "xray-remote-"));
  const address = vi.spyOn(remote, "lanAddress").mockReturnValue("127.0.0.1");
  let service = new XRayService(dir, "");
  const phone = new RemoteClient(keyPair());
  try {
    expect(service.settings.remoteEnabled).toBe(false);
    expect(() => service.remoteOffer()).toThrow();
    await service.remoteEnable(true);
    const offer = parseOffer(service.remoteOffer().qrPayload);
    if (process.platform !== "win32") expect(statSync(join(dir, "remote-key")).mode & 0o777).toBe(0o600);
    const pair = vi.fn();
    service.onPaired = pair;
    service.remoteOfferCancel(); // the window with the code was closed
    phone.connect(offer, offer.code);
    await new Promise((r) => setTimeout(r, 300));
    expect(service.remoteDevices()).toEqual([]);
    const again = parseOffer(service.remoteOffer().qrPayload);
    phone.connect(again, again.code);
    await vi.waitFor(() => expect(pair).toHaveBeenCalledWith("Phone"));
    expect(service.remoteDevices()).toEqual([expect.objectContaining({ control: true, start: true, bots: true, screen: true })]);
    const thief = new RemoteClient(keyPair());
    thief.connect(again, again.code); // the same code never works twice
    await new Promise((r) => setTimeout(r, 300));
    thief.close();
    service.remoteControl(service.remoteDevices()[0].id, false, "screen");
    const devices = service.remoteDevices();
    expect(devices).toHaveLength(1);
    expect(devices[0].screen).toBe(false);
    await service.shutdown();
    service = new XRayService(dir, "");
    expect(service.settings.remoteEnabled).toBe(true);
    await service.remoteEnable(true);
    expect(parseOffer(service.remoteOffer().qrPayload).pk).toBe(offer.pk);
    expect(service.remoteDevices()).toEqual(devices.map((d) => ({ ...d, here: false }))); // the same rights, and nobody is connected any more
    await service.remoteEnable(false);
    expect(() => service.remoteOffer()).toThrow();
    service.remoteRevoke(devices[0].id);
    expect(service.remoteDevices()).toEqual([]);
  } finally {
    phone.close();
    address.mockRestore();
    await service.shutdown();
    rmSync(dir, { recursive: true, force: true });
  }
});
