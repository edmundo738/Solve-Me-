/**
 * WB20 — ROUND 4.5: ADAPTAÇÃO INTELIGENTE (comportamento predefinido).
 *
 * Regra do proprietário: proximidade não obriga a ligação, mas o
 * comportamento predefinido tem de ser inteligente — peças compatíveis e
 * suficientemente próximas → o sistema TENTA resolver a conexão; o
 * designer pode impedir (intenção, locked, vazios, camadas).
 *
 * Estas provas cobrem: default Q-002 (unknown → separadas), execução
 * automática com intenção registada, proposta pendente + confirmação,
 * vetos do designer, camadas, vazios, obstáculo, determinismo,
 * re-entrância, integração com formas GERADAS (4.4) e limpeza na remoção.
 */
import { describe, expect, it } from 'vitest';
import { WorldKernel } from './WorldKernel';
import {
  confirmConnectionProposal,
  evaluateConnection,
  nearestBetweenRings,
} from './connection';
import { generateOutline, type ShapeParams } from './shapeGenerator';
import { planPlatform } from './platformPlan';
import { buildTopSurface } from './topSurfaceBuilder';
import { buildSideWalls } from './sideWallBuilder';
import { assembleSideWalls } from './regionAssembly';

const QUAD = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

describe('R4.5 · Comportamento predefinido: peças próximas → o sistema tenta', () => {
  it('default (unknown) → AVALIA e mantém separadas; sem mutação; Q-002 preservado', () => {
    const k = new WorldKernel({ seed: 1 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    // primeira criação: sem vizinhos → sem campo adaptation
    expect(a.adaptation).toBeUndefined();

    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    expect(b.ok).toBe(true);
    // o sistema TENTOU (avaliou o par) mas Q-002 diz: desconhecer não autoriza
    expect(b.adaptation?.evaluated).toBe(1);
    expect(b.adaptation?.executedPairs).toHaveLength(0);
    expect(b.adaptation?.proposed).toHaveLength(0);
    expect(b.adaptation?.keptSeparate).toHaveLength(1);
    expect(b.adaptation?.keptSeparate[0].rule).toBe('intent_known');
    // nenhuma ponte: só as2 peças existem
    expect(k.validateTopology().regionCount).toBe(2);
    expect(k.validateTopology().valid).toBe(true);
  });

  it('intenção requested nas DUAS peças + gap≤1.5 → LIGA automaticamente na criação', () => {
    const k = new WorldKernel({ seed: 2 });
    const a = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    const b = k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(b.ok).toBe(true);
    expect(b.adaptation?.evaluated).toBe(1);
    expect(b.adaptation?.executedPairs).toHaveLength(1);
    const bridgeIds = b.adaptation?.executedPairs[0].bridgeIds ?? [];
    expect(bridgeIds.length).toBeGreaterThanOrEqual(1);
    expect(k.validateTopology().regionCount).toBe(3);
    expect(k.validateTopology().valid).toBe(true);

    // a ponte partilha ARESTAS com A e com B (ligação topológica real)
    const relA = k.relations(a.affected[0]);
    const relB = k.relations(b.affected[0]);
    for (const id of bridgeIds) {
      expect(relA.edgeShared, 'ponte liga a A').toContain(id);
      expect(relB.edgeShared, 'ponte liga a B').toContain(id);
    }
    // honestidade: A foi MODIFICADO pela ponte → consta como afetado, não preservado
    expect(b.affected).toContain(a.affected[0]);
    expect(b.preserved).not.toContain(a.affected[0]);
    expect(b.explain).toContain('adaptação de proximidade');
  });

  it('gap intermediário (1.5<d≤4) → PROPOSTA pendente; sem ponte; confirmação é a única via', () => {
    const k = new WorldKernel({ seed: 3 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    const b = k.createRegion({
      ring: QUAD(7, 0, 11, 4), // gap3.0
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(b.adaptation?.evaluated).toBe(1);
    expect(b.adaptation?.proposed).toHaveLength(1);
    expect(b.adaptation?.executedPairs).toHaveLength(0);
    expect(k.validateTopology().regionCount).toBe(2); // NADA executado

    // proposta pendente acessível ao designer
    const pending = k.pendingConnectionProposals();
    expect(pending).toHaveLength(1);
    expect(pending[0].outcome).toBe('propose');

    // confirmação explícita é a ÚNICA via (reavalia e executa)
    const exec = confirmConnectionProposal(k, pending[0]);
    expect(exec.ok, exec.explain).toBe(true);
    expect(k.validateTopology().regionCount).toBe(3);
    expect(k.validateTopology().valid).toBe(true);
  });

  it('forbidden de UM lado vence métricas perfeitas → separadas (designer_intent)', () => {
    const k = new WorldKernel({ seed: 4 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'forbidden',
    });
    const b = k.createRegion({
      ring: QUAD(5, 0, 9, 4), // gap1.0 perfeito
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(b.adaptation?.keptSeparate[0].rule).toBe('designer_intent');
    expect(b.adaptation?.executedPairs).toHaveLength(0);
    expect(k.validateTopology().regionCount).toBe(2);
  });

  it('locked → separadas (locked); a peça bloqueada fica intocada', () => {
    const k = new WorldKernel({ seed: 5 });
    const a = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      locked: true,
      connectionIntent: 'requested',
    });
    const snap = JSON.stringify(k.topology.getRegionOuterRingXZ(a.affected[0]));
    const b = k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(b.adaptation?.keptSeparate[0].rule).toBe('locked');
    expect(k.validateTopology().regionCount).toBe(2);
    expect(JSON.stringify(k.topology.getRegionOuterRingXZ(a.affected[0]))).toBe(snap);
  });

  it('vazio protegido → separadas (protected_void) — decisão do designer intacta', () => {
    const k = new WorldKernel({ seed: 6 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
      // ambas marcadas: a intenção passa e o VETO do vazio é que decide
      connectionIntent: 'requested',
    });
    const solid = k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(solid.adaptation?.keptSeparate[0].rule).toBe('protected_void');
    expect(k.validateTopology().regionCount).toBe(2);
    // o vazio continua protegido
    const voidRegion = k.topology.getRegion(k.topology.getAllRegions()[0].id);
    expect(voidRegion?.protectedVoid).toBe(true);
  });

  it('vazio proposal-only → separadas (not_solid) — ponte não liga a vazios', () => {
    const k = new WorldKernel({ seed: 7 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'proposal-only' },
      connectionIntent: 'requested',
    });
    const solid = k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(solid.adaptation?.keptSeparate[0].rule).toBe('not_solid');
    expect(k.validateTopology().regionCount).toBe(2);
  });

  it('camadas diferentes → separadas (layer_match) — a MESMA regra da montagem4.3.1', () => {
    const k = new WorldKernel({ seed: 8 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      layer: 0,
      connectionIntent: 'requested',
    });
    const b = k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      layer: 1,
      connectionIntent: 'requested',
    });
    expect(b.adaptation?.keptSeparate[0].rule).toBe('layer_match');
    expect(k.validateTopology().regionCount).toBe(2);
    // mesmo avaliando com override explícito, a regra de camada mantém
    const dec = evaluateConnection(k, k.topology.getAllRegions()[0].id, b.affected[0], 'requested');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesFailed).toContain('layer_match');
  });

  it('obstáculo no vão → separadas (space_available) e obstáculo INTACTO', () => {
    const k = new WorldKernel({ seed: 9 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    // designer proíbe ligar AO obstáculo (decisão explícita preservada)
    const obstacle = k.createRegion({
      ring: QUAD(5, 0, 7, 4), // ocupa exatamente o vão A-B
      material: 'stone',
      topY: 1,
      connectionIntent: 'forbidden',
    });
    const snap = JSON.stringify(k.topology.getRegionOuterRingXZ(obstacle.affected[0]));
    const b = k.createRegion({
      ring: QUAD(8, 0, 12, 4), // A-B gap4.0, atravessa o obstáculo
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    // pares avaliados: B-obstáculo (forbidden) e B-A (pegada sobre o obstáculo)
    expect(b.adaptation?.evaluated).toBe(2);
    const rules = b.adaptation?.keptSeparate.map((k2) => k2.rule) ?? [];
    expect(rules).toContain('designer_intent');
    expect(rules).toContain('space_available');
    expect(b.adaptation?.executedPairs).toHaveLength(0);
    expect(k.validateTopology().regionCount).toBe(3);
    expect(JSON.stringify(k.topology.getRegionOuterRingXZ(obstacle.affected[0]))).toBe(snap);
  });
});

describe('R4.5 · Determinismo, re-entrância e integração', () => {
  function buildCenario(seed: number): {
    k: WorldKernel;
    resumo: unknown;
  } {
    const k = new WorldKernel({ seed });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    const b = k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    return { k, resumo: b.adaptation };
  }

  it('mesmo cenário duas vezes → MESMO resumo de adaptação e mesmo mundo', () => {
    const r1 = buildCenario(11);
    const r2 = buildCenario(11);
    expect(JSON.stringify(r1.resumo)).toBe(JSON.stringify(r2.resumo));
    expect(r1.k.validateTopology().regionCount).toBe(
      r2.k.validateTopology().regionCount,
    );
    const ids1 = r1.k.topology.getAllRegions().map((r) => r.id);
    const ids2 = r2.k.topology.getAllRegions().map((r) => r.id);
    expect(ids1).toEqual(ids2);
  });

  it('re-entrância: a ponte criada na adaptação NÃO dispara nova adaptação', () => {
    const { k, resumo } = buildCenario(12);
    // contagem EXATA: A + B +1 ponte — sem adaptação em cascata
    expect(k.validateTopology().regionCount).toBe(3);
    // o report da própria ponte (criada durante adaptação) não tem adaptation
    const bridgeId = (resumo as { executedPairs: Array<{ bridgeIds: string[] }> })
      .executedPairs[0].bridgeIds[0];
    const bridgeRegion = k.topology.getRegion(bridgeId);
    expect(bridgeRegion).toBeTruthy();
    // sem pares extras avaliados: só1 par no resumo
    expect((resumo as { evaluated: number }).evaluated).toBe(1);
  });

  it('formas GERADAS (Round 4.4) próximas → ligadas; pipeline de malha válido', () => {
    const params: ShapeParams = {
      radiusMin: 3,
      radiusMax: 6,
      vertexCountMin: 5,
      vertexCountMax: 9,
      radiusJitter: 0.6,
      angleJitter: 0.3,
      concavity: 0.5,
      asymmetry: 0.6,
      minEdgeMeters: 0.8,
      minAngleRad: 0.3,
      maxAttempts: 40,
    };
    const g1 = generateOutline(7, params);
    const g2 = generateOutline(42, params);
    expect(g1.ok && g2.ok).toBe(true);
    if (!g1.ok || !g2.ok) return;

    const k = new WorldKernel({ seed: 13 });
    const a = k.createRegion({
      ring: g1.ring,
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(a.ok, a.explain ?? '').toBe(true);

    // Aproximar B iterativamente até gap≈1.0 na direção do par mais próximo
    let ringB = g2.ring.map((p) => ({ x: p.x + 14, z: p.z }));
    for (let i = 0; i < 8; i++) {
      const near = nearestBetweenRings(g1.ring, ringB);
      if (Math.abs(near.dist - 1.0) < 0.01) break;
      const dx = (near.pA.x - near.pB.x) / near.dist;
      const dz = (near.pA.z - near.pB.z) / near.dist;
      const move = near.dist - 1.0;
      ringB = ringB.map((p) => ({ x: p.x + dx * move, z: p.z + dz * move }));
    }
    const finalGap = nearestBetweenRings(g1.ring, ringB).dist;
    expect(finalGap).toBeGreaterThan(0.5);
    expect(finalGap).toBeLessThan(1.5);

    const b = k.createRegion({
      ring: ringB,
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(b.ok, b.explain ?? '').toBe(true);
    expect(b.adaptation?.evaluated).toBe(1);
    expect(
      b.adaptation?.executedPairs,
      `gap=${finalGap.toFixed(2)} — pares: ${JSON.stringify(b.adaptation)}`,
    ).toHaveLength(1);
    expect(k.validateTopology().regionCount).toBe(3);
    expect(k.validateTopology().valid).toBe(true);

    // pipeline de malha sobre TODAS as regiões (A, B e ponte gerada) —
    // wrapper do kernel: resolve material da ocupação lógica (a ponte
    // tem semanticFamily 'connection', não um material de strata).
    const plans = k.topology
      .getAllRegions()
      .map((r) => k.planPlatform(r.id))
      .filter((p): p is import('./contracts').PlatformPlan => !('ok' in p));
    expect(plans).toHaveLength(3);
    for (const p of plans) {
      if ('ok' in p) continue;
      const top = buildTopSurface(p);
      const sides = buildSideWalls(p);
      expect(top.triangleCount).toBeGreaterThan(0);
      expect(sides.indices.length / 3).toBe(p.outerRing.length * 2);
      for (const v of [...top.positions, ...sides.positions]) {
        expect(Number.isFinite(v)).toBe(true);
      }
    }
    const asm = assembleSideWalls(plans);
    const totalSegs = plans.reduce(
      (n, p) => n + ('ok' in p ? 0 : p.outerRing.length),
      0,
    );
    const wallTris = asm.indices.length / 3;
    expect(wallTris).toBeGreaterThan(0);
    // A ponte PARTILHA arestas com A e B → a montagem SUPRIME as paredes
    // internas (regra R4.13/4.3): menos triângulos que o máximo sem ligação.
    expect(wallTris).toBeLessThan(totalSegs * 2);
    for (const v of asm.positions) expect(Number.isFinite(v)).toBe(true);
  });

  it('remover uma peça limpa a intenção e as propostas pendentes dela', () => {
    const k = new WorldKernel({ seed: 14 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    const b = k.createRegion({
      ring: QUAD(7, 0, 11, 4), // gap3.0 → proposta pendente
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    expect(k.pendingConnectionProposals()).toHaveLength(1);

    const rm = k.removeRegion(b.affected[0]);
    expect(rm.ok, rm.explain).toBe(true);
    expect(k.pendingConnectionProposals()).toHaveLength(0);
    expect(k.connectionIntentOf(b.affected[0])).toBe('unknown');
    expect(k.validateTopology().regionCount).toBe(1);
  });
});
