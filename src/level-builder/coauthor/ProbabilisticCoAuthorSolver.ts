import { resolveDominantFlowAxis } from '../composition/NaturalFlowAxes';
import type {
  BiomeMaterialId,
  NaturalFlowAxis,
  RegionCompositionNode,
} from '../composition/CompositionTypes';
import { computeRingCentroidXZ } from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { RegionId } from '../topology/HalfEdgeTypes';
import type {
  AuthorIntentAnchor,
  PreviewEditProposal,
  PreviewRegionDiff,
  RegionProbabilityReport,
  SoftmaxCandidateScore,
  TemperatureControlConfig,
} from './CoAuthorTypes';

export const DEFAULT_TEMPERATURE_CONFIG: TemperatureControlConfig = {
  authorNearTemperature: 0.18,
  frontierTemperature: 0.95,
  authorFalloffHops: 2,
  antiRepetitionPenalty: 1.15,
  seed: 1337,
};

const ALL_BIOMES: readonly BiomeMaterialId[] = [
  'grass',
  'dirt',
  'rock',
  'sand',
  'water',
  'road',
  'wood',
];

const BIOME_AFFINITY: Record<
  BiomeMaterialId,
  Partial<Record<BiomeMaterialId, number>>
> = {
  grass: { grass: 1.75, dirt: 1.85, rock: 1.1, road: 0.95, wood: 1.05, sand: 0.75, water: -1.8 },
  dirt: { dirt: 1.5, grass: 1.85, sand: 1.9, rock: 1.7, road: 1.75, wood: 1.2, water: 0.85 },
  rock: { rock: 1.8, dirt: 1.65, grass: 1.1, road: 1.15, sand: 0.55, wood: 0.9, water: 0.2 },
  sand: { sand: 1.65, water: 2.5, dirt: 1.85, grass: 0.85, rock: 0.55, road: 0.45, wood: 1.3 },
  water: { water: 2.4, sand: 2.4, rock: 0.4, dirt: 0.85, wood: 1.4, road: -0.2, grass: -1.8 },
  road: { road: 2.3, dirt: 1.8, rock: 1.25, grass: 1.0, wood: 1.65, sand: 0.4, water: -0.5 },
  wood: { wood: 1.9, road: 1.65, water: 1.4, sand: 1.25, dirt: 1.15, grass: 1.05, rock: 0.8 },
};

function townscaperPosFrac(x: number, y: number, z: number, seed: number): number {
  const v = Math.abs((x * 1.13 + y * 2.37 + z * 1.71 + seed * 0.013) * Math.PI * 17);
  return v - Math.floor(v);
}

/**
 * Calcula a distância topológica mínima (em saltos de aresta) de cada região até às âncoras do autor.
 */
export function computeAuthorHopDistances(
  topology: HalfEdgeTopology,
  anchors: ReadonlyArray<AuthorIntentAnchor>
): Map<RegionId, number> {
  const dist = new Map<RegionId, number>();
  const queue: RegionId[] = [];

  for (const a of anchors) {
    if (!topology.getRegion(a.regionId)) continue;
    if ((dist.get(a.regionId) ?? Infinity) > 0) {
      dist.set(a.regionId, 0);
      queue.push(a.regionId);
    }
  }

  let qi = 0;
  while (qi < queue.length) {
    const curr = queue[qi++];
    const d = dist.get(curr)!;
    for (const nb of topology.findEdgeNeighbors(curr)) {
      if (!dist.has(nb)) {
        dist.set(nb, d + 1);
        queue.push(nb);
      }
    }
  }

  return dist;
}

/**
 * Temperatura local T(r): baixa perto das peças manuais/bloqueadas do autor (obediência)
 * e mais alta nas áreas livres/periferia (variedade orgânica sem repetição).
 */
export function computeRegionTemperature(
  regionId: RegionId,
  hopDistances: ReadonlyMap<RegionId, number>,
  locked: boolean,
  config: TemperatureControlConfig = DEFAULT_TEMPERATURE_CONFIG
): number {
  if (locked) return 0.01;
  const d = hopDistances.get(regionId);
  if (d === undefined) return config.frontierTemperature;
  const falloff = Math.max(1, config.authorFalloffHops);
  const t = Math.min(1, d / falloff);
  return (
    config.authorNearTemperature +
    (config.frontierTemperature - config.authorNearTemperature) * t
  );
}

