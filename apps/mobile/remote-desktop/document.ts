import { base64, validPath, type Bridge } from "./bridge";
import { boot } from "./boot";
import { viewerPageScript, type ViewerQuality, type ViewerTouchMode } from "./viewer-page-script";

function resolve(file: string, relative: string) {
  const parts = file.split("/").slice(0, -1);
  for (const p of relative.split("/")) {
    if (p === "..") {
      if (!parts.pop()) throw Error("Invalid path");
    } else if (p !== ".") parts.push(p);
  }
  const name = parts.join("/");
  if (!validPath("moonlight/" + name)) throw Error("Invalid path");
  return name;
}

export function rewrite(file: string, source: string, visit: (name: string) => void) {
  // The H264 helpers are synchronous only once a decoder is running.
  source = source.replace(/import \{ (OpenH264Decoder|copyIntoYuv, yuvBufferSize) \} from "\.\.\/\.\.\/libopenh264\/index.js";/g, "")
    .replace("new OpenH264Decoder(", "new globalThis.xrH264.OpenH264Decoder(")
    .replace("= yuvBufferSize(", "= globalThis.xrH264.yuvBufferSize(")
    .replace(" copyIntoYuv(", " globalThis.xrH264.copyIntoYuv(")
    .replace('new Worker(new URL("worker.js", import.meta.url), { type: "module" })', 'globalThis.xrWorker("stream/pipeline/worker.js")')
    .replace(/\b(?:window\.)?location\.(origin|pathname|search)\b/g, "globalThis.xrLocation.$1")
    .replace(/new URL\(path, document.baseURI\)/g, "new URL(path, globalThis.xrLocation.href)");
  return source.replace(/(\bfrom\s*|\bimport\s*(?:\(\s*)?)(["'])(\.\.?\/[^"'\s]+)\2(\s*\))?/g,
    (whole, prefix: string, quote, spec, end) => {
      const name = resolve(file, spec);
      if (prefix.includes("(") && /^(libopenh264|libopus)\/|\.wasm$|\/worker\.js$/.test(name))
        return "globalThis.xrLazy(" + JSON.stringify(name) + ")";
      visit(name);
      return prefix + quote + "xr/" + name + quote + (end || "");
    });
}

const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

export async function viewerDocument(bridge: Pick<Bridge, "get">, token: string, quality: ViewerQuality, mode: ViewerTouchMode) {
  async function read(path: string) {
    const file = await bridge.get(path);
    if (file.status !== 200) throw Error("Missing viewer file");
    return new TextDecoder().decode(file.bytes);
  }
  const target = (await read("viewer")).match(/\/v1\/remote-screen\/sessions\/[\w-]+\/moonlight\/stream\.html\?hostId=-?\d+&appId=-?\d+/)?.[0];
  if (!target) throw Error("Missing stream");
  let html = await read(target.slice(target.indexOf("moonlight/")));
  const modules: Record<string, string> = Object.create(null);
  const entries: string[] = [];
  const pending = new Set<string>();
  const assets = new Map<string, Promise<string>>();
  function asset(name: string) {
    if (!assets.has(name)) assets.set(name, bridge.get("moonlight/" + name).then(file => {
      if (file.status !== 200) return "data:,";
      return "data:" + file.type.split(";")[0] + ";base64," + base64(file.bytes);
    }));
    return assets.get(name)!;
  }
  async function css(name: string) {
    const source = await read("moonlight/" + name);
    const urls = /url\(\s*["']?([^'")\s]+)["']?\s*\)/g;
    for (const [, path] of source.matchAll(urls)) if (!/^(data:|#)/.test(path)) void asset(resolve(name, path));
    const values = new Map(await Promise.all([...assets].map(async ([k,v]) => [k, await v] as const)));
    return source.replace(urls, (all, path) => /^(data:|#)/.test(path) ? all : 'url("' + values.get(resolve(name, path)) + '")');
  }
  html = html.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, (_, attrs) => {
    const src = attrs.match(/\bsrc=["']([^"']+)["']/)?.[1];
    if (src) entries.push(resolve("", src));
    return "";
  });
  if (!entries.includes("stream.js")) throw Error("Missing entry");
  entries.forEach(name => pending.add(name));
  const styles = new Map<string, Promise<string>>();
  html = html.replace(/<link\b[^>]*>/gi, tag => {
    const path = tag.match(/href=["']([^"']+)["']/)?.[1];
    if (!path || !tag.includes("stylesheet")) return "";
    styles.set(path, css(resolve("", path)));
    return '<style id="style"></style>';
  });
  for (const [, path] of html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)) void asset(resolve("", path));
  async function graph() {
    // Mark before fetching so cycles never wait on each other.
    while (pending.size) {
      const batch = [...pending];
      pending.clear();
      for (const name of batch) modules[name] = "";
      await Promise.all(batch.map(async name => {
        modules[name] = rewrite(name, await read("moonlight/" + name), dep => {
          if (!(dep in modules)) pending.add(dep);
        });
      }));
    }
  }
  const [, sheets] = await Promise.all([graph(), Promise.all(styles.values()), Promise.all(assets.values())]);
  for (const [path, data] of assets) html = html.replaceAll('src="' + path + '"', 'src="' + await data + '"');
  html = html.replace('<style id="style"></style>', () => '<style id="style">' + sheets.join("\n").replace(/<\/style/gi, "<\\/style") + "</style>");
  const csp = "default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";
  const setup = viewerPageScript(quality, mode, undefined, "#050505", { top: 0, bottom: 0 });
  const payload = json({ token, target, modules, entries });
  if (!/<head>/i.test(html)) throw Error("Unexpected viewer page"); // never without its rules
  return html.replace(/<head>/i, '<head><meta http-equiv="Content-Security-Policy" content="' + csp + '">')
    .replace(/<\/body>/i, () => "<script>(" + boot + ")(" + payload + ");\n" + setup + "</script></body>");
}
