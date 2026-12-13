import { describe, expect, it } from 'vitest';
import { GridOccupancyMap } from '../core/Grid3D';
import { createEmptyLevelAsset, type TileInstance } from '../schema/LevelAsset';
import type { QuarterTurn } from '../schema/TileConnector';
import { solveAutoRotation } from '../adaptation/AutoRotationSolver';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';

/**
 * MISSION 01 — Auto-Rotação / Auto-Snap (testes de aceitação).
 *
 * Cenários com a estrada reta (conectores ±Z em rotação 0) e a curva 90°
 * (conectores -Z e +X em rotação 0) do catálogo Starter:
 *  - T1: mundo vazio → mantém a rotação do utilizador;
 *  - T2: vizinho exige ligação → encontra a rotação que liga;
 *  - T3: curva auto-orienta para o vizinho;
 *  - T4: rotação atual válida é preservada (controlo manual);
 *  - T5: impossível (sobreposição) → falha com razões, sem alteração;
 *  - T6: determinismo (mesma entrada → mesma saída).
 */

function makeWorld() {
  const registry = createStarterTileRegistry();
  const asset = createEmptyLevelAsset('test_auto_rotation', 'Auto-Rotation Tests');
  const occupancy = new GridOccupancyMap(asset.gridSettings.dimensions);
  const existing: TileInstance[] = [];

  const add = (tileId: string, x: number, z: number, rotation: QuarterTurn): TileInstance => {
    const def = registry.get(tileId);
    expect(def, `tile ${tileId} existe no catálogo`).toBeTruthy();
    const instanceId = `inst_${existing.length}`;
    const ok = occupancy.reserve(instanceId, { x, y: 0, z }, def!.footprint, rotation);
    expect(ok, `reserva de (${x},0,${z}) ${tileId} @${rotation}°`).toBe(true);
    const inst: TileInstance = {
      instanceId,
      tileId,
      anchorCell: { x, y: 0, z },
      rotation,
      variantId: 'base',
      locked: false,
      origin: 'manual',
    };
    existing.push(inst);
    return inst;
  };

  return { registry, occupancy, existing, add };
}

const STRAIGHT = 'road_straight_2x1x2';
const CURVE = 'road_curve_90_2x1x2';

describe('MISSION 01 — AutoRotationSolver (auto-snap de rotação)', () => {
  it('T1: mundo vazio mantém a rotação atual (não mexe no controlo manual)', () => {
    const w = makeWorld();
    const sol = solveAutoRotation({
      tileId: STRAIGHT,
      anchor: { x: 5, y: 0, z: 7 },
      currentRotation: 270,
      existing: w.existing,
      registry: w.registry,
      occupancy: w.occupancy,
    });
    expect(sol.rotation).toBe(270);
    expect(sol.autoRotated).toBe(false);
    expect(sol.currentWasValid).toBe(true);
    expect(sol.check.canPlace).toBe(true);
    expect(sol.tested).toEqual([270]); // barato: pára na atual válida
  });

  it('T2: reta vizinha → encontra a rotação que liga (90° bloqueado → 0°)', () => {
    const w = makeWorld();
    // Reta existente em (0,0,0) rotação 0: conectores ±Z → abre para (0,0,1).
    w.add(STRAIGHT, 0, 0, 0);
    // Candidata a sul: com rotação 90 os conectores ficam em ±X e o conector
    // obrigatório da existente fica sem par → bloqueada.
    const blocked = solveAutoRotation({
      tileId: STRAIGHT,
      anchor: { x: 0, y: 0, z: 2 },
      currentRotation: 90,
      existing: w.existing,
      registry: w.registry,
      occupancy: w.occupancy,
    });
    expect(blocked.currentWasValid).toBe(false);
    expect(blocked.autoRotated).toBe(true);
    expect(blocked.rotation).toBe(0);
    expect(blocked.check.canPlace).toBe(true);
    expect(blocked.check.checkedFaces).toBeGreaterThan(0);
  });

  it('T3: curva 90° auto-orienta para ligar ao vizinho do sul', () => {
    const w = makeWorld();
    w.add(STRAIGHT, 0, 0, 0); // abre em +Z para (0,0,1)
    // Curva com rotação 180: conector -Z aponta para longe → inválida.
    const sol = solveAutoRotation({
      tileId: CURVE,
      anchor: { x: 0, y: 0, z: 2 },
      currentRotation: 180,
      existing: w.existing,
      registry: w.registry,
      occupancy: w.occupancy,
    });
    expect(sol.autoRotated).toBe(true);
    expect(sol.rotation).toBe(0); // curva rot0: -Z encontra a reta, +X fica livre
    expect(sol.check.canPlace).toBe(true);
  });

  it('T4: rotação atual válida é preservada mesmo havendo alternativas', () => {
    const w = makeWorld();
    // Estrada distante (sem faces partilhadas) + âncora interior: todas as
    // rotações são válidas, mas a do utilizador tem de ganhar por ordem.
    // Nota: a rotação gira em torno do canto pivô da âncora — por isso a
    // âncora fica afastada das bordas para todas as rotações caberem.
    w.add(STRAIGHT, 0, 0, 0);
    const sol = solveAutoRotation({
      tileId: STRAIGHT,
      anchor: { x: 4, y: 0, z: 2 },
      currentRotation: 180,
      existing: w.existing,
      registry: w.registry,
      occupancy: w.occupancy,
    });
    expect(sol.currentWasValid).toBe(true);
    expect(sol.rotation).toBe(180);
    expect(sol.autoRotated).toBe(false);
    expect(sol.tested).toEqual([180]); // parou na atual válida (barato)
  });

  it('T5: impossível (sobreposição total) devolve falha com razões, sem alteração', () => {
    const w = makeWorld();
    w.add(STRAIGHT, 0, 0, 0);
    const sol = solveAutoRotation({
      tileId: STRAIGHT,
      anchor: { x: 0, y: 0, z: 0 }, // mesma célula da existente
      currentRotation: 0,
      existing: w.existing,
      registry: w.registry,
      occupancy: w.occupancy,
    });
    expect(sol.autoRotated).toBe(false);
    expect(sol.rotation).toBe(0);
    expect(sol.check.canPlace).toBe(false);
    expect(sol.check.occupancyOk).toBe(false);
    expect(sol.check.reasons.length).toBeGreaterThan(0);
    expect(sol.tested.length).toBe(4); // testou todas antes de desistir
  });

  it('T6: determinístico — mesma entrada → mesma saída', () => {
    const run = () => {
      const w = makeWorld();
      w.add(STRAIGHT, 0, 0, 0);
      return solveAutoRotation({
        tileId: CURVE,
        anchor: { x: 0, y: 0, z: 2 },
        currentRotation: 90,
        existing: w.existing,
        registry: w.registry,
        occupancy: w.occupancy,
      });
    };
    const a = run();
    const b = run();
    expect(a.rotation).toBe(b.rotation);
    expect(a.autoRotated).toBe(b.autoRotated);
    expect(a.tested).toEqual(b.tested);
    expect(a.check.checkedFaces).toBe(b.check.checkedFaces);
  });
});
