import * as THREE from 'three/webgpu';
import type { TileMaterialSlot } from '../materials/TileMaterialLibrary';
import { evaluateSeparatedComponent } from '../separation/OverhangAssetAdapter';
import type {
  AABB3D,
  SeparatedComponentEvaluation,
} from '../separation/SpatialSeparationTypes';
import {
  classifyPointInPolygonWithHolesXZ,
  cross2DXZ,
  pointDistanceToSegmentXZ,
  validateSimpleRingXZ,
} from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { HalfEdgeId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import {
  inspectGeometryIntegrity,
  type GeometryIntegrityReport,
} from '../transitions/TransitionBuilder';
import {
  buildAdaptiveSurfaceContext,
  evaluateAdaptiveTerrainHeightXZ,
  sampleAdaptiveTerrainSurface,
  type AdaptiveSurfaceContext,
} from './TerrainSurfaceField';
import type {
  AdaptiveTerrainBuildInput,
  AdaptiveTerrainBuildResult,
  BoundarySeamSample,
  ClassifiedTerrainCorner,
  ClassifiedTerrainEdge,
} from './AdaptiveTerrainTypes';

const COLOR_GRASS = new THREE.Color('#75AB54');
const COLOR_DIRT = new THREE.Color('#9A5F3D');
const COLOR_ROCK = new THREE.Color('#8D7E6E');
const COLOR_OCHRE_ACCENT = new THREE.Color('#C48A4F');

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function edgeKey2(a: number, b: number): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function isCanonicalFirst(a: Vec2XZ, b: Vec2XZ): boolean {
  if (Math.abs(a.x - b.x) > 1e-9) return a.x < b.x;
  return a.z <= b.z;
}

/**
 * Subdivide um segmento de fronteira de forma canónica simétrica:
 * `subdivideEdgeCanonical(a, b, step)` produz os mesmos pontos exatos
 * (por ordem inversa) que `subdivideEdgeCanonical(b, a, step)` até ao último bit.
 */
function subdivideEdgeCanonical(a: Vec2XZ, b: Vec2XZ, stepMeters: number): Vec2XZ[] {
  const forward = isCanonicalFirst(a, b);
  const p0 = forward ? a : b;
  const p1 = forward ? b : a;
  const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  const segments = Math.max(1, Math.ceil(len / Math.max(0.28, stepMeters)));
  const pts: Vec2XZ[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    pts.push({
      x: i === 0 ? p0.x : i === segments ? p1.x : p0.x + (p1.x - p0.x) * t,
      z: i === 0 ? p0.z : i === segments ? p1.z : p0.z + (p1.z - p0.z) * t,
    });
  }
  if (!forward) pts.reverse();
  return pts;
}

interface SubdividedRingVertex {
  pos: Vec2XZ;
  edgeInfo: ClassifiedTerrainEdge;
  prevEdgeInfo: ClassifiedTerrainEdge;
  isOriginalCorner: boolean;
  cornerMeta?: ClassifiedTerrainCorner;
  distFromStartOnEdge: number;
  edgeLength: number;
  overhangHere: number;
  batterHere: number;
}

function buildSubdividedLoop(
  loopEdges: readonly ClassifiedTerrainEdge[],
  cornersByPos: Map<string, ClassifiedTerrainCorner>,
  effectiveOverhangs: Record<HalfEdgeId, number>,
  stepMeters: number,
  sideFootBatterMeters: number
): {
  vertices: SubdividedRingVertex[];
  edgeSamples: Array<{ edgeId: HalfEdgeId; pointsXZ: Vec2XZ[] }>;
} {
  const vertices: SubdividedRingVertex[] = [];
  const edgeSamples: Array<{ edgeId: HalfEdgeId; pointsXZ: Vec2XZ[] }> = [];
  const n = loopEdges.length;

  const isCornerPinned = (edgeA: ClassifiedTerrainEdge, edgeB: ClassifiedTerrainEdge, pos: Vec2XZ) => {
    if (edgeA.context === 'shared_same_level' || edgeB.context === 'shared_same_level') {
      return true;
    }
    const ck = `${pos.x.toFixed(4)}|${pos.z.toFixed(4)}`;
    const c = cornersByPos.get(ck);
    return c?.context === 'shared_seam_vertex';
  };

  for (let ei = 0; ei < n; ei++) {
    const prevEdge = loopEdges[(ei - 1 + n) % n];
    const currEdge = loopEdges[ei];
    const nextEdge = loopEdges[(ei + 1) % n];

    const pts = subdivideEdgeCanonical(currEdge.a, currEdge.b, stepMeters);
    edgeSamples.push({ edgeId: currEdge.edgeId, pointsXZ: pts });

    const edgeLen = Math.hypot(currEdge.b.x - currEdge.a.x, currEdge.b.z - currEdge.a.z);
    const startPinned = isCornerPinned(prevEdge, currEdge, currEdge.a);
    const endPinned = isCornerPinned(currEdge, nextEdge, currEdge.b);
    const edgeOverhang = effectiveOverhangs[currEdge.edgeId] ?? currEdge.effectiveOverhangMeters;
    const edgeBatter =
      currEdge.context === 'open_exterior'
        ? sideFootBatterMeters
        : currEdge.context === 'shared_step_riser' && currEdge.boundaryElevationDeltaMeters > 0.12
          ? sideFootBatterMeters * 0.4
          : 0;

    const rampLen = Math.max(0.15, Math.min(0.45, edgeLen * 0.35));

    // Emitir pts[0 .. pts.length - 2] (o último é o início da próxima aresta)
    for (let k = 0; k < pts.length - 1; k++) {
      const p = pts[k];
      const dStart = Math.hypot(p.x - currEdge.a.x, p.z - currEdge.a.z);
      const dEnd = Math.max(0, edgeLen - dStart);

      const startFactor = startPinned ? smooth01(dStart / rampLen) : 1;
      const endFactor = endPinned ? smooth01(dEnd / rampLen) : 1;
      const ramp = Math.min(startFactor, endFactor);

      const isOriginalCorner = k === 0;
      const ck = `${p.x.toFixed(4)}|${p.z.toFixed(4)}`;
      vertices.push({
        pos: p,
        edgeInfo: currEdge,
        prevEdgeInfo: isOriginalCorner ? prevEdge : currEdge,
        isOriginalCorner,
        cornerMeta: isOriginalCorner ? cornersByPos.get(ck) : undefined,
        distFromStartOnEdge: dStart,
        edgeLength: edgeLen,
        overhangHere: edgeOverhang * ramp,
        batterHere: edgeBatter * ramp,
      });
    }
  }

  return { vertices, edgeSamples };
}

/**
 * Refinamento conforme 2D (vermelho-verde / 1-2-3 arestas) estritamente sobre arestas INTERIORES.
 * Arestas de fronteira ficam bloqueadas para manter costura bit-a-bit idêntica com vizinhos.
 */
function refineInteriorConformalTriangles(
  points: Vec2XZ[],
  initialTriangles: number[][],
  lockedBoundaryEdges: ReadonlySet<string>,
  maxInteriorEdgeMeters: number,
  maxPasses = 3,
  maxTriangles = 4200
): number[][] {
  let tris: [number, number, number][] = [];

  for (const [ia, ib, ic] of initialTriangles) {
    const pa = points[ia];
    const pb = points[ib];
    const pc = points[ic];
    const cr = cross2DXZ(pa, pb, pc);
    if (Math.abs(cr) < 1e-10) continue;
    tris.push(cr > 0 ? [ia, ib, ic] : [ia, ic, ib]);
  }

  const threshold = Math.max(0.35, maxInteriorEdgeMeters);

  for (let pass = 0; pass < maxPasses; pass++) {
    if (tris.length >= maxTriangles) break;

    const splitMidpoint = new Map<string, number>();
    const ensureMid = (u: number, v: number): number | null => {
      const k = edgeKey2(u, v);
      if (lockedBoundaryEdges.has(k)) return null;
      const existing = splitMidpoint.get(k);
      if (existing !== undefined) return existing;
      const pu = points[u];
      const pv = points[v];
      if (Math.hypot(pv.x - pu.x, pv.z - pu.z) <= threshold) return null;
      const idx = points.length;
      points.push({ x: (pu.x + pv.x) * 0.5, z: (pu.z + pv.z) * 0.5 });
      splitMidpoint.set(k, idx);
      return idx;
    };

    for (const [a, b, c] of tris) {
      ensureMid(a, b);
      ensureMid(b, c);
      ensureMid(c, a);
    }

    if (splitMidpoint.size === 0) break;

    const nextTris: [number, number, number][] = [];
    for (const [a, b, c] of tris) {
      const mAB = splitMidpoint.get(edgeKey2(a, b)) ?? null;
      const mBC = splitMidpoint.get(edgeKey2(b, c)) ?? null;
      const mCA = splitMidpoint.get(edgeKey2(c, a)) ?? null;
      const splitCount = (mAB !== null ? 1 : 0) + (mBC !== null ? 1 : 0) + (mCA !== null ? 1 : 0);

      if (splitCount === 0) {
        nextTris.push([a, b, c]);
      } else if (splitCount === 1) {
        // Roda vértices para que a aresta dividida fique em (p0, p1)
        let p0 = a;
        let p1 = b;
        let p2 = c;
        let m = mAB;
        if (mBC !== null) {
          p0 = b;
          p1 = c;
          p2 = a;
          m = mBC;
        } else if (mCA !== null) {
          p0 = c;
          p1 = a;
          p2 = b;
          m = mCA;
        }
        nextTris.push([p0, m!, p2]);
        nextTris.push([m!, p1, p2]);
      } else if (splitCount === 2) {
        // Roda para que a aresta NÃO dividida seja (p2, p0), logo (p0,p1) e (p1,p2) estão divididas
        let p0 = a;
        let p1 = b;
        let p2 = c;
        let m01 = mAB;
        let m12 = mBC;
        if (mAB === null) {
          p0 = b;
          p1 = c;
          p2 = a;
          m01 = mBC;
          m12 = mCA;
        } else if (mBC === null) {
          p0 = c;
          p1 = a;
          p2 = b;
          m01 = mCA;
          m12 = mAB;
        }
        nextTris.push([m01!, p1, m12!]);
        const dA = Math.hypot(points[p0].x - points[m12!].x, points[p0].z - points[m12!].z);
        const dB = Math.hypot(points[m01!].x - points[p2].x, points[m01!].z - points[p2].z);
        if (dA <= dB) {
          nextTris.push([p0, m01!, m12!]);
          nextTris.push([p0, m12!, p2]);
        } else {
          nextTris.push([p0, m01!, p2]);
          nextTris.push([m01!, m12!, p2]);
        }
      } else {
        // 3 arestas divididas -> 4 triângulos Loop mantendo CCW
        nextTris.push([a, mAB!, mCA!]);
        nextTris.push([mAB!, b, mBC!]);
        nextTris.push([mCA!, mBC!, c]);
        nextTris.push([mAB!, mBC!, mCA!]);
      }
    }

    tris = nextTris;
  }

  return tris;
}

function outwardNormalXZ(a: Vec2XZ, b: Vec2XZ): Vec2XZ {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-9) return { x: 0, z: 1 };
  // Para anel exterior CCW (ou furo CW), o sólido está à esquerda e o exterior à direita: (-dz/len, dx/len)
  return { x: -dz / len, z: dx / len };
}

