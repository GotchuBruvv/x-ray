import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { token, decode } from "./protocol";
export type TrustedDevice = { pk: string; deviceName: string; control?: boolean; /** may start builds; asked apart from control */ start?: boolean; /** may use the bots and look at project files; asked apart too */ bots?: boolean; screen?: boolean; /** may use OpenDive */ dive?: boolean; /** may see the terminals and type in them */ terminal?: boolean };
export interface TrustedDeviceStore {
  list(): TrustedDevice[];
  save(device: TrustedDevice): void;
  revoke(pk: string): void;
}
export class MemoryTrustedDeviceStore implements TrustedDeviceStore {
  protected devices: TrustedDevice[] = [];
  list() {
    return structuredClone(this.devices);
  }
  protected replace(devices: TrustedDevice[]) {
    this.devices = devices;
  }
  save(device: TrustedDevice) {
    this.replace([
      ...this.devices.filter((d) => d.pk !== device.pk),
      { ...device },
    ]);
  }
  revoke(pk: string) {
    this.replace(this.devices.filter((d) => d.pk !== pk));
  }
}
export class JsonTrustedDeviceStore extends MemoryTrustedDeviceStore {
  constructor(private path: string) {
    super();
    try {
      const rows = JSON.parse(readFileSync(path, "utf8"));
      if (!Array.isArray(rows)) throw Error("Invalid trust file");
      for (const row of rows) {
        decode(row.pk, 32);
        if (typeof row.deviceName !== "string") throw Error("Invalid device");
      }
      this.devices = rows;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  protected override replace(rows: TrustedDevice[]) {
    const tmp = this.path + "." + token();
    writeFileSync(tmp, JSON.stringify(rows), { flag: "wx", mode: 0o600 });
    renameSync(tmp, this.path);
    super.replace(rows);
  }
}
