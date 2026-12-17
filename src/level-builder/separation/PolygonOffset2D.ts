import {
  TOPOLOGY_TOLERANCE,
  distanceXZ,
  isFiniteVec2XZ,
  type Vec2XZ,
} from '../topology/SpatialTolerance';
import {
  classifySegmentIntersectionXZ,
  signedAreaXZ,
  validateSimpleRingXZ,
} from '../topology/GeometryPredicates2D';

export interface EdgeOffsetInput {
  /** Deslocamento para fora em metros (>= 0) ou para dentro (< 0). */
  offsetMeters: number;
}

/**
 * Calcula a normal unitária exterior de uma aresta `a -> b` no plano XZ (+Y para cima).
 *
 * Em CCW visto de +Y (`signedAreaXZ > 0`), o sólido fica à ESQUERDA e o exterior fica à DIREITA.
 * Em CW visto de +Y (`signedAreaXZ < 0`, furos), o sólido fica igualmente à ESQUERDA e o vazio
 * interior do furo (onde um beiral apontaria para fora do sólido) fica à DIREITA.
 * Logo `(-dz / len, dx / len)` é SEMPRE a normal exterior ao sólido!
 */
export function computeOutwardEdgeNormalXZ(a: Vec2XZ, b: Vec2XZ): Vec2XZ {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-12) return { x: 0, z: 0 };
  return { x: -dz / len, z: dx / len };
}

function intersectShiftedLinesXZ(
  p1: Vec2XZ,
  d1: Vec2XZ,
  p2: Vec2XZ,
  d2: Vec2XZ
): Vec2XZ | null {
  const denom = d1.z * d2.x - d1.x * d2.z;
  if (Math.abs(denom) < 1e-7) return null;
  const rx = p2.x - p1.x;
  const rz = p2.z - p1.z;
  const t = (rz * d2.x - rx * d2.z) / denom;
  const out = { x: p1.x + t * d1.x, z: p1.z + t * d1.z };
  return isFiniteVec2XZ(out) ? out : null;
}

/**
 * Aplica offset variável por aresta a um anel poligonal arbitrário (CCW exterior ou CW furo)
 * no plano XZ (+Y cima), com clamp de miter para evitar picos em cantos agudos.
 *
 * Valores positivos expandem para FORA do sólido; valores negativos retraem para DENTRO.
 * Quando dois lados consecutivos têm offsets diferentes (ex.: 0m numa aresta partilhada
 * e +0.35m numa aresta aberta), o canto resolve a interseção exata entre as duas retas
 * deslocadas, mantendo a aresta partilhada exatamente no seu plano lógico.
 */
