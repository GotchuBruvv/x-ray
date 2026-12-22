// Keep this as source. Metro must not rewrite import(), or capture app helpers.
export const boot = String.raw`({token, target, modules, entries}) => {
  const native = window.ReactNativeWebView;
  const send = message => {
    const data = JSON.stringify({ ...message, token });
    if (native) native.postMessage(data);
    else parent.postMessage(data, "*");
  };
  const fail = () => send({kind:"error"});
  addEventListener("error", fail);
  addEventListener("unhandledrejection", fail);
  const store = new Map();
  Object.defineProperty(window, "localStorage", {value:{
    getItem:k => store.get(k) ?? null, setItem:(k,v) => store.set(k,String(v)),
    removeItem:k => store.delete(k), clear:() => store.clear(),
    get length(){return store.size}, key:i => [...store.keys()][i] ?? null
  }});
  const url = window.xrLocation = new URL(target, "https://viewer.invalid");
  const root = new URL("../", url).href;
  function encode(bytes) {
    let text = "";
    for (let i=0;i<bytes.length;i+=8192) text += String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(text);
  }
  const decode = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  let seq = 0, socket;
  const pending = new Map();
  window.fetch = async (input, init = {}) => {
    const href = new URL(input.url || input, url).href;
    if (!href.startsWith(root)) throw Error("Outside session");
    const path = href.slice(root.length);
    const method = (init.method || input.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "POST") throw Error("Method");
    if (path === "viewer-state" || path === "moonlight/openbot-phone-network") {
      const {state,transport} = JSON.parse(init.body);
      send({kind:path === "viewer-state" ? "state" : "network",state,transport});
      if (path !== "viewer-state") return new Response(null,{status:204});
    }
    const id = ++seq;
    const body = method === "POST" ? await new Response(init.body ?? input.body).arrayBuffer() : null;
    if (body && body.byteLength > 65536) throw Error("Too large");
    const type = new Headers(init.headers || input.headers).get("content-type") || "application/octet-stream";
    const result = await new Promise(resolve => {
      pending.set(id,resolve);
      send({kind:"file", method, path, type, id, data:body ? encode(new Uint8Array(body)) : ""});
    });
    if (!result.status) throw Error("Viewer unavailable");
    return new Response([204,205,304].includes(result.status) ? null : decode(result.data),
      {status:result.status,headers:{"Content-Type":result.type}});
  };
  class Events extends EventTarget {
    emit(event) { this.dispatchEvent(event); this["on"+event.type]?.(event); }
  }
  window.XMLHttpRequest = class extends Events {
    headers = new Headers();
    readyState = 0;
    open(method,url) { this.method=method; this.url=url; this.readyState=1; this.emit(new Event("readystatechange")); }
    setRequestHeader(k,v) { this.headers.set(k,v); }
    getResponseHeader(k) { return this.result?.headers.get(k) ?? null; }
    abort() { this.aborted=true; this.emit(new Event("abort")); }
    async send(body) {
      try {
        const r = this.result = await fetch(this.url,{method:this.method,headers:this.headers,body});
        this.status=r.status;
        this.response=this.responseType==="arraybuffer" ? await r.arrayBuffer() : this.responseType==="blob" ? await r.blob()
          : this.responseType==="json" ? await r.json() : (this.responseText=await r.text());
        if (this.aborted) return;
        this.readyState=4;
        this.emit(new Event("readystatechange"));
        this.emit(new Event("load"));
      } catch { this.emit(new Event("error")); }
      this.emit(new Event("loadend"));
    }
  };
  window.WebSocket = class extends Events {
    readyState=0;
    binaryType="blob";
    bufferedAmount=0;
    constructor(url) {
      super();
      if (socket && socket.readyState!==3) throw Error("Socket busy");
      socket=this; this.url=url;
      send({kind:"open"});
    }
    send(value) {
      if (this.readyState!==1) throw Error("Socket closed");
      if (typeof value==="string") send({kind:"text",data:value});
      else {
        const bytes=ArrayBuffer.isView(value) ? new Uint8Array(value.buffer,value.byteOffset,value.byteLength) : new Uint8Array(value);
        send({kind:"bytes",data:encode(bytes)});
      }
    }
    close() { if(this.readyState<2) {this.readyState=2;send({kind:"close"});} }
  };
  Object.assign(WebSocket,{CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3});
  function receive(event) {
    if (!native && event.source!==parent) return;
    let m;
    try { m=JSON.parse(event.data); } catch {return;}
    if (m?.token!==token) return;
    if (m.kind==="command") window.__openbotRemote?.[m.method]?.(...m.args);
    else if (m.is==="file") { pending.get(m.id)?.(m); pending.delete(m.id); }
    else if (socket) {
      if (m.is==="open") {socket.readyState=1;socket.emit(new Event("open"));}
      if (m.is==="close") {socket.readyState=3;socket.emit(new CloseEvent("close",{code:m.code}));}
      if (m.is==="bytes" || m.is==="text") {
        const data=m.is==="text" ? m.data : socket.binaryType==="arraybuffer" ? decode(m.data).buffer : new Blob([decode(m.data)]);
        socket.emit(new MessageEvent("message",{data}));
      }
    }
  }
  addEventListener("message",receive);
  if (native) document.addEventListener("message",receive);
  const blob = source => URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
  const lazy = new Map();
  async function read(name) {
    const r = await fetch(name);
    if (!r.ok) throw Error("Unavailable");
    return r.text();
  }
  window.xrLazy = name => {
    if (!lazy.has(name)) lazy.set(name,(async () => {
      const source = await read(name);
      if (name.startsWith("libopenh264/") && !window.xrH264)
        window.xrH264 = await import(blob(await read("libopenh264/index.js")));
      return import(blob(source.replaceAll("import.meta.url",JSON.stringify(new URL(name,url).href))));
    })());
    return lazy.get(name);
  };
  // Workers have no import map. Only pipeline functions cross a cycle in this graph.
  function workerBundle(entry) {
    const seen = new Set();
    let bundle = "\"use strict\";const xrModules={};\n";
    function include(name) {
      if (seen.has(name)) return;
      seen.add(name);
      const exports = [];
      const source = modules[name].replace(/import\s*\{([^}]+)\}\s*from\s*["']xr\/([^"']+)["'];?/g, (_,names,dep) => {
        if (dep==="stream/pipeline/index.js" && name!==entry)
          return names.split(",").map(n => "const "+n+"=(...a)=>xrModules['stream/pipeline/index.js']."+n.trim()+"(...a);").join("\n");
        include(dep);
        return "const {"+names.replace(/\s+as\s+/g,":")+"}=xrModules["+JSON.stringify(dep)+"];";
      }).replace(/^export (class|function|const|let|var) (\w+)/gm, (_,kind,key)=>{
        exports.push(key);
        return kind+" "+key;
      });
      bundle+="xrModules["+JSON.stringify(name)+"]=(()=>{\n"+source+"\nreturn {"+exports.join(",")+"};})();\n";
    }
    include(entry);
    return blob(bundle);
  }
  let workerEntry;
  window.xrWorker = name => {
    let worker, stopped=false;
    const queue=[];
    const proxy={
      postMessage(...args){ if(worker) worker.postMessage(...args); else queue.push(args); },
      terminate(){ stopped=true; worker?.terminate(); }
    };
    workerEntry ??= read(name).then(source=>{
      modules[name]=source.replaceAll('from "../','from "xr/stream/').replaceAll('from "./','from "xr/stream/pipeline/');
      return workerBundle(name);
    });
    workerEntry.then(href=>{
      if (stopped) return;
      worker=new Worker(href);
      worker.onmessage=e=>proxy.onmessage?.(e);
      worker.onerror=e=>proxy.onerror?.(e);
      for(const args of queue) worker.postMessage(...args);
      queue.length=0;
    }).catch(e=>proxy.onerror?.(e));
    return proxy;
  };
  const imports = {};
  for (const [name, source] of Object.entries(modules)) imports["xr/"+name]=blob(source);
  const map = document.createElement("script");
  map.type="importmap";
  map.textContent=JSON.stringify({imports});
  document.head.append(map);
  queueMicrotask(async () => { for(const name of entries) await import("xr/"+name); });
}`;
