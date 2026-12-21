import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = fileURLToPath(new URL("../scripts/secret-scan.mjs", import.meta.url));
let cwd: string;
function git(...args: string[]) {
  execFileSync("git", args, { cwd, stdio: "pipe" });
}
function stage(name: string, body: string) {
  writeFileSync(join(cwd, name), body);
  git("add", "-f", "--", name);
}
function scan(...args: string[]) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "xray-scan-"));
  git("init", "-q");
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const value = "B7x2Q9m4R8w5Z1v3";
it("scans index bytes even after the working copy is cleaned", () => {
  const secrets = [
    "-----BEGIN RSA PRIVATE KEY-----", // fake header
    ...["sk-", "sk-ant-", "sk-proj-", "ghp_", "gho_", "github_pat_", "xoxb-", "AIza"].map(p => p + value.repeat(3)),
    "AKIA" + value.toUpperCase(), "eyJ" + value + "." + value + "." + value,
    ...["API_KEY", "AUTH_TOKEN", "DB_SECRET", "PASSWORD"].map(k => k + '="' + value + '"'),
  ];
  stage("with spaces.txt", ["safe", ...secrets].join("\n"));
  writeFileSync(join(cwd, "with spaces.txt"), "clean");
  const { status, output } = scan();
  expect(status).toBe(1);
  secrets.forEach((s, i) => {
    expect(output).toContain("with spaces.txt:" + (i + 2) + " ");
    expect(output).not.toContain(s);
  });
  expect(output).not.toContain(value);
  expect(output).toContain("[REDACTED]");
  expect(scan("--all").status).toBe(0);
});

it("checks tracked working files in all mode and ignores untracked files", () => {
  stage("tracked", 'process_key: agent.processKey,\n"process_key": "demo-device:4242:1000"\nPASSWORD=aaaaaaaaaaaaaaaa');
  writeFileSync(join(cwd, "tracked"), "PASSWORD=" + value);
  writeFileSync(join(cwd, "untracked"), "PASSWORD=" + value);
  expect(scan().status).toBe(0);
  const result = scan("--all");
  expect(result.status).toBe(1);
  expect(result.output).toContain("tracked:1");
  expect(result.output).not.toContain("untracked");
});

it("allows fixture markers only on the same test line", () => {
  const token = "sk-" + value;
  stage("sample.test.ts", ["fake", "example", "REDACTED", "abcdefghijk"].map(m => token + " // " + m).join("\n"));
  expect(scan().status).toBe(0);
  stage("sample.test.ts", "// fake\n" + token);
  stage("app.ts", token + " // fake");
  const result = scan();
  expect(result.status).toBe(1);
  expect(result.output).toContain("sample.test.ts:2");
  expect(result.output).toContain("app.ts:1");
});

it("blocks sensitive filenames and renamed SQLite databases", () => {
  const names = [".env", ".env.local", "a.pem", "a.pfx", "a.key", "a.sqlite", "a.db"];
  for (const name of names) stage(name, "");
  stage("cache", "SQLite format 3\0");
  const result = scan();
  expect(result.status).toBe(1);
  for (const name of [...names, "cache"]) expect(result.output).toContain(name + ":1");
});
