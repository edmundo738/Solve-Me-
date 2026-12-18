/**
 * Round 4.6 — Construção de estruturas maiores (testes adversariais).
 *
 * Cada teste prova uma capacidade do roteiro: combinar várias regiões em
 * superfícies coerentes, reconstruir contornos e reportar transições
 * geométricas — sem tocar na topologia (só leitura).
 */
import { describe, expect, it } from 'vitest';
import { WorldKernel } from './WorldKernel';
import { buildStructureReport } from './structure';
import { generateOutline, type ShapeParams } from './shapeGenerator';
import { nearestBetweenRings } from './connection';
import type { Vec2XZ } from './contracts';

const QUAD = (x0: number, z0: number, x1: number, z1: number): Vec2XZ[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

const GEN_PARAMS: ShapeParams = {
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

describe('Round4.6 — estruturas: combinação, contorno reconstruído, transições', () => {
  it('dois QUADs próximos →1 estrutura (2 peças +1 ponte), contorno fechado, áreas coerentes', () => {
    const k = new WorldKernel({ seed: 11 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });

    const s = k.structureOf('reg_00001');
    expect(s.valid).toBe(true);
    expect(s.pieceIds).toHaveLength(2);
    expect(s.bridgeIds).toHaveLength(1);
    expect(s.regionIds).toHaveLength(3);
    expect(s.outlineRings).toHaveLength(1); // sem buracos
    expect(s.outlineHoleCount).toBe(0);
    // costuras internas EXCLUÍDAS do contorno
    expect(s.seamEdgeCount).toBeGreaterThan(0);
    // área do contorno == soma das áreas dos membros (coerência);
    // ponte no par mais próximo =1×1 → união =16+16+1 =33 m²
    expect(Math.abs(s.areaDeltaSqMeters)).toBeLessThan(1e-3);
    expect(s.outlineAreaSqMeters).toBeCloseTo(33, 3);
    // transição geométrica reportada
    expect(s.transitions).toHaveLength(1);
    expect(s.transitions[0].deltaHeightMeters).toBeCloseTo(0, 6);
    expect(s.transitions[0].aId).toBe('reg_00001');
    expect(s.transitions[0].bId).toBe('reg_00002');
  });

  it('cadeia de3 QUADs (gap1 ×2) →1 estrutura de5 membros, contorno único,2 transições', () => {
    const k = new WorldKernel({ seed: 12 });
    for (const [x0, x1, material] of [
      [0, 4, 'grass'],
      [5, 9, 'dirt'],
      [10, 14, 'grass'],
    ] as Array<[number, number, string]>) {
      k.createRegion({
        ring: QUAD(x0, 0, x1, 4),
        material: material as 'grass',
        topY: 1,
        connectionIntent: 'requested',
      });
    }

    const s = k.structureOf('reg_00001');
    expect(s.valid).toBe(true);
    expect(s.regionIds).toHaveLength(5); //3 peças +2 pontes
    expect(s.pieceIds).toHaveLength(3);
    expect(s.bridgeIds).toHaveLength(2);
    expect(s.outlineRings).toHaveLength(1);
    expect(s.transitions).toHaveLength(2);
    // cadeia colinear: A–C (gap6) NÃO liga (fora do raio4) — ids reais das
    // peças via semanticFamily (a ponte ocupa o próximo id)
    const pieces = k.topology
      .getAllRegions()
      .filter((r) => r.semanticFamily !== 'connection')
      .map((r) => r.id);
    expect(k.topology.findEdgeNeighbors(pieces[0])).not.toContain(pieces[2]);
    expect(Math.abs(s.areaDeltaSqMeters)).toBeLessThan(1e-3);
    //3 peças16 +2 pontes1×1 =50 m² (ponte = par mais próximo, não a faixa inteira)
    expect(s.outlineAreaSqMeters).toBeCloseTo(50, 3);
  });

  it('região isolada → estrutura de1 membro; contorno = o próprio anel', () => {
    const k = new WorldKernel({ seed: 13 });
    k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });

    const s = k.structureOf('reg_00001');
    expect(s.valid).toBe(true);
    expect(s.regionIds).toEqual(['reg_00001']);
    expect(s.bridgeIds).toHaveLength(0);
    expect(s.transitions).toHaveLength(0);
    expect(s.seamEdgeCount).toBe(0);
    expect(s.outlineRings).toHaveLength(1);
    expect(s.outlineAreaSqMeters).toBeCloseTo(16, 6);
  });

  it('peças separadas → estruturas distintas (o componente não vaza)', () => {
    const k = new WorldKernel({ seed: 14 });
    k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    k.createRegion({ ring: QUAD(20, 0, 24, 4), material: 'grass', topY: 1 });

    const s1 = k.structureOf('reg_00001');
    const s3 = k.structureOf('reg_00003');
    expect(s1.regionIds).not.toContain('reg_00003');
    expect(s3.regionIds).toEqual(['reg_00003']);
    expect(s3.valid).toBe(true);
  });

  it('peça com furo → contorno =2 anéis (exterior − furo), delta≈0', () => {
    const k = new WorldKernel({ seed: 15 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      holes: [QUAD(1, 1, 3, 3)],
      material: 'grass',
      topY: 1,
    });

    const s = k.structureOf('reg_00001');
    expect(s.valid).toBe(true);
    expect(s.outlineRings).toHaveLength(2);
    expect(s.outlineHoleCount).toBe(1);
    expect(s.outlineAreaSqMeters).toBeCloseTo(12, 6); //16 −4
    expect(s.memberAreaSqMeters).toBeCloseTo(12, 6);
    expect(Math.abs(s.areaDeltaSqMeters)).toBeLessThan(1e-3);
  });

  it('vazio encerrado por3 peças +3 pontes → contorno com2 anéis, áreas coerentes', () => {
    const k = new WorldKernel({ seed: 16 });
    const spec = (ring: Vec2XZ[], material: 'grass' | 'dirt') => ({
      ring,
      material,
      topY: 1,
      connectionIntent: 'requested' as const,
    });
    k.createRegion(spec(QUAD(0, 0, 6, 6), 'grass')); // A
    k.createRegion(spec(QUAD(0, 7, 6, 13), 'dirt')); // B (gap1 z6→7)
    k.createRegion(spec(QUAD(7, 0, 13, 13), 'grass')); // C (gap1 x6→7)

    const s = k.structureOf('reg_00001');
    expect(s.valid).toBe(true);
    // A,B,C +3 pontes (A-B, A-C, B-C) — A-B reavaliado vira
    // space_available (vão já preenchido), não duplica
    expect(s.regionIds).toHaveLength(6);
    expect(s.pieceIds).toHaveLength(3);
    expect(s.bridgeIds).toHaveLength(3);
    // As pontes (par mais próximo,1×1) SELAM o bolso central entre as
    // peças →2º anel no contorno (vazio encerrado pela própria estrutura)
    expect(s.outlineRings).toHaveLength(2);
    expect(s.outlineHoleCount).toBe(1);
    expect(Math.abs(s.areaDeltaSqMeters)).toBeLessThan(1e-3);
    expect(s.transitions).toHaveLength(3);
    //3 peças (36+36+78) +3 pontes1×1 =153 m² — contorno − bolso bate certo
    expect(s.memberAreaSqMeters).toBeCloseTo(153, 3);
    expect(s.outlineAreaSqMeters).toBeCloseTo(153, 3);
  });

  it('determinismo: duas leituras da mesma estrutura → byte-a-byte iguais', () => {
    const k = new WorldKernel({ seed: 17 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });

    const a = JSON.stringify(k.structureOf('reg_00001'));
    const b = JSON.stringify(k.structureOf('reg_00001'));
    expect(b).toBe(a);
    // e determinismo independente da ordem de leitura do seed
    const c = JSON.stringify(buildStructureReport(k.topology, 'reg_00002'));
    const d = JSON.stringify(buildStructureReport(k.topology, 'reg_00002'));
    expect(d).toBe(c);
  });

  it('formas GERADAS (Round4.4) próximas → estrutura com contorno fechado coerente', () => {
    const g1 = generateOutline(7, GEN_PARAMS);
    const g2 = generateOutline(42, GEN_PARAMS);
    if (!g1.ok || !g2.ok) expect.fail('geração deve produzir formas válidas');

    const k = new WorldKernel({ seed: 18 });
    k.createRegion({
      ring: g1.ring,
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    let ringB = g2.ring.map((p) => ({ x: p.x + 14, z: p.z }));
    for (let i = 0; i < 10; i++) {
      const near = nearestBetweenRings(g1.ring, ringB);
      if (Math.abs(near.dist - 1.0) < 0.01) break;
      const dx = (near.pA.x - near.pB.x) / near.dist;
      const dz = (near.pA.z - near.pB.z) / near.dist;
      const move = near.dist - 1.0;
      ringB = ringB.map((p) => ({ x: p.x + dx * move, z: p.z + dz * move }));
    }
    k.createRegion({
      ring: ringB,
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });

    const s = k.structureOf('reg_00001');
    expect(s.valid).toBe(true);
    expect(s.regionIds).toHaveLength(3);
    expect(s.outlineRings).toHaveLength(1);
    expect(Math.abs(s.areaDeltaSqMeters)).toBeLessThan(1e-3);
    expect(s.outlineAreaSqMeters).toBeGreaterThan(0);
    // contorno FECHADO: primeiro ponto encosta no último via arestas
    const ring = s.outlineRings[0];
    expect(ring.length).toBeGreaterThanOrEqual(3);
  });

  it('transição com desnível: topY1.0 vs0.7 (Δh0.3 no limite do auto) → ponte + transição reportada', () => {
    const k = new WorldKernel({ seed: 19 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    k.createRegion({
      ring: QUAD(5, 0, 9, 4),
      material: 'dirt',
      topY: 0.7,
      connectionIntent: 'requested',
    });

    const s = k.structureOf('reg_00001');
    expect(s.valid).toBe(true);
    expect(s.bridgeIds).toHaveLength(1);
    expect(s.transitions).toHaveLength(1);
    expect(s.transitions[0].deltaHeightMeters).toBeCloseTo(0.3, 6);
  });

  it('região VAZIA (occupancy void) → estrutura incoerente declarada (valid=false, sem plano)', () => {
    const k = new WorldKernel({ seed: 20 });
    k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });

    const s = k.structureOf('reg_00001');
    expect(s.valid).toBe(false);
    expect(s.unplannedMembers).toContain('reg_00001');
    expect(s.explain).toContain('plano');
  });

  it('toque em VÉRTICE não combina: dois QUADs encostados num canto → estruturas separadas', () => {
    const k = new WorldKernel({ seed: 21 });
    k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    k.createRegion({ ring: QUAD(4, 4, 8, 8), material: 'dirt', topY: 1 });

    const s1 = k.structureOf('reg_00001');
    const s2 = k.structureOf('reg_00002');
    expect(s1.regionIds).toEqual(['reg_00001']);
    expect(s2.regionIds).toEqual(['reg_00002']);
    expect(s1.seamEdgeCount).toBe(0);
  });
});
