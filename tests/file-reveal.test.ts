import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyState, type GNode } from "@xray/graph";
import { revealTarget } from "../apps/desktop/electron/fileReveal";
import { nodePath } from "../apps/desktop/src/components/FileActions";

let top = "", root = "";
beforeAll(() => {
  top = realpathSync.native(mkdtempSync(join(tmpdir(), "xray-reveal-")));
  root = join(top, "project");
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(top, "private"));
  mkdirSync(join(top, "project-two"));
  writeFileSync(join(root, "src", "a.ts"), "");
  writeFileSync(join(top, "private", "secret.txt"), "");
  symlinkSync(join(top, "private"), join(root, "link"), "junction");
});
afterAll(() => rmSync(top, { recursive: true, force: true }));

describe("show in Explorer", () => {
  it("points at a recorded file inside a watched folder, whichever slashes it was recorded with", () => {
    const file = join(root, "src", "a.ts");
    expect(revealTarget(file, [root])).toEqual({ path: file, exact: true });
    expect(revealTarget(file.replace(/\\/g, "/"), [join(top, "missing"), root])).toEqual({ path: file, exact: true });
  });

  it("falls back to the closest folder that is left when the file is gone", () => {
    expect(revealTarget(join(root, "src", "old", "b.ts"), [root])).toEqual({ path: join(root, "src"), exact: false });
  });

  it("refuses anything outside the watched folders", () => {
    expect(revealTarget(join(top, "private", "secret.txt"), [root])).toBeNull();
    expect(revealTarget(join(root, "..", "private", "secret.txt"), [root])).toBeNull();
    expect(revealTarget(join(top, "project-two"), [root])).toBeNull();
    expect(revealTarget(join(root, "link", "secret.txt"), [root])).toBeNull(); // a link that leads out
    expect(revealTarget(join(root, "src", "a.ts"), [])).toBeNull();
  });

  it("refuses input that is not a full path", () => {
    for (const bad of ["src/a.ts", "", "a\0b", 5, null, undefined, {}]) expect(revealTarget(bad, [root])).toBeNull();
  });
});

describe("path of a node on the map", () => {
  const state = emptyState();
  const id = "file:C:/work/app/src/a.ts";
  state.nodes.set(id, { id, type: "file", label: "a.ts", sublabel: "src" } as GNode);

  it("finds files and folded folders", () => {
    expect(nodePath(state, id)).toBe("C:/work/app/src/a.ts");
    expect(nodePath(state, "dir:src")).toBe("C:/work/app/src");
  });

  it("has nothing to open for imports, hidden sensitive files and other things", () => {
    for (const other of ["file:import:plan.md", "file:sensitive:ab12", "host:example.com", "dir:nowhere"]) expect(nodePath(state, other)).toBeNull();
  });
});
