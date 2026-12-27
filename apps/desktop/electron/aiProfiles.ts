import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { findProfiles, hasProfiles, hiddenKey, isProfile, seatOf, type AiProfile, type ProfileApp } from "@xray/engine";
import { APPS } from "./aiApps.ts";
import { findProgram, profileEnv, profileState } from "./terminals.ts";

export interface ProfileRow extends AiProfile { /** null: it does not say */ signedIn: boolean | null; plan: string }
interface Saved { added: AiProfile[]; hidden: string[] }

/** The second sign-ins of the AI apps on this computer. The sign-ins stay with the apps: only names and folders are kept here. */
export class AiProfiles {
  private saved: Saved = { added: [], hidden: [] };
  private found: AiProfile[] = [];
  private states = new Map<string, { at: number; signedIn: boolean | null; plan: string }>();
  private looking: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval>;
  private file: string;

  constructor(dir: string, private changed: (list: AiProfile[]) => void, private home = homedir(), private path = () => process.env.PATH ?? "") {
    this.file = join(dir, "ai-profiles.json");
    try {
      const o = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved>, text = (x: unknown): x is string => typeof x === "string" && x.length < 1000;
      this.saved = { added: (Array.isArray(o.added) ? o.added : []).filter((p) => p && hasProfiles(p.agent) && isProfile(p.name) && text(p.folder)).slice(0, 36).map(({ agent, name, folder }) => ({ agent, name, folder })), hidden: (Array.isArray(o.hidden) ? o.hidden : []).filter(text).slice(0, 100) };
    } catch { /* none yet */ }
    void this.look();
    this.timer = setInterval(() => void this.look(), 5 * 60_000);
    this.timer.unref();
  }
  stop() { clearInterval(this.timer); }
  list(): AiProfile[] { return this.found; }
  /** Looks again which ones there are. Nothing is started for it. */
  look(): Promise<void> {
    return this.looking ??= findProfiles({ home: this.home, path: this.path(), env: process.env }, this.saved.added, this.saved.hidden).then((list) => {
      if (JSON.stringify(list) === JSON.stringify(this.found)) return;
      this.found = list; this.changed(list);
    }).catch(() => { /* the last list stays */ }).finally(() => { this.looking = null; });
  }
  private async again() { await this.looking; await this.look(); }
  /** With whether each one is signed in, which its own app says. */
  async rows(fresh = false): Promise<ProfileRow[]> {
    if (fresh) await this.again(); else await this.looking;
    return Promise.all(this.found.map(async (p) => {
      const old = this.states.get(p.folder), s = !fresh && old && Date.now() - old.at < 60_000 ? old : { at: Date.now(), ...await profileState(p) };
      this.states.set(p.folder, s);
      return { ...p, signedIn: s.signedIn, plan: s.plan };
    }));
  }
  get(agent: unknown, name: unknown): AiProfile {
    const p = this.found.find((x) => x.agent === agent && x.name === name);
    if (!p) throw new Error("That profile is not there any more.");
    return p;
  }
  private keep(next: Saved) {
    const temp = `${this.file}.${randomBytes(4).toString("hex")}`;
    writeFileSync(temp, JSON.stringify(next, null, 2), { mode: 0o600 }); renameSync(temp, this.file); this.saved = next;
  }
  /** Makes a folder for one more sign-in. The person then signs in there with the app itself. */
  async add(agent: unknown, name: unknown): Promise<AiProfile> {
    if (typeof agent !== "string" || !hasProfiles(agent) || !APPS.some((a) => a.id === agent && findProgram(a.program))) throw new Error("Choose an AI app that is installed.");
    if (typeof name !== "string" || !isProfile(name)) throw new Error("Give it a short name with letters, numbers, - or _, such as work.");
    await this.again();
    if (this.found.some((p) => p.agent === agent && p.name.toLowerCase() === name.toLowerCase())) throw new Error("There is a profile with that name already.");
    const program = APPS.find((a) => a.id === agent)!.program, folder = join(this.home, `.${program}-${name.toLowerCase()}`);
    if (this.found.some((p) => p.agent === agent && p.folder.toLowerCase() === folder.toLowerCase())) throw new Error("There is a profile in that folder already.");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const p: AiProfile = { agent: agent as ProfileApp, name, folder }, off = await hiddenKey(p);
    this.keep({ added: [...this.saved.added.filter((x) => seatOf({ agent: x.agent, profile: x.name }) !== seatOf({ agent, profile: name })), p], hidden: this.saved.hidden.filter((h) => h !== off) });
    await this.again();
    return this.get(agent, name);
  }
  /** Takes it off the list. The folder and the sign-in in it stay as they are. */
  async forget(agent: unknown, name: unknown) {
    const p = this.get(agent, name), off = await hiddenKey(p);
    this.keep({ added: this.saved.added.filter((x) => x.agent !== p.agent || same(x.folder) !== same(p.folder)), hidden: [...new Set([...this.saved.hidden, off])].slice(-100) });
    await this.again();
  }
  /** Shows those again that were taken off the list. */
  async all() { this.keep({ ...this.saved, hidden: [] }); await this.again(); }
  get hidden() { return this.saved.hidden.length; }
  /** What a terminal has to run so that the person can sign in to it. */
  signIn(agent: unknown, name: unknown) {
    const p = this.get(agent, name), app = APPS.find((a) => a.id === p.agent)!, program = findProgram(app.program);
    if (!program) throw new Error(`Install ${app.name} first.`);
    this.states.delete(p.folder);
    return { title: `Sign in to ${app.name} ${p.name}`, file: program.file, args: [...program.before, ...app.signIn], env: profileEnv(p) as Record<string, string> };
  }
}
const same = (f: string) => { try { return realpathSync.native(f).toLowerCase(); } catch { return f.toLowerCase(); } };
