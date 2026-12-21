import { SCHEMA_VERSION, type XEvent, type EventKind, type Provider } from "@xray/schema";

/**
 * Deterministic SYNTHETIC demo trace. Every event is classification "fixture" and must be displayed as Demo.
 * Ground truth: 3 concurrent agents, 2 projects, a shared-file write overlap, a loopback connection,
 * a failing then passing test, one unattributed event, one capture gap, one unknown model.
 */
export function generateFixture(opts: { start?: string; seed?: number } = {}): XEvent[] {
  const start = Date.parse(opts.start ?? "2026-12-21T01:00:00.000Z");
  let seed = opts.seed ?? 42;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const out: XEvent[] = [];
  let n = 0;
  const ev = (
    at: number, kind: EventKind, provider: Provider | null, session: string | null, model: string | null,
    project: string | null, resource: XEvent["resource"], op: Partial<XEvent["operation"]> = {}, extra: { pk?: string; links?: XEvent["links"]; confidence?: XEvent["evidence"]["confidence"]; reason?: string } = {},
  ) => {
    n++;
    const iso = new Date(start + Math.round(at)).toISOString();
    out.push({
      schema_version: SCHEMA_VERSION,
      event_id: `evt_fixture_${String(n).padStart(4, "0")}`,
      source_event_id: `fixture:${n}`,
      captured_at: new Date(start + Math.round(at) + 20).toISOString(),
      occurred_at: iso,
      source: "fixture",
      source_version: "1",
      device_id: "demo-device",
      kind,
      actor: { provider, session_id: session, agent_id: null, process_key: extra.pk ?? null, model },
      project_id: project,
      resource,
      operation: { status: "observed", ...op },
      evidence: { classification: "fixture", confidence: extra.confidence ?? "exact", reason: extra.reason ?? "synthetic demo event (not real telemetry)" },
      privacy: { redacted: true, content_retained: false },
      links: extra.links,
    });
  };
  const file = (p: string): XEvent["resource"] => ({ type: "file", id: `demo:${p}`, display: p });
  const tool = (name: string): XEvent["resource"] => ({ type: "tool", id: name, display: name });

  const agents = [
    { provider: "claude-code" as Provider, session: "c1a7e2f0-demo", model: "claude-opus-5-5", project: "acme-web", pk: "demo-device:4242:1000" },
    { provider: "codex" as Provider, session: "0d3x-5e55-demo", model: "gpt-6.3", project: "acme-web", pk: "demo-device:5151:1200" },
    { provider: "antigravity" as Provider, session: "a9-grav-demo", model: null, project: "acme-api", pk: "demo-device:6262:1400" }, // unknown model
  ];
  const webFiles = ["src/app/page.tsx", "src/app/layout.tsx", "src/components/Header.tsx", "src/components/Graph.tsx", "src/lib/api.ts", "src/lib/auth.ts", "src/styles/tokens.css", "package.json", "README.md", "src/components/Button.tsx", "src/components/Card.tsx", "src/components/Modal.tsx", "src/components/Table.tsx", "src/components/Toast.tsx", "src/components/Tabs.tsx", "src/hooks/useLive.ts", "tests/graph.test.ts", "tests/api.test.ts"];
  const apiFiles = ["server/index.ts", "server/routes/users.ts", "server/routes/events.ts", "server/db/schema.sql", "server/db/migrate.ts", "server/middleware/rate.ts", "tests/routes.test.ts", "docs/api.md"];

  agents.forEach((a, i) => {
    const t0 = i * 4000;
    ev(t0, "session.start", a.provider, a.session, a.model, a.project, { type: "session", id: a.session, display: a.project }, { status: "reported" });
    ev(t0 + 50, "process.start", a.provider, a.session, a.model, a.project, { type: "process", id: a.pk, display: a.provider === "claude-code" ? "claude.exe" : a.provider === "codex" ? "codex.exe" : "agy.exe" }, {}, { pk: a.pk, links: { pid: Number(a.pk.split(":")[1]), image: a.provider === "claude-code" ? "claude.exe" : a.provider === "codex" ? "codex.exe" : "agy.exe" } });
    ev(t0 + 900, "plan.reported", a.provider, a.session, a.model, a.project, { type: "artifact", id: "plan", display: "Plan" }, { status: "reported", detail: ["1. Read layout + graph component  2. Refactor Graph.tsx  3. Run tests", "1. Add auth helpers  2. Update Header  3. Run tests", "1. Add events route  2. Migrate schema  3. Document API"][i] });
  });

  // Claude: reads broadly, edits Graph.tsx, runs tests (fail then pass)
  const c = agents[0], x = agents[1], g = agents[2];
  let t = 2000;
  for (const f of webFiles.slice(0, 14)) { t += 600 + rnd() * 900; ev(t, "file.read", c.provider, c.session, c.model, c.project, file(f), { bytes: Math.round(800 + rnd() * 6000) }); }
  ev((t += 1500), "tool.start", c.provider, c.session, c.model, c.project, tool("Edit"), { status: "reported", detail: "Edit src/components/Graph.tsx" }, { links: { tool_use_id: "toolu_demo_1" } });
  ev((t += 2200), "file.write", c.provider, c.session, c.model, c.project, file("src/components/Graph.tsx"), { bytes: 4210, lines_added: 48, lines_removed: 17 });
  ev((t += 100), "tool.end", c.provider, c.session, c.model, c.project, tool("Edit"), { status: "ok", duration_ms: 2300 }, { links: { tool_use_id: "toolu_demo_1" } });
  const testPk1 = "demo-device:7001:90000";
  ev((t += 1200), "tool.start", c.provider, c.session, c.model, c.project, tool("Bash"), { status: "reported", detail: "npm test" });
  ev((t += 200), "process.start", c.provider, c.session, c.model, c.project, { type: "process", id: testPk1, display: "node.exe" }, { detail: "npm test" }, { pk: testPk1, confidence: "probable", reason: "child of claude.exe (synthetic)", links: { pid: 7001, ppid: 4242, image: "node.exe", parent_process_key: c.pk } });
  ev((t += 400), "file.read", null, null, null, c.project, file("tests/graph.test.ts"), {}, { pk: testPk1 });
  ev((t += 5400), "process.exit", c.provider, c.session, c.model, c.project, { type: "process", id: testPk1, display: "node.exe" }, { exit_code: 1, status: "error" }, { pk: testPk1 });
  ev((t += 50), "tool.error", c.provider, c.session, c.model, c.project, tool("Bash"), { status: "error", exit_code: 1, detail: "1 failing: graph.test.ts > layout is deterministic", duration_ms: 5850 });

  // Codex concurrently: auth + Header, and ALSO writes Graph.tsx (overlap with Claude)
  let u = 3000;
  for (const f of ["src/lib/auth.ts", "src/lib/api.ts", "src/components/Header.tsx", "src/components/Graph.tsx", "package.json"]) { u += 900 + rnd() * 1200; ev(u, "file.read", x.provider, x.session, x.model, x.project, file(f), { bytes: Math.round(500 + rnd() * 4000) }); }
  ev((u += 1600), "tool.start", x.provider, x.session, x.model, x.project, tool("apply_patch"), { status: "reported", detail: "apply_patch src/lib/auth.ts" });
  ev((u += 1800), "file.write", x.provider, x.session, x.model, x.project, file("src/lib/auth.ts"), { bytes: 2210, lines_added: 31, lines_removed: 4 });
  ev((u += 60), "tool.end", x.provider, x.session, x.model, x.project, tool("apply_patch"), { status: "ok" });
  const npmPk = "demo-device:7310:31000";
  ev((u += 700), "process.start", x.provider, x.session, x.model, x.project, { type: "process", id: npmPk, display: "npm.cmd" }, { detail: "npm view jose version" }, { pk: npmPk, confidence: "probable", reason: "child of codex.exe (synthetic)", links: { pid: 7310, ppid: 5151, image: "npm.cmd" } });
  ev((u += 600), "network.connect", null, null, null, x.project, { type: "host", id: "registry.npmjs.org", display: "registry.npmjs.org" }, { bytes: 18_400 }, { pk: npmPk, links: { remote_addr: "104.16.0.35", remote_port: 443 } });
  ev((u += 1500), "process.exit", x.provider, x.session, x.model, x.project, { type: "process", id: npmPk, display: "npm.cmd" }, { exit_code: 0, status: "ok" }, { pk: npmPk });
  ev((u = Math.max(u, t - 3000)), "file.write", x.provider, x.session, x.model, x.project, file("src/components/Graph.tsx"), { bytes: 4380, lines_added: 6, lines_removed: 2 });
  ev((u += 1800), "file.write", x.provider, x.session, x.model, x.project, file("src/components/Header.tsx"), { bytes: 1888, lines_added: 12, lines_removed: 3 });
  ev((u += 400), "search.reported", x.provider, x.session, x.model, x.project, { type: "none", id: "q1", display: "jose jwtVerify clock tolerance" }, { status: "reported" });
  ([["https://github.com/panva/jose/blob/main/docs/jwt/verify/functions/jwtVerify.md", "jwtVerify | jose documentation", "Verifies the JWT format, signature and claims set."], ["https://www.npmjs.com/package/jose", "jose - npm", "JWA, JWS, JWE, JWT, JWK, JWKS for Node.js, browsers and other runtimes."]] as const).forEach(([url, title, about], i) =>
    ev(u + 10 + i, "web.result.reported", x.provider, x.session, x.model, x.project, { type: "host", id: url, display: url }, { status: "reported", detail: about }, { links: { title, query: "q1" } }));
  ev((u += 200), "web.visit.reported", x.provider, x.session, x.model, x.project, { type: "host", id: "https://github.com/panva/jose/blob/main/docs/jwt/verify/functions/jwtVerify.md", display: "https://github.com/panva/jose/blob/main/docs/jwt/verify/functions/jwtVerify.md" }, { status: "reported" }, { links: { title: "jwtVerify | jose documentation", asked: "Which option sets the allowed clock difference?" } });
  ev((u += 300), "usage.reported", x.provider, x.session, x.model, x.project, { type: "none", id: "usage", display: "usage" }, { status: "reported", detail: "input 41,203 tok · output 3,880 tok (reported)" });

  // Antigravity in another project, OS-observed only (probable attribution) + artifact
  let v = 5000;
  for (const f of apiFiles) { v += 700 + rnd() * 1400; ev(v, "file.read", g.provider, g.session, null, g.project, file(f), {}, { confidence: "probable", reason: "file event from agy.exe process tree (synthetic)" }); }
  ev((v += 1400), "file.create", g.provider, g.session, null, g.project, file("server/routes/events.ts"), { bytes: 3120, lines_added: 88, lines_removed: 0 }, { confidence: "probable" });
  ev((v += 2600), "file.write", g.provider, g.session, null, g.project, file("server/db/schema.sql"), { bytes: 990, lines_added: 14, lines_removed: 1 }, { confidence: "probable" });
  const srvPk = "demo-device:8080:52000";
  ev((v += 800), "process.start", g.provider, g.session, null, g.project, { type: "process", id: srvPk, display: "node.exe" }, { detail: "node server/index.ts" }, { pk: srvPk, confidence: "probable", links: { pid: 8080, image: "node.exe" } });
  ev((v += 900), "network.connect", null, null, null, g.project, { type: "host", id: "127.0.0.1:5432", display: "127.0.0.1:5432 (loopback)" }, {}, { pk: srvPk, links: { remote_addr: "127.0.0.1", remote_port: 5432 } });
  ev((v += 1200), "artifact.reported", g.provider, g.session, null, g.project, { type: "artifact", id: "walkthrough", display: "Walkthrough.md" }, { status: "reported" }, { reason: "user-imported artifact (synthetic)" });

  // capture gap
  ev(Math.max(t, u, v) + 800, "capture.gap", null, null, null, null, { type: "none", id: "gap", display: "gap" }, { detail: "collector restarted: 4.2s of OS events not recorded", duration_ms: 4200 }, { confidence: "unknown", reason: "collector restart (synthetic)" });
  // unattributed event: a write with no reliable agent link
  ev(Math.max(t, u, v) + 2000, "file.write", null, null, null, "acme-web", file("src/styles/tokens.css"), { bytes: 640 }, { confidence: "unknown", reason: "file watcher saw a change; no process identity (synthetic)" });

  // Claude fixes the test
  t = Math.max(t, u, v) + 3500;
  ev(t, "file.read", c.provider, c.session, c.model, c.project, file("src/components/Graph.tsx"), {});
  ev((t += 1600), "file.write", c.provider, c.session, c.model, c.project, file("src/components/Graph.tsx"), { bytes: 4460, lines_added: 9, lines_removed: 5 });
  const testPk2 = "demo-device:7002:140000";
  ev((t += 500), "tool.start", c.provider, c.session, c.model, c.project, tool("Bash"), { status: "reported", detail: "npm test" });
  ev((t += 200), "process.start", c.provider, c.session, c.model, c.project, { type: "process", id: testPk2, display: "node.exe" }, { detail: "npm test" }, { pk: testPk2, confidence: "probable", links: { pid: 7002, image: "node.exe" } });
  ev((t += 4800), "process.exit", c.provider, c.session, c.model, c.project, { type: "process", id: testPk2, display: "node.exe" }, { exit_code: 0, status: "ok" }, { pk: testPk2 });
  ev((t += 50), "tool.end", c.provider, c.session, c.model, c.project, tool("Bash"), { status: "ok", exit_code: 0, detail: "18 passed", duration_ms: 5050 });
  ev((t += 400), "git.diff_summary", c.provider, c.session, c.model, c.project, { type: "repo", id: "acme-web", display: "acme-web" }, { status: "observed", lines_added: 106, lines_removed: 31, detail: "4 files changed (uncommitted)" });
  // resource samples
  for (let k = 0; k < 40; k++) {
    for (const a of agents) ev(k * 1000 + 300, "resource.sample", a.provider, a.session, a.model, a.project, { type: "metric", id: a.pk, display: "cpu" }, { cpu_pct: Math.round((5 + rnd() * 30) * 10) / 10, working_set: Math.round(180e6 + rnd() * 120e6) }, { pk: a.pk });
  }
  ev(t + 2000, "session.end", c.provider, c.session, c.model, c.project, { type: "session", id: c.session, display: c.project }, { status: "reported" });
  return out;
}