/**
 * Avalia candidatos com:
 *  - Nível 1: regras rígidas invioláveis (`hardAllowed`);
 *  - Nível 2: afinidade de vizinhança + eixos naturais + penalidade Markov anti-repetição;
 *  - Distribuição Softmax parametrizada por T(r) e cálculo exato de Entropia de Shannon H(r).
 */
export function evaluateRegionBiomeDistribution(
  topology: HalfEdgeTopology,
  nodes: ReadonlyMap<RegionId, RegionCompositionNode>,
  regionId: RegionId,
  hopDistances: ReadonlyMap<RegionId, number>,
  flowAxes: readonly NaturalFlowAxis[] = [],
  config: TemperatureControlConfig = DEFAULT_TEMPERATURE_CONFIG
): RegionProbabilityReport {
  const node = nodes.get(regionId);
  const reg = topology.getRegion(regionId);
  if (!node || !reg) {
    throw new Error(`Região "${regionId}" inexistente no grafo de composição`);
  }

  const centroid = computeRingCentroidXZ(topology.getRegionOuterRingXZ(regionId));
  const axisSample = resolveDominantFlowAxis(flowAxes, centroid);
  const neighbors = topology.findEdgeNeighbors(regionId);
  const temperature = computeRegionTemperature(
    regionId,
    hopDistances,
    node.locked,
    config
  );

  // Conta frequência na vizinhança de 1 e 2 saltos para penalidade anti-tiling
  const neighborFreq = new Map<BiomeMaterialId, number>();
  for (const nid of neighbors) {
    const nn = nodes.get(nid);
    if (nn) neighborFreq.set(nn.biome, (neighborFreq.get(nn.biome) ?? 0) + 1.0);
    for (const n2 of topology.findEdgeNeighbors(nid)) {
      if (n2 === regionId) continue;
      const n2Node = nodes.get(n2);
      if (n2Node) neighborFreq.set(n2Node.biome, (neighborFreq.get(n2Node.biome) ?? 0) + 0.35);
    }
  }

  const candidates: SoftmaxCandidateScore[] = [];
  let maxScore = -Infinity;

  for (const cand of ALL_BIOMES) {
    let hardAllowed = true;
    let blockedReason: string | undefined;

    if (node.locked && cand !== node.biome) {
      hardAllowed = false;
      blockedReason = 'Região bloqueada pelo autor (locked)';
    }

    // Regras rígidas ambientais (Nível 1)
    if (hardAllowed && axisSample?.kind === 'river' && axisSample.inChannel && cand === 'grass') {
      hardAllowed = false;
      blockedReason = 'Relva não nasce no leito ativo de um rio';
    }
    if (hardAllowed && node.undersideMode !== 'grounded_flat' && cand === 'water') {
      hardAllowed = false;
      blockedReason = 'Ilha suspensa sem bacia não pode transformar-se em lago aberto';
    }

    if (!hardAllowed) {
      candidates.push({
        biome: cand,
        rawScore: -Infinity,
        repetitionPenaltyApplied: 0,
        probability: 0,
        hardAllowed: false,
        blockedReason,
      });
      continue;
    }

    // Score base + fidelidade próxima do autor
    const hopD = hopDistances.get(regionId) ?? 99;
    const authorInertia = hopD <= 1 && cand === node.biome ? 0.95 : cand === node.biome ? 0.35 : 0;
    let rawScore = authorInertia;

    for (const nid of neighbors) {
      const nn = nodes.get(nid);
      if (!nn) continue;
      rawScore += BIOME_AFFINITY[cand][nn.biome] ?? 0;
      const dY = Math.abs(node.topY - nn.topY);
      if (dY > 1.0 && cand === 'rock') rawScore += 1.35;
      if (dY > 0.25 && dY <= 1.0 && cand === 'dirt') rawScore += 0.85;
      if (nn.biome === 'water' && cand === 'sand') rawScore += 2.2;
      if (nn.biome === 'water' && cand === 'grass') rawScore -= 1.5;
    }

    if (axisSample?.suggestedBankBiome === cand) {
      rawScore += 3.1;
    }

    // Penalidade anti-repetição (suave quando o eixo força rio/estrada)
    const axisForced = axisSample?.suggestedBankBiome === cand;
    const freq = neighborFreq.get(cand) ?? 0;
    const repetitionPenaltyApplied = axisForced
      ? 0
      : config.antiRepetitionPenalty * Math.max(0, freq - 1.2);
    rawScore -= repetitionPenaltyApplied;

    if (rawScore > maxScore) maxScore = rawScore;
    candidates.push({
      biome: cand,
      rawScore,
      repetitionPenaltyApplied,
      probability: 0,
      hardAllowed: true,
    });
  }

  // Fallback defensivo se todas fossem bloqueadas (não ocorre com node.biome permitido)
  const validCands = candidates.filter((c) => c.hardAllowed);
  let sumExp = 0;
  for (const c of validCands) {
    const scaled = (c.rawScore - maxScore) / Math.max(0.01, temperature);
    const ex = Math.exp(Math.max(-40, Math.min(40, scaled)));
    c.probability = ex;
    sumExp += ex;
  }

  let shannonEntropyBits = 0;
  for (const c of validCands) {
    c.probability = sumExp > 0 ? c.probability / sumExp : 1 / validCands.length;
    if (c.probability > 1e-12) {
      shannonEntropyBits -= c.probability * Math.log2(c.probability);
    }
  }

  // Seleção determinística ponderada por Softmax usando fração posicional (Townscaper-like)
  const u = townscaperPosFrac(centroid.x, reg.elevation.topY, centroid.z, config.seed);
  let accum = 0;
  let chosenBiome = node.biome;
  for (const c of validCands) {
    accum += c.probability;
    if (u <= accum + 1e-9) {
      chosenBiome = c.biome;
      break;
    }
  }

  return {
    regionId,
    temperature,
    shannonEntropyBits,
    chosenBiome,
    candidates,
  };
}

