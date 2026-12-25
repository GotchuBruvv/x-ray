import { closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import { basename, dirname, join, parse, relative, resolve, sep } from "node:path";

export const SERVICES = ["github", "vercel", "cloudflare", "supabase", "hostinger"] as const;
export type Service = (typeof SERVICES)[number];
export interface Profile { id: string; service: Service; name: string; kind: "own" | "folder" | "token"; /** the browser profile that it was made for: each one has accounts of its own */ browser?: string }
/** What a service says about a profile. `owns`: everything it can reach, to match with a project. */
export interface ConnectorAccount { signedIn: boolean | null; who: string; owns: string[]; problem: string }
export interface ProjectUse { service: Service; found: string; keys: string[]; from: string }

type Row = Record<string, unknown>;
const row = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const str = (v: unknown) => typeof v === "string" ? v.trim() : "";
const keys = (...values: unknown[]) => [...new Set(values.map(v => str(v).toLowerCase()).filter(Boolean))];

export function cleanProfiles(raw: unknown): Profile[] {
  const result: Profile[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const { id, service, name, kind, browser } = row(item);
    const valid = SERVICES.find(s => s === service);
    if (!valid || typeof id !== "string" || !/^[a-z0-9-]{1,40}$/.test(id) || result.some(p => p.id === id)) continue;
    if (typeof name !== "string" || !name.trim() || !/^[^\p{C}\p{Zl}\p{Zp}]{1,40}$/u.test(name)) continue;
    if (kind !== "own" && kind !== "folder" && kind !== "token") continue;
    result.push({ id, service: valid, name: name.trim(), kind, ...(typeof browser === "string" && /^[a-z0-9-]{1,60}$/.test(browser) ? { browser } : {}) });
    if (result.length === 200) break;
  }
  return result;
}

function small(path: string): string | undefined {
  try {
    // Worktrees can point outside the checkout. Reject links along those paths too.
    let part = parse(path).root;
    for (const name of path.slice(part.length).split(sep)) {
      part = join(part, name);
      // /var, /tmp and /etc of macOS are links that only the system can change.
      if (lstatSync(part).isSymbolicLink() && !(process.platform === "darwin" && /^\/(?:var|tmp|etc)$/.test(part))) return;
    }
    const limit = 256 * 1024, stat = lstatSync(path);
    if (!stat.isFile() || stat.size > limit) return;
    const fd = openSync(path, "r");
    try {
      const s = fstatSync(fd);
      if (!s.isFile() || s.size > limit) return;
      const buf = Buffer.alloc(s.size);
      return buf.toString("utf8", 0, readSync(fd, buf, 0, s.size, 0)).trim();
    } finally { closeSync(fd); }
  } catch { return; }
}

/** The project that a Git worktree belongs to. Git keeps a note on both sides, and both have to agree: a folder that only
 *  claims to belong to a project gets nothing of it. */
export function mainFolder(folder: string): string | undefined {
  try {
    const root = realpathSync.native(folder), pointer = small(join(root, ".git"))?.match(/^gitdir:\s*(.+)$/i)?.[1];
    if (!pointer) return;
    const dir = realpathSync.native(resolve(root, pointer)), common = realpathSync.native(resolve(dir, small(join(dir, "commondir")) ?? "")), back = small(join(dir, "gitdir"));
    if (basename(common) !== ".git" || dirname(relative(common, dir)) !== "worktrees" || !back) return;
    return realpathSync.native(dirname(resolve(dir, back))) === root ? dirname(common) : undefined;
  } catch { return; }
}

function github(folder: string): ProjectUse | undefined {
  const pointer = small(join(folder, ".git"))?.match(/^gitdir:\s*(.+)$/i)?.[1];
  const dir = resolve(folder, pointer || ".git");
  const common = pointer && small(join(dir, "commondir"));
  const config = small(resolve(dir, common || ".", "config"));
  let remote = "", first = "", origin = "";
  for (const line of config?.split(/\r?\n/) ?? []) {
    if (/^\s*\[/.test(line)) remote = line.match(/^\s*\[remote\s+"([^"]+)"\]/i)?.[1] ?? "";
    const url = remote && line.match(/^\s*url\s*=\s*"?([^"\s]+)/i)?.[1];
    if (!url) continue;
    first ||= url;
    if (remote === "origin") origin ||= url;
  }
  const url = origin || first;
  let path = url.match(/^git@github\.com(?:-[\w.-]+)?:(.+)$/i)?.[1];
  if (!path && /^(https|ssh):\/\//i.test(url)) {
    try {
      const u = new URL(url);
      if (u.hostname === "github.com" || (u.protocol === "ssh:" && /^github\.com-[\w.-]+$/i.test(u.hostname))) path = u.pathname.slice(1);
    } catch { return; }
  }
  const found = path?.replace(/\/$/, "").replace(/\.git$/i, "");
  if (found && /^[\w-]+\/[\w.-]+$/.test(found))
    return { service: "github", found, keys: keys(found.split("/")[0]), from: pointer ? ".git" : ".git/config" };
}

