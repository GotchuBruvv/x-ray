import { CHROME_EXTENSION_URL } from "@openbot/contracts/browser-extension";
import { expect, it } from "vitest";
import { ownPage } from "./own-page";

it("never opens OpenBot's pages, and leaves every other address alone", () => {
  for (const url of [CHROME_EXTENSION_URL, "https://openbot.run/app", "https://api.openbot.run/x", "openbot://mcp-auth"]) expect(ownPage(url)).toBe("https://github.com/GotchuBruvv/x-ray");
  for (const url of ["https://notopenbot.run/", "https://github.com/login", "https://chromewebstore.google.com/detail/claude/abc", "mailto:a@b.c", "nonsense"]) expect(ownPage(url)).toBe(url);
});
