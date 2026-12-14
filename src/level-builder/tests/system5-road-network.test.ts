// ═══════════════════════════════════════════════════════════════════════════
// MISSÃO ESTRADAS — "Reconstruir o sistema de estradas inteligentes"
//
// 16 cenários automatizados sobre o plano PURO de adaptação (RoadGraph):
// linhas H/V, L, U, T, cruz, adicionar/remover ramal, remover peça central,
// mudar direção, duas estradas que se encontram, alternar modo (pureza),
// preservação de peças alheias, continuidade geométrica (route ports) e
// reprodutibilidade. Cada cenário que aplica o plano verifica IDEMPOTÊNCIA
// (re-planar devolve vazio) — a garantia de estabilidade da rede.
//
// Corre com: npm test (vitest) — sem WebGL, sem DOM: só lógica pura.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from 'vitest';
import {
  classifyRoadConnections,
  getRoadFamily,
  isRoadManaged,
  planRoadAdaptation,
  resolveRoadConfig,
  type RoadAdaptationPlan,
  type RoadInstanceLike,
} from '../roads/RoadGraph';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';
import {
  areConnectorsCompatible,
  areRoutePortsConnected,
} from '../core/TileCompatibility';
import type { TileInstance } from '../schema/LevelAsset';
import type { Direction6, QuarterTurn } from '../schema/TileConnector';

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
    tileId: c.tileId ?? 'dirt_path_1x1',
    anchorCell: { x: c.x, y: 0, z: c.z },
    rotation: c.rot ?? 0,
    variantId: 'base',
    locked: false,
    origin: 'manual' as const,
  }));
}

function plan(instances: readonly RoadInstanceLike[]): RoadAdaptationPlan {
  return planRoadAdaptation(instances, registry);
}

/** Aplica o plano a um NOVO array (o original nunca é mutado). */
function applyPlan(instances: TileInstance[], p: RoadAdaptationPlan): TileInstance[] {
  const byId = new Map(p.changes.map((ch) => [ch.instanceId, ch]));
  const out = instances
    .filter((i) => !p.removals.includes(i.instanceId))
    .map((inst) => {
      const ch = byId.get(inst.instanceId);
      return ch ? { ...inst, tileId: ch.tileId, rotation: ch.rotation } : { ...inst };
    });
  // MISSÃO PONTES — o plano também cria tabuleiros sobre o vazio.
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
  return out;
}

/** Aplica e re-plana: o plano resultante TEM de ser vazio (idempotência). */
function applyStable(instances: TileInstance[]): TileInstance[] {
  const applied = applyPlan(instances, plan(instances));
  const again = plan(applied);
  expect(again.changes, 'idempotência: reaplicar o plano deve ser um no-op').toEqual([]);
  expect(again.additions, 'idempotência: sem pontes novas').toEqual([]);
  expect(again.removals, 'idempotência: sem remoções').toEqual([]);
  return applied;
}

function nodeAt(p: RoadAdaptationPlan, x: number, z: number) {
  const n = p.nodes.find((nd) => nd.anchor.x === x && nd.anchor.z === z);
  expect(n, `nó topológico em (${x},${z})`).toBeTruthy();
  return n!;
}

function instAt(list: TileInstance[], x: number, z: number) {
  const i = list.find((nd) => nd.anchorCell.x === x && nd.anchorCell.z === z);
  expect(i, `instância em (${x},${z})`).toBeTruthy();
  return i!;
}

function kindsAt(p: RoadAdaptationPlan, cells: Array<[number, number]>): string[] {
  return cells.map(([x, z]) => nodeAt(p, x, z).kind);
}

// ── 1. Peça isolada ────────────────────────────────────────────────────────
describe('T1 · peça isolada', () => {
  it('classifica como isolada e o plano não mexe em nada', () => {
    const instances = makeInstances([{ x: 3, z: 3 }]);
    const p = plan(instances);
    expect(p.nodes).toHaveLength(1);
    expect(p.nodes[0].kind).toBe('isolated');
    expect(p.changes).toEqual([]);
    expect(classifyRoadConnections(new Set())).toBe('isolated');
  });
});

