import { expect, it } from "vitest";
import { emptyState, project, reduce, type GEdge, type GNode } from "@xray/graph";
import { generateFixture } from "@xray/engine";

const node = (id: string, type: GNode["type"], label: string, extra: Partial<GNode> = {}): GNode => ({ id, type, label, sublabel: null, provider: null, firstAt: 1, lastAt: 2, count: 1, meta: {}, ...extra }) as GNode;
const edge = (from: string, verb: string, to: string, extra: Partial<GEdge> = {}): GEdge => ({ id: `${from}|${verb}|${to}`, from, to, verb, count: 1, firstAt: 1, lastAt: 2, lastStatus: "ok", confidence: "exact", classification: "provider-reported", evidence: [], ...extra }) as GEdge;
function state(nodes: GNode[], edges: GEdge[]) { const s = emptyState(); for (const n of nodes) s.nodes.set(n.id, n); for (const e of edges) s.edges.set(e.id, e); return s; }

const s = state([
  node("agent:a", "agent", "Claude Code"),
  node("f1", "file", "one.ts", { sublabel: "src" }), node("f2", "file", "two.ts", { sublabel: "src" }), node("f3", "file", "alone.md", { sublabel: "docs" }),
  node("h1", "host", "1.1.1.1", { meta: { owner: "Google" } }), node("h2", "host", "2.2.2.2", { meta: { owner: "Google" } }),
  node("p1", "process", "git.exe", { status: "running" }), node("p2", "process", "node.exe", { status: "error" }),
], [
  edge("agent:a", "READS", "f1"), edge("agent:a", "WRITES", "f1", { lastStatus: "error", lastAt: 9 }), edge("agent:a", "READS", "f2"), edge("agent:a", "READS", "f3"),
  edge("agent:a", "CONNECTS_TO", "h1"), edge("agent:a", "CONNECTS_TO", "h2", { confidence: "ambiguous" }), edge("agent:a", "SPAWNS", "p1"), edge("agent:a", "SPAWNS", "p2"),
]);

it("draws one node for a folder, an owner and an agent's programs, and one line to each", () => {
  const p = project(s, { simple: true });
  expect(p.nodes.map((n) => n.label).sort()).toEqual(["2 programs", "Claude Code", "Google", "alone.md", "src/"]);
  expect(p.edges).toHaveLength(4);
  const files = p.edges.find((e) => e.to === "many:file:src")!;
  expect([files.verb, files.count, files.lastStatus]).toEqual(["WRITES", 3, "error"]);
  expect(p.edges.find((e) => e.to === "many:host:Google")!.confidence).toBe("ambiguous"); // never surer than its weakest part
  expect(p.nodes.find((n) => n.label === "2 programs")!.status).toBe("running");
});

it("opens a group, and leaves the recorded graph as it was", () => {
  const p = project(s, { simple: true, expanded: new Set(["many:file:src"]) });
  expect(p.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(["one.ts", "two.ts", "Google"]));
  expect(s.edges.get("agent:a|READS|f1")!.count).toBe(1);
  expect(project(s, {}).nodes).toHaveLength(8);
});

it("stays small in a long session", () => {
  const nodes = [node("agent:a", "agent", "Claude Code"), node("agent:b", "agent", "Codex")], edges: GEdge[] = [];
  const add = (n: GNode, verb: string, i: number) => { nodes.push(n); edges.push(edge(i % 2 ? "agent:a" : "agent:b", verb, n.id)); };
  for (let i = 0; i < 300; i++) add(node(`f${i}`, "file", `file${i}.ts`, { sublabel: `src/part${i % 25}` }), i % 3 ? "READS" : "WRITES", i);
  for (let i = 0; i < 120; i++) add(node(`p${i}`, "process", `tool${i % 40}.exe`), "SPAWNS", i);
  for (let i = 0; i < 80; i++) add(node(`h${i}`, "host", `10.0.0.${i}`, { meta: { owner: `Owner ${i % 8}` } }), "CONNECTS_TO", i);
  const long = state(nodes, edges), full = project(long, { maxNodes: 450, collapseThreshold: 16 }), simple = project(long, { simple: true });
  expect(full.nodes.length).toBeGreaterThan(300);
  expect(simple.nodes.length).toBeLessThan(45); // 25 folders, 8 owners, 2 agents, their programs
  expect(simple.edges.length).toBeLessThan(80);
});

it("does not grow the demo", () => {
  const demo = reduce(generateFixture());
  const full = project(demo, { maxNodes: 450, collapseThreshold: 16 }), simple = project(demo, { simple: true });
  expect(simple.nodes.length).toBeLessThan(full.nodes.length);
  expect(simple.edges.length).toBeLessThan(full.edges.length);
});

it("names the real programs and lines of a group that was folded before", () => {
  const ids = ["g1", "g2", "g3", "g4"]; // more than three of one program become one node first
  const many = state([node("agent:a", "agent", "Claude Code"), ...ids.map((id) => node(id, "process", "git.exe")), node("n1", "process", "node.exe")],
    [...ids, "n1"].map((id) => edge("agent:a", "SPAWNS", id)));
  const p = project(many, { simple: true }), group = p.nodes.find((n) => n.id.startsWith("many:process"))!;
  expect([...p.groups!.get(group.id)!].sort()).toEqual([...ids, "n1"]);
  expect(p.edges.map((e) => e.id)).toContain(p.lineOf!.get("agent:a|SPAWNS|g1"));
});
