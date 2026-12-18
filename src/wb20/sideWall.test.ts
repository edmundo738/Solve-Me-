/**
 * WB20 — ROUND 4.11: provas geométricas das PAREDES LATERAIS
 * (`SideWallBuilder` — Round 4.2).
 *
 * Cada caso válido passa por `verify()` que prova OS DOZE critérios do
 * dono: finitude, topY/baseY, sem degenerados, normais = winding,
 * normais para fora do sólido (exterior → ar, furo → vazio), ringCount,
 * cobertura total dos segmentos (sem omissões NEM duplicações),
 * determinismo, plano inalterado, buffers coerentes e continuidade nos
 * cantos. Os casos adversariais tentam DELIBERADAMENTE encontrar erros
 * de orientação, paredes em falta e descontinuidades.
 */
import { describe, expect, it } from 'vitest';
import type { PlatformPlan, Vec2XZ } from './contracts';
import { buildSideWalls, sideWallBuilder } from './sideWallBuilder';

/* ─────────────────────────── geometrias de prova ─────────────────────────── */

const TRI: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 4, z: 0 },
  { x: 0, z: 3 },
];
const QUAD_ASYM: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 5, z: 0 },
  { x: 4, z: 3 },
  { x: 1, z: 2 },
];
const PENT_IRREGULAR: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 4, z: 0 },
  { x: 5, z: 2 },
  { x: 3, z: 4 },
  { x: 1, z: 3 },
];
const C_SHAPE: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 2 },
  { x: 2, z: 2 },
  { x: 2, z: 4 },
  { x: 6, z: 4 },
  { x: 6, z: 6 },
  { x: 0, z: 6 },
];
const U_SHAPE: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 6 },
  { x: 4, z: 6 },
  { x: 4, z: 2 },
  { x: 2, z: 2 },
  { x: 2, z: 6 },
  { x: 0, z: 6 },
];
const MULTI_NOTCH: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 10, z: 0 },
  { x: 10, z: 8 },
  { x: 8, z: 8 },
  { x: 8, z: 6 },
  { x: 6, z: 6 },
  { x: 6, z: 8 },
  { x: 4, z: 8 },
  { x: 4, z: 6 },
  { x: 2, z: 6 },
  { x: 2, z: 8 },
  { x: 0, z: 8 },
];
const DEEP_SLOT: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 8, z: 0 },
  { x: 8, z: 8 },
  { x: 5, z: 8 },
  { x: 5, z: 1 },
  { x: 3, z: 1 },
  { x: 3, z: 8 },
  { x: 0, z: 8 },
];
const SQUARE6: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 6 },
  { x: 0, z: 6 },
];
const HOLE_CENTER: Vec2XZ[] = [
  { x: 2, z: 2 },
  { x: 4, z: 2 },
  { x: 4, z: 4 },
  { x: 2, z: 4 },
];
const HOLE_OFFSET: Vec2XZ[] = [
  { x: 3.5, z: 1 },
  { x: 5.5, z: 1 },
  { x: 5.5, z: 3 },
  { x: 3.5, z: 3 },
];
const WIDE: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 10, z: 0 },
  { x: 10, z: 6 },
  { x: 0, z: 6 },
];
const HOLE_A: Vec2XZ[] = [
  { x: 1, z: 1 },
  { x: 3, z: 1 },
  { x: 3, z: 3 },
  { x: 1, z: 3 },
];
const HOLE_B: Vec2XZ[] = [
  { x: 6, z: 1 },
  { x: 8, z: 1 },
  { x: 8, z: 4 },
  { x: 6, z: 4 },
];
/** Quad com aresta minúscula (0.02) — comprimentos muito diferentes. */
const TINY_EDGE: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 3 },
  { x: 5.98, z: 3 },
  { x: 0, z: 3 },
];
/** Triângulo de canto agudo. */
const ACUTE: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 9, z: 0 },
  { x: 0.5, z: 0.8 },
];

