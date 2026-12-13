import { describe, expect, it } from 'vitest';
import {
  createDemoShowcaseLevelAsset,
  createStarterTileRegistry,
  GridOccupancyMap,
  parseLevelAsset,
  serializeLevelAsset,
  validateTilePlacementInWorld,
} from '../index';

describe('Sistema 2 — Construtor Dev & Mapa Demo S1–S2', () => {
  it('monta o circuito completo Demo S1–S2 com 100% de compatibilidade de conectores e ocupação multi-célula', () => {
    const registry = createStarterTileRegistry();
    const asset = createDemoShowcaseLevelAsset(registry);

    expect(asset.instances.length).toBeGreaterThanOrEqual(30);
    expect(asset.validation?.valid).toBe(true);

    // Revalida serialização JSON v1 -> desserialização
    const json = serializeLevelAsset(asset);
    const parsed = parseLevelAsset(json);
    expect(parsed.instances.length).toBe(asset.instances.length);

    // Tenta colocar uma peça em célula já ocupada -> deve bloquear
    const occ = new GridOccupancyMap(asset.gridSettings.dimensions);
    for (const inst of asset.instances) {
      const def = registry.get(inst.tileId)!;
      expect(occ.reserve(inst.instanceId, inst.anchorCell, def.footprint, inst.rotation)).toBe(true);
    }

    const blockedOverlap = validateTilePlacementInWorld(
      { tileId: 'grass_flat_1x1', anchor: { x: 2, y: 0, z: 2 }, rotation: 0 },
      asset.instances,
      registry,
      occ
    );
    expect(blockedOverlap.canPlace).toBe(false);
    expect(blockedOverlap.occupancyOk).toBe(false);
  });
});
