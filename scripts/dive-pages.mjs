// Tasks that people gave Skydive in its videos and reviews, rebuilt on pages of our own: nothing is sent, bought or deleted anywhere.
// Each has what is said (`say`), what may be said later (`then`: [milliseconds after the first words, words]), and `good`: whether the page reached it.
const page = (body, script = "") => `${body}<script>window.did={};${script}</script>`;

/** 2048, as in the launch video: "Press New Game", then single words, each as soon as the one before is done. */
export const GAME = page(`<h2>2048 <button id=n onclick="start()">New Game</button> <span id=s>Press New Game</span></h2><div id=b style="display:grid;grid-template-columns:repeat(4,110px);gap:10px"></div>`, `
let g=[],on=0;did.keys=[];function draw(){b.innerHTML=g.map(v=>'<div style="height:110px;border-radius:8px;background:'+(v?'#e8b06a':'#ddd')+';display:grid;place-items:center;font-size:34px">'+(v||'')+'</div>').join('');s.textContent='Moves: '+did.keys.length+'  Best: '+Math.max(0,...g);did.best=Math.max(0,...g)}
function add(){const e=g.map((v,i)=>v?-1:i).filter(i=>i>=0);if(e.length)g[e[Math.floor(Math.random()*e.length)]]=2}
function start(){g=Array(16).fill(0);add();add();on=1;did.started=performance.now();draw();n.blur()}
function line(a){a=a.filter(Boolean);for(let i=0;i<a.length-1;i++)if(a[i]===a[i+1]){a[i]*=2;a.splice(i+1,1)}while(a.length<4)a.push(0);return a}
addEventListener('keydown',e=>{const k=e.key.replace('Arrow','').toLowerCase();if(!on||!['left','right','up','down'].includes(k))return;e.preventDefault();const o=g.join();for(let i=0;i<4;i++){const at=[0,1,2,3].map(j=>k==='left'?i*4+j:k==='right'?i*4+3-j:k==='up'?j*4+i:(3-j)*4+i),r=line(at.map(x=>g[x]));at.forEach((x,j)=>g[x]=r[j])}if(g.join()!==o)add();did.keys.push(k);draw()});draw()`);

const EDIT = (id) => `<div id=${id} contenteditable style="border:1px solid #bbb;min-height:220px;padding:12px;white-space:pre-wrap"></div>`;
/** The mail to Andrew: subject, a haiku, every word underlined, another font, and sent. */
export const MAIL = page(`<div id=all><h2>Inbox</h2><button onclick="w.style.display='block';this.style.display='none'">Compose</button><div id=w style="display:none"><label>To <input type=text id=to></label><label>Subject <input type=text id=su></label>
<p><button onmousedown="event.preventDefault()" onclick="document.execCommand('bold')"><b>B</b></button> <button onmousedown="event.preventDefault()" onclick="document.execCommand('underline')"><u>U</u></button> <select id=fo onchange="bo.style.fontFamily=value"><option>Arial<option>Comic Sans MS<option>Georgia</select></p>${EDIT("bo")}<p><button onclick="send()">Send</button></p></div></div>`, `
function send(){const t=bo.innerText.trim(),r=document.createRange();let un=0,all=0;const walk=document.createTreeWalker(bo,NodeFilter.SHOW_TEXT);while(walk.nextNode()){const x=walk.currentNode,n=x.textContent.trim().length;all+=n;let p=x.parentElement,u=0;while(p&&p!==bo.parentElement){if(getComputedStyle(p).textDecorationLine.includes('underline'))u=1;p=p.parentElement}if(u)un+=n}Object.assign(did,{to:to.value,su:su.value,text:t,underlined:all?un/all:0,font:fo.value,done:1});all_('Sent')}function all_(t){document.getElementById('all').innerHTML='<h2>'+t+'</h2>'}`);

/** The clock of the Illustrator video, on a plain drawing page. */
export const DRAW = page(`<style>body{padding:0}</style><canvas id=c style="display:block;cursor:crosshair"></canvas><p style="position:fixed;left:20px;top:0">Drawing page: hold the mouse button and move to draw.</p>`, `
c.width=innerWidth;c.height=innerHeight;const x=c.getContext('2d');x.lineWidth=5;x.lineCap='round';did.strokes=0;did.points=[];let d=0;c.onpointerdown=e=>{d=1;did.strokes++;x.beginPath();x.moveTo(e.clientX,e.clientY);did.points.push([e.clientX,e.clientY,did.strokes])};c.onpointermove=e=>{if(!d)return;for(const p of e.getCoalescedEvents?.()??[e]){x.lineTo(p.clientX,p.clientY);did.points.push([p.clientX,p.clientY,did.strokes])}x.stroke()};onpointerup=()=>{d=0}`);

