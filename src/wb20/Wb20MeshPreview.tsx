/**
 * WB20 — ROUND 4.2: preview3D das PAREDES LATERAIS (validação visual).
 *
 * `/?wb20=1&mesh=<shape>` → cena three.js construída com a geometria
 * REAL dos construtores (`buildTopSurface` + `buildSideWalls`) — não há
 * geometria ilustrativa à parte: o que se vê é exatamente o que a
 * bateria de testes mede. Materiais `FrontSide`: um winding invertido
 * seria visível (faces em falta), não escondido por DoubleSide.
 *
 * Cenários de observação (Round 4.2, dono): plataforma irregular,
 * côncava, com furo, com múltiplos furos, diferentes alturas/espessuras.
 * Render estático (determinístico para capturas).
 *
 * Round 4.4: modo `?wb20=1&mesh=gen&seed=N` — o contorno é GERADO
 * (`generateOutline` + seed) e colocado no mundo pelo DCEL real
 * (`createRegion` → `planPlatform`); o HUD mostra seed, parâmetros,
 * contagem de vértices e validação. Nada é pré-escrito.
 *
 * Prontidão: `window.__wb20ready === true` + `window.__wb20mesh`
 * (JSON: shape, contagens de triângulos e de anéis).
 */
import React, { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import type { PlatformPlan, Vec2XZ } from './contracts';
import { buildTopSurface } from './topSurfaceBuilder';
import { buildSideWalls } from './sideWallBuilder';
import { generateOutline, type ShapeParams } from './shapeGenerator';
import { WorldKernel } from './WorldKernel';
import { nearestBetweenRings } from './connection';
import type { ConnectionIntent } from './contracts';

declare global {
  interface Window {
    __wb20mesh?: string;
  }
}

/* ─────────────────────────── planos de prova ─────────────────────────── */

function plan(
  outer: Vec2XZ[],
  holes: Vec2XZ[][] = [],
  elevation: { baseY: number; topY: number } = { baseY: 0, topY: 1 },
): PlatformPlan {
  return {
    regionId: 'reg_preview',
    layer: 0,
    elevation,
    material: 'grass',
    shapeKind: 'quad',
    outline: outer,
    outerRing: outer,
    holes,
    areaSqMeters: 0,
    centroid: { x: 0, z: 0 },
    equivalentSideMeters: 0,
    vertexCount: outer.length,
    strata: [],
    overhangMeters: 0,
    silhouetteSeed: 0,
  };
}

const PENT: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 4, z: 0 },
  { x: 5, z: 2 },
  { x: 3, z: 4 },
  { x: 1, z: 3 },
];
const U_SHAPE: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 6 },
  { x: 4, z: 6 },
  { x: 4, z: 2 },
  { x: 2, z: 2 },
  { x: 2, z: 6 },
  { x: 0, z: 6 },
];
const SQUARE6: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 6 },
  { x: 0, z: 6 },
];
const HOLE_CENTER: Vec2XZ[] = [
  { x: 2, z: 2 },
  { x: 4, z: 2 },
  { x: 4, z: 4 },
  { x: 2, z: 4 },
];
const WIDE: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 10, z: 0 },
  { x: 10, z: 6 },
  { x: 0, z: 6 },
];
const HOLE_A: Vec2XZ[] = [
  { x: 1, z: 1 },
  { x: 3, z: 1 },
  { x: 3, z: 3 },
  { x: 1, z: 3 },
];
const HOLE_B: Vec2XZ[] = [
  { x: 6, z: 1 },
  { x: 8, z: 1 },
  { x: 8, z: 4 },
  { x: 6, z: 4 },
];
const ASYM: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 5, z: 0 },
  { x: 4, z: 3 },
  { x: 1, z: 2 },
];

interface MeshShape {
  id: string;
  label: string;
  /** Planos com deslocamento na cena (vários para o caso de alturas). */
  items: { plan: PlatformPlan; dx: number; dz: number }[];
}

