import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, openSync, readSync, closeSync, realpathSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { redactString } from "@xray/schema";
import { parseDiff, type FileDiff } from "../src/lib/diff.ts";
import { findProgram } from "./terminals.ts";

export interface RunEnv {
  env?: Record<string, string>;
  clear?: string[];
  secrets?: string[];
}

export type BinSpec = string | { file: string; before?: string[] };

export interface GitOpts {
  git?: BinSpec;
  gh?: BinSpec;
  env?: RunEnv;
}

export interface ChangedFile {
  path: string;
  code: string;
  staged: boolean;
  untracked: boolean;
  deleted: boolean;
  added: number;
  removed: number;
  binary: boolean;
}

export interface GitStatusResult {
  isRepo: boolean;
  branch: string | null;
  head: string | null;
  baseRef: string | null;
  mainBranch: boolean;
  hasUpstream: boolean;
  hasRemote: boolean;
  ahead: number;
  behind: number;
  files: ChangedFile[];
  added: number;
  removed: number;
}

export interface CheckpointInfo {
  ref: string;
  id: string;
  commit: string;
  base: string | null;
  at: number;
  label: string;
}

export interface CheckpointDiff {
  ref: string;
  files: ChangedFile[];
  added: number;
  removed: number;
}

export interface RestoreResult {
  restored: true;
  safetyRef: string;
  changed: number;
  deleted: number;
  restoredCount: number;
}

export interface PrCheck {
  name: string;
  state: string;
  conclusion: string;
  url: string;
}

export interface PrState {
  number: number;
  title: string;
  state: string;
  url: string;
  draft: boolean;
  mergeable: string;
  head: string;
  base: string;
  passed: number;
  failed: number;
  pending: number;
  checks: PrCheck[];
}

export type DiffMode = "head" | "base" | "checkpoint";

export const CHECKPOINT_PREFIX = "refs/xray/checkpoints/";
const MAX_BUFFER = 8 * 1024 * 1024;
const MAX_FILE_BYTES = 512 * 1024;
const CHECKPOINT_RE = /^refs\/xray\/checkpoints\/[A-Za-z0-9._-]{1,80}$/;
const AUTHOR_ENV = {
  GIT_AUTHOR_NAME: "X-RAY",
  GIT_AUTHOR_EMAIL: "xray@local",
  GIT_COMMITTER_NAME: "X-RAY",
  GIT_COMMITTER_EMAIL: "xray@local",
};
const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);

function isSubPath(child: string, root: string): boolean {
  const c = norm(child), r = norm(root);
  return c === r || c.startsWith(r.endsWith(sep) ? r : r + sep);
}

function realOrResolve(p: string): string {
  try { return realpathSync.native ? realpathSync.native(p) : realpathSync(p); }
  catch { return resolve(p); }
}

export function cleanSecretText(text: string, secrets: string[] = []): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join("[hidden]");
  return redactString(out).replace(/\s+/g, " ").trim().slice(0, 400);
}

function buildEnv(runEnv?: RunEnv, extra: Record<string, string> = {}, optionalLocks = true): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  const drop = [...(runEnv?.clear ?? []), ...Object.keys(runEnv?.env ?? {}), ...Object.keys(extra)];
  for (const k of drop) {
    const low = k.toLowerCase();
    for (const old of Object.keys(env)) if (old.toLowerCase() === low) delete env[old];
  }
  Object.assign(env, runEnv?.env, extra, {
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    GIT_PAGER: "cat",
    GH_PROMPT_DISABLED: "1",
    NO_COLOR: "1",
  });
  if (optionalLocks) env.GIT_OPTIONAL_LOCKS = "0";
  return env;
}

function resolveBin(spec: BinSpec | undefined, name: string, missingMsg: string): { file: string; before: string[] } {
  if (typeof spec === "string") return { file: spec, before: [] };
  if (spec) return { file: spec.file, before: spec.before ?? [] };
  const found = findProgram(name);
  if (!found) throw new Error(missingMsg);
  return found;
}

const gitBin = (opts?: GitOpts) => resolveBin(opts?.git, "git", "Git is not installed on this computer.");
const ghBin = (opts?: GitOpts) => resolveBin(opts?.gh, "gh", "The GitHub CLI (gh) is not installed on this computer.");