// ── 2. Linha horizontal ────────────────────────────────────────────────────
describe('T2 · linha horizontal (reta)', () => {
  it('meio = reta orientada Leste-Oeste, extremos = fim, tudo estável', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 2, z: 0 },
    ]);
    const applied = applyStable(instances);
    const p = plan(applied);
    expect(kindsAt(p, [
      [0, 0],
      [1, 0],
      [2, 0],
    ])).toEqual(['end', 'straight', 'end']);
    const mid = instAt(applied, 1, 0);
    expect(mid.tileId).toBe('dirt_path_1x1');
    expect(mid.rotation).toBe(90); // canónica N-S → Leste-Oeste
    for (const inst of applied) expect(inst.tileId).toBe('dirt_path_1x1');
  });
});

// ── 3. Linha vertical ──────────────────────────────────────────────────────
describe('T3 · linha vertical (reta)', () => {
  it('já colocada na orientação certa → plano vazio, classificação correta', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 0, z: 1 },
      { x: 0, z: 2 },
    ]);
    const p = plan(instances);
    expect(p.changes).toEqual([]);
    expect(kindsAt(p, [
      [0, 0],
      [0, 1],
      [0, 2],
    ])).toEqual(['end', 'straight', 'end']);
    expect(instAt(applyStable(instances), 0, 1).rotation).toBe(0);
  });
});

// ── 4. Curva em L ──────────────────────────────────────────────────────────
describe('T4 · curva em L', () => {
  it('canto vira Curva de Caminho com as duas ligações exatas', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 0, z: 1 },
      { x: 1, z: 1 },
    ]);
    const applied = applyStable(instances);
    const p = plan(applied);
    expect(nodeAt(p, 0, 1).kind).toBe('curve');
    const corner = instAt(applied, 0, 1);
    expect(corner.tileId).toBe('dirt_path_curve_1x1');
    expect(nodeAt(p, 0, 0).kind).toBe('end');
    expect(nodeAt(p, 1, 1).kind).toBe('end');
  });
});

// ── 5. Forma em U ──────────────────────────────────────────────────────────
describe('T5 · forma em U (2 curvas)', () => {
  it('dois cantos resolvem-se para curvas; pontas ficam como fim', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 0, z: 1 },
      { x: 0, z: 2 },
      { x: 1, z: 2 },
      { x: 2, z: 2 },
      { x: 2, z: 1 },
      { x: 2, z: 0 },
    ]);
    const applied = applyStable(instances);
    const p = plan(applied);
    expect(nodeAt(p, 0, 2).kind).toBe('curve');
    expect(nodeAt(p, 2, 2).kind).toBe('curve');
    expect(instAt(applied, 0, 2).tileId).toBe('dirt_path_curve_1x1');
    expect(instAt(applied, 2, 2).tileId).toBe('dirt_path_curve_1x1');
    expect(nodeAt(p, 0, 0).kind).toBe('end');
    expect(nodeAt(p, 2, 0).kind).toBe('end');
    const curves = p.nodes.filter((n) => n.kind === 'curve');
    expect(curves).toHaveLength(2);
  });
});

// ── 6. Entroncamento em T ──────────────────────────────────────────────────
describe('T6 · entroncamento em T', () => {
  it('nó de 3 direções vira T de Caminho na rotação certa', () => {
    const instances = makeInstances([
      { x: 1, z: 0 },
      { x: 1, z: 1 },
      { x: 1, z: 2 },
      { x: 2, z: 1 },
    ]);
    const applied = applyStable(instances);
    const p = plan(applied);
    expect(nodeAt(p, 1, 1).kind).toBe('t');
    const hub = instAt(applied, 1, 1);
    expect(hub.tileId).toBe('dirt_path_t_1x1');
    expect(hub.rotation).toBe(0); // canónica S-N-E já corresponde às ligações
    expect(nodeAt(p, 2, 1).kind).toBe('end');
  });
});

// ── 7. Cruzamento ──────────────────────────────────────────────────────────
describe('T7 · cruzamento', () => {
  it('nó de 4 direções vira Cruzamento de Caminho', () => {
    const instances = makeInstances([
      { x: 1, z: 1 },
      { x: 0, z: 1 },
      { x: 2, z: 1 },
      { x: 1, z: 0 },
      { x: 1, z: 2 },
    ]);
    const applied = applyStable(instances);
    const p = plan(applied);
    expect(nodeAt(p, 1, 1).kind).toBe('cross');
    expect(instAt(applied, 1, 1).tileId).toBe('dirt_path_cross_1x1');
    expect(p.nodes.filter((n) => n.kind === 'cross')).toHaveLength(1);
  });
});

