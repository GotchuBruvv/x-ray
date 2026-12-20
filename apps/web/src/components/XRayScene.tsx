import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { EffectComposer, Bloom } from '@react-three/postprocessing';

interface AgentOrbitConfig {
  color: string;
  speed: number;
  offset: number;
  points: [number, number, number][];
}

const AGENT_ORBITS: AgentOrbitConfig[] = [
  {
    color: '#F5A35C',
    speed: 0.085,
    offset: 0.0,
    points: [
      [-1.75, 0.92, 0.95],
      [0.15, 1.12, 1.35],
      [1.72, 0.35, 0.4],
      [1.22, -0.58, -1.05],
      [-0.55, -0.25, -1.3],
      [-1.65, 0.32, -0.25],
    ],
  },
  {
    color: '#3DD6F5',
    speed: 0.072,
    offset: 0.33,
    points: [
      [1.65, 0.88, -0.78],
      [0.35, 0.42, -1.42],
      [-1.45, -0.18, -0.95],
      [-1.62, -0.88, 0.48],
      [0.1, -1.02, 1.28],
      [1.58, -0.12, 0.92],
    ],
  },
  {
    color: '#9B7BFF',
    speed: 0.064,
    offset: 0.67,
    points: [
      [-0.35, 1.15, -1.18],
      [1.35, 0.82, 0.25],
      [1.05, -0.45, 1.32],
      [-0.85, -0.95, 0.85],
      [-1.55, 0.15, -0.45],
      [-0.95, 0.92, -0.95],
    ],
  },
];

interface FileNodeDef {
  pos: [number, number, number];
  size: number;
  tint: string;
}

const FILE_NODES: FileNodeDef[] = [
  // Top plane: user space / agent targets
  { pos: [-1.15, 0.85, -0.55], size: 0.12, tint: '#F5A35C' },
  { pos: [0.65, 0.85, -0.95], size: 0.1, tint: '#E8EAF0' },
  { pos: [1.18, 0.85, 0.68], size: 0.13, tint: '#3DD6F5' },
  { pos: [-0.35, 0.85, 1.05], size: 0.095, tint: '#9B7BFF' },
  { pos: [0.1, 0.85, 0.05], size: 0.145, tint: '#3DFFA8' },

  // Middle plane: files / processes
  { pos: [-1.32, 0.0, 0.72], size: 0.115, tint: '#E8EAF0' },
  { pos: [-0.48, 0.0, -0.78], size: 0.14, tint: '#F5A35C' },
  { pos: [0.52, 0.0, 0.86], size: 0.12, tint: '#3DD6F5' },
  { pos: [1.35, 0.0, -0.42], size: 0.11, tint: '#9B7BFF' },
  { pos: [0.22, 0.0, -0.08], size: 0.13, tint: '#3DFFA8' },
  { pos: [-0.95, 0.0, -0.05], size: 0.09, tint: '#8A90A2' },

  // Bottom plane: kernel / network
  { pos: [-1.05, -0.85, -0.82], size: 0.11, tint: '#3DD6F5' },
  { pos: [0.88, -0.85, -0.68], size: 0.125, tint: '#9B7BFF' },
  { pos: [0.95, -0.85, 0.9], size: 0.1, tint: '#F5A35C' },
  { pos: [-0.72, -0.85, 0.95], size: 0.115, tint: '#3DFFA8' },
  { pos: [0.05, -0.85, 0.12], size: 0.135, tint: '#E8EAF0' },
];

const EDGE_PAIRS: [number, number, string][] = [
  [0, 6, '#F5A35C'],
  [6, 9, '#F5A35C'],
  [9, 4, '#3DFFA8'],
  [2, 7, '#3DD6F5'],
  [7, 11, '#3DD6F5'],
  [3, 8, '#9B7BFF'],
  [8, 12, '#9B7BFF'],
  [4, 1, '#E8EAF0'],
  [5, 10, '#E8EAF0'],
  [10, 14, '#3DFFA8'],
  [6, 15, '#F5A35C'],
  [7, 13, '#3DD6F5'],
  [9, 15, '#3DFFA8'],
  [1, 8, '#9B7BFF'],
];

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
          color="#131926"
          transparent
          opacity={opacity * 0.22}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineSegments geometry={geometry}>
        <lineBasicMaterial color="#9aa7c7" transparent opacity={opacity} depthWrite={false} />
      </lineSegments>
    </group>
  );
}

