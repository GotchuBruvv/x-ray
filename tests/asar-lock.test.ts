import { expect, it } from "vitest";
import { withoutAsar } from "@xray/engine";

it("turns Electron's archive handling off only while looking at a watched file", () => {
  const p = process as NodeJS.Process & { noAsar?: boolean };
  const before = p.noAsar;
  expect(withoutAsar(() => p.noAsar)).toBe(true);
  expect(p.noAsar).toBe(before);
  expect(() => withoutAsar(() => { throw new Error("gone"); })).toThrow("gone");
  expect(p.noAsar).toBe(before);
});