function json(text: string, comments = false): unknown {
  try {
    if (comments) text = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, s => s.startsWith("/") ? " " : s)
      .replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, s => s === "," ? "" : s);
    return JSON.parse(text);
  } catch { return undefined; }
}

export function projectUses(folder: string): ProjectUse[] {
  const uses: ProjectUse[] = [];
  try {
    const root = realpathSync(folder);
    const read = (file: string) => small(join(root, file));
    const git = github(root);
    if (git) uses.push(git);
    for (const from of [".vercel/project.json", ".vercel/repo.json"]) {
      const v = row(json(read(from) ?? ""));
      const found = str(v.projectName) || str(v.projectId) || str(v.orgId);
      if (found) { uses.push({ service: "vercel", from, found, keys: keys(v.orgId, v.projectId) }); break; }
    }
    const toml = (text: string, key: string) => text.match(new RegExp("^\\s*" + key + "\\s*=\\s*[\"']([^\"'\\r\\n]+)[\"']", "m"))?.[1]?.trim() ?? "";
    for (const from of ["wrangler.toml", "wrangler.json", "wrangler.jsonc"]) {
      const text = read(from);
      if (!text) continue;
      const v = from.endsWith(".toml") ? { account_id: toml(text, "account_id"), name: toml(text, "name") } : row(json(text, true));
      const found = str(v.name) || str(v.account_id);
      if (found) { uses.push({ service: "cloudflare", from, found, keys: keys(v.account_id) }); break; }
    }
    const temp = "supabase/.temp/project-ref", config = "supabase/config.toml";
    const ref = read(temp), found = ref || toml(read(config) ?? "", "project_id");
    if (found) uses.push({ service: "supabase", from: ref ? temp : config, found, keys: ref || /^[a-z]{20}$/i.test(found) ? keys(found) : [] });
    for (const from of [".hostinger.json", "hostinger.json"]) {
      const text = read(from);
      if (text === undefined) continue;
      const domain = str(row(json(text)).domain);
      uses.push({ service: "hostinger", from, found: domain, keys: keys(domain) });
      break;
    }
  } catch { /* A project may have moved. */ }
  return uses;
}

/** One service during automatic setup. */
export interface SetupLine { /** the browser profile that the account belongs to; "x-ray" is the shared one */ profile: string; service: Service; state: "waiting" | "looking" | "browser" | "mail" | "you" | "checking" | "done" | "failed"; note: string }
export interface SetupState { running: boolean; lines: SetupLine[]; note: string; at: number }