function execBin(
  bin: { file: string; before: string[] },
  args: string[],
  opts: { cwd: string; env: Record<string, string>; timeout?: number; maxBuffer?: number; stdin?: string | Buffer; secrets?: string[]; allowFail?: boolean },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done, fail) => {
    const child = execFile(
      bin.file,
      [...bin.before, ...args],
      { cwd: opts.cwd, env: opts.env, windowsHide: true, shell: false, timeout: opts.timeout ?? 15_000, maxBuffer: opts.maxBuffer ?? MAX_BUFFER, encoding: "utf8" },
      (err, stdout, stderr) => {
        const out = String(stdout ?? ""), errText = String(stderr ?? "");
        if (!err || opts.allowFail) {
          const code = !err ? 0 : typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1;
          return done({ code, stdout: out, stderr: errText });
        }
        const raw = errText || out || err.message || "Command failed.";
        fail(new Error(cleanSecretText(raw, opts.secrets) || "Command failed."));
      },
    );
    child.stdin?.on("error", () => {});
    if (opts.stdin !== undefined) child.stdin?.end(opts.stdin);
    else child.stdin?.end();
  });
}

const BASE_GIT_ARGS = ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false", "-c", "core.pager=cat"];

async function runGit(
  cwd: string,
  args: string[],
  opts?: GitOpts & { timeout?: number; extraEnv?: Record<string, string>; stdin?: string | Buffer; allowFail?: boolean; optionalLocks?: boolean },
) {
  return execBin(gitBin(opts), [...BASE_GIT_ARGS, ...args], {
    cwd,
    env: buildEnv(opts?.env, opts?.extraEnv, opts?.optionalLocks ?? true),
    timeout: opts?.timeout ?? 15_000,
    stdin: opts?.stdin,
    secrets: opts?.env?.secrets,
    allowFail: opts?.allowFail,
  });
}

/** Validates a relative path stays inside `root` without traversal or symlink escape. */
export function safeRelPath(root: string, rawRel: unknown): string {
  if (typeof rawRel !== "string" || !rawRel || rawRel.length > 500 || /[\0\r\n]/.test(rawRel) || isAbsolute(rawRel) || /^[\\/]/.test(rawRel)) {
    throw new Error("Path must be inside this project.");
  }
  const normalized = rawRel.replace(/\\/g, "/");
  const parts = normalized.split("/");
  for (const part of parts) {
    if (!part || part === "." || part === ".." || part.toLowerCase() === ".git" || /[:\r\n]/.test(part) || /[. ]$/.test(part)) {
      throw new Error("Path must be inside this project.");
    }
  }
  const realRoot = realOrResolve(root);
  let cur = realRoot;
  for (const part of parts) {
    cur = join(cur, part);
    if (!existsSync(cur)) break;
    const st = lstatSync(cur);
    if (st.isSymbolicLink()) throw new Error("Symbolic links are not allowed.");
    const resolved = realOrResolve(cur);
    if (!isSubPath(resolved, realRoot)) throw new Error("Path escapes this project.");
  }
  const full = resolve(realRoot, ...parts);
  if (!isSubPath(full, realRoot) || norm(full) === norm(realRoot)) throw new Error("Path must be inside this project.");
  return parts.join("/");
}

function checkCheckpointRef(ref: unknown): string {
  if (typeof ref !== "string" || !CHECKPOINT_RE.test(ref) || ref.includes("..") || ref.endsWith(".") || ref.endsWith(".lock")) {
    throw new Error("Invalid checkpoint.");
  }
  return ref;
}

function checkSafeHttps(url: string): string {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password) throw new Error();
    return u.toString();
  } catch {
    throw new Error("GitHub did not return a valid web address.");
  }
}

async function repoRoot(folder: string, opts?: GitOpts): Promise<string | null> {
  if (!folder || !existsSync(folder)) return null;
  try {
    const res = await runGit(folder, ["rev-parse", "--show-toplevel"], { ...opts, allowFail: true, timeout: 5000 });
    if (res.code !== 0) return null;
    const top = res.stdout.replace(/\r?\n$/, "");
    return top ? realOrResolve(top) : null;
  } catch {
    return null;
  }
}

async function revParse(top: string, rev: string, opts?: GitOpts): Promise<string | null> {
  const res = await runGit(top, ["rev-parse", "--verify", "-q", rev], { ...opts, allowFail: true, timeout: 5000 });
  const hash = res.stdout.trim();
  return res.code === 0 && /^[0-9a-f]{40,64}$/i.test(hash) ? hash : null;
}

