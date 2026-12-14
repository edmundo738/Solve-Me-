import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  areRoutePortsConnected,
  buildRotatedTileView,
  buildRoadRibbonFromPoints,
  buildTileGeometryFromDefinition,
  createStarterTileRegistry,
  evaluatePresetHeight,
  generateTileDecorations,
  inspectGeometryIntegrity,
  rotateXZ,
  STARTER_TILES,
  validateAdjacentTiles,
  validateTileDefinition,
  type QuarterTurn,
  type TerrainPatchPreset,
} from '../index';

function transformLocalXZ(localX: number, localZ: number, rotation: QuarterTurn): { x: number; z: number } {
  // Alinha com Three.js mesh.rotation.y = quarterTurnToRadians(rotation)
  return rotateXZ(localX, localZ, rotation);
}

function sampleWorldSurfaceHeight(
  tileId: string,
  anchor: { x: number; y: number; z: number },
  rotation: QuarterTurn,
  worldX: number,
  worldZ: number
): number | null {
  const def = STARTER_TILES.find((t) => t.id === tileId)!;
  const built = buildTileGeometryFromDefinition(def);
  const wx0 = (anchor.x + 0.5) * 2;
  const wy0 = anchor.y * 1;
  const wz0 = (anchor.z + 0.5) * 2;
  const dx = worldX - wx0;
  const dz = worldZ - wz0;
  // Inversa da rotação Y (+θ) é rotação por (360 - θ)
  const invRot = ((360 - rotation) % 360) as QuarterTurn;
  const local = transformLocalXZ(dx, dz, invRot);
  const res = built.evaluateSurface(local.x, local.z);
  return res ? wy0 + res.heightMeters : null;
}

