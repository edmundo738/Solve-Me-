// ═══════════════════════════════════════════════════════════════════════════
// MISSÃO TERRA — "Adaptação de Terreno"
//
// 16 cenários sobre o plano PURO de adaptação (TerrainAdaptation):
// fronteiras relva↔terra, relva↔pedra, terra↔laje, blocos com interior
// intacto, cantos sem peça (razão visível), rotação de transição, declive
// (extensão vs. recusa), pureza/idempotência/determinismo, pré-check de
// colocação e ignorância dos pares estrada↔terreno.
//
// Cada cenário global usa validateAdjacentTiles — o MESMO validador do motor.
// Corre com: npm test · sem WebGL, sem DOM.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from 'vitest';
import {
  isTerrainManaged,
  planTerrainAdaptation,
  precheckTerrainCandidate,
  type TerrainAdaptationPlan,
  type TerrainInstanceLike,
} from '../terrain/TerrainAdaptation';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';
import { validateAdjacentTiles } from '../core/TileCompatibility';
import { getOccupiedWorldCells } from '../core/Grid3D';
import type { TileInstance } from '../schema/LevelAsset';
import type { QuarterTurn } from '../schema/TileConnector';

const registry = createStarterTileRegistry();

interface Cell {
  x: number;
  z: number;
  tileId?: string;
  rot?: QuarterTurn;
}

function makeInstances(cells: Cell[]): TileInstance[] {
  return cells.map((c, i) => ({
    instanceId: `i${String(i).padStart(2, '0')}`,
    tileId: c.tileId ?? 'grass_flat_1x1',
    anchorCell: { x: c.x, y: 0, z: c.z },
    rotation: c.rot ?? 0,
    variantId: 'base',
    locked: false,
    origin: 'manual' as const,
  }));
}

function plan(instances: readonly TerrainInstanceLike[]): TerrainAdaptationPlan {
  return planTerrainAdaptation(instances, registry);
}

function applyPlan(instances: TileInstance[], p: TerrainAdaptationPlan): TileInstance[] {
  const byId = new Map(p.changes.map((ch) => [ch.instanceId, ch]));
  return instances.map((inst) => {
    const ch = byId.get(inst.instanceId);
    return ch ? { ...inst, tileId: ch.tileId, rotation: ch.rotation } : { ...inst };
  });
}

function applyStable(instances: TileInstance[]): TileInstance[] {
  const applied = applyPlan(instances, plan(instances));
  const again = plan(applied);
  expect(again.changes, 'idempotência: reaplicar deve ser no-op').toEqual([]);
  expect(again.unresolved, 'idempotência: nenhum conflito novo').toEqual([]);
  return applied;
}

function instAt(list: TileInstance[], x: number, z: number): TileInstance {
  const i = list.find((n) => n.anchorCell.x === x && n.anchorCell.z === z);
  expect(i, `instância em (${x},${z})`).toBeTruthy();
  return i!;
}

/** Invariante do motor: TODO par de terreno gerido adjacente é compatível. */
function assertNoManagedViolations(list: TileInstance[]): void {
  const managed = list.filter((i) => isTerrainManaged(i.tileId, registry));
  const cells = new Map<string, TileInstance>();
  for (const inst of managed) {
    const def = registry.get(inst.tileId)!;
    for (const c of getOccupiedWorldCells(inst.anchorCell, def.footprint, inst.rotation)) {
      cells.set(`${c.x},${c.y},${c.z}`, inst);
    }
  }
  const checked = new Set<string>();
  for (const [key, a] of cells) {
    const [x, y, z] = key.split(',').map(Number);
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const b = cells.get(`${x + dx},${y},${z + dz}`);
      if (!b || b.instanceId === a.instanceId) continue;
      const pairKey = [a.instanceId, b.instanceId].sort().join('|');
      if (checked.has(pairKey)) continue;
      checked.add(pairKey);
      const va = registry.getRotatedView(a.tileId, a.rotation)!;
      const vb = registry.getRotatedView(b.tileId, b.rotation)!;
      const res = validateAdjacentTiles(a.anchorCell, va, b.anchorCell, vb);
      expect(
        res.compatible,
        `par ${a.tileId}(${a.anchorCell.x},${a.anchorCell.z}) ↔ ${b.tileId}(${b.anchorCell.x},${b.anchorCell.z}): ${res.failures[0] ?? ''}`
      ).toBe(true);
    }
  }
}

