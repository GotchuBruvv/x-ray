/**
 * The hero object: a flight recorder, drawn one pixel per dither cell and scaled up by CSS.
 * Outside the scan window it is a lit solid. Inside, the same shape is measured for thickness, like an x-ray plate, and
 * the activity graph it holds shows through.
 */
const FRAG = `#version 300 es
precision highp float;
uniform vec2 R; uniform float T, S, B, K;
out vec4 o;

mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
float bx(vec3 p, vec3 b, float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float cy(vec3 p, float r, float h, float e){ vec2 d=abs(vec2(length(p.yz),p.x))-vec2(r,h)+e; return min(max(d.x,d.y),0.)+length(max(d,0.))-e; }

// chassis, memory cylinder on its cradle, connector block, locator beacon
float map(vec3 p){
  float d = bx(p-vec3(0.,-.42,0.), vec3(1.62,.5,.78), .07);
  d = max(d, -bx(p-vec3(0.,-.42,.8), vec3(1.42,.32,.06), .02));
  d = min(d, cy(p-vec3(.42,.62,0.), .6, .92, .09));
  d = min(d, cy(p-vec3(.42,.62,0.), .67, .07, .02));
  d = min(d, bx(p-vec3(-1.05,.32,0.), vec3(.4,.3,.5), .05));
  d = min(d, cy((p-vec3(-1.05,.82,0.)).yxz, .17, .26, .04));
  return d;
}
vec3 nrm(vec3 p){ vec2 e=vec2(.004,0.); return normalize(vec3(map(p+e.xyy)-map(p-e.xyy), map(p+e.yxy)-map(p-e.yxy), map(p+e.yyx)-map(p-e.yyx))); }

// closest approach of the view ray to a segment, for the graph inside
float seg(vec3 ro, vec3 rd, vec3 a, vec3 b){
  vec3 u=b-a, w=ro-a; float bb=dot(rd,u), c=dot(u,u), d=dot(rd,w), e=dot(u,w), D=c-bb*bb;
  float t=clamp((e-bb*d)/max(D,1e-4),0.,1.); vec3 q=a+u*t; return length(cross(q-ro,rd));
}
float dotAt(vec3 ro, vec3 rd, vec3 c, float r){ return smoothstep(r, r*.72, length(cross(c-ro,rd))); }

float b2(vec2 a){ a=floor(a); return fract(a.x/2.+a.y*a.y*.75); }
float b4(vec2 a){ return b2(.5*a)*.25+b2(a); }
float b8(vec2 a){ return b4(.5*a)*.25+b2(a); }

void main(){
  vec2 uv = (gl_FragCoord.xy-.5*R)/min(R.y, R.x*.86);
  vec3 ro = vec3(0.,0.,7.2), rd = normalize(vec3(uv*.56,-1.));
  float yaw = -.62+.34*sin(T*.21), pit = .36+K*.35+.05*sin(T*.33);
  ro.yz*=rot(-pit); rd.yz*=rot(-pit); ro.xz*=rot(yaw); rd.xz*=rot(yaw);

  float bnd = dot(ro,rd), disc = bnd*bnd-dot(ro,ro)+5.2;
  float lum = 0., solid = 0.;
  if(disc>0.){
    float t0 = -bnd-sqrt(disc), t1 = -bnd+sqrt(disc);
    float sx = gl_FragCoord.x/R.x;
    if(abs(sx-S)<B){
      // thickness along the ray, plus how close it grazes a surface (edges read brighter on a plate)
      float th=0., edge=9., st=(t1-t0)/44.;
      for(int i=0;i<44;i++){ float d=map(ro+rd*(t0+st*(float(i)+.5))); th+=step(d,0.)*st; edge=min(edge,abs(d)); }
      if(th>0.){
        solid=1.;
        lum = .07+.085*th;
        vec3 A[3]=vec3[3](vec3(-1.2,-.16,.1),vec3(-1.25,-.5,-.2),vec3(-1.15,-.72,.3));
        vec3 F[6]=vec3[6](vec3(-.25,-.12,.3),vec3(-.1,-.46,-.3),vec3(-.3,-.74,.05),vec3(1.2,-.2,-.2),vec3(1.1,-.62,.25),vec3(.42,.62,0.));
        float g=0.;
        for(int i=0;i<3;i++){
          g=max(g,dotAt(ro,rd,A[i],.13));
          for(int j=0;j<2;j++){ vec3 q=F[(i+j)%3]; g=max(g,.8*smoothstep(.026,.012,seg(ro,rd,A[i],q))); float u=fract(T*.35+float(i)*.31+float(j)*.5); g=max(g,dotAt(ro,rd,mix(A[i],q,u),.05)); }
        }
        for(int i=0;i<6;i++) g=max(g,dotAt(ro,rd,F[i],i==5?.2:.09));
        for(int i=0;i<3;i++){ g=max(g,.7*smoothstep(.026,.012,seg(ro,rd,F[i],F[3+i]))); g=max(g,dotAt(ro,rd,mix(F[i],F[3+i],fract(T*.4+float(i)*.37)),.05)); }
        // memory platters
        for(int i=0;i<5;i++){ vec3 c=vec3(-.2+.31*float(i),.62,0.); float t=(c.x-ro.x)/rd.x; float r=length((ro+rd*t).yz-c.yz); g=max(g,.55*smoothstep(.035,.0,abs(r-.42))); }
        lum=max(lum,g);
      }
    } else {
      float t=t0, d=1.; vec3 p;
      for(int i=0;i<56;i++){ p=ro+rd*t; d=map(p); if(d<.003||t>t1) break; t+=d; }
      if(d<.02&&t<t1){
        solid=1.; vec3 n=nrm(p);
        vec3 L=vec3(-.55,.75,.6); L.xz*=rot(yaw); L=normalize(L);
        float dif=max(dot(n,L),0.), rim=pow(1.-max(dot(n,-rd),0.),2.5);
        float spec=pow(max(dot(reflect(rd,n),L),0.),14.);
        float ao=clamp(map(p+n*.18)/.18,0.,1.);
        lum=(.05+.66*dif+.3*rim)*mix(.45,1.,ao)+.35*spec;
        // reflective stripes, as on a real recorder
        if(p.y<.06&&abs(p.x)<1.6){ float s=fract(p.x*.8+p.y*.8); lum*= s<.22?1.75:.8; }
        lum=pow(lum,.92);
      }
    }
  }
  float on = step(b8(gl_FragCoord.xy)+.03, lum);
  o = vec4(vec3(.949,.949,.933)*on, 1.)*max(on, solid*.93);
}`;
const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;

export interface Frame { time: number; scan: number; band: number; tilt: number }

/** Returns null when WebGL 2 is unavailable; the page works without the object. */
export function createRecorder(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('hero shader:', gl.getShaderInfoLog(s)); return null; }
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const u = Object.fromEntries(['R', 'T', 'S', 'B', 'K'].map((n) => [n, gl.getUniformLocation(prog, n)]));
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const cell = Math.max(3, Math.min(5, Math.round(w / 340)));
    canvas.width = Math.max(1, Math.ceil(w / cell)); canvas.height = Math.max(1, Math.ceil(h / cell));
    canvas.parentElement?.style.setProperty('--cell', `${cell}px`);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  return {
    resize,
    draw(f: Frame) {
      gl.uniform2f(u.R, canvas.width, canvas.height);
      gl.uniform1f(u.T, f.time); gl.uniform1f(u.S, f.scan); gl.uniform1f(u.B, f.band); gl.uniform1f(u.K, f.tilt);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() { gl.deleteProgram(prog); },
  };
}
