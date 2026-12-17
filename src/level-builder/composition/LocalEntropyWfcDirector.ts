import { buildAdaptiveTerrain } from '../adaptive-terrain/AdaptiveTerrainBuilder';
import type { AdaptiveTerrainBuildResult } from '../adaptive-terrain/AdaptiveTerrainTypes';
import { createAdaptiveGroundFamilyPreset } from '../adaptive-terrain/TerrainSurfaceField';
import type { SeparatedComponentEvaluation } from '../separation/SpatialSeparationTypes';
import {
  classifyPointInPolygonWithHolesXZ,
  computeRingCentroidXZ,
  pointDistanceToSegmentXZ,
} from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { RegionId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import {
  buildLayeredIslandMesh,
  createDefaultStrataProfile,
} from './LayeredIslandMeshBuilder';
import { resolveDominantFlowAxis } from './NaturalFlowAxes';
import { buildAdaptiveTransitionsAndSupports } from './TransitionAndSupportBuilder';
import type {
  BiomeMaterialId,
  BuiltLayeredIslandResult,
  BuiltTransitionsBundle,
  EntropyPropagationResult,
  FaceInteractionSuggestion,
  FloatingIslandUndersideMode,
  NaturalFlowAxis,
  RegionCompositionNode,
} from './CompositionTypes';

function townscaperPosFrac(x: number, y: number, z: number): number {
  const v = Math.abs((x + y + z) * Math.PI * 17);
  return v - Math.floor(v);
}

/**
 * Regras de compatibilidade WFC entre pares de biomas vizinhos na malha irregular.
 * Penaliza cortes artificiais (ex.: água ao lado de madeira/relva sem margem) e favorece
 * transições naturais coerentes (relva <-> terra <-> areia <-> água, terra <-> rocha).
 */
const BIOME_TRANSITION_AFFINITY: Record<
  BiomeMaterialId,
  Partial<Record<BiomeMaterialId, number>>
> = {
  grass: { grass: 2.2, dirt: 1.9, rock: 1.1, road: 1.0, wood: 1.1, sand: 0.7, water: -1.6 },
  dirt: { dirt: 2.0, grass: 1.9, sand: 1.8, rock: 1.7, road: 1.7, wood: 1.2, water: 0.8 },
  rock: { rock: 2.4, dirt: 1.7, grass: 1.1, road: 1.2, sand: 0.6, wood: 0.9, water: 0.2 },
  sand: { sand: 2.2, water: 2.6, dirt: 1.8, grass: 0.8, rock: 0.6, road: 0.5, wood: 1.3 },
  water: { water: 2.8, sand: 2.5, rock: 0.4, dirt: 0.8, wood: 1.4, road: 0.1, grass: -1.5 },
  road: { road: 2.6, dirt: 1.8, rock: 1.3, grass: 1.0, wood: 1.6, sand: 0.4, water: -0.4 },
  wood: { wood: 2.0, road: 1.6, water: 1.4, sand: 1.3, dirt: 1.2, grass: 1.1, rock: 0.8 },
};

function hasGroundSupportBelow(
  topology: HalfEdgeTopology,
  regionId: RegionId,
  probeXZ: Vec2XZ,
  baseY: number
): boolean {
  for (const other of topology.getAllRegions()) {
    if (other.id === regionId || other.protectedVoid) continue;
    if (other.elevation.topY >= baseY - 0.1) continue;
    const outer = topology.getRegionOuterRingXZ(other.id);
    const holes = topology.getRegionHolesRingsXZ(other.id);
    if (classifyPointInPolygonWithHolesXZ(probeXZ, outer, holes) !== 'outside') {
      return true;
    }
  }
  return false;
}

/**
 * Inicializa o grafo de composição adaptativa a partir da `HalfEdgeTopology` e dos eixos naturais,
 * deixando todas as regiões em equilíbrio estável (`localEntropy = 0`).
 */
export function createCompositionGraph(
  topology: HalfEdgeTopology,
  flowAxes: readonly NaturalFlowAxis[] = [],
  overrides?: Partial<
    Record<
      RegionId,
      Partial<Pick<RegionCompositionNode, 'biome' | 'undersideMode' | 'locked'>>
    >
  >
): Map<RegionId, RegionCompositionNode> {
  const nodes = new Map<RegionId, RegionCompositionNode>();

  for (const reg of topology.getAllRegions()) {
    if (reg.protectedVoid) continue;
    const outer = topology.getRegionOuterRingXZ(reg.id);
    const centroid = computeRingCentroidXZ(outer);
    const axisSample = resolveDominantFlowAxis(flowAxes, centroid);
    const ov = overrides?.[reg.id];

    const supportedBelow = hasGroundSupportBelow(
      topology,
      reg.id,
      centroid,
      reg.elevation.baseY
    );
    const isElevated = reg.layer > 0 || reg.elevation.baseY > 0.35;

    let biome: BiomeMaterialId = ov?.biome ?? 'grass';
    if (!ov?.biome) {
      if (axisSample?.suggestedBankBiome) {
        biome = axisSample.suggestedBankBiome;
      } else if (reg.semanticFamily.includes('rock')) {
        biome = 'rock';
      } else if (reg.semanticFamily.includes('dirt')) {
        biome = 'dirt';
      } else if (reg.semanticFamily.includes('road')) {
        biome = 'road';
      } else if (reg.semanticFamily.includes('wood')) {
        biome = 'wood';
      } else if (reg.elevation.topY >= 2.3) {
        biome = 'rock';
      }
    }

    const undersideMode: FloatingIslandUndersideMode =
      ov?.undersideMode ??
      (isElevated && !supportedBelow && biome !== 'road' && biome !== 'wood'
        ? 'faceted_excavated'
        : 'grounded_flat');

    const topY =
      reg.elevation.topY + (axisSample ? axisSample.carveOffsetY : 0);

    nodes.set(reg.id, {
      regionId: reg.id,
      biome,
      layer: reg.layer,
      localEntropy: 0,
      locked: ov?.locked ?? reg.locked,
      baseY: reg.elevation.baseY,
      topY,
      dominantAxisId: axisSample?.axisId ?? null,
      flowTangentXZ: axisSample?.flowDirectionXZ ?? null,
      undersideMode,
      canGrowVegetation:
        biome === 'grass' && Math.abs(axisSample?.carveOffsetY ?? 0) < 0.1,
      hasStructuralSupportBelow: supportedBelow,
    });
  }

  return nodes;
}

/**
 * Sistema de Entropia Local + WFC Adaptativo sobre grafo irregular ("cão nervoso"):
 *  - Apenas as regiões perturbadas pela edição e a sua vizinhança local (`maxRadiusHops`)
 *    acordam com entropia elevada;
 *  - Regiões distantes em equilíbrio mantêm-se estritamente intocadas (`calmUntouchedCount`);
 *  - Regiões `locked` nunca são alteradas;
 *  - Cada região perturbada resolve candidatos WFC compatíveis com vizinhos + eixos naturais +
 *    desempate determinístico `frac(posição)` até regressar a entropia ~0.
 */
export function applyLocalEditAndPropagateEntropy(
  topology: HalfEdgeTopology,
  nodes: Map<RegionId, RegionCompositionNode>,
  seedRegionIds: readonly RegionId[],
  options?: {
    flowAxes?: readonly NaturalFlowAxis[];
    maxRadiusHops?: number;
    maxIterations?: number;
    preserveSeedIntent?: boolean;
  }
): EntropyPropagationResult {
  const maxHops = Math.max(1, options?.maxRadiusHops ?? 2);
  const maxIterations = Math.max(4, options?.maxIterations ?? 48);
  const flowAxes = options?.flowAxes ?? [];
  const preserveSeed = options?.preserveSeedIntent ?? true;

  // 1. BFS local a partir das sementes para distribuir entropia apenas na região afetada
  const hopMap = new Map<RegionId, number>();
  const queue: RegionId[] = [];
  for (const sid of seedRegionIds) {
    if (!nodes.has(sid)) continue;
    hopMap.set(sid, 0);
    queue.push(sid);
    const n = nodes.get(sid)!;
    n.localEntropy = 1.0;
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const dist = hopMap.get(curr)!;
    if (dist >= maxHops) continue;

    const neighbors = topology.findEdgeNeighbors(curr);
    for (const nid of neighbors) {
      if (!nodes.has(nid) || hopMap.has(nid)) continue;
      const nextDist = dist + 1;
      hopMap.set(nid, nextDist);
      queue.push(nid);
      const nNode = nodes.get(nid)!;
      if (!nNode.locked) {
        nNode.localEntropy = Math.max(
          nNode.localEntropy,
          Math.pow(0.58, nextDist)
        );
      }
    }
  }

  const visitedRegionIds = Array.from(hopMap.keys());
  const calmUntouchedCount = Math.max(0, nodes.size - visitedRegionIds.length);
  const preservedLockedIds: RegionId[] = [];
  const modifiedSet = new Set<RegionId>();
  const seedSet = new Set(seedRegionIds);

  for (const id of visitedRegionIds) {
    if (nodes.get(id)?.locked) preservedLockedIds.push(id);
  }

  const candidatePool: BiomeMaterialId[] = [
    'grass',
    'dirt',
    'rock',
    'sand',
    'water',
    'road',
    'wood',
  ];

  // 2. Colapso iterativo por menor domínio/entropia dentro do subgrafo perturbado
  let iters = 0;
  while (iters < maxIterations) {
    iters++;

    const activeIds = visitedRegionIds.filter((id) => {
      const node = nodes.get(id)!;
      if (node.locked) return false;
      if (preserveSeed && seedSet.has(id)) return false;
      return node.localEntropy > 0.08;
    });

    if (activeIds.length === 0) break;

    // Escolhe região com maior urgência/entropia ou menor número de candidatos fortes
    activeIds.sort(
      (a, b) => nodes.get(b)!.localEntropy - nodes.get(a)!.localEntropy
    );
    const targetId = activeIds[0];
    const target = nodes.get(targetId)!;
    const reg = topology.getRegion(targetId)!;
    const centroid = computeRingCentroidXZ(topology.getRegionOuterRingXZ(targetId));
    const axisSample = resolveDominantFlowAxis(flowAxes, centroid);
    const neighbors = topology.findEdgeNeighbors(targetId);

    let bestBiome: BiomeMaterialId = target.biome;
    let bestScore = -Infinity;

    for (const cand of candidatePool) {
      let score = cand === target.biome ? 0.55 : 0; // Inércia moderada para não fugir da intenção do designer

      // Compatibilidade WFC com todos os vizinhos ligados por aresta
      for (const nid of neighbors) {
        const nNode = nodes.get(nid);
        if (!nNode) continue;
        const aff = BIOME_TRANSITION_AFFINITY[cand][nNode.biome] ?? 0;
        const dY = Math.abs(target.topY - nNode.topY);
        score += aff;

        // Regras geométricas / físicas adaptativas
        if (dY > 1.1 && cand === 'rock') score += 1.25;
        if (dY > 0.2 && dY <= 1.1 && cand === 'dirt') score += 0.9;
        if (nNode.biome === 'water' && cand === 'sand') score += 2.2;
        if (nNode.biome === 'water' && cand === 'dirt') score += 1.2;
        if (nNode.biome === 'water' && cand === 'grass') score -= 1.8;
      }

      // Influência explícita de eixo natural (rios / estradas / cristas)
      if (axisSample?.suggestedBankBiome === cand) {
        score += 3.2;
      }

      // Desempate determinístico estilo Townscaper
      score += townscaperPosFrac(centroid.x, reg.elevation.topY, centroid.z) * 0.08;

      if (score > bestScore) {
        bestScore = score;
        bestBiome = cand;
      }
    }

    if (bestBiome !== target.biome) {
      target.biome = bestBiome;
      target.canGrowVegetation = bestBiome === 'grass';
      modifiedSet.add(targetId);
      // Acorda suavemente vizinhos imediatos dentro da vizinhança permitida caso tenham mudado de contexto
      for (const nid of neighbors) {
        if (!hopMap.has(nid)) continue;
        const nn = nodes.get(nid)!;
        if (!nn.locked && !(preserveSeed && seedSet.has(nid))) {
          nn.localEntropy = Math.max(nn.localEntropy, 0.28);
        }
      }
    }

    // A região avaliada assenta para equilíbrio
    target.localEntropy = 0;
  }

  for (const sid of seedRegionIds) {
    const sn = nodes.get(sid);
    if (sn) sn.localEntropy = 0;
  }

  const residualMaxEntropy = visitedRegionIds.reduce(
    (m, id) => Math.max(m, nodes.get(id)?.localEntropy ?? 0),
    0
  );

  return {
    seedRegionIds: [...seedRegionIds],
    visitedRegionIds,
    modifiedRegionIds: Array.from(modifiedSet),
    preservedLockedIds,
    calmUntouchedCount,
    maxIterationsUsed: iters,
    residualMaxEntropy,
  };
}

/**
 * Face inteligente estilo Townscaper: dada uma posição de toque numa região,
 * identifica a face/borda visada e sugere a ação construtiva mais coerente.
 */
export function suggestFaceAction(
  topology: HalfEdgeTopology,
  nodes: ReadonlyMap<RegionId, RegionCompositionNode>,
  regionId: RegionId,
  hitPosXZ: Vec2XZ
): FaceInteractionSuggestion | null {
  const edges = topology.getRegionOuterEdges(regionId);
  const node = nodes.get(regionId);
  if (edges.length === 0 || !node) return null;

  let bestEdge = edges[0];
  let bestDist = Infinity;
  let bestOutward: Vec2XZ = { x: 0, z: 1 };

  for (const e of edges) {
    const next = topology.getHalfEdge(e.nextEdgeId);
    const vA = topology.getVertex(e.originVertexId);
    const vB = next ? topology.getVertex(next.originVertexId) : undefined;
    if (!vA || !vB) continue;

    const proj = pointDistanceToSegmentXZ(hitPosXZ, vA, vB);
    if (proj.distance < bestDist) {
      bestDist = proj.distance;
      bestEdge = e;
      const dx = vB.x - vA.x;
      const dz = vB.z - vA.z;
      const len = Math.hypot(dx, dz) || 1;
      bestOutward = { x: -dz / len, z: dx / len };
    }
  }

  if (bestEdge.twinEdgeId) {
    const twin = topology.getHalfEdge(bestEdge.twinEdgeId);
    const nNode = twin ? nodes.get(twin.regionId) : undefined;
    const dY = nNode ? Math.abs(node.topY - nNode.topY) : 0;
    if (dY > 0.12) {
      return {
        regionId,
        targetEdgeId: bestEdge.id,
        hitPosXZ,
        outwardNormalXZ: bestOutward,
        suggestedAction: 'smooth_step_ramp',
        recommendedBiome: 'dirt',
        reason: `Aresta partilhada com desnível de ${dY.toFixed(2)}m: rampa ou talude suave recomendado`,
      };
    }
  }

  // Verifica se há outra região desligada mesmo à frente (para ponte inteligente)
  const nearby = topology.queryNearbyRegions(regionId, 3.6);
  const disconnectedFront = nearby.find(
    (m) => m.relation === 'nearby_disconnected' && m.distanceMeters <= 3.6
  );
  if (disconnectedFront) {
    return {
      regionId,
      targetEdgeId: bestEdge.id,
      hitPosXZ,
      outwardNormalXZ: bestOutward,
      suggestedAction: 'bridge_to_neighbor',
      recommendedBiome: node.biome === 'road' ? 'road' : 'wood',
      reason: `Região vizinha desligada "${disconnectedFront.regionId}" a ${disconnectedFront.distanceMeters.toFixed(2)}m: ponte/ligação adaptativa recomendada`,
    };
  }

  if (node.undersideMode !== 'grounded_flat' || node.layer > 0) {
    return {
      regionId,
      targetEdgeId: bestEdge.id,
      hitPosXZ,
      outwardNormalXZ: bestOutward,
      suggestedAction: 'carve_floating_drop',
      recommendedBiome: node.biome,
      reason: 'Borda suspensa livre: pode expandir plataforma flutuante com camadas escavadas',
    };
  }

  return {
    regionId,
    targetEdgeId: bestEdge.id,
    hitPosXZ,
    outwardNormalXZ: bestOutward,
    suggestedAction: 'expand_irregular_patch',
    recommendedBiome: node.biome === 'water' ? 'sand' : node.biome,
    reason: 'Fronteira aberta de terreno: expandir nova célula adaptativa na direção da face',
  };
}

export interface ComposedAdaptiveWorldResult {
  terrains: AdaptiveTerrainBuildResult[];
  floatingIslands: BuiltLayeredIslandResult[];
  transitions: BuiltTransitionsBundle;
  dispose: () => void;
}

/**
 * Monta um nível/cena completa da Etapa 4 integrando:
 *  - Terrenos adaptativos da Etapa 3 nas regiões assentes (`grounded_flat`);
 *  - Ilhas/blocos em camadas com ponta inferior escavada nas regiões suspensas (`faceted_excavated` / `tapered_wedge`);
 *  - Transições suaves entre biomas/alturas/larguras + pilares automáticos da Etapa 4.
 */
export function composeAdaptiveWorld(
  topology: HalfEdgeTopology,
  nodes: ReadonlyMap<RegionId, RegionCompositionNode>
): ComposedAdaptiveWorldResult {
  const terrains: AdaptiveTerrainBuildResult[] = [];
  const floatingIslands: BuiltLayeredIslandResult[] = [];
  const evals: SeparatedComponentEvaluation[] = [];

  for (const reg of topology.getAllRegions()) {
    if (reg.protectedVoid) continue;
    const node = nodes.get(reg.id);
    if (!node) continue;

    if (node.undersideMode !== 'grounded_flat') {
      floatingIslands.push(
        buildLayeredIslandMesh(
          topology,
          reg.id,
          createDefaultStrataProfile(node.biome, node.undersideMode)
        )
      );
      continue;
    }

    const familyId =
      node.biome === 'rock'
        ? 'rocky_highland'
        : node.biome === 'dirt' || node.biome === 'sand'
          ? 'dirt_mound'
          : 'meadow_terrace';

    const preset = createAdaptiveGroundFamilyPreset(familyId, {
      reliefMode: node.biome === 'water' || node.biome === 'road' ? 'flat_undulating' : 'flat_undulating',
      interiorWaveAmplitudeMeters: node.biome === 'water' || node.biome === 'road' ? 0 : 0.045,
      openEdgeOverhangMeters: node.biome === 'water' ? 0.04 : 0.22,
    });

    const built = buildAdaptiveTerrain(
      topology,
      { regionId: reg.id, preset, seed: reg.seed },
      evals
    );
    terrains.push(built);
    evals.push(built.separation);
  }

  const transitions = buildAdaptiveTransitionsAndSupports(topology, nodes);

  return {
    terrains,
    floatingIslands,
    transitions,
    dispose: () => {
      terrains.forEach((t) => t.dispose());
      floatingIslands.forEach((f) => f.dispose());
      transitions.dispose();
    },
  };
}