async function currentBranch(top: string, opts?: GitOpts): Promise<string | null> {
  const res = await runGit(top, ["symbolic-ref", "--short", "-q", "HEAD"], { ...opts, allowFail: true, timeout: 5000 });
  const name = res.stdout.replace(/\r?\n$/, "");
  return res.code === 0 && name ? name : null;
}

async function defaultBranchName(top: string, opts?: GitOpts): Promise<string | null> {
  const sym = await runGit(top, ["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"], { ...opts, allowFail: true, timeout: 5000 });
  if (sym.code === 0) {
    const val = sym.stdout.trim().replace(/^origin\//, "");
    if (val) return val;
  }
  for (const name of ["main", "master"]) {
    if (await revParse(top, `refs/heads/${name}`, opts)) return name;
    if (await revParse(top, `refs/remotes/origin/${name}`, opts)) return name;
  }
  return null;
}

async function resolveBaseRef(top: string, head: string | null, branch: string | null, opts?: GitOpts): Promise<string | null> {
  if (!head) return null;
  const def = await defaultBranchName(top, opts);
  const candidates: string[] = [];
  if (def && branch !== def) {
    candidates.push(`refs/remotes/origin/${def}`, `refs/heads/${def}`);
  }
  candidates.push("@{u}");
  if (def) candidates.push(`refs/remotes/origin/${def}`, `refs/heads/${def}`);
  for (const ref of candidates) {
    const target = await revParse(top, ref, opts);
    if (!target) continue;
    const mb = await runGit(top, ["merge-base", "HEAD", target], { ...opts, allowFail: true, timeout: 5000 });
    const base = mb.stdout.trim();
    if (mb.code === 0 && /^[0-9a-f]{40,64}$/i.test(base) && base !== head) return base;
  }
  return head;
}

function readLocalText(fullPath: string): { text: string; binary: boolean } | null {
  try {
    const st = lstatSync(fullPath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_FILE_BYTES) return null;
    const fd = openSync(fullPath, "r");
    try {
      const size = Math.min(st.size, MAX_FILE_BYTES);
      const buf = Buffer.alloc(size);
      let off = 0;
      while (off < size) {
        const n = readSync(fd, buf, off, size - off, null);
        if (!n) break;
        off += n;
      }
      const slice = buf.subarray(0, off);
      if (slice.includes(0)) return { text: "", binary: true };
      return { text: slice.toString("utf8"), binary: false };
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

function countTextLines(text: string): number {
  if (!text) return 0;
  const stripped = text.replace(/\r?\n$/, "");
  return stripped ? stripped.split(/\r?\n/).length : 0;
}

function parseNumstatZ(output: string): Map<string, { added: number; removed: number; binary: boolean }> {
  const map = new Map<string, { added: number; removed: number; binary: boolean }>();
  const fields = output.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const rec = fields[i];
    if (!rec) continue;
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/.exec(rec);
    if (!m) continue;
    const binary = m[1] === "-" || m[2] === "-";
    const added = binary ? 0 : Number(m[1]);
    const removed = binary ? 0 : Number(m[2]);
    let filePath = m[3];
    // For renames in -z mode, path field is empty and followed by old\0new\0.
    if (!filePath && i + 2 < fields.length) {
      i += 2;
      filePath = fields[i];
    }
    if (!filePath) continue;
    const prev = map.get(filePath);
    if (prev) map.set(filePath, { added: prev.added + added, removed: prev.removed + removed, binary: prev.binary || binary });
    else map.set(filePath, { added, removed, binary });
  }
  return map;
}

function relFromTop(folder: string, top: string): string {
  const r = relative(top, realOrResolve(folder)).replace(/\\/g, "/");
  return r && r !== "." && !r.startsWith("..") ? r : "";
}

/** Starts a new Git repository in `folder`. */
export async function initRepo(folder: string, opts?: GitOpts): Promise<void> {
  if (!folder || !existsSync(folder)) throw new Error("Folder does not exist.");
  await runGit(folder, ["init"], { ...opts, timeout: 10_000, optionalLocks: false });
}

/** Reads branch, remote, ahead/behind and changed files with line counts. */
export async function gitStatus(folder: string, opts?: GitOpts): Promise<GitStatusResult> {
  const empty: GitStatusResult = { isRepo: false, branch: null, head: null, baseRef: null, mainBranch: false, hasUpstream: false, hasRemote: false, ahead: 0, behind: 0, files: [], added: 0, removed: 0 };
  const top = await repoRoot(folder, opts);
  if (!top) return empty;
  const prefix = relFromTop(folder, top);
  const [branch, head, remotesRes, upRes, defBranch] = await Promise.all([
    currentBranch(top, opts),
    revParse(top, "HEAD", opts),
    runGit(top, ["remote"], { ...opts, allowFail: true, timeout: 5000 }),
    runGit(top, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], { ...opts, allowFail: true, timeout: 5000 }),
    defaultBranchName(top, opts),
  ]);
  const hasRemote = remotesRes.code === 0 && remotesRes.stdout.trim().length > 0;
  const hasUpstream = upRes.code === 0 && upRes.stdout.trim().length > 0;
  let ahead = 0, behind = 0;
  if (hasUpstream && head) {
    const ab = await runGit(top, ["rev-list", "--left-right", "--count", "HEAD...@{u}"], { ...opts, allowFail: true, timeout: 5000 });
    const parts = ab.stdout.trim().split(/\s+/);
    if (ab.code === 0 && parts.length === 2) { ahead = Number(parts[0]) || 0; behind = Number(parts[1]) || 0; }
  }
  const mainBranch = branch === "main" || branch === "master" || (!!defBranch && branch === defBranch);
  const baseRef = await resolveBaseRef(top, head, branch, opts);

  const [statusRes, numstatRes] = await Promise.all([
    runGit(top, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=all", "--", prefix || "."], { ...opts, timeout: 10_000 }),
    head
      ? runGit(top, ["diff", "--numstat", "-z", "--no-renames", "HEAD", "--", prefix || "."], { ...opts, allowFail: true, timeout: 10_000 })
      : runGit(top, ["diff", "--cached", "--numstat", "-z", "--no-renames", "--", prefix || "."], { ...opts, allowFail: true, timeout: 10_000 }),
  ]);

  const counts = parseNumstatZ(numstatRes.stdout);
  const files: ChangedFile[] = [];
  const fields = statusRes.stdout.split("\0");
  const subPrefix = prefix ? prefix + "/" : "";
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (!field || field.length < 4 || field[2] !== " ") continue;
    const code = field.slice(0, 2);
    if (/[RC]/.test(code)) i++; // skip original path after rename/copy
    const repoRel = field.slice(3);
    if (!repoRel || (subPrefix && !repoRel.startsWith(subPrefix))) continue;
    const displayPath = subPrefix ? repoRel.slice(subPrefix.length) : repoRel;
    if (!displayPath || displayPath.split("/").some(p => p === ".." || p === "." || !p)) continue;
    const untracked = code === "??";
    const staged = !untracked && code[0] !== " ";
    const deleted = code.includes("D");
    let added = 0, removed = 0, binary = false;
    if (untracked) {
      const read = readLocalText(join(top, ...repoRel.split("/")));
      if (read) { added = read.binary ? 0 : countTextLines(read.text); binary = read.binary; }
    } else {
      const c = counts.get(repoRel);
      if (c) { added = c.added; removed = c.removed; binary = c.binary; }
    }
    files.push({ path: displayPath, code: code.trim() || "M", staged, untracked, deleted, added, removed, binary });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    isRepo: true,
    branch,
    head,
    baseRef,
    mainBranch,
    hasUpstream,
    hasRemote,
    ahead,
    behind,
    files,
    added: files.reduce((s, f) => s + f.added, 0),
    removed: files.reduce((s, f) => s + f.removed, 0),
  };
}

/** Diffs one file against HEAD, branch point (base), or a checkpoint ref. */
export async function diffFile(
  folder: string,
  relPath: string,
  mode: DiffMode = "head",
  opts?: GitOpts & { ref?: string },
): Promise<FileDiff> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const safe = safeRelPath(folder, relPath);
  const full = join(realOrResolve(folder), ...safe.split("/"));
  const repoRel = relative(top, full).replace(/\\/g, "/");
  if (!repoRel || repoRel.startsWith("..") || isAbsolute(repoRel)) throw new Error("Path must be inside this project.");

  const head = await revParse(top, "HEAD", opts);
  const branch = await currentBranch(top, opts);
  let targetRev: string | null = head;
  if (mode === "checkpoint") {
    targetRev = checkCheckpointRef(opts?.ref);
    if (!await revParse(top, `${targetRev}^{commit}`, opts)) throw new Error("Checkpoint not found.");
  } else if (mode === "base") {
    targetRev = await resolveBaseRef(top, head, branch, opts);
  }

  // Check if file is untracked in the working tree.
  const isUntracked = !!(await runGit(top, ["--literal-pathspecs", "ls-files", "--others", "--exclude-standard", "-z", "--", repoRel], { ...opts, timeout: 5000 })).stdout;
  if (isUntracked) {
    // Against a checkpoint, check if the file existed in that checkpoint first.
    if (mode === "checkpoint" && targetRev) {
      const inCp = await runGit(top, ["--literal-pathspecs", "cat-file", "-e", `${targetRev}:${repoRel}`], { ...opts, allowFail: true, timeout: 5000 });
      if (inCp.code === 0) {
        const res = await runGit(top, ["--literal-pathspecs", "diff", "--no-color", "--unified=3", "--no-ext-diff", "--no-textconv", targetRev, "--", repoRel], { ...opts, allowFail: true, timeout: 10_000 });
        if (res.stdout) return parseDiff(safe, res.stdout);
      }
    }
    const read = readLocalText(full);
    if (!read || read.binary || !read.text) return parseDiff(safe, "");
    const rows = read.text.replace(/\r?\n$/, "").split(/\r?\n/);
    return parseDiff(safe, `@@ -0,0 +1,${rows.length} @@\n+${rows.join("\n+")}`);
  }

  if (!targetRev) {
    const res = await runGit(top, ["--literal-pathspecs", "diff", "--cached", "--no-color", "--unified=3", "--no-ext-diff", "--no-textconv", "--", repoRel], { ...opts, allowFail: true, timeout: 10_000 });
    return parseDiff(safe, res.stdout);
  }
  const res = await runGit(top, ["--literal-pathspecs", "diff", "--no-color", "--unified=3", "--no-ext-diff", "--no-textconv", targetRev, "--", repoRel], { ...opts, allowFail: true, timeout: 10_000 });
  return parseDiff(safe, res.stdout);
}

async function writeTempIndexTree(top: string, base: string | null, opts?: GitOpts): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "xray-idx-"));
  const indexFile = join(dir, "index");
  const extraEnv = { GIT_INDEX_FILE: indexFile };
  try {
    if (base) await runGit(top, ["read-tree", base], { ...opts, extraEnv, optionalLocks: false, timeout: 15_000 });
    await runGit(top, ["add", "-A", "--", "."], { ...opts, extraEnv, optionalLocks: false, timeout: 20_000 });
    const treeRes = await runGit(top, ["write-tree"], { ...opts, extraEnv, optionalLocks: false, timeout: 15_000 });
    const tree = treeRes.stdout.trim();
    if (!/^[0-9a-f]{40,64}$/i.test(tree)) throw new Error("Could not snapshot project files.");
    return tree;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Snapshots all non-ignored working tree files using a temporary GIT_INDEX_FILE,
 * commits the tree, and stores it under refs/xray/checkpoints/<time>.
 * Leaves the user's index, branch and files completely untouched.
 */
export async function snapshotTree(
  folder: string,
  opts?: GitOpts & { label?: string },
): Promise<{ commit: string; base: string | null; ref: string }> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const base = await revParse(top, "HEAD", opts);
  const tree = await writeTempIndexTree(top, base, opts);
  const label = (opts?.label ?? "Checkpoint").replace(/[\0\r\n]+/g, " ").trim().slice(0, 120) || "Checkpoint";
  const commitArgs = ["commit-tree", tree, ...(base ? ["-p", base] : []), "-m", label];
  const commitRes = await runGit(top, commitArgs, { ...opts, extraEnv: AUTHOR_ENV, optionalLocks: false, timeout: 10_000 });
  const commit = commitRes.stdout.trim();
  if (!/^[0-9a-f]{40,64}$/i.test(commit)) throw new Error("Could not save checkpoint.");
  const id = `${Date.now()}-${randomBytes(3).toString("hex")}`;
  const ref = `${CHECKPOINT_PREFIX}${id}`;
  await runGit(top, ["update-ref", ref, commit], { ...opts, optionalLocks: false, timeout: 5000 });
  return { commit, base, ref };
}

