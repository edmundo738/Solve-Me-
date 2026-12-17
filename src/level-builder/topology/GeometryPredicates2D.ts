import type { AABB2D } from './HalfEdgeTypes';
import {
  TOPOLOGY_TOLERANCE,
  distanceXZ,
  isFiniteVec2XZ,
  pointsCoincideXZ,
  type Vec2XZ,
} from './SpatialTolerance';

/**
 * Área assinada no plano XZ usando convenção de mão direita (+Y para cima).
 *   - > 0: polígono CCW visto de +Y (contorno exterior válido)
 *   - < 0: polígono CW visto de +Y (furo / contorno interior válido)
 */
export function signedAreaXZ(ring: readonly Vec2XZ[]): number {
  const n = ring.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    sum += a.z * b.x - b.z * a.x;
  }
  return 0.5 * sum;
}

export function normalizeRingWinding(
  ring: readonly Vec2XZ[],
  target: 'ccw' | 'cw'
): Vec2XZ[] {
  const area = signedAreaXZ(ring);
  const copy = ring.map((p) => ({ x: p.x, z: p.z }));
  if ((target === 'ccw' && area < 0) || (target === 'cw' && area > 0)) {
    copy.reverse();
  }
  return copy;
}

export function computeRingAABB(ring: readonly Vec2XZ[]): AABB2D {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const p of ring) {
    if (p.x < minX) minX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.x > maxX) maxX = p.x;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, minZ, maxX, maxZ };
}

export function aabbsOverlap(a: AABB2D, b: AABB2D, margin = 0): boolean {
  return (
    a.minX <= b.maxX + margin &&
    a.maxX >= b.minX - margin &&
    a.minZ <= b.maxZ + margin &&
    a.maxZ >= b.minZ - margin
  );
}

/**
 * Produto vetorial 2D no referencial (+Y para cima): (b - a) × (c - a) = (b.z-a.z)*(c.x-a.x) - (b.x-a.x)*(c.z-a.z).
 * Positivo quando c está à ESQUERDA do segmento orientado a -> b.
 */
