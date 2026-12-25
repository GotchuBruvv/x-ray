import { sameKey } from "./manager.ts";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { delimiter, join } from "node:path";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { SERVICE_NAMES } from "../../../packages/engine/src/serviceNames.ts";
import { accountEnv, checkAccount, choose, mainFolder, matchesToken, cleanProfiles, projectUses, SERVICES, type ConnectorAccount, type Profile, type Service } from "@xray/engine";
import { findProgram } from "./terminals.ts";

export interface Safe { on(): boolean; lock(text: string): string; open(locked: string): string }
export interface ConnectorView {
  profiles: (Profile & ConnectorAccount & { checked: boolean; usedBy: string[] })[];
  projects: { folder: string; /** the browser profile whose accounts it uses */ browser: string | null; uses: { service: Service; found: string; from: string; profile: string | null; why: string }[] }[];
  tools: Record<"gh" | "vercel", boolean>; safe: boolean; at: number;
}
interface Saved { profiles: Profile[]; tokens: Record<string, string>; picked: Record<string, Partial<Record<Service, string>>>; /** the browser profile whose accounts a project uses */ browser: Record<string, string>; /** choices of a worktree: they count only as long as it belongs to this project */ of: Record<string, string>; /** whose each sign-in was when the service last said so */ known: Record<string, { who: string; owns: string[]; at: number; /** the service refused it since */ no?: boolean }> }

const TOOL: Partial<Record<Service, string>> = { github: "gh", vercel: "vercel", cloudflare: "wrangler", supabase: "supabase" };
/** The person decided that a project uses no account of a service. */
export const NO_ONE = "-";
const VARIABLES: Record<Service, string[]> = { github: ["GH_TOKEN", "GITHUB_TOKEN", "GH_CONFIG_DIR"], vercel: ["VERCEL_TOKEN", "XRAY_VERCEL_DIR"], cloudflare: ["CLOUDFLARE_API_TOKEN", "CF_API_TOKEN"], supabase: ["SUPABASE_ACCESS_TOKEN"], hostinger: ["HOSTINGER_API_TOKEN"] };
const key = sameKey;
/** A worktree on a drive that is not there now, or one that still points into its project, whose drive is not there. */
const away = (tree: string, project: string): boolean => {
  if (!existsSync(tree)) return true; if (existsSync(project)) return false;
  try { const to = readFileSync(join(tree, ".git"), "utf8").match(/^gitdir:\s*(.+)$/im)?.[1]?.trim(); return !!to && key(to).startsWith(`${project}/`); } catch { return false; }
};

/** The accounts a person uses for their projects. Signing in happens in each service's own program; pasted tokens are kept encrypted by the system. */
export class Connectors {
  changed = () => {};
  private saved: Saved = { profiles: [], tokens: {}, picked: {}, browser: {}, of: {}, known: {} };
  private accounts: Record<string, ConnectorAccount> = {};
  private people: Profile[] = []; // GitHub accounts that gh knows: read each time and never switched
  private at = 0;
  private busy: Promise<void> | null = null;