function computeTopVertexColor(
  ctx: AdaptiveSurfaceContext,
  x: number,
  z: number,
  normalY: number,
  out: THREE.Color
): THREE.Color {
  const slopeSteepness = Math.max(0, Math.min(1, (1 - normalY) * 8.5));

  // Proximidade a borda aberta para transição ligeira no chanfro
  let minOpenDist = Infinity;
  for (const edge of ctx.classifiedEdges) {
    if (edge.context === 'open_exterior') {
      const d = pointDistanceToSegmentXZ({ x, z }, edge.a, edge.b).distance;
      if (d < minOpenDist) minOpenDist = d;
    }
  }
  const edgeWear =
    minOpenDist < 0.35 ? (1 - smooth01(minOpenDist / 0.35)) * 0.25 : 0;

  if (ctx.preset.familyId === 'meadow_terrace') {
    out.copy(COLOR_GRASS).lerp(COLOR_DIRT, Math.min(0.65, slopeSteepness * 0.55 + edgeWear));
  } else if (ctx.preset.familyId === 'rocky_highland') {
    out.copy(COLOR_ROCK);
    const shade = 0.94 + 0.1 * Math.sin(x * 0.7 + z * 0.5 + ctx.seedOffset);
    out.multiplyScalar(shade);
  } else {
    out
      .copy(COLOR_DIRT)
      .lerp(COLOR_OCHRE_ACCENT, Math.min(0.45, (1 - slopeSteepness) * 0.22 + edgeWear * 0.5));
  }
  return out;
}

