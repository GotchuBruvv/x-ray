import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const r = (p) => fileURLToPath(new URL(p, import.meta.url));
const common = {
  bundle: true, platform: "node", target: "node24", format: "cjs", sourcemap: true, external: ["electron", "node-pty"],
  alias: { "@xray/schema": r("../../../packages/schema/src/index.ts"), "@xray/graph": r("../../../packages/graph/src/index.ts"), "@xray/engine": r("../../../packages/engine/src/index.ts") },
  logLevel: "info",
};
// Fingerprints of the whole-computer helper: the app checks them before it asks Windows for administrator rights.
const helper = r("../../../native/windows-monitor/bin/Release/net48"), files = {};
if (existsSync(helper)) for (const f of readdirSync(helper, { recursive: true, withFileTypes: true }))
{
  if (!f.isDirectory()) files[join(f.parentPath, f.name).slice(helper.length + 1).replace(/\\/g, "/")] = createHash("sha256").update(readFileSync(join(f.parentPath, f.name))).digest("hex");
} else console.warn("The whole-computer helper is not built, so that page will not work. See native/windows-monitor.");
await build({ ...common, define: { MONITOR_FILES: JSON.stringify(files) }, entryPoints: [r("../electron/main.ts")], outfile: r("../dist-electron/main.cjs") });
await build({ ...common, define: { MONITOR_FILES: JSON.stringify(files) }, entryPoints: [r("../electron/embed.ts")], outfile: r("../dist-electron/embed.cjs") });
await build({ ...common, entryPoints: [r("../electron/sessions.ts")], outfile: r("../dist-electron/sessions.cjs") });
await build({ ...common, entryPoints: [r("../electron/preload.ts")], outfile: r("../dist-electron/preload.cjs") });
// The Codex recorder for an installed app: the wrapper as it is, with its parser in one file beside it.
await build({ ...common, external: [], format: "esm", sourcemap: false, entryPoints: [r("../../../packages/engine/src/adapters.ts")], outfile: r("../dist-adapters/codex/parser.mjs") });
cpSync(r("../../../adapters/codex/xray-codex.mjs"), r("../dist-adapters/codex/xray-codex.mjs"));