  constructor(private dir: string, private safe: Safe) {
    try {
      const o = JSON.parse(readFileSync(join(dir, "connectors.json"), "utf8")), text = (x: unknown): x is string => typeof x === "string";
      this.saved.profiles = cleanProfiles(o.profiles).filter((p) => p.kind !== "own" && !/^(gh|own)-/.test(p.id)); // those names stand for what is found on the computer
      for (const p of this.saved.profiles) if (text(o.tokens?.[p.id])) this.saved.tokens[p.id] = o.tokens[p.id];
      for (const [f, x] of Object.entries(o.picked ?? {})) this.saved.picked[f] = Object.fromEntries(Object.entries(x as object).filter(([s, id]) => SERVICES.includes(s as Service) && text(id)));
      for (const [k, v] of Object.entries((o.of ?? {}) as Record<string, unknown>)) if (text(v)) this.saved.of[k] = v;
      for (const [id, k] of Object.entries((o.known ?? {}) as Record<string, any>)) if (text(k?.who) && Array.isArray(k.owns)) this.saved.known[id] = { who: k.who, owns: k.owns.filter(text), at: Number(k.at) || 0, ...(k.no === true ? { no: true } : {}) };
      for (const [f, id] of Object.entries(o.browser ?? {})) if (text(id) && /^[a-z0-9-]{1,60}$/.test(id)) this.saved.browser[f] = id;
    } catch { /* nothing saved yet */ }
  }
  private save() {
    mkdirSync(this.dir, { recursive: true });
    const next = join(this.dir, `.${randomBytes(6).toString("hex")}`);
    writeFileSync(next, JSON.stringify(this.saved, null, 2), { mode: 0o600 }); renameSync(next, join(this.dir, "connectors.json")); this.changed();
  }
  private place(p: Profile) { return join(this.dir, "connectors", p.id); }
  private run = (program: string, args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: string; err?: string } | null> => {
    const p = findProgram(program);
    return p ? new Promise((done) => { const c = execFile(p.file, [...p.before, ...args], { windowsHide: true, timeout: 15_000, maxBuffer: 4 << 20, cwd: homedir(), env: { ...process.env, ...env } }, (e, out, err) => done({ code: e ? 1 : 0, out: String(out ?? ""), err: String(err ?? "") })); c.stdin?.on("error", () => {}); c.stdin?.end(); }) : Promise.resolve(null);
  };
  private async token(p: Profile): Promise<string | undefined> {
    if (p.id.startsWith("gh-") && p.service === "github") return (await this.run("gh", ["auth", "token", "--hostname", "github.com", "--user", p.name]))?.out.trim() || undefined;
    const locked = this.saved.tokens[p.id];
    try { return locked ? this.safe.open(locked) : undefined; } catch { return undefined; }
  }
  private all(): Profile[] {
    const own = (["vercel", "cloudflare", "supabase"] as Service[]).filter((s) => findProgram(TOOL[s]!)).map((service): Profile => ({ id: `own-${service}`, service, name: "This computer", kind: "own" }));
    return [...this.people, ...own, ...this.saved.profiles];
  }

  /** Asks every service who is signed in. One round at a time. */
  check(): Promise<void> {
    return this.busy ??= (async () => {
      const said = (await this.run("gh", ["auth", "status", "--hostname", "github.com"]).catch(() => null))?.out ?? "";
      this.people = [...new Set([...said.matchAll(/account ([A-Za-z0-9-]{1,39})\b/g)].map((m) => m[1]))].map((name) => ({ id: `gh-${name.toLowerCase()}`.slice(0, 40), service: "github", name, kind: "token" }));
      const all = this.all();
      const got = await Promise.all(all.map(async (p) => {
        const ask = async () => checkAccount(p, { run: this.run, fetch, token: await this.token(p).catch(() => undefined), dir: this.place(p) });
        let a = await ask(); if (a.signedIn === null && !/CLI is not/.test(a.problem)) a = await ask(); // once more: a slow start of the computer is not a sign-out
        return [p.id, this.sure(p.id, a)] as const;
      }));
      this.accounts = { ...Object.fromEntries(this.saved.profiles.filter((p) => this.accounts[p.id] && !all.some((x) => x.id === p.id)).map((p) => [p.id, this.accounts[p.id]])), ...Object.fromEntries(got) }; // one that was added meanwhile stays
      this.at = Date.now();
      const known = JSON.stringify(this.saved.known);
      for (const [id, a] of got) { if (a.signedIn === true && !a.problem) this.note(id, a); else if (a.signedIn === false && this.saved.known[id]) this.saved.known[id].no = true; }
      if (JSON.stringify(this.saved.known) !== known) try { this.save(); } catch { /* it is asked again next time */ }
      this.changed();
    })().finally(() => { this.busy = null; });
  }

