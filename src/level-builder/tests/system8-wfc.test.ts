// ═══════════════════════════════════════════════════════════════════════════
// MISSÃO WFC — Wave Function Collapse real sobre o catálogo
//
// 14 cenários: núcleo sintético (min-entropia, propagação, retrocesso
// recuperado, retrocesso esgotado, orçamento) + casamento com o catálogo
// (determinismo, validade pelo validador REAL do motor, fronteira com peças
// existentes, células ocupadas, limites, pureza, estabilidade com os
// planos de adaptação de terreno/estradas, desempenho, conjunto padrão).
//
// Corre com: npm test · sem WebGL, sem DOM.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from 'vitest';
import {
  WFC_DIRS,
  createRng,
  solveWfcCore,
  solveWfcRegion,
  wfcDefaultTileIds,
  type WfcCoreGrid,
} from '../wfc/WfcSolver';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';
import { validateAdjacentTiles } from '../core/TileCompatibility';
import { planTerrainAdaptation } from '../terrain/TerrainAdaptation';
import { planRoadAdaptation } from '../roads/RoadGraph';
import type { TileInstance } from '../schema/LevelAsset';

const registry = createStarterTileRegistry();

/** RNG fixo para forçar escolhas conhecidas nos testes sintéticos. */
function constRng(v: number): () => number {
  return () => v;
}

/** Constrói a matriz compat[d][a*n+b] a partir de pares permitidos. */
function buildCompat(
  n: number,
  perDir: Array<Array<[number, number]>>,
): Uint8Array[] {
  return perDir.map((pairs) => {
    const arr = new Uint8Array(n * n);
    for (const [a, b] of pairs) {
      arr[a * n + b] = 1;
      arr[b * n + a] = 1; // simétrico (a face é julgada nos dois sentidos)
    }
    return arr;
  });
}

// ── 1. Mínima entropia ─────────────────────────────────────────────────────
describe('W1 · observação de mínima entropia', () => {
  it('a célula com menos opções colapsa primeiro', () => {
    const n = 3;
    // grade2×1 horizontal → arestas em +x (d2) e espelho −x (d3);
    // opção0 casa com tudo (a fronteira é que decide a ordem)
    const pairs: Array<[number, number]> = [
      [0, 0],
      [0, 1],
      [0, 2],
    ];
    const compat = buildCompat(n, [[], [], pairs, pairs]);
    const grid: WfcCoreGrid = {
      width: 2,
      height: 1,
      waves: [[0], [0, 1, 2]],
      compat,
      n,
      weights: [1, 1, 1],
    };
    const out = solveWfcCore(grid, constRng(0.5));
    expect(out.ok).toBe(true);
    expect(out.collapseOrder[0]).toBe(0); // célula0 (1 opção) antes da célula1 (3)
    expect([0, 1, 2]).toContain(out.assigned[1]);
  });
});

// ── 2. Propagação pura (sem escolhas) ──────────────────────────────────────
describe('W2 · a propagação decide sozinha', () => {
  it('domínio unitário do vizinho restringe o outro a0', () => {
    const n = 3;
    const pairs: Array<[number, number]> = [
      [0, 0],
      [1, 1],
      [2, 2],
    ];
    const compat = buildCompat(n, [[], [], pairs, pairs]);
    const grid: WfcCoreGrid = {
      width: 2,
      height: 1,
      waves: [[0], [0, 1, 2]],
      compat,
      n,
      weights: [1, 1, 1],
    };
    const out = solveWfcCore(grid, constRng(0.5));
    expect(out.ok).toBe(true);
    expect(out.assigned[1]).toBe(0); // sem escolha: só o par (0,0) sobrevive
    expect(out.backtracks).toBe(0);
  });
});

