// Builds the whole website into one folder: apps/web, and the phone web app under /phone.
// Used by Vercel for the repository (vercel.json) and by scripts/deploy-site.mjs.   Run: node scripts/build-site.mjs <folder>
import { execSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url)), out = resolve(root, process.argv[2] ?? "site");
const run = (cmd) => execSync(cmd, { cwd: root, stdio: "inherit" });
if (out === join(root, "site")) rmSync(out, { recursive: true, force: true });
run("pnpm --filter ./apps/web build");
cpSync(join(root, "apps/web/dist"), out, { recursive: true });
run("node apps/mobile/build-web.mjs");
cpSync(join(root, "apps/desktop/dist-phone"), join(out, "phone"), { recursive: true });
