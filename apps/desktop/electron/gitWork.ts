import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { lstat, open } from "node:fs/promises";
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
  /** Optional visibility predicate for project-relative paths (e.g. hiding secret files). */
  filterPath?: (rel: string) => boolean;
}

export interface ChangedFile {
  path: string;
  /** Original project-relative path when a file was renamed or copied. */
  oldPath?: string;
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

export interface BaseDiff {
  baseRef: string | null;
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

export interface PushInfo {
  branch: string;
  commit: string;
  remote: string;
  remoteBranch: string;
  mainBranch: boolean;
  hasUpstream: boolean;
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
const MAX_UNTRACKED_COUNT = 200;
const CHECKPOINT_RE = /^refs\/xray\/checkpoints\/[A-Za-z0-9._-]{1,80}$/;
const HEX_OID_RE = /^[0-9a-f]{40,64}$/i;
const AUTHOR_ENV = {
  GIT_AUTHOR_NAME: "X-RAY",
  GIT_AUTHOR_EMAIL: "xray@local",
  GIT_COMMITTER_NAME: "X-RAY",
  GIT_COMMITTER_EMAIL: "xray@local",
};
const BASE_GIT_ARGS = ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false", "-c", "core.pager=cat"];
const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);

let emptyHooksDir: string | null = null;
function getEmptyHooksDir(): string {
  if (!emptyHooksDir || !existsSync(emptyHooksDir)) {
    emptyHooksDir = mkdtempSync(join(tmpdir(), "xray-hooks-"));
  }
  return emptyHooksDir;
}

function isSubPath(child: string, root: string): boolean {
  const c = norm(child), r = norm(root);
  return c === r || c.startsWith(r.endsWith(sep) ? r : r + sep);
}

function realOrResolve(p: string): string {
  try { return realpathSync.native ? realpathSync.native(p) : realpathSync(p); }
  catch { return resolve(p); }
}

function lstatOrNull(p: string) {
  try { return lstatSync(p); }
  catch { return null; }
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
  opts: {
    cwd: string;
    env: Record<string, string>;
    timeout?: number;
    maxBuffer?: number;
    stdin?: string | Buffer;
    secrets?: string[];
    allowFail?: boolean | number[];
  },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done, fail) => {
    const child = execFile(
      bin.file,
      [...bin.before, ...args],
      { cwd: opts.cwd, env: opts.env, windowsHide: true, shell: false, timeout: opts.timeout ?? 15_000, maxBuffer: opts.maxBuffer ?? MAX_BUFFER, encoding: "utf8" },
      (err, stdout, stderr) => {
        const out = String(stdout ?? ""), errText = String(stderr ?? "");
        if (!err) return done({ code: 0, stdout: out, stderr: errText });
        const meta = err as { code?: unknown; killed?: boolean; signal?: string | null };
        const numericExit = typeof meta.code === "number" && !meta.killed && !meta.signal;
        const allowed = numericExit && (opts.allowFail === true || (Array.isArray(opts.allowFail) && opts.allowFail.includes(meta.code as number)));
        if (allowed) return done({ code: meta.code as number, stdout: out, stderr: errText });
        if (meta.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
          return fail(new Error("The output was too large to show."));
        }
        if (meta.code === "ETIMEDOUT" || meta.killed) {
          return fail(new Error("Git took too long to answer."));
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

async function runGit(
  cwd: string,
  args: string[],
  opts?: GitOpts & {
    timeout?: number;
    extraEnv?: Record<string, string>;
    stdin?: string | Buffer;
    allowFail?: boolean | number[];
    optionalLocks?: boolean;
    /** Only commit and push run user hooks; everything else points core.hooksPath to an empty folder. */
    allowHooks?: boolean;
  },
) {
  const hookArgs = opts?.allowHooks ? [] : ["-c", `core.hooksPath=${getEmptyHooksDir()}`];
  return execBin(gitBin(opts), [...BASE_GIT_ARGS, ...hookArgs, ...args], {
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
    const st = lstatOrNull(cur);
    if (!st) break;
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
  const res = await runGit(folder, ["rev-parse", "--show-toplevel"], { ...opts, allowFail: [128], timeout: 5000 });
  if (res.code !== 0) {
    if (/not a git repository/i.test(res.stderr + res.stdout)) return null;
    throw new Error(cleanSecretText(res.stderr || res.stdout || "Could not check Git in this folder.", opts?.env?.secrets));
  }
  const top = res.stdout.replace(/\r?\n$/, "");
  return top ? realOrResolve(top) : null;
}

async function revParse(top: string, rev: string, opts?: GitOpts): Promise<string | null> {
  const res = await runGit(top, ["rev-parse", "--verify", "-q", rev], { ...opts, allowFail: [1, 128], timeout: 5000 });
  const hash = res.stdout.trim();
  return res.code === 0 && HEX_OID_RE.test(hash) ? hash : null;
}

async function currentBranch(top: string, opts?: GitOpts): Promise<string | null> {
  const res = await runGit(top, ["symbolic-ref", "--short", "-q", "HEAD"], { ...opts, allowFail: [1, 128], timeout: 5000 });
  const name = res.stdout.replace(/\r?\n$/, "");
  return res.code === 0 && name ? name : null;
}

async function defaultBranchName(top: string, opts?: GitOpts): Promise<string | null> {
  const sym = await runGit(top, ["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"], { ...opts, allowFail: [1, 128], timeout: 5000 });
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
    const mb = await runGit(top, ["merge-base", "HEAD", target], { ...opts, allowFail: [1, 128], timeout: 5000 });
    const base = mb.stdout.trim();
    if (mb.code === 0 && HEX_OID_RE.test(base) && base !== head) return base;
  }
  return head;
}

async function readLocalTextAsync(fullPath: string): Promise<{ text: string; binary: boolean } | null> {
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    const st = await lstat(fullPath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_FILE_BYTES) return null;
    fh = await open(fullPath, "r");
    const size = Math.min(st.size, MAX_FILE_BYTES);
    const buf = Buffer.alloc(size);
    let off = 0;
    while (off < size) {
      const { bytesRead } = await fh.read(buf, off, size - off, null);
      if (!bytesRead) break;
      off += bytesRead;
    }
    const slice = buf.subarray(0, off);
    if (slice.includes(0)) return { text: "", binary: true };
    return { text: slice.toString("utf8"), binary: false };
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => {});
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

/** Reads branch, remote, ahead/behind and changed files with bounded async line counts. */
export async function gitStatus(folder: string, opts?: GitOpts): Promise<GitStatusResult> {
  const empty: GitStatusResult = { isRepo: false, branch: null, head: null, baseRef: null, mainBranch: false, hasUpstream: false, hasRemote: false, ahead: 0, behind: 0, files: [], added: 0, removed: 0 };
  const top = await repoRoot(folder, opts);
  if (!top) return empty;
  const prefix = relFromTop(folder, top);
  const [branch, head, remotesRes, upRes, defBranch] = await Promise.all([
    currentBranch(top, opts),
    revParse(top, "HEAD", opts),
    runGit(top, ["remote"], { ...opts, timeout: 5000 }),
    runGit(top, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], { ...opts, allowFail: [1, 128], timeout: 5000 }),
    defaultBranchName(top, opts),
  ]);
  const hasRemote = remotesRes.code === 0 && remotesRes.stdout.trim().length > 0;
  const hasUpstream = upRes.code === 0 && upRes.stdout.trim().length > 0;
  let ahead = 0, behind = 0;
  if (hasUpstream && head) {
    const ab = await runGit(top, ["rev-list", "--left-right", "--count", "HEAD...@{u}"], { ...opts, allowFail: [1, 128], timeout: 5000 });
    const parts = ab.stdout.trim().split(/\s+/);
    if (ab.code === 0 && parts.length === 2) { ahead = Number(parts[0]) || 0; behind = Number(parts[1]) || 0; }
  }
  const mainBranch = branch === "main" || branch === "master" || (!!defBranch && branch === defBranch);
  const baseRef = await resolveBaseRef(top, head, branch, opts);

  const [statusRes, numstatRes] = await Promise.all([
    runGit(top, ["--literal-pathspecs", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=all", "--", prefix || "."], { ...opts, timeout: 10_000 }),
    head
      ? runGit(top, ["--literal-pathspecs", "diff", "--numstat", "--no-ext-diff", "--no-textconv", "-z", "--no-renames", "HEAD", "--", prefix || "."], { ...opts, timeout: 10_000 })
      : runGit(top, ["--literal-pathspecs", "diff", "--cached", "--numstat", "--no-ext-diff", "--no-textconv", "-z", "--no-renames", "--", prefix || "."], { ...opts, timeout: 10_000 }),
  ]);

  const counts = parseNumstatZ(numstatRes.stdout);
  const files: ChangedFile[] = [];
  const toCount: { item: ChangedFile; fullPath: string }[] = [];
  const fields = statusRes.stdout.split("\0");
  const subPrefix = prefix ? prefix + "/" : "";
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (!field || field.length < 4 || field[2] !== " ") continue;
    const code = field.slice(0, 2);
    const oldRepoRel = /[RC]/.test(code) ? fields[++i] ?? "" : "";
    const repoRel = field.slice(3);
    if (!repoRel || (subPrefix && !repoRel.startsWith(subPrefix))) continue;
    const displayPath = subPrefix ? repoRel.slice(subPrefix.length) : repoRel;
    if (!displayPath || displayPath.split("/").some((p) => p === ".." || p === "." || !p)) continue;
    const oldPath = oldRepoRel && (!subPrefix || oldRepoRel.startsWith(subPrefix))
      ? (subPrefix ? oldRepoRel.slice(subPrefix.length) : oldRepoRel)
      : undefined;
    // Filter hidden files before touching disk to count untracked content.
    if (opts?.filterPath && (!opts.filterPath(displayPath) || (oldPath && !opts.filterPath(oldPath)))) continue;
    const untracked = code === "??";
    const staged = !untracked && code[0] !== " ";
    const deleted = code.includes("D");
    const c = untracked ? undefined : counts.get(repoRel);
    const item: ChangedFile = {
      path: displayPath,
      ...(oldPath ? { oldPath } : {}),
      code: code.trim() || "M",
      staged,
      untracked,
      deleted,
      added: c?.added ?? 0,
      removed: c?.removed ?? 0,
      binary: c?.binary ?? false,
    };
    files.push(item);
    if (untracked && toCount.length < MAX_UNTRACKED_COUNT) {
      toCount.push({ item, fullPath: join(top, ...repoRel.split("/")) });
    }
  }

  // Bounded concurrency async line counting for at most 200 visible untracked files.
  for (let i = 0; i < toCount.length; i += 8) {
    await Promise.all(
      toCount.slice(i, i + 8).map(async ({ item, fullPath }) => {
        const read = await readLocalTextAsync(fullPath);
        if (read) {
          item.added = read.binary ? 0 : countTextLines(read.text);
          item.binary = read.binary;
        }
      }),
    );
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
  const st = lstatOrNull(full);
  if (st?.isDirectory()) throw new Error("Choose a file, not a folder.");
  if (st?.isSymbolicLink()) throw new Error("Symbolic links are not allowed.");
  const repoRel = relative(top, full).replace(/\\/g, "/");
  if (!repoRel || repoRel.startsWith("..") || isAbsolute(repoRel)) throw new Error("Path must be inside this project.");

  const head = await revParse(top, "HEAD", opts);
  const branch = await currentBranch(top, opts);
  let targetRev: string | null = head;
  if (mode === "checkpoint") {
    targetRev = checkCheckpointRef(opts?.ref);
    if (!(await revParse(top, `${targetRev}^{commit}`, opts))) throw new Error("Checkpoint not found.");
  } else if (mode === "base") {
    targetRev = await resolveBaseRef(top, head, branch, opts);
  }

  const isUntracked = !!(await runGit(top, ["--literal-pathspecs", "ls-files", "--others", "--exclude-standard", "-z", "--", repoRel], { ...opts, timeout: 5000 })).stdout;
  if (isUntracked) {
    // Against a checkpoint, compare checkpoint blob with the working-tree file via a temporary index.
    if (mode === "checkpoint" && targetRev) {
      const inCp = await runGit(top, ["--literal-pathspecs", "cat-file", "-e", `${targetRev}:${repoRel}`], { ...opts, allowFail: [1, 128], timeout: 5000 });
      if (inCp.code === 0) {
        const dir = mkdtempSync(join(tmpdir(), "xray-df-"));
        const indexFile = join(dir, "index");
        const extraEnv = { GIT_INDEX_FILE: indexFile };
        try {
          await runGit(top, ["read-tree", targetRev], { ...opts, extraEnv, optionalLocks: false, timeout: 10_000 });
          await runGit(top, ["--literal-pathspecs", "add", "-A", "--", repoRel], { ...opts, extraEnv, optionalLocks: false, timeout: 10_000 });
          const res = await runGit(top, ["--literal-pathspecs", "diff", "--cached", "--no-color", "--unified=3", "--no-ext-diff", "--no-textconv", targetRev, "--", repoRel], { ...opts, extraEnv, optionalLocks: false, timeout: 10_000 });
          return parseDiff(safe, res.stdout);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    }
    const read = await readLocalTextAsync(full);
    if (!read || read.binary || !read.text) return parseDiff(safe, "");
    const rows = read.text.replace(/\r?\n$/, "").split(/\r?\n/);
    return parseDiff(safe, `@@ -0,0 +1,${rows.length} @@\n+${rows.join("\n+")}`);
  }

  if (!targetRev) {
    const res = await runGit(top, ["--literal-pathspecs", "diff", "--cached", "--no-color", "--unified=3", "--no-ext-diff", "--no-textconv", "--", repoRel], { ...opts, timeout: 10_000 });
    return parseDiff(safe, res.stdout);
  }
  const res = await runGit(top, ["--literal-pathspecs", "diff", "--no-color", "--unified=3", "--no-ext-diff", "--no-textconv", targetRev, "--", repoRel], { ...opts, timeout: 10_000 });
  return parseDiff(safe, res.stdout);
}

async function writeTempIndexTree(top: string, base: string | null, opts?: GitOpts, prefix = ""): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "xray-idx-"));
  const indexFile = join(dir, "index");
  const extraEnv = { GIT_INDEX_FILE: indexFile };
  try {
    if (prefix) {
      const baseHasPrefix = base ? !!(await revParse(top, `${base}:${prefix}`, opts)) : false;
      if (base && baseHasPrefix) {
        await runGit(top, ["read-tree", `--prefix=${prefix}/`, `${base}:${prefix}`], { ...opts, extraEnv, optionalLocks: false, timeout: 15_000 });
      }
      if (baseHasPrefix || existsSync(join(top, ...prefix.split("/")))) {
        await runGit(top, ["--literal-pathspecs", "add", "-A", "--", prefix], { ...opts, extraEnv, optionalLocks: false, timeout: 20_000 });
      }
    } else {
      if (base) await runGit(top, ["read-tree", base], { ...opts, extraEnv, optionalLocks: false, timeout: 15_000 });
      await runGit(top, ["add", "-A", "--", "."], { ...opts, extraEnv, optionalLocks: false, timeout: 20_000 });
    }
    const treeRes = await runGit(top, ["write-tree"], { ...opts, extraEnv, optionalLocks: false, timeout: 15_000 });
    const tree = treeRes.stdout.trim();
    if (!HEX_OID_RE.test(tree)) throw new Error("Could not snapshot project files.");
    return tree;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Snapshots non-ignored working tree files inside `folder` using a temporary GIT_INDEX_FILE,
 * commits the tree, and stores it under refs/xray/checkpoints/<time>.
 * Leaves the user's index, branch, files and sibling folders untouched.
 */
export async function snapshotTree(
  folder: string,
  opts?: GitOpts & { label?: string },
): Promise<{ commit: string; base: string | null; ref: string }> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const prefix = relFromTop(folder, top);
  const base = await revParse(top, "HEAD", opts);
  const tree = await writeTempIndexTree(top, base, opts, prefix);
  const label = (opts?.label ?? "Checkpoint").replace(/[\0\r\n]+/g, " ").trim().slice(0, 120) || "Checkpoint";
  const commitArgs = ["commit-tree", tree, ...(base ? ["-p", base] : []), "-m", label];
  const commitRes = await runGit(top, commitArgs, { ...opts, extraEnv: AUTHOR_ENV, optionalLocks: false, timeout: 10_000 });
  const commit = commitRes.stdout.trim();
  if (!HEX_OID_RE.test(commit)) throw new Error("Could not save checkpoint.");
  const id = `${Date.now()}-${randomBytes(3).toString("hex")}`;
  const ref = `${CHECKPOINT_PREFIX}${id}`;
  await runGit(top, ["update-ref", "--no-deref", ref, commit], { ...opts, optionalLocks: false, timeout: 5000 });
  return { commit, base, ref };
}

function refTimeMs(id: string, fallbackSec: number): number {
  const m = /^(\d{10,16})(?:-|$)/.exec(id);
  return m ? Number(m[1]) : fallbackSec * 1000;
}

/** Lists non-symbolic checkpoints newest first. */
export async function listCheckpoints(folder: string, opts?: GitOpts): Promise<CheckpointInfo[]> {
  const top = await repoRoot(folder, opts);
  if (!top) return [];
  const res = await runGit(
    top,
    ["for-each-ref", CHECKPOINT_PREFIX, "--format=%(refname)%00%(objectname)%00%(creatordate:unix)%00%(contents:subject)%00%(parent)%00%(symref)%01"],
    { ...opts, timeout: 8000 },
  );
  if (!res.stdout) return [];
  const items: CheckpointInfo[] = [];
  for (const row of res.stdout.split("\x01")) {
    const clean = row.replace(/^\r?\n/, "");
    if (!clean) continue;
    const [ref = "", commit = "", unix = "0", label = "", parent = "", symref = ""] = clean.split("\0");
    // Exclude symbolic refs so checkpoint management can never follow them to real branches.
    if (symref.trim()) continue;
    if (!CHECKPOINT_RE.test(ref) || !HEX_OID_RE.test(commit)) continue;
    const id = ref.slice(CHECKPOINT_PREFIX.length);
    const base = parent.trim().split(/\s+/)[0] || null;
    items.push({ ref, id, commit, base: base && HEX_OID_RE.test(base) ? base : null, at: refTimeMs(id, Number(unix) || 0), label: label.trim() || "Checkpoint" });
  }
  return items.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
}

/** Deletes checkpoints older than the newest `keep` entries in a single batched update-ref call. */
export async function pruneCheckpoints(folder: string, keep = 20, opts?: GitOpts): Promise<number> {
  const top = await repoRoot(folder, opts);
  if (!top) return 0;
  const list = await listCheckpoints(top, opts);
  const drop = list.slice(Math.max(0, keep));
  if (!drop.length) return 0;
  const stdin = drop.map((cp) => `delete ${cp.ref}\0${cp.commit}\0`).join("");
  await runGit(top, ["update-ref", "--no-deref", "--stdin", "-z"], { ...opts, stdin, optionalLocks: false, timeout: 10_000 });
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

async function diffTrees(folder: string, top: string, fromRev: string, opts?: GitOpts): Promise<{ files: ChangedFile[]; added: number; removed: number }> {
  const head = await revParse(top, "HEAD", opts);
  const prefix = relFromTop(folder, top);
  const currentTree = await writeTempIndexTree(top, head, opts, prefix);
  const pathArgs = prefix ? ["--", prefix] : [];
  const [statRes, nameRes] = await Promise.all([
    runGit(top, ["--literal-pathspecs", "diff-tree", "-r", "--numstat", "--no-ext-diff", "--no-textconv", "-z", "--no-renames", fromRev, currentTree, ...pathArgs], { ...opts, timeout: 15_000 }),
    runGit(top, ["--literal-pathspecs", "diff-tree", "-r", "--name-status", "--no-ext-diff", "--no-textconv", "-z", "--no-renames", fromRev, currentTree, ...pathArgs], { ...opts, timeout: 15_000 }),
  ]);
  const counts = parseNumstatZ(statRes.stdout);
  const files: ChangedFile[] = [];
  const fields = nameRes.stdout.split("\0");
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
    files,
    added: files.reduce((s, f) => s + f.added, 0),
    removed: files.reduce((s, f) => s + f.removed, 0),
  };
}

/** Compares a checkpoint against the current working tree (including untracked non-ignored files). */
export async function diffCheckpoint(folder: string, ref: string, opts?: GitOpts): Promise<CheckpointDiff> {
  const validRef = checkCheckpointRef(ref);
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const target = await revParse(top, `${validRef}^{commit}`, opts);
  if (!target) throw new Error("Checkpoint not found.");
  const diff = await diffTrees(folder, top, target, opts);
  return { ref: validRef, ...diff };
}

/** Compares the branch point (merge base) against the current working tree including untracked files. */
export async function diffBase(folder: string, opts?: GitOpts): Promise<BaseDiff> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const head = await revParse(top, "HEAD", opts);
  const branch = await currentBranch(top, opts);
  const baseRef = await resolveBaseRef(top, head, branch, opts);
  if (!baseRef) return { baseRef: null, files: [], added: 0, removed: 0 };
  const diff = await diffTrees(folder, top, baseRef, opts);
  return { baseRef, ...diff };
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

interface SafetyEntry {
  mode: string;
  oid: string;
}

interface RestoreItem {
  repoRel: string;
  displayPath: string;
  oldMode: string;
  newMode: string;
  status: string;
}

function assertAncestorsSafe(folderReal: string, displayPath: string, deleteSet: Set<string>, safetyBlobs: Map<string, SafetyEntry>, subPrefix: string, allowFileBlocker: boolean) {
  const parts = displayPath.split("/");
  let cur = folderReal;
  for (let i = 0; i < parts.length - 1; i++) {
    cur = join(cur, parts[i]);
    const st = lstatOrNull(cur);
    if (!st) break;
    if (st.isSymbolicLink()) throw new Error(`Cannot go back because ${parts.slice(0, i + 1).join("/")} is a symbolic link.`);
    const rel = parts.slice(0, i + 1).join("/");
    const repoRel = subPrefix + rel;
    if (st.isDirectory()) {
      if (lstatOrNull(join(cur, ".git"))) {
        throw new Error(`Cannot go back because ${rel} is another repository.`);
      }
    } else {
      if (!allowFileBlocker || !safetyBlobs.has(repoRel) || !deleteSet.has(repoRel)) {
        throw new Error(`Cannot go back because ${rel} is in the way and is not in the safety checkpoint.`);
      }
    }
  }
}

function collectDirConflicts(
  dirFull: string,
  dirRepoRel: string,
  subPrefix: string,
  safetyBlobs: Map<string, SafetyEntry>,
  deleteSet: Set<string>,
  outFiles: string[],
) {
  if (lstatOrNull(join(dirFull, ".git"))) {
    const shown = subPrefix && dirRepoRel.startsWith(subPrefix) ? dirRepoRel.slice(subPrefix.length) : dirRepoRel;
    throw new Error(`Cannot go back because ${shown} is another repository.`);
  }
  for (const name of readdirSync(dirFull)) {
    const childFull = join(dirFull, name);
    const childRepoRel = `${dirRepoRel}/${name}`;
    const shown = subPrefix && childRepoRel.startsWith(subPrefix) ? childRepoRel.slice(subPrefix.length) : childRepoRel;
    if (name.toLowerCase() === ".git") {
      throw new Error(`Cannot go back because ${shown} belongs to another repository.`);
    }
    const st = lstatSync(childFull);
    if (st.isSymbolicLink()) {
      throw new Error(`Cannot go back because ${shown} is a symbolic link.`);
    }
    if (st.isDirectory()) {
      collectDirConflicts(childFull, childRepoRel, subPrefix, safetyBlobs, deleteSet, outFiles);
      continue;
    }
    if (!safetyBlobs.has(childRepoRel)) {
      throw new Error(`Cannot go back because ${shown} is not in the safety checkpoint.`);
    }
    if (!deleteSet.has(childRepoRel)) {
      throw new Error(`Cannot go back because ${shown} would be removed by replacing its folder.`);
    }
    outFiles.push(childRepoRel);
  }
}

async function hashWorkingFile(top: string, repoRel: string, fullPath: string, opts?: GitOpts): Promise<string> {
  const res = await runGit(top, ["hash-object", `--path=${repoRel}`, "--", fullPath], { ...opts, timeout: 10_000 });
  return res.stdout.trim();
}

/**
 * Restores files inside `folder` to a checkpoint without changing branch, index or sibling folders.
 * Always saves a safety checkpoint first, preflights every destination before mutating,
 * prepares replacement files in a temp directory, writes first, deletes after, and rolls back on error.
 */
export async function restoreCheckpoint(
  folder: string,
  ref: string,
  opts?: GitOpts & { keep?: number },
): Promise<RestoreResult> {
  const validRef = checkCheckpointRef(ref);
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const folderReal = realOrResolve(folder);
  const prefix = relFromTop(folderReal, top);
  const subPrefix = prefix ? prefix + "/" : "";
  const target = await revParse(top, `${validRef}^{commit}`, opts);
  if (!target) throw new Error("Checkpoint not found.");

  const safety = await makeCheckpoint(folderReal, { ...opts, label: "Before restore" });
  const pathArgs = prefix ? ["--", prefix] : [];

  const [safetyTreeRes, diffRes] = await Promise.all([
    runGit(top, ["--literal-pathspecs", "ls-tree", "-r", "-z", safety.commit, ...pathArgs], { ...opts, timeout: 15_000 }),
    runGit(top, ["--literal-pathspecs", "diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-ext-diff", "--no-textconv", safety.commit, target, ...pathArgs], { ...opts, timeout: 15_000 }),
  ]);

  const safetyBlobs = new Map<string, SafetyEntry>();
  const safetyGitlinks = new Set<string>();
  for (const row of safetyTreeRes.stdout.split("\0")) {
    if (!row) continue;
    const m = /^(\d{6}) (?:blob|commit|tree) ([0-9a-f]{40,64})\t(.*)$/i.exec(row);
    if (!m) continue;
    const [, mode, oid, repoRel] = m;
    if (subPrefix && !repoRel.startsWith(subPrefix)) continue;
    safetyBlobs.set(repoRel, { mode, oid });
    if (mode === "160000") safetyGitlinks.add(repoRel);
  }

  const toDelete: RestoreItem[] = [];
  const toRestore: RestoreItem[] = [];
  const fields = diffRes.stdout.split("\0");
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const header = fields[i], repoRel = fields[i + 1];
    if (!header || !repoRel) continue;
    if (subPrefix && !repoRel.startsWith(subPrefix)) continue;
    const m = /^:(\d{6}) (\d{6}) [0-9a-f]+ [0-9a-f]+ ([ADMT])$/.exec(header);
    if (!m) continue;
    const [, oldMode, newMode, status] = m;
    const displayPath = subPrefix ? repoRel.slice(subPrefix.length) : repoRel;
    if (!displayPath) continue;
    if (oldMode === "160000" || newMode === "160000") {
      throw new Error(`Cannot go back because submodule ${displayPath} changed.`);
    }
    if (oldMode === "120000" || newMode === "120000") {
      throw new Error(`Cannot go back because ${displayPath} is a symbolic link.`);
    }
    safeRelPath(folderReal, displayPath);
    for (const gl of safetyGitlinks) {
      if (repoRel === gl || repoRel.startsWith(gl + "/") || gl.startsWith(repoRel + "/")) {
        const shownGl = subPrefix && gl.startsWith(subPrefix) ? gl.slice(subPrefix.length) : gl;
        throw new Error(`Cannot go back because ${displayPath} overlaps submodule ${shownGl}.`);
      }
    }
    const item: RestoreItem = { repoRel, displayPath, oldMode, newMode, status };
    if (status === "D") toDelete.push(item);
    else toRestore.push(item);
  }

  if (!toDelete.length && !toRestore.length) {
    return { restored: true, safetyRef: safety.ref, changed: 0, deleted: 0, restoredCount: 0 };
  }

  const deleteSet = new Set(toDelete.map((x) => x.repoRel));
  const blockerDeletes = new Set<string>();

  // Preflight every destination before building or modifying anything.
  for (const item of toRestore) {
    assertAncestorsSafe(folderReal, item.displayPath, deleteSet, safetyBlobs, subPrefix, true);
    const full = join(top, ...item.repoRel.split("/"));
    const st = lstatOrNull(full);
    if (!st) continue;
    if (st.isSymbolicLink()) {
      throw new Error(`Cannot go back because ${item.displayPath} is a symbolic link.`);
    }
    if (st.isDirectory()) {
      const inside: string[] = [];
      collectDirConflicts(full, item.repoRel, subPrefix, safetyBlobs, deleteSet, inside);
      for (const rel of inside) blockerDeletes.add(rel);
      continue;
    }
    if (!safetyBlobs.has(item.repoRel)) {
      throw new Error(`Cannot go back because ${item.displayPath} is not in the safety checkpoint.`);
    }
  }
  for (const item of toDelete) {
    assertAncestorsSafe(folderReal, item.displayPath, deleteSet, safetyBlobs, subPrefix, false);
    const full = join(top, ...item.repoRel.split("/"));
    const st = lstatOrNull(full);
    if (!st) continue;
    if (st.isSymbolicLink()) {
      throw new Error(`Cannot go back because ${item.displayPath} is a symbolic link.`);
    }
    if (st.isDirectory()) {
      collectDirConflicts(full, item.repoRel, subPrefix, safetyBlobs, deleteSet, []);
      continue;
    }
    if (!safetyBlobs.has(item.repoRel)) {
      throw new Error(`Cannot go back because ${item.displayPath} is not in the safety checkpoint.`);
    }
  }

  // Stage all replacement files outside the working tree before touching any project file.
  const tmpRoot = mkdtempSync(join(tmpdir(), "xray-rst-"));
  const indexFile = join(tmpRoot, "index");
  const stageDir = join(tmpRoot, "stage");
  const backupDir = join(tmpRoot, "backup");
  mkdirSync(stageDir, { recursive: true });
  mkdirSync(backupDir, { recursive: true });

  const backedUp = new Map<string, { full: string; backupPath: string | null; existed: boolean }>();
  const touchedDirs = new Set<string>();

  const backupAndRemoveFile = async (repoRel: string, displayPath: string) => {
    if (backedUp.has(repoRel)) return;
    assertAncestorsSafe(folderReal, displayPath, deleteSet, safetyBlobs, subPrefix, true);
    const full = join(top, ...repoRel.split("/"));
    const st = lstatOrNull(full);
    if (!st) {
      backedUp.set(repoRel, { full, backupPath: null, existed: false });
      return;
    }
    if (st.isSymbolicLink()) throw new Error(`Cannot go back because ${displayPath} became a symbolic link.`);
    if (st.isDirectory()) throw new Error(`Cannot go back because ${displayPath} changed to a folder.`);
    const entry = safetyBlobs.get(repoRel);
    if (!entry) throw new Error(`Cannot go back because ${displayPath} is not in the safety checkpoint.`);
    const nowOid = await hashWorkingFile(top, repoRel, full, opts);
    if (nowOid !== entry.oid) {
      throw new Error(`Cannot go back because ${displayPath} changed while restoring.`);
    }
    const backupPath = join(backupDir, `${backedUp.size}.bak`);
    copyFileSync(full, backupPath);
    rmSync(full, { force: true });
    backedUp.set(repoRel, { full, backupPath, existed: true });
    touchedDirs.add(dirname(full));
  };

  try {
    if (toRestore.length) {
      const extraEnv = { GIT_INDEX_FILE: indexFile };
      await runGit(top, ["read-tree", target], { ...opts, extraEnv, optionalLocks: false, timeout: 15_000 });
      const checkoutPrefix = stageDir.replace(/\\/g, "/") + "/";
      await runGit(top, ["checkout-index", `--prefix=${checkoutPrefix}`, "-f", "-z", "--stdin"], {
        ...opts,
        extraEnv,
        optionalLocks: false,
        timeout: 20_000,
        stdin: toRestore.map((x) => x.repoRel).join("\0") + "\0",
      });
      for (const item of toRestore) {
        const stagedPath = join(stageDir, ...item.repoRel.split("/"));
        if (!existsSync(stagedPath)) throw new Error(`Could not prepare ${item.displayPath} for restore.`);
      }
    }

    // Write replacement files first, checking each destination against the safety tree right before mutation.
    for (const item of toRestore) {
      const parts = item.displayPath.split("/");
      let cur = folderReal;
      for (let i = 0; i < parts.length - 1; i++) {
        cur = join(cur, parts[i]);
        const ancRel = parts.slice(0, i + 1).join("/");
        const ancRepoRel = subPrefix + ancRel;
        const st = lstatOrNull(cur);
        if (!st) continue;
        if (st.isSymbolicLink()) throw new Error(`Cannot go back because ${ancRel} became a symbolic link.`);
        if (st.isDirectory()) {
          if (lstatOrNull(join(cur, ".git"))) throw new Error(`Cannot go back because ${ancRel} is another repository.`);
          continue;
        }
        if (!deleteSet.has(ancRepoRel) || !safetyBlobs.has(ancRepoRel)) {
          throw new Error(`Cannot go back because ${ancRel} is in the way and is not in the safety checkpoint.`);
        }
        await backupAndRemoveFile(ancRepoRel, ancRel);
      }

      const full = join(top, ...item.repoRel.split("/"));
      const st = lstatOrNull(full);
      if (st?.isSymbolicLink()) throw new Error(`Cannot go back because ${item.displayPath} became a symbolic link.`);
      if (st?.isDirectory()) {
        const inside: string[] = [];
        collectDirConflicts(full, item.repoRel, subPrefix, safetyBlobs, deleteSet, inside);
        for (const childRepoRel of inside) {
          const childDisplay = subPrefix ? childRepoRel.slice(subPrefix.length) : childRepoRel;
          await backupAndRemoveFile(childRepoRel, childDisplay);
        }
        rmSync(full, { recursive: true, force: true });
        if (!backedUp.has(item.repoRel)) {
          backedUp.set(item.repoRel, { full, backupPath: null, existed: false });
        }
      } else if (st) {
        const entry = safetyBlobs.get(item.repoRel);
        if (!entry) throw new Error(`Cannot go back because ${item.displayPath} appeared after the safety checkpoint.`);
        const nowOid = await hashWorkingFile(top, item.repoRel, full, opts);
        if (nowOid !== entry.oid) {
          throw new Error(`Cannot go back because ${item.displayPath} changed while restoring.`);
        }
        if (!backedUp.has(item.repoRel)) {
          const backupPath = join(backupDir, `${backedUp.size}.bak`);
          copyFileSync(full, backupPath);
          backedUp.set(item.repoRel, { full, backupPath, existed: true });
        }
      } else {
        if (!backedUp.has(item.repoRel)) {
          backedUp.set(item.repoRel, { full, backupPath: null, existed: false });
        }
      }

      mkdirSync(dirname(full), { recursive: true });
      const stagedPath = join(stageDir, ...item.repoRel.split("/"));
      const tempDest = join(dirname(full), `.xray-tmp-${randomBytes(4).toString("hex")}`);
      copyFileSync(stagedPath, tempDest);
      try {
        renameSync(tempDest, full);
      } catch (e) {
        rmSync(tempDest, { force: true });
        throw e;
      }
    }

    // Delete files after all replacement files have been written.
    for (const item of toDelete) {
      if (blockerDeletes.has(item.repoRel) || backedUp.has(item.repoRel)) continue;
      await backupAndRemoveFile(item.repoRel, item.displayPath);
    }

    for (const dir of touchedDirs) removeEmptyParents(join(dir, "_"), folderReal);
  } catch (err) {
    // Roll back every file changed or removed during this restore.
    const entries = [...backedUp.values()].reverse();
    for (const entry of entries) {
      try {
        if (!entry.existed) {
          rmSync(entry.full, { force: true });
          removeEmptyParents(entry.full, folderReal);
        } else if (entry.backupPath && existsSync(entry.backupPath)) {
          mkdirSync(dirname(entry.full), { recursive: true });
          copyFileSync(entry.backupPath, entry.full);
        }
      } catch {
        // Continue rolling back remaining entries.
      }
    }
    throw err;
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }

  return { restored: true, safetyRef: safety.ref, changed: toDelete.length + toRestore.length, deleted: toDelete.length, restoredCount: toRestore.length };
}

/** Stages and commits only the chosen files with a message. Restores the index on failure. */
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
  const prefix = relFromTop(rootReal, top);
  const subPrefix = prefix ? prefix + "/" : "";
  const safeFiles: string[] = [];
  const repoFiles: string[] = [];
  for (const f of files) {
    const s = safeRelPath(rootReal, f);
    if (opts?.filterPath && !opts.filterPath(s)) throw new Error("Sensitive files cannot be committed from Changes.");
    const full = join(rootReal, ...s.split("/"));
    const st = lstatOrNull(full);
    if (st?.isDirectory()) throw new Error("Choose individual files, not folders.");
    if (st?.isSymbolicLink()) throw new Error("Symbolic links cannot be committed here.");
    const repoRel = relative(top, full).replace(/\\/g, "/");
    if (!repoRel || repoRel.startsWith("..") || isAbsolute(repoRel)) throw new Error("Path must be inside this project.");
    // Reject deleted-directory pathspecs that would match nested tracked entries.
    const nested = await runGit(top, ["--literal-pathspecs", "ls-files", "--cached", "-z", "--", `${repoRel}/`], { ...opts, timeout: 5000 });
    if (nested.stdout) throw new Error("Choose individual files, not folders.");
    safeFiles.push(s);
    repoFiles.push(repoRel);
  }

  const head = await revParse(top, "HEAD", opts);
  const selectedRepoSet = new Set(repoFiles);
  const commitPathspecs = [...repoFiles];

  if (!head) {
    // On an unborn branch, refuse if any non-selected files are already staged.
    const stagedRes = await runGit(top, ["ls-files", "--cached", "-z"], { ...opts, timeout: 5000 });
    const otherStaged = stagedRes.stdout.split("\0").filter((p) => p && !selectedRepoSet.has(p));
    if (otherStaged.length) {
      throw new Error("Other files are already staged in this new repository. Unstage or commit them first.");
    }
  } else {
    // Include original paths of staged renames so both sides of a rename commit together.
    const renRes = await runGit(top, ["diff", "--cached", "--name-status", "-z", "-M"], { ...opts, timeout: 5000 });
    const fields = renRes.stdout.split("\0");
    for (let i = 0; i < fields.length; i++) {
      const status = fields[i];
      if (!status) continue;
      if (status[0] === "R" || status[0] === "C") {
        const oldRepo = fields[++i] ?? "";
        const newRepo = fields[++i] ?? "";
        if (status[0] === "R" && selectedRepoSet.has(newRepo) && oldRepo && !selectedRepoSet.has(oldRepo)) {
          if (subPrefix && !oldRepo.startsWith(subPrefix)) {
            throw new Error("Cannot commit a rename whose original file is outside this project.");
          }
          const oldDisplay = subPrefix ? oldRepo.slice(subPrefix.length) : oldRepo;
          if (opts?.filterPath && !opts.filterPath(oldDisplay)) {
            throw new Error("Sensitive files cannot be committed from Changes.");
          }
          commitPathspecs.push(oldRepo);
        }
      } else {
        i++;
      }
    }
  }

  // Save a copy of the real index so a failed commit puts it back as it was.
  const indexRel = (await runGit(top, ["rev-parse", "--git-path", "index"], { ...opts, timeout: 5000 })).stdout.trim();
  const indexPath = isAbsolute(indexRel) ? indexRel : resolve(top, indexRel);
  const indexExisted = existsSync(indexPath);
  const indexBackup = indexExisted ? readFileSync(indexPath) : null;

  try {
    await runGit(top, ["--literal-pathspecs", "add", "-A", "--", ...repoFiles], { ...opts, optionalLocks: false, timeout: 15_000 });
    const commitArgs = head
      ? ["--literal-pathspecs", "commit", "--only", "-m", msg, "--", ...commitPathspecs]
      : ["commit", "-m", msg];
    await runGit(top, commitArgs, { ...opts, allowHooks: true, optionalLocks: false, timeout: 15_000 });
  } catch (err) {
    try {
      if (indexExisted && indexBackup) {
        const tmpIdx = join(dirname(indexPath), `.xray-idx-${randomBytes(4).toString("hex")}`);
        writeFileSync(tmpIdx, indexBackup);
        try { renameSync(tmpIdx, indexPath); }
        catch {
          rmSync(tmpIdx, { force: true });
          writeFileSync(indexPath, indexBackup);
        }
      } else if (!indexExisted) {
        rmSync(indexPath, { force: true });
      }
    } catch {
      // Best-effort index restore.
    }
    throw err;
  }

  const commit = await revParse(top, "HEAD", opts);
  if (!commit) throw new Error("Commit could not be read back.");
  return { commit, branch: await currentBranch(top, opts), files: safeFiles };
}

/** Resolves the exact branch, commit and remote target that push will use. */
export async function pushInfo(folder: string, opts?: GitOpts): Promise<PushInfo> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const branch = await currentBranch(top, opts);
  if (!branch) throw new Error("You are not on a branch. Check out a branch before pushing.");
  if (branch.includes(":") || /[\0\r\n]/.test(branch)) throw new Error("Branch name cannot be pushed safely.");
  const commit = await revParse(top, "HEAD", opts);
  if (!commit) throw new Error("There is no commit to push yet.");

  const [upRemoteRes, upMergeRes, remotesRes, defBranch] = await Promise.all([
    runGit(top, ["config", "--get", `branch.${branch}.remote`], { ...opts, allowFail: [1], timeout: 5000 }),
    runGit(top, ["config", "--get", `branch.${branch}.merge`], { ...opts, allowFail: [1], timeout: 5000 }),
    runGit(top, ["remote"], { ...opts, timeout: 5000 }),
    defaultBranchName(top, opts),
  ]);
  const remotes = remotesRes.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!remotes.length) throw new Error("This project has no remote to push to.");

  const cfgRemote = upRemoteRes.code === 0 ? upRemoteRes.stdout.trim() : "";
  const cfgMerge = upMergeRes.code === 0 ? upMergeRes.stdout.trim() : "";
  const hasUpstream = !!(cfgRemote && cfgMerge.startsWith("refs/heads/"));
  const remote = hasUpstream ? cfgRemote : remotes.includes("origin") ? "origin" : remotes[0];
  if (!remote || remote.includes("=") || /[\0\r\n]/.test(remote)) throw new Error("Remote name cannot be pushed safely.");
  const remoteBranch = hasUpstream ? cfgMerge.slice("refs/heads/".length) : branch;
  if (!remoteBranch || remoteBranch.includes(":") || /[\0\r\n]/.test(remoteBranch)) throw new Error("Upstream branch name cannot be pushed safely.");

  const mainBranch = branch === "main" || branch === "master" || (!!defBranch && branch === defBranch);
  return { branch, commit, remote, remoteBranch, mainBranch, hasUpstream };
}

/** Pushes the current branch with an explicit non-forcing refspec and mirror disabled. */
export async function pushBranch(
  folder: string,
  opts?: GitOpts & { expectedBranch?: string; expectedCommit?: string; expectedRemote?: string },
): Promise<{ branch: string; remote: string }> {
  const top = await repoRoot(folder, opts);
  if (!top) throw new Error("This folder is not a Git project.");
  const info = await pushInfo(folder, opts);
  if (opts?.expectedBranch !== undefined && info.branch !== opts.expectedBranch) {
    throw new Error("The branch changed while you were confirming. Try again.");
  }
  if (opts?.expectedRemote !== undefined && info.remote !== opts.expectedRemote) {
    throw new Error("The remote changed while you were confirming. Try again.");
  }
  if (opts?.expectedCommit !== undefined && info.commit !== opts.expectedCommit) {
    throw new Error("A new commit was made while you were confirming. Try again.");
  }

  const srcRef = opts?.expectedCommit && HEX_OID_RE.test(opts.expectedCommit)
    ? opts.expectedCommit
    : `refs/heads/${info.branch}`;
  const refspec = `${srcRef}:refs/heads/${info.remoteBranch}`;
  if (refspec.startsWith("+")) throw new Error("Refusing to force push.");

  await runGit(
    top,
    ["-c", `remote.${info.remote}.mirror=false`, "push", "--", info.remote, refspec],
    { ...opts, allowHooks: true, optionalLocks: false, timeout: 60_000 },
  );

  // Set upstream after the first push so the refspec stays explicit and never uses +.
  if (!info.hasUpstream) {
    const up = await runGit(top, ["branch", `--set-upstream-to=${info.remote}/${info.remoteBranch}`, "--", info.branch], { ...opts, allowFail: [1, 128], optionalLocks: false, timeout: 5000 });
    if (up.code !== 0) {
      await runGit(top, ["config", `branch.${info.branch}.remote`, info.remote], { ...opts, optionalLocks: false, timeout: 5000 });
      await runGit(top, ["config", `branch.${info.branch}.merge`, `refs/heads/${info.remoteBranch}`], { ...opts, optionalLocks: false, timeout: 5000 });
    }
  }
  return { branch: info.branch, remote: info.remote };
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
    { cwd: top, env: buildEnv(opts?.env), timeout: 20_000, secrets: opts?.env?.secrets, allowFail: [1] },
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
  const checks: PrCheck[] = [];
  // Count every check in the rollup; limit only the returned detail list.
  for (const item of rollup) {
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
    if (checks.length < 60) checks.push({ name, state, conclusion, url });
  }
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
