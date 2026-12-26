import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { checkPlan, mainFolder, type BuildPlan } from "@xray/engine";
import { sameKey } from "./manager.ts";

/** What the person chose the last time they started a build in a project, and what they agreed to for good. It lies in X-RAY's own
 *  folder and never in the project: a file somebody else wrote there must not decide how freely an AI may work. */
export interface Rights { edits: boolean; auto: boolean; outside: boolean; full: boolean; earlier: boolean; /** ordinary questions are answered with yes */ yes: boolean; browser: boolean; /** the project may go to another machine of the person */ machine: boolean; apps: string[] }
export type Choices = Omit<BuildPlan, "folder" | "goal" | "goals" | "tasks" | "owners" | "sessions" | "resume" | "fullPermissions">;
interface Kept { plan?: Choices; /** each as it was agreed to: two of them never add up to something that nobody saw */ agreed?: Rights[] }

export const rightsOf = (p: BuildPlan, earlier = p.sessions.length > 0): Rights => ({ edits: p.freedom === "edits", auto: !!p.auto, outside: !!p.outside, full: !!p.fullPermissions, earlier, yes: !!p.yesMode, browser: !!p.browser, machine: !!p.machine && p.machine !== "here", apps: [...new Set([p.lead.agent, ...p.workers.map((w) => w.agent)])] });
/** Nothing is asked for that was not allowed before. */
export const within = (want: Rights, agreed: Rights | undefined): boolean => !!agreed && (["edits", "auto", "outside", "full", "earlier", "yes", "browser", "machine"] as const).every((k) => !want[k] || agreed[k]) && want.apps.every((a) => agreed.apps.includes(a));

export class BuildChoices {
  private kept: Record<string, Kept> = {};
  constructor(private dir: string) {
    try {
      const o = JSON.parse(readFileSync(this.file(), "utf8")) as Record<string, any>, flag = (v: unknown) => v === true;
      for (const [k, x] of Object.entries(o)) {
        const one: Kept = {};
        try { one.plan = this.only(checkPlan({ ...x.plan, folder: k, goal: "x", goals: [], tasks: [], sessions: [], owners: undefined })); } catch { /* from another version */ }
        const agreed = (Array.isArray(x?.agreed) ? x.agreed : []).filter((a: any) => Array.isArray(a?.apps)).map((a: any): Rights => ({ edits: flag(a.edits), auto: flag(a.auto), outside: flag(a.outside), full: flag(a.full), earlier: flag(a.earlier), yes: flag(a.yes), browser: flag(a.browser), machine: flag(a.machine), apps: a.apps.filter((b: unknown) => typeof b === "string") }));
        if (agreed.length) one.agreed = agreed;
        this.kept[k] = one;
      }
    } catch { /* nothing kept yet */ }
  }
  private file() { return join(this.dir, "build-choices.json"); }
  private only({ folder: _f, goal: _g, goals: _l, tasks: _t, owners: _o, sessions: _s, resume: _r, fullPermissions: _p, ...rest }: BuildPlan): Choices { return rest; }
  private save() {
    mkdirSync(this.dir, { recursive: true });
    const next = join(this.dir, `.${randomBytes(6).toString("hex")}`);
    writeFileSync(next, JSON.stringify(this.kept, null, 2), { mode: 0o600 }); renameSync(next, this.file());
  }
  /** A worktree is a part of its project: both have the same choices. Nothing stays under the worktree's own name, where another folder may lie later. */
  private name(folder: string): string {
    const main = mainFolder(folder); if (main) return sameKey(main);
    try { return sameKey(realpathSync.native(folder)); } catch { return sameKey(folder); } // Git only knows the real place, also when the project was opened by a link
  }
  private of(folder: string): Kept | undefined { return this.kept[this.name(folder)]; }
  get(folder: string): { plan: Choices | null; agreed: boolean } { const k = this.of(folder); return { plan: k?.plan ?? null, agreed: !!k?.agreed?.length }; }
  allows(plan: BuildPlan, earlier?: boolean): boolean { const want = rightsOf(plan, earlier); return !!this.of(plan.folder)?.agreed?.some((a) => within(want, a)); }
  /** `always`: the person ticked that it need not ask again. What was agreed before stays. */
  keep(plan: BuildPlan, always: boolean, earlier?: boolean) {
    const old = this.of(plan.folder)?.agreed ?? [], now = rightsOf(plan, earlier);
    const agreed = !always || old.some((a) => within(now, a)) ? old : [...old.filter((a) => !within(a, now)), now].slice(-12);
    this.kept[this.name(plan.folder)] = { plan: this.only(plan), ...(agreed.length ? { agreed } : {}) };
    try { this.save(); } catch { /* it asks again next time */ }
  }
  /** From now on it asks again. */
  askAgain(folder: string) { const plan = this.of(folder)?.plan; this.kept[this.name(folder)] = plan ? { plan } : {}; this.save(); }
}
