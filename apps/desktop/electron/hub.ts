import { app, dialog } from "electron";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import {
  checkServer, checkProvider, providerRows, providerSettings, providerEnv, marketplace, hutchServer, secretVar, SERVICES,
  type HubApi, type BuildPlan, type McpServer, type ProviderRow, type ProviderInput, type Schedule,
} from "@xray/engine";
import type { Connectors, Safe } from "./connectors.ts";
import { findProgram } from "./terminals.ts";
import { hutchTools } from "./hutch.ts";
import { scheduleRunner } from "./hubSchedules.ts";
import { browserHub, type Link } from "./hubProfiles.ts";

type Store = {
  on: boolean; attempted: string; servers: { row: McpServer; locked: string[]; bearer?: boolean }[];
  providers: { row: ProviderRow; locked: string }[]; links: Link[]; schedules: Schedule[];
};

export function createHub(dir: string, safe: Safe, connectors: Connectors, change: () => void,
  handle: (channel: string, fn: (...args: any[]) => unknown) => void, planIn: (raw: unknown) => BuildPlan,
  launch: (plan: BuildPlan) => Promise<unknown>, setup: boolean, parent?: () => Electron.BrowserWindow | null) {
  const file = join(dir, "hub.json");
  let data: Store = { on: true, attempted: "", servers: [], providers: [], links: [], schedules: [] };
  let damaged = false;
  try {
    if (existsSync(file)) {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      if (![raw.servers, raw.providers, raw.links, raw.schedules].every(Array.isArray)) throw Error();
      data = raw;
    }
  } catch { damaged = true; }
  function save() {
    if (damaged) throw new Error("Could not read the saved X-RAY settings.");
    mkdirSync(dir, { recursive: true });
    const next = file + "." + randomBytes(6).toString("hex");
    writeFileSync(next, JSON.stringify(data), { mode: 0o600 });
    renameSync(next, file); change();
  }
  function lock(text: string) {
    if (!safe.on()) throw new Error("This computer cannot store secrets safely.");
    return safe.lock(text);
  }
  const hutch = hutchTools(dir, data, save, change), market = marketplace();
  const schedules = scheduleRunner(data.schedules, save, planIn, launch);
  const servers = () => data.servers.map(x => x.row);
  async function list() {
    const state = await hutch.api.hutch();
    return [hutchServer(hutch.command(), state.on, state.note), ...servers()];
  }
  function server(id: string) {
    const result = data.servers.find(s => s.row.id === id);
    if (!result) throw new Error("Choose a server you added.");
    return result;
  }
  const saved = (id: string) => data.providers.find(x => x.row.id === id);
  const providers = async () => providerRows.map(p => saved(p.id)?.row ?? p);
  function provider(id: string) {
    const p = saved(id);
    if (!p) throw new Error("Save the provider first.");
    return p;
  }
  async function storeProvider(input: ProviderInput, clipboard = false) {
    const base = providerRows.find(p => p.id === input?.id);
    if (!base) throw new Error("Choose a provider.");
    const old = saved(base.id), row = providerSettings(input, old?.row ?? base);
    const locked = input.key ? lock(input.key) : old?.row.baseUrl === row.baseUrl ? old.locked : "";
    row.checked = await checkProvider(row, locked ? safe.open(locked) : "");
    if (old !== saved(base.id)) throw new Error("The provider changed. Try again.");
    if (old && old.row.baseUrl === row.baseUrl) row.builds = old.row.builds;
    if (clipboard && row.checked === "refused") return false;
    if (old) data.providers.splice(data.providers.indexOf(old), 1);
    data.providers.push({ row, locked }); save(); return true;
  }
  const browser = browserHub(data.links, lock, save, change, async (id, name, key) => {
    const service = SERVICES.find(x => x === id);
    if (!service) return storeProvider({ id, key }, true);
    const token = connectors.addToken(service, name, key);
    await connectors.check();
    const result = () => connectors.view([]).profiles.find(p => p.id === token);
    // A check already in progress may have taken its snapshot before this token existed.
    if (!result()?.checked) await connectors.check();
    const account = result();
    if (!account?.checked || account.signedIn === false) { connectors.remove(token); return false; }
    return true;
  });

  const api: Omit<HubApi, "onChange"> = {
    ...hutch.api, ...browser, ...schedules.api,
    mcpList: list,
    async mcpAdd(input) {
      const id = "s" + randomBytes(8).toString("hex");
      const row = checkServer(input, id, [hutchServer(""), ...servers()]), locked = row.secrets.map(k => lock(input.secrets![k]));
      if (row.kind === "stdio") {
        const program = isAbsolute(row.command) ? { file: row.command, before: [] } : /^[\w.-]+$/.test(row.command) && findProgram(row.command.replace(/\.exe$/i, ""));
        if (!program || !existsSync(program.file)) throw new Error("Install the program or enter its full path.");
        row.command = program.file; row.args.unshift(...program.before);
        const options: Electron.MessageBoxOptions = { type: "warning", title: "X-RAY", message: "Allow this program to run on your computer during builds?",
          detail: [row.command, ...row.args].map(x => JSON.stringify(x)).join(" "), buttons: ["Allow", "Cancel"], defaultId: 1, cancelId: 1, noLink: true };
        const owner = parent?.();
        const result = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
        if (result.response !== 0) return list();
      }
      checkServer(input, id, [hutchServer(""), ...servers()]);
      const bearer = row.kind === "http" && row.secrets.some(k => /^authorization$/i.test(k) && /^Bearer \S+$/i.test(input.secrets![k]));
      data.servers.push({ row, locked, bearer }); save(); return list();
    },
    async mcpSet(id, on) {
      if (typeof on !== "boolean") throw new Error("Choose whether to use the server.");
      if (id === "hutch") await hutch.api.hutchUse(on);
      else { server(id).row.on = on; save(); }
      return list();
    },
    async mcpRemove(id) { data.servers.splice(data.servers.indexOf(server(id)), 1); save(); return list(); },
    providers,
    async providerSave(input) { await storeProvider(input); return providers(); },
    async providerBuilds(id, on) {
      if (typeof on !== "boolean") throw new Error("Choose whether builds may use this provider.");
      const p = provider(id);
      if (on && ["openai", "openai-compatible"].includes(id)) for (const other of data.providers)
        if (["openai", "openai-compatible"].includes(other.row.id)) other.row.builds = false;
      p.row.builds = on; save(); return providers();
    },
    async providerRemove(id) { data.providers.splice(data.providers.indexOf(provider(id)), 1); save(); return providers(); },
    async market(q) {
      const page = await market(q);
      return { ...page, apps: page.apps.map(a => ({ ...a, added: servers().some(s => s.name === a.name || !!s.url && s.url === a.install?.url) })) };
    },
  };
  for (const [name, fn] of Object.entries(api)) handle("xray:hub:" + name, async (...args) => {
    try {
      if (damaged) throw new Error("Could not read the saved X-RAY settings.");
      if (args.length !== fn.length) throw new Error("Check the choices and try again.");
      return await Reflect.apply(fn, undefined, args);
    } catch (e) {
      throw new Error(e instanceof Error && /^[A-Z][a-zA-Z0-9 ,.:-]{1,180}\.$/.test(e.message) ? e.message : "X-RAY could not complete that request.");
    }
  });
  if (setup && !damaged) void hutch.startup(app.getVersion()).catch(() => {});
  return {
    stop: () => { schedules.stop(); return browser.tokenStop(); },
    install: api.hutchInstall, hutch: api.hutch, command: hutch.command, schedules: api.schedules,
    parts: () => ({ servers: servers(), bearerIds: data.servers.filter(x => x.bearer).map(x => x.row.id), profiles: data.links.map(l => l.hutchProfile).filter(n => /^[a-z0-9-]{1,50}$/.test(n)) }),
    environment(plan: BuildPlan) {
      const env: Record<string, string> = {}, secrets: string[] = [];
      if (plan.browser !== false && hutch.command()) env.HUTCH_BASE_DIR = join(dir, "hutch-profiles");
      if (plan.lead.agent !== "antigravity") for (const { row, locked, bearer } of data.servers) if (row.on)
        locked.forEach((value, i) => {
          const plain = safe.open(value);
          if (bearer && /^authorization$/i.test(row.secrets[i])) {
            const token = plain.slice(7);
            secrets.push(token);
            env[secretVar(row.id, i)] = plan.lead.agent === "codex" ? token : plain;
          } else secrets.push(env[secretVar(row.id, i)] = plain);
        });
      for (const { row, locked } of data.providers) if (row.builds) {
        const key = locked ? safe.open(locked) : "";
        if (key) secrets.push(key);
        Object.assign(env, providerEnv(row, key));
      }
      return { env, secrets };
    },
  };
}
