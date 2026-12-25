// Puts the Mac app on a release that is out already: node scripts/release-mac.mjs <version> <number of a finished run of the workflow "Mac app"> [--dry]
// It takes the files that GitHub's Macs built and tested, checks that both are this version and unharmed, uploads them, and writes the links
// into apps/web/src/release.ts and README.md. Commit those and run scripts/deploy-site.mjs afterwards. A file that is on the release is never replaced.
import { execFileSync } from "node:child_process"; import { createHash } from "node:crypto"; import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url)), [version, run] = process.argv.slice(2), dry = process.argv.includes("--dry"), tag = `v${version}`, gh = (...a) => execFileSync("gh", a, { cwd: root, maxBuffer: 1 << 26 }).toString().trim();
if (!/^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/i.test(version ?? "") || !/^\d+$/.test(run ?? "")) throw new Error("Usage: node scripts/release-mac.mjs <version> <run> [--dry]");
const of = JSON.parse(gh("run", "view", run, "--json", "workflowName,conclusion,headSha,jobs")); if (of.workflowName !== "Mac app" || of.conclusion !== "success" && !(of.jobs ?? []).filter((j) => j.name.startsWith("mac")).every((j) => j.conclusion === "success")) throw new Error(`Run ${run} is ${of.workflowName}: ${of.conclusion || "not finished"}.`);
const dir = mkdtempSync(join(tmpdir(), "xray-mac-"));
try {
  for (const arch of ["arm64", "x64"]) execFileSync("gh", ["run", "download", run, "-n", `X-RAY-mac-${arch}`, "-D", join(dir, arch)], { cwd: root, stdio: "inherit" });
  const files = ["arm64", "x64"].flatMap((arch) => ["dmg", "zip"].map((kind) => ({ arch, kind, path: join(dir, arch, `X-RAY-${version}-mac-${arch}.${kind}`) })));
  const yml = (arch) => { const name = readdirSync(join(dir, arch)).find((f) => f.endsWith("-mac.yml")); return readFileSync(join(dir, arch, name), "utf8").replace(/\r/g, ""); };
  for (const f of files) { // what the build machine wrote down has to be what arrived here
    const text = yml(f.arch), told = text.split(/\n(?=\s*- url: )/).find((p) => p.includes(`url: ${f.path.split(/[\\/]/).pop()}`)), sha = createHash("sha512").update(readFileSync(f.path)).digest("base64");
    if (!new RegExp(`^version: '?${version.replace(/\./g, "\\.")}'?$`, "m").test(text) || !told?.includes(`sha512: ${sha}`)) throw new Error(`${f.path} is not what the build of ${version} made.`);
    f.sha256 = createHash("sha256").update(readFileSync(f.path)).digest("hex"); f.name = f.path.split(/[\\/]/).pop();
  }
  const merged = join(dir, "latest-mac.yml"), alpha = join(dir, "alpha-mac.yml"), entries = (t) => t.match(/^files:\n((?:[ -].*\n)+)/m)[1], arm = yml("arm64");
  for (const p of [merged, alpha]) writeFileSync(p, arm.replace(entries(arm), entries(arm) + entries(yml("x64"))));
  const have = JSON.parse(gh("release", "view", tag, "--json", "assets,body")), upload = [...files.map((f) => f.path), merged, alpha, ...["arm64", "x64"].flatMap((a) => readdirSync(join(dir, a)).filter((n) => n.endsWith(".blockmap")).map((n) => join(dir, a, n)))].filter((p) => {
    const there = have.assets.find((a) => a.name === p.split(/[\\/]/).pop()); if (!there) return true;
    if (there.digest !== `sha256:${createHash("sha256").update(readFileSync(p)).digest("hex")}`) throw new Error(`${there.name} is on ${tag} already, from another build. Use the run that it came from.`);
    return false;
  });
  const mb = `${Math.round(statSync(files[0].path).size / 1048576)} MB`, line = `- **Mac:** \`X-RAY-${version}-mac-arm64.dmg\` for Apple chips, \`X-RAY-${version}-mac-x64.dmg\` for Intel (${mb}). It is not signed by Apple: the first time, open it in System Settings, Privacy & Security, with **Open Anyway**.`;
  console.log(upload.map((p) => p.split(/[\\/]/).pop()).join("\n")); console.log(readFileSync(merged, "utf8"));
  if (!dry) {
    if (upload.length) execFileSync("gh", ["release", "upload", tag, ...upload], { cwd: root, stdio: "inherit" });
    if (!have.body.includes("-mac-arm64.dmg")) { const notes = join(dir, "notes.md"); writeFileSync(notes, have.body.replace(/\r/g, "").replace(/(- \*\*Browser extension)/, `${line}\n$1`).replace(/\n```\s*$/, `\n${files.map((f) => `${f.sha256} ${f.name}`).join("\n")}\n\`\`\``)); gh("release", "edit", tag, "--notes-file", notes); }
    const change = (p, f) => { const at = join(root, p); writeFileSync(at, f(readFileSync(at, "utf8"))); };
    const links = (t) => t.replace(/releases\/download\/v[^/]+\/X-RAY-[^/`]+?-mac-(arm64|x64)\.dmg/g, `releases/download/${tag}/X-RAY-${version}-mac-$1.dmg`);
    change("apps/web/src/release.ts", (t) => links(t).replace(/export const MAC_SIZE = '[^']+';/, `export const MAC_SIZE = '${mb}';`)); change("README.md", links);
  }
  console.log(dry ? "Nothing was uploaded." : `The Mac app is on ${tag}.`);
} finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
