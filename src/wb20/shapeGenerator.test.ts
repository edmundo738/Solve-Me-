/**
 * WB20 — ROUND 4.4: provas do GERADOR DE NOVAS FORMAS (`shapeGenerator`).
 *
 * O critério do dono: o sistema tem de produzir contornos NOVOS a partir
 * de restrições + seed — não uma coleção de polígonos escritos à mão.
 * Estes testes provam: determinismo, controlo por parâmetros, irregularidade
 * real (assimetria, concavidade), rejeição explícita de inválidas,
 * adversariais com validador INDEPENDENTE, integração com o pipeline
 * existente e respeito pela autoridade topológica e pelo controlo do
 * designer.
 */
import { describe, expect, it } from 'vitest';
import {
  generateOutline,
  type ShapeParams,
} from './shapeGenerator';
import type { Vec2XZ } from './contracts';
import { WorldKernel } from './WorldKernel';
import { buildTopSurface } from './topSurfaceBuilder';
import { buildSideWalls } from './sideWallBuilder';
import { assembleSideWalls } from './regionAssembly';

const BASE: ShapeParams = {
  radiusMin: 3,
  radiusMax: 7,
  vertexCountMin: 5,
  vertexCountMax: 11,
  radiusJitter: 0.7,
  angleJitter: 0.35,
  concavity: 0.6,
  asymmetry: 0.7,
  minEdgeMeters: 0.8,
  minAngleRad: 0.35,
  maxAttempts: 40,
};

/* ─────────────── validador INDEPENDENTE (não usa o do módulo) ─────────────── */

function shoelace(ring: Vec2XZ[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    s += a.x * b.z - b.x * a.z;
  }
  return s / 2;
}

function segProperCross(p1: Vec2XZ, p2: Vec2XZ, q1: Vec2XZ, q2: Vec2XZ): boolean {
  const o = (a: Vec2XZ, b: Vec2XZ, c: Vec2XZ) =>
    Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
  const o1 = o(p1, p2, q1);
  const o2 = o(p1, p2, q2);
  const o3 = o(q1, q2, p1);
  const o4 = o(q1, q2, p2);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

/** Validação própria do teste: finitude, arestas, ângulos, cruzamentos. */
function independentValidate(ring: Vec2XZ[], p: ShapeParams): string | null {
  if (ring.length < 3) return '<3 vértices';
  for (const v of ring) {
    if (!Number.isFinite(v.x) || !Number.isFinite(v.z)) return 'não finito';
  }
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    if (Math.hypot(b.x - a.x, b.z - a.z) < p.minEdgeMeters) return `aresta ${i} pequena`;
  }
  for (let i = 0; i < n; i++) {
    const prev = ring[(i + n - 1) % n];
    const cur = ring[i];
    const next = ring[(i + 1) % n];
    const a1 = Math.atan2(prev.z - cur.z, prev.x - cur.x);
    const a2 = Math.atan2(next.z - cur.z, next.x - cur.x);
    let da = Math.abs(a2 - a1);
    if (da > Math.PI) da = 2 * Math.PI - da;
    if (da < p.minAngleRad) return `ângulo ${i} pequeno`;
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segProperCross(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) {
        return `cruzamento ${i}-${j}`;
      }
    }
  }
  return null;
}

function reflexCount(ring: Vec2XZ[]): number {
  let count = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const prev = ring[(i + n - 1) % n];
    const cur = ring[i];
    const next = ring[(i + 1) % n];
    const cross =
      (cur.x - prev.x) * (next.z - cur.z) - (cur.z - prev.z) * (next.x - cur.x);
    if (cross < -1e-12) count++; // CCW: viragem à direita = vértice reflexo
  }
  return count;
}

function expectValidNewShape(seed: number, params = BASE): Vec2XZ[] {
  const r = generateOutline(seed, params);
  if (!r.ok) expect.fail(`seed ${seed}: ${r.reason} — ${r.explain}`);
  expect(r.vertexCount).toBeGreaterThanOrEqual(params.vertexCountMin);
  expect(r.vertexCount).toBeLessThanOrEqual(params.vertexCountMax);
  expect(shoelace(r.ring), 'área positiva (CCW)').toBeGreaterThan(0);
  const v = independentValidate(r.ring, params);
  if (v) expect.fail(`seed ${seed}: validador independente rejeitou — ${v}`);
  return r.ring;
}