function refTimeMs(id: string, fallbackSec: number): number {
  const m = /^(\d{10,16})(?:-|$)/.exec(id);
  return m ? Number(m[1]) : fallbackSec * 1000;
}

/** Lists checkpoints newest first. */
export async function listCheckpoints(folder: string, opts?: GitOpts): Promise<CheckpointInfo[]> {
  const top = await repoRoot(folder, opts);
  if (!top) return [];
  const res = await runGit(
    top,
    ["for-each-ref", CHECKPOINT_PREFIX, "--format=%(refname)%00%(objectname)%00%(creatordate:unix)%00%(contents:subject)%00%(parent)%01"],
    { ...opts, allowFail: true, timeout: 8000 },
  );
  if (res.code !== 0 || !res.stdout) return [];
  const items: CheckpointInfo[] = [];
  for (const row of res.stdout.split("\x01")) {
    const clean = row.replace(/^\r?\n/, "");
    if (!clean) continue;
    const [ref = "", commit = "", unix = "0", label = "", parent = ""] = clean.split("\0");
    if (!CHECKPOINT_RE.test(ref) || !/^[0-9a-f]{40,64}$/i.test(commit)) continue;
    const id = ref.slice(CHECKPOINT_PREFIX.length);
    const base = parent.trim().split(/\s+/)[0] || null;
    items.push({ ref, id, commit, base: base && /^[0-9a-f]{40,64}$/i.test(base) ? base : null, at: refTimeMs(id, Number(unix) || 0), label: label.trim() || "Checkpoint" });
  }
  return items.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
}

