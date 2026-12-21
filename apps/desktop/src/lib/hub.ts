// Reaches the main process HubApi through window.xray.hub. When absent (tests, browser preview),
// reports unavailable without crashing. With ?hubdemo in the URL, serves clearly made-up demo data.
import type {
  BrowserProfile,
  HubApi,
  HutchState,
  MarketApp,
  MarketPage,
  McpServer,
  McpServerInput,
  ProviderInput,
  ProviderRow,
  Schedule,
  ScheduleInput,
  TokenService,
  TokenWait,
  When,
} from "../../../../packages/engine/src/hubTypes";

export type {
  BrowserProfile,
  HubApi,
  HutchState,
  MarketApp,
  MarketPage,
  McpServer,
  McpServerInput,
  ProviderInput,
  ProviderRow,
  Schedule,
  ScheduleInput,
  TokenService,
  TokenWait,
  When,
};

export const plainErr = (e: unknown) =>
  String((e as Error)?.message ?? e ?? "Something went wrong.")
    .replace(/^Error invoking remote method '[^']*': (?:Error: )?/, "")
    .trim() || "Something went wrong.";

export const isHttpsUrl = (url: string | null | undefined): url is string => {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
};

/** https anywhere, http only for loopback hosts, never with embedded username or password. */
export const isSafeMcpUrl = (url: string | null | undefined): boolean => {
  if (!url) return false;
  try {
    const u = new URL(url.trim());
    if (u.username || u.password) return false;
    if (u.protocol === "https:") return !!u.hostname;
    if (u.protocol === "http:") {
      const h = u.hostname.toLowerCase();
      return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
    }
    return false;
  } catch {
    return false;
  }
};

export const isDemoMode = () =>
  typeof window !== "undefined" && new URLSearchParams(window.location.search).has("hubdemo");

let cachedDemoHub: HubApi | null = null;

function rawHub(): HubApi | null {
  if (typeof window === "undefined") return null;
  const x = window.xray as (typeof window.xray & { hub?: HubApi }) | undefined;
  return x?.hub ?? null;
}

export const hasHub = () => !!rawHub() || isDemoMode();

export function getHub(): HubApi | null {
  const real = rawHub();
  if (real) return real;
  if (!isDemoMode()) return null;
  if (!cachedDemoHub) cachedDemoHub = createDemoHub();
  return cachedDemoHub;
}

