import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  resolve: {
    alias: {
      "@xray/schema": r("./packages/schema/src/index.ts"),
      "@xray/graph": r("./packages/graph/src/index.ts"),
      "@xray/engine": r("./packages/engine/src/index.ts"),
    },
  },
  test: { include: ["packages/*/src/**/*.test.ts", "tests/**/*.test.ts", "adapters/*/src/**/*.test.ts"], environment: "node" },
});