function makePlan(
  outer: Vec2XZ[],
  holes: Vec2XZ[][] = [],
  elevation: { baseY: number; topY: number } = { baseY: 0, topY: 1 },
): PlatformPlan {
  return {
    regionId: 'reg_wall',
    layer: 0,
    elevation,
    material: 'grass',
    shapeKind: 'quad',
    outline: outer,
    outerRing: outer,
    holes,
    areaSqMeters: 0,
    centroid: { x: 0, z: 0 },
    equivalentSideMeters: 0,
    vertexCount: outer.length,
    strata: [],
    overhangMeters: 0,
    silhouetteSeed: 0,
  };
}

const rev = (ring: Vec2XZ[]): Vec2XZ[] => [...ring].reverse();

/* ─────────────────────────── provas auxiliares ─────────────────────────── */

function inPoly(p: { x: number; z: number }, ring: readonly Vec2XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const zi = ring[i].z;
    const zj = ring[j].z;
    if ((zi > p.z) !== (zj > p.z)) {
      const x = ((ring[j].x - ring[i].x) * (p.z - zi)) / (zj - zi) + ring[i].x;
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}
/** Ponto dentro do SÓLIDO da plataforma (no exterior, fora de todos os furos). */
function inPlatform(p: { x: number; z: number }, plan: PlatformPlan): boolean {
  return inPoly(p, plan.outerRing) && plan.holes.every((h) => !inPoly(p, h));
}

const fr = Math.fround;
function edgeKey(a: { x: number; z: number }, b: { x: number; z: number }): string {
  const ka = `${fr(a.x)},${fr(a.z)}`;
  const kb = `${fr(b.x)},${fr(b.z)}`;
  return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

interface Tri {
  p: { x: number; y: number; z: number }[];
}

function readTris(w: ReturnType<typeof buildSideWalls>): Tri[] {
  const tris: Tri[] = [];
  for (let i = 0; i < w.indices.length; i += 3) {
    const p = [0, 1, 2].map((k) => {
      const v = w.indices[i + k] * 3;
      return { x: w.positions[v], y: w.positions[v + 1], z: w.positions[v + 2] };
    });
    tris.push({ p });
  }
  return tris;
}

/**
 * OS DOZE CRITÉRIOS do dono sobre uma construção válida.
 */
function assertWallIntegrity(
  plan: PlatformPlan,
  w: ReturnType<typeof buildSideWalls>,
  label: string,
): void {
  const { topY, baseY } = plan.elevation;
  const h = topY - baseY;
  const vertCount = w.positions.length / 3;

  // (11) buffers coerentes
  expect(w.positions.length % 3, `${label}: positions %3`).toBe(0);
  expect(w.normals.length, `${label}: normals == positions`).toBe(w.positions.length);
  expect(w.uvs.length, `${label}: uvs == verts*2`).toBe(vertCount * 2);
  expect(w.indices.length % 3, `${label}: indices %3`).toBe(0);
  expect(Math.max(...w.indices), `${label}: indices in range`).toBeLessThan(vertCount);

  // (1) todas as posições/normais/UVs finitas
  for (const v of w.positions) expect(Number.isFinite(v), `${label}: pos finita`).toBe(true);
  for (const v of w.normals) expect(Number.isFinite(v), `${label}: normal finita`).toBe(true);
  for (const v of w.uvs) expect(Number.isFinite(v), `${label}: uv finita`).toBe(true);

  // (2)(3) y exatamente topY ou baseY (e ambos usados)
  const ys = new Set<number>();
  for (let i = 0; i < w.positions.length; i += 3) ys.add(w.positions[i + 1]);
  expect([...ys].every((y) => y === topY || y === baseY), `${label}: y's`).toBe(true);
  expect(ys.has(topY), `${label}: tem topo`).toBe(true);
  expect(ys.has(baseY), `${label}: tem base`).toBe(true);

  // (7) ringCount = exterior + cada furo
  expect(w.ringCount, `${label}: ringCount`).toBe(1 + plan.holes.length);

  const tris = readTris(w);
  expect(tris.length, `${label}: triângulos`).toBeGreaterThan(0);

  // (4) sem triângulos degenerados
  for (const t of tris) {
    const e1 = { x: t.p[1].x - t.p[0].x, y: t.p[1].y - t.p[0].y, z: t.p[1].z - t.p[0].z };
    const e2 = { x: t.p[2].x - t.p[0].x, y: t.p[2].y - t.p[0].y, z: t.p[2].z - t.p[0].z };
    const c = {
      x: e1.y * e2.z - e1.z * e2.y,
      y: e1.z * e2.x - e1.x * e2.z,
      z: e1.x * e2.y - e1.y * e2.x,
    };
    const area2 = Math.hypot(c.x, c.y, c.z);
    expect(area2 / 2, `${label}: área > 1e-9`).toBeGreaterThan(1e-9);
  }
  // (5) normal armazenada ≈ normal do winding (por face, vértice a vértice)
  for (let f = 0; f < w.indices.length; f += 3) {
    const [a, b, c] = [w.indices[f], w.indices[f + 1], w.indices[f + 2]];
    const pa = { x: w.positions[a * 3], y: w.positions[a * 3 + 1], z: w.positions[a * 3 + 2] };
    const pb = { x: w.positions[b * 3], y: w.positions[b * 3 + 1], z: w.positions[b * 3 + 2] };
    const pc = { x: w.positions[c * 3], y: w.positions[c * 3 + 1], z: w.positions[c * 3 + 2] };
    const e1 = { x: pb.x - pa.x, y: pb.y - pa.y, z: pb.z - pa.z };
    const e2 = { x: pc.x - pa.x, y: pc.y - pa.y, z: pc.z - pa.z };
    const fn = {
      x: e1.y * e2.z - e1.z * e2.y,
      y: e1.z * e2.x - e1.x * e2.z,
      z: e1.x * e2.y - e1.y * e2.x,
    };
    const len = Math.hypot(fn.x, fn.y, fn.z) || 1;
    for (const idx of [a, b, c]) {
      const dot =
        (fn.x / len) * w.normals[idx * 3] +
        (fn.y / len) * w.normals[idx * 3 + 1] +
        (fn.z / len) * w.normals[idx * 3 + 2];
      expect(dot, `${label}: normal ≈ winding`).toBeGreaterThan(0.999);
    }
  }

  // (6) normais para FORA do sólido — prova de sonda por FACE: para
  // dentro da normal = material; para fora = ar/vazio. (prova também a
  // orientação furo↔exterior: furo aponta para o vazio)
  for (let f = 0; f < w.indices.length; f += 3) {
    const ids = [w.indices[f], w.indices[f + 1], w.indices[f + 2]];
    const xs = ids.map((i) => w.positions[i * 3]);
    const zs = ids.map((i) => w.positions[i * 3 + 2]);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const mz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const n = { x: w.normals[ids[0] * 3], z: w.normals[ids[0] * 3 + 2] };
    const eps = 1e-3;
    const inward = inPlatform({ x: mx - n.x * eps, z: mz - n.z * eps }, plan);
    const outward = inPlatform({ x: mx + n.x * eps, z: mz + n.z * eps }, plan);
    expect(inward, `${label}: sonda inward = material`).toBe(true);
    expect(outward, `${label}: sonda outward = fora do sólido`).toBe(false);
  }

  // (8) cobertura total dos segmentos: cada aresta de cada anel produz
  // EXATAMENTE um topo de parede (sem omissões, sem duplicações) e o
  // grau de cada vértice de canto é2 (fecho contínuo, sem fendas)
  const expected = new Map<string, number>();
  const degree = new Map<string, number>();
  for (const ring of [plan.outerRing, ...plan.holes]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (Math.hypot(b.x - a.x, b.z - a.z) <= 1e-12) continue;
      const k = edgeKey(a, b);
      expected.set(k, (expected.get(k) ?? 0) + 1);
      for (const v of [a, b]) {
        const vk = `${fr(v.x)},${fr(v.z)}`;
        degree.set(vk, (degree.get(vk) ?? 0) + 1);
      }
    }
  }
  const actual = new Map<string, number>();
  let topFaces = 0;
  let baseFaces = 0;
  for (const t of tris) {
    const tops = t.p.filter((p) => p.y === topY);
    const bases = t.p.filter((p) => p.y === baseY);
    if (tops.length === 2 && bases.length === 1) {
      topFaces++;
      const k = edgeKey(tops[0], tops[1]);
      actual.set(k, (actual.get(k) ?? 0) + 1);
    } else if (bases.length === 2 && tops.length === 1) {
      baseFaces++;
    } else {
      expect.fail(`${label}: face mista topo/base inesperada`);
    }
  }
  expect([...actual.entries()].sort(), `${label}: arestas de topo == arestas dos anéis`)
    .toEqual([...expected.entries()].sort());
  expect(topFaces, `${label}: um topo por segmento`).toBe(expected.size);
  expect(baseFaces, `${label}: uma base por segmento`).toBe(expected.size);
  for (const [vk, d] of degree) {
    expect(d, `${label}: canto ${vk} grau 2 (continuidade)`).toBe(2);
  }

  // (12) UVs: v = altura no topo /0 na base; u contínuo — salto em cada
  // segmento == comprimento do segmento (costura só no fecho do anel)
  for (let f = 0; f < w.indices.length; f += 3) {
    const ids = [w.indices[f], w.indices[f + 1], w.indices[f + 2]];
    const top = ids.filter((i) => w.positions[i * 3 + 1] === topY);
    if (top.length !== 2) continue;
    const [i, j] = top;
    expect(w.uvs[i * 2 + 1], `${label}: v topo == altura`).toBeCloseTo(h, 5);
    const dist = Math.hypot(
      w.positions[i * 3] - w.positions[j * 3],
      w.positions[i * 3 + 2] - w.positions[j * 3 + 2],
    );
    expect(Math.abs(w.uvs[i * 2] - w.uvs[j * 2]), `${label}: Δu == comprimento`)
      .toBeCloseTo(dist, 4);
  }
  for (let i = 0; i < vertCount; i++) {
    const y = w.positions[i * 3 + 1];
    const v = w.uvs[i * 2 + 1];
    if (y === baseY) expect(v, `${label}: v base == 0`).toBeCloseTo(0, 5);
    else expect(v, `${label}: v topo == altura`).toBeCloseTo(h, 5);
  }
}

/** Constrói duas vezes, prova determinismo + plano inalterado + integridade. */
function verify(plan: PlatformPlan, label: string): ReturnType<typeof buildSideWalls> {
  const before = structuredClone(plan);
  const w1 = sideWallBuilder.build(plan);
  const w2 = buildSideWalls(plan);
  expect(w1, `${label}: determinismo`).toEqual(w2);
  expect(plan, `${label}: plano NÃO alterado`).toEqual(before);
  assertWallIntegrity(plan, w1, label);
  return w1;
}

/* ─────────────────────────── casos ─────────────────────────── */

describe('R4.11 · Paredes laterais — formas básicas (A)', () => {
  it('triângulo, quadrilátero assimétrico e pentágono irregular', () => {
    for (const [name, shape] of [
      ['triângulo', TRI],
      ['quad assimétrico', QUAD_ASYM],
      ['pentágono irregular', PENT_IRREGULAR],
    ] as const) {
      verify(makePlan([...shape]), name);
    }
  });
});

describe('R4.11 · Paredes laterais — formas côncavas (B)', () => {
  it('C, U e múltiplas reentrâncias', () => {
    for (const [name, shape] of [
      ['C', C_SHAPE],
      ['U', U_SHAPE],
      ['multi-reentrância', MULTI_NOTCH],
    ] as const) {
      verify(makePlan([...shape]), name);
    }
  });
});

describe('R4.11 · Paredes laterais — furos (C)', () => {
  it('furo central, furo deslocado e dois furos disjuntos', () => {
    verify(makePlan([...SQUARE6], [[...HOLE_CENTER]]), 'furo central');
    verify(makePlan([...SQUARE6], [[...HOLE_OFFSET]]), 'furo deslocado');
    verify(makePlan([...WIDE], [[...HOLE_A], [...HOLE_B]]), 'dois furos');
  });

  it('orientações invertidas (exterior revertido, furos revertidos, ambos)', () => {
    // cada anel isolado é normalizado na EMISSÃO — normais continuam
    // a apontar para fora do sólido em todos os casos
    verify(makePlan(rev(SQUARE6), [[...HOLE_CENTER]]), 'exterior revertido');
    verify(makePlan([...SQUARE6], [rev(HOLE_CENTER)]), 'furo revertido');
    verify(makePlan(rev(SQUARE6), [rev(HOLE_CENTER)]), 'ambos revertidos');
    verify(makePlan(rev(DONUT), [rev(DONUT_HOLE)]), 'donut totalmente revertido');
  });

  it('prova explícita: normal do furo aponta para o VÁZIO, não para o ar', () => {
    const plan = makePlan([...SQUARE6], [[...HOLE_CENTER]]);
    const w = buildSideWalls(plan);
    // aresta do furo em x=2 (z de2 a4): o vazio do furo está em x>2
    // → normal deve ter componente +x (para dentro do furo)
    let checked = 0;
    for (let i = 0; i < w.positions.length; i += 3) {
      const x = w.positions[i];
      if (Math.abs(x - 2) < 1e-6 && w.normals[i] > 0.9) {
        checked++;
        expect(w.normals[i], 'normal para dentro do furo (+x)').toBeCloseTo(1, 5);
      }
    }
    expect(checked, 'vértices na parede interna do furo').toBeGreaterThanOrEqual(4);
    // e a parede exterior em x=0 aponta para FORA (−x)
    let outerChecked = 0;
    for (let i = 0; i < w.positions.length; i += 3) {
      if (Math.abs(w.positions[i]) < 1e-6 && w.normals[i] < -0.9) {
        outerChecked++;
        expect(w.normals[i], 'normal exterior (−x)').toBeCloseTo(-1, 5);
      }
    }
    expect(outerChecked, 'vértices na parede exterior').toBeGreaterThanOrEqual(4);
  });
});

const DONUT: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 8, z: 0 },
  { x: 8, z: 8 },
  { x: 0, z: 8 },
];
const DONUT_HOLE: Vec2XZ[] = [
  { x: 3, z: 3 },
  { x: 5, z: 3 },
  { x: 5, z: 5 },
  { x: 3, z: 5 },
];