export function cross2DXZ(a: Vec2XZ, b: Vec2XZ, c: Vec2XZ): number {
  return (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
}

export function pointDistanceToSegmentXZ(
  p: Vec2XZ,
  a: Vec2XZ,
  b: Vec2XZ
): { distance: number; t: number; closest: Vec2XZ } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  let t = 0;
  if (lenSq > 0) {
    t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const cx = a.x + t * dx;
  const cz = a.z + t * dz;
  return {
    distance: Math.hypot(p.x - cx, p.z - cz),
    t,
    closest: { x: cx, z: cz },
  };
}

/**
 * Verifica se `p` está estritamente no INTERIOR do segmento aberto (a, b) — não nos extremos.
 */
export function isPointStrictlyOnSegmentXZ(
  p: Vec2XZ,
  a: Vec2XZ,
  b: Vec2XZ,
  tol: number = TOPOLOGY_TOLERANCE.collinearDistanceMeters
): { onSegment: boolean; t: number } {
  const len = distanceXZ(a, b);
  if (len < TOPOLOGY_TOLERANCE.edgeMinLengthMeters) {
    return { onSegment: false, t: 0 };
  }
  const { distance, t } = pointDistanceToSegmentXZ(p, a, b);
  if (distance > tol) return { onSegment: false, t };
  const distA = distanceXZ(p, a);
  const distB = distanceXZ(p, b);
  if (distA <= tol || distB <= tol) {
    return { onSegment: false, t };
  }
  return { onSegment: true, t };
}

export type SegmentRelation =
  | 'disjoint'
  | 'share_endpoint'
  | 'proper_cross'
  | 'endpoint_on_interior'
  | 'collinear_overlap'
  | 'same_segment';

/**
 * Classifica com precisão a interseção entre dois segmentos [a1,a2] e [b1,b2].
 */
export function classifySegmentIntersectionXZ(
  a1: Vec2XZ,
  a2: Vec2XZ,
  b1: Vec2XZ,
  b2: Vec2XZ,
  tol: number = TOPOLOGY_TOLERANCE.collinearDistanceMeters
): SegmentRelation {
  const boxA: AABB2D = {
    minX: Math.min(a1.x, a2.x),
    minZ: Math.min(a1.z, a2.z),
    maxX: Math.max(a1.x, a2.x),
    maxZ: Math.max(a1.z, a2.z),
  };
  const boxB: AABB2D = {
    minX: Math.min(b1.x, b2.x),
    minZ: Math.min(b1.z, b2.z),
    maxX: Math.max(b1.x, b2.x),
    maxZ: Math.max(b1.z, b2.z),
  };
  if (!aabbsOverlap(boxA, boxB, tol)) return 'disjoint';

  const sameDir = pointsCoincideXZ(a1, b1, tol) && pointsCoincideXZ(a2, b2, tol);
  const oppDir = pointsCoincideXZ(a1, b2, tol) && pointsCoincideXZ(a2, b1, tol);
  if (sameDir || oppDir) return 'same_segment';

  const a1OnB = isPointStrictlyOnSegmentXZ(a1, b1, b2, tol).onSegment;
  const a2OnB = isPointStrictlyOnSegmentXZ(a2, b1, b2, tol).onSegment;
  const b1OnA = isPointStrictlyOnSegmentXZ(b1, a1, a2, tol).onSegment;
  const b2OnA = isPointStrictlyOnSegmentXZ(b2, a1, a2, tol).onSegment;

  // Verifica colinearidade completa via distância às retas
  const lenA = distanceXZ(a1, a2);
  const lenB = distanceXZ(b1, b2);
  const d1 = lenA > 0 ? Math.abs(cross2DXZ(a1, a2, b1)) / lenA : 0;
  const d2 = lenA > 0 ? Math.abs(cross2DXZ(a1, a2, b2)) / lenA : 0;
  if (d1 <= tol && d2 <= tol && lenA > 0 && lenB > 0) {
    // Projeta na reta de A
    const ux = (a2.x - a1.x) / lenA;
    const uz = (a2.z - a1.z) / lenA;
    const p1 = (b1.x - a1.x) * ux + (b1.z - a1.z) * uz;
    const p2 = (b2.x - a1.x) * ux + (b2.z - a1.z) * uz;
    const minP = Math.min(p1, p2);
    const maxP = Math.max(p1, p2);
    const overlap = Math.min(lenA, maxP) - Math.max(0, minP);
    if (overlap > tol) return 'collinear_overlap';
    if (
      Math.abs(minP - lenA) <= tol ||
      Math.abs(maxP) <= tol
    ) {
      return 'share_endpoint';
    }
    return 'disjoint';
  }

  if (a1OnB || a2OnB || b1OnA || b2OnA) {
    return 'endpoint_on_interior';
  }

  const shareEnd =
    pointsCoincideXZ(a1, b1, tol) ||
    pointsCoincideXZ(a1, b2, tol) ||
    pointsCoincideXZ(a2, b1, tol) ||
    pointsCoincideXZ(a2, b2, tol);
  if (shareEnd) return 'share_endpoint';

  const c1 = cross2DXZ(a1, a2, b1);
  const c2 = cross2DXZ(a1, a2, b2);
  const c3 = cross2DXZ(b1, b2, a1);
  const c4 = cross2DXZ(b1, b2, a2);

  if (((c1 > 0 && c2 < 0) || (c1 < 0 && c2 > 0)) && ((c3 > 0 && c4 < 0) || (c3 < 0 && c4 > 0))) {
    return 'proper_cross';
  }

  return 'disjoint';
}

export interface RingValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Valida um único anel simples: finitude, >= 3 vértices, sem vértices duplicados,
 * comprimento mínimo de aresta, área mínima e ausência de autointerseção.
 */
export function validateSimpleRingXZ(ring: readonly Vec2XZ[]): RingValidationResult {
  if (ring.length < 3) {
    return { valid: false, reason: `Polígono precisa de pelo menos 3 vértices (recebeu ${ring.length})` };
  }
  for (let i = 0; i < ring.length; i++) {
    if (!isFiniteVec2XZ(ring[i])) {
      return { valid: false, reason: `Coordenada não-finita no vértice ${i}` };
    }
  }
  for (let i = 0; i < ring.length; i++) {
    for (let j = i + 1; j < ring.length; j++) {
      if (pointsCoincideXZ(ring[i], ring[j], TOPOLOGY_TOLERANCE.edgeMinLengthMeters)) {
        return {
          valid: false,
          reason: `Vértices ${i} e ${j} coincidentes ou demasiado próximos (< ${TOPOLOGY_TOLERANCE.edgeMinLengthMeters}m)`,
        };
      }
    }
  }
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a1 = ring[i];
    const a2 = ring[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      const b1 = ring[j];
      const b2 = ring[(j + 1) % n];
      const adjacent = (i + 1) % n === j || (j + 1) % n === i;
      const rel = classifySegmentIntersectionXZ(a1, a2, b1, b2);
      if (adjacent) {
        if (rel === 'collinear_overlap' || rel === 'same_segment' || rel === 'endpoint_on_interior') {
          return {
            valid: false,
            reason: `Arestas adjacentes ${i} e ${j} dobram-se colinearmente (área degenerada)`,
          };
        }
      } else if (rel !== 'disjoint') {
        return {
          valid: false,
          reason: `Autointerseção detetada entre as arestas ${i} e ${j} (${rel})`,
        };
      }
    }
  }

  const area = Math.abs(signedAreaXZ(ring));
  if (area < TOPOLOGY_TOLERANCE.areaMinSqMeters) {
    return {
      valid: false,
      reason: `Polígono com área nula ou degenerada (${area.toFixed(6)} m² < ${TOPOLOGY_TOLERANCE.areaMinSqMeters} m²)`,
    };
  }

  return { valid: true };
}