function connDir(tileId: string, rotation: QuarterTurn, profile: string): string {
  const view = registry.getRotatedView(tileId, rotation)!;
  const c = view.connectors.find((cn) => cn.profile === profile);
  expect(c, `${tileId}@${rotation} sem conector ${profile}`).toBeTruthy();
  return c!.direction;
}

function unresolvedIds(p: TerrainAdaptationPlan): string[] {
  return p.unresolved.map((u) => u.instanceId);
}

// ── 1. Pureza ──────────────────────────────────────────────────────────────
describe('T1 · plano é puro (alternar Manual não muta nada)', () => {
  it('planTerrainAdaptation devolve mudanças sem tocar nas instâncias', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 1, z: 0, tileId: 'dirt_flat_1x1' },
    ]);
    const before = JSON.stringify(instances);
    const p = plan(instances);
    expect(p.changes.length).toBeGreaterThan(0);
    expect(JSON.stringify(instances)).toBe(before);
  });
});

// ── 2. Idempotência ────────────────────────────────────────────────────────
describe('T2 · idempotência', () => {
  it('aplicar o plano e planar de novo devolve vazio', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 1, z: 0, tileId: 'dirt_flat_1x1' },
      { x: 2, z: 0, tileId: 'dirt_flat_1x1' },
    ]);
    const applied = applyStable(instances);
    assertNoManagedViolations(applied);
  });
});

// ── 3. Fronteira relva ↔ terra ─────────────────────────────────────────────
describe('T3 · relva junto a terra vira transição orientada', () => {
  it('a célula mais recente (terra) converte com a face de relva para o sítio certo', () => {
    const instances = makeInstances([
      { x: 0, z: 0 }, // relva (mais antiga)
      { x: 1, z: 0, tileId: 'dirt_flat_1x1' }, // terra (mais recente → adapta-se)
    ]);
    const p = plan(instances);
    expect(p.changes).toHaveLength(1);
    expect(p.unresolved).toEqual([]);
    expect(p.changes[0].instanceId).toBe('i01');
    expect(p.changes[0].tileId).toBe('trans_grass_to_dirt_1x1');
    // face de relva aponta para a relva (-x); face de terra para o vazio (+x)
    expect(connDir('trans_grass_to_dirt_1x1', p.changes[0].rotation, 'grass_05')).toBe('-x');
    expect(connDir('trans_grass_to_dirt_1x1', p.changes[0].rotation, 'dirt_05')).toBe('+x');
    const applied = applyStable(instances);
    expect(instAt(applied, 0, 0).tileId).toBe('grass_flat_1x1'); // vizinha intacta
    assertNoManagedViolations(applied);
  });
});

// ── 4. Fronteira terra ↔ relva (ordem trocada) ─────────────────────────────
describe('T4 · a célula nova adapta-se (ordem não importa)', () => {
  it('relva posta junto a terra converte a relva, não a terra estabelecida', () => {
    const instances = makeInstances([
      { x: 0, z: 0, tileId: 'dirt_flat_1x1' },
      { x: 1, z: 0 }, // relva nova
    ]);
    const p = plan(instances);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0].instanceId).toBe('i01');
    expect(p.changes[0].tileId).toBe('trans_grass_to_dirt_1x1');
    expect(connDir('trans_grass_to_dirt_1x1', p.changes[0].rotation, 'dirt_05')).toBe('-x');
    const applied = applyStable(instances);
    expect(instAt(applied, 0, 0).tileId).toBe('dirt_flat_1x1');
    assertNoManagedViolations(applied);
  });
});

