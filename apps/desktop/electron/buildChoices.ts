import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { checkPlan, mainFolder, type BuildPlan } from "@xray/engine";
import { sameKey } from "./manager.ts";

/** What the person chose the last time they started a build in a project, and what they agreed to for good. It lies in X-RAY's own
 *  folder and never in the project: a file somebody else wrote there must not decide how freely an AI may work. */
export interface Rights { edits: boolean; auto: boolean; outside: boolean; full: boolean; earlier: boolean; apps: string[] }
export type Choices = Omit<BuildPlan, "folder" | "goal" | "goals" | "tasks" | "owners" | "sessions" | "resume" | "fullPermissions">;
interface Kept { plan?: Choices; agreed?: Rights }

export const rightsOf = (p: BuildPlan, earlier = p.sessions.length > 0): Rights => ({ edits: p.freedom === "edits", auto: !!p.auto, outside: !!p.outside, full: !!p.fullPermissions, earlier, apps: [...new Set([p.lead.agent, ...p.workers.map((w) => w.agent)])] });
/** Nothing is asked for that was not allowed before. */
export const within = (want: Rights, agreed: Rights | undefined): boolean => !!agreed && (["edits", "auto", "outside", "full", "earlier"] as const).every((k) => !want[k] || agreed[k]) && want.apps.every((a) => agreed.apps.includes(a));

export class BuildChoices {
  private kept: Record<string, Kept> = {};
  constructor(private dir: string) {
    try {
      const o = JSON.parse(readFileSync(this.file(), "utf8")) as Record<string, any>, flag = (v: unknown) => v === true;
      for (const [k, x] of Object.entries(o)) {
        const one: Kept = {};
        try { one.plan = this.only(checkPlan({ ...x.plan, folder: k, goal: "x", goals: [], tasks: [], sessions: [], owners: undefined })); } catch { /* from another version */ }
        if (x?.agreed && Array.isArray(x.agreed.apps)) one.agreed = { edits: flag(x.agreed.edits), auto: flag(x.agreed.auto), outside: flag(x.agreed.outside), full: flag(x.agreed.full), earlier: flag(x.agreed.earlier), apps: x.agreed.apps.filter((a: unknown) => typeof a === "string") };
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
  /** A worktree of a project goes by what was chosen for the project, until it has choices of its own. */
  private of(folder: string): Kept | undefined { const main = mainFolder(folder); return this.kept[sameKey(folder)] ?? (main ? this.kept[sameKey(main)] : undefined); }
  get(folder: string): { plan: Choices | null; agreed: boolean } { const k = this.of(folder); return { plan: k?.plan ?? null, agreed: !!k?.agreed }; }
  allows(plan: BuildPlan, earlier?: boolean): boolean { return within(rightsOf(plan, earlier), this.of(plan.folder)?.agreed); }
  /** `always`: the person ticked that it need not ask again. What was agreed before stays. */
  keep(plan: BuildPlan, always: boolean, earlier?: boolean) {
    const old = this.of(plan.folder)?.agreed, now = rightsOf(plan, earlier);
    const agreed = !always ? old : !old ? now : { edits: old.edits || now.edits, auto: old.auto || now.auto, outside: old.outside || now.outside, full: old.full || now.full, earlier: old.earlier || now.earlier, apps: [...new Set([...old.apps, ...now.apps])] };
    this.kept[sameKey(plan.folder)] = { plan: this.only(plan), ...(agreed ? { agreed } : {}) };
    try { this.save(); } catch { /* it asks again next time */ }
  }
  /** From now on it asks again. */
  askAgain(folder: string) { const plan = this.of(folder)?.plan; this.kept[sameKey(folder)] = plan ? { plan } : {}; this.save(); }
}