/* ─────────────── Round 4.4: modo GERADO (seed do URL) ─────────────── */

const GEN_PARAMS: ShapeParams = {
  radiusMin: 3,
  radiusMax: 7,
  vertexCountMin: 5,
  vertexCountMax: 11,
  radiusJitter: 0.7,
  angleJitter: 0.35,
  concavity: 0.6,
  asymmetry: 0.7,
  minEdgeMeters: 0.8,
  minAngleRad: 0.35,
  maxAttempts: 40,
};

interface GenInfo {
  seed: number;
  vertexCount: number;
  rejected: number;
  areaSqMeters: number;
}

/** Geração real: seed → `generateOutline` → DCEL (`createRegion`) → plano. */
function buildGenShape(seed: number):
  | { items: { plan: PlatformPlan; dx: number; dz: number }[]; info: GenInfo }
  | { error: string } {
  const gen = generateOutline(seed, GEN_PARAMS);
  if (!gen.ok) return { error: `${gen.reason}: ${gen.explain}` };
  const k = new WorldKernel({ seed: 1 });
  const created = k.createRegion({ ring: gen.ring, material: 'grass' });
  if (!created.ok) return { error: `DCEL vetou a forma gerada: ${created.explain}` };
  const plan = k.planPlatform(created.affected[0]);
  if ('ok' in plan) return { error: `planPlatform: ${plan.reason}` };
  return {
    items: [{ plan, dx: 0, dz: 0 }],
    info: {
      seed,
      vertexCount: gen.vertexCount,
      rejected: gen.rejected,
      areaSqMeters: plan.areaSqMeters,
    },
  };
}

function readGenSeed(): number {
  const raw = new URLSearchParams(window.location.search).get('seed');
  const n = raw === null ? 7 : Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : 7;
}

/* ─────────── Round 4.5: duas formas geradas + adaptação ─────────── */

type ConnectMode =
  | 'gen-connect'
  | 'gen-connect-proposal'
  | 'gen-connect-separate'
  | 'gen-connect-chain';

interface PairInfo {
  mode: ConnectMode;
  gapMeters: number;
  vertsA: number;
  vertsB: number;
  regions: number;
  intent: ConnectionIntent;
  adaptation: {
    evaluated: number;
    executed: number;
    proposed: number;
    keptSeparate: Array<{ aId: string; bId: string; rule: string }>;
  } | null;
  pendingProposals: number;
  /** Round4.6 — presente no modo chain: relatório da estrutura combinada. */
  structure?: {
    members: number;
    pieces: number;
    bridges: number;
    outlineRings: number;
    outlineHoleCount: number;
    outlineAreaSqMeters: number;
    memberAreaSqMeters: number;
    seamEdgeCount: number;
    transitions: Array<{ deltaHeightMeters: number }>;
    outline: Vec2XZ[][];
    valid: boolean;
    explain: string;
  };
}

/**
 * Duas formas GERADAS (Round4.4) aproximadas a um gap alvo; a criação de
 * B dispara a ADAPTAÇÃO (Round4.5): consoante o modo, liga-se
 * automaticamente, propõe-se sem executar, ou mantém-se separadas.
 */
