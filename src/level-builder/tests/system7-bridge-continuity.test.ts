// ═══════════════════════════════════════════════════════════════════════════
// MISSÃO PONTES — continuidade de estradas/caminhos sobre o vazio
//
// 13 cenários sobre o plano PURO de estradas (planRoadAdaptation) com as
// fases novas: `additions` (tabuleiros que tapam o vão entre topos alinhados
// da mesma família) e `removals` (pontes que ficaram sem âncora).
//
// Cada cenário global usa validateAdjacentTiles — o MESMO validador do motor.
// Corre com: npm test · sem WebGL, sem DOM.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from 'vitest';
import {
  MAX_BRIDGE_SPAN_CELLS,
  getRoadFamily,
  isBridgeTile,
  isRoadManaged,
  planRoadAdaptation,
  resolveRoadConfig,
  type RoadAdaptationPlan,
  type RoadInstanceLike,
} from '../roads/RoadGraph';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';
import { validateAdjacentTiles } from '../core/TileCompatibility';
import { getOccupiedWorldCells } from '../core/Grid3D';
import type { TileInstance } from '../schema/LevelAsset';
import type { Direction6, QuarterTurn } from '../schema/TileConnector';

const registry = createStarterTileRegistry();

interface Spec {
  x: number;
  z: number;
  tileId?: string;
  rot?: QuarterTurn;
}

function makeInstances(specs: Spec[]): TileInstance[] {
  return specs.map((s, i) => ({
    instanceId: `i${String(i).padStart(2, '0')}`,
    tileId: s.tileId ?? 'road_straight_2x1x2',
    anchorCell: { x: s.x, y: 0, z: s.z },
    rotation: s.rot ?? 90, // por omissão: reta E-W (conns ±x)
    variantId: 'base',
    locked: false,
    origin: 'manual' as const,
  }));
}

function plan(instances: readonly RoadInstanceLike[]): RoadAdaptationPlan {
  return planRoadAdaptation(instances, registry);
}

/** Aplica no motor-ordem: remoções → adições → trocas. */
function applyPlan(instances: TileInstance[], p: RoadAdaptationPlan): TileInstance[] {
  let list = instances.filter((i) => !p.removals.includes(i.instanceId));
  const byId = new Map(p.changes.map((ch) => [ch.instanceId, ch]));
  const out: TileInstance[] = list.map((inst) => {
    const ch = byId.get(inst.instanceId);
    return ch ? { ...inst, tileId: ch.tileId, rotation: ch.rotation } : { ...inst };
  });
  for (const a of p.additions) {
    out.push({
      instanceId: a.instanceId,
      tileId: a.tileId,
      anchorCell: { ...a.anchor },
      rotation: a.rotation,
      variantId: 'base',
      locked: false,
      origin: 'manual',
    });
  }
  list = out;
  return out;
}

function applyStable(instances: TileInstance[]): TileInstance[] {
  const applied = applyPlan(instances, plan(instances));
  const again = plan(applied);
  expect(again.changes, 'idempotência: sem trocas').toEqual([]);
  expect(again.additions, 'idempotência: sem pontes novas').toEqual([]);
  expect(again.removals, 'idempotência: sem remoções').toEqual([]);
  return applied;
}

/** Invariante: TODO par de peças geridas de estrada/caminho adjacentes valida. */
function assertFamilyContinuity(list: TileInstance[]): void {
  const managed = list.filter((i) => isRoadManaged(i.tileId));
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
      // pares de famílias diferentes não contam (escopo: continuidade por família)
      if (getRoadFamily(a.tileId)?.id !== getRoadFamily(b.tileId)?.id) continue;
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

function cellsOf(list: TileInstance[], instanceId: string): string[] {
  const inst = list.find((i) => i.instanceId === instanceId);
  if (!inst) return [];
  const def = registry.get(inst.tileId)!;
  return getOccupiedWorldCells(inst.anchorCell, def.footprint, inst.rotation).map(
    (c) => `${c.x},${c.y},${c.z}`,
  );
}

// ── B1 · vão de 2 células (estrada) ────────────────────────────────────────
describe('B1 · vão de 2 células entre topos de estrada alinhados', () => {
  it('cria 2 tabuleiros com âncora/rotação certas e a continuidade valida', () => {
    // reta E-W em z0..1: topo A x=0..1, topo B x=4..5 → vão x=2,3
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 4, z: 1 },
    ]);
    const p = plan(instances);
    expect(p.removals).toEqual([]);
    expect(p.additions).toHaveLength(2);
    expect(p.additions.map((a) => a.tileId)).toEqual([
      'road_bridge_2x1x1',
      'road_bridge_2x1x1',
    ]);
    expect(p.additions.map((a) => a.instanceId)).toEqual([
      'br_road_3_2m_2_0_1',
      'br_road_3_2m_3_0_1',
    ]);
    expect(p.additions.map((a) => a.rotation)).toEqual([90, 90]);
    // âncoras cobrem exatamente as linhas do vão
    expect(cellsOf(applyPlan(instances, p), p.additions[0].instanceId).sort()).toEqual([
      '2,0,0',
      '2,0,1',
    ]);
    const applied = applyStable(instances);
    expect(applied).toHaveLength(4);
    assertFamilyContinuity(applied);
  });
});