// ── 8. Adicionar ramal ─────────────────────────────────────────────────────
describe('T8 · adicionar ramal', () => {
  it('só o nó afetado muda (para T); as peças restantes ficam intactas', () => {
    const base = applyStable(
      makeInstances([
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 2, z: 0 },
      ])
    );
    const before0 = { ...instAt(base, 0, 0) };
    const before2 = { ...instAt(base, 2, 0) };

    const withBranch = [...base, ...makeInstances([{ x: 1, z: 1 }]).map((n) => ({ ...n, instanceId: 'b0' }))];
    const applied = applyStable(withBranch);

    expect(instAt(applied, 1, 0).tileId).toBe('dirt_path_t_1x1');
    const after0 = instAt(applied, 0, 0);
    const after2 = instAt(applied, 2, 0);
    expect({ tileId: after0.tileId, rotation: after0.rotation }).toEqual({
      tileId: before0.tileId,
      rotation: before0.rotation,
    });
    expect({ tileId: after2.tileId, rotation: after2.rotation }).toEqual({
      tileId: before2.tileId,
      rotation: before2.rotation,
    });
    expect(plan(applied).nodes.find((n) => n.instanceId === 'b0')?.kind).toBe('end');
  });
});

// ── 9. Remover ramal ───────────────────────────────────────────────────────
describe('T9 · remover ramal', () => {
  it('o nó central volta a reta; nada mais muda', () => {
    const base = applyStable(
      makeInstances([
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 2, z: 0 },
      ])
    );
    const withBranch = [...base, ...makeInstances([{ x: 1, z: 1 }]).map((n) => ({ ...n, instanceId: 'b0' }))];
    const withT = applyStable(withBranch);
    expect(instAt(withT, 1, 0).tileId).toBe('dirt_path_t_1x1');

    const removed = withT.filter((n) => n.instanceId !== 'b0');
    const applied = applyStable(removed);
    const back = instAt(applied, 1, 0);
    expect(back.tileId).toBe('dirt_path_1x1');
    expect(back.rotation).toBe(90);
    expect(instAt(applied, 0, 0).rotation).toBe(90);
    expect(instAt(applied, 2, 0).rotation).toBe(90);
  });
});

// ── 10. Remover peça central ───────────────────────────────────────────────
describe('T10 · remover peça central', () => {
  it('MISSÃO PONTES: o vão entre topos ganha ponte; sem vão, isoladas preservam-se', () => {
    const base = applyStable(
      makeInstances([
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 2, z: 0 },
      ])
    );
    const removed = base.filter((n) => !(n.anchorCell.x === 1 && n.anchorCell.z === 0));
    const p = plan(removed);
    // o vazio de1 célula entre topos alinhados da mesma família é tapado
    expect(p.additions).toHaveLength(1);
    expect(p.additions[0].tileId).toBe('dirt_path_bridge_1x1');
    expect(p.changes).toEqual([]); // as pontas mantêm a orientação já resolvida
    expect(p.removals).toEqual([]);
    const applied = applyStable(removed);
    expect(applied).toHaveLength(3); // 2 caminhos + 1 tábua

    // preservação clássica: topos distantes demais para ponte → isolados e intactos
    const far = makeInstances([
      { x: 0, z: 0 },
      { x: 9, z: 0 },
    ]);
    const pf = plan(far);
    expect(pf.nodes).toHaveLength(2);
    expect(pf.nodes.every((n) => n.kind === 'isolated')).toBe(true);
    expect(pf.changes).toEqual([]);
    expect(pf.additions).toEqual([]);
  });
});

