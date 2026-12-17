import { pointDistanceToSegmentXZ } from '../topology/GeometryPredicates2D';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import type {
  BiomeMaterialId,
  FlowAxisInfluenceSample,
  NaturalFlowAxis,
} from './CompositionTypes';

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Avalia distância, progresso, direção do fluxo (de onde vem -> para onde vai),
 * margem esquerda/direita e sugestão de bioma marginal ao longo de um eixo natural
 * (rio / meandro, estrada principal, linha de costa ou crista montanhosa).
 */
export function evaluateFlowAxisInfluence(
  axis: NaturalFlowAxis,
  posXZ: Vec2XZ
): FlowAxisInfluenceSample | null {
  if (axis.pointsXZ.length < 2) return null;

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < axis.pointsXZ.length - 1; i++) {
    const l = Math.hypot(
      axis.pointsXZ[i + 1].x - axis.pointsXZ[i].x,
      axis.pointsXZ[i + 1].z - axis.pointsXZ[i].z
    );
    segLens.push(l);
    totalLen += l;
  }
  if (totalLen < 1e-6) return null;

  let bestDist = Infinity;
  let bestAlong = 0;
  let bestTangent: Vec2XZ = { x: 1, z: 0 };
  let bestSide = 1;

  let accum = 0;
  for (let i = 0; i < axis.pointsXZ.length - 1; i++) {
    const a = axis.pointsXZ[i];
    const b = axis.pointsXZ[i + 1];
    const len = segLens[i];
    if (len < 1e-6) continue;

    const proj = pointDistanceToSegmentXZ(posXZ, a, b);
    if (proj.distance < bestDist) {
      bestDist = proj.distance;
      bestAlong = (accum + proj.t * len) / totalLen;
      const tx = (b.x - a.x) / len;
      const tz = (b.z - a.z) / len;
      bestTangent = { x: tx, z: tz };
      // Em (+Y cima): lado direito do vetor (tx, tz) é (-tz, tx)
      const relX = posXZ.x - a.x;
      const relZ = posXZ.z - a.z;
      const sideDot = relX * -tz + relZ * tx;
      bestSide = sideDot >= 0 ? 1 : -1;
    }
    accum += len;
  }

  const halfWidth = Math.max(0.2, axis.widthMeters * 0.5);
  const bankOuter = halfWidth + Math.max(0, axis.bankTransitionWidthMeters);
  const inChannel = bestDist <= halfWidth;
  const inBankMargin = !inChannel && bestDist <= bankOuter;

  let carveOffsetY = 0;
  const depth = axis.carveDepthMeters ?? (axis.kind === 'river' ? 0.55 : 0);
  if (depth > 1e-5 && bestDist < bankOuter) {
    const t = 1 - smooth01((bestDist - halfWidth * 0.35) / Math.max(0.2, bankOuter - halfWidth * 0.35));
    carveOffsetY = -depth * t;
  }

  let suggestedBankBiome: BiomeMaterialId | null = null;
  if (axis.kind === 'river' || axis.kind === 'coastline') {
    if (inChannel) suggestedBankBiome = 'water';
    else if (inBankMargin) suggestedBankBiome = bestDist < halfWidth + axis.bankTransitionWidthMeters * 0.5 ? 'sand' : 'dirt';
  } else if (axis.kind === 'road') {
    if (inChannel) suggestedBankBiome = 'road';
    else if (inBankMargin) suggestedBankBiome = 'dirt';
  } else if (axis.kind === 'ridge') {
    if (inChannel || inBankMargin) suggestedBankBiome = 'rock';
  }

  return {
    axisId: axis.id,
    kind: axis.kind,
    distanceMeters: bestDist,
    alongNormalized: bestAlong,
    flowDirectionXZ: bestTangent,
    signedBankSide: bestSide,
    inChannel,
    inBankMargin,
    carveOffsetY,
    suggestedBankBiome,
  };
}

/**
 * Seleciona o eixo dominante sobre um ponto XZ dado um conjunto de eixos ativos.
 */
export function resolveDominantFlowAxis(
  axes: readonly NaturalFlowAxis[],
  posXZ: Vec2XZ
): FlowAxisInfluenceSample | null {
  let best: FlowAxisInfluenceSample | null = null;
  for (const ax of axes) {
    const sample = evaluateFlowAxisInfluence(ax, posXZ);
    if (!sample) continue;
    const reach = ax.widthMeters * 0.5 + ax.bankTransitionWidthMeters;
    if (sample.distanceMeters > reach) continue;
    if (!best || sample.distanceMeters < best.distanceMeters) {
      best = sample;
    }
  }
  return best;
}
