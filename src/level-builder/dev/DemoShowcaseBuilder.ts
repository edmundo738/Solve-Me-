import { GridOccupancyMap } from '../core/Grid3D';
import { validateAdjacentTiles } from '../core/TileCompatibility';
import { buildRotatedTileView } from '../core/TileRotation';
import type { TileRegistry } from '../core/TileRegistry';
import {
  createEmptyLevelAsset,
  parseLevelAsset,
  serializeLevelAsset,
  type LevelAsset,
  type TileInstance,
} from '../schema/LevelAsset';
import type { QuarterTurn } from '../schema/TileConnector';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';

export const DEV_BUILDER_STORAGE_KEY = 'solve_me_dev_builder_asset_v1';

interface RawSeedTile {
  tileId: string;
  x: number;
  y: number;
  z: number;
  rotation: QuarterTurn;
}

const DEMO_TILES: RawSeedTile[] = [
  // Zona A: Relva, Bordas, Água, Caminho de Terra, Transições e Platô de Rocha
  { tileId: 'gameplay_checkpoint_pad_1x1', x: 2, y: 0, z: 2, rotation: 0 },
  { tileId: 'grass_flat_1x1', x: 3, y: 0, z: 2, rotation: 0 },
  { tileId: 'grass_flat_1x1', x: 4, y: 0, z: 2, rotation: 0 },
  { tileId: 'grass_flat_1x1', x: 5, y: 0, z: 2, rotation: 0 },
  { tileId: 'grass_flat_1x1', x: 2, y: 0, z: 3, rotation: 0 },
  { tileId: 'grass_corner_inner_1x1', x: 3, y: 0, z: 3, rotation: 0 },
  { tileId: 'grass_edge_1x1', x: 4, y: 0, z: 3, rotation: 0 },
  { tileId: 'grass_edge_1x1', x: 5, y: 0, z: 3, rotation: 0 },
  { tileId: 'grass_edge_1x1', x: 3, y: 0, z: 4, rotation: 90 },
  { tileId: 'water_shore_1x1', x: 2, y: 0, z: 4, rotation: 0 },

  // Transição Relva -> Caminho de Terra -> Terra -> Rocha -> Encaixe de Forma
  { tileId: 'dirt_path_1x1', x: 1, y: 0, z: 2, rotation: 90 },
  { tileId: 'dirt_flat_1x1', x: 0, y: 0, z: 2, rotation: 0 },
  { tileId: 'trans_dirt_to_rock_1x1', x: 0, y: 0, z: 3, rotation: 0 },
  { tileId: 'rock_ledge_1x1', x: 0, y: 0, z: 4, rotation: 0 },
  { tileId: 'gameplay_socket_pad_1x1', x: 1, y: 0, z: 3, rotation: 0 },

  // Zona B: Declive Analítico 0.5m (subida + descida) & Penhasco Escalável (faixa X=7..8)
  { tileId: 'grass_flat_1x1', x: 7, y: 0, z: 2, rotation: 0 },
  { tileId: 'grass_slope_half_1x1', x: 7, y: 0, z: 3, rotation: 0 },
  { tileId: 'grass_slope_half_1x1', x: 7, y: 0, z: 4, rotation: 180 },
  { tileId: 'grass_flat_1x1', x: 7, y: 0, z: 5, rotation: 0 },
  { tileId: 'grass_flat_1x1', x: 8, y: 0, z: 2, rotation: 0 },
  { tileId: 'rock_cliff_wall_1x2x1', x: 8, y: 0, z: 3, rotation: 180 },

  // Zona C: Circuito Contínuo de Estrada (Reta -> Entroncamento T -> Rampa -> Curva 90° Inclinada -> Rampa Salto)
  { tileId: 'road_straight_2x1x2', x: 2, y: 0, z: 7, rotation: 0 },
  { tileId: 'road_t_junction_2x1x2', x: 2, y: 0, z: 9, rotation: 0 },
  { tileId: 'road_ramp_up_2x1x2', x: 2, y: 0, z: 11, rotation: 0 },
  { tileId: 'road_straight_2x1x2', x: 5, y: 0, z: 9, rotation: 270 },
  { tileId: 'road_t_junction_2x1x2', x: 7, y: 0, z: 9, rotation: 270 },
  { tileId: 'road_jump_ramp_2x1x2', x: 7, y: 0, z: 11, rotation: 0 },
  { tileId: 'road_curve_90_2x1x2', x: 8, y: 0, z: 9, rotation: 90 },

  // Zona D: Arquipélago Flutuante Mario 64 (Ilha Pequena <-> Ponte Suspensa <-> Ilha Grande + Degraus)
  { tileId: 'platform_island_small_2x2x2', x: 10, y: 0, z: 3, rotation: 0 },
  { tileId: 'bridge_suspended_2x1x1', x: 12, y: 0, z: 3, rotation: 0 },
  { tileId: 'platform_island_large_3x2x3', x: 14, y: 0, z: 2, rotation: 0 },
  { tileId: 'platform_stone_step_1x1', x: 11, y: 1, z: 6, rotation: 0 },
  { tileId: 'platform_stone_step_1x1', x: 13, y: 1, z: 6, rotation: 0 },
];

