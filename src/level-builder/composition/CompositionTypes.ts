import type * as THREE from 'three/webgpu';
import type { TileMaterialSlot } from '../materials/TileMaterialLibrary';
import type { Vec3Data } from '../schema/SurfaceProfile';
import type { HalfEdgeId, RegionId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import type { GeometryIntegrityReport } from '../transitions/TransitionBuilder';

export type BiomeMaterialId =
  | 'grass'
  | 'dirt'
  | 'rock'
  | 'sand'
  | 'water'
  | 'road'
  | 'wood';

export type TerrainStratumRole =
  | 'surface_turf'
  | 'upper_dirt'
  | 'sub_rock'
  | 'deep_bedrock';

export interface TerrainStratumLayerSpec {
  role: TerrainStratumRole;
  materialId: BiomeMaterialId;
  thicknessMeters: number;
  taperScaleBottom: number;
  colorHex: string;
}

export type FloatingIslandUndersideMode =
  | 'grounded_flat'
  | 'tapered_wedge'
  | 'faceted_excavated';

export interface LayeredStrataProfile {
  profileId: string;
  undersideMode: FloatingIslandUndersideMode;
  layers: TerrainStratumLayerSpec[];
  /** Profundidade da ponta inferior quando `undersideMode !== 'grounded_flat'`. */
  undersideKeelDepthMeters: number;
  /** Fator de assimetria/inclinação orgânica da ponta escavada em XZ (0..0.35). */
  keelSkewFactor: number;
  /** Se verdadeiro, cada camada também pode ser extraída como BufferGeometry independente. */
  exportSeparableLayers?: boolean;
}

export type FlowAxisKind = 'river' | 'road' | 'coastline' | 'ridge';

export interface NaturalFlowAxis {
  id: string;
  kind: FlowAxisKind;
  /** Pontos de controlo ordenados (de montante para jusante / origem para destino). */
  pointsXZ: Vec2XZ[];
  /** Meia-largura ou largura total do canal/faixa em metros. */
  widthMeters: number;
  /** Largura da faixa de transição natural nas margens (areia/terra húmida/talude). */
  bankTransitionWidthMeters: number;
  /** Depressão vertical do leito quando aplicável (ex.: leito de rio ou fosso). */
  carveDepthMeters?: number;
}

export interface FlowAxisInfluenceSample {
  axisId: string;
  kind: FlowAxisKind;
  distanceMeters: number;
  /** Progresso normalizado 0..1 ao longo do eixo (de onde vem -> para onde vai). */
  alongNormalized: number;
  /** Tangente unitária no sentido do fluxo no ponto mais próximo. */
  flowDirectionXZ: Vec2XZ;
  /** Normal lateral (direita do fluxo = +1, esquerda = -1). */
  signedBankSide: number;
  inChannel: boolean;
  inBankMargin: boolean;
  carveOffsetY: number;
  suggestedBankBiome: BiomeMaterialId | null;
}

export interface AdaptivePatchGridConfig {
  originXZ?: Vec2XZ;
  cols: number;
  rows: number;
  baseCellSizeMeters: number;
  layer?: number;
  baseElevationY?: number;
  topElevationY?: number;
  /** 0 = perfeitamente regular; 0.85 = centro quase quadrado e periferia fortemente orgânica. */
  peripheralIrregularity?: number;
  /** Se true, divide algumas células periféricas em polígonos de 3/5 lados mantendo costuras. */
  allowPeripheralShapeVariety?: boolean;
  /** Número de iterações suaves de relaxação estilo Townscaper (preservando núcleo regular). */
  relaxIterations?: number;
  seed?: number;
}

export interface AdaptivePatchCellRecord {
  regionId: RegionId;
  gridX: number;
  gridZ: number;
  radialNormalized: number;
  regularityScore: number;
}

export type TransitionGeometryKind =
  | 'material_blend_seam'
  | 'step_apron_ramp'
  | 'step_cliff_terracing'
  | 'structural_pillar'
  | 'river_shore_bank';

export interface RegionCompositionNode {
  regionId: RegionId;
  biome: BiomeMaterialId;
  layer: number;
  /** 0 = equilíbrio calmo; > 0 = perturbada localmente ("cão nervoso") aguardando relaxação. */
  localEntropy: number;
  locked: boolean;
  /** Altura base de trabalho e topo lógico. */
  baseY: number;
  topY: number;
  /** Eixo dominante associado se estiver sob influência de rio/estrada/crista. */
  dominantAxisId: string | null;
  flowTangentXZ: Vec2XZ | null;
  undersideMode: FloatingIslandUndersideMode;
  canGrowVegetation: boolean;
  hasStructuralSupportBelow: boolean;
}

export interface TransitionSeamPlan {
  id: string;
  kind: TransitionGeometryKind;
  regionA: RegionId;
  regionB: RegionId | null;
  edgeAId: HalfEdgeId;
  edgeBId: HalfEdgeId | null;
  fromBiome: BiomeMaterialId;
  toBiome: BiomeMaterialId;
  deltaYMeters: number;
  widthA: number;
  widthB: number;
  reason: string;
}

export interface PillarSupportPlacement {
  id: string;
  supportedRegionId: RegionId;
  landingRegionId: RegionId;
  anchorXZ: Vec2XZ;
  topY: number;
  landingY: number;
  heightMeters: number;
  radiusMeters: number;
  material: BiomeMaterialId;
}

export interface BuiltStratumLayerMesh {
  role: TerrainStratumRole;
  materialId: BiomeMaterialId;
  materialSlot: TileMaterialSlot;
  geometry: THREE.BufferGeometry;
  triangleCount: number;
  dispose: () => void;
}

export interface BuiltLayeredIslandResult {
  regionId: RegionId;
  geometry: THREE.BufferGeometry;
  materialSlots: TileMaterialSlot[];
  integrity: GeometryIntegrityReport;
  separableLayers: BuiltStratumLayerMesh[];
  keelWorldPos: Vec3Data | null;
  dispose: () => void;
}

export interface BuiltTransitionsBundle {
  geometry: THREE.BufferGeometry;
  materialSlots: TileMaterialSlot[];
  integrity: GeometryIntegrityReport;
  seamPlans: TransitionSeamPlan[];
  pillars: PillarSupportPlacement[];
  skippedVoidPillars: number;
  dispose: () => void;
}

export interface FaceInteractionSuggestion {
  regionId: RegionId;
  targetEdgeId: HalfEdgeId;
  hitPosXZ: Vec2XZ;
  outwardNormalXZ: Vec2XZ;
  suggestedAction:
    | 'expand_irregular_patch'
    | 'bridge_to_neighbor'
    | 'smooth_step_ramp'
    | 'carve_floating_drop';
  recommendedBiome: BiomeMaterialId;
  reason: string;
}

export interface EntropyPropagationResult {
  seedRegionIds: RegionId[];
  visitedRegionIds: RegionId[];
  modifiedRegionIds: RegionId[];
  preservedLockedIds: RegionId[];
  calmUntouchedCount: number;
  maxIterationsUsed: number;
  residualMaxEntropy: number;
}
