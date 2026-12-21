import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { delimiter, join } from "node:path";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { accountEnv, checkAccount, choose, cleanProfiles, projectUses, SERVICES, type ConnectorAccount, type Profile, type Service } from "@xray/engine";
import { findProgram } from "./terminals.ts";

export interface Safe { on(): boolean; lock(text: string): string; open(locked: string): string }
export interface ConnectorView {
  profiles: (Profile & ConnectorAccount & { checked: boolean; usedBy: string[] })[];
  projects: { folder: string; uses: { service: Service; found: string; from: string; profile: string | null; why: string }[] }[];
  tools: Record<"gh" | "vercel", boolean>; safe: boolean; at: number;
}
interface Saved { profiles: Profile[]; tokens: Record<string, string>; picked: Record<string, Partial<Record<Service, string>>> }

const TOOL: Partial<Record<Service, string>> = { github: "gh", vercel: "vercel", cloudflare: "wrangler", supabase: "supabase" };
const key = (folder: string) => folder.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** The accounts a person uses for their projects. Signing in happens in each service's own program; pasted tokens are kept encrypted by the system. */
export class Connectors {
  private saved: Saved = { profiles: [], tokens: {}, picked: {} };
  private accounts: Record<string, ConnectorAccount> = {};
  private people: Profile[] = []; // GitHub accounts that gh knows: read each time and never switched
  private at = 0;
  private busy: Promise<void> | null = null;