// ── B2 · vão de 1 célula ───────────────────────────────────────────────────
describe('B2 · vão de 1 célula', () => {
  it('cria exatamente um tabuleiro', () => {
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 3, z: 1 }, // vão x=2
    ]);
    const p = plan(instances);
    expect(p.additions).toHaveLength(1);
    expect(p.additions[0].anchor).toEqual({ x: 2, y: 0, z: 1 });
    const applied = applyStable(instances);
    assertFamilyContinuity(applied);
  });
});

// ── B3 · vão demasiado longo ───────────────────────────────────────────────
describe(`B3 · vão acima do máximo (${MAX_BRIDGE_SPAN_CELLS} células)`, () => {
  it('não inventa pontes intermináveis', () => {
    // vão de 7 células (x=2..8): acima do máximo
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 9, z: 1 },
    ]);
    const p = plan(instances);
    expect(p.additions).toEqual([]);
    // mas o vão EXATAMENTE no máximo (6) é preenchido
    const ok = makeInstances([
      { x: 0, z: 1 },
      { x: 8, z: 1 }, // vão x=2..7 = 6 células
    ]);
    expect(plan(ok).additions).toHaveLength(MAX_BRIDGE_SPAN_CELLS);
  });
});

// ── B4 · famílias diferentes ───────────────────────────────────────────────
describe('B4 · estrada e caminho defronte não se ligam', () => {
  it('vão entre famílias diferentes fica vazio', () => {
    const instances = makeInstances([
      { x: 0, z: 1 }, // estrada E-W
      { x: 3, z: 1, tileId: 'dirt_path_1x1', rot: 90 }, // caminho E-W defronte
    ]);
    const p = plan(instances);
    expect(p.additions).toEqual([]);
  });
});

// ── B5 · topos desalinhados ────────────────────────────────────────────────
describe('B5 · topos desalinhados em Z não bridgeiam', () => {
  it('a face tem de casar por inteiro com a do outro topo', () => {
    const instances = makeInstances([
      { x: 0, z: 1 }, // A cobre z0..1
      { x: 4, z: 3 }, // B cobre z2..3 — desalinhado
    ]);
    const p = plan(instances);
    expect(p.additions).toEqual([]);
  });
});

// ── B6 · remoção sem âncora ────────────────────────────────────────────────
describe('B6 · apagar os dois topos desfaz a cadeia; um só topo mantém-na', () => {
  it('sem âncora nenhuma → removals; com uma âncora → cadeia fica', () => {
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 4, z: 1 },
    ]);
    const applied = applyStable(instances); // 2 estradas + 2 pontes
    expect(applied).toHaveLength(4);

    // apaga UM topo → a cadeia continua agarrada ao outro
    const oneGone = applied.filter((i) => i.instanceId !== 'i01');
    const p1 = plan(oneGone);
    expect(p1.removals).toEqual([]);
    expect(p1.additions).toEqual([]); // nem refills nem novos

    // apaga o OUTRO topo → a cadeia fica sem âncora e cai toda
    const bothGone = oneGone.filter((i) => i.instanceId !== 'i00');
    expect(bothGone.filter((i) => isBridgeTile(i.tileId))).toHaveLength(2);
    const p2 = plan(bothGone);
    expect(p2.removals.sort()).toEqual(['br_road_3_2m_2_0_1', 'br_road_3_2m_3_0_1']);
    expect(p2.additions).toEqual([]);
    const cleaned = applyPlan(bothGone, p2);
    expect(cleaned).toHaveLength(0);
  });
});

// ── B7 · idempotência ──────────────────────────────────────────────────────
describe('B7 · idempotência do plano de pontes', () => {
  it('aplicar e planar de novo devolve vazio em tudo', () => {
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 4, z: 1 },
      { x: 0, z: 5, tileId: 'dirt_path_1x1', rot: 0 },
      { x: 0, z: 8, tileId: 'dirt_path_1x1', rot: 0 },
    ]);
    const applied = applyStable(instances);
    assertFamilyContinuity(applied);
    expect(applied).toHaveLength(8); // 4 topos + 4 tabuleiros
  });
});

// ── B8 · pureza ────────────────────────────────────────────────────────────
describe('B8 · o plano é puro', () => {
  it('não muta as instâncias de entrada', () => {
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 4, z: 1 },
    ]);
    const before = JSON.stringify(instances);
    const p = plan(instances);
    expect(p.additions.length).toBeGreaterThan(0);
    expect(JSON.stringify(instances)).toBe(before);
  });
});