// ── 5. Fronteira relva ↔ pedra plana ───────────────────────────────────────
describe('T5 · relva junto a rocha plana vira trans_grass_to_rock (peça nova)', () => {
  it('usa a transição relva↔rocha criada nesta missão', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 1, z: 0, tileId: 'rock_flat_1x1' },
    ]);
    const p = plan(instances);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0].tileId).toBe('trans_grass_to_rock_1x1');
    expect(connDir('trans_grass_to_rock_1x1', p.changes[0].rotation, 'grass_05')).toBe('-x');
    expect(connDir('trans_grass_to_rock_1x1', p.changes[0].rotation, 'rock_05')).toBe('+x');
    const applied = applyStable(instances);
    assertNoManagedViolations(applied);
  });
});

// ── 6. Fronteira terra ↔ laje 0,75m ────────────────────────────────────────
describe('T6 · terra junto a laje de rocha vira trans_dirt_to_rock', () => {
  it('a terra converte; a laje (peça de altura) fica intacta', () => {
    const instances = makeInstances([
      { x: 0, z: 0, tileId: 'dirt_flat_1x1' },
      { x: 1, z: 0, tileId: 'rock_ledge_1x1' },
    ]);
    const p = plan(instances);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0].instanceId).toBe('i00'); // a laje (i01) não se desfaz
    expect(p.changes[0].tileId).toBe('trans_dirt_to_rock_1x1');
    expect(p.unresolved).toEqual([]); // fase 2: laje reavaliada → OK
    const applied = applyStable(instances);
    expect(instAt(applied, 1, 0).tileId).toBe('rock_ledge_1x1');
    assertNoManagedViolations(applied);
  });
});

// ── 7. Relva junto a laje sem peça ─────────────────────────────────────────
describe('T7 · relva junto a par de lajes vira transição (regra real)', () => {
  it('converte a relva para trans_grass_to_rock; lajes intactas; zero violações', () => {
    const instances = makeInstances([
      { x: 0, z: 0, tileId: 'rock_ledge_1x1' },
      { x: 1, z: 0, tileId: 'rock_ledge_1x1' },
      { x: 0, z: 1 }, // relva — face contra laje fica vazia (laje não-obrigatória = legal)
    ]);
    const p = plan(instances);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0].instanceId).toBe('i02');
    expect(p.changes[0].tileId).toBe('trans_grass_to_rock_1x1');
    expect(p.unresolved).toEqual([]);
    const applied = applyStable(instances);
    expect(instAt(applied, 0, 0).tileId).toBe('rock_ledge_1x1');
    expect(instAt(applied, 1, 0).tileId).toBe('rock_ledge_1x1');
    assertNoManagedViolations(applied);
  });
});

// ── 8. Bloco de terra em campo de relva ────────────────────────────────────
describe('T8 · bloco 3×3 de terra em campo de relva', () => {
  const cells: Cell[] = [];
  for (let x = 4; x <= 8; x++) {
    for (let z = 4; z <= 8; z++) {
      const dirt = x >= 5 && x <= 7 && z >= 5 && z <= 7;
      cells.push({ x, z, tileId: dirt ? 'dirt_flat_1x1' : 'grass_flat_1x1' });
    }
  }

  it('só as células de fronteira mudam; interior intacto; zero violações', () => {
    const instances = makeInstances(cells);
    const before = new Map(instances.map((i) => [`${i.anchorCell.x},${i.anchorCell.z}`, i]));
    const p = plan(instances);
    expect(p.changes.length).toBeGreaterThan(0);
    expect(p.unresolved).toEqual([]);

    for (const ch of p.changes) {
      const inst = instances.find((i) => i.instanceId === ch.instanceId)!;
      // toda célula mudada tem de ser fronteira (vizinho do outro bioma)
      const isBoundary = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dz]) => {
        const n = before.get(`${inst.anchorCell.x + dx},${inst.anchorCell.z + dz}`);
        return n && n.tileId !== inst.tileId;
      });
      expect(isBoundary, `${ch.instanceId} mudou mas não é fronteira`).toBe(true);
    }

    const applied = applyStable(instances);
    // interior do bloco e interior do campo intactos
    expect(instAt(applied, 6, 6).tileId).toBe('dirt_flat_1x1');
    expect(instAt(applied, 4, 4).tileId).toBe('grass_flat_1x1');
    expect(instAt(applied, 6, 6).rotation).toBe(0);
    assertNoManagedViolations(applied);
  });
});