// ── 3. Retrocesso recuperado ───────────────────────────────────────────────
describe('W3 · a primeira escolha falha → retrocesso recupera', () => {
  // 2×2: A(0,0) B(1,0) C(0,1) D(1,1); domínios A=[0,1], B/C/D=[2,3].
  // A=0 força B=2 → D=2 → C=2 → exige A=1 (contradição). A=1 tem solução.
  const n = 4;
  const AB: Array<[number, number]> = [
    [0, 2],
    [1, 2],
    [1, 3],
  ];
  const BD: Array<[number, number]> = [
    [2, 2],
    [3, 3],
  ];
  const DC: Array<[number, number]> = [
    [2, 2],
    [3, 3],
  ];
  const CA: Array<[number, number]> = [
    [2, 1],
    [3, 0],
    [3, 1],
  ];
  // direções: 0=+z (A↔C, B↔D), 2=+x (A↔B, C↔D)
  const dirZ = [...CA, ...BD]; // +z: A↔C e B↔D (espelho automático por simetria)
  const dirX = [...AB, ...DC]; // +x: A↔B e C↔D
  const compat = buildCompat(n, [dirZ, dirZ, dirX, dirX]);
  const grid: WfcCoreGrid = {
    width: 2,
    height: 2,
    waves: [
      [0, 1], // A
      [2, 3], // B
      [2, 3], // C
      [2, 3], // D
    ],
    compat,
    n,
    weights: [1, 1, 1, 1],
  };
  it('a primeira escolha falha → exatamente um retrocesso recupera', () => {
    // rng=0: desempate escolhe a primeira célula (A) e o primeiro valor (0)
    const out = solveWfcCore(grid, constRng(0), 50);
    expect(out.ok).toBe(true);
    expect(out.backtracks).toBe(1); // exatamente um retrocesso (A: 0→1)
    expect(out.assigned[0]).toBe(1); // A resolve com1
  });
});

// ── 4. Retrocesso esgotado + orçamento ─────────────────────────────────────
describe('W4 · insatisfatível → esgota retrocessos; orçamento limita', () => {
  // Blocos disjuntos por célula (n=8): A={0,1} B={2,3} C={4,5} D={6,7}.
  // Arestas: A=B, B=D, D=C (iguais) e C≠A → 4-ciclo inconsistente
  // (A=B=D=C com C≠A não tem solução), mas a consistência de arcos passa
  // à entrada → a contradição só aparece depois da primeira escolha.
  const n = 8;
  const AB: Array<[number, number]> = [
    [0, 2],
    [1, 3],
  ];
  const BD: Array<[number, number]> = [
    [2, 6],
    [3, 7],
  ];
  const DC: Array<[number, number]> = [
    [6, 4],
    [7, 5],
  ];
  const CA: Array<[number, number]> = [
    [4, 1],
    [5, 0],
  ];
  const dirZ = [...CA, ...BD];
  const dirX = [...AB, ...DC];
  const compat = buildCompat(n, [dirZ, dirZ, dirX, dirX]);
  const mkGrid = (): WfcCoreGrid => ({
    width: 2,
    height: 2,
    waves: [[0, 1], [2, 3], [4, 5], [6, 7]],
    compat,
    n,
    weights: [1, 1, 1, 1],
  });

  it('problema sem solução devolve ok:false depois de retroceder', () => {
    const out = solveWfcCore(mkGrid(), constRng(0), 50);
    expect(out.ok).toBe(false);
    expect(out.reason).toContain('contradição sem retrocesso');
    expect(out.backtracks).toBeGreaterThan(0); // tentou a alternativa de A
  });

  it('maxBacktracks=0 corta na primeira tentativa (orçamento)', () => {
    const out = solveWfcCore(mkGrid(), constRng(0), 0);
    expect(out.ok).toBe(false);
    expect(out.reason).toContain('limite de retrocessos');
    expect(out.backtracks).toBe(1);
  });
});

// ── 5. Determinismo do núcleo ──────────────────────────────────────────────
describe('W5 · RNG semeado é determinístico', () => {
  it('mesma seed → mesma sequência', () => {
    const a = createRng(1234);
    const b = createRng(1234);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
    const c = createRng(1235);
    expect(createRng(1234)()).not.toBe(c());
  });
});

// ── 6. Conjunto padrão do catálogo ─────────────────────────────────────────
describe('W6 · conjunto padrão: 1×1×1 de terreno/caminho', () => {
  it('inclui relva/transições/caminhos; exclui estradas, gameplay e pontes', () => {
    const ids = wfcDefaultTileIds(registry);
    expect(ids).toContain('grass_flat_1x1');
    expect(ids).toContain('trans_grass_to_dirt_1x1');
    expect(ids).toContain('dirt_path_1x1');
    expect(ids).toContain('rock_ledge_1x1');
    expect(ids).not.toContain('road_straight_2x1x2'); // 2×2
    expect(ids).not.toContain('gameplay_socket_pad_1x1'); // gameplay
    expect(ids).not.toContain('bridge_suspended_2x1x1'); // ponte
    expect(ids).not.toContain('dirt_path_bridge_1x1'); // categoria terrain_dirt!
    expect(ids.filter((i) => i.includes('bridge'))).toEqual([]);
    expect(ids).not.toContain('platform_island_small_2x2x2'); // ilha
    // todas as entradas são mesmo 1×1×1
    for (const id of ids) {
      const def = registry.get(id)!;
      expect(def.footprint).toEqual({ x: 1, y: 1, z: 1 });
    }
  });
});

