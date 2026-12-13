import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMPATIBILITY_OPTIONS,
  DEFAULT_GRID_SETTINGS,
  DEFAULT_SURFACE_PROFILES,
  ENGINE_AUDIT_BASELINE,
  GridOccupancyMap,
  LEVEL_ASSET_SCHEMA_VERSION,
  PRESERVED_LEGACY_ROOMS,
  SHAPE_BASELINE_METRICS,
  TileRegistry,
  areConnectorsCompatible,
  areRoutePortsConnected,
  buildRotatedTileView,
  createEmptyLevelAsset,
  getExteriorBoundaryFaces,
  getOppositeDirection6,
  gridToWorldAnchor,
  parseLevelAsset,
  quarterTurnToRadians,
  rotateDirection6,
  rotateGridOffset,
  rotateVec3Y,
  serializeLevelAsset,
  snapVerticalSubdivision,
  validateAdjacentTiles,
  validateLevelAssetSchema,
  worldToGridCell,
  type QuarterTurn,
  type TileConnector,
  type TileDefinition,
} from '../index';

function makeFlatGrassTile(): TileDefinition {
  const flatEdge = { shape: 'flat' as const, samples: [0.5, 0.5, 0.5] as const };
  const makeSide = (id: string, direction: '+x' | '-x' | '+z' | '-z'): TileConnector => ({
    id,
    localCell: { x: 0, y: 0, z: 0 },
    direction,
    connectorType: 'terrain',
    profile: 'grass_flat',
    elevationOffset: 0.5,
    width: 2,
    edgeProfile: flatEdge,
    compatibilityTags: ['meadow_flat'],
    required: false,
  });

  return {
    id: 'grass_flat_1x1',
    version: 1,
    name: 'Relva Plana',
    category: 'terrain_grass',
    footprint: { x: 1, y: 1, z: 1 },
    geometry: {
      generatorKey: 'terrain_grass_flat',
      materialPresetIds: ['grass'],
      pivot: 'bottom_center_anchor',
      subdivisionY: 0.25,
      supportsInstancing: true,
    },
    allowedRotations: [0, 90, 180, 270],
    allowMirroring: false,
    connectors: [
      makeSide('px', '+x'),
      makeSide('nx', '-x'),
      makeSide('pz', '+z'),
      makeSide('nz', '-z'),
    ],
    routePorts: [],
    surfaceProfiles: [DEFAULT_SURFACE_PROFILES.grass],
    collision: {
      kind: 'box',
      walkable: true,
      boxes: [{ center: { x: 0, y: 0.25, z: 0 }, size: { x: 2, y: 0.5, z: 2 }, kind: 'solid' }],
    },
    gameplay: { isWalkableSurface: true, supportsCheckpoints: true, supportsSpawnOrGoal: true },
    biomeTags: ['meadow'],
    semanticTags: ['flat'],
    weight: 10,
    variants: [{ id: 'base', weight: 1 }],
  };
}

