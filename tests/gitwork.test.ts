import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  CHECKPOINT_PREFIX,
  cleanSecretText,
  commitFiles,
  createPullRequest,
  diffCheckpoint,
  diffFile,
  gitStatus,
  initRepo,
  listCheckpoints,
  makeCheckpoint,
  pruneCheckpoints,
  pullRequestState,
  pushBranch,
  restoreCheckpoint,
  safeRelPath,
  snapshotTree,
} from "../apps/desktop/electron/gitWork";

const root = mkdtempSync(join(tmpdir(), "xray-gitwork-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let repoSeq = 0;
function makeDir(name = "repo"): string {
  const dir = join(root, `${name}-${++repoSeq}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "core.quotepath=false", ...args], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  });
}

function initCommitRepo(name = "repo"): string {
  const dir = makeDir(name);
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "core.autocrlf", "false");
  writeFileSync(join(dir, "a.txt"), "one\ntwo\n");
  writeFileSync(join(dir, ".gitignore"), "ignored.log\nnode_modules/\n");
  git(dir, "add", "a.txt", ".gitignore");
  git(dir, "commit", "-m", "initial");
  return dir;
}

/** Creates a fake `gh` invoked directly through Node (no shell). */
function makeFakeGh(mode: "create" | "view" | "none" | "secret-err"): { bin: { file: string; before: string[] }; logFile: string } {
  const dir = makeDir("fakegh");
  const script = join(dir, "gh.mjs");
  const logFile = join(dir, "args.json");
  writeFileSync(
    script,
    `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)));
const mode = ${JSON.stringify(mode)};
if (mode === "create") {
  console.log("https://github.com/example/repo/pull/42");
} else if (mode === "view") {
  console.log(JSON.stringify({
    number: 42,
    title: "Add changes panel",
    state: "OPEN",
    url: "https://github.com/example/repo/pull/42",
    isDraft: false,
    mergeable: "MERGEABLE",
    headRefName: "feat/changes",
    baseRefName: "main",
    statusCheckRollup: [
      { name: "test", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: "https://github.com/example/repo/runs/1" },
      { name: "lint", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://github.com/example/repo/runs/2" },
      { name: "build", status: "IN_PROGRESS", conclusion: "", detailsUrl: "https://github.com/example/repo/runs/3" }
    ]
  }));
} else if (mode === "none") {
  console.error("no pull requests found for branch");
  process.exit(1);
} else if (mode === "secret-err") {
  console.error("auth failed with token super-secret-token-123456");
  process.exit(1);
}
`,
  );
  return { bin: { file: process.execPath, before: [script] }, logFile };
}

describe("non-git and init", () => {
  it("reports non-git folders and starts git on request", async () => {
    const dir = makeDir("plain");
    expect((await gitStatus(dir)).isRepo).toBe(false);
    expect(await listCheckpoints(dir)).toEqual([]);
    await initRepo(dir);
    expect((await gitStatus(dir)).isRepo).toBe(true);
  });
});

describe("status and diffs with spaces and unicode", () => {
  it("counts added, removed and untracked files including spaces and unicode", async () => {
    const dir = initCommitRepo("status");
    const spaced = "my file café 日本語.txt";
    writeFileSync(join(dir, "a.txt"), "one\ntwo modified\nthree\n");
    writeFileSync(join(dir, spaced), "alpha\nbeta\n");
    writeFileSync(join(dir, "ignored.log"), "skip me\n");

    const st = await gitStatus(dir);
    expect(st.isRepo).toBe(true);
    expect(st.branch).toBe("main");
    expect(st.mainBranch).toBe(true);
    expect(st.files.map((f) => f.path)).toEqual(["a.txt", spaced]);
    const mod = st.files.find((f) => f.path === "a.txt")!;
    expect(mod.added).toBe(2);
    expect(mod.removed).toBe(1);
    const unt = st.files.find((f) => f.path === spaced)!;
    expect(unt.untracked).toBe(true);
    expect(unt.added).toBe(2);

    const dMod = await diffFile(dir, "a.txt", "head");
    expect(dMod.added).toBe(2);
    expect(dMod.removed).toBe(1);

    const dUnt = await diffFile(dir, spaced, "head");
    expect(dUnt.added).toBe(2);
    expect(dUnt.hunks[0].lines.map((l) => l.text)).toEqual(["alpha", "beta"]);
  });

  it("diffs against the branch point on a feature branch", async () => {
    const dir = initCommitRepo("base");
    git(dir, "checkout", "-b", "feat/work");
    writeFileSync(join(dir, "a.txt"), "one\ntwo\nbranch line\n");
    git(dir, "add", "a.txt");
    git(dir, "commit", "-m", "branch change");
    writeFileSync(join(dir, "a.txt"), "one\ntwo\nbranch line\nuncommitted\n");

    const st = await gitStatus(dir);
    expect(st.mainBranch).toBe(false);
    expect(st.baseRef).not.toBe(st.head);

    const dHead = await diffFile(dir, "a.txt", "head");
    const dBase = await diffFile(dir, "a.txt", "base");
    expect(dHead.added).toBe(1);
    expect(dBase.added).toBe(2);
  });
});

describe("checkpoints and snapshotTree", () => {
  it("leaves index, branch and files untouched while capturing untracked and skipping ignored files", async () => {
    const dir = initCommitRepo("snap");
    // Stage a partial change in the real index, and make a different working-tree edit.
    writeFileSync(join(dir, "a.txt"), "staged version\n");
    git(dir, "add", "a.txt");
    writeFileSync(join(dir, "a.txt"), "working version\n");
    writeFileSync(join(dir, "new file é.txt"), "hello world\n");
    writeFileSync(join(dir, "ignored.log"), "do not capture\n");

    const headBefore = git(dir, "rev-parse", "HEAD").trim();
    const branchBefore = git(dir, "symbolic-ref", "--short", "HEAD").trim();
    const indexBefore = git(dir, "diff", "--cached");
    const aBefore = readFileSync(join(dir, "a.txt"), "utf8");

    const snap = await snapshotTree(dir, { label: "Auto snap" });
    expect(snap.base).toBe(headBefore);
    expect(snap.ref.startsWith(CHECKPOINT_PREFIX)).toBe(true);

    // Real index, branch, HEAD and files are untouched.
    expect(git(dir, "rev-parse", "HEAD").trim()).toBe(headBefore);
    expect(git(dir, "symbolic-ref", "--short", "HEAD").trim()).toBe(branchBefore);
    expect(git(dir, "diff", "--cached")).toBe(indexBefore);
    expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe(aBefore);

    // Checkpoint tree contains working version + untracked file, NOT ignored file.
    const filesInSnap = git(dir, "ls-tree", "-r", "--name-only", snap.commit).split(/\r?\n/).filter(Boolean);
    expect(filesInSnap).toContain("a.txt");
    expect(filesInSnap).toContain("new file é.txt");
    expect(filesInSnap).not.toContain("ignored.log");
    expect(git(dir, "show", `${snap.commit}:a.txt`)).toBe("working version\n");
  });

  it("keeps only the newest 20 checkpoints when pruning", async () => {
    const dir = initCommitRepo("prune");
    for (let i = 0; i < 23; i++) {
      writeFileSync(join(dir, "a.txt"), `v${i}\n`);
      await makeCheckpoint(dir, { label: `cp-${i}`, keep: 20 });
    }
    const list = await listCheckpoints(dir);
    expect(list).toHaveLength(20);
    expect(list[0].label).toBe("cp-22");
    expect(await pruneCheckpoints(dir, 5)).toBe(15);
    expect(await listCheckpoints(dir)).toHaveLength(5);
  }, 60_000);

  it("compares and restores checkpoints, saving current state first and touching only differing files", async () => {
    const dir = initCommitRepo("restore");
    writeFileSync(join(dir, "same.txt"), "unchanged\n");
    writeFileSync(join(dir, "ignored.log"), "keep ignored\n");
    git(dir, "add", "same.txt");
    git(dir, "commit", "-m", "add same");
    // Give same.txt an old mtime so we can prove restore does not rewrite it.
    const oldTime = new Date("2020-01-01T00:00:00Z");
    utimesSync(join(dir, "same.txt"), oldTime, oldTime);
    const sameMtimeBefore = statSync(join(dir, "same.txt")).mtimeMs;

    const cp = await makeCheckpoint(dir, { label: "Before edits" });
    writeFileSync(join(dir, "a.txt"), "changed now\n");
    writeFileSync(join(dir, "extra space.txt"), "temp file\n");
    writeFileSync(join(dir, "ignored.log"), "ignored changed\n");
    // Stage something in the real index to confirm restore leaves index alone.
    writeFileSync(join(dir, "a.txt"), "staged before restore\n");
    git(dir, "add", "a.txt");
    const cachedBefore = git(dir, "diff", "--cached");
    writeFileSync(join(dir, "a.txt"), "changed now\n");

    const diff = await diffCheckpoint(dir, cp.ref);
    expect(diff.files.map((f) => f.path)).toEqual(["a.txt", "extra space.txt"]);

    const dFile = await diffFile(dir, "a.txt", "checkpoint", { ref: cp.ref });
    expect(dFile.added).toBe(1);
    expect(dFile.removed).toBe(2);

    const res = await restoreCheckpoint(dir, cp.ref);
    expect(res.restored).toBe(true);
    expect(res.deleted).toBe(1);
    expect(res.restoredCount).toBe(1);
    expect(res.safetyRef.startsWith(CHECKPOINT_PREFIX)).toBe(true);

    expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("one\ntwo\n");
    expect(existsSync(join(dir, "extra space.txt"))).toBe(false);
    expect(readFileSync(join(dir, "ignored.log"), "utf8")).toBe("ignored changed\n");
    expect(statSync(join(dir, "same.txt")).mtimeMs).toBe(sameMtimeBefore);
    expect(git(dir, "diff", "--cached")).toBe(cachedBefore);

    // Safety checkpoint captured the "changed now" state so it can be recovered.
    expect(git(dir, "show", `${res.safetyRef}:a.txt`)).toBe("changed now\n");
    expect(git(dir, "show", `${res.safetyRef}:extra space.txt`)).toBe("temp file\n");
  }, 20_000);
});

describe("commit and push", () => {
  it("commits only chosen files on both unborn and existing repos", async () => {
    const dir = makeDir("unborn");
    await initRepo(dir);
    writeFileSync(join(dir, "one.txt"), "1\n");
    writeFileSync(join(dir, "two.txt"), "2\n");
    git(dir, "config", "user.name", "Test");
    git(dir, "config", "user.email", "test@example.com");

    const first = await commitFiles(dir, ["one.txt"], "first commit");
    expect(first.files).toEqual(["one.txt"]);
    expect((await gitStatus(dir)).files.map((f) => f.path)).toEqual(["two.txt"]);

    writeFileSync(join(dir, "one.txt"), "1 updated\n");
    writeFileSync(join(dir, "three.txt"), "3\n");
    const second = await commitFiles(dir, ["three.txt"], "add three");
    expect(second.files).toEqual(["three.txt"]);
    expect((await gitStatus(dir)).files.map((f) => f.path)).toEqual(["one.txt", "two.txt"]);
  });

  it("pushes a branch without forcing and rejects non-fast-forward updates", async () => {
    const bare = makeDir("remote");
    git(bare, "init", "--bare", "-b", "main");
    const dir = initCommitRepo("push");
    git(dir, "remote", "add", "origin", bare);

    const res = await pushBranch(dir);
    expect(res).toEqual({ branch: "main", remote: "origin" });

    // Create a divergent commit in a second clone and push it so dir is behind.
    const other = makeDir("other");
    git(other, "clone", bare, other);
    git(other, "config", "user.name", "Other");
    git(other, "config", "user.email", "other@example.com");
    writeFileSync(join(other, "remote.txt"), "from remote\n");
    git(other, "add", "remote.txt");
    git(other, "commit", "-m", "remote commit");
    git(other, "push");

    writeFileSync(join(dir, "local.txt"), "local\n");
    await commitFiles(dir, ["local.txt"], "local commit");
    await expect(pushBranch(dir)).rejects.toThrow(/rejected|non-fast-forward|fetch first/i);
  }, 20_000);

  it("never passes force flags when pushing", async () => {
    const dir = initCommitRepo("no-force");
    const logFile = join(makeDir("gitlog"), "calls.json");
    const script = join(makeDir("fakegit"), "git.mjs");
    writeFileSync(
      script,
      `import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(args) + "\\n");
if (args.includes("--show-toplevel")) { console.log(${JSON.stringify(dir)}); process.exit(0); }
if (args.includes("symbolic-ref")) { console.log("feat/x"); process.exit(0); }
if (args.includes("remote")) { console.log("origin"); process.exit(0); }
if (args.includes("@{u}")) { process.exit(1); }
if (args.includes("push")) { process.exit(0); }
process.exit(0);
`,
    );
    await pushBranch(dir, { git: { file: process.execPath, before: [script] } });
    const calls = readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    const pushCall = calls.find((c) => c.includes("push"))!;
    expect(pushCall).toBeDefined();
    expect(pushCall.join(" ")).not.toMatch(/--force|\s-f\b|force-with-lease|\+/);
  });
});

describe("path validation and secret redaction", () => {
  it("refuses paths outside the project, .git, absolute paths, and symlinks", async () => {
    const dir = initCommitRepo("safe");
    const outside = join(root, "outside.txt");
    writeFileSync(outside, "nope");
    for (const bad of ["../outside.txt", "a/../../outside.txt", ".git/config", outside, "a\0b.txt", "dir/../a.txt", ""]) {
      expect(() => safeRelPath(dir, bad)).toThrow();
    }
    await expect(diffFile(dir, "../outside.txt", "head")).rejects.toThrow();
    await expect(commitFiles(dir, ["../outside.txt"], "bad")).rejects.toThrow();
    await expect(restoreCheckpoint(dir, "refs/heads/main")).rejects.toThrow();
    await expect(diffCheckpoint(dir, "HEAD~1")).rejects.toThrow();

    try {
      symlinkSync(outside, join(dir, "link.txt"), "file");
      expect(() => safeRelPath(dir, "link.txt")).toThrow();
    } catch {
      // Unprivileged Windows may not allow file symlinks.
    }
  });

  it("blanks out explicit secrets and token patterns in errors", () => {
    const out = cleanSecretText("failed using super-secret-token-123456 and ghp_abcdefghijklmnopqrstuvwxyz123456", ["super-secret-token-123456"]);
    expect(out).not.toContain("super-secret-token-123456");
    expect(out).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz123456");
    expect(out).toContain("[hidden]");
  });
});

describe("pull requests via gh", () => {
  it("opens a pull request and returns its https link", async () => {
    const dir = initCommitRepo("pr-create");
    const fake = makeFakeGh("create");
    const res = await createPullRequest(dir, { title: "Add feature", body: "Details", draft: true }, { gh: fake.bin });
    expect(res.url).toBe("https://github.com/example/repo/pull/42");
    const args = JSON.parse(readFileSync(fake.logFile, "utf8")) as string[];
    expect(args).toEqual(["pr", "create", "--title", "Add feature", "--body", "Details", "--draft"]);
  });

  it("reads pull request state and check summary", async () => {
    const dir = initCommitRepo("pr-view");
    const fake = makeFakeGh("view");
    const state = await pullRequestState(dir, { gh: fake.bin });
    expect(state).toMatchObject({ number: 42, state: "OPEN", passed: 1, failed: 1, pending: 1 });
    expect(state?.checks).toHaveLength(3);
  });

  it("returns null when no pull request exists and blanks secrets in errors", async () => {
    const dir = initCommitRepo("pr-none");
    expect(await pullRequestState(dir, { gh: makeFakeGh("none").bin })).toBeNull();
    await expect(
      pullRequestState(dir, { gh: makeFakeGh("secret-err").bin, env: { secrets: ["super-secret-token-123456"] } }),
    ).rejects.toThrow(/\[hidden\]/);
  });
});
