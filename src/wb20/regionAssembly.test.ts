/**
 * WB20 — ROUND 4.13: provas da MONTAGEM de regiões (Round4.3 —
 * conexões geométricas).
 *
 * Responde à pergunta-guia do dono: "quando duas regiões partilham
 * fronteira, como construímos uma geometria única e coerente, sem
 * paredes internas duplicadas?" — provando a REGRA, não escondendo o
 * sintoma:
 *  - fronteiras partilhadas (extremidades invertidas coincidentes) →
 *    sem parede interna quando os intervalos de elevação coincidem;
 *  - diferenças de elevação → só o trecho EXPOSTO, do lado do material;
 *  - paredes exteriores, furos e fronteiras lógicas (ausência de
 *    vizinho sólido) preservados;
 *  - sondas3D por face: centroide−ε·normal DENTRO do sólido,
 *    centroide+ε·normal FORA de todos os sólidos;
 *  - dois, três e várias regiões; determinismo; planos intactos.
 */
import { describe, expect, it } from 'vitest';
import type { PlatformPlan, Vec2XZ } from './contracts';
import { assembleSideWalls, type AssemblyOptions } from './regionAssembly';
import { buildSideWalls } from './sideWallBuilder';

function makePlan(
  outer: Vec2XZ[],
  holes: Vec2XZ[][] = [],
  elevation: { baseY: number; topY: number } = { baseY: 0, topY: 1 },
  id: { regionId?: string; layer?: number } = {},
): PlatformPlan {
  return {
    regionId: id.regionId ?? 'reg_asm',
    layer: id.layer ?? 0,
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

const quad = (x0: number, z0: number, x1: number, z1: number): Vec2XZ[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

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

/** Ponto3D dentro de ALGUM sólido do conjunto (pegada − furos × elevação). */
/** Ponto3D dentro do sólido de UM plano (pegada − furos × elevação). */
function inSolid(p: { x: number; y: number; z: number }, plan: PlatformPlan): boolean {
  return (
    p.y >= plan.elevation.baseY &&
    p.y <= plan.elevation.topY &&
    inPoly(p, plan.outerRing) &&
    plan.holes.every((h) => !inPoly(p, h))
  );
}

interface Face {
  ids: number[];
  p: { x: number; y: number; z: number }[];
  n: { x: number; y: number; z: number };
}

function readFaces(w: ReturnType<typeof assembleSideWalls>): Face[] {
  const faces: Face[] = [];
  for (let f = 0; f < w.indices.length; f += 3) {
    const ids = [w.indices[f], w.indices[f + 1], w.indices[f + 2]];
    const p = ids.map((i) => ({
      x: w.positions[i * 3],
      y: w.positions[i * 3 + 1],
      z: w.positions[i * 3 + 2],
    }));
    faces.push({
      ids,
      p,
      n: { x: w.normals[ids[0] * 3], y: w.normals[ids[0] * 3 + 1], z: w.normals[ids[0] * 3 + 2] },
    });
  }
  return faces;
}

const fr = Math.fround;
function edgeKey(a: { x: number; z: number }, b: { x: number; z: number }): string {
  const ka = `${fr(a.x)},${fr(a.z)}`;
  const kb = `${fr(b.x)},${fr(b.z)}`;
  return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

/** Arestas de topo (pares com igual y) presentes na malha. */
function topEdgeKeys(w: ReturnType<typeof assembleSideWalls>): Set<string> {
  const keys = new Set<string>();
  for (const f of readFaces(w)) {
    for (let i = 0; i < 3; i++) {
      for (let j = i + 1; j < 3; j++) {
        if (f.p[i].y === f.p[j].y) keys.add(edgeKey(f.p[i], f.p[j]));
      }
    }
  }
  return keys;
}

/**
 * Provas comuns: buffers, contagens, sem degenerados, normal≈winding,
 * sonda3D de material por face, Δu==comprimento, determinismo, planos
 * intactos.
 */
function assertAssembly(
  plans: readonly PlatformPlan[],
  w: ReturnType<typeof assembleSideWalls>,
  label: string,
  expectedTris: number,
  expectedRingCount: number,
  options?: AssemblyOptions,
): void {
  const before = plans.map((p) => structuredClone(p));

  // (a) buffers coerentes e finitos
  const vertCount = w.positions.length / 3;
  expect(w.positions.length % 3, `${label}: positions%3`).toBe(0);
  expect(w.normals.length, `${label}: normals==positions`).toBe(w.positions.length);
  expect(w.uvs.length, `${label}: uvs`).toBe(vertCount * 2);
  expect(w.indices.length % 3, `${label}: indices%3`).toBe(0);
  expect(Math.max(...w.indices), `${label}: indices<verts`).toBeLessThan(vertCount);
  for (const v of w.positions) expect(Number.isFinite(v), `${label}: pos finita`).toBe(true);
  for (const v of w.uvs) expect(Number.isFinite(v), `${label}: uv finita`).toBe(true);

  // (b) contagens esperadas (calculadas à mão por caso)
  expect(w.indices.length / 3, `${label}: triângulos`).toBe(expectedTris);
  expect(w.ringCount, `${label}: ringCount`).toBe(expectedRingCount);

  const faces = readFaces(w);
  expect(faces.length).toBe(expectedTris);
  for (const f of faces) {
    // (c) sem degenerados
    const e1 = { x: f.p[1].x - f.p[0].x, y: f.p[1].y - f.p[0].y, z: f.p[1].z - f.p[0].z };
    const e2 = { x: f.p[2].x - f.p[0].x, y: f.p[2].y - f.p[0].y, z: f.p[2].z - f.p[0].z };
    const c = {
      x: e1.y * e2.z - e1.z * e2.y,
      y: e1.z * e2.x - e1.x * e2.z,
      z: e1.x * e2.y - e1.y * e2.x,
    };
    expect(Math.hypot(c.x, c.y, c.z) / 2, `${label}: área>1e-9`).toBeGreaterThan(1e-9);

    // (d) normal armazenada ≈ winding
    const len = Math.hypot(c.x, c.y, c.z) || 1;
    const dot = (c.x / len) * f.n.x + (c.y / len) * f.n.y + (c.z / len) * f.n.z;
    expect(dot, `${label}: normal≈winding`).toBeGreaterThan(0.999);
    expect(Math.abs(f.n.y), `${label}: normal horizontal`).toBeLessThan(1e-6);

    // (e) SONDAS3D com TESTEMUNHA = plano EMISSOR: material imediatamente
    // atrás (centroide−εn ∈ P) e nenhum material PRÓPRIO à frente
    // (centroide+εn ∉ P). Em camadas sobrepostas ou fronteira lógica
    // mantida (veto), o "para fora" é face a outro sólido — por isso a
    // testemunha é o plano que emitiu, não a união de todos. Para as
    // fronteiras externas (R4.13) o resultado é equivalente à união.
    const cen = {
      x: (f.p[0].x + f.p[1].x + f.p[2].x) / 3,
      y: (f.p[0].y + f.p[1].y + f.p[2].y) / 3,
      z: (f.p[0].z + f.p[1].z + f.p[2].z) / 3,
    };
    const eps = 1e-3;
    const pIn = { x: cen.x - f.n.x * eps, y: cen.y, z: cen.z - f.n.z * eps };
    const pOut = { x: cen.x + f.n.x * eps, y: cen.y, z: cen.z + f.n.z * eps };
    const witness = plans.some((plan) => inSolid(pIn, plan) && !inSolid(pOut, plan));
    expect(witness, `${label}: sonda com testemunha emissor`).toBe(true);

    // (f) Δu == comprimento no par de vértices de mesmo y
    for (let i = 0; i < 3; i++) {
      for (let j = i + 1; j < 3; j++) {
        if (f.p[i].y !== f.p[j].y) continue;
        const dist = Math.hypot(f.p[i].x - f.p[j].x, f.p[i].z - f.p[j].z);
        // índices diretos da face (as posições repetem-se entre segmentos)
        const ia = f.ids[i];
        const ib = f.ids[j];
        expect(Math.abs(w.uvs[ia * 2] - w.uvs[ib * 2]), `${label}: Δu==comprimento`)
          .toBeCloseTo(dist, 4);
      }
    }
  }

  // (g) determinismo + planos não alterados
  const again = assembleSideWalls(plans, options);
  expect(again, `${label}: determinismo`).toEqual(w);
  expect(plans.map((p) => structuredClone(p)), `${label}: planos intactos`).toEqual(before);
}

/* ─────────────────────────── casos ─────────────────────────── */

describe('R4.13 · Montagem — duas regiões', () => {
  const A = makePlan(quad(0, 0, 4, 4));
  const B = makePlan(quad(4, 0, 8, 4));

  it('fronteira partilhada NÃO produz parede interna (a regra, não o sintoma)', () => {
    const w = assembleSideWalls([A, B]);
    // A:3 externos + B:3 externos =6 segmentos →12 triângulos
    assertAssembly([A, B], w, 'duas coladas', 12, 2);

    const shared = edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 });
    expect(topEdgeKeys(w).has(shared), 'sem parede na aresta interna').toBe(false);

    // CONTRASTE documentado: o construtor POR PLANO continua a duplicar
    // (limite R4.12) — é a montagem que aplica a regra.
    const rawA = buildSideWalls(A);
    const rawB = buildSideWalls(B);
    expect(topEdgeKeys(rawA).has(shared), 'raw A duplica (limite)').toBe(true);
    expect(topEdgeKeys(rawB).has(shared), 'raw B duplica (limite)').toBe(true);
  });

  it('planos disjuntos e contacto só de canto: nada a suprimir', () => {
    const far = makePlan(quad(20, 0, 24, 4));
    const wFar = assembleSideWalls([A, far]);
    assertAssembly([A, far], wFar, 'disjuntas', 16, 2);

    const corner = makePlan(quad(4, 4, 8, 8)); // toca só em (4,4)
    const wC = assembleSideWalls([A, corner]);
    assertAssembly([A, corner], wC, 'canto', 16, 2);
    // proximidade/contacto puntual NÃO é ligação — nenhuma supressão
    expect(topEdgeKeys(wC).has(edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 }))).toBe(true);
  });
});