/* ─────────────────────────── casos ─────────────────────────── */

describe('R4.4 · Determinismo e controlo por parâmetros', () => {
  it('mesma seed + mesmos parâmetros → MESMO anel (byte-a-byte)', () => {
    const a = generateOutline(1234, BASE);
    const b = generateOutline(1234, BASE);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(JSON.stringify(a.ring)).toBe(JSON.stringify(b.ring));
      expect(a.vertexCount).toBe(b.vertexCount);
      expect(a.rejected).toBe(b.rejected);
    }
  });

  it('seeds diferentes → formas diferentes (não é o mesmo polígono)', () => {
    const seen = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = generateOutline(seed, BASE);
      expect(r.ok, `seed ${seed}`).toBe(true);
      if (r.ok) seen.add(JSON.stringify(r.ring));
    }
    expect(seen.size, '≥4 formas distintas em5 seeds').toBeGreaterThanOrEqual(4);
  });

  it('parâmetros respeitados: vértices, arestas, ângulos, finitude, CCW', () => {
    for (const seed of [7, 42, 1337, 2026, 99999]) {
      expectValidNewShape(seed);
    }
    // intervalo de vértices estrito
    const tight = { ...BASE, vertexCountMin: 6, vertexCountMax: 8 };
    for (const seed of [10, 20, 30]) {
      const r = generateOutline(seed, tight);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.vertexCount).toBeGreaterThanOrEqual(6);
        expect(r.vertexCount).toBeLessThanOrEqual(8);
      }
    }
  });

  it('irregularidade CONTROLADA: sem jitters → regular; com assimetria → desviada', () => {
    const regular: ShapeParams = {
      ...BASE,
      radiusMin: 5,
      radiusMax: 5,
      radiusJitter: 0,
      angleJitter: 0,
      concavity: 0,
      asymmetry: 0,
      vertexCountMin: 8,
      vertexCountMax: 8,
    };
    const r0 = generateOutline(77, regular);
    expect(r0.ok).toBe(true);
    if (r0.ok) {
      for (const v of r0.ring) {
        expect(Math.hypot(v.x, v.z), 'raio exato =5').toBeCloseTo(5, 9);
      }
    }
    // mesmo seed, SÓ assimetria ligada → forma claramente desviada
    const lopsided = generateOutline(77, { ...regular, asymmetry: 1 });
    expect(lopsided.ok).toBe(true);
    if (lopsided.ok && r0.ok) {
      const devs = lopsided.ring.map((v, i) =>
        Math.abs(Math.hypot(v.x, v.z) - Math.hypot(r0.ring[i].x, r0.ring[i].z)),
      );
      expect(Math.max(...devs), 'assimetria muda a forma').toBeGreaterThan(0.5);
    }
  });

  it('concavidade real: reentrâncias aparecem com concavity alto', () => {
    const concave: ShapeParams = { ...BASE, concavity: 1, radiusJitter: 0.4 };
    let withReflex = 0;
    for (let seed = 0; seed < 50; seed++) {
      const r = generateOutline(seed, concave);
      expect(r.ok, `seed ${seed}`).toBe(true);
      if (r.ok && reflexCount(r.ring) > 0) withReflex++;
    }
    expect(withReflex, '≥5 de50 seeds com vértice reflexo').toBeGreaterThanOrEqual(5);
  });
});