/** Deletes checkpoints older than the newest `keep` entries. */
export async function pruneCheckpoints(folder: string, keep = 20, opts?: GitOpts): Promise<number> {
  const top = await repoRoot(folder, opts);
  if (!top) return 0;
  const list = await listCheckpoints(top, opts);
  const drop = list.slice(Math.max(0, keep));
  for (const cp of drop) {
    await runGit(top, ["update-ref", "-d", cp.ref], { ...opts, allowFail: true, optionalLocks: false, timeout: 5000 });
  }
  return drop.length;
}

/** Saves a checkpoint and prunes old ones to keep the newest `keep` (default 20). */
export async function makeCheckpoint(
  folder: string,
  opts?: GitOpts & { label?: string; keep?: number },
): Promise<CheckpointInfo> {
  const label = (opts?.label ?? "Checkpoint").replace(/[\0\r\n]+/g, " ").trim().slice(0, 120) || "Checkpoint";
  const snap = await snapshotTree(folder, { ...opts, label });
  await pruneCheckpoints(folder, opts?.keep ?? 20, opts);
  const id = snap.ref.slice(CHECKPOINT_PREFIX.length);
  return { ref: snap.ref, id, commit: snap.commit, base: snap.base, at: refTimeMs(id, Math.floor(Date.now() / 1000)), label };
}