function makeSubMetricSlopeTile(): TileDefinition {
  // Sobe ao longo de +Z de 0.5m (em -Z) até 1.0m (em +Z) — meio metro sub-métrico!
  return {
    id: 'grass_slope_half',
    version: 1,
    name: 'Declive Relva 0,5m',
    category: 'terrain_grass',
    footprint: { x: 1, y: 1, z: 1 },
    geometry: {
      generatorKey: 'terrain_grass_slope_half',
      materialPresetIds: ['grass', 'dirt'],
      pivot: 'bottom_center_anchor',
      subdivisionY: 0.25,
      supportsInstancing: false,
    },
    allowedRotations: [0, 90, 180, 270],
    allowMirroring: false,
    connectors: [
      {
        id: 'low_nz',
        localCell: { x: 0, y: 0, z: 0 },
        direction: '-z',
        connectorType: 'terrain',
        profile: 'grass_flat',
        elevationOffset: 0.5,
        width: 2,
        edgeProfile: { shape: 'flat', samples: [0.5, 0.5, 0.5] },
        compatibilityTags: ['meadow_flat'],
        required: true,
      },
      {
        id: 'high_pz',
        localCell: { x: 0, y: 0, z: 0 },
        direction: '+z',
        connectorType: 'terrain',
        profile: 'grass_elev_1',
        elevationOffset: 1.0,
        width: 2,
        edgeProfile: { shape: 'flat', samples: [1.0, 1.0, 1.0] },
        compatibilityTags: ['meadow_elev_1'],
        required: true,
      },
      {
        id: 'side_px',
        localCell: { x: 0, y: 0, z: 0 },
        direction: '+x',
        connectorType: 'terrain',
        profile: 'slope_side_05_10',
        elevationOffset: 0.75,
        width: 2,
        // Olhando para +X: esquerda é -Z (0.5m), centro (0.75m), direita é +Z (1.0m)
        edgeProfile: { shape: 'slope_up', samples: [0.5, 0.75, 1.0] },
        compatibilityTags: ['slope_half'],
        required: false,
      },
      {
        id: 'side_nx',
        localCell: { x: 0, y: 0, z: 0 },
        direction: '-x',
        connectorType: 'terrain',
        profile: 'slope_side_05_10',
        elevationOffset: 0.75,
        width: 2,
        // Olhando para -X: esquerda é +Z (1.0m), centro (0.75m), direita é -Z (0.5m)
        edgeProfile: { shape: 'slope_down', samples: [1.0, 0.75, 0.5] },
        compatibilityTags: ['slope_half'],
        required: false,
      },
    ],
    routePorts: [],
    surfaceProfiles: [DEFAULT_SURFACE_PROFILES.grass],
    collision: {
      kind: 'analytic_slope',
      walkable: true,
      boxes: [],
      slopeElevation: { startY: 0.5, endY: 1.0 },
    },
    gameplay: { isWalkableSurface: true, supportsCheckpoints: false, supportsSpawnOrGoal: false },
    biomeTags: ['meadow'],
    semanticTags: ['slope'],
    weight: 3,
    variants: [{ id: 'base', weight: 1 }],
  };
}

function makeFloatingIsland3x2x3(): TileDefinition {
  const flatTop: TileConnector = {
    id: 'bridge_mount_pz',
    localCell: { x: 1, y: 1, z: 2 },
    direction: '+z',
    connectorType: 'platform',
    profile: 'island_edge',
    elevationOffset: 1.5,
    width: 2,
    edgeProfile: { shape: 'flat', samples: [1.5, 1.5, 1.5] },
    compatibilityTags: ['bridge_entry'],
    required: false,
  };
  return {
    id: 'floating_island_3x2x3',
    version: 1,
    name: 'Ilha Suspensa Grande',
    category: 'floating_platform',
    footprint: { x: 3, y: 2, z: 3 },
    geometry: {
      generatorKey: 'floating_island_large',
      materialPresetIds: ['grass', 'rock'],
      pivot: 'bottom_center_anchor',
      subdivisionY: 0.25,
      supportsInstancing: false,
    },
    allowedRotations: [0, 90, 180, 270],
    allowMirroring: false,
    connectors: [flatTop],
    routePorts: [],
    surfaceProfiles: [DEFAULT_SURFACE_PROFILES.grass, DEFAULT_SURFACE_PROFILES.rock],
    collision: {
      kind: 'box',
      walkable: true,
      boxes: [{ center: { x: 2, y: 1.0, z: 2 }, size: { x: 6, y: 2, z: 6 }, kind: 'solid' }],
    },
    gameplay: {
      recommendedShapes: ['star', 'sphere'],
      isWalkableSurface: true,
      supportsCheckpoints: true,
      supportsSpawnOrGoal: true,
    },
    biomeTags: ['floating_cluster'],
    semanticTags: ['mario64_island'],
    weight: 1,
    variants: [{ id: 'base', weight: 1 }],
  };
}