// ── 7. Região 8×8: validade REAL + determinismo ────────────────────────────
describe('W7 · região 8×8 preenchida é válida e determinística', () => {
  const opts = { registry, minX: 0, maxX: 7, minZ: 0, maxZ: 7, seed: 42 };

  it('todas as faces vizinham passam no validador do motor', () => {
    const r = solveWfcRegion(opts);
    expect(r.ok).toBe(true);
    expect(r.placements).toHaveLength(64);
    const byCell = new Map<string, (typeof r.placements)[number]>();
    for (const p of r.placements) byCell.set(`${p.anchor.x},${p.anchor.z}`, p);
    for (const p of r.placements) {
      const va = registry.getRotatedView(p.tileId, p.rotation)!;
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
      ]) {
        const q = byCell.get(`${p.anchor.x + dx},${p.anchor.z + dz}`);
        if (!q) continue;
        const vb = registry.getRotatedView(q.tileId, q.rotation)!;
        const res = validateAdjacentTiles(p.anchor, va, q.anchor, vb);
        expect(
          res.compatible,
          `(${p.anchor.x},${p.anchor.z})[${p.tileId}] ↔ (${q.anchor.x},${q.anchor.z})[${q.tileId}]: ${res.failures[0] ?? ''}`
        ).toBe(true);
      }
    }
  });

  it('mesma seed → mesmo resultado; seed diferente → resultado diferente', () => {
    const a = solveWfcRegion(opts);
    const b = solveWfcRegion(opts);
    expect(JSON.stringify(a.placements)).toBe(JSON.stringify(b.placements));
    const c = solveWfcRegion({ ...opts, seed: 43 });
    expect(JSON.stringify(c.placements)).not.toBe(JSON.stringify(a.placements));
  });
});

// ── 8. Fronteira: peça existente restringe a borda ─────────────────────────
describe('W8 · fronteira com peça existente (regra real)', () => {
  it('a célula junto a terra existente só recebe opções compatíveis com ela', () => {
    const neighbors: TileInstance[] = [
      {
        instanceId: 'ext0',
        tileId: 'dirt_flat_1x1',
        anchorCell: { x: -1, y: 0, z: 2 },
        rotation: 0,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      },
    ];
    const r = solveWfcRegion({
      registry,
      minX: 0,
      maxX: 3,
      minZ: 0,
      maxZ: 3,
      seed: 7,
      neighbors,
    });
    expect(r.ok).toBe(true);
    const edge = r.placements.find((p) => p.anchor.x === 0 && p.anchor.z === 2)!;
    expect(edge).toBeTruthy();
    const va = registry.getRotatedView(edge.tileId, edge.rotation)!;
    const vb = registry.getRotatedView('dirt_flat_1x1', 0)!;
    const res = validateAdjacentTiles(edge.anchor, va, { x: -1, y: 0, z: 2 }, vb);
    expect(res.compatible, res.failures[0] ?? '').toBe(true);
  });
});

// ── 9. Células ocupadas não são geradas ────────────────────────────────────
describe('W9 · peça existente dentro da região é respeitada', () => {
  it('não gera por cima e as vizinhas validam contra ela', () => {
    const neighbors: TileInstance[] = [
      {
        instanceId: 'in0',
        tileId: 'grass_flat_1x1',
        anchorCell: { x: 2, y: 0, z: 2 },
        rotation: 0,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      },
    ];
    const r = solveWfcRegion({
      registry,
      minX: 0,
      maxX: 4,
      minZ: 0,
      maxZ: 4,
      seed: 9,
      neighbors,
    });
    expect(r.ok).toBe(true);
    expect(r.placements.some((p) => p.anchor.x === 2 && p.anchor.z === 2)).toBe(false);
    expect(r.placements).toHaveLength(24); // 25 − 1 ocupada
    const va = registry.getRotatedView('grass_flat_1x1', 0)!;
    for (const p of r.placements) {
      const dx = p.anchor.x - 2;
      const dz = p.anchor.z - 2;
      if (Math.abs(dx) + Math.abs(dz) !== 1) continue;
      const vb = registry.getRotatedView(p.tileId, p.rotation)!;
      const res = validateAdjacentTiles(p.anchor, vb, { x: 2, y: 0, z: 2 }, va);
      expect(res.compatible, `vizinha (${p.anchor.x},${p.anchor.z}) vs ocupada: ${res.failures[0] ?? ''}`).toBe(true);
    }
  });
});