function buildGenPair(mode: ConnectMode):
  | { items: { plan: PlatformPlan; dx: number; dz: number }[]; info: PairInfo }
  | { error: string } {
  const gapTarget = mode === 'gen-connect-proposal' ? 2.5 : 1.0;
  const intent: ConnectionIntent =
    mode === 'gen-connect-separate' ? 'forbidden' : 'requested';
  const g1 = generateOutline(7, GEN_PARAMS);
  const g2 = generateOutline(42, GEN_PARAMS);
  if (!g1.ok) return { error: `forma A (seed7): ${g1.reason} — ${g1.explain}` };
  if (!g2.ok) return { error: `forma B (seed42): ${g2.reason} — ${g2.explain}` };

  const k = new WorldKernel({ seed: 1 });
  const a = k.createRegion({
    ring: g1.ring,
    material: 'grass',
    topY: 1,
    connectionIntent: intent,
  });
  if (!a.ok) return { error: `DCEL recusou a forma A: ${a.explain}` };

  // Aproximação iterativa de B até ao gap alvo na direção do par mais próximo
  let ringB = g2.ring.map((p) => ({ x: p.x + 16, z: p.z }));
  for (let i = 0; i < 10; i++) {
    const near = nearestBetweenRings(g1.ring, ringB);
    if (Math.abs(near.dist - gapTarget) < 0.01) break;
    const dx = (near.pA.x - near.pB.x) / near.dist;
    const dz = (near.pA.z - near.pB.z) / near.dist;
    const move = near.dist - gapTarget;
    ringB = ringB.map((p) => ({ x: p.x + dx * move, z: p.z + dz * move }));
  }
  const finalGap = nearestBetweenRings(g1.ring, ringB).dist;

  const b = k.createRegion({
    ring: ringB,
    material: 'dirt',
    topY: 1,
    connectionIntent: intent,
  });
  if (!b.ok) return { error: `DCEL recusou a forma B: ${b.explain}` };

  const items: { plan: PlatformPlan; dx: number; dz: number }[] = [];
  for (const r of k.topology.getAllRegions()) {
    const plan = k.planPlatform(r.id);
    if (!('ok' in plan)) items.push({ plan, dx: 0, dz: 0 });
  }
  const ad = b.adaptation;
  return {
    items,
    info: {
      mode,
      gapMeters: Math.round(finalGap * 100) / 100,
      vertsA: g1.vertexCount,
      vertsB: g2.vertexCount,
      regions: k.topology.getAllRegions().length,
      intent,
      adaptation: ad
        ? {
            evaluated: ad.evaluated,
            executed: ad.executedPairs.length,
            proposed: ad.proposed.length,
            keptSeparate: ad.keptSeparate,
          }
        : null,
      pendingProposals: k.pendingConnectionProposals().length,
    },
  };
}

/** Aproxima `moving` de `target` até ao gap alvo (iterativo, determinístico). */
function alignRingToGap(target: Vec2XZ[], moving: Vec2XZ[], gap: number): Vec2XZ[] {
  let ring = moving;
  for (let i = 0; i < 10; i++) {
    const near = nearestBetweenRings(target, ring);
    if (Math.abs(near.dist - gap) < 0.01) break;
    const dx = (near.pA.x - near.pB.x) / near.dist;
    const dz = (near.pA.z - near.pB.z) / near.dist;
    const move = near.dist - gap;
    ring = ring.map((p) => ({ x: p.x + dx * move, z: p.z + dz * move }));
  }
  return ring;
}

function centroid(ring: Vec2XZ[]): { x: number; z: number } {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p.x;
    z += p.z;
  }
  return { x: x / ring.length, z: z / ring.length };
}

/**
 * Round4.6 — CADEIA de3 formas geradas ligadas automaticamente →1
 * ESTRUTURA: relatório (membros, contorno reconstruído, transições) que o
 * HUD mostra e o contorno desenhado sobre a cena comprova visualmente.
 */
