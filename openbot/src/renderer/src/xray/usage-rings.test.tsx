import { usageRingLayout } from "../../../../packages/ui/src/features/window/RailUsage";
import { expect, it } from "vitest";

type Row = Parameters<typeof usageRingLayout>[0][number];
const row = (provider: string, accountId: string | null, remainingPercent: number | null, extra: Partial<Row> = {}) =>
  ({
    provider,
    accountId,
    name: provider,
    reportsUsage: true,
    windows: remainingPercent === null ? [] : [{}],
    ringWindows: [],
    remainingPercent,
    ...extra,
  }) as unknown as Row;

it("gives every account a ring of its own", () => {
  const rings = usageRingLayout([row("claude", null, 80), row("claude", "a1", 20), row("codex", null, 50)], 5).shown;
  expect(rings.map((ring) => [ring.provider, ring.reading.accountId, ring.place])).toEqual([
    ["claude", null, undefined],
    ["claude", "a1", 2],
    ["codex", null, undefined],
  ]);
});

it("keeps one ring for accounts that take turns, and for one that is signed out", () => {
  const turns = [row("claude", null, 80, { pool: "active" }), row("claude", "a1", 20, { pool: "member" })];
  expect(usageRingLayout(turns, 5).shown).toHaveLength(1);
  const out = [row("claude", null, 80), row("claude", "a1", null, { accountName: "work" })];
  expect(usageRingLayout(out, 5).shown.map((ring) => ring.rows.length)).toEqual([2]);
});