export interface PlacementCheckResult {
  canPlace: boolean;
  occupancyOk: boolean;
  compatibilityOk: boolean;
  checkedFaces: number;
  reasons: string[];
}

export function validateTilePlacementInWorld(
  candidate: { tileId: string; anchor: { x: number; y: number; z: number }; rotation: QuarterTurn },
  existing: TileInstance[],
  registry: TileRegistry,
  occupancy: GridOccupancyMap,
  ignoreInstanceId?: string
): PlacementCheckResult {
  const def = registry.get(candidate.tileId);
  if (!def) {
    return {
      canPlace: false,
      occupancyOk: false,
      compatibilityOk: false,
      checkedFaces: 0,
      reasons: [`Peça desconhecida: ${candidate.tileId}`],
    };
  }

  const occCheck = occupancy.canPlace(
    candidate.anchor,
    def.footprint,
    candidate.rotation,
    ignoreInstanceId
  );
  if (!occCheck.ok) {
    return {
      canPlace: false,
      occupancyOk: false,
      compatibilityOk: false,
      checkedFaces: 0,
      reasons: [occCheck.reason ?? 'Célula já ocupada ou fora da grelha'],
    };
  }

  const candidateView =
    registry.getRotatedView(def.id, candidate.rotation) ?? buildRotatedTileView(def, candidate.rotation);
  const reasons: string[] = [];
  let checkedFaces = 0;

  for (const inst of existing) {
    if (inst.instanceId === ignoreInstanceId) continue;
    const otherDef = registry.get(inst.tileId);
    if (!otherDef) continue;
    const otherView =
      registry.getRotatedView(otherDef.id, inst.rotation) ?? buildRotatedTileView(otherDef, inst.rotation);
    const res = validateAdjacentTiles(candidate.anchor, candidateView, inst.anchorCell, otherView);
    checkedFaces += res.checkedFaces;
    if (!res.compatible) {
      reasons.push(...res.failures);
    }
  }

  return {
    canPlace: reasons.length === 0,
    occupancyOk: true,
    compatibilityOk: reasons.length === 0,
    checkedFaces,
    reasons,
  };
}

/**
 * Cria o circuito demonstrativo completo dos Sistemas 1 e 2 (pronto a jogar e editar).
 */
export function createDemoShowcaseLevelAsset(registry: TileRegistry = createStarterTileRegistry()): LevelAsset {
  const asset = createEmptyLevelAsset('dev_showcase_s1_s2', 'Laboratório S1–S2 · Circuito Completo', 2026);
  const occupancy = new GridOccupancyMap(asset.gridSettings.dimensions);

  DEMO_TILES.forEach((seed, idx) => {
    const def = registry.get(seed.tileId);
    if (!def) return;
    const instanceId = `demo_${idx}_${seed.tileId}`;
    const check = validateTilePlacementInWorld(
      { tileId: seed.tileId, anchor: { x: seed.x, y: seed.y, z: seed.z }, rotation: seed.rotation },
      asset.instances,
      registry,
      occupancy
    );
    if (!check.occupancyOk || !check.compatibilityOk) {
      throw new Error(
        `DemoShowcase inválida em ${seed.tileId} @ (${seed.x},${seed.y},${seed.z}) rot ${seed.rotation}: ${check.reasons.join(' | ')}`
      );
    }

    occupancy.reserve(instanceId, { x: seed.x, y: seed.y, z: seed.z }, def.footprint, seed.rotation);
    asset.instances.push({
      instanceId,
      tileId: seed.tileId,
      anchorCell: { x: seed.x, y: seed.y, z: seed.z },
      rotation: seed.rotation,
      variantId: 'base',
      locked: false,
      origin: 'manual',
    });
  });

  asset.validation = {
    valid: true,
    checkedAtIso: new Date().toISOString(),
    issues: [],
  };

  return asset;
}

export function saveDevLevelToLocalStorage(asset: LevelAsset): void {
  try {
    window.localStorage.setItem(DEV_BUILDER_STORAGE_KEY, serializeLevelAsset(asset));
  } catch {
    // Ignore storage quota errors in restricted iframe modes
  }
}

export function loadDevLevelFromLocalStorage(): LevelAsset | null {
  try {
    const raw = window.localStorage.getItem(DEV_BUILDER_STORAGE_KEY);
    if (!raw) return null;
    return parseLevelAsset(raw);
  } catch {
    return null;
  }
}
