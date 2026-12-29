import { expect, it, vi } from "vitest";
vi.mock("../apps/desktop/src/lib/api", () => ({ api: {}, hasBridge: false }));
import { SERVICES } from "../apps/desktop/electron/aiApps";
import { brandOf, logoStyle, modelBrand } from "../apps/desktop/src/lib/logos";

it("has a logo for every service that Add AI offers, DeepInfra too", () => {
  expect(SERVICES.map(([id]) => id)).toContain("deepinfra");
  expect(SERVICES.filter(([id]) => !brandOf(id))).toEqual([]);
});

it("shows a model with the logo of its service, and one without a known service with that of its app", () => {
  expect(modelBrand("opencode", "deepinfra/meta-llama/Llama-4")).toBe("deepinfra");
  expect(modelBrand("opencode", "unheard-of/model")).toBe("opencode");
  expect(modelBrand("opencode", "constructor/model")).toBe("opencode");
  expect(modelBrand("codex", "openai/gpt")).toBe("codex");
  expect(modelBrand("claude-code")).toBe("claude-code");
  expect(logoStyle("deepinfra")).toMatchObject({ "--logo": expect.stringContaining("data:image/svg+xml") });
  expect(logoStyle(null)).toEqual({ "--logo": "none" });
});
