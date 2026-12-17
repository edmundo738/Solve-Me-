import {
  DEFAULT_GRID_SETTINGS,
  getOccupiedWorldCells,
  type GridSettings,
} from '../core/Grid3D';
import type { TileRegistry } from '../core/TileRegistry';
import type { LevelAsset, TileInstance } from '../schema/LevelAsset';
import type { GridOffset, QuarterTurn } from '../schema/TileConnector';
import type { GridFootprint, TileDefinition } from '../schema/TileDefinition';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';
import { HalfEdgeTopology } from './HalfEdgeTopology';
import type { RegionId, SpatialRegion, TopologyValidationReport } from './HalfEdgeTypes';
import type { Vec2XZ } from './SpatialTolerance';

export interface SkippedLegacyInstance {
  instanceId: string;
  tileId: string;
  reason: string;
}

export interface LegacyGridConversionResult {
  topology: HalfEdgeTopology;
  convertedCount: number;
  skippedInstances: SkippedLegacyInstance[];
  validation: TopologyValidationReport;
  regionByLegacyInstanceId: Record<string, RegionId>;
}

/**
 * Converte uma footprint estrutural (1×1, 2×1, 2×2, 3×2, etc.) na grelha antiga `Grid3D`
 * para o contorno quadrilateral CCW no plano XZ em metros do mundo.
 */
export function convertLegacyFootprintToQuadXZ(
  anchorCell: GridOffset,
  footprint: GridFootprint,
  rotation: QuarterTurn,
  gridSettings: GridSettings = DEFAULT_GRID_SETTINGS
): {
  outerRing: Vec2XZ[];
  minCell: GridOffset;
  maxCell: GridOffset;
} {
  const occupied = getOccupiedWorldCells(anchorCell, footprint, rotation);
  let minCx = Infinity;
  let maxCx = -Infinity;
  let minCy = Infinity;
  let maxCy = -Infinity;
  let minCz = Infinity;
  let maxCz = -Infinity;

  for (const c of occupied) {
    if (c.x < minCx) minCx = c.x;
    if (c.x > maxCx) maxCx = c.x;
    if (c.y < minCy) minCy = c.y;
    if (c.y > maxCy) maxCy = c.y;
    if (c.z < minCz) minCz = c.z;
    if (c.z > maxCz) maxCz = c.z;
  }

  const minX = gridSettings.origin.x + minCx * gridSettings.cellSize.x;
  const maxX = gridSettings.origin.x + (maxCx + 1) * gridSettings.cellSize.x;
  const minZ = gridSettings.origin.z + minCz * gridSettings.cellSize.z;
  const maxZ = gridSettings.origin.z + (maxCz + 1) * gridSettings.cellSize.z;

  // Ordem CCW vista de +Y no plano XZ (+X para a direita, +Z para baixo):
  // (minX, minZ) -> (minX, maxZ) -> (maxX, maxZ) -> (maxX, minZ) produz signedAreaXZ > 0.
  const outerRing: Vec2XZ[] = [
    { x: minX, z: minZ },
    { x: minX, z: maxZ },
    { x: maxX, z: maxZ },
    { x: maxX, z: minZ },
  ];

  return {
    outerRing,
    minCell: { x: minCx, y: minCy, z: minCz },
    maxCell: { x: maxCx, y: maxCy, z: maxCz },
  };
}

function resolveInstanceTopHeightMeters(
  def: TileDefinition,
  gridSettings: GridSettings
): number {
  let localHeight = def.footprint.y * gridSettings.cellSize.y;
  if (def.collision.slopeElevation) {
    localHeight = Math.max(
      localHeight,
      def.collision.slopeElevation.startY,
      def.collision.slopeElevation.endY
    );
  }
  if (def.collision.boxes.length > 0) {
    let boxTop = 0;
    for (const b of def.collision.boxes) {
      boxTop = Math.max(boxTop, b.center.y + b.size.y * 0.5);
    }
    if (boxTop > 0) {
      localHeight = Math.min(localHeight, Math.max(boxTop, 0.25));
    }
  }
  return Math.max(0.25, localHeight);
}

/**
 * Adaptador não-destrutivo que converte um `LevelAsset` da grelha regular `Grid3D`
 * numa subdivisão `HalfEdgeTopology` composta por regiões quadrilaterais conformes,
 * preservando camadas verticais, footprints multi-célula, metadados e bloqueios.
 *
 * O `LevelAsset` original e os sistemas legados não são modificados.
 */
export function convertLegacyLevelAssetToTopology(
  asset: LevelAsset,
  registry: TileRegistry = createStarterTileRegistry(),
  options?: { bucketSizeMeters?: number }
): LegacyGridConversionResult {
  const topology = new HalfEdgeTopology(options?.bucketSizeMeters ?? 4.0);
  const skippedInstances: SkippedLegacyInstance[] = [];
  const regionByLegacyInstanceId: Record<string, RegionId> = {};
  let convertedCount = 0;

  // Ordenação determinística por camada e posição para IDs consistentes
  const orderedInstances: TileInstance[] = [...asset.instances].sort(
    (a, b) =>
      a.anchorCell.y - b.anchorCell.y ||
      a.anchorCell.z - b.anchorCell.z ||
      a.anchorCell.x - b.anchorCell.x ||
      a.instanceId.localeCompare(b.instanceId)
  );

  for (const inst of orderedInstances) {
    const def = registry.get(inst.tileId);
    if (!def) {
      skippedInstances.push({
        instanceId: inst.instanceId,
        tileId: inst.tileId,
        reason: `TileDefinition "${inst.tileId}" não encontrada no TileRegistry`,
      });
      continue;
    }

    const { outerRing, minCell } = convertLegacyFootprintToQuadXZ(
      inst.anchorCell,
      def.footprint,
      inst.rotation,
      asset.gridSettings
    );

    const baseY =
      inst.elevationOverrideMeters ??
      asset.gridSettings.origin.y + minCell.y * asset.gridSettings.cellSize.y;
    const height = resolveInstanceTopHeightMeters(def, asset.gridSettings);
    const topY = baseY + height;

    const res = topology.createRegion({
      layer: inst.anchorCell.y,
      elevation: { baseY, topY },
      semanticFamily: def.category,
      outerRing,
      locked: inst.locked,
      origin: 'legacy_grid',
      protectedVoid: false,
      seed: asset.generationSettings.seed,
      metadata: {
        label: def.name,
        legacyInstanceId: inst.instanceId,
        legacyTileId: inst.tileId,
        legacyRotation: inst.rotation,
        tags: [...def.semanticTags],
      },
    });

    if (!res.ok || !res.value) {
      skippedInstances.push({
        instanceId: inst.instanceId,
        tileId: inst.tileId,
        reason: res.reason ?? `Falha ao inserir instância legada (${res.code})`,
      });
      continue;
    }

    regionByLegacyInstanceId[inst.instanceId] = (res.value as SpatialRegion).id;
    convertedCount++;
  }

  return {
    topology,
    convertedCount,
    skippedInstances,
    validation: topology.validateTopology(),
    regionByLegacyInstanceId,
  };
}
