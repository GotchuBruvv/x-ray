import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

export const folder = process.env.MOONLIGHT_STATIC || "D:/GotchuBruvv/openbot/build/remote-desktop-runtime/win32/x64/static";
const session = "/v1/remote-screen/sessions/local-test";
export async function get(path) {
  const name = path==="viewer" ? "viewer" : path.split("?")[0].slice("moonlight/".length);
  if (!/^[\w./-]+$/.test(name) || name.includes("..")) throw Error("Invalid path");
  const file = folder + "/" + name;
  let data;
  if (path === "viewer") data = session + "/moonlight/stream.html?hostId=1&appId=2";
  else if (name === "config.js") data = 'export default {path_prefix:"' + session + '/moonlight"}';
  else if (name === "stream.html") data = readFileSync(file,"utf8").replace("<head>",'<head><script type="module" src="openbot-paste.js"></script>');
  else if (name === "openbot-paste.js") data = "window.pasteLoaded=true;";
  else if (existsSync(file)) data = readFileSync(file);
  return { status:data == null ? 404 : 200, type:name.endsWith(".svg") ? "image/svg+xml" : "text/plain", bytes: Buffer.from(data ?? "") };
}

async function main() {
  const require = createRequire(import.meta.url);
  const { chromium } = require("../../../node_modules/.pnpm/node_modules/playwright-core");
  const { buildSync } = require("../../../node_modules/.pnpm/node_modules/esbuild");
  const bundle = buildSync({ entryPoints: [require.resolve("./document.ts")], bundle: true, write: false, platform: "node" });
  const context = { exports: {} };
  const run = require("node:vm").compileFunction(bundle.outputFiles[0].text, ["require", "module", "exports"]);
  run(require, context, context.exports);
  const { viewerDocument } = context.exports;
  const token=randomUUID();
  const html=await viewerDocument({get},token,"smooth","direct");
  const rule=source=>require("../../../vercel.json").headers.find(h=>h.source===source).headers.find(h=>h.key==="Content-Security-Policy").value;
  const server=createServer((req,res)=>{
    const viewer=req.url==="/phone/viewer.html";
    res.writeHead(200,{"Content-Security-Policy":rule(viewer ? req.url : "/phone/(.*)"),"Content-Type":"text/html"});
    res.end(viewer ? readFileSync(new URL("./viewer.html",import.meta.url)) : "<p>Phone app</p>");
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe"});
    const page=await browser.newPage();
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",msg=>{if(msg.type()==="error") errors.push(msg.text().split("blob:")[0].slice(0,120));});
    await page.goto("http://127.0.0.1:"+server.address().port);
    await page.exposeFunction("readStatic", async path => {
      const file=await get(path);
      return {status:file.status,type:file.type,data:file.bytes.toString("base64")};
    });
    await page.evaluate(({html,token})=>{
      const frame=document.createElement("iframe");
      frame.sandbox="allow-scripts allow-pointer-lock";
      window.addEventListener("message",async e=>{
        if (e.source!==frame.contentWindow || typeof e.data!=="string") return;
        const m=JSON.parse(e.data);
        if(m.token!==token) return;
        if(m.kind==="error") window.failed=true;
        if(m.kind==="open") {
          window.opened=true;
          e.source.postMessage(JSON.stringify({token,is:"open"}),"*");
        }
        if(m.kind==="text") window.signalled=true;
        if(m.kind!=="file") return;
        if(!["viewer-state","moonlight/api/authenticate","moonlight/api/role"].includes(m.path)) {
          const file=await window.readStatic(m.path);
          e.source.postMessage(JSON.stringify({token,is:"file",id:m.id,...file}),"*");
          return;
        }
        const status=200;
        const data=btoa(JSON.stringify({role:{default_settings:{},permissions:[]}}));
        e.source.postMessage(JSON.stringify({token,is:"file",id:m.id,status,type:"application/json",data}),"*");
      });
      frame.addEventListener("load",()=>frame.contentWindow.postMessage({viewer:html},"*"),{once:true});
      frame.src="/phone/viewer.html";
      document.body.append(frame);
    },{html,token});
    await page.waitForFunction(()=>window.opened || window.failed,null,{timeout:12000}).catch(()=>{});
    if (await page.evaluate(()=>window.opened)) {
      const frame=page.frames()[1];
      await frame.evaluate(()=>new Promise((resolve,reject)=>{
        const worker=window.xrWorker("stream/pipeline/worker.js");
        worker.onmessage=e=>{ if(e.data.checkSupport){worker.terminate();resolve(true);} };
        worker.onerror=e=>reject(Error(e.message));
        worker.postMessage({checkSupport:{pipes:["WorkerVideoTrackReceivePipe"]}});
        setTimeout(()=>reject(Error("Worker timed out")),5000);
      }));
    }
    await page.waitForTimeout(300);
    if(errors.length || !await page.evaluate(()=>window.opened && window.signalled && !window.failed)) throw Error("Viewer failed: "+errors.join(", "));
    console.log("Viewer requested WebSocket without page errors");
  } finally { await browser?.close();server.close(); }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {

  await main();
}