function makeRoadStraight2x1x2(): TileDefinition {
  return {
    id: 'road_straight_2x1x2',
    version: 1,
    name: 'Estrada Reta Larga',
    category: 'road',
    footprint: { x: 2, y: 1, z: 2 },
    geometry: {
      generatorKey: 'road_straight_wide',
      materialPresetIds: ['road'],
      pivot: 'bottom_center_anchor',
      subdivisionY: 0.25,
      supportsInstancing: false,
    },
    allowedRotations: [0, 90, 180, 270],
    allowMirroring: false,
    connectors: [
      {
        id: 'road_in_0',
        localCell: { x: 0, y: 0, z: 0 },
        direction: '-z',
        connectorType: 'road',
        profile: 'road_wide_3_2m',
        elevationOffset: 0.25,
        width: 3.2,
        edgeProfile: { shape: 'road_bed', samples: [0.25, 0.25, 0.25] },
        compatibilityTags: ['road_3_2m'],
        required: true,
      },
      {
        id: 'road_out_0',
        localCell: { x: 0, y: 0, z: 1 },
        direction: '+z',
        connectorType: 'road',
        profile: 'road_wide_3_2m',
        elevationOffset: 0.25,
        width: 3.2,
        edgeProfile: { shape: 'road_bed', samples: [0.25, 0.25, 0.25] },
        compatibilityTags: ['road_3_2m'],
        required: true,
      },
    ],
    routePorts: [
      {
        id: 'entry_south',
        localPos: { x: 1, y: 0.25, z: -1 },
        directionXZ: { x: 0, z: -1 },
        tangent: { x: 0, y: 0, z: 1 },
        elevationMeters: 0.25,
        widthMeters: 3.2,
        bankingRad: 0,
        intendedSpeedMetersPerSec: 18,
        bidirectional: true,
        connectsToPortIds: ['exit_north'],
      },
      {
        id: 'exit_north',
        localPos: { x: 1, y: 0.25, z: 3 },
        directionXZ: { x: 0, z: 1 },
        tangent: { x: 0, y: 0, z: 1 },
        elevationMeters: 0.25,
        widthMeters: 3.2,
        bankingRad: 0,
        intendedSpeedMetersPerSec: 18,
        bidirectional: true,
        connectsToPortIds: ['entry_south'],
      },
    ],
    surfaceProfiles: [DEFAULT_SURFACE_PROFILES.road],
    collision: {
      kind: 'spline_road',
      walkable: true,
      boxes: [{ center: { x: 1, y: 0.125, z: 1 }, size: { x: 4, y: 0.25, z: 4 }, kind: 'solid' }],
    },
    gameplay: {
      recommendedShapes: ['sphere'],
      isWalkableSurface: true,
      supportsCheckpoints: true,
      supportsSpawnOrGoal: true,
      minSpeedRecommended: 12,
    },
    biomeTags: ['speed_road'],
    semanticTags: ['road', 'straight'],
    weight: 6,
    variants: [{ id: 'base', weight: 1 }],
  };
}

