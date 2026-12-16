import { describe, expect, it } from 'vitest';
import { GridOccupancyMap } from '../core/Grid3D';
import { createEmptyLevelAsset, type TileInstance } from '../schema/LevelAsset';
import {
  canEraseInstance,
  HistoryStack,
  isCellLocked,
  partitionLockedForClear,
  reconcileInstances,
} from '../dev/designerAuthority';
import { createStarterTileRegistry, STARTER_TILES } from '../tiles/StarterTileCatalog';

function inst(
  instanceId: string,
  tileId: string,
  x: number,
  y: number,
  z: number,
  locked = false,
): TileInstance {
  return {
    instanceId,
    tileId,
    anchorCell: { x, y, z },
    rotation: 0,
    variantId: 'base',
    locked,
    origin: 'manual',
  };
}

describe('designerAuthority — locked / lockedCells (autoridade do designer)', () => {
  it('isCellLocked reconhece a célula exata (x, y, z)', () => {
    const cells = [{ x: 3, y: 1, z: 5 }];
    expect(isCellLocked(cells, { x: 3, y: 1, z: 5 })).toBe(true);
    expect(isCellLocked(cells, { x: 3, y: 2, z: 5 })).toBe(false);
    expect(isCellLocked(cells, { x: 4, y: 1, z: 5 })).toBe(false);
    expect(isCellLocked([], { x: 0, y: 0, z: 0 })).toBe(false);
  });

  it('canEraseInstance bloqueia peças locked com razão legível', () => {
    expect(canEraseInstance(undefined).ok).toBe(true);
    expect(canEraseInstance(inst('a', 'grass_flat_1x1', 0, 0, 0, false)).ok).toBe(true);
    const blocked = canEraseInstance(inst('b', 'grass_flat_1x1', 0, 0, 0, true));
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toContain('🔒');
  });

  it('partitionLockedForClear só preserva as bloqueadas', () => {
    const list = [
      inst('a', 'grass_flat_1x1', 0, 0, 0, true),
      inst('b', 'grass_flat_1x1', 1, 0, 0, false),
      inst('c', 'road_straight_1x1', 2, 0, 0, true),
    ];
    const { keep, removed } = partitionLockedForClear(list);
    expect(keep.map((i) => i.instanceId)).toEqual(['a', 'c']);
    expect(removed).toBe(1);
  });
});

describe('designerAuthority — reconcileInstances (relatório de descartes)', () => {
  const registry = createStarterTileRegistry();
  const asset = createEmptyLevelAsset('t', 'teste');
  const realId = STARTER_TILES[0].id;

  it('mantém instâncias válidas e reserva ocupação', () => {
    const occ = new GridOccupancyMap(asset.gridSettings.dimensions);
    const { valid, drops } = reconcileInstances([inst('a', realId, 0, 0, 0)], registry, occ);
    expect(valid).toHaveLength(1);
    expect(drops).toHaveLength(0);
    expect(occ.getOccupantAt({ x: 0, y: 0, z: 0 })).toBe('a');
  });

  it('reporta id desconhecido em vez de o engolir', () => {
    const occ = new GridOccupancyMap(asset.gridSettings.dimensions);
    const { valid, drops } = reconcileInstances([inst('x', 'peca_inexistente_999', 1, 0, 0)], registry, occ);
    expect(valid).toHaveLength(0);
    expect(drops).toHaveLength(1);
    expect(drops[0].reason).toBe('id_desconhecido');
    expect(drops[0].tileId).toBe('peca_inexistente_999');
  });

  it('reporta sobreposição (segunda peça na mesma célula)', () => {
    const occ = new GridOccupancyMap(asset.gridSettings.dimensions);
    const { valid, drops } = reconcileInstances(
      [inst('a', realId, 2, 0, 0), inst('b', realId, 2, 0, 0)],
      registry,
      occ,
    );
    expect(valid).toHaveLength(1);
    expect(drops).toHaveLength(1);
    expect(drops[0].reason).toBe('ocupacao');
    expect(drops[0].cell).toEqual({ x: 2, y: 0, z: 0 });
  });
});

describe('designerAuthority — HistoryStack (desfazer/refazer)', () => {
  it('undo devolve o estado anterior e redo reativa-o', () => {
    const h = new HistoryStack();
    expect(h.canUndo).toBe(false);
    h.push('estado1');
    expect(h.canUndo).toBe(true);
    expect(h.undo('estado2')).toBe('estado1');
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(true);
    expect(h.redo('estado3')).toBe('estado2');
    expect(h.canRedo).toBe(false);
    expect(h.undo('estado4')).toBe('estado3');
  });

  it('push limpa o redo (ramo novo apaga o futuro)', () => {
    const h = new HistoryStack();
    h.push('a');
    h.undo('b');
    expect(h.canRedo).toBe(true);
    h.push('c');
    expect(h.canRedo).toBe(false);
  });

  it('respeita o limite de profundidade (shift do mais antigo)', () => {
    const h = new HistoryStack(2);
    h.push('s1');
    h.push('s2');
    h.push('s3');
    expect(h.undo('atual')).toBe('s3');
    expect(h.undo('atual2')).toBe('s2');
    expect(h.undo('atual3')).toBeNull();
  });

  it('undo/redo sem estado devolvem null', () => {
    const h = new HistoryStack();
    expect(h.undo('x')).toBeNull();
    expect(h.redo('x')).toBeNull();
  });
});
