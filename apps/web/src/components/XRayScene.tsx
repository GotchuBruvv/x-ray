import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { EffectComposer, Bloom, ChromaticAberration } from '@react-three/postprocessing';

const AGENT_COLORS = ['#F5A35C', '#3DD6F5', '#9B7BFF'] as const;

interface AgentOrbitConfig {
  color: string;
  speed: number;
  offset: number;
  points: [number, number, number][];
}

const AGENT_ORBITS: AgentOrbitConfig[] = [
  {
    color: AGENT_COLORS[0], // claude
    speed: 0.072,
    offset: 0.04,
    points: [
      [-1.72, 0.92, 0.88],
      [0.18, 1.08, 1.28],
      [1.68, 0.34, 0.36],
      [1.18, -0.58, -1.02],
      [-0.56, -0.24, -1.26],
      [-1.62, 0.3, -0.24],
    ],
  },
  {
    color: AGENT_COLORS[1], // codex
    speed: 0.062,
    offset: 0.36,
    points: [
      [1.62, 0.86, -0.76],
      [0.34, 0.4, -1.38],
      [-1.42, -0.18, -0.92],
      [-1.58, -0.84, 0.46],
      [0.12, -0.98, 1.24],
      [1.54, -0.1, 0.88],
    ],
  },
  {
    color: AGENT_COLORS[2], // antigravity
    speed: 0.056,
    offset: 0.68,
    points: [
      [-0.36, 1.12, -1.16],
      [1.32, 0.8, 0.22],
      [1.04, -0.44, 1.28],
      [-0.84, -0.92, 0.84],
      [-1.5, 0.14, -0.42],
      [-0.92, 0.9, -0.94],
    ],
  },
];

interface FileNodeDef {
  pos: [number, number, number];
  size: number;
  tint: string;
  rotationY?: number;
}

const FILE_NODES: FileNodeDef[] = [
  // Top plane: user space / agent targets
  { pos: [-1.15, 0.85, -0.55], size: 0.2, tint: '#F5A35C', rotationY: 0.04 },
  { pos: [0.65, 0.85, -0.95], size: 0.175, tint: '#DCE3F2', rotationY: -0.05 },
  { pos: [1.18, 0.85, 0.68], size: 0.21, tint: '#3DD6F5', rotationY: 0.02 },
  { pos: [-0.35, 0.85, 1.05], size: 0.17, tint: '#9B7BFF', rotationY: -0.03 },
  { pos: [0.1, 0.85, 0.05], size: 0.22, tint: '#3DFFA8', rotationY: 0.0 },
  // Quiet peripheral top glyphs
  { pos: [1.35, 0.85, -0.25], size: 0.145, tint: '#7D8AA5', rotationY: 0.06 },
  { pos: [-1.3, 0.85, 0.62], size: 0.145, tint: '#7D8AA5', rotationY: -0.04 },

  // Middle plane: files / processes
  { pos: [-1.32, 0.0, 0.72], size: 0.19, tint: '#DCE3F2', rotationY: 0.03 },
  { pos: [-0.48, 0.0, -0.78], size: 0.215, tint: '#F5A35C', rotationY: -0.02 },
  { pos: [0.52, 0.0, 0.86], size: 0.195, tint: '#3DD6F5', rotationY: 0.04 },
  { pos: [1.35, 0.0, -0.42], size: 0.185, tint: '#9B7BFF', rotationY: -0.05 },
  { pos: [0.22, 0.0, -0.08], size: 0.21, tint: '#3DFFA8', rotationY: 0.0 },
  { pos: [-0.95, 0.0, -0.05], size: 0.165, tint: '#8A95AD', rotationY: 0.05 },
  // Quiet peripheral middle glyphs
  { pos: [1.18, 0.0, 0.35], size: 0.14, tint: '#75829D', rotationY: -0.03 },
  { pos: [-0.28, 0.0, 1.32], size: 0.14, tint: '#75829D', rotationY: 0.02 },

  // Bottom plane: kernel / network
  { pos: [-1.05, -0.85, -0.82], size: 0.185, tint: '#3DD6F5', rotationY: -0.04 },
  { pos: [0.88, -0.85, -0.68], size: 0.2, tint: '#9B7BFF', rotationY: 0.03 },
  { pos: [0.95, -0.85, 0.9], size: 0.175, tint: '#F5A35C', rotationY: -0.02 },
  { pos: [-0.72, -0.85, 0.95], size: 0.19, tint: '#3DFFA8', rotationY: 0.04 },
  { pos: [0.05, -0.85, 0.12], size: 0.21, tint: '#DCE3F2', rotationY: 0.0 },
  // Quiet peripheral bottom glyphs
  { pos: [-1.38, -0.85, 0.12], size: 0.14, tint: '#75829D', rotationY: 0.05 },
  { pos: [0.15, -0.85, -1.24], size: 0.14, tint: '#75829D', rotationY: -0.03 },
];