/** Outer translucent wireframe chassis + vertical rails + corner ticks */
function ComputerLattice() {
  const outerGeo = useMemo(() => {
    const box = new THREE.BoxGeometry(4.1, 2.55, 4.1);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, []);

  const cornerGeo = useMemo(() => {
    const verts: number[] = [];
    const hx = 2.05;
    const hy = 1.275;
    const hz = 2.05;
    const len = 0.34;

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
    const positions = [
      [-1.9, -1.9],
      [1.9, -1.9],
      [1.9, 1.9],
      [-1.9, 1.9],
      [0, 0],
    ];
    for (const [x, z] of positions) {
      verts.push(x, -1.275, z, x, 1.275, z);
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
      {/* Translucent glass volume shell */}
      <mesh>
        <boxGeometry args={[4.08, 2.53, 4.08]} />
        <meshBasicMaterial
          color="#101520"
          transparent
          opacity={0.07}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineSegments geometry={outerGeo}>
        <lineBasicMaterial color="#6e7a99" transparent opacity={0.22} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={cornerGeo}>
        <lineBasicMaterial color="#e8eaf0" transparent opacity={0.5} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={spineGeo}>
        <lineBasicMaterial color="#5c6985" transparent opacity={0.18} depthWrite={false} />
      </lineSegments>

      <LatticePlane y={0.85} opacity={0.14} />
      <LatticePlane y={0.0} opacity={0.18} />
      <LatticePlane y={-0.85} opacity={0.14} />
    </group>
  );
}

interface BuiltEdge {
  curve: THREE.QuadraticBezierCurve3;
  tubeGeo: THREE.TubeGeometry;
  color: string;
  speed: number;
  offset: number;
}

function SceneRig({ reducedMotion }: { reducedMotion: boolean }) {
  const rootRef = useRef<THREE.Group>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const orbRefs = useRef<(THREE.Group | null)[]>([]);
  const nodeRefs = useRef<(THREE.Mesh | null)[]>([]);
  const nodeMatRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const pulseRefs = useRef<(THREE.Mesh | null)[]>([]);
  const orbPosVecs = useMemo(() => AGENT_ORBITS.map(() => new THREE.Vector3()), []);
  const tmpVec = useMemo(() => new THREE.Vector3(), []);
  const { size, invalidate } = useThree();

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
    () =>
      orbitCurves.map((curve) => {
        const pts = curve.getPoints(96);
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        return geo;
      }),
    [orbitCurves],
  );

  const builtEdges = useMemo<BuiltEdge[]>(() => {
    return EDGE_PAIRS.map(([aIdx, bIdx, color], idx) => {
      const a = new THREE.Vector3(...FILE_NODES[aIdx].pos);
      const b = new THREE.Vector3(...FILE_NODES[bIdx].pos);
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.y += idx % 2 === 0 ? 0.28 : -0.24;
      mid.x += (idx % 3 === 0 ? 1 : -1) * 0.16;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.009, 6, false);
      return {
        curve,
        tubeGeo,
        color,
        speed: 0.18 + (idx % 5) * 0.045,
        offset: (idx * 0.27) % 1,
      };
    });
  }, []);

  useEffect(() => {
    return () => {
      orbitLineGeos.forEach((g) => g.dispose());
      builtEdges.forEach((e) => e.tubeGeo.dispose());
    };
  }, [orbitLineGeos, builtEdges]);

  useEffect(() => {
    if (reducedMotion) return;
    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.x = (e.clientX / Math.max(1, size.width) - 0.5) * 2;
      pointerRef.current.y = (e.clientY / Math.max(1, size.height) - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [reducedMotion, size.width, size.height]);

  // Apply static initial positions (great for reduced motion first frame)
  useEffect(() => {
    AGENT_ORBITS.forEach((cfg, i) => {
      const pos = orbitCurves[i].getPointAt(cfg.offset);
      orbPosVecs[i].copy(pos);
      orbRefs.current[i]?.position.copy(pos);
    });
    builtEdges.forEach((edge, i) => {
      const pos = edge.curve.getPointAt(edge.offset);
      pulseRefs.current[i]?.position.copy(pos);
    });
    if (rootRef.current) {
      rootRef.current.rotation.y = 0.58;
      rootRef.current.rotation.x = 0.26;
    }
    if (reducedMotion) {
      invalidate();
    }
  }, [orbitCurves, builtEdges, orbPosVecs, reducedMotion, invalidate]);

  useFrame((state, delta) => {
    if (reducedMotion) return;
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;

    // Gentle rotation + damped mouse parallax
    if (rootRef.current) {
      const targetY = 0.55 + t * 0.065 + pointerRef.current.x * 0.24;
      const targetX = 0.24 + Math.sin(t * 0.18) * 0.05 + pointerRef.current.y * 0.14;
      rootRef.current.rotation.y = THREE.MathUtils.lerp(rootRef.current.rotation.y, targetY, dt * 2.4);
      rootRef.current.rotation.x = THREE.MathUtils.lerp(rootRef.current.rotation.x, targetX, dt * 2.4);
    }

    // Move agent orbs along closed Catmull-Rom paths
    AGENT_ORBITS.forEach((cfg, i) => {
      const u = (cfg.offset + t * cfg.speed) % 1;
      orbitCurves[i].getPointAt(u, orbPosVecs[i]);
      const grp = orbRefs.current[i];
      if (grp) {
        grp.position.copy(orbPosVecs[i]);
        grp.rotation.y = t * 0.9 + i;
      }
    });

    // Light up nearby file nodes dynamically
    FILE_NODES.forEach((node, idx) => {
      tmpVec.set(node.pos[0], node.pos[1], node.pos[2]);
      let minDist = Infinity;
      for (let i = 0; i < orbPosVecs.length; i++) {
        const d = tmpVec.distanceTo(orbPosVecs[i]);
        if (d < minDist) minDist = d;
      }
      const proximity = Math.max(0, 1 - minDist / 1.55);
      const mesh = nodeRefs.current[idx];
      if (mesh) {
        const targetScale = 1 + proximity * 0.42;
        mesh.scale.setScalar(THREE.MathUtils.lerp(mesh.scale.x, targetScale, dt * 6));
      }
      const mat = nodeMatRefs.current[idx];
      if (mat) {
        const targetEmissive = 0.45 + proximity * 1.65;
        mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, targetEmissive, dt * 6);
      }
    });

    // Move glowing pulses along bezier tubes
    builtEdges.forEach((edge, i) => {
      const u = (edge.offset + t * edge.speed) % 1;
      const pulse = pulseRefs.current[i];
      if (pulse) {
        edge.curve.getPointAt(u, pulse.position);
      }
    });
  });

  // Shift scene slightly right on wide screens so headline stays ultra legible
  const shiftX = size.width >= 960 ? 1.1 : 0.0;
  const shiftY = size.width >= 960 ? 0.05 : -0.35;

  return (
    <group position={[shiftX, shiftY, 0]} ref={rootRef}>
      <ComputerLattice />

      {/* Orbit guide hairlines */}
      {orbitLineGeos.map((geo, i) => (
        <lineLoop key={`orbit-line-${i}`} geometry={geo}>
          <lineBasicMaterial
            color={AGENT_ORBITS[i].color}
            transparent
            opacity={0.22}
            depthWrite={false}
          />
        </lineLoop>
      ))}

      {/* Bezier edge tubes */}
      {builtEdges.map((edge, i) => (
        <group key={`edge-${i}`}>
          <mesh geometry={edge.tubeGeo}>
            <meshBasicMaterial color={edge.color} transparent opacity={0.18} depthWrite={false} />
          </mesh>
          <mesh
            ref={(el) => {
              pulseRefs.current[i] = el;
            }}
          >
            <sphereGeometry args={[0.032, 10, 10]} />
            <meshBasicMaterial color={edge.color} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* File / resource node cubes */}
      {FILE_NODES.map((node, i) => (
        <mesh
          key={`node-${i}`}
          position={node.pos}
          ref={(el) => {
            nodeRefs.current[i] = el;
          }}
        >
          <boxGeometry args={[node.size, node.size, node.size]} />
          <meshStandardMaterial
            ref={(el) => {
              nodeMatRefs.current[i] = el;
            }}
            color="#1a1f2b"
            emissive={node.tint}
            emissiveIntensity={0.65}
            metalness={0.4}
            roughness={0.25}
            toneMapped={false}
          />
        </mesh>
      ))}

      {/* Three colored agent orbs */}
      {AGENT_ORBITS.map((cfg, i) => (
        <group
          key={`orb-${i}`}
          ref={(el) => {
            orbRefs.current[i] = el;
          }}
        >
          <mesh>
            <sphereGeometry args={[0.105, 18, 18]} />
            <meshBasicMaterial color={cfg.color} toneMapped={false} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.165, 0.195, 32]} />
            <meshBasicMaterial
              color={cfg.color}
              transparent
              opacity={0.55}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.24, 14, 14]} />
            <meshBasicMaterial
              color={cfg.color}
              transparent
              opacity={0.09}
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export default function XRayScene({
  reducedMotion,
  onContextLost,
}: {
  reducedMotion: boolean;
  onContextLost?: () => void;
}) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={reducedMotion ? 'demand' : 'always'}
      camera={{ position: [0, 0.55, 7.6], fov: 38, near: 0.1, far: 40 }}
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
      }}
      style={{ width: '100%', height: '100%', display: 'block' }}
      aria-hidden="true"
    >
      <fogExp2 attach="fog" args={['#07080b', 0.088]} />
      <ambientLight intensity={0.38} />
      <directionalLight position={[4, 6, 4]} intensity={0.7} color="#dfe6f5" />

      <SceneRig reducedMotion={reducedMotion} />

      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={0.85} intensity={0.44} />
      </EffectComposer>
    </Canvas>
  );
}
