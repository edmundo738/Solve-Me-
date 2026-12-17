import type { AdaptiveTerrainBuildResult } from '../adaptive-terrain/AdaptiveTerrainTypes';
import type {
  BiomeMaterialId,
  BuiltLayeredIslandResult,
  BuiltTransitionsBundle,
  NaturalFlowAxis,
  RegionCompositionNode,
} from '../composition/CompositionTypes';
import type { Vec3Data } from '../schema/SurfaceProfile';
import type { RegionId } from '../topology/HalfEdgeTypes';

export type CausalPhaseId =
  | 'phase1_foundation_axes'
  | 'phase2_infrastructure_supports'
  | 'phase3_envelope_transitions'
  | 'phase4_biological_surface';

export interface AuthorIntentAnchor {
  regionId: RegionId;
  /** Peso da intenção do autor (1.0 = âncora forte / bloqueada ou manual recente). */
  trustWeight: number;
  preferredBiome?: BiomeMaterialId;
  locked: boolean;
}

export interface TemperatureControlConfig {
  /** Temperatura perto das peças do autor (baixa -> conservadora e obediente). */
  authorNearTemperature: number;
  /** Temperatura em zonas livres/periferia (alta -> orgânica e variada). */
  frontierTemperature: number;
  /** Raio topológico (hops) em que a influência do autor decai até à temperatura de fronteira. */
  authorFalloffHops: number;
  /** Penalidade anti-repetição aplicada quando vizinhos já usam o mesmo candidato. */
  antiRepetitionPenalty: number;
  /** Semente base determinística. */
  seed: number;
}

export interface SoftmaxCandidateScore {
  biome: BiomeMaterialId;
  rawScore: number;
  repetitionPenaltyApplied: number;
  probability: number;
  hardAllowed: boolean;
  blockedReason?: string;
}

export interface RegionProbabilityReport {
  regionId: RegionId;
  temperature: number;
  shannonEntropyBits: number;
  chosenBiome: BiomeMaterialId;
  candidates: SoftmaxCandidateScore[];
}

export interface PreviewRegionDiff {
  regionId: RegionId;
  previousBiome: BiomeMaterialId;
  proposedBiome: BiomeMaterialId;
  disturbanceEntropyPeak: number;
  shannonEntropyBits: number;
  temperature: number;
  reason: string;
}

export interface PreviewEditProposal {
  proposalId: string;
  seedRegionIds: RegionId[];
  diffs: PreviewRegionDiff[];
  affectedNeighborhoodIds: RegionId[];
  preservedLockedIds: RegionId[];
  calmUntouchedCount: number;
  /** Aplica o preview proposto no grafo de composição. */
  apply: () => void;
  /** Descarta o preview mantendo o grafo intacto. */
  reject: () => void;
}

export type BiologicalFeatureKind =
  | 'tree_mature'
  | 'tree_sapling'
  | 'grass_cluster'
  | 'reed_tuft'
  | 'rock_outcrop';

export interface BiologicalFeaturePlacement {
  id: string;
  regionId: RegionId;
  kind: BiologicalFeatureKind;
  position: Vec3Data;
  rotationYRad: number;
  scale: number;
  /** Maturidade 0..1 (influencia porte vs rebento jovem, tal como fases biológicas). */
  ageMaturity: number;
  /** Distância real medida ao vizinho do mesmo tipo (prova de inibição lateral / Blue Noise). */
  distanceToNearestSameMeters: number;
}

export interface CausalPipelineReport {
  phaseOrder: CausalPhaseId[];
  phase1RegionsCount: number;
  phase2PillarsCount: number;
  phase2RampsCount: number;
  phase3TransitionsCount: number;
  phase4BiologicalCount: number;
  avgShannonEntropyBits: number;
  elapsedMs: number;
}

export interface CausalWorldBuildOutput {
  nodes: Map<RegionId, RegionCompositionNode>;
  terrains: Map<RegionId, AdaptiveTerrainBuildResult>;
  floatingIslands: Map<RegionId, BuiltLayeredIslandResult>;
  transitions: BuiltTransitionsBundle;
  biologicalFeatures: BiologicalFeaturePlacement[];
  report: CausalPipelineReport;
  dispose: () => void;
}

export interface IncrementalRebuildMetrics {
  dirtyRegionIds: RegionId[];
  rebuiltCount: number;
  reusedCount: number;
  elapsedMs: number;
  flowAxes: readonly NaturalFlowAxis[];
}