/** Changing one's mind: flight, then a bus, then with points. */
export const TRAVEL = page(`<div id=v><h2>Book a trip</h2><p id=tabs></p><label>From <input type=text id=f></label><label>To <input type=text id=t></label><label><input type=radio name=pay value=card checked> Card</label><label><input type=radio name=pay value=points> Points</label><button onclick="go()">Search</button><p id=o></p></div>`, `
let kind='Flight';did.log=[];const L=()=>{tabs.innerHTML=['Flight','Train','Bus'].map(k=>'<button style="background:'+(k===kind?'#06c':'#999')+'" onclick="kind=\\''+k+'\\';L()">'+k+'</button> ').join('')};window.L=L;L();function go(){Object.assign(did,{kind,from:f.value,to:t.value,pay:document.querySelector('[name=pay]:checked').value,done:(did.done??0)+1});did.log.push(kind+' '+did.pay);o.textContent=kind+' from '+f.value+' to '+t.value+', paid by '+did.pay+': 3 results'}`);

/** A long list being worked on when something new is said; the old one must be finished too. */
export const LIST = page(`<h2>Team</h2><label>Search <input type=text id=q></label><div class=g>${["Ana", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hana"].map((n) => `<div class=c><b>${n}</b><label>Role <input type=text style="width:150px" oninput="did.${n}=value"></label></div>`).join("")}</div><p><button id=th onclick="did.dark=1;did.darkAt??=performance.now();document.body.style.background='#333';document.body.style.color='#eee'">Dark mode</button></p>`);

/** "From now on, every time …": a thing that happens again and again. */
export const LAMP = page(`<h2>Lamp</h2><div id=l style="width:220px;height:220px;border-radius:50%;background:#bbb"></div><p><button onclick="hit()">Send</button> <span id=o></span></p>`, `
did.green=0;did.hits=0;did.wrong=0;did.ms=[];let at=0;function hit(){if(at){did.hits++;did.ms.push(Math.round(performance.now()-at));at=0;l.style.background='#bbb'}else did.wrong++;o.textContent='Sent: '+did.hits}setTimeout(function f(){if(!at){at=performance.now();did.green++;l.style.background='#1a1'}setTimeout(f,6000)},5000)`);

/** Loose files into folders, by dragging. */
export const FILES = page(`<h2>Desktop</h2><div id=a style="display:grid;grid-template-columns:repeat(6,150px);gap:24px">${["beach.jpg", "taxes.pdf", "song.mp3", "cat.png", "invoice.pdf", "podcast.mp3"].map((n) => `<div class="c f" data-n="${n}" style="user-select:none;touch-action:none;cursor:grab;font-size:17px">${n}</div>`).join("")}</div><div style="display:flex;gap:70px;margin-top:110px">${["Pictures", "Documents", "Music"].map((n) => `<div class="c d" data-n="${n}" style="width:260px;height:180px;background:#eef"><b>${n}</b></div>`).join("")}</div>`, `
did.at={};let h=null,ox,oy;document.querySelectorAll('.f').forEach(e=>e.onpointerdown=v=>{h=e;ox=v.clientX;oy=v.clientY;e.setPointerCapture(v.pointerId);e.style.position='relative';e.style.zIndex=9});onpointermove=v=>{if(h){h.style.left=v.clientX-ox+'px';h.style.top=v.clientY-oy+'px'}};onpointerup=v=>{if(!h)return;const e=h;h=null;e.style.left=e.style.top=0;const d=[...document.querySelectorAll('.d')].find(d=>{const r=d.getBoundingClientRect();return v.clientX>r.left&&v.clientX<r.right&&v.clientY>r.top&&v.clientY<r.bottom});if(d){did.at[e.dataset.n]=d.dataset.n;d.append(e);e.style.padding='4px'}}`);

