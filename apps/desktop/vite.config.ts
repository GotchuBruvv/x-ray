import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  root: r("."),
  base: "./",
  plugins: [react()],
  resolve: { alias: { "@xray/schema": r("../../packages/schema/src/index.ts"), "@xray/graph": r("../../packages/graph/src/index.ts") } },
  build: { outDir: "dist", emptyOutDir: true, target: "chrome140" },
  server: { port: 5199, strictPort: true },
});
