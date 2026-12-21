import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const r = (p) => fileURLToPath(new URL(p, import.meta.url));
const common = {
  bundle: true, platform: "node", target: "node24", format: "cjs", sourcemap: true, external: ["electron"],
  alias: { "@xray/schema": r("../../../packages/schema/src/index.ts"), "@xray/graph": r("../../../packages/graph/src/index.ts"), "@xray/engine": r("../../../packages/engine/src/index.ts") },
  logLevel: "info",
};
await build({ ...common, entryPoints: [r("../electron/main.ts")], outfile: r("../dist-electron/main.cjs") });
await build({ ...common, entryPoints: [r("../electron/preload.ts")], outfile: r("../dist-electron/preload.cjs") });
