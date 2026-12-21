import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { XEvent } from "@xray/schema";
import { generateFixture } from "@xray/engine";
import { XRayService } from "../apps/desktop/electron/service";

let dir = "", service: XRayService | undefined;
afterEach(async () => { await service?.shutdown(); service = undefined; rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });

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

  service.ingest!.push(events[5]);
  service.stop();
  expect(service.store.count()).toBe(3);
  expect(service.store.captures()).toHaveLength(1);
});
