import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";

const rules = [
  ["private key", /BEGIN (?:[A-Z0-9-]+ )*PRIVATE KEY/],
  ["API key", /sk-(?:ant-|proj-)?[\w-]{12,}/],
  ["GitHub credential", /(?:gh[pousr]_|github_pat_)\w{20,}/],
  ["AWS access ID", /AKIA[A-Z0-9]{16}/],
  ["Slack credential", /xox[a-z]+-[\w-]{10,}/],
  ["Google API key", /AIza[\w-]{30,}/],
  ["JWT", /eyJ[\w-]{5,}\.[\w-]+\.[\w-]+/],
];

function highEntropy(line) {
  const assignments = /\b(?:\w+_(?:key|token|secret|password)|password)["']?\s*[:=]\s*(?:["']([^"'\n]{12,})["']|([\w+/=!?@#$%&*~-]{12,})(?=\s|[,;}]|$))/gi;
  for (const [assignment, quoted, bare] of line.matchAll(assignments)) {
    const value = quoted ?? bare;
    // X-RAY process identities are structured device:PID:start-time tuples.
    if (/^(?:parent_)?process_key\b/i.test(assignment) && /^[\w.-]+:\d+:\d+$/.test(value)) continue;
    if (/^<[^>]+>(?::<[^>]+>)*(?:\s*\|\s*null)?$/.test(value)) continue;
    const counts = new Map();
    for (const c of value) counts.set(c, (counts.get(c) ?? 0) + 1);
    let bits = 0;
    for (const count of counts.values()) {
      const p = count / value.length;
      bits -= p * Math.log2(p);
    }
    if (bits >= 3.5) return true;
  }
  return false;
}

// The fork of OpenBot in openbot/ has thousands of names such as task-list and many made-up keys in its tests, so there the
// scan looks for whole keys of known kinds. These files hold public or made-up ones and were read by hand.
const forkRules = [
  ["private key", /BEGIN (?:[A-Z0-9-]+ )*PRIVATE KEY-----(?:\\n|\s*)[A-Za-z0-9+/]{40,}/],
  ["API key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ["payment key", /\b[rs]k_live_[A-Za-z0-9]{16,}/],
  ...rules.slice(2, 6),
];
const forkKnown = /^openbot\/(?:scripts\/.*(?:-e2e|\.test|-bench)\.ts|packages\/whatsapp\/vendor\/.*|.*\.test\.tsx?|src\/renderer\/src\/preview\/.*)$/;

function report(path, line, reason) {
  console.error('%s', path + ":" + line + " " + reason + " [REDACTED]");
  process.exitCode = 1;
}

function scan(path, all) {
  if (/(?:^|\/)\.env(?:\..*)?$|\.(?:pem|pfx|p12|key|db|sqlite3?)(?:-(?:wal|shm|journal))?$/i.test(path)) {
    return report(path, 1, "sensitive file");
  }
  // Read the index directly for commits, even when the working copy differs.
  if (all && !lstatSync(path).isFile()) return;
  const bytes = all ? readFileSync(path) : git("show", ":" + path);
  if (bytes.subarray(0, 16).toString() === "SQLite format 3\0") {
    return report(path, 1, "SQLite database");
  }
  const test = /(?:^|\/)(?:tests?|__tests__)\//i.test(path) || /\.(?:test|spec)\.[^/]+$/i.test(path);
  const lines = bytes.toString(bytes[0] === 255 && bytes[1] === 254 ? "utf16le" : "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    if (test && /fake|example|REDACTED|abcdefghijk/i.test(line)) return;
    if (path.startsWith("openbot/")) {
      const known = !forkKnown.test(path) && forkRules.find(([, pattern]) => pattern.test(line));
      if (known) report(path, i + 1, known[0]);
      return;
    }
    const rule = rules.find(([, pattern]) => pattern.test(line));
    if (rule) report(path, i + 1, rule[0]);
    else if (highEntropy(line)) report(path, i + 1, "high-entropy assignment");
  });
}

function git(...args) {
  return execFileSync("git", args, { maxBuffer: 128 * 1024 * 1024, stdio: "pipe" });
}

try {
  process.chdir(git("rev-parse", "--show-toplevel").toString().trimEnd());
  const all = process.argv.includes("--all");
  const files = all ? git("ls-files", "-z") :
    git("diff", "--cached", "--name-only", "--diff-filter=ACMRT", "-z");
  for (const path of files.toString().split("\0").filter(Boolean)) {
    try {
      scan(path, all);
    } catch {
      report(path, 1, "unable to read file");
    }
  }
} catch {
  console.error("Unable to enumerate Git files.");
  process.exitCode = 1;
}
