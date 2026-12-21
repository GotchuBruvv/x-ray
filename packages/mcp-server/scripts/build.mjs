import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const r = (p) => fileURLToPath(new URL(p, import.meta.url));

await build({
  entryPoints: [r("../src/index.ts")],
  outfile: r("../dist/index.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  external: ["@modelcontextprotocol/sdk", "@modelcontextprotocol/sdk/*", "zod", "node:*"],
  alias: {
    "@xray/schema": r("../../../packages/schema/src/index.ts"),
    "@xray/graph": r("../../../packages/graph/src/index.ts"),
  },
  logLevel: "info",
});