// ── 11. Mudar direção ──────────────────────────────────────────────────────
describe('T11 · mudar direção (reta vira curva)', () => {
  it('ao juntar um ramal horizontal, o nó passa de reta a curva', () => {
    const vLine = applyStable(
      makeInstances([
        { x: 0, z: 0 },
        { x: 0, z: 1 },
        { x: 0, z: 2 },
      ])
    );
    expect(instAt(vLine, 0, 0).tileId).toBe('dirt_path_1x1');

    const turned = [...vLine, ...makeInstances([{ x: 1, z: 0 }]).map((n) => ({ ...n, instanceId: 'x0' }))];
    const applied = applyStable(turned);

    const corner = instAt(applied, 0, 0);
    expect(corner.tileId).toBe('dirt_path_curve_1x1');
    const p = plan(applied);
    expect(nodeAt(p, 0, 0).kind).toBe('curve');
    expect(nodeAt(p, 0, 1).kind).toBe('straight');
    expect(nodeAt(p, 1, 0).kind).toBe('end');
  });
});

// ── 12. Duas estradas que se encontram ─────────────────────────────────────
describe('T12 · duas estradas que se encontram', () => {
  const cells: Cell[] = [
    { x: 0, z: 1 },
    { x: 1, z: 1 },
    { x: 2, z: 1 },
    { x: 3, z: 1 },
    { x: 2, z: 0 },
    { x: 2, z: 2 },
  ];

  it('a interseção torna-se cruzamento automaticamente', () => {
    const applied = applyStable(makeInstances(cells));
    const p = plan(applied);
    expect(nodeAt(p, 2, 1).kind).toBe('cross');
    expect(instAt(applied, 2, 1).tileId).toBe('dirt_path_cross_1x1');
    expect(nodeAt(p, 1, 1).kind).toBe('straight');
    expect(nodeAt(p, 3, 1).kind).toBe('end');
    expect(nodeAt(p, 2, 0).kind).toBe('end');
    expect(nodeAt(p, 2, 2).kind).toBe('end');
  });

  it('ordem de entrada irrelevante → mesmo resultado (determinismo)', () => {
    const a = applyStable(makeInstances(cells));
    const b = applyStable(makeInstances([...cells].reverse()));
    // instanceIds diferentes entre ordens → comparar por posição/tipo/rotação
    const key = (list: TileInstance[]) =>
      list
        .map((n) => `${n.anchorCell.x},${n.anchorCell.z}:${n.tileId}@${n.rotation}`)
        .sort()
        .join('|');
    expect(key(a)).toBe(key(b));
  });
});

// ── 13. Alternar modo (pureza do plano) ────────────────────────────────────
describe('T13 · alternar modo Automática/Manual não muta nada', () => {
  it('planRoadAdaptation é puro: as instâncias ficam byte-a-byte iguais', () => {
    const instances = makeInstances([
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 1, z: 1 },
    ]);
    const before = JSON.stringify(instances);
    const p1 = plan(instances);
    expect(p1.changes.length).toBeGreaterThan(0); // há trabalho pendente…
    expect(JSON.stringify(instances)).toBe(before); // …mas nada foi mutado
    // Em Manual basta não aplicar: o estado do utilizador fica exatamente assim.
    const manualKeeps = JSON.stringify(instances);
    expect(manualKeeps).toBe(before);
  });
});

// ── 14. Preservação de peças alheias ───────────────────────────────────────
describe('T14 · preservação (peças fora da rede)', () => {
  it('grama e estrada isolada não entram no plano; só a rede é tocada', () => {
    const instances: TileInstance[] = [
      ...makeInstances([
        { x: 0, z: 0 },
        { x: 1, z: 0 },
      ]),
      ...makeInstances([
        { x: 5, z: 5, tileId: 'grass_flat' },
        { x: 7, z: 7, tileId: 'road_straight_2x1x2', rot: 0 },
      ]).map((n, i) => ({ ...n, instanceId: `x${i}` })),
    ];
    const p = plan(instances);
    const changedIds = new Set(p.changes.map((c) => c.instanceId));
    expect(changedIds.has('x0')).toBe(false);
    expect(changedIds.has('x1')).toBe(false);
    expect(p.nodes.some((n) => n.instanceId === 'x0')).toBe(false); // grama fora do grafo
    const roadNode = p.nodes.find((n) => n.instanceId === 'x1');
    expect(roadNode?.kind).toBe('isolated'); // estrada solta → preservada
    expect(isRoadManaged('grass_flat')).toBe(false);
    expect(isRoadManaged('dirt_path_1x1')).toBe(true);

    const applied = applyPlan(instances, p);
    expect(instAt(applied, 5, 5).tileId).toBe('grass_flat');
    expect(instAt(applied, 7, 7).tileId).toBe('road_straight_2x1x2');
    expect(instAt(applied, 7, 7).rotation).toBe(0);
  });
});

