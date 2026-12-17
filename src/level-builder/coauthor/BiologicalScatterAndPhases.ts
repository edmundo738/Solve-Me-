import { buildAdaptiveTerrain } from '../adaptive-terrain/AdaptiveTerrainBuilder';
import type { AdaptiveTerrainBuildResult } from '../adaptive-terrain/AdaptiveTerrainTypes';
import { createAdaptiveGroundFamilyPreset } from '../adaptive-terrain/TerrainSurfaceField';
import type {
  BuiltLayeredIslandResult,
  NaturalFlowAxis,
  RegionCompositionNode,
} from '../composition/CompositionTypes';
import {
  buildLayeredIslandMesh,
  createDefaultStrataProfile,
} from '../composition/LayeredIslandMeshBuilder';
import { createCompositionGraph } from '../composition/LocalEntropyWfcDirector';
import { resolveDominantFlowAxis } from '../composition/NaturalFlowAxes';
import { buildAdaptiveTransitionsAndSupports } from '../composition/TransitionAndSupportBuilder';
import type { SeparatedComponentEvaluation } from '../separation/SpatialSeparationTypes';
import {
  computeRingAABB,
  computeRingCentroidXZ,
} from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { RegionId } from '../topology/HalfEdgeTypes';
import type {
  AuthorIntentAnchor,
  BiologicalFeatureKind,
  BiologicalFeaturePlacement,
  CausalPhaseId,
  CausalPipelineReport,
  CausalWorldBuildOutput,
  TemperatureControlConfig,
} from './CoAuthorTypes';
import {
  DEFAULT_TEMPERATURE_CONFIG,
  computeAuthorHopDistances,
  evaluateRegionBiomeDistribution,
} from './ProbabilisticCoAuthorSolver';

