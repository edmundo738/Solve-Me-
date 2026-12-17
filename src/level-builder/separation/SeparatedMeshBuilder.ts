import * as THREE from 'three/webgpu';
import type { TileMaterialSlot } from '../materials/TileMaterialLibrary';
import {
  inspectGeometryIntegrity,
  type GeometryIntegrityReport,
} from '../transitions/TransitionBuilder';
import { cross2DXZ } from '../topology/GeometryPredicates2D';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import type { SeparatedComponentEvaluation } from './SpatialSeparationTypes';

export interface BuiltSeparatedMesh {
  geometry: THREE.BufferGeometry;
  materialSlots: TileMaterialSlot[];
  integrity: GeometryIntegrityReport;
  topTriangleCount: number;
  bottomTriangleCount: number;
  sideTriangleCount: number;
}

const COLOR_GRASS_CROWN = new THREE.Color('#75AB54');
const COLOR_ROCK_BODY = new THREE.Color('#8D7E6E');
const COLOR_DIRT_UNDERSIDE = new THREE.Color('#9A5F3D');

function triangulateAndAppendSlab(
  outerRing: readonly Vec2XZ[],
  holes: readonly (readonly Vec2XZ[])[],
  bottomY: number,
  topY: number,
  topColor: THREE.Color,
  sideColor: THREE.Color,
  bottomColor: THREE.Color,
  skipOuterSideIndices: ReadonlySet<number>,
  buckets: {
    positions: number[];
    colors: number[];
    uvs: number[];
    topIndices: number[];
    sideIndices: number[];
    bottomIndices: number[];
  }
): void {
  const pushVertex = (x: number, y: number, z: number, u: number, v: number, col: THREE.Color) => {
    const idx = buckets.positions.length / 3;
    buckets.positions.push(x, y, z);
    buckets.colors.push(col.r, col.g, col.b);
    buckets.uvs.push(u, v);
    return idx;
  };

  const contour2D = outerRing.map((p) => new THREE.Vector2(p.x, p.z));
  const holes2D = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
  const allPtsXZ: Vec2XZ[] = [...outerRing, ...holes.flat()];

  const triangles = THREE.ShapeUtils.triangulateShape(contour2D, holes2D);

  // 1. Tampa superior (+Y normal) com verificação explícita de winding XZ (+Y cima)
  const topMap = new Map<number, number>();
  const getTopVert = (ptIdx: number) => {
    const existing = topMap.get(ptIdx);
    if (existing !== undefined) return existing;
    const p = allPtsXZ[ptIdx];
    const vi = pushVertex(p.x, topY, p.z, p.x * 0.25, p.z * 0.25, topColor);
    topMap.set(ptIdx, vi);
    return vi;
  };

  for (const [ia, ib, ic] of triangles) {
    const pa = allPtsXZ[ia];
    const pb = allPtsXZ[ib];
    const pc = allPtsXZ[ic];
    const cr = cross2DXZ(pa, pb, pc);
    if (Math.abs(cr) < 1e-9) continue;
    const va = getTopVert(ia);
    const vb = getTopVert(ib);
    const vc = getTopVert(ic);
    if (cr > 0) {
      buckets.topIndices.push(va, vb, vc);
    } else {
      buckets.topIndices.push(va, vc, vb);
    }
  }

  // 2. Tampa inferior (-Y normal) garantindo sólido fechado por baixo
  const botMap = new Map<number, number>();
  const getBotVert = (ptIdx: number) => {
    const existing = botMap.get(ptIdx);
    if (existing !== undefined) return existing;
    const p = allPtsXZ[ptIdx];
    const vi = pushVertex(p.x, bottomY, p.z, p.x * 0.25, p.z * 0.25, bottomColor);
    botMap.set(ptIdx, vi);
    return vi;
  };

  for (const [ia, ib, ic] of triangles) {
    const pa = allPtsXZ[ia];
    const pb = allPtsXZ[ib];
    const pc = allPtsXZ[ic];
    const cr = cross2DXZ(pa, pb, pc);
    if (Math.abs(cr) < 1e-9) continue;
    const va = getBotVert(ia);
    const vb = getBotVert(ib);
    const vc = getBotVert(ic);
    // Sentido inverso ao topo para normal apontar para -Y
    if (cr > 0) {
      buckets.bottomIndices.push(va, vc, vb);
    } else {
      buckets.bottomIndices.push(va, vb, vc);
    }
  }

  // 3. Paredes laterais por anel (exterior + furos)
  const appendRingWalls = (ring: readonly Vec2XZ[], checkSkip: boolean) => {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      if (checkSkip && skipOuterSideIndices.has(i)) continue;
      const a = ring[i];
      const b = ring[(i + 1) % n];
      const edgeLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (edgeLen < 1e-6) continue;

      const tA = pushVertex(a.x, topY, a.z, 0, topY * 0.5, sideColor);
      const tB = pushVertex(b.x, topY, b.z, edgeLen * 0.5, topY * 0.5, sideColor);
      const bB = pushVertex(b.x, bottomY, b.z, edgeLen * 0.5, bottomY * 0.5, sideColor);
      const bA = pushVertex(a.x, bottomY, a.z, 0, bottomY * 0.5, sideColor);

      // Para exterior CCW (ou furo CW), normal exterior = (a->b) x (-Y) => tA -> bA -> tB
      buckets.sideIndices.push(tA, bA, tB);
      buckets.sideIndices.push(bA, bB, tB);
    }
  };

  appendRingWalls(outerRing, true);
  for (const h of holes) {
    appendRingWalls(h, false);
  }
}