const EDGE_PAIRS: [number, number, string][] = [
  [0, 8, '#F5A35C'],   // 0
  [8, 11, '#F5A35C'],  // 1
  [11, 4, '#3DFFA8'],  // 2
  [2, 9, '#3DD6F5'],   // 3
  [9, 15, '#3DD6F5'],  // 4
  [3, 10, '#9B7BFF'],  // 5
  [10, 16, '#9B7BFF'], // 6
  [4, 1, '#DCE3F2'],   // 7
  [7, 12, '#DCE3F2'],  // 8
  [12, 18, '#3DFFA8'], // 9
  [8, 19, '#F5A35C'],  // 10
  [9, 17, '#3DD6F5'],  // 11
  [11, 19, '#3DFFA8'], // 12
  [1, 10, '#9B7BFF'],  // 13
];

interface TouchEventDef {
  start: number;
  duration: number;
  agentIdx: 0 | 1 | 2;
  edgeIdx: number;
  reverse?: boolean;
}

/** Deterministic illustrative script: light pulses travel ONLY when an agent touches a file */
const SCRIPT_DURATION = 16.0;
const TOUCH_SCRIPT: TouchEventDef[] = [
  // Claude (#F5A35C) sequence
  { start: 0.4, duration: 2.1, agentIdx: 0, edgeIdx: 0 },
  { start: 2.6, duration: 1.9, agentIdx: 0, edgeIdx: 1 },
  { start: 6.2, duration: 2.2, agentIdx: 0, edgeIdx: 10 },
  { start: 10.6, duration: 2.0, agentIdx: 0, edgeIdx: 0, reverse: true },
  { start: 13.0, duration: 1.8, agentIdx: 0, edgeIdx: 2 },

  // Codex (#3DD6F5) sequence
  { start: 1.8, duration: 2.2, agentIdx: 1, edgeIdx: 3 },
  { start: 4.5, duration: 2.0, agentIdx: 1, edgeIdx: 4 },
  { start: 8.1, duration: 2.1, agentIdx: 1, edgeIdx: 11 },
  { start: 11.4, duration: 2.0, agentIdx: 1, edgeIdx: 3, reverse: true },

  // Antigravity (#9B7BFF) sequence
  { start: 3.1, duration: 2.1, agentIdx: 2, edgeIdx: 5 },
  { start: 5.8, duration: 2.0, agentIdx: 2, edgeIdx: 6 },
  { start: 9.0, duration: 2.1, agentIdx: 2, edgeIdx: 13 },
  { start: 12.2, duration: 2.1, agentIdx: 2, edgeIdx: 9 },
  { start: 14.1, duration: 1.7, agentIdx: 2, edgeIdx: 7 },
];

const STATIC_PREVIEW_TIME = 2.65;
const SCAN_PERIOD = 7.6;
const SCAN_SWEEP_SPAN = 5.4;
const SCAN_TOP_Y = 1.32;
const SCAN_BOTTOM_Y = -1.32;
const STATIC_SCAN_Y = 0.08;

const GLYPH_VERT = /* glsl */ `
  attribute vec3 aTint;
  attribute float aEnergy;
  attribute float aScan;

  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vTint;
  varying float vEnergy;
  varying float vScan;
  varying float vCamDist;

  void main() {
    vLocalPos = position;
    vLocalNormal = normalize(normal);
    vTint = aTint;
    vEnergy = aEnergy;
    vScan = aScan;

    vec4 localInst = instanceMatrix * vec4(position, 1.0);
    vec4 worldPos = modelMatrix * localInst;
    vec3 toCam = cameraPosition - worldPos.xyz;
    vCamDist = length(toCam);
    vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    vViewDir = toCam / max(vCamDist, 0.0001);

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const GLYPH_FRAG = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  varying vec3 vLocalNormal;
  varying vec3 vTint;
  varying float vEnergy;
  varying float vScan;
  varying float vCamDist;

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDir);
    float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.25);

    // Coordinates normalized to half-extents of RoundedBoxGeometry(1, 0.085, 1.24)
    vec2 uv = vec2(vLocalPos.x / 0.5, vLocalPos.z / 0.62);
    float edgeDist = max(abs(uv.x), abs(uv.y));
    float bezel = smoothstep(0.77, 0.94, edgeDist);
    float topMask = smoothstep(0.55, 0.88, abs(vLocalNormal.y));

    // Tiny etched horizontal file rows on the top glass surface
    float line1 = (1.0 - smoothstep(0.032, 0.072, abs(uv.y + 0.24))) * step(-0.56, uv.x) * step(uv.x, 0.42);
    float line2 = (1.0 - smoothstep(0.032, 0.072, abs(uv.y - 0.02))) * step(-0.56, uv.x) * step(uv.x, 0.22);
    float line3 = (1.0 - smoothstep(0.032, 0.072, abs(uv.y - 0.28))) * step(-0.56, uv.x) * step(uv.x, 0.02);
    float headerDot = (1.0 - smoothstep(0.055, 0.11, length(uv - vec2(-0.46, -0.50))));
    float glyphPattern = clamp((line1 + line2 + line3) * 0.58 + headerDot * 0.85, 0.0, 1.0) * topMask;

    // Slight cool x-ray shift when the scanning plane passes over the glyph
    vec3 scanCol = vec3(0.68, 0.93, 1.0);
    vec3 accent = mix(vTint, scanCol, clamp(vScan * 0.68, 0.0, 0.72));
    vec3 baseGlass = vec3(0.075, 0.098, 0.145);

    float rim = max(fresnel, bezel * topMask * 0.88);
    float energyGlow = clamp(vEnergy, 0.0, 1.6);

    vec3 col = baseGlass * (0.55 + energyGlow * 0.35);
    col += accent * (0.28 + rim * 0.72) * (0.58 + energyGlow * 0.85);
    col += accent * glyphPattern * (0.32 + energyGlow * 0.62);
    col += vec3(0.95, 0.98, 1.0) * (fresnel * 0.18 + vScan * bezel * 0.42);

    float alpha = 0.16 + rim * 0.58 + glyphPattern * 0.28 + energyGlow * 0.14;
    alpha = clamp(alpha, 0.12, 0.92);

    // Subtle atmospheric depth falloff matching scene fog
    float fogFactor = exp(-pow(max(vCamDist - 5.2, 0.0) * 0.14, 2.0));
    gl_FragColor = vec4(col, alpha * clamp(fogFactor, 0.35, 1.0));
  }
`;

