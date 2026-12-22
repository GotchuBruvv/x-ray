// Builds apps/web and publishes only the built files to Vercel (team gotchubruvv, project x-ray).
// Uploading from a folder outside Git keeps commit details out of the deployment.
// Run: node scripts/deploy-site.mjs           (needs the Vercel CLI, signed in)
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url)), out = mkdtempSync(join(tmpdir(), "x-ray-site-"));
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: "inherit" });
try {
  run(`node scripts/build-site.mjs "${out}"`, root);
  const { buildCommand: _build, outputDirectory: _out, ...config } = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")); // it is built already
  writeFileSync(join(out, "vercel.json"), JSON.stringify(config, null, 2));
  run("vercel link --yes --project x-ray --scope gotchubruvv", out);
  run("vercel deploy --prod --yes --scope gotchubruvv", out);
} finally {
  // Windows can keep the folder busy briefly after the CLI exits; leftovers in the temp folder are harmless
  try { rmSync(out, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { console.warn(`Could not remove ${out}`); }
}