export function offsetPolygonRingVariableXZ(
  ring: readonly Vec2XZ[],
  edgeOffsetsMeters: readonly number[],
  options?: { miterLimitMultiplier?: number }
): { ok: boolean; ring: Vec2XZ[]; reason?: string } {
  const n = ring.length;
  if (n < 3 || edgeOffsetsMeters.length !== n) {
    return {
      ok: false,
      ring: ring.map((p) => ({ x: p.x, z: p.z })),
      reason: 'Anel ou lista de offsets com tamanho inválido',
    };
  }

  const maxAbsOffset = edgeOffsetsMeters.reduce((acc, v) => Math.max(acc, Math.abs(v)), 0);
  if (maxAbsOffset < 1e-6) {
    return { ok: true, ring: ring.map((p) => ({ x: p.x, z: p.z })) };
  }

  const miterLimit = options?.miterLimitMultiplier ?? 2.6;
  const shiftedLines: Array<{ p: Vec2XZ; dir: Vec2XZ; nrm: Vec2XZ; offset: number }> = [];

  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const len = distanceXZ(a, b);
    if (len < TOPOLOGY_TOLERANCE.edgeMinLengthMeters) {
      return {
        ok: false,
        ring: ring.map((p) => ({ x: p.x, z: p.z })),
        reason: `Aresta ${i} demasiado curta para offset`,
      };
    }
    const dir = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    const nrm = { x: -dir.z, z: dir.x };
    const off = edgeOffsetsMeters[i];
    shiftedLines.push({
      p: { x: a.x + nrm.x * off, z: a.z + nrm.z * off },
      dir,
      nrm,
      offset: off,
    });
  }

  const out: Vec2XZ[] = [];
  for (let i = 0; i < n; i++) {
    const prevIdx = (i - 1 + n) % n;
    const L1 = shiftedLines[prevIdx];
    const L2 = shiftedLines[i];
    const cornerOrig = ring[i];

    // Se ambos os offsets são 0, mantém exatamente o vértice lógico original
    if (Math.abs(L1.offset) < 1e-7 && Math.abs(L2.offset) < 1e-7) {
      out.push({ x: cornerOrig.x, z: cornerOrig.z });
      continue;
    }

    const inter = intersectShiftedLinesXZ(L1.p, L1.dir, L2.p, L2.dir);
    const localMaxOff = Math.max(Math.abs(L1.offset), Math.abs(L2.offset), 1e-4);

    if (inter) {
      const distFromOrig = distanceXZ(inter, cornerOrig);
      if (distFromOrig <= localMaxOff * miterLimit) {
        out.push(inter);
      } else {
        // Chanfro / bevel controlado quando o canto é muito agudo
        const end1 = {
          x: cornerOrig.x + L1.nrm.x * L1.offset,
          z: cornerOrig.z + L1.nrm.z * L1.offset,
        };
        const start2 = {
          x: cornerOrig.x + L2.nrm.x * L2.offset,
          z: cornerOrig.z + L2.nrm.z * L2.offset,
        };
        if (distanceXZ(end1, start2) >= TOPOLOGY_TOLERANCE.edgeMinLengthMeters) {
          out.push(end1, start2);
        } else {
          out.push({ x: (end1.x + start2.x) * 0.5, z: (end1.z + start2.z) * 0.5 });
        }
      }
    } else {
      // Arestas colineares (ex.: fronteira subdividida): degrau suave se os offsets diferirem
      if (Math.abs(L1.offset - L2.offset) <= 1e-5) {
        out.push({
          x: cornerOrig.x + L2.nrm.x * L2.offset,
          z: cornerOrig.z + L2.nrm.z * L2.offset,
        });
      } else {
        const end1 = {
          x: cornerOrig.x + L1.nrm.x * L1.offset,
          z: cornerOrig.z + L1.nrm.z * L1.offset,
        };
        const start2 = {
          x: cornerOrig.x + L2.nrm.x * L2.offset,
          z: cornerOrig.z + L2.nrm.z * L2.offset,
        };
        out.push(end1, start2);
      }
    }
  }

  // Remove vértices colineares redundantes ou quase idênticos
  const cleaned: Vec2XZ[] = [];
  for (const p of out) {
    if (
      cleaned.length === 0 ||
      distanceXZ(cleaned[cleaned.length - 1], p) >= TOPOLOGY_TOLERANCE.edgeMinLengthMeters
    ) {
      cleaned.push(p);
    }
  }
  if (
    cleaned.length >= 2 &&
    distanceXZ(cleaned[0], cleaned[cleaned.length - 1]) < TOPOLOGY_TOLERANCE.edgeMinLengthMeters
  ) {
    cleaned.pop();
  }

  const origArea = signedAreaXZ(ring);
  const newArea = signedAreaXZ(cleaned);
  if (
    cleaned.length < 3 ||
    Math.sign(origArea) !== Math.sign(newArea) ||
    Math.abs(newArea) < TOPOLOGY_TOLERANCE.areaMinSqMeters
  ) {
    return {
      ok: false,
      ring: cleaned,
      reason: 'Offset colapsou ou inverteu o contorno poligonal',
    };
  }

  const simpleCheck = validateSimpleRingXZ(cleaned);
  if (!simpleCheck.valid) {
    return {
      ok: false,
      ring: cleaned,
      reason: `Offset gerou autointerseção: ${simpleCheck.reason}`,
    };
  }

  return { ok: true, ring: cleaned };
}

export function computeRingEdgesIntersection(
  ringA: readonly Vec2XZ[],
  ringB: readonly Vec2XZ[]
): boolean {
  for (let i = 0; i < ringA.length; i++) {
    const a1 = ringA[i];
    const a2 = ringA[(i + 1) % ringA.length];
    for (let j = 0; j < ringB.length; j++) {
      const b1 = ringB[j];
      const b2 = ringB[(j + 1) % ringB.length];
      const rel = classifySegmentIntersectionXZ(a1, a2, b1, b2);
      if (rel === 'proper_cross' || rel === 'collinear_overlap') {
        return true;
      }
    }
  }
  return false;
}