const EDGE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const EDGE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uBaseOpacity;
  uniform float uPulsePos;
  uniform float uPulseStrength;
  uniform float uPulseDir;

  varying vec2 vUv;

  void main() {
    float t = vUv.x;
    float signedDelta = (uPulsePos - t) * uPulseDir;

    // Tapered comet pulse: crisp front edge, smooth trailing tail
    float head = exp(-pow(signedDelta * 16.0, 2.0));
    float tail = step(0.0, signedDelta) * exp(-signedDelta * 8.5);
    float pulse = clamp(head * 1.15 + tail * 0.72, 0.0, 1.35) * uPulseStrength;

    // Subtle fade at the exact tube endpoints so lines tuck cleanly under wafers
    float endMask = smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.94, t);

    vec3 col = mix(uColor, vec3(0.96, 0.99, 1.0), clamp(head * 0.55 * uPulseStrength, 0.0, 0.65));
    float alpha = (uBaseOpacity * endMask + pulse * 0.92);

    gl_FragColor = vec4(col * (1.0 + pulse * 0.85), clamp(alpha, 0.0, 0.98));
  }
`;

const HALO_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const HALO_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;

  varying vec3 vNormalW;
  varying vec3 vViewDir;

  void main() {
    float ndv = max(dot(normalize(vNormalW), normalize(vViewDir)), 0.0);
    float glow = pow(ndv, 3.4) * uIntensity;
    gl_FragColor = vec4(uColor, glow);
  }
`;

const SCAN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SCAN_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;

  varying vec2 vUv;

  void main() {
    vec2 p = vUv - 0.5;
    float boxDist = max(abs(p.x), abs(p.y)) * 2.0;

    // Fine internal x-ray coordinate grid
    vec2 g = abs(fract(vUv * 12.0 - 0.5) - 0.5) / max(fwidth(vUv * 12.0), vec2(0.002));
    float gridLine = 1.0 - min(min(g.x, g.y), 1.0);

    // Hairline glowing rim along the lattice cut perimeter
    float rim = smoothstep(0.955, 0.996, boxDist);
    float innerRim = smoothstep(0.86, 0.985, boxDist) * (1.0 - rim);

    // Subtle radial falloff keeps center delicate and unobtrusive
    float centerVeil = (1.0 - smoothstep(0.0, 0.95, length(p) * 1.4)) * 0.14;
    float scanShimmer = 0.06 + 0.04 * sin(vUv.x * 38.0 + vUv.y * 10.0);

    float alpha = (centerVeil + gridLine * 0.11 + innerRim * 0.18 + rim * 0.72 + scanShimmer * 0.25) * uOpacity;
    vec3 col = mix(uColor, vec3(0.88, 0.97, 1.0), rim * 0.65);

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.68));
  }
