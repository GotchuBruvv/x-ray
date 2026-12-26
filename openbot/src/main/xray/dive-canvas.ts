import { BrowserWindow, type Rectangle, screen } from "electron";
import type { DiveEvent } from "../../xray-pages";

/** Marks and labels point at something that is soon not there any more. Cards stay until they are read. */
const FADE_MS = 12_000;

/**
 * What OpenDive writes and draws on the screen itself: cards beside what they are about, words on things, marks, and its answers
 * under the island. The window covers the whole screen, lets every click through and is not in the pictures that OpenDive takes.
 * It has no preload and loads nothing, so what a model writes there can only ever be text.
 */
export class DiveCanvas {
  #window: BrowserWindow | null = null;
  #ready: Promise<void> = Promise.resolve();
  #cards = false;
  #poll: ReturnType<typeof setInterval> | null = null;
  #hide: ReturnType<typeof setTimeout> | null = null;
  #working = false;
  #color = "#ffb84d";
  /** goes up with every stop: what was asked for before it is not drawn any more */
  #round = 0;

  color(color: string): void {
    this.#color = color;
  }

  /** `island`: how far down the island reaches on that screen, so that an answer stands under it. Null: the answer is shown there. */
  tell(event: DiveEvent, island: (display: number) => number | null): void {
    if (event.ev === "task_started") {
      this.#working = true;
      this.#letThrough();
      if (this.#window) this.#run({});
    }
    if (event.ev === "clear" || event.ev === "stopped" || event.ev === "paused") {
      this.#wipe();
      return;
    }
    if (event.ev === "task_done") {
      this.#working = false;
      if (event.verdict === "cancelled") {
        this.#wipe();
        return;
      }
      if (event.verdict !== "verified" && event.note) this.#say(event.note, event, island);
      if (this.#window) this.#run({ fade: FADE_MS });
      this.#watch();
      this.#rest();
      return;
    }
    if (event.ev === "said" && event.text) this.#say(event.text, event, island);
    else if (event.ev === "draw" && event.shape) this.#draw(event.shape, event);
    else if (event.ev === "erase") this.#erase();
    else if (event.ev === "acting" && event.at && this.#window?.isVisible()) this.#run({ ripple: event.at });
  }

  stop(): void {
    if (this.#poll) clearInterval(this.#poll);
    if (this.#hide) clearTimeout(this.#hide);
    this.#poll = null;
    if (this.#window && !this.#window.isDestroyed()) this.#window.destroy();
    this.#window = null;
  }

  #say(text: string, event: DiveEvent, island: (display: number) => number | null): void {
    const under = island(this.#open(event));
    if (under !== null) {
      this.#cards = true;
      this.#run({ say: text, top: under + 8, ms: Math.min(45_000, 4_500 + text.length * 70) });
      this.#watch();
    }
    this.#rest();
  }

  #draw(shape: NonNullable<DiveEvent["shape"]>, event: DiveEvent): void {
    this.#open(event);
    this.#cards = true;
    this.#run({ draw: shape });
    this.#watch();
    this.#rest();
  }

  #letThrough(): void {
    if (this.#window && !this.#window.isDestroyed()) this.#window.setIgnoreMouseEvents(true);
  }

  /** The model takes away what it drew. Its answer stays. */
  #erase(): void {
    if (this.#window?.isVisible()) this.#run({ erase: true });
    this.#rest();
  }

  /** After a stop nothing is left, at once: the window goes first, and is empty when it comes back. */
  #wipe(): void {
    this.#round++;
    this.#cards = false;
    if (this.#hide) clearTimeout(this.#hide);
    this.#hide = null;
    const window = this.#window;
    if (!window || window.isDestroyed()) return;
    window.setIgnoreMouseEvents(true);
    window.hide();
    this.#run({ wipe: true });
  }

  /** An empty window over everything is not left there. */
  #rest(): void {
    if (this.#hide) clearTimeout(this.#hide);
    const mine = setTimeout(async () => {
      const window = this.#window;
      if (!window || window.isDestroyed()) return;
      const left: unknown = await window.webContents.executeJavaScript("dive.left()").catch(() => 0);
      if (this.#hide !== mine || window.isDestroyed()) return; // something new came meanwhile
      if (left) return this.#rest();
      this.#cards = false;
      window.hide();
    }, 3_000);
    this.#hide = mine;
  }

  #open(event: DiveEvent): number {
    const at = event.bounds ? screen.getDisplayMatching(process.platform === "win32" ? screen.screenToDipRect(null, event.bounds) : event.bounds) : screen.getPrimaryDisplay();
    if (!this.#window || this.#window.isDestroyed()) {
      const window = canvasWindow(at.bounds);
      this.#window = window;
      this.#ready = window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`).catch(() => undefined);
    }
    const now = this.#window.getBounds();
    if (now.x !== at.bounds.x || now.y !== at.bounds.y || now.width !== at.bounds.width || now.height !== at.bounds.height) this.#window.setBounds(at.bounds);
    if (!this.#window.isVisible()) this.#window.showInactive();
    this.#window.setAlwaysOnTop(true, "screen-saver");
    return at.id;
  }

  #run(what: object): void {
    const window = this.#window;
    if (!window) return;
    const round = this.#round;
    void this.#ready.then(() => {
      if (!window.isDestroyed() && round === this.#round) return window.webContents.executeJavaScript(`dive.take(${JSON.stringify({ ...what, free: !this.#working, color: this.#color })})`);
    }).catch(() => undefined);
  }

  /** When the work is over, every card has an X, and one button takes all away. Only these catch the mouse. While OpenDive works, no click may land here. */
  #watch(): void {
    if (this.#poll || !this.#cards || this.#working) return;
    let open = false;
    this.#poll = setInterval(async () => {
      const window = this.#window;
      if (!window || window.isDestroyed() || this.#working || !this.#cards) {
        if (window && !window.isDestroyed()) window.setIgnoreMouseEvents(true);
        if (this.#poll) clearInterval(this.#poll);
        this.#poll = null;
        return;
      }
      const mouse = screen.getCursorScreenPoint();
      const at = window.getBounds();
      const over: unknown = await window.webContents.executeJavaScript(`dive.over(${mouse.x - at.x},${mouse.y - at.y})`).catch(() => false);
      if (window.isDestroyed() || over === open || this.#working || !this.#cards || window !== this.#window) return;
      open = over === true;
      window.setIgnoreMouseEvents(!open);
      if (!open) this.#rest();
    }, 60);
  }
}

function canvasWindow(bounds: Rectangle): BrowserWindow {
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    transparent: true,
    frame: false,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    enableLargerThanScreen: true,
    hasShadow: false,
    skipTaskbar: true,
    backgroundColor: "#00000000",
    title: "OpenDive notes",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true },
  });
  window.setAlwaysOnTop(true, "screen-saver");
  window.setIgnoreMouseEvents(true);
  window.setContentProtection(true);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  return window;
}

export const PAGE = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>OpenDive notes</title><style>
html,body{margin:0;height:100%;overflow:hidden;background:transparent;font:15px/1.4 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;cursor:default;user-select:none}
.say{position:fixed;left:50%;translate:-50% 0;max-width:min(620px,70vw);padding:9px 18px;border-radius:22px;background:#0b0b0b;color:#fff;font-size:16px;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:0 6px 24px rgba(0,0,0,.28);animation:in .16s ease-out}
.note{position:fixed;max-width:320px;padding:11px 15px;border-radius:16px;background:#fff;color:#111;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:0 0 0 1px rgba(0,0,0,.08),0 8px 28px rgba(0,0,0,.22);animation:in .16s ease-out}
button{display:none;padding:0;border:0;background:#111;color:#fff;font:600 13px/24px system-ui;box-shadow:0 0 0 1px rgba(255,255,255,.35);cursor:pointer}
.free button{display:block}
.note>button,.say>button{position:absolute;left:-9px;top:-9px;width:24px;height:24px;border-radius:50%}
#all{position:fixed;left:50%;bottom:72px;translate:-50% 0;padding:3px 16px;border-radius:15px}
.free #all[hidden]{display:none}
.label{position:fixed;translate:-50% -50%;padding:3px 9px;border-radius:9px;background:#0b0b0b;color:#fff;font-size:13px;font-weight:600;white-space:nowrap;animation:in .16s ease-out}
svg{position:fixed;inset:0;width:100%;height:100%}
svg *{fill:none;stroke:var(--c);stroke-width:4;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:0;animation:line .3s ease-out}
.ripple{position:fixed;width:34px;height:34px;margin:-17px;border-radius:50%;border:3px solid var(--c);animation:ripple .45s ease-out forwards}
.out{opacity:0;transition:opacity .2s}
@keyframes in{from{opacity:0;transform:translateY(5px)}}@keyframes line{from{stroke-dashoffset:1}}@keyframes ripple{from{transform:scale(.2)}to{transform:scale(1.2);opacity:0}}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
</style><svg id="marks" aria-hidden="true"></svg><button id="all" type="button" hidden>Clear</button><script>
const marks=document.getElementById("marks"),X=v=>v/1000*innerWidth,Y=v=>v/1000*innerHeight;let bubble,late;const all=document.getElementById("all"),every=s=>[...document.querySelectorAll(s)];
const el=(cls,text)=>{const e=document.createElement("div");e.className=cls;e.textContent=text;document.body.append(e);return e};
const mark=(name,set)=>{const e=document.createElementNS("http://www.w3.org/2000/svg",name);for(const k in set)e.setAttribute(k,set[k]);e.setAttribute("pathLength",1);marks.append(e)};
const count=()=>{all.hidden=!every(".note,.say:not(.out)").length};
const shut=(e,go)=>{const x=document.createElement("button");x.type="button";x.textContent="\\u2715";x.setAttribute("aria-label","Close");x.onclick=()=>{go();count()};e.append(x)};
const wipe=()=>{clearTimeout(late);bubble=null;every(".note,.label,.say,.ripple").forEach(e=>e.remove());marks.replaceChildren();count()};all.onclick=wipe;
const hits=(a,b)=>a.left<b.right+6&&b.left<a.right+6&&a.top<b.bottom+6&&b.top<a.bottom+6;
const hush=()=>{clearTimeout(late);const b=bubble;bubble=null;if(b){b.classList.add("out");setTimeout(()=>b.remove(),200)}count()};
window.dive={
take(w){
document.documentElement.style.setProperty("--c",w.color);
if(w.erase){document.querySelectorAll(".note,.label").forEach(e=>e.remove());marks.replaceChildren()}
if(w.wipe)wipe();
document.documentElement.classList.toggle("free",w.free);
if(w.fade){const old=[...every(".label"),...marks.children];setTimeout(()=>{old.forEach(e=>e.classList.add("out"));setTimeout(()=>old.forEach(e=>e.remove()),200)},w.fade)}
if(w.say){if(bubble)bubble.remove();clearTimeout(late);bubble=el("say",w.say);bubble.style.top=w.top+"px";shut(bubble,hush);late=setTimeout(hush,w.ms)}
if(w.ripple){const r=el("ripple","");r.style.left=X(w.ripple.x)+"px";r.style.top=Y(w.ripple.y)+"px";setTimeout(()=>r.remove(),500)}
const s=w.draw;if(!s)return count();
if(s.is==="label"){const e=el("label",s.text);e.style.left=X(s.x)+"px";e.style.top=Y(s.y)+"px"}
if(s.is==="note"){const same=[...document.querySelectorAll(".note")].find(n=>Math.hypot(n.at[0]-s.x,n.at[1]-s.y)<4);if(same)same.remove();
const e=el("note",s.text);shut(e,()=>e.remove());e.at=[s.x,s.y];
const r=e.getBoundingClientRect();let left=Math.max(12,Math.min(innerWidth-r.width-12,X(s.x))),top=Math.max(12,Math.min(innerHeight-r.height-12,Y(s.y)));
for(let i=0;i<8;i++){const me={left,top,right:left+r.width,bottom:top+r.height},o=[...document.querySelectorAll(".note")].filter(n=>n!==e).map(n=>n.getBoundingClientRect()).find(b=>hits(me,b));if(!o)break;top=o.bottom+10;if(top+r.height>innerHeight-12){top=Y(s.y);left=o.left-r.width-10<12?o.right+10:o.left-r.width-10}}
e.style.left=left+"px";e.style.top=top+"px"}
if(s.is==="circle")mark("circle",{cx:X(s.x),cy:Y(s.y),r:Math.max(14,X(s.r))});
if(s.is==="box")mark("rect",{x:X(Math.min(s.x,s.x2)),y:Y(Math.min(s.y,s.y2)),width:X(Math.abs(s.x2-s.x)),height:Y(Math.abs(s.y2-s.y)),rx:10});
if(s.is==="arrow"){const a=X(s.x),b=Y(s.y),c=X(s.x2),d=Y(s.y2),t=Math.atan2(d-b,c-a),h=(k)=>(c-18*Math.cos(t+k))+" "+(d-18*Math.sin(t+k));mark("path",{d:"M"+a+" "+b+"L"+c+" "+d+"M"+h(.45)+"L"+c+" "+d+"L"+h(-.45)})}
count()
},
left(){return document.querySelectorAll(".note,.label").length+marks.childElementCount+(bubble?1:0)},
over(x,y){return every("button").some(b=>{const r=b.getBoundingClientRect();return r.width>0&&!b.closest(".out")&&x>=r.left-2&&x<r.right+2&&y>=r.top-2&&y<r.bottom+2})}
};
</script>`;
