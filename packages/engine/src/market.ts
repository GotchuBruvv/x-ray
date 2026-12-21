// From OpenBot (https://github.com/CopilotKit/openbot), MIT License, Copyright (c) 2026 CopilotKit
import { popularNames, categories, categorySearch } from "./openbot/discovery.ts";
import { hubText, hubUrl, checkSecretNames } from "./mcpServers.ts";
import type { MarketApp, MarketPage, McpServerInput, HubApi } from "./hubTypes.ts";

const directory: Record<string, [number, string, string, string?]> = {
  Slack: [0, "Search messages and channels.", "slack.com"],
  "Google Drive": [1, "Find files and read documents.", "drive.google.com"],
  Gmail: [0, "Search and read email.", "mail.google.com"],
  Notion: [1, "Read and update pages.", "notion.com", "https://mcp.notion.com/mcp"],
  GitHub: [3, "Work with repositories, issues and pull requests.", "github.com", "https://api.githubcopilot.com/mcp/"],
  Linear: [3, "Plan, track and ship issues and projects.", "linear.app", "https://mcp.linear.app/mcp"],
  "Exa Search": [3, "Search the web and read public pages.", "exa.ai", "https://mcp.exa.ai/mcp"],
  Arcade: [3, "Connect tools through Arcade.", "arcade.dev"],
  Composio: [3, "Connect apps through Composio.", "composio.dev"],
};
const groups = categories.map(name => ({ name, id: name.toLowerCase().replace(/[^a-z]+/g, "-") }));
const curated = [...popularNames, "Exa Search", "Arcade", "Composio"].map((name): MarketApp => {
  const [i, description, host, url] = directory[name];
  return { name, id: "openbot:" + host, description, category: groups[i].id, source: "openbot", publisher: name, website: "https://" + host,
    install: url ? { name, kind: "http", url, from: "marketplace" } : null, added: false, asks: [] };
});

const clean = (s: unknown, n = 100) => typeof s === "string" ? s.slice(0, n).replace(/[\p{C}<>]/gu, " ").trim() : "";
const list = (v: unknown): any[] => Array.isArray(v) ? v.slice(0, 24) : [];
function address(v: unknown) { try { return hubUrl(v, true); } catch { return ""; } }

export function registryApp(entry: any): MarketApp | null {
  const s = entry?.server, id = s?.name;
  if (typeof id !== "string" || !/^[a-zA-Z0-9][\w.-]{0,99}\/[\w.-]{1,100}$/.test(id)) return null;
  const name = clean(s.title) || clean(id.split("/")[1]), asks: MarketApp["asks"] = [];
  let install: McpServerInput | null = null, variables: unknown;
  const remote = list(s.remotes).find(r => r?.type === "streamable-http" && address(r.url));
  if (remote) {
    install = { name, kind: "http", url: remote.url, from: "marketplace" };
    variables = remote.headers;
  } else for (const p of list(s.packages)) {
    const npm = p?.registryType === "npm", pkg = p?.identifier, version = p?.version;
    if (!npm && p?.registryType !== "pypi" || typeof pkg !== "string" || pkg.length > 150 || typeof version !== "string" ||
        !/^\d[\w.+-]{0,60}$/.test(version) || !(npm ? /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/ : /^[A-Za-z0-9][\w.-]*$/).test(pkg)) continue;
    install = { name, kind: "stdio", command: npm ? "npx" : "uvx", args: npm ? ["-y", pkg + "@" + version] : [pkg + "==" + version], from: "marketplace" };
    variables = p.environmentVariables;
    break;
  }
  if (install) try {
    if (variables !== undefined && (!Array.isArray(variables) || variables.length > 24)) return null;
    for (const v of list(variables)) asks.push({ name: hubText(v?.name, 80), about: clean(v.description, 200), secret: v.isSecret !== false });
    checkSecretNames(install.kind, asks.map(a => a.name));
  } catch { return null; }
  const description = clean(s.description, 400), content = (name + " " + description).toLowerCase();
  const category = groups.find(g => content.includes(categorySearch[g.name]))?.id ?? "developer-tools";
  return { id: "registry:" + id, name, description, publisher: id.split("/")[0], source: "registry", category, website: address(s.websiteUrl) || address(s.repository?.url), install, asks, added: false };
}

export function marketplace(endpoint = "https://registry.modelcontextprotocol.io/v0/servers") {
  const cache = new Map<string, { until: number; apps: MarketApp[]; next: string | null }>();
  return async (q: Parameters<HubApi["market"]>[0]): Promise<MarketPage> => {
    if (!q || typeof q !== "object" || Array.isArray(q) || q.search === null || q.category === null) throw new Error("Check the search.");
    const search = hubText(q.search ?? "", 120, true).trim(), category = hubText(q.category ?? "", 50, true), cursor = hubText(q.cursor ?? "", 1024, true);
    const group = groups.find(g => g.id === category || g.name === category);
    const apps = curated.filter(a => (!group || group.id === a.category) && (a.name + " " + a.description).toLowerCase().includes(search.toLowerCase()));
    const url = new URL(endpoint);
    url.searchParams.set("limit", "30");
    if (search || group) url.searchParams.set("search", search || categorySearch[group!.name]);
    if (cursor) url.searchParams.set("cursor", cursor);
    try {
      let page = cache.get(url.href);
      if (!page || page.until < Date.now()) {
        const res = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: "error" });
        if (!res.ok || !res.body) throw Error();
        const chunks: Buffer[] = [];
        let size = 0;
        const reader = res.body.getReader();
        for (;;) {
          const { value: chunk, done } = await reader.read();
          if (done) break;
          if ((size += chunk.length) > 2000000) { await reader.cancel(); throw Error(); }
          chunks.push(Buffer.from(chunk));
        }
        const data = JSON.parse(Buffer.concat(chunks).toString());
        if (!Array.isArray(data.servers)) throw Error();
        const next = data.metadata?.nextCursor;
        page = { until: Date.now() + 60000, apps: data.servers.slice(0, 30).map(registryApp).filter(Boolean), next: next ? hubText(next, 1024) : null };
        if (cache.size >= 12) cache.delete(cache.keys().next().value!);
        cache.set(url.href, page);
      }
      return { categories: groups, apps: [...apps, ...page.apps.filter(a => !group || !search || a.category === group.id)], next: page.next, problem: "" };
    } catch { return { categories: groups, apps, next: null, problem: "The public registry is unavailable. You can still browse the OpenBot list." }; }
  };
}