describe('R4.13 · Montagem — três e várias regiões', () => {
  it('três em linha: AB e BC suprimidas, perímetro completo', () => {
    const A = makePlan(quad(0, 0, 4, 4));
    const B = makePlan(quad(4, 0, 8, 4));
    const C = makePlan(quad(8, 0, 12, 4));
    const w = assembleSideWalls([A, B, C]);
    // A:3 + B:2 + C:3 =8 segmentos →16 triângulos
    assertAssembly([A, B, C], w, 'três linha', 16, 3);
    const keys = topEdgeKeys(w);
    expect(keys.has(edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 }))).toBe(false);
    expect(keys.has(edgeKey({ x: 8, z: 0 }, { x: 8, z: 4 }))).toBe(false);
    expect(keys.has(edgeKey({ x: 0, z: 0 }, { x: 0, z: 4 })), 'exterior A').toBe(true);
    expect(keys.has(edgeKey({ x: 12, z: 0 }, { x: 12, z: 4 })), 'exterior C').toBe(true);
  });

  it('grelha2×2:4 regiões,4 arestas internas suprimidas', () => {
    const p00 = makePlan(quad(0, 0, 4, 4));
    const p10 = makePlan(quad(4, 0, 8, 4));
    const p01 = makePlan(quad(0, 4, 4, 8));
    const p11 = makePlan(quad(4, 4, 8, 8));
    const plans = [p00, p10, p01, p11];
    const w = assembleSideWalls(plans);
    // cada canto:2 externos de4 →8 segmentos →16 triângulos
    assertAssembly(plans, w, 'grelha2x2', 16, 4);
    const keys = topEdgeKeys(w);
    // internas (vertical x=4 central e horizontal z=4 central) ausentes
    expect(keys.has(edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 }))).toBe(false);
    expect(keys.has(edgeKey({ x: 4, z: 4 }, { x: 4, z: 8 }))).toBe(false);
    expect(keys.has(edgeKey({ x: 0, z: 4 }, { x: 4, z: 4 }))).toBe(false);
    expect(keys.has(edgeKey({ x: 4, z: 4 }, { x: 8, z: 4 }))).toBe(false);
    // perímetro exterior presente
    expect(keys.has(edgeKey({ x: 0, z: 0 }, { x: 4, z: 0 }))).toBe(true);
    expect(keys.has(edgeKey({ x: 8, z: 4 }, { x: 8, z: 8 }))).toBe(true);
  });
});