  /** What a service said about an account stays true until it says otherwise: when it cannot be reached now, the last answer counts. */
  private sure(id: string, a: ConnectorAccount): ConnectorAccount {
    const k = this.saved.known[id];
    return a.signedIn !== null || !k ? a : k.no ? { ...a, signedIn: false } : { signedIn: true, who: k.who, owns: k.owns, problem: a.problem };
  }
  private note(id: string, a: ConnectorAccount) { const k = this.saved.known[id], owns = a.owns.slice(0, 400); if (k?.who !== a.who || k.no || k.owns.join() !== owns.join()) this.saved.known[id] = { who: a.who, owns, at: Date.now() }; }
  /** Another sign-in of the same person, for one that the service refuses now. GitHub and Vercel names belong to one person only.
   *  A key that was given to X-RAY may be allowed less than the sign-in of this computer, so only another key takes its place. */
  private twin(p: Profile): Profile | undefined {
    const who = this.saved.known[p.id]?.who;
    if (!who || p.service !== "github" && p.service !== "vercel" || this.accounts[p.id]?.signedIn !== false) return;
    return this.all().find((x) => x.id !== p.id && x.service === p.service && this.accounts[x.id]?.signedIn === true && this.accounts[x.id].who === who && (!this.saved.tokens[p.id] || !!this.saved.tokens[x.id]));
  }
  /** Where the choices of a folder are kept: under its own name, or for a worktree without any under that of its project. */
  private keyOf(folder: string): string {
    const has = (k: string) => !!this.saved.browser[k] || Object.keys(this.saved.picked[k] ?? {}).length > 0, own = key(folder);
    const main = mainFolder(folder);
    // Choices that a worktree made are gone when it is no worktree of that project any more: another folder lies there now.
    for (const k of Object.keys(this.saved.of)) { if (away(k, this.saved.of[k]!)) continue; const now = k === own ? main : mainFolder(k); if (this.saved.of[k] !== (now && key(now))) { delete this.saved.picked[k]; delete this.saved.browser[k]; delete this.saved.of[k]; } }
    if (has(own)) return own;
    if (!main) return own;
    if (has(key(main))) return key(main);
    // The project may have been chosen by another way to the same place, such as a link; Git only knows the real one.
    const real = (k: string) => { try { return key(realpathSync.native(k)); } catch { return ""; } };
    return [...new Set([...Object.keys(this.saved.browser), ...Object.keys(this.saved.picked)])].find((k) => has(k) && real(k) === key(main)) ?? own;
  }
  private uses(folder: string) {
    const at = this.keyOf(folder), all = this.saved.picked[at] ?? {}, uses = projectUses(folder).filter((u) => all[u.service] !== NO_ONE), picked = Object.fromEntries(Object.entries(all).filter(([, id]) => id !== NO_ONE));
    const own = this.saved.browser[at];
    // A project with a browser profile takes every account from it. One that is missing there stays open: never somebody else's.
    if (own) for (const service of SERVICES) if (!picked[service] && all[service] !== NO_ONE) {
      const mine = this.saved.profiles.filter((x) => x.browser === own && x.service === service), p = mine.find((x) => this.accounts[x.id]?.signedIn !== false) ?? mine.map((x) => this.twin(x)).find(Boolean);
      if (p) picked[service] = p.id; else if (uses.some((u) => u.service === service)) picked[service] = `missing-${own}`;
    }
    for (const service of SERVICES) { const p = picked[service] && this.get(picked[service]!), next = p ? this.twin(p) : undefined; if (next) picked[service] = next.id; }
    return { all, uses, picks: choose(uses, this.all(), this.accounts, picked) };
  }
  view(folders: string[]): ConnectorView {
    const projects = folders.map((folder) => {
      const { all, uses, picks } = this.uses(folder);
      return { folder, browser: this.browserOf(folder), uses: SERVICES.flatMap((service): ConnectorView["projects"][number]["uses"] => { if (all[service] === NO_ONE) return [{ service, found: projectUses(folder).find((x) => x.service === service)?.found ?? "", from: "", profile: null, why: "unused" }]; const u = uses.find((x) => x.service === service), c = picks[service]; return u || c ? [{ service, found: u?.found ?? "", from: u?.from ?? "", profile: c?.profile?.id ?? null, why: c?.why ?? "none" }] : []; }) };
    });
    const none: ConnectorAccount = { signedIn: null, who: "", owns: [], problem: "" };
    return { projects, tools: { gh: !!findProgram("gh"), vercel: !!findProgram("vercel") }, safe: this.safe.on(), at: this.at,
      profiles: this.all().map((p) => ({ ...p, ...(this.accounts[p.id] ?? none), owns: [], checked: !!this.accounts[p.id], usedBy: projects.filter((x) => x.uses.some((u) => u.profile === p.id)).map((x) => x.folder) })) };
  }

