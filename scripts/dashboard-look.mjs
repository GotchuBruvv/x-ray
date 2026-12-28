// Pictures of the Dashboard with the real list of a project, in a browser of its own. Nothing is posted or started.
// node scripts/dashboard-look.mjs <project folder> <folder for pictures>
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const extension = createRequire(new URL("../apps/extension/package.json", import.meta.url)), { build } = extension("esbuild"), { chromium } = extension("playwright-core");
const root = fileURLToPath(new URL("..", import.meta.url)), folder = resolve(process.argv[2]), out = process.argv[3];
mkdirSync(out, { recursive: true });
const { readPublishing, listFilms, withFilms, filmPicture, contentSettings } = await (async () => {
  const r = await build({ bundle: true, write: false, format: "esm", platform: "node", stdin: { resolveDir: root, loader: "ts", contents: `export * from "./packages/engine/src/films.ts"; export * from "./packages/engine/src/content.ts"; export * from "./packages/engine/src/publishing.ts";` } });
  return import("data:text/javascript;base64," + Buffer.from(r.outputFiles[0].contents).toString("base64"));
})();
const set = contentSettings(folder), project = { folder, name: basename(folder), browser: "Work", goal: set.goal, board: withFilms(readPublishing(folder), listFilms(folder, set)) };
const looks = [["maker", "squircle", "#FF7AA8", true], ["poster", "hexagone", "#76BAFF", false], ["checker", "nuage", "#65C8AC", false]].map(([role, shape, color, working]) => ({ role, name: role, id: role, model: "claude-opus-5-6", working, on: role === "maker" ? null : true, next: role === "maker" ? "" : new Date(Date.now() + 36e5).toISOString(), look: { shape, color, expression: "attentif", phase: .3 } }));
const page = await build({ bundle: true, write: false, outdir: "out", jsx: "automatic", loader: { ".css": "css", ".svg": "dataurl", ".woff2": "dataurl" },
  stdin: { resolveDir: join(root, "apps/desktop/src"), loader: "tsx", contents: `import { createRoot } from "react-dom/client"; import { PublishingPage } from "./components/PublishingPage"; import "./styles/app.css"; createRoot(document.getElementById("root")).render(<PublishingPage say={console.error} onAccounts={() => {}} />);` },
  plugins: [{ name: "bridge", setup(c) { c.onResolve({ filter: /\/lib\/icons$/ }, () => ({ path: "icons", namespace: "icons" })); c.onLoad({ filter: /.*/, namespace: "icons" }, () => ({ contents: "export const iconBitmap = () => undefined, iconUrl = () => null, onIconsChanged = () => () => {}, onIconChanged = () => () => {};" })); c.onResolve({ filter: /\/lib\/api$/ }, () => ({ path: "bridge", namespace: "mock" })); c.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: "export const api = window.bridge; export const hasBridge = true; export const embedded = true;" })); } }] });
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [name, width, theme] of [["wide", 1500, "dark"], ["light", 1500, "light"], ["narrow", 420, "dark"]]) {
    const p = await browser.newPage({ viewport: { width, height: 1300 } }); p.on("pageerror", (e) => console.error(e.message));
    await p.setContent(`<!doctype html><html data-theme="${theme}"><body><div id="root"></div></body></html>`);
    await p.exposeFunction("filmPicture", (file) => { const f = filmPicture(folder, file); return f ? "data:image/jpeg;base64," + readFileSync(f).toString("base64") : ""; });
    await p.evaluate(([project, looks]) => { window.bridge = { publishing: async () => [project], projectAccounts: async () => [{ service: "github", who: "octo", signedIn: true }, { service: "vercel", who: "Work", signedIn: true }, { service: "supabase", who: "shop", signedIn: true }], contentTeam: async () => looks, filmPicture: (_, file) => window.filmPicture(file) }; }, [project, looks]);
    for (const f of page.outputFiles) await (f.path.endsWith(".css") ? p.addStyleTag({ content: f.text }) : p.addScriptTag({ content: f.text }));
    await p.locator(".film-picture img").first().waitFor({ timeout: 15000 }).catch(() => console.error("no film picture came")); await p.waitForTimeout(800);
    await p.screenshot({ path: join(out, `dashboard-${name}.png`) }); await p.close();
  }
} finally { await browser.close(); }
