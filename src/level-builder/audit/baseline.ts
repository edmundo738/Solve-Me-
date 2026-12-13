import { SHAPE_SPECS, type RoomId, type ShapeForm } from '../../game/types';

/**
 * Linha de base dimensional e física auditada diretamente sobre o motor atual
 * (SHAPE_SPECS + GameEngine.ts). 1 unidade Three.js = 1 metro.
 */
export interface ShapeBaselineMetrics {
  form: ShapeForm;
  widthMeters: number;
  heightMeters: number;
  speedMetersPerSec: number;
  jumpForce: number;
  gravityScale: number;
  mass: number;
  /** Altura balística teórica máxima sem corte de salto: v0^2 / (2 * 34 * gravityScale). */
  theoreticalMaxJumpHeightMeters: number;
  /** Duração de subida até ao ápice: v0 / (34 * gravityScale). */
  theoreticalApexTimeSeconds: number;
  /** Alcance horizontal teórico num salto simétrico em terreno plano. */
  theoreticalFlatJumpDistanceMeters: number;
}

export const ENGINE_BASE_GRAVITY = 34;
export const ENGINE_BASE_TIMESTEP_CAP_SEC = 0.05;

export const PRESERVED_LEGACY_ROOMS: readonly RoomId[] = [
  'room0_vazio',
  'room1_1km2',
  'room2_ascent',
  'room3_secret',
] as const;

export const SHAPE_BASELINE_METRICS: Record<ShapeForm, ShapeBaselineMetrics> = {
  sphere: computeShapeMetrics('sphere'),
  cube: computeShapeMetrics('cube'),
  triangle: computeShapeMetrics('triangle'),
  star: computeShapeMetrics('star'),
};

function computeShapeMetrics(form: ShapeForm): ShapeBaselineMetrics {
  const spec = SHAPE_SPECS[form];
  const effectiveG = ENGINE_BASE_GRAVITY * spec.gravityScale;
  const maxJumpH = (spec.jumpForce * spec.jumpForce) / (2 * effectiveG);
  const apexT = spec.jumpForce / effectiveG;
  const flatDist = spec.speed * (apexT * 2);

  return {
    form,
    widthMeters: Number((spec.radius * 2).toFixed(2)),
    heightMeters: Number((spec.halfHeight * 2).toFixed(2)),
    speedMetersPerSec: spec.speed,
    jumpForce: spec.jumpForce,
    gravityScale: spec.gravityScale,
    mass: spec.mass,
    theoreticalMaxJumpHeightMeters: Number(maxJumpH.toFixed(2)),
    theoreticalApexTimeSeconds: Number(apexT.toFixed(2)),
    theoreticalFlatJumpDistanceMeters: Number(flatDist.toFixed(2)),
  };
}

export interface EngineAuditBaseline {
  unitConvention: '1_three_unit_equals_1_meter';
  currentCollisionModel: 'axis_separated_aabb_only';
  currentTimestepModel: 'variable_clamped_dt';
  hasFixedTimestep: boolean;
  hasSlopePhysics: boolean;
  hasSurfaceProfiles: boolean;
  hasWheelMomentum: boolean;
  hasAutomatedTestSuiteBeforeSystem1: boolean;
  preservedLegacyRooms: readonly RoomId[];
}

export const ENGINE_AUDIT_BASELINE: EngineAuditBaseline = {
  unitConvention: '1_three_unit_equals_1_meter',
  currentCollisionModel: 'axis_separated_aabb_only',
  currentTimestepModel: 'variable_clamped_dt',
  hasFixedTimestep: false,
  hasSlopePhysics: false,
  hasSurfaceProfiles: false,
  hasWheelMomentum: false,
  hasAutomatedTestSuiteBeforeSystem1: false,
  preservedLegacyRooms: PRESERVED_LEGACY_ROOMS,
};
