import type { EnemyKind, RoomId, ShapeForm } from '../../game/types';
import { DEFAULT_GRID_SETTINGS, type GridSettings } from '../core/Grid3D';
import type { Vec3Data } from './SurfaceProfile';
import type { GridOffset, QuarterTurn } from './TileConnector';

export const LEVEL_ASSET_SCHEMA_VERSION = 1 as const;

export type SemanticRegionKind =
  | 'meadow'
  | 'rocky_ridge'
  | 'dirt_valley'
  | 'canyon'
  | 'speed_road'
  | 'elevated_route'
  | 'floating_cluster'
  | 'puzzle_zone'
  | 'secret_zone'
  | 'empty_void';

export interface BiomeRegion {
  id: string;
  name: string;
  kind: SemanticRegionKind;
  minCell: GridOffset;
  maxCell: GridOffset;
  priority: number;
  biomeTag: string;
  locked?: boolean;
}

export interface RoadRouteControlPoint {
  position: Vec3Data;
  widthMeters: number;
  bankingRad: number;
  intendedSpeedMetersPerSec: number;
}

export interface RoadRouteDef {
  id: string;
  name: string;
  closed: boolean;
  points: RoadRouteControlPoint[];
  surfaceMaterialId: string;
  locked?: boolean;
}

export interface GameplayAnchor {
  id: string;
  kind:
    | 'spawn'
    | 'goal'
    | 'checkpoint'
    | 'shape_socket'
    | 'pressure_plate'
    | 'resonance_crystal'
    | 'spark'
    | 'enemy_anchor'
    | 'moving_platform'
    | 'launch_pad'
    | 'boost_pad'
    | 'hazard';
  position: Vec3Data;
  rotationYRad: number;
  requiredShape?: ShapeForm;
  enemyKind?: EnemyKind;
  targetRoomId?: RoomId;
  targetAnchorId?: string;
  label?: string;
  locked?: boolean;
}

export interface GenerationSettings {
  seed: number;
  backtrackingLimit: number;
  maxRestarts: number;
  terrainDensity: number;
  roadDensity: number;
  platformDistribution: number;
  verticalVariation: number;
  detailDensity: number;
}

export const DEFAULT_GENERATION_SETTINGS: GenerationSettings = {
  seed: 42019,
  backtrackingLimit: 256,
  maxRestarts: 4,
  terrainDensity: 0.72,
  roadDensity: 0.45,
  platformDistribution: 0.4,
  verticalVariation: 0.65,
  detailDensity: 0.6,
};

export interface LevelBlueprint {
  regions: BiomeRegion[];
  roads: RoadRouteDef[];
  anchors: GameplayAnchor[];
  lockedCells: GridOffset[];
  emptyZones: Array<{ minCell: GridOffset; maxCell: GridOffset }>;
}

export interface TileInstance {
  instanceId: string;
  tileId: string;
  anchorCell: GridOffset;
  rotation: QuarterTurn;
  variantId?: string;
  elevationOverrideMeters?: number;
  surfaceMaterialOverride?: string;
  locked: boolean;
  origin: 'manual' | 'wfc' | 'director';
}

export interface ValidationIssueSummary {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  cell?: GridOffset;
  worldPos?: Vec3Data;
}

export interface LevelValidationSummary {
  valid: boolean;
  checkedAtIso: string;
  issues: ValidationIssueSummary[];
}

export interface GenerationMetadata {
  generatorVersion: string;
  generatedAtIso: string;
  durationMs: number;
  contradictionsEncountered: number;
  backtrackSteps: number;
}

export interface LevelAsset {
  schemaVersion: number;
  id: string;
  name: string;
  description: string;
  gridSettings: GridSettings;
  generationSettings: GenerationSettings;
  blueprint: LevelBlueprint;
  instances: TileInstance[];
  validation?: LevelValidationSummary;
  generationMetadata?: GenerationMetadata;
}

export function createEmptyLevelAsset(id: string, name: string, seed = 42019): LevelAsset {
  return {
    schemaVersion: LEVEL_ASSET_SCHEMA_VERSION,
    id,
    name,
    description: '',
    gridSettings: {
      cellSize: { ...DEFAULT_GRID_SETTINGS.cellSize },
      subdivisionY: DEFAULT_GRID_SETTINGS.subdivisionY,
      origin: { ...DEFAULT_GRID_SETTINGS.origin },
      dimensions: { ...DEFAULT_GRID_SETTINGS.dimensions },
    },
    generationSettings: { ...DEFAULT_GENERATION_SETTINGS, seed },
    blueprint: {
      regions: [],
      roads: [],
      anchors: [
        {
          id: 'spawn_default',
          kind: 'spawn',
          position: { x: 1, y: 1, z: 1 },
          rotationYRad: 0,
          label: 'Início',
          locked: true,
        },
        {
          id: 'goal_default',
          kind: 'goal',
          position: { x: 15, y: 1, z: 15 },
          rotationYRad: 0,
          label: 'Portal de Saída',
          locked: true,
        },
      ],
      lockedCells: [],
      emptyZones: [],
    },
    instances: [],
  };
}