describe('R4.11 · Paredes laterais — variações verticais (D)', () => {
  it('diferentes topY, baseY e espessuras', () => {
    verify(makePlan([...QUAD_ASYM], [], { baseY: 0, topY: 5 }), 'topo alto5');
    verify(makePlan([...QUAD_ASYM], [], { baseY: -3, topY: 2 }), 'base negativa');
    verify(makePlan([...QUAD_ASYM], [], { baseY: 0.25, topY: 1 }), 'espessa fina0.75');
    verify(
      makePlan([...SQUARE6], [[...HOLE_CENTER]], { baseY: -10, topY: 0.5 }),
      'furo + altura10.5',
    );
  });
});

describe('R4.11 · Paredes laterais — adversariais (E)', () => {
  it('segmentos de comprimentos muito diferentes (aresta0.02 vs6)', () => {
    verify(makePlan([...TINY_EDGE]), 'aresta minúscula');
  });

  it('canto agudo e reentrância profunda', () => {
    verify(makePlan([...ACUTE]), 'canto agudo');
    verify(makePlan([...DEEP_SLOT]), 'reentrância profunda (slot8−1)');
  });

  it('duplicado consecutivo no anel: ignorado como não-segmento, resto completo', () => {
    const withDup: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 0 }, // duplicado — não é segmento
      { x: 4, z: 3 },
      { x: 0, z: 3 },
    ];
    const w = verify(makePlan([...withDup]), 'duplicado consecutivo');
    //4 segmentos reais ×2 triângulos — a aresta duplicada não conta
    expect(w.indices.length / 3).toBe(8);
  });

  it('entradas inválidas falham EXPLICITAMENTE (throw, sem malha parcial)', () => {
    expect(() => buildSideWalls(makePlan([{ x: 0, z: 0 }, { x: 1, z: 1 }]))).toThrow(
      /mínimo 3/,
    );
    expect(() =>
      buildSideWalls(
        makePlan([
          { x: 0, z: 0 },
          { x: Number.NaN, z: 1 },
          { x: 1, z: 1 },
        ]),
      ),
    ).toThrow(/não finita/);
    expect(() =>
      buildSideWalls(
        makePlan([
          { x: 0, z: 0 },
          { x: 1, z: 1 },
          { x: 2, z: 2 }, // colinear → área nula
        ]),
      ),
    ).toThrow(/área nula/);
    expect(() =>
      buildSideWalls(
        makePlan([...SQUARE6], [[{ x: 0, z: 0 }, { x: 1, z: 1 }]]), // furo <3
      ),
    ).toThrow(/mínimo 3/);
    expect(() =>
      buildSideWalls(makePlan([...QUAD_ASYM], [], { baseY: 1, topY: 1 })),
    ).toThrow(/elevação inválida/);
    expect(() =>
      buildSideWalls(makePlan([...QUAD_ASYM], [], { baseY: 2, topY: 1 })),
    ).toThrow(/elevação inválida/);
    // Round 4.2.1: NaN/infinito em topY ou baseY NUNCA chega à geometria
    // (Infinity > x é verdade — a finitude tem de ser verificada PRIMEIRO)
    expect(() =>
      buildSideWalls(makePlan([...QUAD_ASYM], [], { baseY: 0, topY: Infinity })),
    ).toThrow(/elevação não finita/);
    expect(() =>
      buildSideWalls(makePlan([...QUAD_ASYM], [], { baseY: -Infinity, topY: 1 })),
    ).toThrow(/elevação não finita/);
    expect(() =>
      buildSideWalls(makePlan([...QUAD_ASYM], [], { baseY: Number.NaN, topY: 1 })),
    ).toThrow(/elevação não finita/);
    expect(() =>
      buildSideWalls(makePlan([...QUAD_ASYM], [], { baseY: Infinity, topY: Infinity })),
    ).toThrow(/elevação não finita/);
    // Round 4.2.1 (fecho): finitos em Float64 podem transbordar na
    // SUBTRAÇÃO ou converter-se em Infinity em Float32 — validado antes
    // de qualquer alocação/conversão de buffer.
    // (a) topY e baseY finitos e representáveis, mas a diferença NÃO:
    expect(() =>
      buildSideWalls(makePlan([...QUAD_ASYM], [], { baseY: -3e38, topY: 3e38 })),
    ).toThrow(/altura calculada não representável em Float32/);
    // (b) elevação finita mas acima do alcance Float32 (→ Infinity no buffer):
    expect(() =>
      buildSideWalls(makePlan([...QUAD_ASYM], [], { baseY: 0, topY: 1e300 })),
    ).toThrow(/elevação fora do alcance Float32/);
    // (c) coordenada finita em Float64, mas → Infinity em Float32:
    expect(() =>
      buildSideWalls(
        makePlan([
          { x: 0, z: 0 },
          { x: 1e300, z: 0 },
          { x: 1e300, z: 1 },
        ]),
      ),
    ).toThrow(/coordenada fora do alcance Float32/);
    // (d) perímetro (u acumulado das UVs) acima do alcance Float32:
    expect(() =>
      buildSideWalls(
        makePlan([
          { x: 0, z: 0 },
          { x: 2e38, z: 0 },
          { x: 2e38, z: 2e38 },
          { x: 0, z: 2e38 },
        ]),
      ),
    ).toThrow(/perímetro do exterior não representável em Float32/);
  });

  it('contrato: instância SideWallBuilder.build(plan) funciona e é estável', () => {
    // furo estritamente dentro da barra inferior do U (plano válido)
    const holeInBar: Vec2XZ[] = [
      { x: 1, z: 0.5 },
      { x: 3, z: 0.5 },
      { x: 3, z: 1.5 },
      { x: 1, z: 1.5 },
    ];
    const plan = makePlan([...U_SHAPE], [holeInBar], { baseY: -1, topY: 2 });
    const w = sideWallBuilder.build(plan);
    expect(w.ringCount).toBe(2);
    assertWallIntegrity(plan, w, 'instância contrato');
  });
});

