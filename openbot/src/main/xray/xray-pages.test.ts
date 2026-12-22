import { expect, it } from "vitest";
import { isXrayPage } from "../../xray-pages";

it("keeps Build and the Agents map without a separate manager page", () => {
  expect(isXrayPage("build")).toBe(true);
  expect(isXrayPage("bots")).toBe(true);
  expect(isXrayPage("manager")).toBe(false);
});
