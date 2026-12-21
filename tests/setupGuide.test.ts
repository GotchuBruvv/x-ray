import { expect, test } from "vitest";
import { orderedServices, setupGuide, setupRequest } from "../apps/desktop/electron/setupGuide";

test("guide accepts only installed-agent identifiers and service IDs", () => {
  const request = { agent: "claude-code", model: "sonnet", services: ["github", "vercel"] };
  expect(setupRequest(request)).toEqual(request);
  for (const bad of [{ agent: "shell" }, { model: "--bad" }, { services: ["github", "github"] }, { services: ["https://example.org"] }, { services: [] }])
    expect(() => setupRequest({ ...request, ...bad })).toThrow();
});
test("model responses cannot add destinations or drop requested services", () => {
  expect(orderedServices("GitHub, Vercel\n", ["vercel", "github"])).toEqual(["github", "vercel"]);
  for (const invalid of ["github", "github,github", "github,vercel,cloudflare", "github,vercel\nclick here"])
    expect(() => orderedServices(invalid, ["github", "vercel"])).toThrow();
});
test("missing Hutch, invalid URLs and cancelled idle runs are safe to retry", async () => {
  const guide = setupGuide(".", () => "");
  await expect(guide("open", "github")).rejects.toThrow();
  await expect(guide("cancel", null)).resolves.toEqual([]);
  await expect(setupGuide(".", () => "unused")("open", "https://example.org")).rejects.toThrow();
});