function buildGenChain():
  | { items: { plan: PlatformPlan; dx: number; dz: number }[]; info: PairInfo }
  | { error: string } {
  const g1 = generateOutline(7, GEN_PARAMS);
  const g2 = generateOutline(42, GEN_PARAMS);
  const g3 = generateOutline(1337, GEN_PARAMS);
  if (!g1.ok) return { error: `forma A (seed7): ${g1.reason}` };
  if (!g2.ok) return { error: `forma B (seed42): ${g2.reason}` };
  if (!g3.ok) return { error: `forma C (seed1337): ${g3.reason}` };

  const k = new WorldKernel({ seed: 1 });
  const a = k.createRegion({
    ring: g1.ring,
    material: 'grass',
    topY: 1,
    connectionIntent: 'requested',
  });
  if (!a.ok) return { error: `DCEL recusou A: ${a.explain}` };

  const ringB = alignRingToGap(g1.ring, g2.ring.map((p) => ({ x: p.x + 16, z: p.z })), 1);
  const b = k.createRegion({
    ring: ringB,
    material: 'dirt',
    topY: 1,
    connectionIntent: 'requested',
  });
  if (!b.ok) return { error: `DCEL recusou B: ${b.explain}` };

  // C para TRÁS de B (oposto a A) → cadeia A–B–C, nunca triângulo
  const ca = centroid(g1.ring);
  const cb = centroid(ringB);
  const dirx = cb.x - ca.x;
  const dirz = cb.z - ca.z;
  const len = Math.hypot(dirx, dirz) || 1;
  const ringC0 = g3.ring.map((p) => ({
    x: p.x + cb.x + (dirx / len) * 24,
    z: p.z + cb.z + (dirz / len) * 24,
  }));
  const ringC = alignRingToGap(ringB, ringC0, 1);
  const c = k.createRegion({
    ring: ringC,
    material: 'grass',
    topY: 1,
    connectionIntent: 'requested',
  });
  if (!c.ok) return { error: `DCEL recusou C: ${c.explain}` };

  const structure = k.structureOf('reg_00001');
  const items: { plan: PlatformPlan; dx: number; dz: number }[] = [];
  for (const r of k.topology.getAllRegions()) {
    const plan = k.planPlatform(r.id);
    if (!('ok' in plan)) items.push({ plan, dx: 0, dz: 0 });
  }
  const ad = c.adaptation;
  return {
    items,
    info: {
      mode: 'gen-connect-chain',
      gapMeters: 1,
      vertsA: g1.vertexCount,
      vertsB: g2.vertexCount,
      regions: k.topology.getAllRegions().length,
      intent: 'requested',
      adaptation: ad
        ? {
            evaluated: ad.evaluated,
            executed: ad.executedPairs.length,
            proposed: ad.proposed.length,
            keptSeparate: ad.keptSeparate,
          }
        : null,
      pendingProposals: k.pendingConnectionProposals().length,
      structure: {
        members: structure.regionIds.length,
        pieces: structure.pieceIds.length,
        bridges: structure.bridgeIds.length,
        outlineRings: structure.outlineRings.length,
        outlineHoleCount: structure.outlineHoleCount,
        outlineAreaSqMeters: structure.outlineAreaSqMeters,
        memberAreaSqMeters: structure.memberAreaSqMeters,
        seamEdgeCount: structure.seamEdgeCount,
        transitions: structure.transitions.map((t) => ({
          deltaHeightMeters: t.deltaHeightMeters,
        })),
        outline: structure.outlineRings,
        valid: structure.valid,
        explain: structure.explain,
      },
    },
  };
}

const MESH_SHAPES: MeshShape[] = [
  {
    id: 'irregular',
    label: '1 · Irregular (pentágono)',
    items: [{ plan: plan([...PENT], [], { baseY: 0, topY: 1.6 }), dx: 0, dz: 0 }],
  },
  {
    id: 'concave',
    label: '2 · Côncava (U)',
    items: [{ plan: plan([...U_SHAPE], [], { baseY: 0, topY: 1.2 }), dx: 0, dz: 0 }],
  },
  {
    id: 'hole',
    label: '3 · Com furo',
    items: [{ plan: plan([...SQUARE6], [[...HOLE_CENTER]], { baseY: 0, topY: 1 }), dx: 0, dz: 0 }],
  },
  {
    id: 'multi-hole',
    label: '4 · Múltiplos furos',
    items: [{ plan: plan([...WIDE], [[...HOLE_A], [...HOLE_B]], { baseY: 0, topY: 1 }), dx: 0, dz: 0 }],
  },
  {
    id: 'heights',
    label: '5 · Alturas/espessuras',
    items: [
      { plan: plan([...ASYM], [], { baseY: -2, topY: 3 }), dx: -4, dz: 0 },
      { plan: plan([...SQUARE6], [], { baseY: 0, topY: 0.35 }), dx: 4.5, dz: 1.5 },
    ],
  },
];