const TOKEN_NAMES: Record<Service, string[]> = { github: ["GITHUB_TOKEN", "GH_TOKEN", "GITHUB_PAT"], vercel: ["VERCEL_TOKEN"], cloudflare: ["CLOUDFLARE_API_TOKEN", "CF_API_TOKEN"], supabase: ["SUPABASE_ACCESS_TOKEN"], hostinger: ["HOSTINGER_API_TOKEN"] };
export interface FoundToken { service: Service; name: string; token: string }
/** Tokens that are on this computer already: in the environment and in the .env files of watched folders. Only the names above are looked at. */
export function findTokens(folders: string[], env: Record<string, string | undefined>): FoundToken[] {
  const found: FoundToken[] = [];
  const take = (name: string, get: (key: string) => string | undefined) => {
    for (const service of SERVICES) for (const key of TOKEN_NAMES[service]) {
      const token = get(key)?.trim() ?? "";
      if (/^[\x21-\x7e]{16,4096}$/.test(token) && !found.some(f => f.service === service && f.token === token)) found.push({ service, name: name.slice(0, 40), token });
    }
  };
  take("This computer", key => env[key]);
  for (const folder of folders) for (const file of [".env", ".env.local", ".env.development", ".env.development.local", ".env.production", ".env.production.local"]) {
    const text = small(join(folder, file));
    if (!text) continue;
    const values = new Map([...text.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z_]+)[ \t]*=[ \t]*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^\s#]*))/gm)].map(m => [m[1], m[2] ?? m[3] ?? m[4]]));
    take(`${folder.split(/[\\/]/).filter(Boolean).at(-1)} (${file})`, key => values.get(key));
  }
  return found;
}

type Choice = { profile: Profile | null; why: "picked" | "matched" | "only" | "ambiguous" | "none" };
export function choose(uses: ProjectUse[], profiles: Profile[], accounts: Record<string, ConnectorAccount>, picked: Partial<Record<Service, string>>) {
  const result: Partial<Record<Service, Choice>> = {};
  for (const service of SERVICES) {
    const use = uses.find(u => u.service === service);
    if (!use && !Object.hasOwn(picked, service)) continue;
    const available = profiles.filter(p => p.service === service);
    const pick = available.find(p => p.id === picked[service]);
    if (pick) { result[service] = { profile: pick, why: "picked" }; continue; }
    if (picked[service]) { result[service] = { profile: null, why: "none" }; continue; } // the chosen one is gone: never take another by itself
    const active = available.filter(p => accounts[p.id]?.signedIn === true);
    const hints = use?.keys ?? [];
    for (const key of hints) {
      const matches = active.filter(p => accounts[p.id].owns.includes(key));
      if (!matches.length) continue;
      result[service] = matches.length === 1 ? { profile: matches[0], why: "matched" } : { profile: null, why: "ambiguous" };
      break;
    }
    if (result[service]) continue;
    if (active.length === 1 && (!hints.length || !accounts[active[0].id].owns.length))
      result[service] = { profile: active[0], why: "only" };
    else result[service] = { profile: null, why: active.length > 1 ? "ambiguous" : "none" };
  }
  return result;
}

const variables = { github: "GH_TOKEN", cloudflare: "CLOUDFLARE_API_TOKEN", supabase: "SUPABASE_ACCESS_TOKEN", hostinger: "HOSTINGER_API_TOKEN", vercel: "VERCEL_TOKEN" };
export function accountEnv({ service, kind }: Profile, dir: string, token?: string): Record<string, string> {
  if (kind === "token" && token) return { [variables[service]]: token };
  if (kind === "folder" && service === "github") return { GH_CONFIG_DIR: dir };
  if (kind === "folder" && service === "vercel") return { XRAY_VERCEL_DIR: dir };
  return {};
}