describe('Sistema 2 — P0: Laboratório de Conectores e Catálogo Inicial', () => {
  it('regista todas as 33 peças iniciais e valida definição + conectores', () => {
    const registry = createStarterTileRegistry();
    expect(registry.size).toBe(33);

    for (const tile of STARTER_TILES) {
      const errors = validateTileDefinition(tile);
      expect(errors, `${tile.id}: ${errors.join('; ')}`).toEqual([]);
    }
  });

  it('aceita conexões válidas entre relva, transições, terra, rocha e declives alinhados', () => {
    const reg = createStarterTileRegistry();
    const grass = buildRotatedTileView(reg.get('grass_flat_1x1')!, 0);
    const grassEdge0 = buildRotatedTileView(reg.get('grass_edge_1x1')!, 0);
    const grassEdge90 = buildRotatedTileView(reg.get('grass_edge_1x1')!, 90);
    const cornerOuter = buildRotatedTileView(reg.get('grass_corner_outer_1x1')!, 0);
    const cornerInner = buildRotatedTileView(reg.get('grass_corner_inner_1x1')!, 0);
    const transGD = buildRotatedTileView(reg.get('trans_grass_to_dirt_1x1')!, 0);
    const dirt = buildRotatedTileView(reg.get('dirt_flat_1x1')!, 0);
    const transDR = buildRotatedTileView(reg.get('trans_dirt_to_rock_1x1')!, 0);
    const rockLedge = buildRotatedTileView(reg.get('rock_ledge_1x1')!, 0);
    const slopeHalf = buildRotatedTileView(reg.get('grass_slope_half_1x1')!, 0);

    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 0 }, grass, { x: 0, y: 0, z: 1 }, transGD).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 1 }, transGD, { x: 0, y: 0, z: 2 }, dirt).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 2 }, dirt, { x: 0, y: 0, z: 3 }, transDR).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 3 }, transDR, { x: 0, y: 0, z: 4 }, rockLedge).compatible
    ).toBe(true);

    // Declive paralelo lado a lado + entrada pelo pé
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 0 }, grass, { x: 0, y: 0, z: 1 }, slopeHalf).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 1 }, slopeHalf, { x: 1, y: 0, z: 1 }, slopeHalf).compatible
    ).toBe(true);

    // Cantos exterior e interior com bordas de relva rotacionadas
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 1 }, grassEdge0, { x: 1, y: 0, z: 1 }, cornerOuter).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 1, y: 0, z: 0 }, grassEdge90, { x: 1, y: 0, z: 1 }, cornerOuter).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 0 }, cornerInner, { x: 1, y: 0, z: 0 }, grassEdge0).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 0 }, cornerInner, { x: 0, y: 0, z: 1 }, grassEdge90).compatible
    ).toBe(true);
  });

  it('aceita encaixe de estrada multi-célula + curva 90° + T-junction + ponte entre ilhas com RoutePorts alinhadas', () => {
    const reg = createStarterTileRegistry();
    const straight0 = buildRotatedTileView(reg.get('road_straight_2x1x2')!, 0);
    const curve0 = buildRotatedTileView(reg.get('road_curve_90_2x1x2')!, 0);
    const straight270 = buildRotatedTileView(reg.get('road_straight_2x1x2')!, 270);
    const tJunc0 = buildRotatedTileView(reg.get('road_t_junction_2x1x2')!, 0);
    const rampUp0 = buildRotatedTileView(reg.get('road_ramp_up_2x1x2')!, 0);

    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 0 }, straight0, { x: 0, y: 0, z: 2 }, curve0).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 2 }, curve0, { x: 3, y: 0, z: 2 }, straight270).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 0 }, tJunc0, { x: 0, y: 0, z: 2 }, rampUp0).compatible
    ).toBe(true);

    // Verifica continuidade exata de RoutePort entre curva e reta rotacionada
    const curveEast = curve0.routePorts.find((p) => p.id === 'east')!;
    const straightWest = straight270.routePorts.find((p) => p.id === 'north')!;
    const link = areRoutePortsConnected(
      curveEast,
      { x: 0, y: 0, z: 2 },
      straightWest,
      { x: 3, y: 0, z: 2 }
    );
    expect(link.connected).toBe(true);
    expect(link.distanceMeters).toBeLessThan(0.01);
    expect(link.directionDot).toBeCloseTo(-1, 5);

    // Ilha pequena <-> Ponte suspensa <-> Ilha grande
    const islandSmall = buildRotatedTileView(reg.get('platform_island_small_2x2x2')!, 0);
    const bridge = buildRotatedTileView(reg.get('bridge_suspended_2x1x1')!, 0);
    const islandLarge = buildRotatedTileView(reg.get('platform_island_large_3x2x3')!, 0);

    expect(
      validateAdjacentTiles({ x: 0, y: 0, z: 0 }, islandSmall, { x: 2, y: 0, z: 0 }, bridge).compatible
    ).toBe(true);
    expect(
      validateAdjacentTiles({ x: 2, y: 0, z: 0 }, bridge, { x: 4, y: 0, z: -1 }, islandLarge).compatible
    ).toBe(true);
  });

  it('rejeita explicitamente encaixes incompatíveis (inclinação oposta, desnível e conector obrigatório solto)', () => {
    const reg = createStarterTileRegistry();
    const grass = buildRotatedTileView(reg.get('grass_flat_1x1')!, 0);
    const slope0 = buildRotatedTileView(reg.get('grass_slope_half_1x1')!, 0);
    const slope180 = buildRotatedTileView(reg.get('grass_slope_half_1x1')!, 180);
    const road = buildRotatedTileView(reg.get('road_straight_2x1x2')!, 0);
    const jumpRamp180 = buildRotatedTileView(reg.get('road_jump_ramp_2x1x2')!, 180);

    // Declives lado a lado com sentidos opostos
    const sideMismatch = validateAdjacentTiles({ x: 0, y: 0, z: 0 }, slope0, { x: 1, y: 0, z: 0 }, slope180);
    expect(sideMismatch.compatible).toBe(false);

    // Topo do declive (1.0m) tentando encaixar diretamente em relva (0.5m)
    const heightMismatch = validateAdjacentTiles({ x: 0, y: 0, z: 0 }, slope0, { x: 0, y: 0, z: 1 }, grass);
    expect(heightMismatch.compatible).toBe(false);

    // Estrada obrigatória contra relva plana (sem conector de estrada)
    const roadBlocked = validateAdjacentTiles({ x: 0, y: 0, z: 0 }, road, { x: 0, y: 0, z: 2 }, grass);
    expect(roadBlocked.compatible).toBe(false);

    // Rampa de salto virada contra estrada no mesmo nível
    const jumpMismatch = validateAdjacentTiles({ x: 0, y: 0, z: 0 }, road, { x: 0, y: 0, z: 2 }, jumpRamp180);
    expect(jumpMismatch.compatible).toBe(false);
  });
});