/**
 * Gera a malha 3D separada de um componente adaptativo com beiral visual:
 *  - Núcleo estrutural lógico (`baseY` .. `eaveBottomY`) respeitando fusão em arestas partilhadas;
 *  - Coroa/beiral visual expandido (`eaveBottomY` .. `visual.topY`), fechado superior e inferiormente.
 */
export function buildSeparatedOverhangMesh(
  evaluation: SeparatedComponentEvaluation,
  options?: { omitFusedLogicalWalls?: boolean }
): BuiltSeparatedMesh {
  const buckets = {
    positions: [] as number[],
    colors: [] as number[],
    uvs: [] as number[],
    topIndices: [] as number[],
    sideIndices: [] as number[],
    bottomIndices: [] as number[],
  };

  const isRock = evaluation.assetFamilyId.includes('rock') || evaluation.assetFamilyId.includes('cliff');
  const topColor = isRock ? COLOR_ROCK_BODY : COLOR_GRASS_CROWN;
  const sideColor = isRock ? COLOR_ROCK_BODY : COLOR_DIRT_UNDERSIDE;
  const bottomColor = COLOR_ROCK_BODY;

  const { logical, visual } = evaluation;
  const eaveBot = Math.max(logical.baseY, Math.min(visual.eaveBottomY, visual.topY - 0.04));

  // Identifica arestas lógicas fundidas para evitar paredes coplanares internas
  const skipLogicalOuterWalls = new Set<number>();
  if (options?.omitFusedLogicalWalls ?? true) {
    const fusedSet = new Set(visual.fusedSharedEdgeIds);
    // Quando há aresta fundida coincidente com o segmento lógico, omitimos na base se houver match
    if (fusedSet.size > 0 && evaluation.debugOverlay.fusedSegments.length > 0) {
      for (let i = 0; i < logical.outerRing.length; i++) {
        const a = logical.outerRing[i];
        const b = logical.outerRing[(i + 1) % logical.outerRing.length];
        for (const seg of evaluation.debugOverlay.fusedSegments) {
          const same =
            Math.hypot(a.x - seg.a.x, a.z - seg.a.z) < 1e-3 &&
            Math.hypot(b.x - seg.b.x, b.z - seg.b.z) < 1e-3;
          const rev =
            Math.hypot(a.x - seg.b.x, a.z - seg.b.z) < 1e-3 &&
            Math.hypot(b.x - seg.a.x, b.z - seg.a.z) < 1e-3;
          if (same || rev) {
            skipLogicalOuterWalls.add(i);
            break;
          }
        }
      }
    }
  }

  // 1. Corpo estrutural lógico inferior (baseY .. eaveBottomY)
  if (eaveBot - logical.baseY > 1e-3) {
    triangulateAndAppendSlab(
      logical.outerRing,
      logical.holes,
      logical.baseY,
      eaveBot,
      sideColor,
      sideColor,
      bottomColor,
      skipLogicalOuterWalls,
      buckets
    );
  }

  // 2. Coroa / beiral visual superior (eaveBottomY .. visual.topY)
  triangulateAndAppendSlab(
    visual.visualOuterRing,
    visual.visualHoles,
    eaveBot,
    visual.topY,
    topColor,
    sideColor,
    sideColor,
    new Set<number>(),
    buckets
  );

  const allIndices = [
    ...buckets.topIndices,
    ...buckets.sideIndices,
    ...buckets.bottomIndices,
  ];

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buckets.positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(buckets.colors, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buckets.uvs, 2));
  geom.setIndex(allIndices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  geom.clearGroups();
  geom.addGroup(0, buckets.topIndices.length, 0);
  geom.addGroup(
    buckets.topIndices.length,
    buckets.sideIndices.length + buckets.bottomIndices.length,
    1
  );

  const integrity = inspectGeometryIntegrity(geom);

  return {
    geometry: geom,
    materialSlots: ['blend_terrain', isRock ? 'rock' : 'dirt'],
    integrity,
    topTriangleCount: buckets.topIndices.length / 3,
    sideTriangleCount: buckets.sideIndices.length / 3,
    bottomTriangleCount: buckets.bottomIndices.length / 3,
  };
}

/**
 * Constrói grupo de inspeção visual repetível com camadas separadas:
 *  - `logical_outline` (ciano)
 *  - `visual_overhang_outline` (dourado)
 *  - `walkable_collision_outline` (laranja/terracota)
 */
export function buildSeparationDebugOverlayGroup(
  evaluation: SeparatedComponentEvaluation
): THREE.Group {
  const group = new THREE.Group();
  group.name = `separation_debug_${evaluation.regionId}`;

  const addLoop = (
    name: string,
    pts: readonly { x: number; y: number; z: number }[],
    colorHex: number
  ) => {
    if (pts.length < 3) return;
    const geom = new THREE.BufferGeometry();
    const pos: number[] = [];
    for (const p of pts) pos.push(p.x, p.y, p.z);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: colorHex });
    const line = new THREE.LineLoop(geom, mat);
    line.name = name;
    group.add(line);
  };

  addLoop('logical_outline', evaluation.debugOverlay.logicalLoop, 0x22d3ee);
  addLoop('visual_overhang_outline', evaluation.debugOverlay.visualOverhangLoop, 0xeab308);
  addLoop('walkable_collision_outline', evaluation.debugOverlay.walkableCollisionLoop, 0xf97316);

  return group;
}

export function disposeSeparationGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    const meshOrLine = obj as THREE.Mesh | THREE.Line;
    if (meshOrLine.geometry) {
      meshOrLine.geometry.dispose();
    }
    const mat = (meshOrLine as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(mat)) {
      for (const m of mat) m.dispose();
    } else if (mat) {
      mat.dispose();
    }
  });
}