describe('R4.13 · Montagem — diferenças de elevação', () => {
  it('A[0,2] vs B[0,1]: só a faixa exposta [1,2] de A na aresta interna', () => {
    const A = makePlan(quad(0, 0, 4, 4), [], { baseY: 0, topY: 2 });
    const B = makePlan(quad(4, 0, 8, 4), [], { baseY: 0, topY: 1 });
    const w = assembleSideWalls([A, B]);
    // A:3 completas +1 faixa[1,2] + B:3 completas =7 →14 triângulos
    assertAssembly([A, B], w, 'degrau topo', 14, 2);

    // faces na aresta partilhada: APENAS com y∈{1,2}, normal +x (p/ B)
    const shared = edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 });
    let stripFaces = 0;
    for (const f of readFaces(w)) {
      const onShared =
        edgeKey(f.p[0], f.p[1]) === shared ||
        edgeKey(f.p[1], f.p[2]) === shared ||
        edgeKey(f.p[0], f.p[2]) === shared;
      if (!onShared) continue;
      const ys = f.p.map((v) => v.y);
      expect(Math.min(...ys), 'faixa y mín≥1').toBeGreaterThanOrEqual(1 - 1e-6);
      expect(Math.max(...ys), 'y máx≤2').toBeLessThanOrEqual(2 + 1e-6);
      expect(f.n.x, 'normal para B (+x)').toBeCloseTo(1, 5);
      stripFaces++;
    }
    expect(stripFaces, 'faixa [1,2] =2 triângulos').toBe(2);
  });

  it('A[0,2] vs B[1,2]: base mais baixa de A exposta [0,1]', () => {
    const A = makePlan(quad(0, 0, 4, 4), [], { baseY: 0, topY: 2 });
    const B = makePlan(quad(4, 0, 8, 4), [], { baseY: 1, topY: 2 });
    const w = assembleSideWalls([A, B]);
    assertAssembly([A, B], w, 'degrau base', 14, 2);
    const shared = edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 });
    for (const f of readFaces(w)) {
      const onShared =
        edgeKey(f.p[0], f.p[1]) === shared ||
        edgeKey(f.p[1], f.p[2]) === shared ||
        edgeKey(f.p[0], f.p[2]) === shared;
      if (!onShared) continue;
      const ys = f.p.map((v) => v.y);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(0 - 1e-6);
      expect(Math.max(...ys)).toBeLessThanOrEqual(1 + 1e-6);
      expect(f.n.x).toBeCloseTo(1, 5);
    }
  });

  it('A[0,3] vs B[1,2]: duas faixas [0,1] e [2,3] — a intersecção [1,2] fica sem parede', () => {
    const A = makePlan(quad(0, 0, 4, 4), [], { baseY: 0, topY: 3 });
    const B = makePlan(quad(4, 0, 8, 4), [], { baseY: 1, topY: 2 });
    const w = assembleSideWalls([A, B]);
    // A:3 +2 faixas + B:3 =8 →16 triângulos
    assertAssembly([A, B], w, 'duas faixas', 16, 2);
    const shared = edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 });
    const spans = new Set<string>();
    for (const f of readFaces(w)) {
      const onShared =
        edgeKey(f.p[0], f.p[1]) === shared ||
        edgeKey(f.p[1], f.p[2]) === shared ||
        edgeKey(f.p[0], f.p[2]) === shared;
      if (!onShared) continue;
      const ys = f.p.map((v) => v.y);
      const lo = Math.min(...ys);
      const hi = Math.max(...ys);
      spans.add(`${lo.toFixed(3)}-${hi.toFixed(3)}`);
      expect(f.n.x).toBeCloseTo(1, 5);
    }
    // só [0,1] e [2,3] — NUNCA [1,2] (material dos dois lados)
    expect([...spans].sort()).toEqual(['0.000-1.000', '2.000-3.000']);
  });
});

