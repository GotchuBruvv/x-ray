import { describe, expect, it } from "vitest";
import { emptyState, type GEdge, type GNode } from "@xray/graph";
import type { BuildPlan, Item } from "@xray/engine";
import { whoWorks } from "../apps/desktop/src/lib/working";

const plan = { lead: { agent: "claude-code", model: "" }, workers: [{ agent: "codex", model: "gpt-6.1-terra", job: "any" }, { agent: "codex", model: "gpt-6-luna", job: "any" }, { agent: "antigravity", model: "", job: "any" }] } as unknown as BuildPlan;
const task = (id: string, state: Item["state"], who: string): Item => ({ id, text: `Task ${id}`, state, who, note: "" });
const agent = (id: string, provider: string, meta = {}): GNode => ({ id, type: "agent", label: provider, provider, firstAt: 1, lastAt: 50, count: 1, status: "running", meta }) as GNode;
const wrote = (from: string, path: string, lastAt: number, extra: Partial<GEdge> = {}): GEdge => ({ id: `${from}|WRITES|${path}`, from, to: `file:${path}`, verb: "WRITES", count: 1, firstAt: lastAt, lastAt, lastStatus: "ok", confidence: "exact", classification: "provider-reported", evidence: [], ...extra }) as GEdge;
function graph(nodes: GNode[], edges: GEdge[]) {
  const s = emptyState();
  for (const n of nodes) s.nodes.set(n.id, n);
  for (const e of edges) { s.edges.set(e.id, e); s.nodes.set(e.to, { id: e.to, type: "file", label: e.to.split(/[\\/]/).at(-1)!, provider: null, firstAt: 1, lastAt: e.lastAt, count: 1, meta: {} } as GNode); }
  return s;
}

describe("who works on a build", () => {
  it("gives each AI its tasks, however the lead wrote its name", () => {
    const rows = whoWorks(plan, [task("1", "doing", "Codex"), task("2", "done", "Codex (gpt-6-luna)"), task("3", "doing", "Claude Code + Antigravity"), task("4", "todo", "Codexter")], null, "C:/p", 0);
    expect(rows.map((r) => [r.agent, r.lead, r.doing.map((t) => t.id).join(), `${r.done}/${r.total}`])).toEqual([["claude-code", true, "3", "0/1"], ["codex", false, "1", "1/2"], ["antigravity", false, "3", "0/1"]]);
    expect(rows[1]!.models).toEqual(["gpt-6.1-terra", "gpt-6-luna"]);
  });
  it("tells two profiles of one app apart", () => {
    const two = { lead: { agent: "claude-code", model: "" }, workers: [{ agent: "claude-code", model: "opus", profile: "claude2", job: "any" }, { agent: "codex", model: "", job: "any" }] } as unknown as BuildPlan;
    const rows = whoWorks(two, [task("1", "done", "Claude Code"), task("2", "doing", "Claude Code claude2 (opus)"), task("3", "todo", "Claude Code claude2 + Codex"), task("4", "todo", "Claude Code (usual model)")], graph([agent("a", "claude-code")], [wrote("a", "C:/p/a.ts", 20)]), "C:/p", 0);
    expect(rows.map((r) => [r.agent, r.profile, `${r.done}/${r.total}`])).toEqual([["claude-code", undefined, "1/2"], ["claude-code", "claude2", "0/2"], ["codex", undefined, "0/1"]]);
    expect(rows.map((r) => r.files)).toEqual([0, 0, 0]); // both have work, and the session does not say whose it is
    expect(whoWorks({ ...two, workers: two.workers.slice(1) }, [], graph([agent("a", "claude-code")], [wrote("a", "C:/p/a.ts", 20)]), "C:/p", 0)[0]!.files).toBe(1);
  });
  it("shows what changed last, also in a worktree beside the folder, and the tool in use", () => {
    const s = graph([agent("a", "codex", { current_tool: "Bash" })], [wrote("a", "c:\\P\\one.ts", 20, { linesAdded: 4, linesRemoved: 1 }), wrote("a", "C:/p-work/two.ts", 30), wrote("a", "C:/p/old.ts", 5)]);
    const codex = whoWorks(plan, [], s, "C:\\p\\", 10)[1]!;
    expect(codex.changes.map((c) => [c.name, c.added, c.removed])).toEqual([["two.ts", undefined, undefined], ["one.ts", 4, 1]]);
    expect([codex.tool, codex.files]).toEqual(["Bash", 2]);
  });
  it("counts only what belongs to this build", () => {
    const s = graph([agent("old", "codex", { current_tool: "Bash" }), { ...agent("new", "codex"), lastAt: 90 }], [wrote("old", "C:/p/a.ts", 20, { linesAdded: 100, firstAt: 5 }), wrote("new", "C:/p/b.ts", 30, { firstAt: 20, linesAdded: 2 }), wrote("new", "C:/Users/me/.claude/plans/x.md", 40), wrote("new", "C:/p/.xray/progress.json", 41), wrote("new", "C:/Users/me/AppData/Local/Temp/y.txt", 42)]);
    const codex = whoWorks(plan, [], s, "C:/p", 10)[1]!;
    expect(codex.changes.map((c) => [c.name, c.added])).toEqual([["b.ts", 2], ["a.ts", undefined]]);
    expect(codex.tool).toBe(""); // the newer session uses none, and the old one broke off
  });
  it("leaves out the same AI at work in another project", () => {
    const s = graph([agent("a", "codex", { current_tool: "Edit" })], [wrote("a", "C:/project-two/x.ts", 30)]);
    expect(whoWorks(plan, [], s, "C:/p", 10)[1]).toMatchObject({ changes: [], tool: "", files: 0 });
  });
});
