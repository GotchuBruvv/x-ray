import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
const r = (p) => fileURLToPath(new URL(p, import.meta.url));
rmSync(r("./dist"), { recursive: true, force: true });
cpSync(r("./public"), r("./dist"), { recursive: true });
cpSync(r("../../docs/assets/brand"), r("./dist/agents"), { recursive: true });
// the same open fonts the app and website use
for (const f of ["big-shoulders", "geist", "geist-mono"]) cpSync(r(`../desktop/node_modules/@fontsource-variable/${f}/files/${f}-latin-${f === "big-shoulders" ? "opsz" : "wght"}-normal.woff2`), r(`./dist/fonts/${f}.woff2`));
for (const f of ["big-shoulders", "geist", "geist-mono"]) cpSync(r(`../desktop/node_modules/@fontsource-variable/${f}/LICENSE`), r(`./dist/fonts/${f}-LICENSE.txt`));
await build({ entryPoints: [r("./src/background.ts"), r("./src/popup.ts")], outdir: r("./dist"), bundle: true, format: "esm", target: "chrome120", legalComments: "none", logLevel: "info" });
