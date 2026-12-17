import type { SurfaceProfile, Vec3Data } from '../schema/SurfaceProfile';
import type { AABB2D, HalfEdgeId, RegionId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';

export interface AABB3D {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export type OverhangEdgeFilter = 'open_exterior_only' | 'all_non_shared' | 'explicit_edges';

export type VisualOverlapPolicy =
  | 'clip_to_logical'
  | 'overhang_open_air'
  | 'intentional_visual_overlap';

export type OverhangColliderPolicy = 'none' | 'logical_core_only' | 'safety_inset';

export type OverlapPolicyClassification =
  | 'logical_ownership_conflict'
  | 'permitted_visual_overhang'
  | 'shared_boundary_fusion'
  | 'intentional_visual_overlap'
  | 'forbidden_protected_void_intrusion'
  | 'forbidden_neighbor_claim'
  | 'forbidden_gap_bridge'
  | 'forbidden_z_fighting_coplanar'
  | 'forbidden_collision_overhang_mismatch';

/**
 * Especificação paramétrica de separação lógico / visual / gameplay para uma região irregular.
 */
export interface VisualOverhangSpec {
  assetFamilyId: string;
  /** Extensão visual máxima para fora das arestas abertas (metros). */
  overhangMeters: number;
  /** Teto rígido de segurança permitido para a família (metros). */
  maxPermittedOverhangMeters: number;
  /** Quais arestas recebem beiral visual. */
  edgeFilter: OverhangEdgeFilter;
  /** Overrides opcionais por ID de semi-aresta (0 = encoste rente/fundido). */
  perEdgeOverhangMeters?: Record<HalfEdgeId, number>;
  /** Espessura vertical da aba/beiral pendente a descer do topo (metros). */
  eaveDropMeters: number;
  /** Micro-elevação ou espessura estética da coroa superior (evita coplanaridade em sobreposição intencional). */
  topCrownBiasMeters: number;
  /** Política de relação visual face a vizinhos. */
  overlapPolicy: VisualOverlapPolicy;
  /** Se true, recorta automaticamente o beiral em vez de rejeitar quando se aproxima de um vão protegido ou vizinho. */
  clipToSafeClearance: boolean;
  /** Folga mínima obrigatória antes de invadir um vão intencional ou furo (metros). */
  gapSafetyClearanceMeters: number;
  /** Margem mínima vertical entre superfícies visuais sobrepostas para evitar z-fighting (metros). */
  zFightMinSeparationMeters: number;
}

export interface GameplayCollisionSpec {
  /** Política explícita que impede beiral visual decorativo de gerar chão fantasma. */
  colliderPolicy: OverhangColliderPolicy;
  /** Recuo opcional de segurança para dentro da borda lógica caminhável (metros). */
  safetyInsetMeters: number;
  /** Protrusão máxima explícita de colisão (normalmente 0 para separar visual de gameplay). */
  explicitCollisionOverhangMeters?: number;
  surfaceProfile: SurfaceProfile;
}

export interface SeparatedAssetSpec {
  regionId: RegionId;
  visual: VisualOverhangSpec;
  collision: GameplayCollisionSpec;
}

export interface LogicalRegionRepresentation {
  regionId: RegionId;
  layer: number;
  baseY: number;
  topY: number;
  outerRing: Vec2XZ[];
  holes: Vec2XZ[][];
  aabb2D: AABB2D;
  aabb3D: AABB3D;
  areaSqMeters: number;
  locked: boolean;
  protectedVoid: boolean;
}

export interface VisualGeometryRepresentation {
  /** Contorno exterior expandido do beiral visual (distinto do contorno lógico). */
  visualOuterRing: Vec2XZ[];
  /** Contornos interiores expandidos (furos visualmente aparados). */
  visualHoles: Vec2XZ[][];
  /** Beiral efetivo aplicado por cada semi-aresta após recorte de segurança. */
  effectiveEdgeOverhangs: Record<HalfEdgeId, number>;
  /** Arestas onde o visual se funde sem parede dupla com região vizinha. */
  fusedSharedEdgeIds: HalfEdgeId[];
  topY: number;
  eaveBottomY: number;
  aabb2D: AABB2D;
  aabb3D: AABB3D;
  visualAreaSqMeters: number;
  maxAppliedOverhangMeters: number;
}

export interface GameplayCollisionRepresentation {
  /** Contorno efetivamente caminhável no gameplay (nunca expandido pelo beiral decorativo). */
  walkableOuterRing: Vec2XZ[];
  walkableHoles: Vec2XZ[][];
  /** Corpo sólido estrutural subjacente. */
  solidBodyOuterRing: Vec2XZ[];
  solidBodyHoles: Vec2XZ[][];
  topY: number;
  baseY: number;
  aabb2D: AABB2D;
  aabb3D: AABB3D;
  walkableAreaSqMeters: number;
  surfaceProfile: SurfaceProfile;
  /** Amostrador independente da geometria visual: devolve null sobre o beiral visual vazio. */
  evaluateWalkableAtXZ: (
    x: number,
    z: number
  ) => { heightMeters: number; normal: Vec3Data; profile: SurfaceProfile } | null;
}

export interface PolicyEvaluationEntry {
  classification: OverlapPolicyClassification;
  allowed: boolean;
  targetRegionId?: RegionId;
  edgeId?: HalfEdgeId;
  measuredValueMeters?: number;
  message: string;
}

export interface SeparationValidationSummary {
  valid: boolean;
  classifications: OverlapPolicyClassification[];
  entries: PolicyEvaluationEntry[];
  errors: string[];
  warnings: string[];
}

export interface SeparationDebugOverlay {
  logicalLoop: Vec3Data[];
  visualOverhangLoop: Vec3Data[];
  walkableCollisionLoop: Vec3Data[];
  holeLogicalLoops: Vec3Data[][];
  holeVisualLoops: Vec3Data[][];
  fusedSegments: Array<{ a: Vec3Data; b: Vec3Data; edgeId: HalfEdgeId }>;
}

export interface SeparatedComponentEvaluation {
  regionId: RegionId;
  assetFamilyId: string;
  logical: LogicalRegionRepresentation;
  visual: VisualGeometryRepresentation;
  collision: GameplayCollisionRepresentation;
  validation: SeparationValidationSummary;
  debugOverlay: SeparationDebugOverlay;
}