  addToken(service: Service, name: string, token: string, browser?: string): string {
    if (!this.safe.on()) throw new Error("This computer cannot store the token safely.");
    if (!/^[\x21-\x7e]{8,4096}$/.test(token)) throw new Error("That does not look like a token.");
    const [p] = cleanProfiles([{ id: `${service}-${randomBytes(4).toString("hex")}`, service, name, kind: "token", browser }]);
    if (!p) throw new Error("Give it a short name.");
    const locked = this.safe.lock(token);
    this.saved.profiles.push(p); this.saved.tokens[p.id] = locked;
    try { this.save(); } catch (e) { this.saved.profiles = this.saved.profiles.filter((x) => x !== p); delete this.saved.tokens[p.id]; throw e; } // never pretend that it is kept
    return p.id;
  }
  safeToStore() { return this.safe.on(); }
  /** Asks the service about a token before it is kept. Nothing is saved when the service refuses it, or when the account is here already.
   *  `made`: it was just made for X-RAY, so it is kept even when the service cannot be reached right now, if it looks like one of its tokens. */
  async adopt(service: Service, name: string, token: string, made = false, browser?: string, exact = false): Promise<{ ok: boolean; who: string; known: boolean; /** the service itself said yes */ checked: boolean; profile?: string }> {
    const a = await checkAccount({ id: "new", service, name, kind: "token" }, { run: this.run, fetch, token, dir: this.dir });
    if (a.signedIn === false || (a.signedIn === null && !(made && matchesToken(service, token)))) return { ok: false, who: "", known: false, checked: false };
    const existing = !browser && a.who ? this.all().find((p) => p.service === service && this.accounts[p.id]?.signedIn && this.accounts[p.id].who === a.who) : undefined;
    const known = !!existing; let profile = existing?.id;
    for (const p of this.saved.profiles) if (p.service === service && (!browser || p.browser === browser) && await this.token(p).catch(() => undefined) === token) { this.accounts[p.id] = a; this.changed(); return { ok: true, who: a.who, known: true, checked: a.signedIn === true, profile: p.id }; }
    if (!known || made || exact) {
      const old = browser ? this.saved.profiles.filter((p) => p.service === service && p.browser === browser) : [];
      const id = this.addToken(service, name, token, browser); this.accounts[id] = a; profile = id;
      this.replace(old, id, a.who); // one account of a service for each browser profile
    }
    return { ok: true, who: a.who, known, profile, checked: a.signedIn === true };
  }
  /** A new sign-in takes the place of older ones. Projects follow only when it is surely the same person: GitHub and Vercel give a
   *  name that nobody else has. Otherwise the choice is open again, so that nothing else is taken by itself either. */
  private replace(old: Profile[], id: string, who: string) {
    for (const p of old) {
      const same = !!who && (p.service === "github" || p.service === "vercel") && this.accounts[p.id]?.who === who, next = same ? id : `missing-${p.id}`;
      for (const x of Object.values(this.saved.picked)) if (x[p.service] === p.id) x[p.service] = next;
      if (!same) for (const [folder, browser] of Object.entries(this.saved.browser)) if (browser === p.browser) (this.saved.picked[folder] ??= {})[p.service] ??= next;
      const dir = this.remove(p.id);
      if (dir) try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* in use: it is not used by X-RAY any more */ }
    }
  }
  /** Who is signed in at a service, from the last check. */
  who(service: Service, browser?: string): string | null { const p = this.all().find((x) => x.service === service && (!browser || x.browser === browser) && this.accounts[x.id]?.signedIn); return p ? this.accounts[p.id].who || p.name : null; }
  /** A second Vercel sign-in with its own folder. Returns the program that asks the person to sign in. */
  addVercel(name: string): { file: string; args: string[] } {
    const [p] = cleanProfiles([{ id: `vercel-${randomBytes(4).toString("hex")}`, service: "vercel", name, kind: "folder" }]), cli = findProgram("vercel");
    if (!p) throw new Error("Give it a short name.");
    if (!cli) throw new Error("Install the Vercel CLI first.");
    mkdirSync(this.place(p), { recursive: true });
    this.saved.profiles.push(p); this.save();
    return { file: cli.file, args: [...cli.before, "login", "--global-config", this.place(p)] };
  }
  /** A new folder for a sign-in that a service's own program keeps itself. It counts only when the service says whose it is. */
  folder(service: Service, name: string, browser: string): { dir: string; keep: () => Promise<string> } {
    const [p] = cleanProfiles([{ id: `${service}-${randomBytes(4).toString("hex")}`, service, name: name.slice(0, 40), kind: "folder", browser }]);
    if (!p) throw new Error("Give it a short name.");
    return { dir: this.place(p), keep: async () => {
      const a = await checkAccount(p, { run: this.run, fetch, token: undefined, dir: this.place(p) });
      if (a.signedIn !== true) throw new Error("The service did not say whose account this is.");
      const old = this.saved.profiles.filter((x) => x.service === service && x.browser === browser);
      this.saved.profiles.push(p); this.accounts[p.id] = a;
      this.save();
      this.replace(old, p.id, a.who);
      return a.who || p.name;
    } };
  }
  /** Runs a service's own program with other settings than usual. */
  tool = async (program: string, args: string[], env: Record<string, string>): Promise<string> => { const r = await this.run(program, args, env); if (!r || r.code !== 0) throw new Error("The service's program did not answer."); return r.out; };
  get(id: string) { return this.all().find((p) => p.id === id) ?? null; }
  /** Forgets a profile. The sign-in folder of the CLI is returned, so that the caller can move it to the bin. */
  remove(id: string): string | null {
    const p = this.saved.profiles.find((x) => x.id === id);
    if (!p) return null;
    this.saved.profiles = this.saved.profiles.filter((x) => x !== p); delete this.saved.tokens[id]; delete this.accounts[id]; delete this.saved.known[id];
    for (const x of Object.values(this.saved.picked)) for (const s of SERVICES) if (x[s] === id) delete x[s];
    this.save();
    return p.kind === "folder" ? this.place(p) : null;
  }
  /** From now on a project uses the accounts of one browser profile, for every service. */
  useBrowser(folder: string, browser: string | null) {
    this.keyOf(folder); this.belongs(folder);
    if (browser === null) delete this.saved.browser[key(folder)];
    else { this.saved.browser[key(folder)] = browser; const x = this.saved.picked[key(folder)]; if (x) for (const s of SERVICES) if (x[s] !== NO_ONE) delete x[s]; }
    this.save();
  }
  private belongs(folder: string) { const main = mainFolder(folder); if (main) this.saved.of[key(folder)] = key(main); }
  browserOf(folder: string): string | null { return this.saved.browser[this.keyOf(folder)] ?? null; }
  picked(folder: string, service: Service) { return this.saved.picked[this.keyOf(folder)]?.[service]; }
  pick(folder: string, service: Service, id: string | null) {
    const from = this.keyOf(folder), own = key(folder); this.belongs(folder);
    if (from !== own) { this.saved.picked[own] = { ...this.saved.picked[from] }; if (this.saved.browser[from]) this.saved.browser[own] = this.saved.browser[from]; } // a worktree that gets a choice of its own keeps the others
    const x = this.saved.picked[own] ??= {}, before = x[service];
    if (id === null) delete x[service]; else if (id === NO_ONE) x[service] = id; else { if (this.get(id)?.service !== service) throw new Error("That account is not there any more."); x[service] = id; }
    try { this.save(); } catch (e) { if (before === undefined) delete x[service]; else x[service] = before; throw e; }
  }

  /** Every name under which this computer may hold a key of a service. A build that does not push or deploy gets none of them. */
  static readonly KEYS = Object.values(VARIABLES).flat();

  /** What a terminal of this project gets, so that every tool in it uses the right account. Nothing on the computer is switched. */
  selection(folder: string) {
    const { picks } = this.uses(folder), missing: Service[] = [], active: Profile[] = [];
    for (const service of SERVICES) {
      const c = picks[service];
      if (!c) continue;
      // A token that the person gave this project is used also when nobody could be asked about it: it is theirs, and the service still decides.
      const said = c.profile && this.accounts[c.profile.id]?.signedIn;
      if (c.profile && (said === true || said === null && c.why === "picked" && !!this.saved.tokens[c.profile.id])) active.push(c.profile);
      else missing.push(service);
    }
    return { missing, active };
  }

  async envFor(folder: string) {
    await this.check();
    const { missing, active } = this.selection(folder);
    const env: Record<string, string> = {}, words: string[] = [], secrets: string[] = [], clear: string[] = [];
    for (const service of SERVICES) {
      const p = active.find(x => x.service === service);
      if (p?.kind !== "own") clear.push(...VARIABLES[service]);
      if (!p) continue;
      const token = p.kind === "token" ? await this.token(p).catch(() => undefined) : undefined;
      if (p.kind === "token" && !token) {
        this.accounts[p.id].signedIn = false;
        missing.push(service);
        continue;
      }
      if (token) secrets.push(token);
      Object.assign(env, accountEnv(p, this.place(p), token));
      words.push(SERVICE_NAMES[service] + ": " + (this.accounts[p.id].who || p.name));
    }
    // Nobody is chosen yet: the programs of that service must not find whoever is signed in on this computer.
    if (missing.length) {
      const nobody = join(this.dir, "connectors", "nobody"); mkdirSync(nobody, { recursive: true });
      const none = "not-connected-in-x-ray";
      if (missing.includes("github")) Object.assign(env, { GH_CONFIG_DIR: nobody, GH_TOKEN: none, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "credential.helper", GIT_CONFIG_VALUE_0: "" });
      if (missing.includes("vercel")) env.XRAY_VERCEL_DIR = nobody;
      if (missing.includes("cloudflare")) env.CLOUDFLARE_API_TOKEN = none;
      if (missing.includes("supabase")) env.SUPABASE_ACCESS_TOKEN = none;
    }
    const cli = env.XRAY_VERCEL_DIR ? findProgram("vercel") : null;
    if (cli) { // the Vercel CLI takes its folder only as an option, so a small command of the same name adds it
      const bin = join(this.dir, "connectors", "bin"), start = [cli.file, ...cli.before];
      mkdirSync(bin, { recursive: true });
      if (process.platform === "win32") writeFileSync(join(bin, "vercel.cmd"), `@${start.map((x) => `"${x.replace(/%/g, "%%")}"`).join(" ")} --global-config "%XRAY_VERCEL_DIR%" %*\r\n`);
      writeFileSync(join(bin, "vercel"), `#!/bin/sh\nexec ${start.map((x) => `'${x.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join(" ")} --global-config "$XRAY_VERCEL_DIR" "$@"\n`, { mode: 0o755 });
      env.PATH = bin + delimiter + (process.env.PATH ?? "");
    }
    return { env, words, secrets, clear, missing };
  }
}

/** Compare with launch, so a connection made before the last answer is remembered. */
export function restartForAccounts(initial: Service[], current: { missing: Service[]; active: Profile[] }, running: boolean, asking: boolean) {
  return running && !asking && !current.missing.length && current.active.some(p => initial.includes(p.service));
}
