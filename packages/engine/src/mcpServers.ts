import type { McpServer, McpServerInput } from "./hubTypes.ts";

export function hubText(value: unknown, max = 100, empty = false): string {
  if (typeof value !== "string" || value.length > max || (!empty && !value.trim()) || /[\p{C}\p{Zl}\p{Zp}]/u.test(value)) throw new Error("Enter a shorter value without control characters.");
  return value;
}

export function hubUrl(value: unknown, remote = false): string {
  const s = hubText(value, 2048);
  if (/^https?:\/\/[^/]/.test(s) && !/[\s\\#{}$]/.test(s) && URL.canParse(s)) {
    const u = new URL(s);
    if (!u.username && !u.password && !u.search && (u.protocol === "https:" || (!remote && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(s)))) return s;
  }
  throw new Error("Use an HTTPS address without credentials or query parameters. HTTP works only on localhost or 127.0.0.1.");
}

export function checkSecretNames(kind: McpServerInput["kind"], names: string[]) {
  if (names.length > 24 || new Set(names.map(k => k.toLowerCase())).size !== names.length) throw new Error("Check the number of credentials and remove duplicate names.");
  for (const key of names) {
    const pattern = kind === "stdio" ? /^[A-Za-z_][A-Za-z0-9_]{0,79}$/ : /^[A-Za-z][\w-]{0,79}$/;
    if (!pattern.test(key) || /^(constructor|prototype|__proto__|path|node_options|ld_.*|dyld_.*|xray_.*|host|content-length|transfer-encoding)$/i.test(key)) throw new Error("Check the header or variable names.");
  }
}

export function checkServer(input: McpServerInput, id: string, existing: McpServer[] = []): McpServer {
  if (existing.length >= 40 || !/^s[a-z0-9]{1,39}$/.test(id) || existing.some(s => s.id === id)) throw new Error("Choose a different server or remove one first.");
  if (!input || !["stdio", "http"].includes(input.kind) || (input.from !== undefined && !["own", "marketplace"].includes(input.from))) throw new Error("Choose a server type.");
  const { kind, secrets = {}, args = [] } = input, name = hubText(input.name).trim();
  const secretProto = secrets && typeof secrets === "object" ? Object.getPrototypeOf(secrets) : null;
  if (!secrets || typeof secrets !== "object" || (secretProto !== Object.prototype && secretProto !== null) || Object.keys(secrets).length > 24) throw new Error("Check the server credentials.");
  const names = Object.keys(secrets);
  checkSecretNames(kind, names);
  for (const key of names) hubText(secrets[key], 4096);
  if (!Array.isArray(args) || args.length > 32 || Object.keys(args).length !== args.length) throw new Error("Check the program arguments.");
  const command = kind === "stdio" ? hubText(input.command, 500) : "";
  const url = kind === "http" ? hubUrl(input.url) : "";
  if (kind === "stdio" && (!/^(?:[a-zA-Z]:[\\/]|\/|[\w@])[a-zA-Z0-9_@. +()\\/-]*$/.test(command) || /\.(cmd|bat|ps1)$/i.test(command) || input.url) ||
      kind === "http" && (args.length || input.command)) throw new Error("Enter a program and its arguments separately, or enter a server address.");
  const words = args.map(x => hubText(x, 1000, true));
  if ([command, ...words].some(x => x.includes("$" + "{")) || Object.values(secrets).some(v => [name, command, url, ...words, ...names].some(s => s.includes(v) || (/^Bearer \S+$/i.test(v) && s.includes(v.slice(7)))))) throw new Error("Put credentials only in the secret fields.");
  return { id, name, command, args: words, url, kind, from: input.from ?? "own", secrets: names, on: true, problem: "" };
}

export const secretVar = (id: string, i: number) => "XRAY_MCP_" + id.toUpperCase() + "_" + i;

// Codex forwards variables without renaming them. Map them only in the server child.
const bridge = "const [file,map,...args]=process.argv.slice(1),env={...process.env};for(const [k,v] of Object.entries(JSON.parse(map))){env[k]=env[v];delete env[v]}require('node:child_process').spawn(file,args,{env,stdio:'inherit',shell:false,windowsHide:true}).on('error',()=>process.exit(127)).on('exit',c=>process.exit(c??1))";

export function serverArgs(agent: "codex" | "claude-code", servers: McpServer[], node = "node", bearerIds: string[] = []): string[] {
  const config: Record<string, unknown> = {}, flags: string[] = [];
  for (const s of servers.filter(x => x.on)) {
    const vars = Object.fromEntries(s.secrets.map((key, i) => [key, secretVar(s.id, i)]));
    const refs = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, "$" + "{" + v + "}"]));
    const set = (k: string, v: unknown) => flags.push("-c", "mcp_servers." + s.id + "." + k + "=" + JSON.stringify(v));
    if (s.kind === "http") {
      config[s.id] = { type: "http", url: s.url, headers: refs };
      set("url", s.url);
      for (const [key, v] of Object.entries(vars)) set(bearerIds.includes(s.id) && /^authorization$/i.test(key) ? "bearer_token_env_var" : "env_http_headers." + key, v);
    } else {
      config[s.id] = { command: s.command, args: s.args, env: refs };
      set("command", s.secrets.length ? node : s.command);
      set("args", s.secrets.length ? ["-e", bridge, "--", s.command, JSON.stringify(vars), ...s.args] : s.args);
      if (s.secrets.length) set("env_vars", Object.values(vars));
      if (s.from === "hutch") set("env_vars", ["HUTCH_BASE_DIR"]);
    }
  }
  return agent === "codex" ? flags : flags.length ? ["--mcp-config", JSON.stringify({ mcpServers: config })] : [];
}

/** The same servers in the words of OpenCode's settings. Secrets stay in variables and never in the text. */
export function openCodeServers(servers: McpServer[]): Record<string, unknown> {
  return Object.fromEntries(servers.filter((s) => s.on).map((s) => {
    const refs = Object.fromEntries(s.secrets.map((key, i) => [key, `{env:${secretVar(s.id, i)}}`]));
    return [s.id, s.kind === "http" ? { type: "remote", url: s.url, headers: refs, enabled: true } : { type: "local", command: [s.command, ...s.args], environment: refs, enabled: true }];
  }));
}

export function hutchServer(command: string, on = true, problem = ""): McpServer {
  return { id: "hutch", name: "Hutch", from: "hutch", kind: "stdio", command, args: [], url: "", secrets: [], on, problem };
}
