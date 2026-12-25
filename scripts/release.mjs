// One-command release pipeline for X-RAY:
//   node scripts/release.mjs                 (bumps alpha: 0.1.0-alpha.10 -> 0.1.0-alpha.11)
//   node scripts/release.mjs 0.1.0-alpha.11  (explicit version)
//   node scripts/release.mjs --no-deploy     (skip Vercel deploy)
//
// Steps:
//  1. Bump the versions in apps/desktop/package.json and openbot/package.json.
//  2. Rebuild phone web app, browser extension, desktop app, and Windows installer.
//  3. Sign installer with ~/.xray-release/update-key.pem (via scripts/sign-release.mjs).
//  4. Package X-RAY-browser-extension.zip and ensure both alpha.yml and latest.yml exist.
//  5. Update apps/web/src/release.ts (VERSION, SIZE, SHA256) and README.md Windows/extension/release links.
//  6. Verify typecheck, secret-scan, and web build.
//  7. Commit, tag v<version>, push main + tag, and publish GitHub Release with all assets + SHA-256 notes.
//  8. Deploy website + /phone/ to Vercel (via scripts/deploy-site.mjs) unless --no-deploy is passed.
import { createHash } from "node:crypto";
import { execFileSync, execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const noDeploy = args.includes("--no-deploy");
const explicit = args.find((a) => !a.startsWith("--"));

const keyPath = join(homedir(), ".xray-release", "update-key.pem");
if (!existsSync(keyPath)) {
  console.error(`Missing signing key at ${keyPath}. Refusing to publish an unsigned release.`);
  process.exit(1);
}

const pkgPath = join(root, "apps/desktop/package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const oldVer = pkg.version;

function nextAlpha(v) {
  const m = /^(\d+\.\d+\.\d+-alpha\.)(\d+)$/.exec(v);
  if (m) return `${m[1]}${Number(m[2]) + 1}`;
  throw new Error(`Cannot auto-bump version "${v}". Pass an explicit version.`);
}

const newVer = explicit ?? nextAlpha(oldVer);
if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(newVer)) {
  throw new Error(`Invalid version: ${newVer}`);
}
const tag = `v${newVer}`;
const git = (...a) => execFileSync("git", a, { cwd: root }).toString().trim();
const branch = git("rev-parse", "--abbrev-ref", "HEAD");
if (branch === "HEAD" || branch !== "main" && !args.includes("--from-branch")) throw new Error(`This is ${branch}. Releases are made from main, or from another branch with --from-branch.`);
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: "inherit" });

console.log(`Releasing ${oldVer} -> ${newVer} (${tag})`);

// 1. Bump desktop version
pkg.version = newVer;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
const app = join(root, "openbot"), appPkgPath = join(app, "package.json"), appPkg = JSON.parse(readFileSync(appPkgPath, "utf8"));
appPkg.version = newVer;
writeFileSync(appPkgPath, JSON.stringify(appPkg, null, 2) + "\n");