describe('R4.4 · Rejeição explícita de geometrias inválidas', () => {
  it('parâmetros inválidos → INVALID_PARAMS (nunca gera)', () => {
    const bad: Array<[string, Partial<ShapeParams>]> = [
      ['radiusMin NaN', { radiusMin: Number.NaN }],
      ['radiusMax<min', { radiusMin: 5, radiusMax: 2 }],
      ['vertexCountMin2', { vertexCountMin: 2 }],
      ['vertexCountMax<min', { vertexCountMin: 8, vertexCountMax: 5 }],
      ['angleJitter0.5', { angleJitter: 0.5 }],
      ['concavity negativa', { concavity: -0.1 }],
      ['minEdge0', { minEdgeMeters: 0 }],
      ['minAngle>π', { minAngleRad: 4 }],
      ['maxAttempts0', { maxAttempts: 0 }],
      ['radiusMin infinito', { radiusMin: Infinity }],
    ];
    for (const [name, patch] of bad) {
      const r = generateOutline(1, { ...BASE, ...patch });
      expect(r.ok, name).toBe(false);
      if (!r.ok) {
        expect(r.reason, name).toBe('INVALID_PARAMS');
        expect(r.explain.length, name).toBeGreaterThan(0);
      }
    }
    const seedNaN = generateOutline(Number.NaN, BASE);
    expect(seedNaN.ok).toBe(false);
    if (!seedNaN.ok) expect(seedNaN.reason).toBe('INVALID_PARAMS');
  });

  it('restrições incompatíveis → NO_VALID_SHAPE explícito (sem silêncio, sem hang)', () => {
    const t0 = performance.now();
    const r = generateOutline(5, {
      ...BASE,
      radiusMin: 1,
      radiusMax: 2,
      minEdgeMeters: 100, // impossível com raios ≤2
      maxAttempts: 5,
    });
    expect(performance.now() - t0, 'termina depressa').toBeLessThan(500);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('NO_VALID_SHAPE');
      expect(r.explain).toContain('5 tentativas');
    }
  });
});

describe('R4.4 · Adversariais: grade de parâmetros ×30 seeds', () => {
  const grid: Array<[string, ShapeParams]> = [
    ['côncavo pesado', { ...BASE, concavity: 1, radiusJitter: 0.9 }],
    ['agudo', { ...BASE, minAngleRad: 0.12, angleJitter: 0.45 }],
    ['poucos vértices', { ...BASE, vertexCountMin: 3, vertexCountMax: 4 }],
    ['muitos vértices', { ...BASE, vertexCountMin: 24, vertexCountMax: 40, minEdgeMeters: 0.35 }],
    ['assimetria total', { ...BASE, asymmetry: 1, radiusJitter: 0.2 }],
    ['arestas mínimas apertadas', { ...BASE, minEdgeMeters: 1.5, radiusMin: 4 }],
  ];
  for (const [name, params] of grid) {
    it(`${name}: todo resultado válido passa o validador INDEPENDENTE`, () => {
      let okCount = 0;
      let explicitFailures = 0;
      for (let seed = 0; seed < 30; seed++) {
        const r = generateOutline(seed, params);
        if (r.ok) {
          okCount++;
          const v = independentValidate(r.ring, params);
          if (v) expect.fail(`seed ${seed}: ${v}`);
        } else {
          // falhanço tem de ser EXPLÍCITO e justificado
          expect(['INVALID_PARAMS', 'NO_VALID_SHAPE']).toContain(r.reason);
          expect(r.explain.length).toBeGreaterThan(0);
          explicitFailures++;
        }
      }
      // a maioria tem de produzir forma nova real (o gerador funciona)
      expect(okCount, `${name}: ≥20/30 gerados`).toBeGreaterThanOrEqual(20);
      void explicitFailures;
    });
  }
});