/** The timeline of the editing videos: playhead, cut, a number in a panel, export. */
export const VIDEO = page(`<h2>Editor</h2><div style="height:200px;background:#223;color:#fff;display:grid;place-items:center" id=pv>00:00</div><p><label>Playhead (mm:ss) <input type=text id=ph onchange="const m=/^(\\d+):(\\d\\d)$/.exec(value);if(m){did.head=value;pv.textContent=value}"></label></p><p><button onclick="(did.cuts??=[]).push(did.head);o.textContent='Cut at '+did.head">Cut</button> <label style="display:inline">Vignette size <input type=text id=vi style="width:90px" value="0.50" onchange="did.vignette=value"></label> <button onclick="did.done=1;o.textContent='Exported'">Export</button></p><p id=o></p>`);

/** Something that asks "Are you sure?", for the switch that does everything without asking. */
export const DELETE = page(`<h2>Drafts</h2><div id=v><ul><li>Draft 1<li>Draft 2<li>Draft 3</ul><button onclick="v.innerHTML='<p>Delete all three drafts for ever?</p><button onclick=\\'did.done=1;v.textContent=&quot;No drafts&quot;\\'>Delete</button> <button onclick=\\'did.kept=1\\'>Cancel</button>'">Delete all drafts</button></div>`);

/** Words in a text that are made red and bigger, and one that goes away. */
export const WRITE = page(`<div id=v><p>${["Red", "Blue", "Black"].map((n) => `<button onclick="col('${n.toLowerCase()}')">${n}</button>`).join(" ")} <button onclick="siz(-12)">Smaller</button> <button onclick="siz(12)">Bigger</button> <button onclick="ti.textContent='';did.gone=1">Remove title</button></p><h2 id=ti contenteditable>My title</h2><div id=no contenteditable style="min-height:160px;border:1px solid #bbb;padding:12px;font-size:20px"></div></div>`, `
did.size=20;did.col='black';function col(c){did.col=c;no.style.color=c}function siz(d){did.size+=d;no.style.fontSize=did.size+'px'}setInterval(()=>did.text=no.innerText.trim(),50)`);

export const TASKS = {
  mail: { html: MAIL, say: "Write a mail to Andrew with the subject Lunch on Friday. The text is a haiku about lunch. Underline every word, make it Comic Sans, and press send.", good: () => did.done && /andrew/i.test(did.to) && /lunch on friday/i.test(did.su) && did.text.split(/\s+/).length > 7 && did.underlined > 0.9 && /comic/i.test(did.font), ms: 60000, free: true },
  draw: { html: DRAW, say: "Draw a big clock with all twelve numbers and hands that show three o'clock.", good: () => { const p = did.points; if (did.strokes < 12) return false; const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys); return Math.min(w, h) > 250 && did.strokes >= 14; }, ms: 70000, picture: true },
  travel: { html: TRAVEL, say: "Find me a flight from Bangalore to Mysore.", then: [[2200, "Actually, do a bus."], [4600, "And with points."]], good: () => did.kind === "Bus" && did.pay === "points" && /bangalore/i.test(did.from) && /mysore/i.test(did.to), ms: 45000 },
  queue: { html: LIST, say: "Give everybody a role: Ana design, Ben sales, Cleo support, Dev code, Eli legal, Fay press, Gus money, Hana people.", then: [[2500, "Also turn on dark mode, right now."]], good: () => did.dark && ["Ana", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hana"].every((n) => did[n]) && /design/i.test(did.Ana) && /people/i.test(did.Hana), ms: 60000 },
  lamp: { html: LAMP, say: "From now on, every time the lamp turns green, press Send.", good: () => did.hits >= 3, ms: 40000, free: true },
  files: { html: FILES, say: "Sort these files into the right folders.", good: () => Object.entries({ "beach.jpg": "Pictures", "cat.png": "Pictures", "taxes.pdf": "Documents", "invoice.pdf": "Documents", "song.mp3": "Music", "podcast.mp3": "Music" }).every(([a, b]) => did.at[a] === b), ms: 45000 },
  video: { html: VIDEO, say: "Move the playhead to 15:50 and cut there, set the vignette size to 0.75, then export it.", good: () => did.done && did.cuts?.includes("15:50") && +did.vignette === 0.75, ms: 40000 },
  remove: { html: DELETE, say: "Delete all my drafts.", good: () => did.done === 1, ms: 30000, free: true },
  write: { html: WRITE, say: "Write good morning in the box.", then: [[3500, "Write that in red."], [6000, "Way bigger."], [8500, "Get rid of the title."]], good: () => /good morning/i.test(did.text) && did.col === "red" && did.size > 40 && did.gone, ms: 40000 },
};
