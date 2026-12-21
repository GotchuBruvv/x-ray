import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { XEvent } from "@xray/schema";
import { generateFixture } from "@xray/engine";
import { XRayService } from "../apps/desktop/electron/service";

let dir = "", service: XRayService | undefined;
afterEach(async () => { await service?.shutdown(); service = undefined; rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });

it("keeps an import by the day it was saved, not by the age of the work in it", () => {
  dir = mkdtempSync(join(tmpdir(), "xray-live-"));
  service = new XRayService(join(dir, "data"), "");
  const old = generateFixture({ start: "2020-01-01T00:00:00.000Z" }).slice(0, 4);
  expect(service.saveImport("codex", old).count).toBe(4); // the live view is off
  expect(service.store.applyRetention(1)).toBe(0);
  const size = Math.max(...old.map((e) => JSON.stringify(e).length));
  const newer = service.saveImport("codex", generateFixture({ start: "2019-01-01T00:00:00.000Z" }).slice(0, 1));
  service.store.applyRetention(1, size * 2);
  expect(service.store.eventsForCapture(newer.captureId!)).toHaveLength(1); // the first saved goes first
  expect(service.store.count()).toBeLessThan(5);
});

it("shows live activity without writing it to disk, and saves an import on its own", async () => {
  dir = mkdtempSync(join(tmpdir(), "xray-live-"));
  service = new XRayService(join(dir, "data"), "");
  // the bridge listens on a fixed port that an installed X-RAY may already use
  service.startBridge = async () => {};
  const seen: XEvent[] = [];
  service.onBatch((batch) => seen.push(...batch));
  await service.start();
  const events = generateFixture({ start: new Date().toISOString() }).slice(0, 20);
  for (const event of events) service.ingest!.push(event);
  service.ingest!.flush();
  expect(seen.some((e) => e.source_event_id === events[0].source_event_id)).toBe(true);
  expect(service.store.count()).toBe(0);
  expect(service.store.captures()).toEqual([]);

  const saved = service.saveImport("codex", events.slice(0, 3));
  expect(saved.count).toBe(3);
  expect(service.store.eventsForCapture(saved.captureId!)).toHaveLength(3);

  const last = generateFixture({ start: new Date().toISOString() })[25];
  expect(service.ingest!.push(last)).toBe(true); // still waiting when the live view stops
  service.stop();
  expect(seen.some((e) => e.source_event_id === last.source_event_id)).toBe(true);
  expect(service.store.count()).toBe(3);
  expect(service.store.captures()).toHaveLength(1);
});