describe('R4.4 · Integração com os sistemas existentes', () => {
  it('pipeline completo: gerar → DCEL → plano → superfície → paredes', () => {
    const gen = generateOutline(909, BASE);
    expect(gen.ok).toBe(true);
    if (!gen.ok) return;

    const k = new WorldKernel({ seed: 1 });
    const created = k.createRegion({ ring: gen.ring, material: 'grass' });
    expect(created.ok, created.explain ?? '').toBe(true);
    const id = created.affected[0];
    expect(id).toBeTruthy();

    // plano extraído pela autoridade competente
    const plan = k.planPlatform(id);
    expect('ok' in plan, `planPlatform falhou: ${'reason' in plan ? plan.reason : ''}`).toBe(
      false,
    );
    if ('ok' in plan) return;

    // construtores existentes consumem a forma GERADA
    const top = buildTopSurface(plan);
    expect(top.triangleCount).toBeGreaterThanOrEqual(plan.vertexCount - 2);
    const sides = buildSideWalls(plan);
    expect(sides.ringCount).toBe(1);
    expect(sides.indices.length / 3).toBe(plan.outerRing.length * 2);
    for (const v of [...top.positions, ...sides.positions]) {
      expect(Number.isFinite(v)).toBe(true);
    }

    // montagem com uma segunda forma gerada (disjunta — deslocada40m) também funciona
    const gen2 = generateOutline(31337, { ...BASE, radiusMin: 12, radiusMax: 16 });
    expect(gen2.ok).toBe(true);
    if (!gen2.ok) return;
    const far = gen2.ring.map((p) => ({ x: p.x + 40, z: p.z + 40 }));
    const created2 = k.createRegion({ ring: far, material: 'dirt' });
    expect(created2.ok, created2.explain ?? '').toBe(true);
    const plan2 = k.planPlatform(created2.affected[0]);
    if ('ok' in plan2) expect.fail('planPlatform da2ª forma falhou');
    const asm = assembleSideWalls([plan, plan2]);
    const segs =
      plan.outerRing.length + plan2.outerRing.length;
    expect(asm.indices.length / 3).toBe(segs * 2);
    for (const v of asm.positions) expect(Number.isFinite(v)).toBe(true);
  });

  it('autoridade topológica: anel gerado que sobrepõe é VETADO pelo DCEL', () => {
    const gen1 = generateOutline(11, BASE);
    expect(gen1.ok).toBe(true);
    if (!gen1.ok) return;
    const k = new WorldKernel({ seed: 2 });
    const a = k.createRegion({ ring: gen1.ring, material: 'grass' });
    expect(a.ok, a.explain ?? '').toBe(true);
    const idA = a.affected[0];
    const ringBefore = JSON.stringify(k.topology.getRegionOuterRingXZ(idA));

    // segunda forma gerada, transladada2m — sobrepõe a A
    const gen2 = generateOutline(12, BASE);
    expect(gen2.ok).toBe(true);
    if (!gen2.ok) return;
    const overlapping = gen2.ring.map((p) => ({ x: p.x + 2, z: p.z + 2 }));
    const b = k.createRegion({ ring: overlapping, material: 'dirt' });
    expect(b.ok, 'sobreposição tem de ser vetada').toBe(false);
    // estado anterior preservado (anel de A intacto, B não existe)
    expect(JSON.stringify(k.topology.getRegionOuterRingXZ(idA))).toBe(ringBefore);
    expect(k.topology.getAllRegions()).toHaveLength(1);
  });

  it('controlo do designer: vazio protegido e sólidos existentes intactos', () => {
    const k = new WorldKernel({ seed: 3 });
    const quad = (x0: number, z0: number, x1: number, z1: number): Vec2XZ[] => [
      { x: x0, z: z0 },
      { x: x1, z: z0 },
      { x: x1, z: z1 },
      { x: x0, z: z1 },
    ];
    // vazio protegido (intencional, proibido) + sólido existente
    const voidR = k.createRegion({
      ring: quad(20, 20, 26, 26),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    expect(voidR.ok, voidR.explain ?? '').toBe(true);
    const solid = k.createRegion({ ring: quad(0, 0, 6, 6), material: 'grass' });
    expect(solid.ok, solid.explain ?? '').toBe(true);
    const idVoid = voidR.affected[0];
    const idSolid = solid.affected[0];
    const voidBefore = JSON.stringify(k.topology.getRegionOuterRingXZ(idVoid));
    const solidBefore = JSON.stringify(k.topology.getRegionOuterRingXZ(idSolid));

    // gerar e criar uma forma NOVA noutra zona não toma nada do existente
    const gen = generateOutline(555, { ...BASE, radiusMin: 4, radiusMax: 6 });
    expect(gen.ok).toBe(true);
    if (!gen.ok) return;
    const far = gen.ring.map((p) => ({ x: p.x - 40, z: p.z - 40 }));
    const c = k.createRegion({ ring: far, material: 'sand' });
    expect(c.ok, c.explain ?? '').toBe(true);

    // regiões bloqueadas/vazios protegidos preservados
    expect(JSON.stringify(k.topology.getRegionOuterRingXZ(idVoid))).toBe(voidBefore);
    expect(JSON.stringify(k.topology.getRegionOuterRingXZ(idSolid))).toBe(solidBefore);
    const voidRegion = k.topology.getRegion(idVoid);
    expect(voidRegion?.protectedVoid).toBe(true);
    expect(k.explainLast()).toBeTruthy();
    expect(k.topology.getAllRegions()).toHaveLength(3);
  });
});