/** Compares a checkpoint against the current working tree (including untracked non-ignored files). */
export async function diffCheckpoint(folder: string, ref: string, opts?: GitOpts): Promise<CheckpointDiff> {
  const validRef = checkCheckpointRef(ref);
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const target = await revParse(top, `${validRef}^{commit}`, opts);
  if (!target) throw new Error("Checkpoint not found.");
  const head = await revParse(top, "HEAD", opts);
  const currentTree = await writeTempIndexTree(top, head, opts);
  const [statRes, nameRes] = await Promise.all([
    runGit(top, ["diff-tree", "-r", "--numstat", "-z", "--no-renames", target, currentTree], { ...opts, timeout: 15_000 }),
    runGit(top, ["diff-tree", "-r", "--name-status", "-z", "--no-renames", target, currentTree], { ...opts, timeout: 15_000 }),
  ]);
  const counts = parseNumstatZ(statRes.stdout);
  const files: ChangedFile[] = [];
  const fields = nameRes.stdout.split("\0");
  const prefix = relFromTop(folder, top);
  const subPrefix = prefix ? prefix + "/" : "";
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const code = fields[i], repoRel = fields[i + 1];
    if (!code || !repoRel) continue;
    if (subPrefix && !repoRel.startsWith(subPrefix)) continue;
    const displayPath = subPrefix ? repoRel.slice(subPrefix.length) : repoRel;
    if (!displayPath) continue;
    const c = counts.get(repoRel);
    files.push({
      path: displayPath,
      code,
      staged: false,
      untracked: code === "A",
      deleted: code === "D",
      added: c?.added ?? 0,
      removed: c?.removed ?? 0,
      binary: c?.binary ?? false,
    });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    ref: validRef,
    files,
    added: files.reduce((s, f) => s + f.added, 0),
    removed: files.reduce((s, f) => s + f.removed, 0),
  };
}