  constructor(private dir: string, private safe: Safe) {
    try {
      const o = JSON.parse(readFileSync(join(dir, "connectors.json"), "utf8")), text = (x: unknown): x is string => typeof x === "string";
      this.saved.profiles = cleanProfiles(o.profiles).filter((p) => p.kind !== "own");
      for (const p of this.saved.profiles) if (text(o.tokens?.[p.id])) this.saved.tokens[p.id] = o.tokens[p.id];
      for (const [f, x] of Object.entries(o.picked ?? {})) this.saved.picked[f] = Object.fromEntries(Object.entries(x as object).filter(([s, id]) => SERVICES.includes(s as Service) && text(id)));
    } catch { /* nothing saved yet */ }
  }
  private save() {
    mkdirSync(this.dir, { recursive: true });
    const next = join(this.dir, `.${randomBytes(6).toString("hex")}`);
    writeFileSync(next, JSON.stringify(this.saved, null, 2), { mode: 0o600 }); renameSync(next, join(this.dir, "connectors.json"));
  }
  private place(p: Profile) { return join(this.dir, "connectors", p.id); }
  private run = (program: string, args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: string } | null> => {
    const p = findProgram(program);
    return p ? new Promise((done) => { const c = execFile(p.file, [...p.before, ...args], { windowsHide: true, timeout: 15_000, maxBuffer: 4 << 20, cwd: homedir(), env: { ...process.env, ...env } }, (e, out) => done({ code: e ? 1 : 0, out: String(out ?? "") })); c.stdin?.on("error", () => {}); c.stdin?.end(); }) : Promise.resolve(null);
  };
  private async token(p: Profile): Promise<string | undefined> {
    if (p.id.startsWith("gh-")) return (await this.run("gh", ["auth", "token", "--hostname", "github.com", "--user", p.name]))?.out.trim() || undefined;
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
      const said = (await this.run("gh", ["auth", "status", "--hostname", "github.com"]))?.out ?? "";
      this.people = [...new Set([...said.matchAll(/account ([A-Za-z0-9-]{1,39})\b/g)].map((m) => m[1]))].map((name) => ({ id: `gh-${name.toLowerCase()}`.slice(0, 40), service: "github", name, kind: "token" }));
      const all = this.all();
      const got = await Promise.all(all.map(async (p) => [p.id, await checkAccount(p, { run: this.run, fetch, token: await this.token(p), dir: this.place(p) })] as const));
      this.accounts = Object.fromEntries(got); this.at = Date.now();
    })().finally(() => { this.busy = null; });
  }

  private uses(folder: string) {
    const uses = projectUses(folder), picked = this.saved.picked[key(folder)] ?? {};
    return { uses, picks: choose(uses, this.all(), this.accounts, picked) };
  }
  view(folders: string[]): ConnectorView {
    const projects = folders.map((folder) => {
      const { uses, picks } = this.uses(folder);
      return { folder, uses: SERVICES.flatMap((service) => { const u = uses.find((x) => x.service === service), c = picks[service]; return u || c ? [{ service, found: u?.found ?? "", from: u?.from ?? "", profile: c?.profile?.id ?? null, why: c?.why ?? "none" }] : []; }) };
    });
    const none: ConnectorAccount = { signedIn: null, who: "", owns: [], problem: "" };
    return { projects, tools: { gh: !!findProgram("gh"), vercel: !!findProgram("vercel") }, safe: this.safe.on(), at: this.at,
      profiles: this.all().map((p) => ({ ...p, ...(this.accounts[p.id] ?? none), owns: [], checked: !!this.accounts[p.id], usedBy: projects.filter((x) => x.uses.some((u) => u.profile === p.id)).map((x) => x.folder) })) };
  }

  addToken(service: Service, name: string, token: string): string {
    if (!this.safe.on()) throw new Error("This computer cannot store the token safely.");
    if (!/^[\x21-\x7e]{8,4096}$/.test(token)) throw new Error("That does not look like a token.");
    const [p] = cleanProfiles([{ id: `${service}-${randomBytes(4).toString("hex")}`, service, name, kind: "token" }]);
    if (!p) throw new Error("Give it a short name.");
    this.saved.profiles.push(p); this.saved.tokens[p.id] = this.safe.lock(token); this.save();
    return p.id;
  }
  /** A second Vercel sign-in with its own folder. Returns the program that asks the person to sign in. */
  addVercel(name: string): { file: string; args: string[] } {
    const [p] = cleanProfiles([{ id: `vercel-${randomBytes(4).toString("hex")}`, service: "vercel", name, kind: "folder" }]), cli = findProgram("vercel");
    if (!p) throw new Error("Give it a short name.");
    if (!cli) throw new Error("Install the Vercel CLI first.");
    mkdirSync(this.place(p), { recursive: true });
    this.saved.profiles.push(p); this.save();
    return { file: cli.file, args: [...cli.before, "login", "--global-config", this.place(p)] };
  }
  get(id: string) { return this.all().find((p) => p.id === id) ?? null; }
  /** Forgets a profile. The sign-in folder of the CLI is returned, so that the caller can move it to the bin. */
  remove(id: string): string | null {
    const p = this.saved.profiles.find((x) => x.id === id);
    if (!p) return null;
    this.saved.profiles = this.saved.profiles.filter((x) => x !== p); delete this.saved.tokens[id]; delete this.accounts[id];
    for (const x of Object.values(this.saved.picked)) for (const s of SERVICES) if (x[s] === id) delete x[s];
    this.save();
    return p.kind === "folder" ? this.place(p) : null;
  }
  pick(folder: string, service: Service, id: string | null) {
    const x = this.saved.picked[key(folder)] ??= {};
    if (id === null) delete x[service]; else { if (this.get(id)?.service !== service) throw new Error("That account is not there any more."); x[service] = id; }
    this.save();
  }

  /** What a terminal of this project gets, so that every tool in it uses the right account. Nothing on the computer is switched. */
  async envFor(folder: string): Promise<{ env: Record<string, string>; words: string[] }> {
    if (!this.at) await this.check();
    const env: Record<string, string> = {}, words: string[] = [], NAME: Record<Service, string> = { github: "GitHub", vercel: "Vercel", cloudflare: "Cloudflare", supabase: "Supabase", hostinger: "Hostinger" };
    for (const [service, c] of Object.entries(this.uses(folder).picks)) {
      if (!c?.profile) continue;
      Object.assign(env, accountEnv(c.profile, this.place(c.profile), await this.token(c.profile)));
      words.push(`${NAME[service as Service]}: ${this.accounts[c.profile.id]?.who || c.profile.name}`);
    }
    const cli = env.XRAY_VERCEL_DIR ? findProgram("vercel") : null;
    if (cli) { // the Vercel CLI takes its folder only as an option, so a small command of the same name adds it
      const bin = join(this.dir, "connectors", "bin"), start = [cli.file, ...cli.before].map((x) => `"${x}"`).join(" ");
      mkdirSync(bin, { recursive: true });
      if (process.platform === "win32") writeFileSync(join(bin, "vercel.cmd"), `@${start} --global-config "%XRAY_VERCEL_DIR%" %*\r\n`);
      writeFileSync(join(bin, "vercel"), `#!/bin/sh\nexec ${start.replace(/\\/g, "/")} --global-config "$XRAY_VERCEL_DIR" "$@"\n`, { mode: 0o755 });
      env.PATH = bin + delimiter + (process.env.PATH ?? "");
    }
    return { env, words };
  }
}