/**
 * Propõe uma adaptação probabilística localizada e **reversível** (*Ghost Diff Preview*):
 *  - Não muta `nodes` enquanto `proposal.apply()` não for invocado;
 *  - Usa Dupla Entropia: perturbação local ("cão nervoso") define QUEM acorda;
 *    Entropia de Shannon ordena QUAL região colapsa primeiro (menor incerteza primeiro, estilo Sudoku);
 *  - Protege estritamente peças `locked`, regiões calmas fora do raio e âncoras do autor.
 */
export function proposeReversibleLocalAdaptation(
  topology: HalfEdgeTopology,
  nodes: Map<RegionId, RegionCompositionNode>,
  seedRegionIds: readonly RegionId[],
  anchors: ReadonlyArray<AuthorIntentAnchor> = [],
  options?: {
    flowAxes?: readonly NaturalFlowAxis[];
    maxRadiusHops?: number;
    preserveSeedIntent?: boolean;
    temperatureConfig?: Partial<TemperatureControlConfig>;
  }
): PreviewEditProposal {
  const maxHops = Math.max(1, options?.maxRadiusHops ?? 2);
  const flowAxes = options?.flowAxes ?? [];
  const preserveSeed = options?.preserveSeedIntent ?? true;
  const config: TemperatureControlConfig = {
    ...DEFAULT_TEMPERATURE_CONFIG,
    ...options?.temperatureConfig,
  };

  // Clona nós de trabalho para simular o preview sem alterar o mapa vivo
  const shadowNodes = new Map<RegionId, RegionCompositionNode>();
  for (const [id, n] of nodes) {
    shadowNodes.set(id, { ...n });
  }

  const allAnchors: AuthorIntentAnchor[] = [
    ...anchors,
    ...seedRegionIds.map((rid) => ({
      regionId: rid,
      trustWeight: 1.0,
      locked: false,
    })),
  ];
  const authorHops = computeAuthorHopDistances(topology, allAnchors);

  // BFS de perturbação ("cão nervoso")
  const disturbanceHops = new Map<RegionId, number>();
  const queue: RegionId[] = [];
  for (const sid of seedRegionIds) {
    if (!shadowNodes.has(sid)) continue;
    disturbanceHops.set(sid, 0);
    queue.push(sid);
    shadowNodes.get(sid)!.localEntropy = 1.0;
  }

  let qi = 0;
  while (qi < queue.length) {
    const curr = queue[qi++];
    const d = disturbanceHops.get(curr)!;
    if (d >= maxHops) continue;
    for (const nid of topology.findEdgeNeighbors(curr)) {
      if (!shadowNodes.has(nid) || disturbanceHops.has(nid)) continue;
      const nd = d + 1;
      disturbanceHops.set(nid, nd);
      queue.push(nid);
      const nn = shadowNodes.get(nid)!;
      if (!nn.locked) {
        nn.localEntropy = Math.max(nn.localEntropy, Math.pow(0.6, nd));
      }
    }
  }

  const affectedNeighborhoodIds = Array.from(disturbanceHops.keys());
  const calmUntouchedCount = Math.max(0, nodes.size - affectedNeighborhoodIds.length);
  const preservedLockedIds = affectedNeighborhoodIds.filter(
    (id) => shadowNodes.get(id)?.locked
  );
  const seedSet = new Set(seedRegionIds);

  // Ordem Sudoku: dentro do subgrafo acordado, colapsa menor Entropia de Shannon primeiro
  const toResolve = new Set(
    affectedNeighborhoodIds.filter((id) => {
      const n = shadowNodes.get(id)!;
      if (n.locked) return false;
      if (preserveSeed && seedSet.has(id)) return false;
      return n.localEntropy > 0.05;
    })
  );

  const diffs: PreviewRegionDiff[] = [];

  while (toResolve.size > 0) {
    let bestReport: RegionProbabilityReport | null = null;
    for (const rid of toResolve) {
      const rep = evaluateRegionBiomeDistribution(
        topology,
        shadowNodes,
        rid,
        authorHops,
        flowAxes,
        config
      );
      if (!bestReport || rep.shannonEntropyBits < bestReport.shannonEntropyBits) {
        bestReport = rep;
      }
    }

    if (!bestReport) break;
    toResolve.delete(bestReport.regionId);

    const sNode = shadowNodes.get(bestReport.regionId)!;
    const origNode = nodes.get(bestReport.regionId)!;
    const peakDisturb = sNode.localEntropy;
    sNode.localEntropy = 0;

    if (bestReport.chosenBiome !== origNode.biome) {
      sNode.biome = bestReport.chosenBiome;
      sNode.canGrowVegetation = bestReport.chosenBiome === 'grass';
      diffs.push({
        regionId: bestReport.regionId,
        previousBiome: origNode.biome,
        proposedBiome: bestReport.chosenBiome,
        disturbanceEntropyPeak: peakDisturb,
        shannonEntropyBits: bestReport.shannonEntropyBits,
        temperature: bestReport.temperature,
        reason: `Adaptação Softmax (T=${bestReport.temperature.toFixed(
          2
        )}, H=${bestReport.shannonEntropyBits.toFixed(2)} bits) alinhada à vizinhança e ao autor`,
      });
    }
  }

  let applied = false;
  let rejected = false;

  return {
    proposalId: `preview_${seedRegionIds.join('_')}_${config.seed}`,
    seedRegionIds: [...seedRegionIds],
    diffs,
    affectedNeighborhoodIds,
    preservedLockedIds,
    calmUntouchedCount,
    apply: () => {
      if (applied || rejected) return;
      applied = true;
      for (const diff of diffs) {
        const target = nodes.get(diff.regionId);
        if (!target || target.locked) continue;
        target.biome = diff.proposedBiome;
        target.canGrowVegetation = diff.proposedBiome === 'grass';
        target.localEntropy = 0;
      }
      for (const id of affectedNeighborhoodIds) {
        const t = nodes.get(id);
        if (t) t.localEntropy = 0;
      }
    },
    reject: () => {
      rejected = true;
    },
  };
}