// ── 10. Limites ────────────────────────────────────────────────────────────
describe('W10 · limites de região', () => {
  it('região vazia e região gigante falham com razão', () => {
    const bad = solveWfcRegion({ registry, minX: 5, maxX: 4, minZ: 0, maxZ: 3, seed: 1 });
    expect(bad.ok).toBe(false);
    expect(bad.stats.reason).toContain('inválida');
    const huge = solveWfcRegion({ registry, minX: 0, maxX: 40, minZ: 0, maxZ: 40, seed: 1 });
    expect(huge.ok).toBe(false);
    expect(huge.stats.reason).toContain('demasiado grande');
  });
});

// ── 11. Pureza ─────────────────────────────────────────────────────────────
describe('W11 · o solver é puro', () => {
  it('não muta os vizinhos de entrada', () => {
    const neighbors: TileInstance[] = [
      {
        instanceId: 'p0',
        tileId: 'grass_flat_1x1',
        anchorCell: { x: -1, y: 0, z: 0 },
        rotation: 0,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      },
    ];
    const before = JSON.stringify(neighbors);
    solveWfcRegion({ registry, minX: 0, maxX: 3, minZ: 0, maxZ: 3, seed: 3, neighbors });
    expect(JSON.stringify(neighbors)).toBe(before);
  });
});

// ── 12. Estabilidade com os planos de adaptação ────────────────────────────
describe('W12 · a adaptação de terreno/estradas não tem nada a fazer', () => {
  it('plano de terreno vazio; plano de estradas estável à1ª aplicação', () => {
    const r = solveWfcRegion({ registry, minX: 0, maxX: 7, minZ: 0, maxZ: 7, seed: 11 });
    expect(r.ok).toBe(true);
    const instances: TileInstance[] = r.placements.map((p) => ({
      instanceId: p.instanceId,
      tileId: p.tileId,
      anchorCell: { ...p.anchor },
      rotation: p.rotation,
      variantId: 'base',
      locked: false,
      origin: 'manual',
    }));

    // terreno: WFC já garante pares válidos → nada a adaptar
    const tp = planTerrainAdaptation(instances, registry);
    expect(tp.changes).toEqual([]);
    expect(tp.unresolved).toEqual([]);

    // estradas (caminhos de terra): pode corrigir rotação uma vez; depois, estável
    const rp1 = planRoadAdaptation(instances, registry);
    const byId = new Map(rp1.changes.map((c) => [c.instanceId, c]));
    const afterRoad = instances.map((i) => {
      const ch = byId.get(i.instanceId);
      return ch ? { ...i, tileId: ch.tileId, rotation: ch.rotation } : i;
    });
    const rp2 = planRoadAdaptation(afterRoad, registry);
    expect(rp2.changes).toEqual([]);
    expect(rp2.additions).toEqual([]);
    expect(rp2.removals).toEqual([]);
  });
});

// ── 13. Desempenho ─────────────────────────────────────────────────────────
describe('W13 · desempenho (região 16×16)', () => {
  it('resolve em menos de5 segundos', () => {
    const t0 = Date.now();
    const r = solveWfcRegion({ registry, minX: 0, maxX: 15, minZ: 0, maxZ: 15, seed: 7 });
    const ms = Date.now() - t0;
    expect(r.ok).toBe(true);
    expect(r.placements).toHaveLength(256);
    expect(ms).toBeLessThan(5000);
  }, 10000);
});

// ── 14. Estatísticas honestas ──────────────────────────────────────────────
describe('W14 · stats refletem o trabalho', () => {
  it('collapses = células geradas; seed guardada', () => {
    const r = solveWfcRegion({ registry, minX: 0, maxX: 3, minZ: 0, maxZ: 3, seed: 99 });
    expect(r.ok).toBe(true);
    expect(r.stats.seed).toBe(99);
    expect(r.stats.collapses).toBe(16);
    expect(r.stats.options).toBeGreaterThan(10);
    expect(r.stats.backtracks).toBeGreaterThanOrEqual(0);
    // ids determinísticos por célula
    for (const p of r.placements) {
      expect(p.instanceId).toBe(`wfc_${p.anchor.x}_0_${p.anchor.z}`);
    }
    // ordem canónica de direções do núcleo
    expect(WFC_DIRS).toEqual(['+z', '-z', '+x', '-x']);
  });
});