/* ───────────── R4.12 · limite CONHECIDO da montagem multi-região ─────────────
 * O dono (Round 4.2.1): "criar testes que identifiquem explicitamente as
 * paredes duplicadas" e "não fingir que a continuidade já está resolvida".
 *
 * Duas regiões vizinhas são malhadas INDEPENDENTEMENTE: cada plano extrude
 * a SUA aresta partilhada → duas paredes coincidentes, costas com costas.
 * Este teste DETETA e PROVA a duplicação do caminho POR PLANO. A CORRECÇÃO
 * (Round4.3) vive na montagem: `assembleSideWalls` classifica fronteiras
 * e suprime as internas — a regra é provada em `regionAssembly.test.ts`
 * (R4.13). Este teste mantém-se como documentação do limite do construtor
 * isolado: não esconde, expõe.
 */
describe('R4.12 · Limite conhecido: paredes duplicadas em aresta partilhada', () => {
  function topEdgeNormals(w: ReturnType<typeof buildSideWalls>): Map<
    string,
    { nx: number; nz: number }
  > {
    const map = new Map<string, { nx: number; nz: number }>();
    for (let f = 0; f < w.indices.length; f += 3) {
      const ids = [w.indices[f], w.indices[f + 1], w.indices[f + 2]];
      // faces de topo têm2 vértices no y MAIOR da face (base =2 no menor)
      const ys = ids.map((i) => w.positions[i * 3 + 1]);
      const maxY = Math.max(...ys);
      const minY = Math.min(...ys);
      if (maxY === minY) continue; // não é face de parede vertical? (não deve ocorrer)
      const topIds = ids.filter((i) => w.positions[i * 3 + 1] === maxY);
      if (topIds.length !== 2) continue; // face de base (2 no y menor)
      const a = { x: w.positions[topIds[0] * 3], z: w.positions[topIds[0] * 3 + 2] };
      const b = { x: w.positions[topIds[1] * 3], z: w.positions[topIds[1] * 3 + 2] };
      const key = edgeKey(a, b);
      map.set(key, { nx: w.normals[ids[0] * 3], nz: w.normals[ids[0] * 3 + 2] });
    }
    return map;
  }

  it('duas regiões coladas: a aresta partilhada produz DUAS paredes opostas (detetação do limite)', () => {
    // A e B compartilham a aresta x=4, z∈[0,4]
    const A: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 4 },
      { x: 0, z: 4 },
    ];
    const B: Vec2XZ[] = [
      { x: 4, z: 0 },
      { x: 8, z: 0 },
      { x: 8, z: 4 },
      { x: 4, z: 4 },
    ];
    const wA = buildSideWalls(makePlan([...A]));
    const wB = buildSideWalls(makePlan([...B]));
    const edgesA = topEdgeNormals(wA);
    const edgesB = topEdgeNormals(wB);

    // a aresta partilhada existe na MALHA de cada região…
    const shared = edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 });
    expect(edgesA.has(shared), 'A extrude a aresta partilhada').toBe(true);
    expect(edgesB.has(shared), 'B extrude a aresta partilhada').toBe(true);

    // …com normais OPOSTAS (costas-costas): A aponta +x (para fora de A),
    // B aponta −x (para fora de B) — DUAS paredes onde a estrutura
    // unida só deveria ter uma face interna ou nenhuma
    const nA = edgesA.get(shared)!;
    const nB = edgesB.get(shared)!;
    const dot = nA.nx * nB.nx + nA.nz * nB.nz;
    expect(dot, 'paredes opostas (costas-costas)').toBeLessThan(-0.99);
    expect(nA.nx, 'A para +x').toBeCloseTo(1, 5);
    expect(nB.nx, 'B para −x').toBeCloseTo(-1, 5);

    // LIMITAÇÃO REGISTADA: o caminho POR PLANO continua a duplicar (é o
    // contrato dele — um plano não conhece os vizinhos). Quem aplica a
    // regra geométrica é a montagem `assembleSideWalls` (R4.13), que
    // suprime a aresta interna acima.
  });
});