function removeEmptyParents(fileFull: string, stopAt: string) {
  let dir = dirname(fileFull);
  const stop = norm(stopAt);
  while (isSubPath(dir, stopAt) && norm(dir) !== stop) {
    try { rmdirSync(dir); }
    catch { break; }
    dir = dirname(dir);
  }
}

/**
 * Restores the working tree to a checkpoint without changing branch or index.
 * Always creates a safety checkpoint of the present state first, and only touches files that differ.
 */
export async function restoreCheckpoint(
  folder: string,
  ref: string,
  opts?: GitOpts & { keep?: number },
): Promise<RestoreResult> {
  const validRef = checkCheckpointRef(ref);
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const target = await revParse(top, `${validRef}^{commit}`, opts);
  if (!target) throw new Error("Checkpoint not found.");

  const safety = await makeCheckpoint(top, { ...opts, label: "Before restore" });
  const diffRes = await runGit(top, ["diff-tree", "-r", "-z", "--raw", "--no-renames", safety.commit, target], { ...opts, timeout: 15_000 });
  const toDelete: string[] = [];
  const toRestore: string[] = [];
  const fields = diffRes.stdout.split("\0");
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const header = fields[i], repoRel = fields[i + 1];
    if (!header || !repoRel) continue;
    const m = /^:(\d{6}) (\d{6}) [0-9a-f]+ [0-9a-f]+ ([ADMT])$/.exec(header);
    if (!m || m[1] === "160000" || m[2] === "160000") continue;
    safeRelPath(top, repoRel);
    if (m[3] === "D") toDelete.push(repoRel);
    else toRestore.push(repoRel);
  }

  for (const repoRel of toDelete) {
    const full = join(top, ...repoRel.split("/"));
    if (existsSync(full) || (() => { try { lstatSync(full); return true; } catch { return false; } })()) {
      rmSync(full, { force: true });
      removeEmptyParents(full, top);
    }
  }

  if (toRestore.length) {
    const dir = mkdtempSync(join(tmpdir(), "xray-rst-"));
    const indexFile = join(dir, "index");
    const extraEnv = { GIT_INDEX_FILE: indexFile };
    try {
      await runGit(top, ["read-tree", target], { ...opts, extraEnv, optionalLocks: false, timeout: 15_000 });
      // Remove any file/dir conflict before checkout-index writes the entry.
      await runGit(top, ["checkout-index", "-f", "-z", "--stdin"], {
        ...opts,
        extraEnv,
        optionalLocks: false,
        timeout: 20_000,
        stdin: toRestore.join("\0") + "\0",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  return { restored: true, safetyRef: safety.ref, changed: toDelete.length + toRestore.length, deleted: toDelete.length, restoredCount: toRestore.length };
}

/** Stages and commits only the chosen files with a message. */
export async function commitFiles(
  folder: string,
  files: string[],
  message: string,
  opts?: GitOpts,
): Promise<{ commit: string; branch: string | null; files: string[] }> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const msg = typeof message === "string" ? message.replace(/\0/g, "").trim() : "";
  if (!msg || msg.length > 4000) throw new Error("Write a short commit message first.");
  if (!Array.isArray(files) || !files.length || files.length > 500) throw new Error("Tick at least one file to commit.");
  const rootReal = realOrResolve(folder);
  const safeFiles: string[] = [];
  const repoFiles: string[] = [];
  for (const f of files) {
    const s = safeRelPath(folder, f);
    const repoRel = relative(top, join(rootReal, ...s.split("/"))).replace(/\\/g, "/");
    if (!repoRel || repoRel.startsWith("..") || isAbsolute(repoRel)) throw new Error("Path must be inside this project.");
    safeFiles.push(s);
    repoFiles.push(repoRel);
  }
  const head = await revParse(top, "HEAD", opts);
  await runGit(top, ["--literal-pathspecs", "add", "-A", "--", ...repoFiles], { ...opts, optionalLocks: false, timeout: 15_000 });
  const commitArgs = head
    ? ["--literal-pathspecs", "commit", "--only", "-m", msg, "--", ...repoFiles]
    : ["commit", "-m", msg];
  await runGit(top, commitArgs, { ...opts, optionalLocks: false, timeout: 15_000 });
  const commit = await revParse(top, "HEAD", opts);
  if (!commit) throw new Error("Commit could not be read back.");
  return { commit, branch: await currentBranch(top, opts), files: safeFiles };
}

/** Pushes the current branch. Never forces. */
export async function pushBranch(folder: string, opts?: GitOpts): Promise<{ branch: string; remote: string }> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const branch = await currentBranch(top, opts);
  if (!branch) throw new Error("You are not on a branch. Check out a branch before pushing.");
  if (branch.startsWith("-") || branch.includes(" ") || branch.includes(":")) throw new Error("Branch name cannot be pushed safely.");
  const remotes = (await runGit(top, ["remote"], { ...opts, timeout: 5000 })).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!remotes.length) throw new Error("This project has no remote to push to.");
  const up = await runGit(top, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], { ...opts, allowFail: true, timeout: 5000 });
  const remote = remotes.includes("origin") ? "origin" : remotes[0];
  const args = up.code === 0 && up.stdout.trim()
    ? ["push"]
    : ["push", "-u", "--", remote, branch];
  await runGit(top, args, { ...opts, optionalLocks: false, timeout: 60_000 });
  return { branch, remote };
}