interface Context {
  run(program: string, args: string[], env: Record<string, string>): Promise<{ code: number; out: string; err?: string } | null>;
  fetch: typeof fetch;
  token?: string;
  dir: string;
}
const rows = (v: unknown) => Array.isArray(v) ? v.map(row) : [];
function output(text: string) {
  const value = json(text);
  if (value !== undefined) return value;
  return json(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

export async function checkAccount(profile: Profile, ctx: Context): Promise<ConnectorAccount> {
  const { service, kind } = profile, { dir, token } = ctx;
  const signal = AbortSignal.timeout(15000);
  const safe = (value: string) => token && value.toLowerCase().includes(token.toLowerCase()) ? "" : value;
  function account(signedIn: boolean | null, problem = "", who = "", ids: unknown[] = []): ConnectorAccount {
    return { signedIn, problem: safe(problem), who: safe(who), owns: keys(...ids).filter(safe) };
  }
  const denied = account(false);
  const failure = account(null, "Could not reach the service. Please try again.");
  async function api(url: string) {
    signal.throwIfAborted();
    const response = await ctx.fetch(url, { signal, headers: { Authorization: "Bearer " + token } });
    if (response.status === 401 || response.status === 403) throw denied;
    if (!response.ok) throw failure;
    return await response.json() as unknown;
  }
  class MissingCLI { constructor(readonly name: string) {} }
  async function cli(program: string, ...args: string[]) {
    signal.throwIfAborted();
    if (program === "vercel" && kind === "folder") args.push("--global-config", dir);
    const result = await ctx.run(program, args, program === "gh" ? accountEnv(profile, dir) : {});
    if (!result) throw new MissingCLI(program === "gh" ? "GitHub" : program);
    // Only what the program says itself: no network, a slow answer or an update of it are not a sign-out.
    if (result.code !== 0) throw /not (?:logged|signed) in|log ?in (?:first|again)|(?:please|try) (?:log|sign)|no (?:existing )?credentials|not authenticated|unauthori[sz]ed|forbidden|invalid (?:access )?token|bad credentials|access token not provided|\b40[13]\b|auth login|You are not/i.test(`${result.out}\n${result.err ?? ""}`) ? denied : failure;
    return result.out.trim();
  }
  // Some tokens may not list organisations or teams. That does not make them invalid.
  async function check(): Promise<ConnectorAccount> {
    const rest = kind === "token";
    if (rest && !token) return denied;
    switch (service) {
      case "github": {
        const base = "https://api.github.com/user";
        const who = rest ? str(row(await api(base)).login) : await cli("gh", "api", "user", "--jq", ".login");
        if (!who) return failure;
        const orgs = rest ? rows(await api(base + "/orgs").catch(() => [])).map(o => o.login)
          : (await cli("gh", "api", "user/orgs", "--jq", ".[].login").catch(() => "")).split(/\r?\n/);
        return account(true, "", who, [who, ...orgs]);
      }
      case "vercel": {
        const get = async (path: string) => row(rest ? await api("https://api.vercel.com" + path) : output(await cli("vercel", "api", path)));
        const data = await get("/v2/user"), user = row(data.user ?? data);
        const who = str(user.username) || str(user.email) || str(user.name) || str(user.id);
        if (!who) return failure;
        const teams = rows((await get("/v2/teams?limit=100").catch(() => row(null))).teams);
        return account(true, "", who, [user.id, user.username, user.slug, ...teams.flatMap(t => [t.id, t.slug])]);
      }
      case "cloudflare": {
        const data = row(rest ? await api("https://api.cloudflare.com/client/v4/accounts?per_page=50")
          : json(await cli("wrangler", "whoami", "--json")));
        const accounts = rows(data.result ?? data.accounts);
        const who = str(data.email) || str(row(data.user).email) || str(accounts[0]?.name);
        if (data.loggedIn === false || data.authenticated === false) return denied;
        return account(true, "", who, accounts.flatMap(a => [a.id, a.name]));
      }
      case "supabase": {
        const base = "https://api.supabase.com/v1/";
        const data = rest ? await api(base + "projects") : json(await cli("supabase", "projects", "list", "-o", "json"));
        if (!Array.isArray(data)) return failure;
        const projects = rows(data), orgs = rest ? rows(await api(base + "organizations").catch(() => [])) : [];
        return account(true, "", str(orgs[0]?.name) || str(projects[0]?.name),
          [...projects.flatMap(p => [p.id, p.ref, p.name, p.organization_id, p.organization_slug]), ...orgs.flatMap(o => [o.id, o.slug, o.name])]);
      }
      case "hostinger": {
        if (!rest) return account(null, "An access token is needed.");
        const data = await api("https://developers.hostinger.com/api/domains/v1/portfolio");
        const domains = rows(row(data).data ?? data).map(d => str(d.domain) || str(d.domain_name)).filter(Boolean);
        return account(true, "", domains[0], domains);
      }
    }
  }
  try {
    return await Promise.race([check(), new Promise<ConnectorAccount>(resolve => signal.addEventListener("abort", () => resolve(failure), { once: true }))]);
  } catch (error) {
    if (error === denied) return denied;
    if (error instanceof MissingCLI) return account(null, "The " + error.name + " CLI is not installed.");
    return failure;
  }
}
