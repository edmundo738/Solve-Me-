// ═══════════════════════════════════════════════════════════════════════════
// MAPA ILHA DO VENTO — coerência do mapa de teste "Sonic × Mario".
//
// O construtor já lança erro se alguma peça violar ocupação/compatibilidade
// (validador real do motor). Este teste acrescenta:
//   M1 · o mapa constrói-se sem erro e tem spawn + meta;
//   M2 · a rota spawn→meta é continuidade jogável (saltos ≤1.5 m, ≤5.5 m);
//   M3 · nasce coerente com os adaptadores (terreno/estradas nada têm a fazer);
//   M4 · só usa peças do catálogo StarterTile (nada inventado).
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from 'vitest';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';
import { STARTER_TILES } from '../tiles/StarterTileCatalog';
import { planTerrainAdaptation } from '../terrain/TerrainAdaptation';
import { planRoadAdaptation } from '../roads/RoadGraph';
import {
  createWindIslandLevelAsset,
  WIND_ISLAND_ROUTE,
} from '../dev/WindIslandMapBuilder';

const registry = createStarterTileRegistry();

describe('M1 · a Ilha do Vento constrói-se com o validador real', () => {
  it('não lança erros e tem spawn + meta', () => {
    const asset = createWindIslandLevelAsset(registry);
    expect(asset.instances.length).toBeGreaterThan(120);
    const spawns = asset.instances.filter((i) => i.tileId === 'gameplay_checkpoint_pad_1x1');
    const goals = asset.instances.filter((i) => i.tileId === 'gameplay_socket_pad_1x1');
    expect(spawns).toHaveLength(1); // spawn único → sem ambiguidade
    expect(goals).toHaveLength(1);
    expect(asset.validation?.valid).toBe(true);
  });
});

describe('M2 · a rota é jogável (envelope do pior formato: cubo)', () => {
  it('cada passo consecutivo salta ≤1.5 m de subida e ≤5.5 m de distância', () => {
    const asset = createWindIslandLevelAsset(registry);
    const byCell = new Map<string, { tileId: string }>();
    for (const i of asset.instances) {
      byCell.set(`${i.anchorCell.x},${i.anchorCell.y},${i.anchorCell.z}`, { tileId: i.tileId });
    }
    for (let k = 0; k < WIND_ISLAND_ROUTE.length; k++) {
      const p = WIND_ISLAND_ROUTE[k];
      // a célula da rota existe no mapa (ou é uma pilha: stepA/stepB/coluna)
      const cell = byCell.get(`${p.x},${p.y},${p.z}`) ?? byCell.get(`${p.x},${p.y - 1},${p.z}`);
      expect(cell, `rota ${k}: célula (${p.x},${p.y},${p.z}) ausente`).toBeTruthy();
      if (k === 0) continue;
      const q = WIND_ISLAND_ROUTE[k - 1];
      const rise = p.top - q.top;
      const dist = Math.hypot((p.x - q.x) * 2, (p.z - q.z) * 2); // células de 2 m
      expect(rise, `rota ${k}: subida ${rise.toFixed(2)} m`).toBeLessThanOrEqual(1.5);
      expect(rise, `rota ${k}: desce ${rise.toFixed(2)} m (ok, mas não é salto)`).toBeGreaterThan(-2.5);
      if (rise > 0) {
        // salto: envelope do pior formato (cubo: 9.8 m/s, salto ≈1.75 m)
        expect(dist, `rota ${k}: distância do salto ${dist.toFixed(2)} m`).toBeLessThanOrEqual(5.5);
      } else {
        // passo contíguo no mesmo nível = corrida, não salto
        expect(dist, `rota ${k}: passo corrido ${dist.toFixed(2)} m`).toBeLessThanOrEqual(12);
      }
    }
    // a meta é o último ponto
    const last = WIND_ISLAND_ROUTE[WIND_ISLAND_ROUTE.length - 1];
    expect(byCell.get(`${last.x},${last.y},${last.z}`)?.tileId).toBe('gameplay_socket_pad_1x1');
    // o spawn é o primeiro
    const first = WIND_ISLAND_ROUTE[0];
    expect(byCell.get(`${first.x},${first.y},${first.z}`)?.tileId).toBe('gameplay_checkpoint_pad_1x1');
  });
});

describe('M3 · nasce coerente com os adaptadores', () => {
  it('terreno e estradas nascem no ponto fixo (nada a corrigir)', () => {
    const asset = createWindIslandLevelAsset(registry);
    const tp = planTerrainAdaptation(asset.instances, registry);
    expect(tp.changes).toEqual([]);
    expect(tp.unresolved).toEqual([]);
    const rp = planRoadAdaptation(asset.instances, registry);
    expect(rp.changes, rp.changes.map((c) => `${c.instanceId}:${c.tileId}@${c.rotation}`).join(',')).toEqual([]);
    expect(rp.additions).toEqual([]);
    expect(rp.removals).toEqual([]);
  });
});

describe('M4 · só peças do catálogo existente', () => {
  it('todas as peças vêm do StarterTileCatalog', () => {
    const known = new Set(STARTER_TILES.map((t) => t.id));
    const asset = createWindIslandLevelAsset(registry);
    for (const i of asset.instances) {
      expect(known.has(i.tileId), `peça inventada: ${i.tileId}`).toBe(true);
    }
  });
});
