import { expect, it } from "vitest";
import { isXrayPage } from "../../xray-pages";

it("accepts Machines in the desktop menu", () => expect(isXrayPage("machines")).toBe(true));

it("accepts the Dashboard in the desktop menu", () => expect(isXrayPage("publishing")).toBe(true));

it("keeps Build and the Agents map without a separate manager page", () => {
  expect(isXrayPage("build")).toBe(true);
  expect(isXrayPage("bots")).toBe(true);
  expect(isXrayPage("manager")).toBe(false);
});
