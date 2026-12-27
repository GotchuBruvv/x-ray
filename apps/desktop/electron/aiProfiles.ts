import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { findProfiles, MOST_PROFILES, hasProfiles, hiddenKey, isProfile, sameProfile, type AiProfile, type ProfileApp } from "@xray/engine";
import { APPS } from "./aiApps.ts";
import { findProgram, profileEnv, profileState } from "./terminals.ts";

export interface ProfileRow extends AiProfile { /** null: it does not say */ signedIn: boolean | null; plan: string }
interface Saved { added: AiProfile[]; hidden: string[]; /** every folder that ever had a name here, so that no other one gets it */ known: AiProfile[] }

/** The second sign-ins of the AI apps on this computer. The sign-ins stay with the apps: only names and folders are kept here. */
export class AiProfiles {
  private saved: Saved = { added: [], hidden: [], known: [] };
  private found: AiProfile[] = [];
  private told = false;
  private states = new Map<string, { at: number; signedIn: boolean | null; plan: string }>();
  private looking: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval>;
  private file: string;

  constructor(dir: string, private changed: (list: AiProfile[]) => void, private home = homedir(), private path = () => process.env.PATH ?? "") {
    this.file = join(dir, "ai-profiles.json");
    try {
      const o = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved>, text = (x: unknown): x is string => typeof x === "string" && x.length < 1000;
      const list = (x: unknown, most: number): AiProfile[] => (Array.isArray(x) ? x as AiProfile[] : []).filter((p) => p && hasProfiles(p.agent) && isProfile(p.name) && text(p.folder)).slice(-most).map(({ agent, name, folder, real }) => ({ agent, name, folder, ...(text(real) ? { real } : {}) }));
      this.saved = { added: list(o.added, 36), known: list(o.known, 1000), hidden: (Array.isArray(o.hidden) ? o.hidden : []).filter(text).slice(0, 100) };
    } catch { /* none yet */ }
    void this.look();
    this.timer = setInterval(() => void this.look(), 5 * 60_000);
    this.timer.unref();
  }
  stop() { clearInterval(this.timer); }
  list(): AiProfile[] { return this.found; }
  /** Looks again which ones there are. Nothing is started for it. */
  look(): Promise<void> {
    return this.looking ??= findProfiles({ home: this.home, path: this.path(), env: process.env }, this.saved.added, this.saved.hidden, this.saved.known).then((list) => {
      const fresh = list.filter((p) => !this.saved.known.some((k) => sameProfile(k, p)));
      if (fresh.length) this.keep({ ...this.saved, known: [...this.saved.known, ...fresh].slice(-1000) });
      if (this.told && JSON.stringify(list) === JSON.stringify(this.found)) return; // the first list is told also when it is empty
      this.told = true; this.found = list; this.changed(list);
    }).catch(() => { /* the last list stays */ }).finally(() => { this.looking = null; });
  }
  private async again() { await this.looking; await this.look(); }
  /** With whether each one is signed in, which its own app says. */
  async rows(fresh = false): Promise<ProfileRow[]> {
    if (fresh) await this.again(); else await this.looking;
    return Promise.all(this.found.map(async (p) => {
      const id = `${p.agent}|${p.folder}`, old = this.states.get(id), s = !fresh && old && Date.now() - old.at < 60_000 ? old : { at: Date.now(), ...await profileState(p) };
      this.states.set(id, s);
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
  /** One change after the other, so that none works with a list that is already old. */
  private last: Promise<unknown> = Promise.resolve();
  private inTurn<T>(work: () => Promise<T>): Promise<T> { const next = this.last.then(work, work); this.last = next.catch(() => {}); return next; }
  /** Makes a folder for one more sign-in. The person then signs in there with the app itself. */
  add(agent: unknown, name: unknown): Promise<AiProfile> { return this.inTurn(() => this.make(agent, name)); }
  private async make(agent: unknown, name: unknown): Promise<AiProfile> {
    if (typeof agent !== "string" || !hasProfiles(agent) || !APPS.some((a) => a.id === agent && findProgram(a.program))) throw new Error("Choose an AI app that is installed.");
    if (typeof name !== "string" || !isProfile(name)) throw new Error("Give it a short name with letters, numbers, - or _, such as work.");
    await this.again();
    if (this.found.filter((p) => p.agent === agent).length >= MOST_PROFILES) throw new Error("There are twelve profiles of that app already. Take one off the list first.");
    const program = APPS.find((a) => a.id === agent)!.program, folder = join(this.home, `.${program}-${name.toLowerCase()}`);
    if (this.found.some((p) => p.agent === agent && p.folder.toLowerCase() === folder.toLowerCase())) throw new Error("There is a profile in that folder already.");
    if ([...this.found, ...this.saved.known].some((p) => p.agent === agent && p.name.toLowerCase() === name.toLowerCase() && (p.real ?? p.folder).toLowerCase() !== folder.toLowerCase() && p.folder.toLowerCase() !== folder.toLowerCase())) throw new Error("Another profile has or had that name. Choose a different one.");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const p: AiProfile = { agent: agent as ProfileApp, name, folder }, off = await hiddenKey(p);
    const before = this.saved;
    this.keep({ ...before, added: [...before.added.filter((x) => !sameProfile(x, p)), p], hidden: before.hidden.filter((h) => h !== off) });
    await this.again();
    const made = this.found.find((x) => sameProfile(x, p)); // it keeps the name it had before
    if (!made) { this.keep({ ...this.saved, added: before.added, hidden: before.hidden }); throw new Error("That folder is used for the usual sign-in already. Choose a different name."); }
    return made;
  }
  /** Takes it off the list. The folder and the sign-in in it stay as they are. */
  forget(agent: unknown, name: unknown) { return this.inTurn(() => this.hide(agent, name)); }
  private async hide(agent: unknown, name: unknown) {
    const p = this.get(agent, name), off = await hiddenKey(p);
    this.keep({ ...this.saved, added: this.saved.added.filter((x) => x.agent !== p.agent || same(x.folder) !== same(p.folder)), hidden: [...new Set([...this.saved.hidden, off])].slice(-100) });
    await this.again();
  }
  /** Shows those again that were taken off the list. */
  all() { return this.inTurn(async () => { this.keep({ ...this.saved, hidden: [] }); await this.again(); }); }
  get hidden() { return this.saved.hidden.length; }
  /** What a terminal has to run so that the person can sign in to it. */
  signIn(agent: unknown, name: unknown) {
    const p = this.get(agent, name), app = APPS.find((a) => a.id === p.agent)!, program = findProgram(app.program);
    if (!program) throw new Error(`Install ${app.name} first.`);
    this.states.delete(`${p.agent}|${p.folder}`);
    return { title: `Sign in to ${app.name} ${p.name}`, file: program.file, args: [...program.before, ...app.signIn], env: profileEnv(p) as Record<string, string> };
  }
}
const same = (f: string) => { try { return realpathSync.native(f).toLowerCase(); } catch { return f.toLowerCase(); } };