/** Opens a pull request via `gh pr create` and returns its HTTPS URL. */
export async function createPullRequest(
  folder: string,
  input: { title: string; body?: string; draft?: boolean },
  opts?: GitOpts,
): Promise<{ url: string }> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const title = typeof input?.title === "string" ? input.title.replace(/[\0\r\n]+/g, " ").trim() : "";
  if (!title || title.length > 256) throw new Error("Write a title for the pull request.");
  const body = typeof input?.body === "string" ? input.body.replace(/\0/g, "").slice(0, 16_000) : "";
  const args = ["pr", "create", "--title", title, "--body", body, ...(input?.draft === true ? ["--draft"] : [])];
  const res = await execBin(ghBin(opts), args, {
    cwd: top,
    env: buildEnv(opts?.env),
    timeout: 45_000,
    secrets: opts?.env?.secrets,
  });
  const match = res.stdout.match(/https:\/\/[^\s]+/);
  if (!match) throw new Error("GitHub did not return a pull request link.");
  return { url: checkSafeHttps(match[0]) };
}

/** Reads the current branch's pull request state and checks via `gh pr view`. */
export async function pullRequestState(folder: string, opts?: GitOpts): Promise<PrState | null> {
  const top = await repoRoot(folder, opts);
  if (!top) return null;
  const res = await execBin(
    ghBin(opts),
    ["pr", "view", "--json", "number,title,state,url,isDraft,mergeable,statusCheckRollup,headRefName,baseRefName"],
    { cwd: top, env: buildEnv(opts?.env), timeout: 20_000, secrets: opts?.env?.secrets, allowFail: true },
  );
  if (res.code !== 0) {
    if (/no pull requests found/i.test(res.stderr + res.stdout)) return null;
    throw new Error(cleanSecretText(res.stderr || res.stdout || "Could not read pull request.", opts?.env?.secrets));
  }
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(res.stdout) as Record<string, unknown>; }
  catch { throw new Error("GitHub returned unreadable pull request details."); }
  const rollup = Array.isArray(raw.statusCheckRollup) ? raw.statusCheckRollup : [];
  let passed = 0, failed = 0, pending = 0;
  const checks: PrCheck[] = rollup.slice(0, 60).map((item) => {
    const o = (item ?? {}) as Record<string, unknown>;
    const name = String(o.name ?? o.context ?? "Check").slice(0, 120);
    const state = String(o.status ?? o.state ?? "").toUpperCase();
    const conclusion = String(o.conclusion ?? "").toUpperCase();
    const rawUrl = typeof o.detailsUrl === "string" ? o.detailsUrl : typeof o.targetUrl === "string" ? o.targetUrl : "";
    let url = "";
    try { if (rawUrl) url = checkSafeHttps(rawUrl); } catch { /* ignore bad link */ }
    if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(conclusion) || state === "SUCCESS") passed++;
    else if (["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "ERROR"].includes(conclusion) || ["FAILURE", "ERROR"].includes(state)) failed++;
    else pending++;
    return { name, state, conclusion, url };
  });
  return {
    number: Number(raw.number) || 0,
    title: String(raw.title ?? "").slice(0, 256),
    state: String(raw.state ?? "").toUpperCase(),
    url: typeof raw.url === "string" ? checkSafeHttps(raw.url) : "",
    draft: raw.isDraft === true,
    mergeable: String(raw.mergeable ?? "").toUpperCase(),
    head: String(raw.headRefName ?? ""),
    base: String(raw.baseRefName ?? ""),
    passed,
    failed,
    pending,
    checks,
  };
}