function accumulateTriangleNormals(
  positions: readonly number[],
  normals: number[],
  indices: readonly number[],
  targetIndices: ReadonlySet<number>
): void {
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i];
    const ib = indices[i + 1];
    const ic = indices[i + 2];

    const ax = positions[ia * 3];
    const ay = positions[ia * 3 + 1];
    const az = positions[ia * 3 + 2];
    const bx = positions[ib * 3];
    const by = positions[ib * 3 + 1];
    const bz = positions[ib * 3 + 2];
    const cx = positions[ic * 3];
    const cy = positions[ic * 3 + 1];
    const cz = positions[ic * 3 + 2];

    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    for (const vi of [ia, ib, ic]) {
      if (!targetIndices.has(vi)) continue;
      normals[vi * 3] += nx;
      normals[vi * 3 + 1] += ny;
      normals[vi * 3 + 2] += nz;
    }
  }
}

interface LoopRimVertex {
  logicalPos: Vec2XZ;
  rimPos: Vec2XZ;
  footPos: Vec2XZ;
  topY: number;
  hasLip: boolean;
  hasWall: boolean;
  rimDrop: number;
  eaveDrop: number;
  isSegmentBridge?: boolean;
}

/**
 * Constrói uma região inteira de terreno adaptativo da Etapa 3 sobre uma região irregular
 * da `HalfEdgeTopology`:
 *  - Topo contínuo subdividido conformemente (sem T-junctions e com costura zero-fenda);
 *  - Contornos contextuais (`shared_same_level`, `shared_step_riser`, `open_exterior`, `protected_hole_rim`);
 *  - Cantos convexos com chanfro opcional na coroa e cantos partilhados travados;
 *  - Beiral visual + talude lateral estratificado (terra superior -> rocha inferior) + tampa inferior fechada;
 *  - Fonte única de verdade analítica `sampleSurfaceAtXZ` alinhada à Etapa 2.
 */
