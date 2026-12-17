import type * as THREE from 'three/webgpu';
import type { TileMaterialSlot } from '../materials/TileMaterialLibrary';
import type { SurfaceProfile, Vec3Data } from '../schema/SurfaceProfile';
import type {
  AABB3D,
  SeparatedComponentEvaluation,
} from '../separation/SpatialSeparationTypes';
import type { HalfEdgeId, RegionId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import type { GeometryIntegrityReport } from '../transitions/TransitionBuilder';

export type AdaptiveGroundFamilyId = 'meadow_terrace' | 'rocky_highland' | 'dirt_mound';

export type TerrainReliefMode =
  | 'flat_undulating'
  | 'directional_slope'
  | 'rounded_mound';

export type TerrainEdgeContextKind =
  | 'shared_same_level'
  | 'shared_step_riser'
  | 'open_exterior'
  | 'protected_hole_rim';

export type TerrainCornerContextKind =
  | 'shared_seam_vertex'
  | 'convex_outer_corner'
  | 'concave_outer_corner'
  | 'hole_rim_corner';

export interface TerrainSlopeConfig {
  /** Direção unitária no plano XZ ao longo da qual o terreno sobe. */
  dirXZ: Vec2XZ;
  /** Ponto de referência (metros XZ) onde o desnível vale 0. */
  originXZ: Vec2XZ;
  /** Declive em metros verticais por metro horizontal (tan θ). */
  grade: number;
}

export interface AdaptiveGroundFamilyPreset {
  familyId: AdaptiveGroundFamilyId;
  label: string;
  surfaceProfile: SurfaceProfile;
  reliefMode: TerrainReliefMode;
  /** Amplitude da ondulação orgânica interior (anulada estritamente nas bordas partilhadas). */
  interiorWaveAmplitudeMeters: number;
  interiorWaveFrequency: number;
  /** Altura máxima de cúpula em `rounded_mound`. */
  moundCrownHeightMeters: number;
  /** Chanfro suave opcional aplicado perto de arestas abertas exteriores. */
  openEdgeBevelDropMeters: number;
  openEdgeBevelWidthMeters: number;
  /** Beiral visual horizontal aplicado apenas nas bordas abertas/livres. */
  openEdgeOverhangMeters: number;
  /** Espessura vertical da coroa superior do beiral (relva/rocha de topo). */
  crownLipThicknessMeters: number;
  /** Alargamento estrutural na base das saias laterais abertas (talude). */
  sideFootBatterMeters: number;
  /** Passo máximo na subdivisão conforme das bordas e do interior (metros). */
  meshResolutionMeters: number;
  /** Raio de chanfro de cantos convexos abertos na coroa visual (0 = nítido). */
  outerCornerBevelMeters: number;
  /** Separação vertical mínima de tolerância para considerar duas regiões contíguas ao mesmo nível. */
  seamElevationToleranceMeters: number;
}

export interface AdaptiveTerrainBuildInput {
  regionId: RegionId;
  preset: AdaptiveGroundFamilyPreset;
  slope?: TerrainSlopeConfig;
  seed?: number;
  /** Limita ou força overrides de contorno/colisão da Etapa 2 quando necessário. */
  safetyCollisionInsetMeters?: number;
}

export interface ClassifiedTerrainEdge {
  edgeId: HalfEdgeId;
  loopKind: 'outer' | 'hole';
  neighborRegionId: RegionId | null;
  context: TerrainEdgeContextKind;
  effectiveOverhangMeters: number;
  boundaryElevationDeltaMeters: number;
  a: Vec2XZ;
  b: Vec2XZ;
}

export interface ClassifiedTerrainCorner {
  vertexId: string;
  positionXZ: Vec2XZ;
  context: TerrainCornerContextKind;
  exteriorTurnRad: number;
}

export interface AdaptiveSurfaceSample {
  heightMeters: number;
  normal: Vec3Data;
  profile: SurfaceProfile;
  insideLogical: boolean;
}

export interface BoundarySeamSample {
  edgeId: HalfEdgeId;
  pointsWorld: Vec3Data[];
}

export interface AdaptiveTerrainBuildResult {
  regionId: RegionId;
  familyId: AdaptiveGroundFamilyId;
  geometry: THREE.BufferGeometry;
  materialSlots: TileMaterialSlot[];
  integrity: GeometryIntegrityReport;
  separation: SeparatedComponentEvaluation;
  classifiedEdges: ClassifiedTerrainEdge[];
  classifiedCorners: ClassifiedTerrainCorner[];
  boundarySeams: BoundarySeamSample[];
  visualBounds3D: AABB3D;
  triangleCounts: {
    topSurface: number;
    overhangLip: number;
    sideStrata: number;
    bottomCap: number;
  };
  /** Fonte única de verdade analítica (malha == superfície caminhável de gameplay). */
  sampleSurfaceAtXZ: (x: number, z: number) => AdaptiveSurfaceSample | null;
  dispose: () => void;
}
