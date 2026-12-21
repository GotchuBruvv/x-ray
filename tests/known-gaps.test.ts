import { describe, expect, it } from "vitest";
import { exportJson, generateFixture, hookCommand } from "@xray/engine";
import { agentColor, PROVIDER_COLOR } from "../apps/desktop/src/lib/colors";

describe("session colours", () => {
  it("depend only on the session, not on what was shown first", () => {
    const a = agentColor("agent:codex:s1", "codex");
    for (let i = 0; i < 50; i++) agentColor(`agent:codex:other${i}`, "codex");
    expect(agentColor("agent:codex:s1", "codex")).toBe(a);
    expect(agentColor("agent:codex:os:codex", "codex")).toBe(PROVIDER_COLOR.codex);
    expect(new Set(Array.from({ length: 60 }, (_, i) => agentColor(`agent:codex:x${i}`, "codex"))).size).toBeGreaterThan(8);
  });
});

it("hookCommand refuses paths that could break out of the quotes", () => {
  expect(hookCommand("C:\\Program Files\\X-RAY\\hook.mjs")).toBe('node "C:/Program Files/X-RAY/hook.mjs"');
  for (const bad of ['C:/a" & calc "', "C:/$(calc)", "C:/`calc`", "C:/%PATH%", "C:/a\nb"]) expect(() => hookCommand(bad)).toThrow();
});

it("public-demo exports hide web searches, page titles and questions", () => {
  const text = exportJson(generateFixture(), { publicDemo: true });
  for (const secret of ["jwtVerify", "npmjs.com", "clock difference", "panva"]) expect(text).not.toContain(secret);
});