export type PointInRingStatus = 'outside' | 'on_vertex' | 'on_edge' | 'interior';

/**
 * Teste ponto-em-anel (ray casting robusto) que distingue explicitamente vértice, aresta e interior.
 */
export function classifyPointInRingXZ(
  p: Vec2XZ,
  ring: readonly Vec2XZ[],
  tol: number = TOPOLOGY_TOLERANCE.collinearDistanceMeters
): PointInRingStatus {
  const n = ring.length;
  if (n < 3) return 'outside';

  for (let i = 0; i < n; i++) {
    if (pointsCoincideXZ(p, ring[i], tol)) return 'on_vertex';
  }
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    if (pointDistanceToSegmentXZ(p, a, b).distance <= tol) {
      return 'on_edge';
    }
  }

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i].x;
    const zi = ring[i].z;
    const xj = ring[j].x;
    const zj = ring[j].z;
    const intersects =
      (zi > p.z) !== (zj > p.z) &&
      p.x < ((xj - xi) * (p.z - zi)) / (zj - zi) + xi;
    if (intersects) inside = !inside;
  }
  return inside ? 'interior' : 'outside';
}

/**
 * Verifica se `p` está contido numa região poligonal com furos, distinguindo borda vs interior.
 */
export function classifyPointInPolygonWithHolesXZ(
  p: Vec2XZ,
  outer: readonly Vec2XZ[],
  holes: readonly (readonly Vec2XZ[])[]
): 'outside' | 'interior' | 'boundary_edge' | 'boundary_vertex' {
  const outerStatus = classifyPointInRingXZ(p, outer);
  if (outerStatus === 'outside') return 'outside';
  if (outerStatus === 'on_vertex') return 'boundary_vertex';
  if (outerStatus === 'on_edge') return 'boundary_edge';

  for (const hole of holes) {
    const holeStatus = classifyPointInRingXZ(p, hole);
    if (holeStatus === 'interior') return 'outside';
    if (holeStatus === 'on_vertex') return 'boundary_vertex';
    if (holeStatus === 'on_edge') return 'boundary_edge';
  }
  return 'interior';
}

/**
 * Calcula a menor distância euclidiana no plano XZ entre duas regiões poligonais (considerando interiores e furos).
 */
export function distanceBetweenPolygonsXZ(
  outerA: readonly Vec2XZ[],
  holesA: readonly (readonly Vec2XZ[])[],
  outerB: readonly Vec2XZ[],
  holesB: readonly (readonly Vec2XZ[])[]
): number {
  const ringsA: readonly (readonly Vec2XZ[])[] = [outerA, ...holesA];
  const ringsB: readonly (readonly Vec2XZ[])[] = [outerB, ...holesB];

  // Verifica se algum ponto representativo de A está no interior de B ou vice-versa
  for (const r of ringsA) {
    for (const pt of r) {
      if (classifyPointInPolygonWithHolesXZ(pt, outerB, holesB) !== 'outside') {
        return 0;
      }
    }
  }
  for (const r of ringsB) {
    for (const pt of r) {
      if (classifyPointInPolygonWithHolesXZ(pt, outerA, holesA) !== 'outside') {
        return 0;
      }
    }
  }

  let minDist = Infinity;
  for (const rA of ringsA) {
    for (let i = 0; i < rA.length; i++) {
      const a1 = rA[i];
      const a2 = rA[(i + 1) % rA.length];
      for (const rB of ringsB) {
        for (let j = 0; j < rB.length; j++) {
          const b1 = rB[j];
          const b2 = rB[(j + 1) % rB.length];
          const rel = classifySegmentIntersectionXZ(a1, a2, b1, b2);
          if (rel !== 'disjoint') return 0;
          minDist = Math.min(
            minDist,
            pointDistanceToSegmentXZ(a1, b1, b2).distance,
            pointDistanceToSegmentXZ(a2, b1, b2).distance,
            pointDistanceToSegmentXZ(b1, a1, a2).distance,
            pointDistanceToSegmentXZ(b2, a1, a2).distance
          );
        }
      }
    }
  }
  return minDist;
}

/**
 * Calcula o centroide geométrico (área ponderada) de um anel simples.
 */
export function computeRingCentroidXZ(ring: readonly Vec2XZ[]): Vec2XZ {
  const area = signedAreaXZ(ring);
  if (Math.abs(area) < 1e-12) {
    const sx = ring.reduce((acc, p) => acc + p.x, 0);
    const sz = ring.reduce((acc, p) => acc + p.z, 0);
    return { x: sx / ring.length, z: sz / ring.length };
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const cross = a.z * b.x - b.z * a.x;
    cx += (a.x + b.x) * cross;
    cz += (a.z + b.z) * cross;
  }
  const factor = 1 / (6 * area);
  return { x: cx * factor, z: cz * factor };
}