function detHash(seed: number, a: number, b: number, c: number): number {
  let h = (seed ^ (Math.round(a * 100) * 374761393) ^ (Math.round(b * 100) * 668265263) ^ (c * 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

const LATERAL_MIN_RADIUS_METERS: Record<BiologicalFeatureKind, number> = {
  tree_mature: 2.1,
  tree_sapling: 1.35,
  rock_outcrop: 1.15,
  reed_tuft: 0.55,
  grass_cluster: 0.65,
};

/**
 * Fase 4 (Cobertura Biológica com Inibição Lateral / Blue Noise):
 *  - Regras Nível 1: só nasce em solo lógico seguro (`insideLogical === true`, `normal.y >= 0.87`),
 *    nunca sobre água, estradas, pontes ou vazios protegidos.
 *  - Regras Nível 2: densidade e maturidade dependem da proximidade a rios, bioma e centro vs periferia.
 *  - Nível 3: inibição lateral (Blue Noise) impede aglomerados artificiais e repetições geométricas.
 */
export function generateBiologicalSurfaceDetails(
  topology: HalfEdgeTopology,
  terrains: ReadonlyMap<RegionId, AdaptiveTerrainBuildResult>,
  nodes: ReadonlyMap<RegionId, RegionCompositionNode>,
  flowAxes: readonly NaturalFlowAxis[] = [],
  options?: { seed?: number; maxCandidatesPerRegion?: number }
): BiologicalFeaturePlacement[] {
  const seed = options?.seed ?? 701;
  const maxCands = options?.maxCandidatesPerRegion ?? 18;
  const placed: BiologicalFeaturePlacement[] = [];

  for (const reg of topology.getAllRegions()) {
    if (reg.protectedVoid) continue;
    const node = nodes.get(reg.id);
    const terrain = terrains.get(reg.id);
    if (!node || !terrain) continue;

    // Nível 1 rígido: estradas, pontes, água e regiões sem capacidade biológica não germinam
    if (node.biome === 'water' || node.biome === 'road' || node.biome === 'wood') {
      continue;
    }

    const outer = topology.getRegionOuterRingXZ(reg.id);
    const aabb = computeRingAABB(outer);
    const centroid = computeRingCentroidXZ(outer);
    const area = Math.max(0.5, terrain.separation.logical.areaSqMeters);

    // Maturidade biológica maior em regiões centrais estáveis; fronteiras recém-expandidas têm rebentos mais jovens
    const distOrigin = Math.hypot(centroid.x, centroid.z);
    const ageMaturity = Math.max(0.25, Math.min(1.0, 1.0 - distOrigin / 28.0));

    const spanX = Math.max(0.5, aabb.maxX - aabb.minX);
    const spanZ = Math.max(0.5, aabb.maxZ - aabb.minZ);
    const candidateBudget = Math.min(maxCands, Math.max(5, Math.round(area * 1.4)));

    for (let k = 0; k < candidateBudget; k++) {
      const rx = detHash(seed, reg.seed, k, 11);
      const rz = detHash(seed, reg.seed, k, 29);
      const rType = detHash(seed, reg.seed, k, 47);
      const rRot = detHash(seed, reg.seed, k, 61) * Math.PI * 2;

      const x = aabb.minX + rx * spanX;
      const z = aabb.minZ + rz * spanZ;

      const sample = terrain.sampleSurfaceAtXZ(x, z);
      if (!sample || !sample.insideLogical) continue;
      if (sample.normal.y < 0.87) continue; // Nível 1: encostas muito íngremes não sustentam árvores/tufos

      const ax = resolveDominantFlowAxis(flowAxes, { x, z });
      if (ax?.kind === 'road' && ax.inChannel) continue;

      let kind: BiologicalFeatureKind;
      if (node.biome === 'rock') {
        kind = 'rock_outcrop';
      } else if (node.biome === 'sand' || (ax?.kind === 'river' && ax.inBankMargin)) {
        if (rType > 0.65) continue;
        kind = 'reed_tuft';
      } else if (node.biome === 'dirt') {
        kind = rType < 0.55 ? 'grass_cluster' : 'rock_outcrop';
      } else {
        // Relva: mistura orgânica condicionada pela maturidade e proximidade a estradas
        if (rType < 0.24 * ageMaturity && node.canGrowVegetation) {
          kind = ageMaturity > 0.55 ? 'tree_mature' : 'tree_sapling';
        } else if (rType < 0.36 && node.canGrowVegetation) {
          kind = 'tree_sapling';
        } else {
          kind = 'grass_cluster';
        }
      }

      // Nível 3: Inibição Lateral (Blue Noise)
      const minRad = LATERAL_MIN_RADIUS_METERS[kind];
      let tooClose = false;
      for (const existing of placed) {
        const d = Math.hypot(existing.position.x - x, existing.position.z - z);
        const reqSpacing =
          existing.kind === kind
            ? minRad
            : kind.startsWith('tree') && existing.kind.startsWith('tree')
              ? 1.5
              : 0.4;
        if (d < reqSpacing) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      placed.push({
        id: `bio_${reg.id}_${k}`,
        regionId: reg.id,
        kind,
        position: { x, y: sample.heightMeters, z },
        rotationYRad: rRot,
        scale:
          kind === 'tree_mature'
            ? 0.95 + rType * 0.45
            : kind === 'tree_sapling'
              ? 0.55 + rType * 0.25
              : 0.7 + rType * 0.4,
        ageMaturity,
        distanceToNearestSameMeters: Infinity,
      });
    }
  }

  // Pós-cálculo da distância mínima real ao vizinho do mesmo tipo
  for (let i = 0; i < placed.length; i++) {
    let best = Infinity;
    for (let j = 0; j < placed.length; j++) {
      if (i === j || placed[i].kind !== placed[j].kind) continue;
      const d = Math.hypot(
        placed[i].position.x - placed[j].position.x,
        placed[i].position.z - placed[j].position.z
      );
      if (d < best) best = d;
    }
    placed[i].distanceToNearestSameMeters = best;
  }

  return placed;
}

/**
 * Pipeline Causal em 4 Fases ("Receita do Bolo / Construção da Casa"):
 *  - Fase 1: Fundação, eixos de fluxo e âncoras do autor (`phase1_foundation_axes`)
 *  - Fase 2: Colapso probabilístico Softmax + infraestrutura de pilares e rampas (`phase2_infrastructure_supports`)
 *  - Fase 3: Malhas adaptativas, ilhas em camadas e costuras (`phase3_envelope_transitions`)
 *  - Fase 4: Crescimento biológico com inibição lateral sobre faces estabilizadas (`phase4_biological_surface`)
 */
export function executeCausal4PhaseWorldBuild(
  topology: HalfEdgeTopology,
  anchors: ReadonlyArray<AuthorIntentAnchor> = [],
  flowAxes: readonly NaturalFlowAxis[] = [],
  temperatureConfig: Partial<TemperatureControlConfig> = {}
): CausalWorldBuildOutput {
  const t0 = performance.now();
  const cfg: TemperatureControlConfig = {
    ...DEFAULT_TEMPERATURE_CONFIG,
    ...temperatureConfig,
  };
  const phaseOrder: CausalPhaseId[] = [];

  // ── FASE 1: Fundação, Eixos e Intenção do Autor ──
  phaseOrder.push('phase1_foundation_axes');
  const overrides: Record<
    RegionId,
    Partial<Pick<RegionCompositionNode, 'biome' | 'locked'>>
  > = {};
  for (const a of anchors) {
    overrides[a.regionId] = {
      ...(a.preferredBiome ? { biome: a.preferredBiome } : {}),
      locked: a.locked,
    };
  }
  const nodes = createCompositionGraph(topology, flowAxes, overrides);
  const hopDistances = computeAuthorHopDistances(topology, anchors);

  // ── FASE 2: Probabilidade Softmax + Infraestrutura Estrutural ──
  phaseOrder.push('phase2_infrastructure_supports');
  let entropySum = 0;
  let entropyCount = 0;

  // Ordena por menor distância a eixos/âncoras para coerência estrutural antes de preencher zonas livres
  const candidateRegionIds = Array.from(nodes.keys()).sort(
    (a, b) => (hopDistances.get(a) ?? 99) - (hopDistances.get(b) ?? 99)
  );
  const anchorSet = new Set(anchors.filter((a) => a.locked || a.trustWeight >= 0.95).map((a) => a.regionId));

  for (const rid of candidateRegionIds) {
    const node = nodes.get(rid)!;
    if (node.locked || anchorSet.has(rid)) continue;
    const rep = evaluateRegionBiomeDistribution(
      topology,
      nodes,
      rid,
      hopDistances,
      flowAxes,
      cfg
    );
    entropySum += rep.shannonEntropyBits;
    entropyCount++;
    node.biome = rep.chosenBiome;
    node.canGrowVegetation = rep.chosenBiome === 'grass';
  }

  // ── FASE 3: Invólucro Geométrico, Camadas e Transições ──
  phaseOrder.push('phase3_envelope_transitions');
  const terrains = new Map<RegionId, AdaptiveTerrainBuildResult>();
  const floatingIslands = new Map<RegionId, BuiltLayeredIslandResult>();
  const evals: SeparatedComponentEvaluation[] = [];

  for (const reg of topology.getAllRegions()) {
    if (reg.protectedVoid) continue;
    const node = nodes.get(reg.id);
    if (!node) continue;

    if (node.undersideMode !== 'grounded_flat') {
      floatingIslands.set(
        reg.id,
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
      interiorWaveAmplitudeMeters: node.biome === 'water' || node.biome === 'road' ? 0 : 0.045,
      openEdgeOverhangMeters: node.biome === 'water' ? 0.04 : 0.22,
    });
    const built = buildAdaptiveTerrain(
      topology,
      { regionId: reg.id, preset, seed: reg.seed },
      evals
    );
    terrains.set(reg.id, built);
    evals.push(built.separation);
  }

  const transitions = buildAdaptiveTransitionsAndSupports(topology, nodes);

  // ── FASE 4: Crescimento Biológico sobre Faces Estabilizadas ──
  phaseOrder.push('phase4_biological_surface');
  const biologicalFeatures = generateBiologicalSurfaceDetails(
    topology,
    terrains,
    nodes,
    flowAxes,
    { seed: cfg.seed }
  );

  const pillarsCount = transitions.pillars.length;
  const rampsCount = transitions.seamPlans.filter((s) => s.kind === 'step_apron_ramp').length;

  const report: CausalPipelineReport = {
    phaseOrder,
    phase1RegionsCount: nodes.size,
    phase2PillarsCount: pillarsCount,
    phase2RampsCount: rampsCount,
    phase3TransitionsCount: transitions.seamPlans.length,
    phase4BiologicalCount: biologicalFeatures.length,
    avgShannonEntropyBits: entropyCount > 0 ? entropySum / entropyCount : 0,
    elapsedMs: performance.now() - t0,
  };

  return {
    nodes,
    terrains,
    floatingIslands,
    transitions,
    biologicalFeatures,
    report,
    dispose: () => {
      terrains.forEach((t) => t.dispose());
      floatingIslands.forEach((f) => f.dispose());
      transitions.dispose();
    },
  };
}