export function buildAdaptiveTerrain(
  topology: HalfEdgeTopology,
  input: AdaptiveTerrainBuildInput,
  existingEvaluations: ReadonlyArray<SeparatedComponentEvaluation> = []
): AdaptiveTerrainBuildResult {
  const ctx = buildAdaptiveSurfaceContext(
    topology,
    input.regionId,
    input.preset,
    input.slope,
    input.seed ?? 0
  );

  // Integração explícita com o contrato da Etapa 2 (separação lógica / visual / colisão)
  const perEdgeOverhangMeters: Record<HalfEdgeId, number> = {};
  for (const ce of ctx.classifiedEdges) {
    perEdgeOverhangMeters[ce.edgeId] = ce.effectiveOverhangMeters;
  }

  const separation = evaluateSeparatedComponent(
    topology,
    {
      regionId: input.regionId,
      visual: {
        assetFamilyId: `terrain_${input.preset.familyId}`,
        overhangMeters: input.preset.openEdgeOverhangMeters,
        maxPermittedOverhangMeters: Math.max(0.65, input.preset.openEdgeOverhangMeters),
        edgeFilter: 'explicit_edges',
        perEdgeOverhangMeters,
        eaveDropMeters: input.preset.crownLipThicknessMeters,
        topCrownBiasMeters: 0,
        overlapPolicy: 'overhang_open_air',
        clipToSafeClearance: true,
        gapSafetyClearanceMeters: 0.08,
        zFightMinSeparationMeters: 0.005,
      },
      collision: {
        colliderPolicy:
          input.safetyCollisionInsetMeters && input.safetyCollisionInsetMeters > 1e-4
            ? 'safety_inset'
            : 'logical_core_only',
        safetyInsetMeters: input.safetyCollisionInsetMeters ?? 0,
        explicitCollisionOverhangMeters: 0,
        surfaceProfile: input.preset.surfaceProfile,
      },
    },
    existingEvaluations
  );

  const effectiveOverhangs = separation.visual.effectiveEdgeOverhangs;
  const cornersByPos = new Map<string, ClassifiedTerrainCorner>();
  for (const c of ctx.classifiedCorners) {
    cornersByPos.set(`${c.positionXZ.x.toFixed(4)}|${c.positionXZ.z.toFixed(4)}`, c);
  }

  const outerEdgesClass = ctx.classifiedEdges.filter((e) => e.loopKind === 'outer');
  const holeGroupsClass: ClassifiedTerrainEdge[][] = [];
  {
    const reg = topology.getRegion(input.regionId)!;
    const holeEdgesAll = ctx.classifiedEdges.filter((e) => e.loopKind === 'hole');
    let cursor = 0;
    for (const hLoopId of reg.holeLoopEdgeIds) {
      const len = topology.getLoopEdges(hLoopId).length;
      holeGroupsClass.push(holeEdgesAll.slice(cursor, cursor + len));
      cursor += len;
    }
  }

  const stepMeters = Math.max(0.35, input.preset.meshResolutionMeters);
  const outerSub = buildSubdividedLoop(
    outerEdgesClass,
    cornersByPos,
    effectiveOverhangs,
    stepMeters,
    input.preset.sideFootBatterMeters
  );
  const holeSubs = holeGroupsClass.map((hEdges) =>
    buildSubdividedLoop(
      hEdges,
      cornersByPos,
      effectiveOverhangs,
      stepMeters,
      input.preset.sideFootBatterMeters * 0.4
    )
  );

  // Recolha de amostras de costura para validação determinística
  const boundarySeams: BoundarySeamSample[] = [];
  for (const es of outerSub.edgeSamples) {
    boundarySeams.push({
      edgeId: es.edgeId,
      pointsWorld: es.pointsXZ.map((p) => ({
        x: p.x,
        y: evaluateAdaptiveTerrainHeightXZ(ctx, p.x, p.z),
        z: p.z,
      })),
    });
  }
  for (const hs of holeSubs) {
    for (const es of hs.edgeSamples) {
      boundarySeams.push({
        edgeId: es.edgeId,
        pointsWorld: es.pointsXZ.map((p) => ({
          x: p.x,
          y: evaluateAdaptiveTerrainHeightXZ(ctx, p.x, p.z),
          z: p.z,
        })),
      });
    }
  }

  // Buffers geométricos
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const topAndLipIndices: number[] = [];
  const sideStrataIndices: number[] = [];
  const bottomIndices: number[] = [];
  const smoothNormalVertices = new Set<number>();

  const pushVertex = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    col: THREE.Color,
    accumulateFaceNormal = false
  ): number => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    colors.push(col.r, col.g, col.b);
    uvs.push(u, v);
    if (accumulateFaceNormal) smoothNormalVertices.add(idx);
    return idx;
  };

  // 1. Triangulação e refinamento conforme da superfície superior adaptativa
  const contour2D = outerSub.vertices.map((v) => new THREE.Vector2(v.pos.x, v.pos.z));
  const holes2D = holeSubs.map((hs) =>
    hs.vertices.map((v) => new THREE.Vector2(v.pos.x, v.pos.z))
  );
  const allPtsXZ: Vec2XZ[] = [
    ...outerSub.vertices.map((v) => v.pos),
    ...holeSubs.flatMap((hs) => hs.vertices.map((v) => v.pos)),
  ];

  // Bloqueio das arestas de fronteira no refinamento para preservar simetria exata nas costuras
  const lockedBoundaryEdges = new Set<string>();
  {
    const nOuter = outerSub.vertices.length;
    for (let i = 0; i < nOuter; i++) {
      lockedBoundaryEdges.add(edgeKey2(i, (i + 1) % nOuter));
    }
    let offset = nOuter;
    for (const hs of holeSubs) {
      const nh = hs.vertices.length;
      for (let i = 0; i < nh; i++) {
        lockedBoundaryEdges.add(edgeKey2(offset + i, offset + ((i + 1) % nh)));
      }
      offset += nh;
    }
  }

  const rawTopTris = THREE.ShapeUtils.triangulateShape(contour2D, holes2D);
  const refinedTopTris = refineInteriorConformalTriangles(
    allPtsXZ,
    rawTopTris,
    lockedBoundaryEdges,
    stepMeters
  );

  const topVertexIndexMap = new Map<number, number>();
  const tmpColor = new THREE.Color();

  const getOrCreateTopVertex = (ptIdx: number): number => {
    const existing = topVertexIndexMap.get(ptIdx);
    if (existing !== undefined) return existing;
    const p = allPtsXZ[ptIdx];
    const sample = sampleAdaptiveTerrainSurface(ctx, p.x, p.z);
    const y = sample ? sample.heightMeters : evaluateAdaptiveTerrainHeightXZ(ctx, p.x, p.z);
    const norm = sample ? sample.normal : { x: 0, y: 1, z: 0 };
    computeTopVertexColor(ctx, p.x, p.z, norm.y, tmpColor);
    const vi = pushVertex(
      p.x,
      y,
      p.z,
      norm.x,
      norm.y,
      norm.z,
      p.x * 0.25,
      p.z * 0.25,
      tmpColor,
      false
    );
    topVertexIndexMap.set(ptIdx, vi);
    return vi;
  };

  let topSurfaceTriCount = 0;
  for (const [ia, ib, ic] of refinedTopTris) {
    const pa = allPtsXZ[ia];
    const pb = allPtsXZ[ib];
    const pc = allPtsXZ[ic];
    const cr = cross2DXZ(pa, pb, pc);
    if (Math.abs(cr) < 1e-10) continue;
    const va = getOrCreateTopVertex(ia);
    const vb = getOrCreateTopVertex(ib);
    const vc = getOrCreateTopVertex(ic);
    if (cr > 0) {
      topAndLipIndices.push(va, vb, vc);
    } else {
      topAndLipIndices.push(va, vc, vb);
    }
    topSurfaceTriCount++;
  }

  // 2. Construção da coroa de beiral + cantos chanfrados + saia lateral estratificada (terra -> rocha)
  const rimDrop =
    input.preset.familyId === 'rocky_highland' ? 0.018 : 0.032;
  const lipColor =
    input.preset.familyId === 'rocky_highland'
      ? COLOR_ROCK
      : input.preset.familyId === 'dirt_mound'
        ? COLOR_OCHRE_ACCENT.clone().lerp(COLOR_DIRT, 0.55)
        : COLOR_GRASS.clone().lerp(COLOR_DIRT, 0.16);
  const underLipColor = COLOR_DIRT.clone().multiplyScalar(0.84);
  const upperWallColor =
    input.preset.familyId === 'rocky_highland' ? COLOR_ROCK : COLOR_DIRT;
  const lowerWallColor =
    input.preset.familyId === 'dirt_mound'
      ? COLOR_DIRT.clone().lerp(COLOR_ROCK, 0.6)
      : COLOR_ROCK;

  const buildLoopRimProfile = (
    loopVerts: readonly SubdividedRingVertex[],
    isOuterLoop: boolean
  ): {
    rimSegments: Array<{
      aLogical: Vec2XZ;
      bLogical: Vec2XZ;
      aRim: Vec2XZ;
      bRim: Vec2XZ;
      aFoot: Vec2XZ;
      bFoot: Vec2XZ;
      aTopY: number;
      bTopY: number;
      hasLip: boolean;
      hasWall: boolean;
      overhangMag: number;
    }>;
    footRing: Vec2XZ[];
  } => {
    const m = loopVerts.length;
    const segOutward: Vec2XZ[] = [];
    for (let i = 0; i < m; i++) {
      segOutward.push(outwardNormalXZ(loopVerts[i].pos, loopVerts[(i + 1) % m].pos));
    }

    const vertexAnchors: Array<{
      rimPts: Vec2XZ[];
      footPt: Vec2XZ;
      topY: number;
    }> = [];

    for (let i = 0; i < m; i++) {
      const vCurr = loopVerts[i];
      const nPrev = segOutward[(i - 1 + m) % m];
      const nCurr = segOutward[i];
      const topY = evaluateAdaptiveTerrainHeightXZ(ctx, vCurr.pos.x, vCurr.pos.z);

      // Miter normal segura
      let mx = nPrev.x + nCurr.x;
      let mz = nPrev.z + nCurr.z;
      const mLen = Math.hypot(mx, mz);
      if (mLen < 1e-6) {
        mx = nCurr.x;
        mz = nCurr.z;
      } else {
        mx /= mLen;
        mz /= mLen;
      }
      const dot = Math.max(0.45, mx * nCurr.x + mz * nCurr.z);
      const miterScale = Math.min(1.65, 1 / dot);

      const ov = vCurr.overhangHere;
      const bat = vCurr.batterHere;

      const footPt: Vec2XZ =
        bat > 1e-5
          ? {
              x: vCurr.pos.x + mx * bat * Math.min(1.35, miterScale),
              z: vCurr.pos.z + mz * bat * Math.min(1.35, miterScale),
            }
          : { x: vCurr.pos.x, z: vCurr.pos.z };

      // Chanfro opcional em cantos exteriores convexos abertos com beiral ativo
      const shouldBevelCorner =
        isOuterLoop &&
        vCurr.isOriginalCorner &&
        ov > 0.04 &&
        input.preset.outerCornerBevelMeters > 1e-3 &&
        vCurr.cornerMeta?.context === 'convex_outer_corner' &&
        vCurr.cornerMeta.exteriorTurnRad > 0.25;

      if (shouldBevelCorner) {
        const wIn = {
          x: nPrev.x * 0.72 + mx * 0.28,
          z: nPrev.z * 0.72 + mz * 0.28,
        };
        const wInLen = Math.hypot(wIn.x, wIn.z) || 1;
        const wOut = {
          x: nCurr.x * 0.72 + mx * 0.28,
          z: nCurr.z * 0.72 + mz * 0.28,
        };
        const wOutLen = Math.hypot(wOut.x, wOut.z) || 1;
        const cornerScale = Math.min(1.25, 1 + input.preset.outerCornerBevelMeters * 0.65);

        const pBefore: Vec2XZ = {
          x: vCurr.pos.x + (wIn.x / wInLen) * ov * cornerScale,
          z: vCurr.pos.z + (wIn.z / wInLen) * ov * cornerScale,
        };
        const pAfter: Vec2XZ = {
          x: vCurr.pos.x + (wOut.x / wOutLen) * ov * cornerScale,
          z: vCurr.pos.z + (wOut.z / wOutLen) * ov * cornerScale,
        };
        vertexAnchors.push({ rimPts: [pBefore, pAfter], footPt, topY });
      } else {
        const rimPt: Vec2XZ =
          ov > 1e-5
            ? {
                x: vCurr.pos.x + mx * ov * miterScale,
                z: vCurr.pos.z + mz * ov * miterScale,
              }
            : { x: vCurr.pos.x, z: vCurr.pos.z };
        vertexAnchors.push({ rimPts: [rimPt], footPt, topY });
      }
    }

    const rimSegments: Array<{
      aLogical: Vec2XZ;
      bLogical: Vec2XZ;
      aRim: Vec2XZ;
      bRim: Vec2XZ;
      aFoot: Vec2XZ;
      bFoot: Vec2XZ;
      aTopY: number;
      bTopY: number;
      hasLip: boolean;
      hasWall: boolean;
      overhangMag: number;
    }> = [];

    for (let i = 0; i < m; i++) {
      const nextI = (i + 1) % m;
      const vA = loopVerts[i];
      const vB = loopVerts[nextI];
      const ancA = vertexAnchors[i];
      const ancB = vertexAnchors[nextI];

      const segOverhang = effectiveOverhangs[vA.edgeInfo.edgeId] ?? vA.edgeInfo.effectiveOverhangMeters;
      const isSharedSameLevel = vA.edgeInfo.context === 'shared_same_level';
      const hasWall = !isSharedSameLevel;
      const hasLip =
        !isSharedSameLevel &&
        (segOverhang > 1e-4 || vA.overhangHere > 1e-4 || vB.overhangHere > 1e-4);

      // Se ancA tiver 2 rimPts (canto chanfrado em i), emite o micro-leque de chanfro no vértice i
      if (ancA.rimPts.length === 2) {
        rimSegments.push({
          aLogical: vA.pos,
          bLogical: vA.pos,
          aRim: ancA.rimPts[0],
          bRim: ancA.rimPts[1],
          aFoot: ancA.footPt,
          bFoot: ancA.footPt,
          aTopY: ancA.topY,
          bTopY: ancA.topY,
          hasLip: true,
          hasWall: false,
          overhangMag: vA.overhangHere,
        });
      }

      const startRim = ancA.rimPts[ancA.rimPts.length - 1];
      const endRim = ancB.rimPts[0];

      rimSegments.push({
        aLogical: vA.pos,
        bLogical: vB.pos,
        aRim: startRim,
        bRim: endRim,
        aFoot: ancA.footPt,
        bFoot: ancB.footPt,
        aTopY: ancA.topY,
        bTopY: ancB.topY,
        hasLip,
        hasWall,
        overhangMag: Math.max(vA.overhangHere, vB.overhangHere, segOverhang),
      });
    }

    const footRing = vertexAnchors.map((a) => a.footPt);
    return { rimSegments, footRing };
  };

  let overhangLipTriCount = 0;
  let sideStrataTriCount = 0;

  const emitLoopExtrusions = (
    rimSegments: ReturnType<typeof buildLoopRimProfile>['rimSegments']
  ) => {
    const lipThickness = Math.max(0.06, input.preset.crownLipThicknessMeters);

    for (const seg of rimSegments) {
      if (!seg.hasLip && !seg.hasWall) continue;

      const uA = 0;
      const uB = Math.max(0.08, Math.hypot(seg.bRim.x - seg.aRim.x, seg.bRim.z - seg.aRim.z) * 0.5);

      const eaveBotA = Math.max(ctx.baseY + 0.04, seg.aTopY - lipThickness);
      const eaveBotB = Math.max(ctx.baseY + 0.04, seg.bTopY - lipThickness);

      const logicalDegenerate =
        Math.hypot(seg.bLogical.x - seg.aLogical.x, seg.bLogical.z - seg.aLogical.z) < 1e-6;

      if (seg.hasLip) {
        const dropA = Math.min(rimDrop, (seg.aTopY - ctx.baseY) * 0.15);
        const dropB = Math.min(rimDrop, (seg.bTopY - ctx.baseY) * 0.15);

        const rTopA = pushVertex(
          seg.aRim.x,
          seg.aTopY - dropA,
          seg.aRim.z,
          0,
          1,
          0,
          uA,
          seg.aTopY * 0.5,
          lipColor,
          true
        );
        const rTopB = pushVertex(
          seg.bRim.x,
          seg.bTopY - dropB,
          seg.bRim.z,
          0,
          1,
          0,
          uB,
          seg.bTopY * 0.5,
          lipColor,
          true
        );

        // 1. Beiral superior (liga aresta lógica do topo ao bordo da coroa)
        if (logicalDegenerate) {
          // Chanfro em torno de um vértice convexo: triângulo em leque (L -> R0 -> R1)
          const lA = pushVertex(
            seg.aLogical.x,
            seg.aTopY,
            seg.aLogical.z,
            0,
            1,
            0,
            0,
            seg.aTopY * 0.5,
            lipColor,
            true
          );
          topAndLipIndices.push(lA, rTopA, rTopB);
          overhangLipTriCount += 1;
        } else {
          const lA = pushVertex(
            seg.aLogical.x,
            seg.aTopY,
            seg.aLogical.z,
            0,
            1,
            0,
            uA,
            seg.aTopY * 0.5,
            lipColor,
            true
          );
          const lB = pushVertex(
            seg.bLogical.x,
            seg.bTopY,
            seg.bLogical.z,
            0,
            1,
            0,
            uB,
            seg.bTopY * 0.5,
            lipColor,
            true
          );
          topAndLipIndices.push(lA, rTopA, lB);
          topAndLipIndices.push(rTopA, rTopB, lB);
          overhangLipTriCount += 2;
        }

        // 2. Face exterior da coroa (eave vertical)
        const eTopA = pushVertex(
          seg.aRim.x,
          seg.aTopY - dropA,
          seg.aRim.z,
          0,
          0,
          1,
          uA,
          seg.aTopY * 0.5,
          lipColor,
          true
        );
        const eTopB = pushVertex(
          seg.bRim.x,
          seg.bTopY - dropB,
          seg.bRim.z,
          0,
          0,
          1,
          uB,
          seg.bTopY * 0.5,
          lipColor,
          true
        );
        const eBotA = pushVertex(
          seg.aRim.x,
          eaveBotA,
          seg.aRim.z,
          0,
          0,
          1,
          uA,
          eaveBotA * 0.5,
          lipColor,
          true
        );
        const eBotB = pushVertex(
          seg.bRim.x,
          eaveBotB,
          seg.bRim.z,
          0,
          0,
          1,
          uB,
          eaveBotB * 0.5,
          lipColor,
          true
        );
        topAndLipIndices.push(eTopA, eBotA, eTopB);
        topAndLipIndices.push(eBotA, eBotB, eTopB);
        overhangLipTriCount += 2;

        // 3. Regresso inferior do beiral (sofito sob a aba -> tronco lógico)
        const wTopA = pushVertex(
          seg.aLogical.x,
          eaveBotA - 0.02,
          seg.aLogical.z,
          0,
          -1,
          0,
          uA,
          eaveBotA * 0.5,
          underLipColor,
          true
        );
        const uBotA = pushVertex(
          seg.aRim.x,
          eaveBotA,
          seg.aRim.z,
          0,
          -1,
          0,
          uA,
          eaveBotA * 0.5,
          underLipColor,
          true
        );
        const uBotB = pushVertex(
          seg.bRim.x,
          eaveBotB,
          seg.bRim.z,
          0,
          -1,
          0,
          uB,
          eaveBotB * 0.5,
          underLipColor,
          true
        );
        if (logicalDegenerate) {
          topAndLipIndices.push(uBotA, wTopA, uBotB);
          overhangLipTriCount += 1;
        } else {
          const wTopB = pushVertex(
            seg.bLogical.x,
            eaveBotB - 0.02,
            seg.bLogical.z,
            0,
            -1,
            0,
            uB,
            eaveBotB * 0.5,
            underLipColor,
            true
          );
          topAndLipIndices.push(uBotA, wTopA, uBotB);
          topAndLipIndices.push(wTopA, wTopB, uBotB);
          overhangLipTriCount += 2;
        }
      }

      if (seg.hasWall && !logicalDegenerate) {
        const wallStartYA = seg.hasLip ? eaveBotA - 0.02 : seg.aTopY;
        const wallStartYB = seg.hasLip ? eaveBotB - 0.02 : seg.bTopY;
        const wallSpanA = wallStartYA - ctx.baseY;
        const wallSpanB = wallStartYB - ctx.baseY;
        if (wallSpanA <= 1e-4 && wallSpanB <= 1e-4) continue;

        const midYA = ctx.baseY + wallSpanA * 0.48;
        const midYB = ctx.baseY + wallSpanB * 0.48;
        const midA = {
          x: (seg.aLogical.x + seg.aFoot.x) * 0.5,
          z: (seg.aLogical.z + seg.aFoot.z) * 0.5,
        };
        const midB = {
          x: (seg.bLogical.x + seg.bFoot.x) * 0.5,
          z: (seg.bLogical.z + seg.bFoot.z) * 0.5,
        };

        // Estrato superior (terra/rocha superior)
        const s0A = pushVertex(
          seg.aLogical.x,
          wallStartYA,
          seg.aLogical.z,
          0,
          0,
          1,
          uA,
          wallStartYA * 0.5,
          upperWallColor,
          true
        );
        const s0B = pushVertex(
          seg.bLogical.x,
          wallStartYB,
          seg.bLogical.z,
          0,
          0,
          1,
          uB,
          wallStartYB * 0.5,
          upperWallColor,
          true
        );
        const s1A = pushVertex(
          midA.x,
          midYA,
          midA.z,
          0,
          0,
          1,
          uA,
          midYA * 0.5,
          upperWallColor.clone().lerp(lowerWallColor, 0.45),
          true
        );
        const s1B = pushVertex(
          midB.x,
          midYB,
          midB.z,
          0,
          0,
          1,
          uB,
          midYB * 0.5,
          upperWallColor.clone().lerp(lowerWallColor, 0.45),
          true
        );
        sideStrataIndices.push(s0A, s1A, s0B);
        sideStrataIndices.push(s1A, s1B, s0B);

        // Estrato inferior (rocha de base com talude até baseY)
        const s2A = pushVertex(
          midA.x,
          midYA,
          midA.z,
          0,
          0,
          1,
          uA,
          midYA * 0.5,
          upperWallColor.clone().lerp(lowerWallColor, 0.55),
          true
        );
        const s2B = pushVertex(
          midB.x,
          midYB,
          midB.z,
          0,
          0,
          1,
          uB,
          midYB * 0.5,
          upperWallColor.clone().lerp(lowerWallColor, 0.55),
          true
        );
        const s3A = pushVertex(
          seg.aFoot.x,
          ctx.baseY,
          seg.aFoot.z,
          0,
          0,
          1,
          uA,
          ctx.baseY * 0.5,
          lowerWallColor,
          true
        );
        const s3B = pushVertex(
          seg.bFoot.x,
          ctx.baseY,
          seg.bFoot.z,
          0,
          0,
          1,
          uB,
          ctx.baseY * 0.5,
          lowerWallColor,
          true
        );
        sideStrataIndices.push(s2A, s3A, s2B);
        sideStrataIndices.push(s3A, s3B, s2B);
        sideStrataTriCount += 4;
      }
    }
  };

  const outerRim = buildLoopRimProfile(outerSub.vertices, true);
  const holeRims = holeSubs.map((hs) => buildLoopRimProfile(hs.vertices, false));

  // Se o alargamento da base (batter) criar auto-interseção num entalhe extremo, cai com segurança no pé lógico
  let bottomOuterRing = outerRim.footRing;
  if (!validateSimpleRingXZ(bottomOuterRing).valid) {
    bottomOuterRing = outerSub.vertices.map((v) => v.pos);
    for (const seg of outerRim.rimSegments) {
      seg.aFoot = seg.aLogical;
      seg.bFoot = seg.bLogical;
    }
  }
  const bottomHoles = holeRims.map((hr, hi) => {
    if (validateSimpleRingXZ(hr.footRing).valid) return hr.footRing;
    for (const seg of hr.rimSegments) {
      seg.aFoot = seg.aLogical;
      seg.bFoot = seg.bLogical;
    }
    return holeSubs[hi].vertices.map((v) => v.pos);
  });

  emitLoopExtrusions(outerRim.rimSegments);
  for (const hr of holeRims) {
    emitLoopExtrusions(hr.rimSegments);
  }

  // 3. Tampa inferior (-Y) para fechar o sólido na base
  const botContour2D = bottomOuterRing.map((p) => new THREE.Vector2(p.x, p.z));
  const botHoles2D = bottomHoles.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
  const botPtsXZ: Vec2XZ[] = [...bottomOuterRing, ...bottomHoles.flat()];
  const botTris = THREE.ShapeUtils.triangulateShape(botContour2D, botHoles2D);
  const botVertMap = new Map<number, number>();
  let bottomCapTriCount = 0;

  const getBotVertex = (idx: number): number => {
    const existing = botVertMap.get(idx);
    if (existing !== undefined) return existing;
    const p = botPtsXZ[idx];
    const vi = pushVertex(
      p.x,
      ctx.baseY,
      p.z,
      0,
      -1,
      0,
      p.x * 0.25,
      p.z * 0.25,
      lowerWallColor,
      false
    );
    botVertMap.set(idx, vi);
    return vi;
  };

  for (const [ia, ib, ic] of botTris) {
    const cr = cross2DXZ(botPtsXZ[ia], botPtsXZ[ib], botPtsXZ[ic]);
    if (Math.abs(cr) < 1e-10) continue;
    const va = getBotVertex(ia);
    const vb = getBotVertex(ib);
    const vc = getBotVertex(ic);
    if (cr > 0) {
      bottomIndices.push(va, vc, vb);
    } else {
      bottomIndices.push(va, vb, vc);
    }
    bottomCapTriCount++;
  }

  // Calcula normais suaves ponderadas por área APENAS nos vértices de beiral e saia lateral
  // (preserva intactas as normais analíticas da superfície superior e (-Y) da base!)
  for (const vi of smoothNormalVertices) {
    normals[vi * 3] = 0;
    normals[vi * 3 + 1] = 0;
    normals[vi * 3 + 2] = 0;
  }
  accumulateTriangleNormals(positions, normals, topAndLipIndices, smoothNormalVertices);
  accumulateTriangleNormals(positions, normals, sideStrataIndices, smoothNormalVertices);
  for (const vi of smoothNormalVertices) {
    const nx = normals[vi * 3];
    const ny = normals[vi * 3 + 1];
    const nz = normals[vi * 3 + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      normals[vi * 3] = nx / len;
      normals[vi * 3 + 1] = ny / len;
      normals[vi * 3 + 2] = nz / len;
    } else {
      normals[vi * 3] = 0;
      normals[vi * 3 + 1] = 1;
      normals[vi * 3 + 2] = 0;
    }
  }

  // Monta BufferGeometry indexada com grupos por material
  const geometry = new THREE.BufferGeometry();
  const allIndices: number[] = [];
  const materialSlots: TileMaterialSlot[] = [];

  if (topAndLipIndices.length > 0) {
    const start = allIndices.length;
    allIndices.push(...topAndLipIndices);
    geometry.addGroup(start, topAndLipIndices.length, materialSlots.length);
    materialSlots.push('blend_terrain');
  }
  if (sideStrataIndices.length > 0) {
    const start = allIndices.length;
    allIndices.push(...sideStrataIndices);
    geometry.addGroup(start, sideStrataIndices.length, materialSlots.length);
    materialSlots.push('blend_terrain');
  }
  if (bottomIndices.length > 0) {
    const start = allIndices.length;
    allIndices.push(...bottomIndices);
    geometry.addGroup(start, bottomIndices.length, materialSlots.length);
    materialSlots.push('rock');
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(allIndices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const integrity = inspectGeometryIntegrity(geometry);

  const bbox = geometry.boundingBox;
  const visualBounds3D: AABB3D = bbox
    ? {
        minX: bbox.min.x,
        minY: bbox.min.y,
        minZ: bbox.min.z,
        maxX: bbox.max.x,
        maxY: bbox.max.y,
        maxZ: bbox.max.z,
      }
    : separation.visual.aabb3D;

  // Amostragem analítica sincronizada com colisão/lógica da Etapa 2
  const sampleSurfaceAtXZ = (x: number, z: number) => {
    const sample = sampleAdaptiveTerrainSurface(
      ctx,
      x,
      z,
      separation.visual.visualOuterRing,
      separation.visual.visualHoles
    );
    if (!sample) return null;
    const walkable =
      classifyPointInPolygonWithHolesXZ(
        { x, z },
        separation.collision.walkableOuterRing,
        separation.collision.walkableHoles
      ) !== 'outside';
    return {
      ...sample,
      insideLogical: walkable,
    };
  };

  return {
    regionId: input.regionId,
    familyId: input.preset.familyId,
    geometry,
    materialSlots,
    integrity,
    separation,
    classifiedEdges: ctx.classifiedEdges,
    classifiedCorners: ctx.classifiedCorners,
    boundarySeams,
    visualBounds3D,
    triangleCounts: {
      topSurface: topSurfaceTriCount,
      overhangLip: overhangLipTriCount,
      sideStrata: sideStrataTriCount,
      bottomCap: bottomCapTriCount,
    },
    sampleSurfaceAtXZ,
    dispose: () => {
      geometry.dispose();
    },
  };
}
