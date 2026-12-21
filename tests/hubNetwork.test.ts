import { createServer } from "node:http";
import { expect, it } from "vitest";
import { marketplace, providerRows, checkProvider } from "@xray/engine";

it("checks only /models, refuses redirects, and caches sanitized registry pages", async () => {
  const calls: [string, string, string][] = [];
  const server = createServer((req, res) => {
    calls.push([req.method!, req.url!, req.headers.authorization ?? ""]);
    if (req.url === "/redirect/models") res.writeHead(302, { Location: "/models" }).end();
    else if (req.url === "/models") res.end("{}");
    else if (req.url?.includes("offline")) res.writeHead(503).end();
    else res.end(JSON.stringify({ metadata: { nextCursor: "next" }, servers: [
      { server: { name: "example.test/tool", remotes: [{ type: "streamable-http", url: "https://example.test/mcp", headers: [{ name: "Authorization", isSecret: true }] }] } },
      { server: { name: "example.test/bad", remotes: [{ type: "streamable-http", url: "http://localhost" }] } },
    ] }));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    const baseUrl = "http://127.0.0.1:" + addr.port;
    expect(await checkProvider({ ...providerRows[0], baseUrl }, "fake-key")).toBe("ok");
    expect(await checkProvider({ ...providerRows[0], baseUrl: baseUrl + "/redirect" }, "fake-key")).toBe("unknown");
    expect(calls).toEqual([["GET", "/models", "Bearer fake-key"], ["GET", "/redirect/models", "Bearer fake-key"]]);
    const market = marketplace(baseUrl);
    const q = { search: "tool", cursor: "a&b" }, page = await market(q);
    const registry = page.apps.filter(a => a.source === "registry");
    expect(registry[0].asks[0].name).toBe("Authorization");
    expect(registry[1].install).toBeNull();
    expect(page.next).toBe("next");
    await market(q);
    expect(calls).toHaveLength(3);
    expect(calls[2][1]).toContain("cursor=a%26b");
    const offline = await market({ cursor: "offline" });
    expect(offline.problem).toBeTruthy();
    expect(offline.apps[0].source).toBe("openbot");
  } finally { server.close(); }
});