// ── 15. Continuidade geométrica ────────────────────────────────────────────
describe('T15 · continuidade geométrica (route ports + conectores)', () => {
  it('estrada em linha: portas coincidentes ligam; portas distantes não', () => {
    // Família road (2×1×2) já orientada Leste-Oeste
    const applied = applyStable(
      makeInstances([
        { x: 0, z: 0, tileId: 'road_straight_2x1x2', rot: 90 },
        { x: 2, z: 0, tileId: 'road_straight_2x1x2', rot: 90 },
        { x: 4, z: 0, tileId: 'road_straight_2x1x2', rot: 90 },
      ])
    );
    const [a, b, c] = [instAt(applied, 0, 0), instAt(applied, 2, 0), instAt(applied, 4, 0)];

    const viewOf = (inst: TileInstance) => registry.getRotatedView(inst.tileId, inst.rotation)!;
    const anyPortConnected = (i1: TileInstance, i2: TileInstance): boolean => {
      const v1 = viewOf(i1);
      const v2 = viewOf(i2);
      for (const p1 of v1.routePorts) {
        for (const p2 of v2.routePorts) {
          if (areRoutePortsConnected(p1, i1.anchorCell, p2, i2.anchorCell).connected) return true;
        }
      }
      return false;
    };

    expect(anyPortConnected(a, b), 'vizinhos A–B devem ter portas contíguas').toBe(true);
    expect(anyPortConnected(b, c), 'vizinhos B–C devem ter portas contíguas').toBe(true);
    expect(anyPortConnected(a, c), 'peças separadas NÃO devem ligar').toBe(false);
  });

  it('caminho de terra em linha: conectores face-a-face são compatíveis', () => {
    const applied = applyStable(
      makeInstances([
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 2, z: 0 },
      ])
    );
    const [a, b] = [instAt(applied, 0, 0), instAt(applied, 1, 0)];
    const va = registry.getRotatedView(a.tileId, a.rotation)!;
    const vb = registry.getRotatedView(b.tileId, b.rotation)!;
    // A olha para +x; B (rot 90) tem conector de caminho para -x
    const connA = va.connectors.find((cn) => cn.direction === '+x' && cn.profile === 'dirt_path_05');
    const connB = vb.connectors.find((cn) => cn.direction === '-x' && cn.profile === 'dirt_path_05');
    expect(connA, 'A tem conector de caminho a leste').toBeTruthy();
    expect(connB, 'B tem conector de caminho a oeste').toBeTruthy();
    expect(areConnectorsCompatible(connA!, connB!).compatible).toBe(true);
  });
});

// ── 16. Reprodutibilidade ──────────────────────────────────────────────────
describe('T16 · reprodutibilidade', () => {
  it('dois planos iguais → resultados idênticos; resolve é estável', () => {
    const cells: Cell[] = [
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 1, z: 1 },
      { x: 1, z: 2 },
      { x: 2, z: 1 },
    ];
    const instances = makeInstances(cells);
    const p1 = plan(instances);
    const p2 = plan(instances.map((n) => ({ ...n })));
    expect(JSON.stringify(p1)).toBe(JSON.stringify(p2));

    // resolveRoadConfig devolve sempre a mesma peça+rotação para o mesmo nó
    const hub = p1.nodes.find((n) => n.kind === 't')!;
    expect(hub, 'cenário T16 tem um nó em T').toBeTruthy();
    const family = getRoadFamily(hub.tileId)!;
    const dirs = new Set(hub.dirs as Direction6[]);
    const r1 = resolveRoadConfig({ kind: hub.kind, dirs, family, tileId: hub.tileId }, registry);
    const r2 = resolveRoadConfig({ kind: hub.kind, dirs, family, tileId: hub.tileId }, registry);
    expect(r1).toEqual(r2);
    expect(r1).not.toBeNull();
    expect(r1!.tileId).toBe('dirt_path_t_1x1');

    const applied = applyStable(instances);
    const again = plan(applied);
    expect(again.changes).toEqual([]);
    expect(JSON.stringify(again.nodes)).toBe(JSON.stringify(plan(applied).nodes));
  });
});