// ── B9 · determinismo ──────────────────────────────────────────────────────
describe('B9 · determinismo (ordem de entrada irrelevante)', () => {
  it('mesmas instâncias → mesmo plano byte-a-byte', () => {
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 4, z: 1 },
      { x: 0, z: 5, tileId: 'dirt_path_1x1', rot: 0 },
      { x: 0, z: 8, tileId: 'dirt_path_1x1', rot: 0 },
    ]);
    const p1 = plan(instances);
    const p2 = plan([...instances].reverse());
    expect(JSON.stringify(p1)).toBe(JSON.stringify(p2));
  });
});

// ── B10 · continuidade real após aplicar ───────────────────────────────────
describe('B10 · continuidade validada pelo validador do motor', () => {
  it('cada par estrada↔ponte↔estrada passa em validateAdjacentTiles', () => {
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 4, z: 1 },
    ]);
    const applied = applyStable(instances);
    // pares adjacentes concretos
    const pairs: Array<[string, string]> = [
      ['i00', 'br_road_3_2m_2_0_1'],
      ['br_road_3_2m_2_0_1', 'br_road_3_2m_3_0_1'],
      ['br_road_3_2m_3_0_1', 'i01'],
    ];
    for (const [idA, idB] of pairs) {
      const a = applied.find((i) => i.instanceId === idA)!;
      const b = applied.find((i) => i.instanceId === idB)!;
      expect(a, idA).toBeTruthy();
      expect(b, idB).toBeTruthy();
      const va = registry.getRotatedView(a.tileId, a.rotation)!;
      const vb = registry.getRotatedView(b.tileId, b.rotation)!;
      const res = validateAdjacentTiles(a.anchorCell, va, b.anchorCell, vb);
      expect(res.compatible, `${idA}↔${idB}: ${res.failures[0] ?? ''}`).toBe(true);
    }
  });
});

// ── B11 · caminho de terra sobre vazio ─────────────────────────────────────
describe('B11 · caminho de terra ganha tábua de ponte', () => {
  it('vão N-S de 2 células → dirt_path_bridge_1x1 em cada célula', () => {
    const instances = makeInstances([
      { x: 0, z: 5, tileId: 'dirt_path_1x1', rot: 0 },
      { x: 0, z: 8, tileId: 'dirt_path_1x1', rot: 0 },
    ]);
    const p = plan(instances);
    expect(p.additions).toHaveLength(2);
    expect(p.additions.map((a) => a.tileId)).toEqual([
      'dirt_path_bridge_1x1',
      'dirt_path_bridge_1x1',
    ]);
    expect(p.additions.map((a) => a.anchor)).toEqual([
      { x: 0, y: 0, z: 6 },
      { x: 0, y: 0, z: 7 },
    ]);
    expect(p.additions.map((a) => a.rotation)).toEqual([0, 0]);
    const applied = applyStable(instances);
    assertFamilyContinuity(applied);
  });
});

// ── B12 · mapa sem vazio preservado ────────────────────────────────────────
describe('B12 · estrada contínua em terra firme não ganha pontes', () => {
  it('plano vazio num mapa já bom (preservação)', () => {
    const instances = makeInstances([
      { x: 0, z: 1 },
      { x: 2, z: 1 },
      { x: 4, z: 1 },
    ]);
    const p = plan(instances);
    expect(p.additions).toEqual([]);
    expect(p.removals).toEqual([]);
    expect(p.changes).toEqual([]);
  });
});

// ── B13 · a ponte nunca é rebaixada ────────────────────────────────────────
describe('B13 · resolveRoadConfig preserva a identidade da ponte', () => {
  it('nó reto em ponte devolve a PONTE (nunca road_straight)', () => {
    const family = getRoadFamily('road_bridge_2x1x1')!;
    const r1 = resolveRoadConfig(
      { kind: 'straight', dirs: new Set<Direction6>(['+z', '-z']), family, tileId: 'road_bridge_2x1x1' },
      registry
    );
    expect(r1).toEqual({ tileId: 'road_bridge_2x1x1', rotation: 0 });
    // nó 'end' (extremo de cadeia) também mantém a ponte
    const r2 = resolveRoadConfig(
      { kind: 'end', dirs: new Set<Direction6>(['+z']), family, tileId: 'road_bridge_2x1x1' },
      registry
    );
    expect(r2?.tileId).toBe('road_bridge_2x1x1');
    expect(r2?.rotation).toBe(0);
    // e a ponte pertence à rede gerida
    expect(isRoadManaged('road_bridge_2x1x1')).toBe(true);
    expect(isBridgeTile('dirt_path_bridge_1x1')).toBe(true);
  });
});
