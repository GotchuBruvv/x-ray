import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PROVIDERS } from "@xray/schema";
import { reduce } from "@xray/graph";
import { generateFixture } from "@xray/engine";
import { fileIcon, nodeIcon, programIcon, toolIcon } from "../apps/desktop/src/lib/iconKey";

const has = (key: string) => existsSync(join(import.meta.dirname, "../apps/desktop/src/icons", key + ".svg"));

describe("icons", () => {
  it("has a bundled logo for every provider", () => {
    for (const p of PROVIDERS) if (p !== "unknown") expect(has(`brand/${p}`), p).toBe(true);
  });
  it("identifies programs, including collapsed groups", () => {
    expect(programIcon("node.exe ×19")).toBe("program/nodejs");
    expect(programIcon("claude.exe")).toBe("brand/claude-code");
    expect(programIcon("conhost.exe")).toBe("win/conhost.exe");
  });
  it("identifies files and tools, and never resolves inherited object keys", () => {
    expect(fileIcon("math.js.tmp.24120.13472006d156")).toBe("program/javascript");
    expect(fileIcon("api.test.ts")).toBe("program/test-ts");
    expect(fileIcon("x.constructor")).toBe("program/file");
    expect(toolIcon("constructor")).toBe("glyph/wrench");
    expect(toolIcon("Bash")).toBe("program/console");
  });
  it("every icon used by the demo exists", () => {
    for (const n of reduce(generateFixture()).nodes.values()) {
      const key = nodeIcon(n);
      if (key && !key.startsWith("win/")) expect(has(key), key).toBe(true);
    }
    for (const f of ["a.ts", "a.tsx", "a.js", "a.jsx", "a.json", "a.md", "a.css", "a.html", "a.yml", "a.toml", "a.sql", "a.py", "a.rs", "a.go", "a.cs", "a.java", "a.c", "a.cpp", "a.svg", "a.png", "a.ps1", "a.sh", "Dockerfile", ".gitignore", "vite.config.ts", "a.spec.js", "pnpm-lock.yaml", "package.json", "zzz"]) expect(has(fileIcon(f)), f).toBe(true);
  });
});

describe("host labels", () => {
  it("never repeats a port that is already in the address", async () => {
    const { makeEvent } = await import("@xray/schema");
    const host = (display: string) => {
      const s = reduce([makeEvent({ kind: "network.connect", source: "test", source_event_id: display, actor: { provider: "codex", session_id: "s" }, resource: { type: "host", id: display, display }, links: { remote_port: 443 }, evidence: { classification: "os-observed", confidence: "exact", reason: "t" } })]);
      const n = [...s.nodes.values()].find((x) => x.type === "host")!;
      return n.label + (n.sublabel ?? "");
    };
    expect(host("1.2.3.4:443")).toBe("1.2.3.4:443");
    expect(host("127.0.0.1:443 (loopback)")).toBe("127.0.0.1:443 (loopback)");
    expect(host("example.com")).toBe("example.com:443");
  });
});
