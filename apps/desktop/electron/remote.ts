import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { networkInterfaces } from "node:os";
import { agentNodeId, CONFLICT_WINDOW_MS, emptyState, trackWrite } from "@xray/graph";
import { decode, encode, isRoom, keyPair, token, type Notice, type Status } from "@xray/remote";
import type { XEvent } from "@xray/schema";

export function lanAddress(interfaces = networkInterfaces()) {
  let best = "", score = -1;
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const { family, internal, address } of entries ?? []) {
      if (family === "IPv4" && !internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(address)) {
        const virtual = /vEthernet|docker|wsl|vbox|virtualbox|vmware|hyper-v|virtual|^br-|^tun|^tap/i.test(name) || /^(172\.17|192\.168\.56)\./.test(address);
        const priority = virtual ? 0 : /wi-?fi|ethernet|^en|^eth|^wl/i.test(name) ? 2 : 1;
        if (priority > score) { best = address; score = priority; }
      }
    }
  }
  if (best) return best;
  throw new Error("Connect to a private IPv4 network first");
}

export function desktopKeys(dir: string) {
  const path = join(dir, "remote-key");
  if (existsSync(path)) return keyPair.fromSecretKey(decode(readFileSync(path, "utf8"), 32));
  const keys = keyPair();
  writeFileSync(path, encode(keys.secretKey), { flag: "wx", mode: 0o600 });
  return keys;
}

/** This computer's own room on the relay: random, and only told to phones while pairing. */
export function desktopRoom(dir: string) {
  const path = join(dir, "remote-room");
  if (existsSync(path)) { const r = readFileSync(path, "utf8").trim(); if (isRoom(r)) return r; }
  const room = token();
  writeFileSync(path, room, { mode: 0o600 });
  return room;
}

// Keep only the attribution and overlap window, never a second event history.
export class RemoteActivity {
  private state = emptyState();
  private metrics = new Map<string, { at: number; value: Status["samples"][number] }>();

  ingest(batch: XEvent[]) {
    const notices: Notice[] = [];
    const s = this.state;
    for (const event of batch) {
      if (!event.privacy.redacted || event.privacy.content_retained) continue;
      const { kind, resource, operation, actor } = event;
      const at = Date.parse(event.occurred_at);
      if (kind === "resource.sample") {
        const { cpu_pct, working_set } = operation;
        if ((this.metrics.get(resource.id)?.at ?? 0) <= at)
          this.metrics.set(resource.id, { at, value: { cpu_pct, working_set } });
      } else if (kind === "tool.error") {
        notices.push({ level: "error", title: "Tool error", body: "A tool reported an error. Review the event in X-RAY." });
      } else if (kind === "process.exit" && actor.process_key) {
        s.procOwner.delete(actor.process_key);
        this.metrics.delete(actor.process_key);
      } else {
        const agent = agentNodeId(event, s);
        if (agent === "unattributed") continue;
        if (kind === "process.start" && actor.process_key) s.procOwner.set(actor.process_key, agent);
        if (!["file.write", "file.create", "file.rename", "file.delete"].includes(kind)) continue;
        const before = s.conflicts.length;
        trackWrite(s, resource.id, "", agent, at);
        if (s.conflicts.length > before)
          notices.push({ level: "warning", title: "Potential write overlap", body: "Multiple agents changed the same file within five minutes." });
      }
    }
    return notices;
  }

  samples(now = Date.now()) {
    const cutoff = now - CONFLICT_WINDOW_MS;
    for (const [file, writers] of this.state.writers) {
      for (const [agent, at] of writers) if (at < cutoff) writers.delete(agent);
      if (!writers.size) this.state.writers.delete(file);
    }
    this.state.conflicts = this.state.conflicts.filter(c => c.at >= cutoff);
    for (const [id, sample] of this.metrics) if (sample.at < now - 6000) this.metrics.delete(id);
    return Array.from(this.metrics.values(), sample => sample.value);
  }
}
