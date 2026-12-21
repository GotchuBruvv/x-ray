import { describe, expect, it } from "vitest";
import { describeDestination, fingerprint, project, reduce } from "@xray/graph";
import { newCodexState, parseClaudeHook, parseCodexLine } from "@xray/engine";
import { parseEvent } from "@xray/schema";

// Shapes recorded from real Claude Code 2.1.353 and codex-cli 0.177.4 sessions on 2026-12-21 (shortened).
const claude = { session_id: "s1", cwd: "D:/p", hook_event_name: "PostToolUse" };
const search = { ...claude, tool_name: "WebSearch", tool_use_id: "t1", tool_input: { query: "node sqlite readOnly", mode: "standard" }, tool_response: { query: "node sqlite readOnly", searchCount: 1, results: [
  { tool_use_id: "x", content: [{ title: "Node.js docs", url: "https://nodejs.org/api/sqlite.html?utm=1" }, { title: "bun.com", url: "https://bun.com/reference/x" }, { title: "bad", url: "javascript:alert(1)" }, null] }, "MODEL SUMMARY must not be kept"] } };
const fetch = { ...claude, tool_name: "WebFetch", tool_use_id: "t2", tool_input: { url: "https://nodejs.org/api/sqlite.html", prompt: "Does readOnly exist? key sk-abcdefghijklmnop1234" }, tool_response: { code: 200, result: "PAGE BODY must not be kept", url: "https://nodejs.org/api/sqlite.html" } };

describe("web references", () => {
  const events = [...parseClaudeHook(search, { receivedAt: "2026-12-21T04:00:00.000Z" }), ...parseClaudeHook(fetch, { receivedAt: "2026-12-21T04:00:09.000Z" })];
  it("keeps titles, URLs and the question asked, but no page text, summaries or secrets", () => {
    for (const e of events) expect(parseEvent(e).ok).toBe(true);
    const json = JSON.stringify(events);
    for (const bad of ["MODEL SUMMARY", "PAGE BODY", "sk-abcdefghijklmnop1234", "utm=1", "javascript:"]) expect(json).not.toContain(bad);
    expect(events.filter((e) => e.kind === "web.result.reported").map((e) => e.links?.title)).toEqual(["Node.js docs", "bun.com"]);
  });
  it("distinguishes opened pages from search results, in any arrival order", () => {
    const s = reduce(events);
    const opened = s.nodes.get("web:https://nodejs.org/api/sqlite.html")!;
    expect([opened.label, opened.meta.role]).toEqual(["Node.js docs", "opened"]);
    expect(String(opened.meta.about)).toMatch(/^Asked: Does readOnly exist\?/);
    expect(s.nodes.get("web:https://bun.com/reference/x")!.meta.role).toBe("result");
    expect(s.edges.has("web:node sqlite readOnly|RETURNED|web:https://bun.com/reference/x")).toBe(true);
    expect(fingerprint(reduce([...events].reverse()))).toBe(fingerprint(s));
  });
  it("hides a search's results when its agent is filtered out", () => {
    expect(project(reduce(events), { providers: new Set() }).nodes).toEqual([]);
  });
  it("reads Codex searches and opened pages, which it reports with the same item type", () => {
    const st = newCodexState("D:/p");
    const line = (item: object) => parseCodexLine(JSON.stringify({ type: "item.completed", item: { type: "web_search", ...item } }), st);
    const found = line({ id: "1", query: "node sqlite", action: { type: "search", query: "node sqlite" }, results: [{ type: "text_result", title: "SQLite docs", url: "https://nodejs.org/x", snippet: "The conflict handler" }] });
    expect(found.map((e) => e.kind).sort()).toEqual(["search.reported", "web.result.reported"]);
    expect(found.find((e) => e.kind === "web.result.reported")!.privacy.content_retained).toBe(true);
    const open = line({ id: "2", query: "https://nodejs.org/x", action: { type: "open_page", url: "https://nodejs.org/x" }, results: [{ title: "SQLite docs", url: "https://nodejs.org/x" }] });
    expect(open.map((e) => [e.kind, e.links?.title])).toEqual([["web.visit.reported", "SQLite docs"]]);
  });
});

describe("pages requested by shell commands", () => {
  it("records the address as probable, without its query, and ignores local or merely mentioned addresses", () => {
    const run = (command: string) => parseClaudeHook({ ...claude, tool_name: "Bash", tool_use_id: "b", tool_input: { command }, tool_response: {} }).filter((e) => e.kind === "web.visit.reported");
    const [e] = run("curl -sSL --max-time 60 'https://nodejs.org/api/sqlite.html?token=abc' | sed 's/x/y/'");
    expect([e.resource.id, e.evidence.confidence]).toEqual(["https://nodejs.org/api/sqlite.html", "probable"]);
    expect(run("curl http://localhost:3000/health; curl http://127.0.0.1:80/")).toEqual([]);
    expect(run("echo see https://example.com")).toEqual([]);
  });
});

describe("destination descriptions (offline)", () => {
  it("names network owners and never claims to know the site", () => {
    expect(describeDestination("[2607:6bc0::10]:443", 443)?.owner).toBe("Anthropic");
    expect(describeDestination("2607:6bc0::10:443", 443)?.owner).toBe("Anthropic");
    expect(describeDestination("172.67.192.165:443", 443)?.about).toContain("site itself is unknown");
    expect(describeDestination("127.0.0.1:5432 (loopback)", 5432)?.owner).toBe("This computer");
    expect(describeDestination("registry.npmjs.org")?.owner).toBe("npm");
    expect(describeDestination("evil-github.com")).toBe(null);
    expect(describeDestination("8.8.8.8:53", 53)?.owner).toBe("Google");
    expect(describeDestination("203.0.113.9:443", 443)).toBe(null); // reserved for documentation, so nobody runs it
    for (const junk of ["", ":::", "1.2.3", "999.1.1.1", "[::1"]) expect(() => describeDestination(junk)).not.toThrow();
  });
});