describe('Sistema 1 — Auditoria e Fundação Espacial dos Tiles 3D', () => {
  it('regista linha de base dimensional e física real do Solve-Me', () => {
    expect(ENGINE_AUDIT_BASELINE.unitConvention).toBe('1_three_unit_equals_1_meter');
    expect(PRESERVED_LEGACY_ROOMS).toEqual([
      'room0_vazio',
      'room1_1km2',
      'room2_ascent',
      'room3_secret',
    ]);
    expect(SHAPE_BASELINE_METRICS.sphere.widthMeters).toBe(1.44);
    expect(SHAPE_BASELINE_METRICS.triangle.heightMeters).toBe(1.56);
    expect(SHAPE_BASELINE_METRICS.cube.theoreticalMaxJumpHeightMeters).toBeGreaterThanOrEqual(1.7);
    expect(SHAPE_BASELINE_METRICS.star.theoreticalMaxJumpHeightMeters).toBeLessThanOrEqual(3.6);
  });

  it('converte coordenadas de grelha 2x1x2 e aplica subdivisão vertical sub-métrica', () => {
    const cell = { x: 4, y: 2, z: -3 };
    const world = gridToWorldAnchor(cell, DEFAULT_GRID_SETTINGS);
    expect(world).toEqual({ x: 9, y: 2, z: -5 });
    expect(worldToGridCell(world, DEFAULT_GRID_SETTINGS)).toEqual(cell);

    expect(snapVerticalSubdivision(1.37, 0.25)).toBe(1.25);
    expect(snapVerticalSubdivision(1.38, 0.25)).toBe(1.5);
    expect(snapVerticalSubdivision(0.74, 0.5)).toBe(0.5);
  });

  it('mantém equivalência matemática exata entre rotateVec3Y e Three.js applyAxisAngle', () => {
    const rotations: QuarterTurn[] = [0, 90, 180, 270];
    const axisY = new THREE.Vector3(0, 1, 0);
    const sample = { x: 3.5, y: 1.25, z: -1.5 };

    for (const rot of rotations) {
      const custom = rotateVec3Y(sample, rot);
      const threeVec = new THREE.Vector3(sample.x, sample.y, sample.z).applyAxisAngle(
        axisY,
        quarterTurnToRadians(rot)
      );
      expect(custom.x).toBeCloseTo(threeVec.x, 6);
      expect(custom.y).toBeCloseTo(threeVec.y, 6);
      expect(custom.z).toBeCloseTo(threeVec.z, 6);
    }

    expect(rotateDirection6('+x', 90)).toBe('-z');
    expect(rotateDirection6('-z', 90)).toBe('-x');
    expect(rotateDirection6('+z', 180)).toBe('-z');
    expect(rotateDirection6('+y', 270)).toBe('+y');
  });

  it('reserva e liberta módulos multi-célula atomicamente sem permitir sobreposição parcial', () => {
    const grid = new GridOccupancyMap({ x: 16, y: 8, z: 16 });
    const island = makeFloatingIsland3x2x3();

    const reserved = grid.reserve('island_A', { x: 4, y: 2, z: 4 }, island.footprint, 0);
    expect(reserved).toBe(true);
    expect(grid.occupiedCellCount).toBe(18); // 3 * 2 * 3

    // Tenta sobrepor uma peça 1x1x1 dentro da célula interior (5, 3, 5)
    const overlapCheck = grid.canPlace({ x: 5, y: 3, z: 5 }, { x: 1, y: 1, z: 1 }, 0);
    expect(overlapCheck.ok).toBe(false);
    expect(overlapCheck.conflictingInstanceId).toBe('island_A');

    // Liberta atomicamente todas as 18 células (backtracking)
    const freed = grid.release('island_A');
    expect(freed).toHaveLength(18);
    expect(grid.occupiedCellCount).toBe(0);
    expect(grid.getOccupantAt({ x: 5, y: 3, z: 5 })).toBeNull();
  });

  it('transforma footprint assimétrica, conectores, RoutePorts e declives ao rodar em 90°', () => {
    const slope = makeSubMetricSlopeTile();
    const rotated = buildRotatedTileView(slope, 90);

    // +Z roda para +X sob rotação +90° (right-handed Y: (0,0,1) -> (1,0,0))
    const highConn = rotated.connectors.find((c) => c.id === 'high_pz')!;
    expect(highConn.direction).toBe('+x');
    expect(rotated.slopeElevation?.upDirectionXZ.x).toBeCloseTo(1, 6);
    expect(rotated.slopeElevation?.upDirectionXZ.z).toBeCloseTo(0, 6);

    const asymFootprint = { x: 3, y: 1, z: 2 };
    const rot90 = rotateGridOffset({ x: 2, y: 0, z: 1 }, 90);
    expect(rot90).toEqual({ x: 1, y: 0, z: -2 });
    const exterior = getExteriorBoundaryFaces(asymFootprint, 0);
    // 3x1x2 tem 2 faces Y por célula (12) + perímetro XZ (2*(3+2)=10) = 22 faces exteriores
    expect(exterior).toHaveLength(22);
  });

  it('valida compatibilidade recíproca, perfis de borda sub-métricos e RoutePorts', () => {
    const grass = makeFlatGrassTile();
    const slope = makeSubMetricSlopeTile();
    const road = makeRoadStraight2x1x2();

    const grassView0 = buildRotatedTileView(grass, 0);
    const slopeView0 = buildRotatedTileView(slope, 0);
    const slopeView90 = buildRotatedTileView(slope, 90);

    // Relva em (0,0,0) liga-se a declive em (0,0,1) pela face +Z/-Z a 0.5m
    const okNeighbor = validateAdjacentTiles({ x: 0, y: 0, z: 0 }, grassView0, { x: 0, y: 0, z: 1 }, slopeView0);
    expect(okNeighbor.compatible).toBe(true);
    expect(okNeighbor.checkedFaces).toBe(1);

    // Dois declives lado a lado na mesma direção (+X de um encosta a -X do outro): [0.5,0.75,1.0] vs espelho [1.0,0.75,0.5]
    const sideSlopeOk = validateAdjacentTiles({ x: 0, y: 0, z: 0 }, slopeView0, { x: 1, y: 0, z: 0 }, slopeView0);
    expect(sideSlopeOk.compatible).toBe(true);

    // Declive colocado de lado incompatível com relva plana: [0.5, 0.75, 1.0] vs [0.5, 0.5, 0.5]
    const sideMismatch = validateAdjacentTiles({ x: 0, y: 0, z: 0 }, slopeView0, { x: 1, y: 0, z: 0 }, grassView0);
    expect(sideMismatch.compatible).toBe(false);
    expect(sideMismatch.failures.length).toBeGreaterThan(0);

    // Declive rodado 90° em (1,0,0) expõe lado alto (+X) contra +X, não encaixa com slopeView0
    const rotatedSideBad = validateAdjacentTiles({ x: 0, y: 0, z: 0 }, slopeView0, { x: 1, y: 0, z: 0 }, slopeView90);
    expect(rotatedSideBad.compatible).toBe(false);

    // Conector obrigatório contra open_air deve falhar
    const airConn: TileConnector = {
      id: 'air',
      localCell: { x: 0, y: 0, z: 0 },
      direction: getOppositeDirection6('+z'),
      connectorType: 'air',
      profile: 'air',
      elevationOffset: 1.0,
      width: 2,
      edgeProfile: { shape: 'open_air', samples: [0, 0, 0] },
      compatibilityTags: [],
      required: false,
    };
    const requiredRoad = road.connectors[1];
    expect(areConnectorsCompatible(requiredRoad, airConn, DEFAULT_COMPATIBILITY_OPTIONS).compatible).toBe(false);

    // Continuidade de RoutePorts entre duas estradas 2x1x2 consecutivas ao longo de +Z (z=0 e z=2)
    const roadViewA = buildRotatedTileView(road, 0);
    const roadViewB = buildRotatedTileView(road, 0);
    const exitA = roadViewA.routePorts.find((p) => p.id === 'exit_north')!;
    const entryB = roadViewB.routePorts.find((p) => p.id === 'entry_south')!;
    const routeCheck = areRoutePortsConnected(exitA, { x: 0, y: 0, z: 0 }, entryB, { x: 0, y: 0, z: 2 });
    expect(routeCheck.connected).toBe(true);
    expect(routeCheck.distanceMeters).toBeCloseTo(0, 5);
    expect(routeCheck.directionDot).toBeCloseTo(-1, 5);

    // Estrada desalinhada falha no check de RoutePort
    const brokenRoute = areRoutePortsConnected(exitA, { x: 0, y: 0, z: 0 }, entryB, { x: 1, y: 0, z: 2 });
    expect(brokenRoute.connected).toBe(false);
  });

  it('regista definições no TileRegistry e rejeita conectores internos inválidos', () => {
    const registry = new TileRegistry();
    registry.registerAll([
      makeFlatGrassTile(),
      makeSubMetricSlopeTile(),
      makeFloatingIsland3x2x3(),
      makeRoadStraight2x1x2(),
    ]);
    expect(registry.size).toBe(4);
    expect(registry.getRotatedView('grass_flat_1x1', 180)).toBeDefined();

    const invalidTile = makeFloatingIsland3x2x3();
    invalidTile.id = 'broken_interior_connector';
    invalidTile.connectors.push({
      id: 'bad_internal',
      localCell: { x: 1, y: 0, z: 1 },
      direction: '+x', // célula (2,0,1) ainda está dentro da footprint 3x2x3!
      connectorType: 'platform',
      profile: 'bad',
      elevationOffset: 0,
      width: 2,
      edgeProfile: { shape: 'flat', samples: [0, 0, 0] },
      compatibilityTags: [],
      required: false,
    });
    expect(() => registry.register(invalidTile)).toThrow();
  });

  it('valida, serializa, analisa e migra LevelAsset v1 com fidelidade', () => {
    const level = createEmptyLevelAsset('tile_lab_proto', 'TileLab Protótipo', 9001);
    level.instances.push({
      instanceId: 'tile_01',
      tileId: 'grass_flat_1x1',
      anchorCell: { x: 4, y: 0, z: 4 },
      rotation: 90,
      locked: true,
      origin: 'manual',
    });

    expect(validateLevelAssetSchema(level)).toEqual([]);
    const json = serializeLevelAsset(level);
    const restored = parseLevelAsset(json);
    expect(restored.schemaVersion).toBe(LEVEL_ASSET_SCHEMA_VERSION);
    expect(restored.generationSettings.seed).toBe(9001);
    expect(restored.instances[0].locked).toBe(true);

    // Migração de versão legada 0 -> 1
    const migrated = parseLevelAsset(JSON.stringify({ schemaVersion: 0, id: 'old_map', name: 'Antigo' }));
    expect(migrated.schemaVersion).toBe(LEVEL_ASSET_SCHEMA_VERSION);
    expect(migrated.id).toBe('old_map');

    // Rejeita versão futura desconhecida e JSON inválido
    expect(() => parseLevelAsset('{ bad json')).toThrow();
    expect(() =>
      parseLevelAsset(JSON.stringify({ ...level, schemaVersion: 99 }))
    ).toThrow();
  });
});