describe('R4.13 · Montagem — furos e fronteiras lógicas preservados', () => {
  it('furo da região mantém TODAS as paredes; só a aresta externa partilhada some', () => {
    const hole: Vec2XZ[] = [
      { x: 2, z: 2 },
      { x: 4, z: 2 },
      { x: 4, z: 4 },
      { x: 2, z: 4 },
    ];
    const A = makePlan(quad(0, 0, 6, 6), [hole]);
    const B = makePlan(quad(6, 0, 10, 6));
    const w = assembleSideWalls([A, B]);
    // A:3 externos +4 furo + B:3 =10 →20 triângulos; anéis emitidos:3
    assertAssembly([A, B], w, 'furo+vizinha', 20, 3);

    const keys = topEdgeKeys(w);
    for (let i = 0; i < hole.length; i++) {
      const a = hole[i];
      const b = hole[(i + 1) % hole.length];
      expect(keys.has(edgeKey(a, b)), `parede do furo ${i} preservada`).toBe(true);
    }
    // aresta partilhada externa suprimida
    expect(keys.has(edgeKey({ x: 6, z: 0 }, { x: 6, z: 6 }))).toBe(false);
    // e as externas de A continuam
    expect(keys.has(edgeKey({ x: 0, z: 0 }, { x: 0, z: 6 }))).toBe(true);
  });

  it('fronteiras lógicas: sem vizinho sólido no conjunto → parede completa (vazio preservado)', () => {
    // Um plano sozinho — qualquer lado que dê para um vazio/região não
    // sólida não tem correspondência e mantém a parede. O resultado tem
    // de ser EXATAMENTE o do construtor por plano.
    const solo = makePlan(quad(0, 0, 4, 4));
    expect(assembleSideWalls([solo])).toEqual(buildSideWalls(solo));
    // com um furo, idem
    const withHole = makePlan(quad(0, 0, 6, 6), [
      [
        { x: 2, z: 2 },
        { x: 4, z: 2 },
        { x: 4, z: 4 },
        { x: 2, z: 4 },
      ],
    ]);
    expect(assembleSideWalls([withHole])).toEqual(buildSideWalls(withHole));
  });

  it('entradas inválidas falham explicitamente', () => {
    expect(() => assembleSideWalls([])).toThrow(/nenhum plano/);
    const bad = makePlan([
      { x: 0, z: 0 },
      { x: Number.NaN, z: 1 },
      { x: 1, z: 1 },
    ]);
    expect(() => assembleSideWalls([bad])).toThrow(/não finita/);
    const good = makePlan(quad(0, 0, 4, 4));
    expect(() => assembleSideWalls([good, bad])).toThrow(/não finita/);
  });
});

