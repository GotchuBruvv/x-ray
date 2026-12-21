import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
const r = (p) => fileURLToPath(new URL(p, import.meta.url));
rmSync(r("./dist"), { recursive: true, force: true });
cpSync(r("./public"), r("./dist"), { recursive: true });
cpSync(r("../../docs/assets/brand"), r("./dist/agents"), { recursive: true });
await build({ entryPoints: [r("./src/background.ts"), r("./src/popup.ts")], outdir: r("./dist"), bundle: true, format: "esm", target: "chrome120", legalComments: "none", logLevel: "info" });