// ── 9. Canto sem peça ──────────────────────────────────────────────────────
describe('T9 · canto (relva com terra em duas faces) → sem peça, com razão', () => {
  it('não inventa conversões impossíveis; reporta os conflitos', () => {
    const instances = makeInstances([
      { x: 0, z: 1, tileId: 'dirt_flat_1x1' }, // terra oeste da relva
      { x: 1, z: 0, tileId: 'dirt_flat_1x1' }, // terra sul da relva
      { x: 0, z: 2, tileId: 'rock_ledge_1x1' },
      { x: 0, z: 0, tileId: 'rock_ledge_1x1' },
      { x: -1, z: 1, tileId: 'rock_ledge_1x1' },
      { x: 1, z: -1, tileId: 'rock_ledge_1x1' },
      { x: 2, z: 0, tileId: 'rock_ledge_1x1' },
      { x: 2, z: 1, tileId: 'rock_ledge_1x1' },
      { x: 1, z: 2, tileId: 'rock_ledge_1x1' },
      { x: 1, z: 1 }, // relva do canto (a mais recente)
    ]);
    const p = plan(instances);
    const ids = unresolvedIds(p);
    expect(ids).toContain('i09'); // a relva do canto
    expect(ids).toContain('i00'); // terra oeste
    expect(ids).toContain('i01'); // terra sul
    expect(p.changes).toEqual([]); // nada de conversões impossíveis
    for (const u of p.unresolved) expect(u.reason.length).toBeGreaterThan(0);
    expect(instances[9].tileId).toBe('grass_flat_1x1');
  });
});

// ── 10. Transição com rotação errada ───────────────────────────────────────
describe('T10 · transição colocada ao contrário → só a rotação é corrigida', () => {
  it('mantém a peça e roda-a180° para as faces certas', () => {
    const instances = makeInstances([
      { x: 0, z: 2 }, // relva
      { x: 0, z: 0, tileId: 'dirt_flat_1x1' }, // terra
      { x: 0, z: 1, tileId: 'trans_grass_to_dirt_1x1', rot: 0 }, // errada: relva→terra invertida
    ]);
    const p = plan(instances);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0].instanceId).toBe('i02');
    expect(p.changes[0].tileId).toBe('trans_grass_to_dirt_1x1'); // mesma peça
    expect(p.changes[0].rotation).toBe(180);
    expect(connDir('trans_grass_to_dirt_1x1', 180, 'grass_05')).toBe('+z'); // relva em (0,2)
    expect(connDir('trans_grass_to_dirt_1x1', 180, 'dirt_05')).toBe('-z'); // terra em (0,0)
    const applied = applyStable(instances);
    assertNoManagedViolations(applied);
  });
});

// ── 11. Extensão de declive ────────────────────────────────────────────────
describe('T11 · relva junto ao alto do declive (lados livres) estende a encosta', () => {
  it('vira declive com a face alta contra a face alta', () => {
    const instances = makeInstances([
      { x: 0, z: 0, tileId: 'grass_slope_half_1x1', rot: 0 }, // alto em +z
      { x: 0, z: 1 }, // relva nova
    ]);
    const p = plan(instances);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0].instanceId).toBe('i01');
    expect(p.changes[0].tileId).toBe('grass_slope_half_1x1');
    // face alta (-z da nova) encostada na face alta do declive (+z)
    expect(connDir('grass_slope_half_1x1', p.changes[0].rotation, 'grass_10')).toBe('-z');
    expect(p.unresolved).toEqual([]);
    const applied = applyStable(instances);
    expect(instAt(applied, 0, 0).tileId).toBe('grass_slope_half_1x1'); // declive original intacto
    assertNoManagedViolations(applied);
  });
});

