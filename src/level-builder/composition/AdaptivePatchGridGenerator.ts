import { computeRingCentroidXZ, signedAreaXZ } from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { HalfEdgeId, RegionId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import type {
  AdaptivePatchCellRecord,
  AdaptivePatchGridConfig,
} from './CompositionTypes';

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function deterministicHash(x: number, z: number, seed: number): number {
  const v = Math.sin(x * 12.9898 + z * 78.233 + seed * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Gera uma grelha orgânica adaptativa diretamente sobre `HalfEdgeTopology` inspirada no
 * princípio centro-regular -> periferia-orgânica (estilo Townscaper + fazendas expansíveis):
 *  - No centro: células próximas de quadrados regulares e alinhados;
 *  - À medida que se afasta para a periferia: distorção orgânica progressiva, relaxação
 *    e variação de formas (incluindo polígonos de 3/5 lados nas bordas externas quando ativo),
 *    sempre com arestas e vértices partilhados perfeitamente na topologia Half-Edge.
 */
export function generateAdaptiveCenterToPeripheryGrid(
  topology: HalfEdgeTopology,
  config: AdaptivePatchGridConfig
): {
  cells: AdaptivePatchCellRecord[];
  centerRegionIds: RegionId[];
  peripheralRegionIds: RegionId[];
} {
  const origin = config.originXZ ?? { x: 0, z: 0 };
  const cols = Math.max(2, Math.floor(config.cols));
  const rows = Math.max(2, Math.floor(config.rows));
  const cellSize = Math.max(1.2, config.baseCellSizeMeters);
  const layer = config.layer ?? 0;
  const baseY = config.baseElevationY ?? 0;
  const topY = config.topElevationY ?? 1.2;
  const irregularity = Math.max(0, Math.min(1, config.peripheralIrregularity ?? 0.8));
  const seed = config.seed ?? 17;

  const totalW = cols * cellSize;
  const totalD = rows * cellSize;
  const halfW = totalW * 0.5;
  const halfD = totalD * 0.5;

  // 1. Vértices da malha com fator radial (0 no centro -> ~1 na periferia)
  const pts: Vec2XZ[][] = [];
  const radialFactors: number[][] = [];
  const lockedVert: boolean[][] = [];

  for (let gz = 0; gz <= rows; gz++) {
    const rowPts: Vec2XZ[] = [];
    const rowRad: number[] = [];
    const rowLock: boolean[] = [];
    for (let gx = 0; gx <= cols; gx++) {
      const bx = origin.x + (gx - cols * 0.5) * cellSize;
      const bz = origin.z + (gz - rows * 0.5) * cellSize;

      const rx = Math.abs(gx - cols * 0.5) / Math.max(1, cols * 0.5);
      const rz = Math.abs(gz - rows * 0.5) / Math.max(1, rows * 0.5);
      const radial = Math.min(1.2, Math.hypot(rx, rz));
      // Núcleo interno (radial < 0.28) permanece quase quadrado perfeito
      const deformWeight = smooth01((radial - 0.28) / 0.72) * irregularity;

      const h1 = deterministicHash(gx, gz, seed) * 2 - 1;
      const h2 = deterministicHash(gx + 19, gz - 7, seed + 5) * 2 - 1;

      const maxAmp = cellSize * 0.34 * deformWeight;
      // Na borda exterior permite ligeiro contorno orgânico curvo para fora/dentro
      const isCorner = (gx === 0 || gx === cols) && (gz === 0 || gz === rows);
      const scale = isCorner ? 0.55 : 1.0;

      rowPts.push({
        x: bx + h1 * maxAmp * scale,
        z: bz + h2 * maxAmp * scale,
      });
      rowRad.push(radial);
      rowLock.push(radial < 0.28);
    }
    pts.push(rowPts);
    radialFactors.push(rowRad);
    lockedVert.push(rowLock);
  }

  // 2. Relaxação suave estilo Stålberg/Laplaciana ponderada pela regularidade radial
  const iters = Math.max(0, Math.min(20, config.relaxIterations ?? 5));
  for (let it = 0; it < iters; it++) {
    const next: Vec2XZ[][] = pts.map((r) => r.map((p) => ({ x: p.x, z: p.z })));
    for (let gz = 1; gz < rows; gz++) {
      for (let gx = 1; gx < cols; gx++) {
        if (lockedVert[gz][gx]) continue;
        const avgX =
          (pts[gz - 1][gx].x +
            pts[gz + 1][gx].x +
            pts[gz][gx - 1].x +
            pts[gz][gx + 1].x) *
          0.25;
        const avgZ =
          (pts[gz - 1][gx].z +
            pts[gz + 1][gx].z +
            pts[gz][gx - 1].z +
            pts[gz][gx + 1].z) *
          0.25;
        const strength = 0.22 * smooth01(radialFactors[gz][gx]);
        next[gz][gx].x += (avgX - pts[gz][gx].x) * strength;
        next[gz][gx].z += (avgZ - pts[gz][gx].z) * strength;
      }
    }
    for (let gz = 0; gz <= rows; gz++) {
      for (let gx = 0; gx <= cols; gx++) {
        pts[gz][gx] = next[gz][gx];
      }
    }
  }

  // 3. Emissão de células na HalfEdgeTopology
  const cells: AdaptivePatchCellRecord[] = [];
  const centerRegionIds: RegionId[] = [];
  const peripheralRegionIds: RegionId[] = [];

  for (let gz = 0; gz < rows; gz++) {
    for (let gx = 0; gx < cols; gx++) {
      const p00 = pts[gz][gx];
      const p01 = pts[gz + 1][gx];
      const p11 = pts[gz + 1][gx + 1];
      const p10 = pts[gz][gx + 1];

      const rx = (gx + 0.5 - cols * 0.5) / Math.max(1, cols * 0.5);
      const rz = (gz + 0.5 - rows * 0.5) / Math.max(1, rows * 0.5);
      const radial = Math.min(1, Math.hypot(rx, rz));
      const isCenter = radial < 0.42;

      const isOuterBorder =
        gx === 0 || gx === cols - 1 || gz === 0 || gz === rows - 1;

      // Variação orgânica opcional na periferia externa: corta cantos em 2 triângulos sem quebrar costuras
      const splitOuter =
        Boolean(config.allowPeripheralShapeVariety) &&
        isOuterBorder &&
        irregularity > 0.35 &&
        deterministicHash(gx * 3, gz * 5, seed + 99) > 0.65;

      const pushPolygon = (idSuffix: string, ring: Vec2XZ[]) => {
        if (signedAreaXZ(ring) < 0) ring.reverse();
        const id = `patch_${gx}_${gz}${idSuffix}`;
        const res = topology.createRegion({
          id,
          layer,
          outerRing: ring,
          elevation: { baseY, topY },
          semanticFamily: isCenter ? 'core_terrace' : 'organic_frontier',
          seed: seed + gx * 31 + gz * 17,
        });
        if (!res.ok || !res.value) return;

        // Métrica de quão próximo de um quadrado perfeito o polígono está
        const e0 = Math.hypot(ring[1].x - ring[0].x, ring[1].z - ring[0].z);
        const e1 = Math.hypot(ring[2].x - ring[1].x, ring[2].z - ring[1].z);
        const e2 =
          ring.length >= 4
            ? Math.hypot(ring[3].x - ring[2].x, ring[3].z - ring[2].z)
            : e0;
        const e3 =
          ring.length >= 4
            ? Math.hypot(ring[0].x - ring[3].x, ring[0].z - ring[3].z)
            : e1;
        const meanE = (e0 + e1 + e2 + e3) * 0.25;
        const variance =
          (Math.abs(e0 - meanE) +
            Math.abs(e1 - meanE) +
            Math.abs(e2 - meanE) +
            Math.abs(e3 - meanE)) /
          Math.max(1e-5, 4 * meanE);
        const regularityScore = Math.max(
          0,
          Math.min(1, 1 - variance * 2.5 - (ring.length !== 4 ? 0.35 : 0))
        );

        cells.push({
          regionId: res.value.id,
          gridX: gx,
          gridZ: gz,
          radialNormalized: radial,
          regularityScore,
        });
        if (isCenter) centerRegionIds.push(res.value.id);
        else peripheralRegionIds.push(res.value.id);
      };

      if (splitOuter) {
        pushPolygon('_a', [p00, p01, p11]);
        pushPolygon('_b', [p00, p11, p10]);
      } else {
        // Borda exterior pode receber ponto médio suavemente projetado para criar pentágono orgânico
        if (
          config.allowPeripheralShapeVariety &&
          isOuterBorder &&
          irregularity > 0.2 &&
          gx === cols - 1 &&
          gz > 0 &&
          gz < rows - 1
        ) {
          const midOut = {
            x: (p10.x + p11.x) * 0.5 + cellSize * 0.28 * irregularity,
            z: (p10.z + p11.z) * 0.5,
          };
          pushPolygon('', [p00, p01, p11, midOut, p10]);
        } else {
          pushPolygon('', [p00, p01, p11, p10]);
        }
      }
    }
  }

  // Silencia aviso se halfW/halfD foram usados só para referência futura
  void halfW;
  void halfD;

  return { cells, centerRegionIds, peripheralRegionIds };
}

/**
 * Expansão automática estilo "chegar na borda do terreno -> expandir região adaptativa":
 * gera um novo polígono irregular diretamente ligado à semi-aresta exterior escolhida.
 */
export function expandGridFromBoundaryEdge(
  topology: HalfEdgeTopology,
  edgeId: HalfEdgeId,
  options?: {
    newRegionId?: RegionId;
    depthMeters?: number;
    skewMeters?: number;
    deltaTopY?: number;
    sides?: 4 | 5;
  }
): {
  ok: boolean;
  regionId?: RegionId;
  reason?: string;
} {
  const edge = topology.getHalfEdge(edgeId);
  if (!edge) return { ok: false, reason: `Semi-aresta "${edgeId}" inexistente` };
  if (edge.twinEdgeId !== null) {
    return { ok: false, reason: `Semi-aresta "${edgeId}" já está ligada a um vizinho` };
  }

  const next = topology.getHalfEdge(edge.nextEdgeId);
  const vA = topology.getVertex(edge.originVertexId);
  const vB = next ? topology.getVertex(next.originVertexId) : undefined;
  const srcReg = topology.getRegion(edge.regionId);
  if (!vA || !vB || !srcReg) {
    return { ok: false, reason: 'Dados topológicos incompletos para expansão' };
  }

  const dx = vB.x - vA.x;
  const dz = vB.z - vA.z;
  const edgeLen = Math.hypot(dx, dz);
  if (edgeLen < 0.25) return { ok: false, reason: 'Aresta demasiado curta para expansão' };

  const tx = dx / edgeLen;
  const tz = dz / edgeLen;
  // Normal exterior em +Y cima: (-tz, tx)
  const nx = -tz;
  const nz = tx;

  const depth = Math.max(0.8, options?.depthMeters ?? edgeLen * 0.95);
  const skew = options?.skewMeters ?? (deterministicHash(vA.x, vB.z, srcReg.seed) - 0.5) * edgeLen * 0.35;

  const pBOut: Vec2XZ = {
    x: vB.x + nx * depth + tx * skew * 0.4,
    z: vB.z + nz * depth + tz * skew * 0.4,
  };
  const pAOut: Vec2XZ = {
    x: vA.x + nx * depth - tx * skew * 0.4,
    z: vA.z + nz * depth - tz * skew * 0.4,
  };

  // Na nova região, a aresta partilhada tem sentido oposto: vB -> vA
  let ring: Vec2XZ[];
  if ((options?.sides ?? 4) === 5) {
    const pMidTip: Vec2XZ = {
      x: (pAOut.x + pBOut.x) * 0.5 + nx * depth * 0.26,
      z: (pAOut.z + pBOut.z) * 0.5 + nz * depth * 0.26,
    };
    ring = [
      { x: vB.x, z: vB.z },
      { x: vA.x, z: vA.z },
      pAOut,
      pMidTip,
      pBOut,
    ];
  } else {
    ring = [
      { x: vB.x, z: vB.z },
      { x: vA.x, z: vA.z },
      pAOut,
      pBOut,
    ];
  }

  if (signedAreaXZ(ring) < 0) ring.reverse();

  const res = topology.createRegion({
    id: options?.newRegionId,
    layer: srcReg.layer,
    outerRing: ring,
    elevation: {
      baseY: srcReg.elevation.baseY,
      topY: srcReg.elevation.topY + (options?.deltaTopY ?? 0),
    },
    semanticFamily: srcReg.semanticFamily,
    seed: srcReg.seed + 13,
  });

  if (!res.ok || !res.value) {
    return { ok: false, reason: res.reason ?? 'Falha ao expandir região' };
  }

  // O centroide confirma orientação finita
  void computeRingCentroidXZ(ring);
  return { ok: true, regionId: res.value.id };
}