`;

/** Builds thin grid lines for an internal architectural plane */
function LatticePlane({ y, opacity }: { y: number; opacity: number }) {
  const geometry = useMemo(() => {
    const half = 1.9;
    const step = 0.6333;
    const verts: number[] = [];
    for (let i = -3; i <= 3; i++) {
      const c = Math.max(-half, Math.min(half, i * step));
      verts.push(-half, y, c, half, y, c);
      verts.push(c, y, -half, c, y, half);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    return g;
  }, [y]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <group>
      <mesh position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[3.8, 3.8]} />
        <meshBasicMaterial
          color="#101724"
          transparent
          opacity={opacity * 0.18}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineSegments geometry={geometry}>
        <lineBasicMaterial color="#8d9ec2" transparent opacity={opacity} depthWrite={false} />
      </lineSegments>
    </group>
  );
}

/** Outer translucent wireframe chassis + vertical rails + precision ticks */
function ComputerLattice() {
  const outerGeo = useMemo(() => {
    const box = new THREE.BoxGeometry(4.06, 2.52, 4.06);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, []);

  const cornerGeo = useMemo(() => {
    const verts: number[] = [];
    const hx = 2.03;
    const hy = 1.26;
    const hz = 2.03;
    const len = 0.3;

    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const x = sx * hx;
          const y = sy * hy;
          const z = sz * hz;
          verts.push(x, y, z, x - sx * len, y, z);
          verts.push(x, y, z, x, y - sy * len, z);
          verts.push(x, y, z, x, y, z - sz * len);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    return g;
  }, []);

  const spineGeo = useMemo(() => {
    const verts: number[] = [];
    const positions: [number, number][] = [
      [-1.9, -1.9],
      [1.9, -1.9],
      [1.9, 1.9],
      [-1.9, 1.9],
      [0, 0],
    ];
    for (const [x, z] of positions) {
      verts.push(x, -1.26, z, x, 1.26, z);
    }
    // Small horizontal altitude tick marks along the outer corner spines
    const tickLen = 0.09;
    for (const [x, z] of positions.slice(0, 4)) {
      const sx = Math.sign(x);
      for (let i = -4; i <= 4; i++) {
        if (i === 0) continue;
        const y = i * 0.25;
        verts.push(x, y, z, x - sx * tickLen, y, z);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    return g;
  }, []);

  useEffect(() => {
    return () => {
      outerGeo.dispose();
      cornerGeo.dispose();
      spineGeo.dispose();
    };
  }, [outerGeo, cornerGeo, spineGeo]);

  return (
    <group>
      <mesh>
        <boxGeometry args={[4.04, 2.5, 4.04]} />
        <meshBasicMaterial
          color="#0c121e"
          transparent
          opacity={0.055}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineSegments geometry={outerGeo}>
        <lineBasicMaterial color="#677796" transparent opacity={0.18} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={cornerGeo}>
        <lineBasicMaterial color="#dce4f4" transparent opacity={0.44} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={spineGeo}>
        <lineBasicMaterial color="#586785" transparent opacity={0.18} depthWrite={false} />
      </lineSegments>

      <LatticePlane y={0.85} opacity={0.11} />
      <LatticePlane y={0.0} opacity={0.14} />
      <LatticePlane y={-0.85} opacity={0.11} />
    </group>
  );
}

interface BuiltEdge {
  curve: THREE.QuadraticBezierCurve3;
  tubeGeo: THREE.TubeGeometry;
  material: THREE.ShaderMaterial;
  fromNode: number;
  toNode: number;
}

function getScanState(time: number): { y: number; opacity: number } {
  const cycle = time % SCAN_PERIOD;
  if (cycle >= SCAN_SWEEP_SPAN) {
    return { y: SCAN_BOTTOM_Y, opacity: 0 };
  }
  const u = cycle / SCAN_SWEEP_SPAN;
  const y = THREE.MathUtils.lerp(SCAN_TOP_Y, SCAN_BOTTOM_Y, u);
  const fadeIn = THREE.MathUtils.smoothstep(u, 0.0, 0.12);
  const fadeOut = 1.0 - THREE.MathUtils.smoothstep(u, 0.84, 1.0);
  return { y, opacity: fadeIn * fadeOut };
}

function SceneRig({ reducedMotion, active }: { reducedMotion: boolean; active: boolean }) {
  const rootRef = useRef<THREE.Group>(null);
  const glyphsRef = useRef<THREE.InstancedMesh>(null);
  const pipsRef = useRef<THREE.InstancedMesh>(null);
  const scanGroupRef = useRef<THREE.Group>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const pointerSmoothRef = useRef({ x: 0, y: 0 });
  const orbRefs = useRef<(THREE.Group | null)[]>([]);
  const innerRingRefs = useRef<(THREE.Mesh | null)[]>([]);
  const outerRingRefs = useRef<(THREE.Mesh | null)[]>([]);
  const animTimeRef = useRef(STATIC_PREVIEW_TIME);

  const orbPosVecs = useMemo(() => AGENT_ORBITS.map(() => new THREE.Vector3()), []);
  const tmpMatrix = useMemo(() => new THREE.Matrix4(), []);
  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpEuler = useMemo(() => new THREE.Euler(), []);
  const tmpScale = useMemo(() => new THREE.Vector3(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);
  const scanTint = useMemo(() => new THREE.Color('#B8F1FF'), []);
  const baseNodeColors = useMemo(() => FILE_NODES.map((n) => new THREE.Color(n.tint)), []);
  const nodeEnergy = useMemo(() => new Float32Array(FILE_NODES.length), []);
  const nodeScan = useMemo(() => new Float32Array(FILE_NODES.length), []);
  const nodeTargetEnergy = useMemo(() => new Float32Array(FILE_NODES.length), []);

  const { camera, size, invalidate } = useThree();

  // Thin rounded glass wafer geometry shared across all file glyph instances
  const glyphGeo = useMemo(() => {
    const geo = new RoundedBoxGeometry(1, 0.085, 1.24, 2, 0.042);
    const tintArray = new Float32Array(FILE_NODES.length * 3);
    for (let i = 0; i < FILE_NODES.length; i++) {
      const c = baseNodeColors[i];
      tintArray[i * 3] = c.r;
      tintArray[i * 3 + 1] = c.g;
      tintArray[i * 3 + 2] = c.b;
    }
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tintArray, 3));
    geo.setAttribute('aEnergy', new THREE.InstancedBufferAttribute(new Float32Array(FILE_NODES.length), 1));
    geo.setAttribute('aScan', new THREE.InstancedBufferAttribute(new Float32Array(FILE_NODES.length), 1));
    return geo;
  }, [baseNodeColors]);

  const glyphMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLYPH_VERT,
        fragmentShader: GLYPH_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const pipGeo = useMemo(() => new THREE.SphereGeometry(0.014, 8, 8), []);
  const pipMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    [],
  );

  // Shared agent orb geometries & soft additive halo shader
  const orbCoreGeo = useMemo(() => new THREE.SphereGeometry(0.048, 20, 20), []);
  const orbRingInnerGeo = useMemo(() => new THREE.TorusGeometry(0.108, 0.0038, 8, 48), []);
  const orbRingOuterGeo = useMemo(() => new THREE.TorusGeometry(0.148, 0.0022, 8, 48), []);
  const orbHaloGeo = useMemo(() => new THREE.SphereGeometry(0.28, 18, 18), []);

  const orbCoreMats = useMemo(
    () =>
      AGENT_ORBITS.map((cfg) => {
        const c = new THREE.Color(cfg.color).multiplyScalar(1.38);
        return new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
      }),
    [],
  );

  const orbHaloMats = useMemo(
    () =>
      AGENT_ORBITS.map(
        (cfg) =>
          new THREE.ShaderMaterial({
            uniforms: {
              uColor: { value: new THREE.Color(cfg.color) },
              uIntensity: { value: 0.44 },
            },
            vertexShader: HALO_VERT,
            fragmentShader: HALO_FRAG,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
      ),
    [],
  );

  // X-ray scanning plane resources
  const scanPlaneGeo = useMemo(() => new THREE.PlaneGeometry(4.02, 4.02), []);
  const scanBorderGeo = useMemo(() => {
    const h = 2.01;
    const pts = [
      new THREE.Vector3(-h, 0, -h),
      new THREE.Vector3(h, 0, -h),
      new THREE.Vector3(h, 0, h),
      new THREE.Vector3(-h, 0, h),
    ];
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, []);
  const scanPlaneMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color('#7CE4FF') },
          uOpacity: { value: 0 },
        },
        vertexShader: SCAN_VERT,
        fragmentShader: SCAN_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  const scanBorderMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#9BEBFF',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );

  // Agent orbit curves and guide hairlines
  const orbitCurves = useMemo(
    () =>
      AGENT_ORBITS.map(
        (cfg) =>
          new THREE.CatmullRomCurve3(
            cfg.points.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
            true,
            'catmullrom',
            0.55,
          ),
      ),
    [],
  );

  const orbitLineGeos = useMemo(
    () => orbitCurves.map((curve) => new THREE.BufferGeometry().setFromPoints(curve.getPoints(104))),
    [orbitCurves],
  );

  // Hairline bezier edge tubes with shader-driven light pulses
  const builtEdges = useMemo<BuiltEdge[]>(() => {
    return EDGE_PAIRS.map(([aIdx, bIdx, color], idx) => {
      const a = new THREE.Vector3(...FILE_NODES[aIdx].pos);
      const b = new THREE.Vector3(...FILE_NODES[bIdx].pos);
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.y += idx % 2 === 0 ? 0.24 : -0.22;
      mid.x += (idx % 3 === 0 ? 1 : -1) * 0.14;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.0028, 5, false);
      const baseOpacity = 0.12;
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uBaseOpacity: { value: baseOpacity },
          uPulsePos: { value: 0 },
          uPulseStrength: { value: 0 },
          uPulseDir: { value: 1 },
        },
        vertexShader: EDGE_VERT,
        fragmentShader: EDGE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      return {
        curve,
        tubeGeo,
        material,
        fromNode: aIdx,
        toNode: bIdx,
      };
    });
  }, []);

  // Ephemeral agent-to-file touch tether lines (one per agent, pre-allocated buffers)
  const tetherLines = useMemo(() => {
    return AGENT_ORBITS.map((cfg) => {
      const positions = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      return { geo, mat, positions, line };
    });
  }, []);

  // Dispose all GPU resources cleanly on unmount
  useEffect(() => {
    return () => {
      glyphGeo.dispose();
      glyphMaterial.dispose();
      pipGeo.dispose();
      pipMat.dispose();
      orbCoreGeo.dispose();
      orbRingInnerGeo.dispose();
      orbRingOuterGeo.dispose();
      orbHaloGeo.dispose();
      orbCoreMats.forEach((m) => m.dispose());
      orbHaloMats.forEach((m) => m.dispose());
      scanPlaneGeo.dispose();
      scanBorderGeo.dispose();
      scanPlaneMat.dispose();
      scanBorderMat.dispose();
      orbitLineGeos.forEach((g) => g.dispose());
      builtEdges.forEach((e) => {
        e.tubeGeo.dispose();
        e.material.dispose();
      });
      tetherLines.forEach((t) => {
        t.geo.dispose();
        t.mat.dispose();
      });
    };
  }, [
    glyphGeo,
    glyphMaterial,
    pipGeo,
    pipMat,
    orbCoreGeo,
    orbRingInnerGeo,
    orbRingOuterGeo,
    orbHaloGeo,
    orbCoreMats,
    orbHaloMats,
    scanPlaneGeo,
    scanBorderGeo,
    scanPlaneMat,
    scanBorderMat,
    orbitLineGeos,
    builtEdges,
    tetherLines,
  ]);

  // Pointer parallax tracking (only while actively animating)
  useEffect(() => {
    if (!active) return;
    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.x = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointerRef.current.y = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [active]);

  // Shared deterministic evaluation of script, orbs, edges, scan plane, and instanced glyphs
  const evaluateFrame = useMemo(() => {
    return (t: number, dt: number, instant: boolean) => {
      const energyAttr = glyphGeo.getAttribute('aEnergy') as THREE.InstancedBufferAttribute;
      const scanAttr = glyphGeo.getAttribute('aScan') as THREE.InstancedBufferAttribute;
      const energyArr = energyAttr.array as Float32Array;
      const scanArr = scanAttr.array as Float32Array;
      const glyphs = glyphsRef.current;
      const pips = pipsRef.current;

      // 1. Move agent orbs along closed Catmull-Rom trajectories
      for (let i = 0; i < AGENT_ORBITS.length; i++) {
        const cfg = AGENT_ORBITS[i];
        const u = (cfg.offset + t * cfg.speed) % 1;
        orbitCurves[i].getPointAt(u, orbPosVecs[i]);
        const grp = orbRefs.current[i];
        if (grp) {
          grp.position.copy(orbPosVecs[i]);
        }
        const inner = innerRingRefs.current[i];
        if (inner) {
          inner.rotation.x = Math.PI / 2 + Math.sin(t * 0.45 + i) * 0.18;
          inner.rotation.z = t * 0.55 + i * 1.1;
        }
        const outer = outerRingRefs.current[i];
        if (outer) {
          outer.rotation.x = 0.65 + Math.cos(t * 0.35 + i) * 0.22;
          outer.rotation.y = -t * 0.42 + i * 0.9;
        }
      }

      // 2. Reset edge pulses, tether lines, and per-node target energy
      for (let i = 0; i < builtEdges.length; i++) {
        builtEdges[i].material.uniforms.uPulseStrength.value = 0;
      }
      for (let i = 0; i < tetherLines.length; i++) {
        tetherLines[i].mat.opacity = 0;
      }
      nodeTargetEnergy.fill(0);

      // 3. Apply illustrative touch script (pulses ONLY appear during an active touch)
      const scriptT = t % SCRIPT_DURATION;
      for (let eIdx = 0; eIdx < TOUCH_SCRIPT.length; eIdx++) {
        const ev = TOUCH_SCRIPT[eIdx];
        const elapsed = scriptT - ev.start;
        if (elapsed < 0 || elapsed > ev.duration) continue;

        const progress = elapsed / ev.duration;
        const envelope =
          THREE.MathUtils.smoothstep(progress, 0.0, 0.16) *
          (1.0 - THREE.MathUtils.smoothstep(progress, 0.84, 1.0));

        const edge = builtEdges[ev.edgeIdx];
        const pulseU = ev.reverse ? 1.0 - progress : progress;
        const dir = ev.reverse ? -1.0 : 1.0;

        edge.material.uniforms.uPulsePos.value = pulseU;
        edge.material.uniforms.uPulseStrength.value = Math.max(
          edge.material.uniforms.uPulseStrength.value,
          envelope,
        );
        edge.material.uniforms.uPulseDir.value = dir;

        // Light up source & destination file glyphs cleanly as pulse leaves/arrives
        const srcIdx = ev.reverse ? edge.toNode : edge.fromNode;
        const dstIdx = ev.reverse ? edge.fromNode : edge.toNode;
        const srcHit = Math.max(0, 1.0 - progress / 0.36);
        const dstHit = Math.max(0, 1.0 - Math.abs(progress - 0.82) / 0.28);
        nodeTargetEnergy[srcIdx] = Math.max(nodeTargetEnergy[srcIdx], srcHit * 1.15);
        nodeTargetEnergy[dstIdx] = Math.max(nodeTargetEnergy[dstIdx], dstHit * 1.35);

        // Draw subtle ephemeral tether from active agent orb to touched node
        const tether = tetherLines[ev.agentIdx];
        const targetNode = FILE_NODES[progress < 0.5 ? srcIdx : dstIdx];
        const orbPos = orbPosVecs[ev.agentIdx];
        const arr = tether.positions;
        arr[0] = orbPos.x;
        arr[1] = orbPos.y;
        arr[2] = orbPos.z;
        arr[3] = targetNode.pos[0];
        arr[4] = targetNode.pos[1];
        arr[5] = targetNode.pos[2];
        (tether.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        tether.mat.opacity = Math.max(tether.mat.opacity, envelope * 0.28);
      }

      // 4. Update periodic x-ray scanning plane
      const scan = instant ? { y: STATIC_SCAN_Y, opacity: 0.48 } : getScanState(t);
      if (scanGroupRef.current) {
        scanGroupRef.current.position.y = scan.y;
        scanGroupRef.current.visible = scan.opacity > 0.005;
      }
      scanPlaneMat.uniforms.uOpacity.value = scan.opacity;
      scanBorderMat.opacity = scan.opacity * 0.52;

      // 5. Update per-glyph energy, scan reveal, and instanced matrices/pips
      const lerpAlpha = instant ? 1 : Math.min(1, dt * 6.5);
      for (let i = 0; i < FILE_NODES.length; i++) {
        const node = FILE_NODES[i];
        const dy = Math.abs(node.pos[1] - scan.y);
        const scanHit =
          scan.opacity > 0.01 && dy < 0.36 ? Math.exp(-(dy * dy) / 0.022) * scan.opacity * 1.25 : 0;

        // Subtle ambient awareness when an agent glides closely past a node
        let proximity = 0;
        tmpPos.set(node.pos[0], node.pos[1], node.pos[2]);
        for (let a = 0; a < orbPosVecs.length; a++) {
          const d = tmpPos.distanceTo(orbPosVecs[a]);
          if (d < 1.1) {
            const p = (1 - d / 1.1) * 0.36;
            if (p > proximity) proximity = p;
          }
        }

        const desiredEnergy = Math.min(1.5, Math.max(nodeTargetEnergy[i], proximity) + scanHit * 0.9);
        nodeEnergy[i] = THREE.MathUtils.lerp(nodeEnergy[i], desiredEnergy, lerpAlpha);
        nodeScan[i] = THREE.MathUtils.lerp(nodeScan[i], scanHit, lerpAlpha);

        energyArr[i] = nodeEnergy[i];
        scanArr[i] = nodeScan[i];

        const e = nodeEnergy[i];
        const s = node.size * (1 + Math.min(e, 1.1) * 0.08);
        tmpEuler.set(0, node.rotationY ?? 0, 0);
        tmpQuat.setFromEuler(tmpEuler);
        tmpScale.set(s, s, s);
        tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
        glyphs?.setMatrixAt(i, tmpMatrix);

        if (pips) {
          tmpScale.setScalar(0.8 + Math.min(e, 1.2) * 0.65);
          tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
          pips.setMatrixAt(i, tmpMatrix);

          tmpColor.copy(baseNodeColors[i]).lerp(scanTint, Math.min(1, nodeScan[i] * 0.72));
          // Slight HDR lift only when touched or scanned so bloom stays subtle
          tmpColor.multiplyScalar(0.65 + e * 0.92);
          pips.setColorAt(i, tmpColor);
        }
      }

      energyAttr.needsUpdate = true;
      scanAttr.needsUpdate = true;
      if (glyphs) glyphs.instanceMatrix.needsUpdate = true;
      if (pips) {
        pips.instanceMatrix.needsUpdate = true;
        if (pips.instanceColor) pips.instanceColor.needsUpdate = true;
      }

      // Gently boost halo when its agent is actively touching a file
      for (let i = 0; i < AGENT_ORBITS.length; i++) {
        const isTouching = tetherLines[i].mat.opacity > 0.02;
        const targetIntensity = isTouching ? 0.56 : 0.38;
        const mat = orbHaloMats[i];
        mat.uniforms.uIntensity.value = THREE.MathUtils.lerp(
          mat.uniforms.uIntensity.value,
          targetIntensity,
          lerpAlpha,
        );
      }
    };
  }, [
    glyphGeo,
    orbitCurves,
    orbPosVecs,
    builtEdges,
    tetherLines,
    nodeTargetEnergy,
    nodeEnergy,
    nodeScan,
    scanPlaneMat,
    scanBorderMat,
    baseNodeColors,
    scanTint,
    orbHaloMats,
    tmpMatrix,
    tmpPos,
    tmpQuat,
    tmpEuler,
    tmpScale,
    tmpColor,
  ]);

  // Apply crisp initial / reduced-motion static frame
  useEffect(() => {
    if (rootRef.current) {
      rootRef.current.rotation.y = 0.56;
      rootRef.current.rotation.x = 0.25;
    }
    evaluateFrame(animTimeRef.current, 0, true);
    invalidate();
  }, [evaluateFrame, reducedMotion, invalidate]);

  useFrame((_, delta) => {
    if (!active) return;
    const dt = Math.min(delta, 0.05);
    animTimeRef.current += dt;
    const t = animTimeRef.current;

    // Smooth pointer parallax damping
    pointerSmoothRef.current.x = THREE.MathUtils.lerp(
      pointerSmoothRef.current.x,
      pointerRef.current.x,
      dt * 3.2,
    );
    pointerSmoothRef.current.y = THREE.MathUtils.lerp(
      pointerSmoothRef.current.y,
      pointerRef.current.y,
      dt * 3.2,
    );
    const px = pointerSmoothRef.current.x;
    const py = pointerSmoothRef.current.y;

    // Slow camera dolly + subtle mouse parallax counter-drift
    const targetCamX = px * 0.28;
    const targetCamY = 0.56 + Math.cos(t * 0.11) * 0.075 - py * 0.16;
    const targetCamZ = 7.42 + Math.sin(t * 0.14) * 0.28;
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetCamX, dt * 2.2);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetCamY, dt * 2.2);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetCamZ, dt * 2.2);
    camera.lookAt(px * 0.08, -0.02, 0);

    // Subtle continuous lattice drift + parallax tilt
    if (rootRef.current) {
      const targetRotY = 0.54 + t * 0.052 + px * 0.18;
      const targetRotX = 0.24 + Math.sin(t * 0.16) * 0.045 + py * 0.1;
      rootRef.current.rotation.y = THREE.MathUtils.lerp(rootRef.current.rotation.y, targetRotY, dt * 2.2);
      rootRef.current.rotation.x = THREE.MathUtils.lerp(rootRef.current.rotation.x, targetRotX, dt * 2.2);
    }

    evaluateFrame(t, dt, false);
  });

  // Shift scene right on wide screens so headline stays ultra legible
  const shiftX = size.width >= 960 ? 1.18 : 0.0;
  const shiftY = size.width >= 960 ? 0.04 : -0.35;

  return (
    <group position={[shiftX, shiftY, 0]} ref={rootRef}>
      <ComputerLattice />

      {/* Orbit guide hairlines */}
      {orbitLineGeos.map((geo, i) => (
        <lineLoop key={`orbit-line-${i}`} geometry={geo}>
          <lineBasicMaterial
            color={AGENT_ORBITS[i].color}
            transparent
            opacity={0.14}
            depthWrite={false}
          />
        </lineLoop>
      ))}

      {/* Hairline bezier edges with event-driven travelling light pulses */}
      {builtEdges.map((edge, i) => (
        <mesh key={`edge-${i}`} geometry={edge.tubeGeo} material={edge.material} />
      ))}

      {/* Ephemeral agent -> file touch tethers */}
      {tetherLines.map((t, i) => (
        <primitive key={`tether-${i}`} object={t.line} />
      ))}

      {/* Instanced thin-edged Fresnel glass file glyphs */}
      <instancedMesh
        ref={glyphsRef}
        args={[glyphGeo, glyphMaterial, FILE_NODES.length]}
        frustumCulled={false}
      />

      {/* Instanced crisp center registration pips */}
      <instancedMesh
        ref={pipsRef}
        args={[pipGeo, pipMat, FILE_NODES.length]}
        frustumCulled={false}
      />

      {/* Periodic x-ray scanning plane */}
      <group ref={scanGroupRef} position={[0, STATIC_SCAN_Y, 0]}>
        <mesh
          geometry={scanPlaneGeo}
          material={scanPlaneMat}
          rotation={[-Math.PI / 2, 0, 0]}
        />
        <lineLoop geometry={scanBorderGeo} material={scanBorderMat} />
      </group>

      {/* Smaller luminous agent cores + thin orbit rings + soft additive halo */}
      {AGENT_ORBITS.map((cfg, i) => (
        <group
          key={`orb-${i}`}
          ref={(el) => {
            orbRefs.current[i] = el;
          }}
        >
          <mesh geometry={orbCoreGeo} material={orbCoreMats[i]} />
          <mesh
            ref={(el) => {
              innerRingRefs.current[i] = el;
            }}
            geometry={orbRingInnerGeo}
          >
            <meshBasicMaterial
              color={cfg.color}
              transparent
              opacity={0.72}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh
            ref={(el) => {
              outerRingRefs.current[i] = el;
            }}
            geometry={orbRingOuterGeo}
          >
            <meshBasicMaterial
              color={cfg.color}
              transparent
              opacity={0.3}
              depthWrite={false}
            />
          </mesh>
          <mesh geometry={orbHaloGeo} material={orbHaloMats[i]} />
        </group>
      ))}
    </group>
  );
}

export default function XRayScene({
  reducedMotion,
  active = true,
  onContextLost,
}: {
  reducedMotion: boolean;
  active?: boolean;
  onContextLost?: () => void;
}) {
  const isAnimating = active && !reducedMotion;
  const chromaOffset = useMemo(() => new THREE.Vector2(0.00048, 0.00028), []);
  const contextLostCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      contextLostCleanupRef.current?.();
      contextLostCleanupRef.current = null;
    };
  }, []);

  return (
    <Canvas
      dpr={[1, 1.75]}
      frameloop={isAnimating ? 'always' : 'demand'}
      camera={{ position: [0, 0.56, 7.42], fov: 37, near: 0.1, far: 38 }}
      gl={{
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x07080b, 0);
        const canvas = gl.domElement;
        const handleLost = (e: Event) => {
          e.preventDefault();
          onContextLost?.();
        };
        canvas.addEventListener('webglcontextlost', handleLost, false);
        contextLostCleanupRef.current = () => {
          canvas.removeEventListener('webglcontextlost', handleLost, false);
        };
      }}
      style={{ width: '100%', height: '100%', display: 'block' }}
      aria-hidden="true"
    >
      <fogExp2 attach="fog" args={['#07080b', 0.078]} />

      <SceneRig reducedMotion={reducedMotion} active={isAnimating} />

      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={0.96}
          luminanceSmoothing={0.28}
          intensity={0.26}
          radius={0.55}
        />
        <ChromaticAberration
          offset={chromaOffset}
          radialModulation
          modulationOffset={0.38}
        />
      </EffectComposer>
    </Canvas>
  );
}