/* ─────────── R4.14 · MICRO-ROUND 4.3.1 — integridade entre camadas ───────────
 * Revisão do dono: a coincidência geométrica em XZ NÃO prova ligação
 * topológica. Estruturas suspensas em CAMADAS DCEL diferentes podem ter
 * contornos coincidentes sem serem vizinhas — as paredes têm de ficar.
 * Regra: mesmo `layer` E (opcional) oráculo `isAdjacent` do DCEL.
 */
describe('R4.14 · Montagem — identidade lógica (camadas) vs coincidência XZ', () => {
  const shared = edgeKey({ x: 4, z: 0 }, { x: 4, z: 4 });

  it('mesma camada + aresta partilhada → parede interna suprimida', () => {
    const A = makePlan(quad(0, 0, 4, 4), [], { baseY: 0, topY: 1 }, { regionId: 'reg_a', layer: 0 });
    const B = makePlan(quad(4, 0, 8, 4), [], { baseY: 0, topY: 1 }, { regionId: 'reg_b', layer: 0 });
    const w = assembleSideWalls([A, B]);
    assertAssembly([A, B], w, 'mesma camada', 12, 2);
    expect(topEdgeKeys(w).has(shared), 'interna suprimida').toBe(false);
  });

  it('camadas DIFERENTES + XZ coincidentes → paredes preservadas', () => {
    const A = makePlan(quad(0, 0, 4, 4), [], { baseY: 0, topY: 1 }, { regionId: 'reg_a', layer: 0 });
    const B = makePlan(quad(4, 0, 8, 4), [], { baseY: 0, topY: 1 }, { regionId: 'reg_b', layer: 1 });
    const w = assembleSideWalls([A, B]);
    // AMBAS emitem a aresta:4+4 segmentos →16 triângulos (nada suprimido)
    assertAssembly([A, B], w, 'camadas distintas', 16, 2);
    expect(topEdgeKeys(w).has(shared), 'parede da camada0 preservada').toBe(true);
    // e as duas faces na aresta (uma por lado) têm normais opostas
    const facesOnShared = readFaces(w).filter((f) => {
      for (let i = 0; i < 3; i++) {
        for (let j = i + 1; j < 3; j++) {
          if (edgeKey(f.p[i], f.p[j]) === shared) return true;
        }
      }
      return false;
    });
    expect(facesOnShared.length, 'dois lados com parede').toBe(4); //2 por lado
    const nx = facesOnShared.map((f) => f.n.x);
    expect(nx.some((v) => v > 0.99), 'lado +x').toBe(true);
    expect(nx.some((v) => v < -0.99), 'lado −x').toBe(true);
  });

  it('camadas DIFERENTES + intervalos VERTICALMENTE sobrepostos → paredes preservadas', () => {
    // A[0,2] e B[1,3] em camadas distintas: sem o portão de camada, a
    // diferença simétrica cortaria A a [0,1] (ERRADO — B não é vizinha)
    const A = makePlan(quad(0, 0, 4, 4), [], { baseY: 0, topY: 2 }, { regionId: 'reg_a', layer: 0 });
    const B = makePlan(quad(4, 0, 8, 4), [], { baseY: 1, topY: 3 }, { regionId: 'reg_b', layer: 2 });
    const w = assembleSideWalls([A, B]);
    assertAssembly([A, B], w, 'sobreposição entre camadas', 16, 2);
    expect(topEdgeKeys(w).has(shared)).toBe(true);
    // A mantém a parede COMPLETA [0,2] na aresta (não [0,1])
    const ysOnShared = new Set<number>();
    for (const f of readFaces(w)) {
      for (let i = 0; i < 3; i++) {
        for (let j = i + 1; j < 3; j++) {
          if (edgeKey(f.p[i], f.p[j]) === shared) {
            ysOnShared.add(f.p[i].y);
            ysOnShared.add(f.p[j].y);
          }
        }
      }
    }
    // A emite [0,2] e B emite [1,3] — AMBAS as paredes completas na
    // aresta (sem o portão de camada, A ficaria só com [0,1])
    expect([...ysOnShared].sort((a, b) => a - b), 'paredes de A{0,1,2} e B{1,2,3}')
      .toEqual([0, 1, 2, 3]);
  });

  it('camadas DIFERENTES + intervalos SEPARADOS → paredes preservadas', () => {
    const A = makePlan(quad(0, 0, 4, 4), [], { baseY: 0, topY: 1 }, { regionId: 'reg_a', layer: 0 });
    const B = makePlan(quad(4, 0, 8, 4), [], { baseY: 3, topY: 4 }, { regionId: 'reg_b', layer: 1 });
    const w = assembleSideWalls([A, B]);
    assertAssembly([A, B], w, 'camadas separadas', 16, 2);
    expect(topEdgeKeys(w).has(shared)).toBe(true);
  });

  it('oráculo de adjacência DCEL: consultado EXPLICITAMENTE sem duplicar autoridade', () => {
    const A = makePlan(quad(0, 0, 4, 4), [], { baseY: 0, topY: 1 }, { regionId: 'reg_a', layer: 0 });
    const B = makePlan(quad(4, 0, 8, 4), [], { baseY: 0, topY: 1 }, { regionId: 'reg_b', layer: 0 });

    // DCEL diz que NÃO são vizinhas (mesma camada, XZ coincide) → preserva
    const vetoed = assembleSideWalls([A, B], {
      isAdjacent: (x, y) => !(x === 'reg_a' && y === 'reg_b') && !(x === 'reg_b' && y === 'reg_a'),
    });
    const vetoOpts: AssemblyOptions = {
      isAdjacent: (x, y) => !(x === 'reg_a' && y === 'reg_b') && !(x === 'reg_b' && y === 'reg_a'),
    };
    assertAssembly([A, B], vetoed, 'oráculo veto', 16, 2, vetoOpts);
    expect(topEdgeKeys(vetoed).has(shared), 'veto DCEL preserva parede').toBe(true);

    // DCEL confirma vizinhança → suprime (comportamento da R4.13)
    const confirmed = assembleSideWalls([A, B], {
      isAdjacent: (x, y) => (x === 'reg_a' && y === 'reg_b') || (x === 'reg_b' && y === 'reg_a'),
    });
    const confirmOpts: AssemblyOptions = {
      isAdjacent: (x, y) => (x === 'reg_a' && y === 'reg_b') || (x === 'reg_b' && y === 'reg_a'),
    };
    assertAssembly([A, B], confirmed, 'oráculo confirma', 12, 2, confirmOpts);
    expect(topEdgeKeys(confirmed).has(shared)).toBe(false);
  });
});
