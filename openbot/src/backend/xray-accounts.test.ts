import { expect, it } from "vitest";
import { connectAccounts, denied, sites, stateOf, website } from "./xray-accounts";
import { runXrayTool } from "./xray-link";

it("uses HTTPS home addresses and rejects credentials and token-bearing links", () => {
  expect(sites.map(s => s.name)).toEqual(["WhatsApp", "Instagram", "Reddit", "X", "Gmail", "Facebook", "Threads", "LinkedIn", "TikTok", "YouTube", "Telegram", "Discord", "Pinterest", "Outlook"]);
  expect(website("Example", "https://Example.org").url).toBe("https://example.org/");
  for (const url of ["http://example.org", "https://a@example.org", "https://example.org/?q=x", "https://example.org/#x", "javascript:void(0)"])
    expect(() => website("Example", url)).toThrow();
});

it("checks exact names at the right host, leaving unsupported sessions unknown", () => {
  const x = sites.find(s => s.name === "X")!;
  expect(stateOf(x, [{ host: ".x.com", name: "auth_token" }])).toBe("Signed in");
  expect(stateOf(x, [{ host: ".notx.com", name: "auth_token" }, { host: ".x.com", name: "auth_token2" }])).toBe("Not signed in");
  expect(stateOf(x)).toBe("Unknown");
  expect(stateOf(sites[0]!, [])).toBe("Unknown");
});

it("blocks disabled sites, aliases and subdomains even with an open tab", () => {
  const allowed = new Set(["https://x.com/"]);
  expect(denied("https://mobile.twitter.com/", sites, allowed)).toBe(false);
  allowed.clear();
  for (const url of ["https://mobile.twitter.com/", "https://x.com./messages", "https://mail.google.com/"])
    expect(denied(url, sites, allowed)).toBe(true);
  expect(denied("https://notx.com", sites, allowed)).toBe(false);
});

it("lists only allowed metadata for the requesting bot", async () => {
  connectAccounts({
    blocked: () => true,
    use: () => null,
    request: async () => null,
    list: async (agent) => [
      { profile: "Main", name: agent, url: "https://example.org/", allowed: true, state: "Signed in", privateField: "omitted" },
      { profile: "Main", name: "disabled", url: "https://disabled.org/", allowed: false, state: "Unknown" },
    ],
  });
  const result = JSON.stringify(await runXrayTool("list_accounts", {}, false, "exampleBot"));
  expect(result).toContain("exampleBot");
  expect(result).toContain("https://example.org/");
  expect(result).not.toMatch(/omitted|disabled|privateField/);
  expect(JSON.stringify(await runXrayTool("list_accounts", {}, true, "exampleBot"))).not.toContain("exampleBot");
});

it("leaves every site open to bots until the person switches it off", () => {
  const on = new Set(sites.map((s) => s.url));
  for (const s of sites) expect(denied(s.url, sites, on)).toBe(false);
  on.delete("https://www.reddit.com/");
  expect(denied("https://old.reddit.com/r/all", sites, on)).toBe(true);
});
