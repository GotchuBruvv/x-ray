// Builds the phone web app that X-RAY hands to phones (apps/desktop/dist-phone) and that the website serves under /phone.
import { execSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const r = (p) => fileURLToPath(new URL(p, import.meta.url)), out = r("../desktop/dist-phone");
rmSync(out, { recursive: true, force: true });
execSync(`npx expo export --platform web --output-dir "${out}"`, { cwd: r("."), stdio: "inherit" });
// Hosts skip folders called node_modules or starting with a dot, so give those plain names, in the files and in the code.
const plain = (x) => x.replaceAll("node_modules", "lib").replaceAll("/.", "/");
// Windows may temporarily lock a freshly exported asset directory.
function renameAssets(from, to) {
  try { renameSync(from, to); }
  catch (e) {
    if (process.platform !== "win32" || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
    cpSync(from, to, { recursive: true, force: false, errorOnExist: true });
    rmSync(from, { recursive: true, maxRetries: 5 });
  }
}
const folders = (dir) => readdirSync(dir, { withFileTypes: true }).filter((f) => f.isDirectory()).forEach((f) => { folders(join(dir, f.name)); const to = plain(`/${f.name}`).slice(1); if (to !== f.name) renameAssets(join(dir, f.name), join(dir, to)); });
folders(join(out, "assets"));
for (const f of readdirSync(join(out, "_expo/static/js/web"))) { const p = join(out, "_expo/static/js/web", f); writeFileSync(p, readFileSync(p, "utf8").replace(/\/assets\/[^"'`]*node_modules[^"'`]*/g, plain)); }
for (const n of [180, 192, 512]) cpSync(r(`./assets/web/${n}.png`), `${out}/icon-${n}.png`);
cpSync(r("./remote-desktop/viewer.html"), `${out}/viewer.html`);
writeFileSync(`${out}/app.webmanifest`, JSON.stringify({ name: "X-RAY", short_name: "X-RAY", description: "Watch your AI agents from your phone.", start_url: "/phone/", scope: "/phone/", display: "standalone", background_color: "#050505", theme_color: "#050505",
  icons: [192, 512].flatMap((n) => ["any", "maskable"].map((purpose) => ({ src: `/phone/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose }))) }));
const html = readFileSync(`${out}/index.html`, "utf8")
  .replace(/<meta\s+name="viewport"[^>]*>/gi, "")
  .replace("</head>", `  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <style>html,body,#root{background:#050505;overscroll-behavior:none}</style>
    <link rel="manifest" href="/phone/app.webmanifest" />
    <link rel="apple-touch-icon" href="/phone/icon-180.png" />
    <meta name="theme-color" content="#050505" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="X-RAY" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  </head>`);
writeFileSync(`${out}/index.html`, html);
console.log("phone web app built");