// 2. Build phone web app, extension, desktop app, and Windows installer in a fresh dir
const outDir = mkdtempSync(join(tmpdir(), `xray-rel-${newVer}-`));
try {
  run("node apps/mobile/build-web.mjs");
  run("pnpm --filter @xray/extension build");
  run("pnpm --filter @xray/desktop build");
  run("cargo build --release --locked", join(root, "opendive"));
  // The app is the fork in openbot/. It needs Bun 1.4.2 in PATH, and Windows' own tar before the one of Git.
  // GITHUB_TOKEN is only for looking up OpenBot's runtime release, which GitHub limits for anonymous requests.
  process.env.PATH = "C:\\Windows\\System32;" + process.env.PATH;
  run("bun install --frozen-lockfile", app);
  run("bun run voice:prepare-runtime", app);
  execSync("bun scripts/prepare-remote-desktop-runtime.ts win32 x64", { cwd: app, stdio: "inherit", env: { ...process.env, GITHUB_TOKEN: execSync("gh auth token").toString().trim() } });
  run("bun run verify:remote-desktop-runtime --windows", app);
  run("bun run build", app);
  run(`bunx electron-builder --win --x64 --publish never "-c.directories.output=${outDir}"`, app);

  // Nothing is published when the finished app does not open or its pages do not react to the mouse.
  execFileSync("node", [join(root, "scripts/smoke-app.mjs"), join(outDir, "win-unpacked", "X-RAY.exe")], { stdio: "inherit" });

  // 3. Sign installer
  const exe = join(outDir, `X-RAY-${newVer}-win-x64.exe`);
  if (!existsSync(exe)) throw new Error(`Installer missing: ${exe}`);
  execFileSync("node", [join(root, "scripts/sign-release.mjs"), exe, newVer], { stdio: "inherit" });

  // 4. Zip extension & ensure both alpha.yml and latest.yml exist
  const extZip = join(outDir, "X-RAY-browser-extension.zip");
  execFileSync("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${join(root, "apps/extension/dist/*")}' -DestinationPath '${extZip}' -Force`], { stdio: "inherit" });

  const alphaYml = join(outDir, "alpha.yml");
  const latestYml = join(outDir, "latest.yml");
  if (existsSync(alphaYml) && !existsSync(latestYml)) copyFileSync(alphaYml, latestYml);
  else if (existsSync(latestYml) && !existsSync(alphaYml)) copyFileSync(latestYml, alphaYml);

  // The Android app is built and signed on GitHub (workflow "Android app"). XRAY_APK says where its file was put.
  const apk = process.env.XRAY_APK;
  if (apk) copyFileSync(apk, join(outDir, "X-RAY-phone.apk"));

  // 5. Update release.ts & README.md
  const sha256 = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
  const exeSha = sha256(exe);
  const exeMb = `${Math.round(statSync(exe).size / (1024 * 1024))} MB`;

  const relTsPath = join(root, "apps/web/src/release.ts");
  let relTs = readFileSync(relTsPath, "utf8");
  relTs = relTs
    .replace(/export const VERSION = '[^']+';/, `export const VERSION = '${newVer}';`)
    .replace(/export const SIZE = '[^']+';/, `export const SIZE = '${exeMb}';`)
    .replace(/export const SHA256 = '[^']+';/, `export const SHA256 = '${exeSha}';`);
  if (apk) relTs = relTs.replace(/releases\/download\/v[^/]+\/X-RAY-phone\.apk/g, `releases/download/${tag}/X-RAY-phone.apk`);
  writeFileSync(relTsPath, relTs);

  const readmePath = join(root, "README.md");
  let readme = readFileSync(readmePath, "utf8");
  readme = readme
    .replace(/releases\/download\/v[^/]+\/X-RAY-[^/]+-win-x64\.exe/g, `releases/download/${tag}/X-RAY-${newVer}-win-x64.exe`)
    .replace(/releases\/download\/v[^/]+\/X-RAY-browser-extension\.zip/g, `releases/download/${tag}/X-RAY-browser-extension.zip`)
    .replace(/releases\/tag\/v[0-9A-Za-z._-]+/g, `releases/tag/${tag}`)
    .replace(/releases\/download\/v[^/]+\/X-RAY-phone\.apk/g, (old) => apk ? `releases/download/${tag}/X-RAY-phone.apk` : old);
  writeFileSync(readmePath, readme);

  // 6. Verify
  run("pnpm typecheck");
  run("node scripts/secret-scan.mjs --all");
  run("pnpm --filter ./apps/web build");

  // 7. Commit and push main
  run("git add apps/desktop/package.json openbot/package.json apps/web/src/release.ts README.md");
  run(`git commit -m "chore(release): ${tag}"`);
  execFileSync("git", ["push", "origin", `HEAD:refs/heads/${branch}`], { cwd: root, stdio: "inherit" });

  // 8. Publish GitHub Release (creates tag on GitHub pointing at main after signed assets are ready)
  const assetNames = [
    `X-RAY-${newVer}-win-x64.exe`,
    `X-RAY-${newVer}-win-x64.exe.blockmap`,
    `X-RAY-${newVer}-win-x64.exe.sig`,
    `X-RAY-${newVer}-win-x64.zip`,
    "X-RAY-browser-extension.zip",
    "X-RAY-phone.apk",
    "alpha.yml",
    "latest.yml",
  ].map((n) => join(outDir, n)).filter((p) => existsSync(p));

  const sums = assetNames
    .filter((p) => !p.endsWith(".yml") && !p.endsWith(".sig") && !p.endsWith(".blockmap"))
    .map((p) => `${sha256(p)} ${p.split(/[\\/]/).pop()}`)
    .join("\n");
  const notes = [
    `### Install`,
    `- **Windows:** \`X-RAY-${newVer}-win-x64.exe\` (${exeMb}). From alpha.6 or later you can update inside the app.`,
    `- **Browser extension:** \`X-RAY-browser-extension.zip\`.`,
    ...(apk ? [`- **Android:** \`X-RAY-phone.apk\`, X-RAY's own phone app.`] : []),
    `- **Phone & website:** https://x-ray-steel.vercel.app/#download`,
    ``,
    `The app contains a changed version of OpenBot under the PolyForm Noncommercial License 1.0.0: free for noncommercial use. The licence texts are in the installed app under resources/licenses and in openbot/LICENSE.`,
    ``,
    `### SHA-256`,
    "```",
    sums,
    "```",
  ].join("\n");
  const notesFile = join(outDir, "notes.md");
  writeFileSync(notesFile, notes);

  const ghArgs = ["release", "create", tag, ...assetNames, "--target", git("rev-parse", "HEAD"), "--title", `X-RAY ${newVer}`, "--notes-file", notesFile];
  if (newVer.includes("-")) ghArgs.push("--prerelease");
  execFileSync("gh", ghArgs, { cwd: root, stdio: "inherit" });
  run("git fetch origin --tags");

  // 9. Deploy website to Vercel
  if (!noDeploy) {
    run("node scripts/deploy-site.mjs");
  }
  console.log(`Published ${tag} successfully.`);
} finally {
  try { rmSync(outDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  catch { console.warn(`Could not remove temp dir ${outDir}`); }
}