export function validateLevelAssetSchema(asset: unknown): string[] {
  const errors: string[] = [];
  if (!asset || typeof asset !== 'object') {
    return ['LevelAsset deve ser um objeto JSON'];
  }
  const a = asset as Partial<LevelAsset>;
  if (typeof a.schemaVersion !== 'number' || !Number.isInteger(a.schemaVersion) || a.schemaVersion < 1) {
    errors.push('schemaVersion inválido ou ausente');
  }
  if (a.schemaVersion && a.schemaVersion > LEVEL_ASSET_SCHEMA_VERSION) {
    errors.push(`schemaVersion ${a.schemaVersion} mais recente que a versão suportada (${LEVEL_ASSET_SCHEMA_VERSION})`);
  }
  if (!a.id || typeof a.id !== 'string') errors.push('id inválido');
  if (!a.name || typeof a.name !== 'string') errors.push('name inválido');

  const g = a.gridSettings;
  if (!g || !g.cellSize || !g.dimensions || !g.origin) {
    errors.push('gridSettings incompleto');
  } else {
    if (g.cellSize.x <= 0 || g.cellSize.y <= 0 || g.cellSize.z <= 0) {
      errors.push('gridSettings.cellSize deve ter valores positivos');
    }
    if (g.dimensions.x < 1 || g.dimensions.y < 1 || g.dimensions.z < 1) {
      errors.push('gridSettings.dimensions deve ser >= 1 em cada eixo');
    }
    if (![0.25, 0.5, 1.0].includes(g.subdivisionY)) {
      errors.push('gridSettings.subdivisionY deve ser 0.25, 0.5 ou 1.0');
    }
  }

  if (!a.generationSettings || typeof a.generationSettings.seed !== 'number') {
    errors.push('generationSettings.seed ausente');
  }
  if (!a.blueprint || !Array.isArray(a.blueprint.regions) || !Array.isArray(a.blueprint.anchors)) {
    errors.push('blueprint inválido');
  }
  if (!Array.isArray(a.instances)) {
    errors.push('instances deve ser um array');
  } else {
    const ids = new Set<string>();
    for (const inst of a.instances) {
      if (!inst.instanceId || !inst.tileId) {
        errors.push('TileInstance sem instanceId ou tileId');
        continue;
      }
      if (ids.has(inst.instanceId)) {
        errors.push(`instanceId duplicado: ${inst.instanceId}`);
      }
      ids.add(inst.instanceId);
      if (![0, 90, 180, 270].includes(inst.rotation)) {
        errors.push(`Rotação inválida em ${inst.instanceId}: ${inst.rotation}`);
      }
    }
  }
  return errors;
}

export function migrateLevelAsset(raw: Record<string, unknown>): LevelAsset {
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  if (version === LEVEL_ASSET_SCHEMA_VERSION) {
    return raw as unknown as LevelAsset;
  }
  if (version === 0) {
    const base = createEmptyLevelAsset(
      typeof raw.id === 'string' && raw.id ? raw.id : 'migrated_level',
      typeof raw.name === 'string' && raw.name ? raw.name : 'Nível Migrado'
    );
    return {
      ...base,
      description: typeof raw.description === 'string' ? raw.description : '',
      instances: Array.isArray(raw.instances) ? (raw.instances as TileInstance[]) : [],
    };
  }
  throw new Error(`Versão de LevelAsset não suportada: ${version}`);
}

export function serializeLevelAsset(asset: LevelAsset): string {
  const errors = validateLevelAssetSchema(asset);
  if (errors.length > 0) {
    throw new Error(`Não foi possível serializar LevelAsset inválido: ${errors.join('; ')}`);
  }
  return JSON.stringify(asset, null, 2);
}

export function parseLevelAsset(jsonText: string): LevelAsset {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`JSON de LevelAsset malformado: ${(err as Error).message}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Conteúdo JSON não representa um objeto LevelAsset');
  }
  const obj = parsed as Record<string, unknown>;
  const migrated =
    typeof obj.schemaVersion !== 'number' || obj.schemaVersion === 0
      ? migrateLevelAsset(obj)
      : (parsed as LevelAsset);

  const errors = validateLevelAssetSchema(migrated);
  if (errors.length > 0) {
    throw new Error(`LevelAsset inválido: ${errors.join('; ')}`);
  }
  return migrated;
}