// ── 12. Declive cercado de relva → sem peça ────────────────────────────────
describe('T12 · declive com relva em todas as faces → sem peça, com razão', () => {
  it('não destrói o declive nem inventa soluções; ⚠ visível', () => {
    const cells: Cell[] = [{ x: 0, z: 0, tileId: 'grass_slope_half_1x1', rot: 0 }];
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      cells.push({ x: dx, z: dz });
    }
    const instances = makeInstances(cells);
    const p = plan(instances);
    expect(p.changes).toEqual([]); // nada é destruído
    const anchors = p.unresolved.map((u) => `${u.anchor.x},${u.anchor.z}`);
    expect(anchors).toContain('0,0'); // o declive
    expect(anchors).toContain('0,1'); // relva ortogonal sul
    for (const u of p.unresolved) expect(u.reason.length).toBeGreaterThan(0);
    expect(instances[0].tileId).toBe('grass_slope_half_1x1');
  });
});

// ── 13. Mapa válido intacto ────────────────────────────────────────────────
describe('T13 · mapa já válido → plano vazio (preservação)', () => {
  it('campo de relva coeso não sofre nenhuma conversão', () => {
    const cells: Cell[] = [];
    for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) cells.push({ x, z });
    const p = plan(makeInstances(cells));
    expect(p.changes).toEqual([]);
    expect(p.unresolved).toEqual([]);
  });
});

// ── 14. Determinismo ───────────────────────────────────────────────────────
describe('T14 · determinismo (mesmas instâncias, ordem de entrada irrelevante)', () => {
  it('dois planos com os mesmos ids são idênticos byte-a-byte', () => {
    const cells: Cell[] = [];
    for (let x = 4; x <= 8; x++) {
      for (let z = 4; z <= 8; z++) {
        const dirt = x >= 5 && x <= 7 && z >= 5 && z <= 7;
        cells.push({ x, z, tileId: dirt ? 'dirt_flat_1x1' : 'grass_flat_1x1' });
      }
    }
    const a = makeInstances(cells);
    const shuffled = [...a].reverse();
    const p1 = plan(a);
    const p2 = plan(shuffled);
    expect(JSON.stringify(p1)).toBe(JSON.stringify(p2));
  });
});

// ── 15. Pré-check de colocação ─────────────────────────────────────────────
describe('T15 · precheckTerrainCandidate (gate do modo Automático)', () => {
  it('deixa colocar relva junto a terra e junto a lajes — sempre com resolução', () => {
    // (a) relva junto a terra → ok, com resolução para transição
    const worldA = makeInstances([{ x: 0, z: 0, tileId: 'dirt_flat_1x1' }]);
    const okA = precheckTerrainCandidate(
      worldA,
      { tileId: 'grass_flat_1x1', anchor: { x: 1, y: 0, z: 0 }, rotation: 0 },
      registry
    );
    expect(okA.ok).toBe(true);
    expect(okA.resolved?.tileId).toBe('trans_grass_to_dirt_1x1');

    // (b) relva junto a par de lajes → permite, com resolução (face vazia legal)
    const worldB = makeInstances([
      { x: 0, z: 0, tileId: 'rock_ledge_1x1' },
      { x: 1, z: 0, tileId: 'rock_ledge_1x1' },
    ]);
    const okB = precheckTerrainCandidate(
      worldB,
      { tileId: 'grass_flat_1x1', anchor: { x: 0, y: 0, z: 1 }, rotation: 0 },
      registry
    );
    expect(okB.ok).toBe(true);
    expect(okB.resolved?.tileId).toBe('trans_grass_to_rock_1x1');
  });
});

// ── 16. Estrada ↔ terreno fora do escopo ───────────────────────────────────
describe('T16 · pares estrada↔terreno são ignorados', () => {
  it('a família de estradas não entra no plano de terreno', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 2, z: 0, tileId: 'road_straight_2x1x2', rot: 0 },
    ]);
    expect(isTerrainManaged('road_straight_2x1x2', registry)).toBe(false);
    expect(isTerrainManaged('grass_flat_1x1', registry)).toBe(true);
    expect(isTerrainManaged('trans_grass_to_dirt_1x1', registry)).toBe(true);
    const p = plan(instances);
    expect(p.changes).toEqual([]);
    expect(p.unresolved).toEqual([]);
  });
});