describe('Sistema 2 — P1: Laboratório de Transições, Malhas Contínuas e Fonte Única de Verdade', () => {
  it('constrói geometria íntegra (posição finita, normais unitárias, UVs) para todas as 33 peças', () => {
    for (const tile of STARTER_TILES) {
      const built = buildTileGeometryFromDefinition(tile);
      const report = inspectGeometryIntegrity(built.geometry);
      expect(report.ok, `${tile.id}: ${report.errors.join('; ')}`).toBe(true);
      expect(report.triangleCount).toBeGreaterThanOrEqual(4);
      expect(built.materialSlots.length).toBeGreaterThanOrEqual(2);
      built.geometry.dispose();
    }
  });

  it('garante normais de topo (+Y) e normais das saias/laterais voltadas para fora (sem inversão de winding)', () => {
    const reg = createStarterTileRegistry();

    // Verifica grupo 0 (topo) em terreno, declive, estrada, curva e ponte
    for (const id of [
      'grass_flat_1x1',
      'grass_slope_half_1x1',
      'trans_grass_to_dirt_1x1',
      'road_straight_2x1x2',
      'road_curve_90_2x1x2',
      'road_t_junction_2x1x2',
      'bridge_suspended_2x1x1',
    ]) {
      const built = buildTileGeometryFromDefinition(reg.get(id)!);
      const pos = built.geometry.getAttribute('position');
      const idx = built.geometry.getIndex()!;
      const topGroup = built.geometry.groups[0];

      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const c = new THREE.Vector3();
      const cb = new THREE.Vector3();
      const ab = new THREE.Vector3();

      for (let k = topGroup.start; k < topGroup.start + topGroup.count; k += 3) {
        a.fromBufferAttribute(pos, idx.getX(k));
        b.fromBufferAttribute(pos, idx.getX(k + 1));
        c.fromBufferAttribute(pos, idx.getX(k + 2));
        cb.subVectors(c, b);
        ab.subVectors(a, b);
        cb.cross(ab).normalize();
        expect(cb.y, `${id} triângulo ${k} com normal invertida (${cb.y.toFixed(3)})`).toBeGreaterThan(0.5);
      }
      built.geometry.dispose();
    }

    // Verifica normais das 4 saias laterais de grass_flat_1x1 apontando para fora do bloco
    const flatBuilt = buildTileGeometryFromDefinition(reg.get('grass_flat_1x1')!);
    const fPos = flatBuilt.geometry.getAttribute('position');
    const fIdx = flatBuilt.geometry.getIndex()!;
    const skirtGroup = flatBuilt.geometry.groups[1];

    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const centroid = new THREE.Vector3();

    for (let k = skirtGroup.start; k < skirtGroup.start + skirtGroup.count; k += 3) {
      v0.fromBufferAttribute(fPos, fIdx.getX(k));
      v1.fromBufferAttribute(fPos, fIdx.getX(k + 1));
      v2.fromBufferAttribute(fPos, fIdx.getX(k + 2));
      e1.subVectors(v2, v1);
      e2.subVectors(v0, v1);
      const n = e1.cross(e2).normalize();
      centroid.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3);
      // Como o bloco está centrado em XZ=(0,0), o produto escalar centroid_XZ · n_XZ deve ser > 0
      const outwardDot = centroid.x * n.x + centroid.z * n.z;
      expect(outwardDot, `Saia invertida em (${centroid.x.toFixed(2)}, ${centroid.z.toFixed(2)})`).toBeGreaterThan(0.5);
    }
    flatBuilt.geometry.dispose();
  });

  it('garante costura de 0,000m nas fronteiras partilhadas e paridade malha ↔ avaliador analítico', () => {
    // 1. Paridade vértice-a-vértice no topo de todas as peças de terreno e estrada
    for (const tile of STARTER_TILES) {
      const built = buildTileGeometryFromDefinition(tile);
      const pos = built.geometry.getAttribute('position');
      const idx = built.geometry.getIndex()!;
      const topGroup = built.geometry.groups[0];
      const tested = new Set<number>();

      for (let k = topGroup.start; k < topGroup.start + topGroup.count; k++) {
        const vi = idx.getX(k);
        if (tested.has(vi)) continue;
        tested.add(vi);

        const x = pos.getX(vi);
        const y = pos.getY(vi);
        const z = pos.getZ(vi);
        const sampled = built.evaluateSurface(x, z);
        expect(sampled, `${tile.id} vértice (${x.toFixed(2)}, ${z.toFixed(2)}) sem cobertura`).not.toBeNull();
        expect(Math.abs(sampled!.heightMeters - y)).toBeLessThan(0.0015);
      }
      built.geometry.dispose();
    }

    // 2. Continuidade 0.000m nas bordas partilhadas entre pares críticos
    const pairs: Array<{
      aId: string;
      aAnchor: { x: number; y: number; z: number };
      aRot: QuarterTurn;
      bId: string;
      bAnchor: { x: number; y: number; z: number };
      bRot: QuarterTurn;
      samplesWorldXZ: Array<[number, number]>;
    }> = [
      {
        aId: 'grass_flat_1x1',
        aAnchor: { x: 0, y: 0, z: 0 },
        aRot: 0,
        bId: 'trans_grass_to_dirt_1x1',
        bAnchor: { x: 0, y: 0, z: 1 },
        bRot: 0,
        samplesWorldXZ: [
          [0.1, 2.0],
          [1.0, 2.0],
          [1.9, 2.0],
        ],
      },
      {
        aId: 'dirt_flat_1x1',
        aAnchor: { x: 0, y: 0, z: 0 },
        aRot: 0,
        bId: 'trans_dirt_to_rock_1x1',
        bAnchor: { x: 0, y: 0, z: 1 },
        bRot: 0,
        samplesWorldXZ: [
          [0.1, 2.0],
          [1.0, 2.0],
          [1.9, 2.0],
        ],
      },
      {
        aId: 'grass_edge_1x1',
        aAnchor: { x: 0, y: 0, z: 1 },
        aRot: 0,
        bId: 'grass_corner_outer_1x1',
        bAnchor: { x: 1, y: 0, z: 1 },
        bRot: 0,
        samplesWorldXZ: [
          [2.0, 2.05],
          [2.0, 3.0],
          [2.0, 3.95],
        ],
      },
      {
        aId: 'grass_corner_inner_1x1',
        aAnchor: { x: 0, y: 0, z: 0 },
        aRot: 0,
        bId: 'grass_edge_1x1',
        bAnchor: { x: 0, y: 0, z: 1 },
        bRot: 90,
        samplesWorldXZ: [
          [0.05, 2.0],
          [1.0, 2.0],
          [1.95, 2.0],
        ],
      },
      {
        aId: 'platform_island_small_2x2x2',
        aAnchor: { x: 0, y: 0, z: 0 },
        aRot: 0,
        bId: 'bridge_suspended_2x1x1',
        bAnchor: { x: 2, y: 0, z: 0 },
        bRot: 0,
        samplesWorldXZ: [
          [4.0, 0.25],
          [4.0, 1.0],
          [4.0, 1.75],
        ],
      },
    ];

    for (const pair of pairs) {
      for (const [wx, wz] of pair.samplesWorldXZ) {
        const hA = sampleWorldSurfaceHeight(pair.aId, pair.aAnchor, pair.aRot, wx, wz);
        const hB = sampleWorldSurfaceHeight(pair.bId, pair.bAnchor, pair.bRot, wx, wz);
        expect(hA, `${pair.aId} em (${wx},${wz})`).not.toBeNull();
        expect(hB, `${pair.bId} em (${wx},${wz})`).not.toBeNull();
        expect(Math.abs(hA! - hB!)).toBeLessThan(0.0005);
      }
    }
  });

  it('calibra as amostras de borda no catálogo para coincidir com TransitionBuilder (< 0.01m)', () => {
    const presetsToCheck: Array<{ id: string; preset: TerrainPatchPreset }> = [
      { id: 'grass_edge_1x1', preset: 'grass_edge' },
      { id: 'grass_corner_outer_1x1', preset: 'grass_corner_outer' },
      { id: 'grass_corner_inner_1x1', preset: 'grass_corner_inner' },
      { id: 'grass_slope_half_1x1', preset: 'grass_slope_half' },
      { id: 'grass_slope_full_1x1', preset: 'grass_slope_full' },
    ];

    for (const { id, preset } of presetsToCheck) {
      const def = STARTER_TILES.find((t) => t.id === id)!;
      for (const conn of def.connectors) {
        // Mapeia [esq, centro, dir] olhando para fora de cada face
        const pts: Array<[number, number]> =
          conn.direction === '-z'
            ? [
                [-1, -1],
                [0, -1],
                [1, -1],
              ]
            : conn.direction === '+z'
              ? [
                  [1, 1],
                  [0, 1],
                  [-1, 1],
                ]
              : conn.direction === '+x'
                ? [
                    [1, -1],
                    [1, 0],
                    [1, 1],
                  ]
                : [
                    [-1, 1],
                    [-1, 0],
                    [-1, -1],
                  ];

        pts.forEach(([lx, lz], i) => {
          const h = evaluatePresetHeight(preset, def.footprint, 2, lx, lz)!;
          expect(
            Math.abs(h - conn.edgeProfile.samples[i]),
            `${id}.${conn.id}[${i}] esperava ${h.toFixed(4)}, tem ${conn.edgeProfile.samples[i]}`
          ).toBeLessThan(0.01);
        });
      }
    }
  });

  it('constrói estrada spline contínua em curva S com banking e decoração determinística segura', () => {
    const ribbon = buildRoadRibbonFromPoints(
      [
        { position: { x: 0, y: 0.25, z: 0 }, widthMeters: 3.2, bankingRad: 0, intendedSpeedMetersPerSec: 18 },
        { position: { x: 2, y: 0.5, z: 4 }, widthMeters: 3.2, bankingRad: -0.18, intendedSpeedMetersPerSec: 18 },
        { position: { x: 6, y: 0.9, z: 8 }, widthMeters: 3.2, bankingRad: 0.18, intendedSpeedMetersPerSec: 18 },
        { position: { x: 8, y: 1.0, z: 12 }, widthMeters: 3.6, bankingRad: 0, intendedSpeedMetersPerSec: 20 },
      ],
      { segments: 32 }
    );

    const report = inspectGeometryIntegrity(ribbon.geometry);
    expect(report.ok).toBe(true);
    expect(ribbon.samples.length).toBe(33);
    expect(ribbon.samples[32].distanceAlong).toBeGreaterThan(13);
    ribbon.geometry.dispose();

    // Decoração determinística
    const decA = generateTileDecorations({
      seed: 4242,
      cell: { x: 3, y: 0, z: 5 },
      tileId: 'grass_flat_1x1',
      worldCenter: { x: 7, y: 0, z: 11 },
      surfaceHeight: 0.5,
      density: 0.8,
    });
    const decB = generateTileDecorations({
      seed: 4242,
      cell: { x: 3, y: 0, z: 5 },
      tileId: 'grass_flat_1x1',
      worldCenter: { x: 7, y: 0, z: 11 },
      surfaceHeight: 0.5,
      density: 0.8,
    });
    expect(decA).toEqual(decB);
    expect(decA.length).toBeGreaterThan(0);

    // Nunca coloca decoração em estradas, pontes, água nem pads de gameplay
    for (const blocked of ['road_straight_2x1x2', 'water_shore_1x1', 'bridge_suspended_2x1x1', 'gameplay_socket_pad_1x1']) {
      expect(
        generateTileDecorations({
          seed: 4242,
          cell: { x: 1, y: 0, z: 1 },
          tileId: blocked,
          worldCenter: { x: 3, y: 0, z: 3 },
          surfaceHeight: 0.5,
          density: 1,
        })
      ).toEqual([]);
    }
  });
});