function shifted(p: PlatformPlan, dx: number, dz: number): PlatformPlan {
  const mv = (r: Vec2XZ[]): Vec2XZ[] => r.map((v) => ({ x: v.x + dx, z: v.z + dz }));
  return {
    ...p,
    outline: mv(p.outline),
    outerRing: mv(p.outerRing),
    holes: p.holes.map(mv),
    centroid: { x: p.centroid.x + dx, z: p.centroid.z + dz },
  };
}

function toGeometry(data: {
  positions: Float32Array;
  indices: Uint32Array;
  uvs: Float32Array;
  normals: Float32Array;
}): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(data.indices, 1));
  return g;
}

/* ─────────────────────────── componente ─────────────────────────── */

export function Wb20MeshPreview({ initialShape }: { initialShape?: string }) {
  const [shapeId, setShapeId] = useState(
    initialShape === 'gen' ||
      initialShape?.startsWith('gen-connect') === true ||
      MESH_SHAPES.some((s) => s.id === initialShape)
      ? (initialShape as string)
      : 'irregular',
  );
  const [webglError, setWebglError] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [genInfo, setGenInfo] = useState<GenInfo | null>(null);
  const [pairInfo, setPairInfo] = useState<PairInfo | null>(null);
  const [genSeed] = useState(readGenSeed);
  const mountRef = React.useRef<HTMLDivElement | null>(null);
  const shape = useMemo(() => MESH_SHAPES.find((s) => s.id === shapeId), [shapeId]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    window.__wb20ready = false;
    setWebglError(null);
    setGenError(null);
    setGenInfo(null);
    setPairInfo(null);

    // Round 4.4: modo gerado — GERO antes de criar o renderer; se a
    // geração falhar, a falha aparece honestamente no HUD (sem cena).
    let items: { plan: PlatformPlan; dx: number; dz: number }[];
    let gen: GenInfo | null = null;
    let pair: PairInfo | null = null;
    if (shapeId === 'gen') {
      const built = buildGenShape(genSeed);
      if ('error' in built) {
        setGenError(built.error);
        window.__wb20mesh = JSON.stringify({ shape: 'gen', seed: genSeed, error: built.error });
        window.__wb20ready = true;
        return;
      }
      items = built.items;
      gen = built.info;
      setGenInfo(built.info);
    } else if (shapeId === 'gen-connect-chain') {
      const built = buildGenChain();
      if ('error' in built) {
        setGenError(built.error);
        window.__wb20mesh = JSON.stringify({ shape: shapeId, error: built.error });
        window.__wb20ready = true;
        return;
      }
      items = built.items;
      pair = built.info;
      setPairInfo(built.info);
    } else if (shapeId.startsWith('gen-connect')) {
      const built = buildGenPair(shapeId as ConnectMode);
      if ('error' in built) {
        setGenError(built.error);
        window.__wb20mesh = JSON.stringify({ shape: shapeId, error: built.error });
        window.__wb20ready = true;
        return;
      }
      items = built.items;
      pair = built.info;
      setPairInfo(built.info);
    } else {
      items = shape?.items ?? [];
    }

    const width = mount.clientWidth || 960;
    const height = mount.clientHeight || 620;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (err) {
      // Round 4.2.1: falha COMPREENSÍVEL em vez de ecrã preto — o
      // utilizador vê o que falhou e porque é que os testes continuam
      // válidos; os scripts de captura detetam `__wb20mesh.error`.
      const detail = err instanceof Error ? err.message : String(err);
      setWebglError(detail);
      window.__wb20mesh = JSON.stringify({ shape: shapeId, error: detail });
      window.__wb20ready = true;
      return;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#14100d');
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(8, 14, 5);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x9db7ff, 0.35);
    fill.position.set(-7, 5, -6);
    scene.add(fill);

    const geoms: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    const box = new THREE.Box3();
    const topMat = new THREE.MeshStandardMaterial({
      color: 0x5fa84f,
      roughness: 0.9,
      side: THREE.FrontSide,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x9c7a56,
      roughness: 0.95,
      side: THREE.FrontSide,
    });
    mats.push(topMat, sideMat);

    let topTris = 0;
    let sideTris = 0;
    let ringCount = 0;
    for (const item of items) {
      const p = shifted(item.plan, item.dx, item.dz);
      const top = buildTopSurface(p);
      const sides = buildSideWalls(p);
      topTris += top.triangleCount;
      sideTris += sides.indices.length / 3;
      ringCount += sides.ringCount;
      const tg = toGeometry(top);
      const sg = toGeometry(sides);
      geoms.push(tg, sg);
      const tm = new THREE.Mesh(tg, topMat);
      const sm = new THREE.Mesh(sg, sideMat);
      scene.add(tm, sm);
      box.expandByObject(tm);
      box.expandByObject(sm);
    }

    // Round4.6: contorno RECONSTRUÍDO da estrutura (modo chain) desenhado
    // sobre a cena — prova visual de que o outline calculado corresponde à
    // geometria real das peças + pontes.
    if (pair?.structure) {
      const topY = Math.max(...items.map((i) => i.plan.elevation.topY), 0) + 0.03;
      for (const ring of pair.structure.outline) {
        const pts = ring.map((p) => new THREE.Vector3(p.x, topY, p.z));
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        scene.add(
          new THREE.LineLoop(
            geo,
            new THREE.LineBasicMaterial({ color: 0xe0a458 }),
          ),
        );
        geoms.push(geo);
      }
    }

    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1);
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, radius * 40);
    camera.position.set(
      center.x + radius * 1.35,
      center.y + radius * 1.05,
      center.z + radius * 1.7,
    );
    camera.lookAt(center);

    renderer.render(scene, camera);
    window.__wb20mesh = JSON.stringify({
      shape: shapeId,
      topTris,
      sideTris,
      ringCount,
      webgl: true,
      ...(gen ? { gen } : {}),
      ...(pair ? { pair } : {}),
    });
    const raf = requestAnimationFrame(() => {
      window.__wb20ready = true;
    });

    return () => {
      cancelAnimationFrame(raf);
      window.__wb20ready = false;
      for (const g of geoms) g.dispose();
      for (const m of mats) m.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
  }, [shapeId, shape, genSeed]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#14100d', color: '#e8dcc8' }}>
      <div
        ref={mountRef}
        style={{ position: 'absolute', inset: 0 }}
        data-testid="mesh-preview-mount"
      />
      {webglError && (
        <div
          data-testid="webgl-error"
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            maxWidth: 520,
            background: '#241c14',
            border: '2px solid #c84b31',
            padding: '18px 22px',
            fontFamily: 'ui-monospace, monospace',
            lineHeight: 1.5,
          }}
        >
          <div style={{ color: '#c84b31', fontWeight: 700, marginBottom: 8 }}>
            WebGL indisponível — preview3D não pôde ser criado
          </div>
          <div style={{ fontSize: 13, color: '#e8dcc8' }}>
            Este ambiente não forneceu um contexto WebGL
            <span style={{ color: '#a89880' }}> ({webglError})</span>. A validação
            visual das paredes NÃO foi executada aqui.
          </div>
          <div style={{ fontSize: 13, color: '#a89880', marginTop: 8 }}>
            Os testes geométricos (`sideWall.test.ts`) não dependem de WebGL e
            continuam válidos — corra-os para verificar a geometria.
          </div>
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          top: 12,
          left: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          fontFamily: 'ui-monospace, monospace',
        }}
      >
        <div style={{ fontWeight: 700, color: '#c84b31', letterSpacing: 1 }}>
          WB20 · PAREDES LATERAIS (Round 4.2)
        </div>
        {MESH_SHAPES.map((s) => (
          <button
            key={s.id}
            onClick={() => setShapeId(s.id)}
            style={{
              background: s.id === shapeId ? '#c84b31' : '#241c14',
              color: '#e8dcc8',
              border: '1px solid #5a4636',
              padding: '6px 10px',
              fontFamily: 'inherit',
              fontWeight: s.id === shapeId ? 700 : 400,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            {s.label}
          </button>
        ))}
        <button
          onClick={() => setShapeId('gen')}
          style={{
            background: shapeId === 'gen' ? '#c84b31' : '#241c14',
            color: '#e8dcc8',
            border: '1px solid #5a4636',
            padding: '6px 10px',
            fontFamily: 'inherit',
            fontWeight: shapeId === 'gen' ? 700 : 400,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          6 · Gerada (seed do URL — Round 4.4)
        </button>
        <button
          onClick={() => setShapeId('gen-connect')}
          style={{
            background: shapeId.startsWith('gen-connect') ? '#c84b31' : '#241c14',
            color: '#e8dcc8',
            border: '1px solid #5a4636',
            padding: '6px 10px',
            fontFamily: 'inherit',
            fontWeight: shapeId.startsWith('gen-connect') ? 700 : 400,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          7 · Duas geradas + adaptação (Round 4.5)
        </button>
      </div>
      {genError && (
        <div
          data-testid="gen-error"
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            maxWidth: 560,
            background: '#241c14',
            border: '2px solid #c84b31',
            padding: '18px 22px',
            fontFamily: 'ui-monospace, monospace',
            lineHeight: 1.5,
          }}
        >
          <div style={{ color: '#c84b31', fontWeight: 700, marginBottom: 8 }}>
            Geração recusada (Round 4.4) — nada foi construído
          </div>
          <div style={{ fontSize: 13, color: '#e8dcc8' }}>{genError}</div>
        </div>
      )}
      {pairInfo && shapeId.startsWith('gen-connect') && (
        <div
          data-testid="pair-hud"
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            background: '#241c14ee',
            border: '1px solid #5a4636',
            padding: '10px 14px',
            fontFamily: 'ui-monospace, monospace',
            fontSize: 12,
            lineHeight: 1.7,
            color: '#e8dcc8',
            maxWidth: 380,
          }}
        >
          <div style={{ color: '#7fc96b', fontWeight: 700 }}>
            {pairInfo.mode === 'gen-connect' && 'ADAPTAÇÃO · LIGADA AUTOMATICAMENTE'}
            {pairInfo.mode === 'gen-connect-proposal' && 'ADAPTAÇÃO · PROPOSTA PENDENTE (sem ponte)'}
            {pairInfo.mode === 'gen-connect-separate' && 'ADAPTAÇÃO · MANTIDAS SEPARADAS (forbidden)'}
            {pairInfo.mode === 'gen-connect-chain' && 'ESTRUTURA · CADEIA DE3 LIGADA + CONTORNO RECONSTRUÍDO'}
          </div>
          <div>
            formas geradas: seed7 ({pairInfo.vertsA} v) + seed42 ({pairInfo.vertsB} v) · gap{' '}
            {pairInfo.gapMeters} m · intenção={pairInfo.intent}
          </div>
          <div>
            regiões no mundo: {pairInfo.regions} · avaliados:{' '}
            {pairInfo.adaptation?.evaluated ?? 0} · ligados:{' '}
            {pairInfo.adaptation?.executed ?? 0} · propostas:{' '}
            {pairInfo.adaptation?.proposed ?? 0} · separadas:{' '}
            {pairInfo.adaptation?.keptSeparate.length ?? 0}
          </div>
          {pairInfo.adaptation?.keptSeparate.map((k2) => (
            <div key={`${k2.aId}-${k2.bId}`} style={{ color: '#e0a458' }}>
              separadas: {k2.aId}↔{k2.bId} · regra {k2.rule}
            </div>
          ))}
          {pairInfo.pendingProposals > 0 && (
            <div style={{ color: '#e0a458' }}>
              {pairInfo.pendingProposals} proposta(s) aguardam confirmação do designer
            </div>
          )}
          {pairInfo.structure && (
            <div style={{ color: '#7fc96b', marginTop: 4 }}>
              estrutura: {pairInfo.structure.members} membros (
              {pairInfo.structure.pieces} peças + {pairInfo.structure.bridges}{' '}
              pontes) · contorno: {pairInfo.structure.outlineRings} anel(is) (
              {pairInfo.structure.outlineHoleCount} furo) ·{' '}
              {pairInfo.structure.outlineAreaSqMeters.toFixed(1)} m² (membros{' '}
              {pairInfo.structure.memberAreaSqMeters.toFixed(1)}) · costuras
              internas {pairInfo.structure.seamEdgeCount} · transições{' '}
              {pairInfo.structure.transitions.length}
              {pairInfo.structure.transitions.length > 0 &&
                ` (Δh ${pairInfo.structure.transitions
                  .map((t) => t.deltaHeightMeters.toFixed(2))
                  .join(', ')})`}{' '}
              ·{' '}
              {pairInfo.structure.valid ? (
                <span style={{ color: '#7fc96b' }}>VÁLIDA</span>
              ) : (
                <span style={{ color: '#e05b5b' }}>
                  INVÁLIDA: {pairInfo.structure.explain}
                </span>
              )}
            </div>
          )}
          <div style={{ color: '#a89880' }}>
            DCEL = autoridade · Q-002: proximidade não autoriza sozinha
          </div>
        </div>
      )}
      {genInfo && shapeId === 'gen' && (
        <div
          data-testid="gen-hud"
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            background: '#241c14ee',
            border: '1px solid #5a4636',
            padding: '10px 14px',
            fontFamily: 'ui-monospace, monospace',
            fontSize: 12,
            lineHeight: 1.7,
            color: '#e8dcc8',
            maxWidth: 340,
          }}
        >
          <div style={{ color: '#7fc96b', fontWeight: 700 }}>
            FORMA GERADA · valid=SIM
          </div>
          <div>seed: {genInfo.seed} · vértices: {genInfo.vertexCount} · rejeitados: {genInfo.rejected}</div>
          <div>área: {genInfo.areaSqMeters.toFixed(2)} m² · DCEL: createRegion → planPlatform</div>
          <div style={{ color: '#a89880' }}>
            params: n{GEN_PARAMS.vertexCountMin}-{GEN_PARAMS.vertexCountMax} · r{GEN_PARAMS.radiusMin}-{GEN_PARAMS.radiusMax}m ·
            jitter {GEN_PARAMS.radiusJitter}/{GEN_PARAMS.angleJitter} · conc {GEN_PARAMS.concavity} ·
            asym {GEN_PARAMS.asymmetry} · minEdge {GEN_PARAMS.minEdgeMeters} · minAngle {GEN_PARAMS.minAngleRad}
          </div>
          <div style={{ color: '#a89880' }}>
            mesma seed+params → mesmo anel (determinístico)
          </div>
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          bottom: 10,
          left: 12,
          fontFamily: 'ui-monospace, monospace',
          fontSize: 12,
          color: '#a89880',
        }}
      >
        geometria real: topSurfaceBuilder + sideWallBuilder · FrontSide (winding à vista)
      </div>
    </div>
  );
}