// Clearly made-up preview data used ONLY when ?hubdemo is in the address.
function createDemoHub(): HubApi {
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((cb) => cb());

  let hutch: HutchState = { state: "ready", note: "Made-up preview state.", on: true };
  let mcps: McpServer[] = [
    { id: "hutch", name: "Hutch", kind: "stdio", url: "", command: "hutch-mcp", args: [], secrets: [], on: true, from: "hutch", problem: "" },
    { id: "demo-docs", name: "Example docs (demo)", kind: "http", url: "https://mcp.example.com/docs", command: "", args: [], secrets: ["API_KEY"], on: true, from: "own", problem: "" },
  ];
  let providers: ProviderRow[] = [
    { id: "openai", name: "OpenAI", summary: "Use an OpenAI API key.", mark: "openai", first: true, needsKey: true, ownAddress: false, baseUrl: "https://api.openai.com/v1", model: "gpt-4.1", keyUrl: "https://platform.openai.com/api-keys", saved: false, checked: "unknown", builds: false },
    { id: "anthropic", name: "Anthropic", summary: "Use an Anthropic API key.", mark: "anthropic", first: true, needsKey: true, ownAddress: false, baseUrl: "https://api.anthropic.com/v1", model: "claude-sonnet-4-5", keyUrl: "https://console.anthropic.com/settings/keys", saved: true, checked: "ok", builds: false },
    { id: "google", name: "Google Gemini", summary: "Use a Google AI Studio key for the Gemini API.", mark: null, first: true, needsKey: true, ownAddress: false, baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/", model: "gemini-2.5-flash", keyUrl: "https://aistudio.google.com/apikey", saved: false, checked: "unknown", builds: false },
    { id: "xai", name: "Grok", summary: "Use a Grok API key.", mark: null, first: true, needsKey: true, ownAddress: false, baseUrl: "https://api.x.ai/v1", model: "grok-3", keyUrl: "https://console.x.ai/", saved: false, checked: "unknown", builds: false },
    { id: "openrouter", name: "OpenRouter", summary: "Use an OpenRouter API key for models from many providers.", mark: "openrouter", first: true, needsKey: true, ownAddress: false, baseUrl: "https://openrouter.ai/api/v1", model: "anthropic/claude-sonnet-4.5", keyUrl: "https://openrouter.ai/keys", saved: false, checked: "unknown", builds: false },
    { id: "openai-compatible", name: "Any OpenAI-compatible endpoint", summary: "Azure, Bedrock, Mistral, DeepSeek, Ollama, vLLM or your own.", mark: null, first: true, needsKey: false, ownAddress: true, baseUrl: "http://localhost:11434/v1", model: "", keyUrl: "", saved: false, checked: "unknown", builds: false },
    { id: "litellm", name: "LiteLLM", summary: "Use your own LiteLLM proxy for models from many providers.", mark: "litellm", first: false, needsKey: false, ownAddress: true, baseUrl: "http://localhost:4000/v1", model: "", keyUrl: "https://docs.litellm.ai/docs/proxy/virtual_keys", saved: false, checked: "unknown", builds: false },
  ];
  const marketApps: MarketApp[] = [
    { id: "openbot:github", name: "GitHub", description: "Work with repositories, pull requests and issues.", category: "Developer tools", source: "openbot", publisher: "GitHub (demo)", website: "https://github.com", install: { name: "GitHub", kind: "http", url: "https://api.githubcopilot.com/mcp/", from: "marketplace" }, asks: [{ name: "Authorization", about: "Bearer token", secret: true }], added: false },
    { id: "openbot:slack", name: "Slack", description: "Read channels and send messages.", category: "Communication", source: "openbot", publisher: "OpenBot list (demo)", website: "https://slack.com", install: null, asks: [], added: false },
    { id: "registry:example", name: "Example registry server (demo)", description: "Made-up entry showing how public registry servers look.", category: "Files & docs", source: "registry", publisher: "example.org", website: "https://example.org", install: { name: "Example", kind: "stdio", command: "npx", args: ["-y", "@example/mcp@1.0.0"], from: "marketplace" }, asks: [{ name: "EXAMPLE_TOKEN", about: "Token for the example API", secret: true }], added: false },
  ];
  let profiles: BrowserProfile[] = [
    { id: "chrome-default", browser: "chrome", name: "Personal (demo)", account: "alex@example.com", linked: false, linkedAt: null, hutchProfile: "chrome-default", tokens: [], canOpen: true },
    { id: "chrome-work", browser: "chrome", name: "Work (demo)", account: "alex@company.example", linked: true, linkedAt: new Date().toISOString(), hutchProfile: "chrome-work", tokens: [{ service: "github", name: "Work" }], canOpen: true },
  ];
  const services: TokenService[] = [
    { id: "github", name: "GitHub", url: "https://github.com/settings/tokens" },
    { id: "vercel", name: "Vercel", url: "https://vercel.com/account/settings/tokens" },
    { id: "cloudflare", name: "Cloudflare", url: "https://dash.cloudflare.com/profile/api-tokens" },
  ];
  let waiting: TokenWait | null = null;
  let schedules: Schedule[] = [
    {
      id: "sched-demo-1",
      name: "Weekday check (demo)",
      folder: "D:/example-project",
      goal: "Run the tests and report anything broken.",
      lead: "claude-code",
      when: { every: "weekdays", time: "09:00" },
      on: true,
      next: new Date(Date.now() + 86_400_000).toISOString(),
      runs: [{ at: new Date(Date.now() - 86_400_000).toISOString(), state: "started", note: "Demo run" }],
    },
  ];

  return {
    hutch: async () => ({ ...hutch }),
    hutchInstall: async () => { hutch = { ...hutch, state: "ready", note: "Demo install finished." }; emit(); return { ...hutch }; },
    hutchUse: async (on: boolean) => { hutch = { ...hutch, on }; mcps = mcps.map((m) => (m.from === "hutch" ? { ...m, on } : m)); emit(); return { ...hutch }; },
    mcpList: async () => mcps.map((m) => ({ ...m })),
    mcpAdd: async (input: McpServerInput) => {
      mcps = [...mcps, { id: `demo-${Date.now()}`, name: input.name, kind: input.kind, url: input.url ?? "", command: input.command ?? "", args: input.args ?? [], secrets: Object.keys(input.secrets ?? {}), on: true, from: input.from ?? "own", problem: "" }];
      emit();
      return mcps.map((m) => ({ ...m }));
    },
    mcpSet: async (id: string, on: boolean) => {
      mcps = mcps.map((m) => (m.id === id ? { ...m, on } : m));
      if (id === "hutch") hutch = { ...hutch, on };
      emit();
      return mcps.map((m) => ({ ...m }));
    },
    mcpRemove: async (id: string) => { mcps = mcps.filter((m) => m.id !== id || m.from === "hutch"); emit(); return mcps.map((m) => ({ ...m })); },
    providers: async () => providers.map((p) => ({ ...p })),
    providerSave: async (input: ProviderInput) => {
      providers = providers.map((p) => (p.id === input.id ? { ...p, saved: p.saved || !!input.key, baseUrl: input.baseUrl ?? p.baseUrl, model: input.model ?? p.model, checked: input.key ? "ok" : p.checked } : p));
      emit();
      return providers.map((p) => ({ ...p }));
    },
    providerBuilds: async (id: string, on: boolean) => { providers = providers.map((p) => (p.id === id ? { ...p, builds: on } : p)); emit(); return providers.map((p) => ({ ...p })); },
    providerRemove: async (id: string) => { providers = providers.map((p) => (p.id === id ? { ...p, saved: false, checked: "unknown", builds: false } : p)); emit(); return providers.map((p) => ({ ...p })); },
    market: async (q) => {
      const s = (q.search ?? "").trim().toLowerCase();
      const apps = marketApps.filter((a) => (!q.category || a.category === q.category) && (!s || `${a.name} ${a.description}`.toLowerCase().includes(s)));
      return { apps, categories: [{ id: "Communication", name: "Communication" }, { id: "Files & docs", name: "Files & docs" }, { id: "Meetings", name: "Meetings" }, { id: "Developer tools", name: "Developer tools" }], next: null, problem: "Preview mode: showing made-up directory data." };
    },
    profiles: async () => ({ profiles: profiles.map((p) => ({ ...p })), services, waiting }),
    profilesLink: async (ids: string[]) => {
      const set = new Set(ids);
      profiles = profiles.map((p) => (set.has(p.id) ? { ...p, linked: true, linkedAt: new Date().toISOString() } : p));
      emit();
      return profiles.map((p) => ({ ...p }));
    },
    profileUnlink: async (id: string) => {
      profiles = profiles.map((p) => (p.id === id ? { ...p, linked: false, linkedAt: null } : p));
      emit();
      return profiles.map((p) => ({ ...p }));
    },
    tokenMake: async (profile: string, service: string) => {
      waiting = { profile, service, state: "waiting", until: Date.now() + 300_000, note: "Preview mode: no real page opens." };
      emit();
      return waiting;
    },
    tokenStop: async () => { waiting = null; emit(); },
    schedules: async () => schedules.map((s) => ({ ...s })),
    scheduleSave: async (input: ScheduleInput) => {
      const id = input.id ?? `sched-${Date.now()}`;
      const existing = schedules.find((s) => s.id === id);
      const next = existing
        ? { ...existing, ...input }
        : { ...input, id, next: new Date(Date.now() + 3_600_000).toISOString(), runs: [] };
      schedules = existing ? schedules.map((s) => (s.id === id ? next : s)) : [...schedules, next];
      emit();
      return schedules.map((s) => ({ ...s }));
    },
    scheduleRemove: async (id: string) => { schedules = schedules.filter((s) => s.id !== id); emit(); return schedules.map((s) => ({ ...s })); },
    scheduleRun: async (id: string) => {
      schedules = schedules.map((s) => (s.id === id ? { ...s, runs: [{ at: new Date().toISOString(), state: "started" as const, note: "Demo start" }, ...s.runs].slice(0, 20) } : s));
      emit();
      return schedules.map((s) => ({ ...s }));
    },
    onChange: (cb: () => void) => { listeners.add(cb); return () => void listeners.delete(cb); },
  };
}
