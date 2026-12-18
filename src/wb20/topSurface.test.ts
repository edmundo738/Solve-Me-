/**
 * WB20 — ROUND 4.1: provas da superfície superior.
 *
 * Formas próprias (mandato do dono): triângulo, quadrilátero, pentágono,
 * polígono CÔNCAVO e região COM FURO — cada uma com prova de área,
 * anti-degenerado, normais, determinismo e (no furo) intersecção de ÁREA
 * com o furo (não só o centroide/centro do buraco).
 */
import { describe, expect, it } from 'vitest';
import { WorldKernel } from './WorldKernel';
import { buildTopSurface, topSurfaceBuilder } from './topSurfaceBuilder';
import { triangulatePolygonWithHoles, type TriangulationResult } from './triangulation';
import type { PlatformPlan, Vec2XZ } from './contracts';

/* ───────────────────────── utilitários de prova ───────────────────────── */

function poly(cx: number, cz: number, n: number, r: number): Vec2XZ[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return { x: cx + r * Math.cos(a), z: cz + r * Math.sin(a) };
  });
}

function signedArea2(ring: readonly Vec2XZ[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum;
}

function relation(p: Vec2XZ, ring: readonly Vec2XZ[]): 'in' | 'on' | 'out' {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const cross = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
    if (Math.abs(cross) <= 1e-9) {
      const inX = p.x >= Math.min(a.x, b.x) - 1e-9 && p.x <= Math.max(a.x, b.x) + 1e-9;
      const inZ = p.z >= Math.min(a.z, b.z) - 1e-9 && p.z <= Math.max(a.z, b.z) + 1e-9;
      if (inX && inZ) return 'on';
    }
  }
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if ((a.z > p.z) !== (b.z > p.z) &&
      p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside ? 'in' : 'out';
}

/** Centróide poligonal (mesma fórmula do platformPlan — verificação independente). */
function centroidOf(ring: readonly Vec2XZ[]): Vec2XZ {
  let a2 = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const cross = a.x * b.z - b.x * a.z;
    a2 += cross;
    cx += (a.x + b.x) * cross;
    cz += (a.z + b.z) * cross;
  }
  return { x: cx / (3 * a2), z: cz / (3 * a2) };
}

function triArea(a: Vec2XZ, b: Vec2XZ, c: Vec2XZ): number {
  return Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / 2;
}

/** Distância ponto→anel (para tolerar arredondamento float32 na fronteira). */
function distToRing(p: Vec2XZ, ring: readonly Vec2XZ[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    let t = len2 > 0 ? ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = a.x + dx * t - p.x;
    const qz = a.z + dz * t - p.z;
    best = Math.min(best, Math.hypot(qx, qz));
  }
  return best;
}

/** Recorte Sutherland–Hodgman de um triângulo por um furo CONVEXO (CCW). */
function convexOverlapArea(t: Vec2XZ[], holeCCW: Vec2XZ[]): number {
  let polyPts: Vec2XZ[] = [...t];
  const cross = (o: Vec2XZ, a: Vec2XZ, b: Vec2XZ) =>
    (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  for (let i = 0; i < holeCCW.length && polyPts.length > 0; i++) {
    const ea = holeCCW[i];
    const eb = holeCCW[(i + 1) % holeCCW.length];
    const input = polyPts;
    polyPts = [];
    for (let j = 0; j < input.length; j++) {
      const cur = input[j];
      const prev = input[(j + input.length - 1) % input.length];
      const dc = cross(ea, eb, cur);
      const dp = cross(ea, eb, prev);
      const curIn = dc >= -1e-9;
      const prevIn = dp >= -1e-9;
      if (curIn && prevIn) {
        polyPts.push(cur);
      } else if (curIn && !prevIn) {
        const s = dp / (dp - dc);
        polyPts.push({ x: prev.x + (cur.x - prev.x) * s, z: prev.z + (cur.z - prev.z) * s }, cur);
      } else if (!curIn && prevIn) {
        const s = dp / (dp - dc);
        polyPts.push({ x: prev.x + (cur.x - prev.x) * s, z: prev.z + (cur.z - prev.z) * s });
      }
    }
  }
  if (polyPts.length < 3) return 0;
  return Math.abs(signedArea2(polyPts)) / 2;
}

function meshTriangles(mesh: { positions: Float32Array; indices: Uint32Array }): Vec2XZ[][] {
  const out: Vec2XZ[][] = [];
  for (let t = 0; t + 2 < mesh.indices.length; t += 3) {
    const pts: Vec2XZ[] = [];
    for (let k = 0; k < 3; k++) {
      const i = mesh.indices[t + k];
      pts.push({ x: mesh.positions[i * 3], z: mesh.positions[i * 3 + 2] });
    }
    out.push(pts);
  }
  return out;
}

function meshArea(mesh: { positions: Float32Array; indices: Uint32Array }): number {
  return meshTriangles(mesh).reduce((s, [a, b, c]) => s + triArea(a, b, c), 0);
}

/** Bateria geométrica comum (sobre a malha já construída). */
function assertSurfaceBattery(
  mesh: ReturnType<typeof buildTopSurface>,
  plan: PlatformPlan,
  opts: { outer: readonly Vec2XZ[]; holes?: readonly Vec2XZ[][] },
): void {
  //1. topo na elevação lógica + normais +Y coerentes + UVs finitos
  const topY = plan.elevation.topY;
  for (let i = 0; i < mesh.positions.length / 3; i++) {
    expect(mesh.positions[i * 3 + 1]).toBe(topY);
    expect(mesh.normals[i * 3]).toBe(0);
    expect(mesh.normals[i * 3 + 1]).toBe(1);
    expect(mesh.normals[i * 3 + 2]).toBe(0);
    expect(Number.isFinite(mesh.uvs[i * 2])).toBe(true);
    expect(Number.isFinite(mesh.uvs[i * 2 + 1])).toBe(true);
  }
  expect(mesh.indices.length % 3).toBe(0);
  expect(mesh.triangleCount).toBe(mesh.indices.length / 3);
  expect(mesh.triangleCount).toBeGreaterThanOrEqual(1); // triângulo: n−2 =1

  //2. sem degenerados (float32) +3. soma das áreas = plano
  const tris = meshTriangles(mesh);
  for (const [a, b, c] of tris) {
    expect(triArea(a, b, c)).toBeGreaterThan(1e-4);
  }
  expect(meshArea(mesh)).toBeCloseTo(plan.areaSqMeters, 3);

  //4. vértices dentro do exterior e nunca ESTRTAMENTE dentro de um furo
  // (tolerância de fronteira: positions são float32 — um canto exato pode
  // arredondar ~1e-6 para fora da aresta; fica "on" dentro da margem)
  const holes = opts.holes ?? [];
  for (const tri of tris) {
    for (const p of tri) {
      const fora =
        relation(p, opts.outer) === 'out' && distToRing(p, opts.outer) > 1e-4;
      expect(fora, `vértice (${p.x},${p.z}) fora do exterior`).toBe(false);
      for (const hole of holes) {
        const dentro =
          relation(p, hole) === 'in' && distToRing(p, hole) > 1e-4;
        expect(dentro, `vértice (${p.x},${p.z}) dentro do furo`).toBe(false);
      }
    }
  }

  //5. NENHUMA sobreposição entre triângulos (par-a-par, tolerância float32)
  let pairOverlap = 0;
  for (let i = 0; i < tris.length; i++) {
    for (let j = i + 1; j < tris.length; j++) {
      pairOverlap += convexOverlapArea(tris[i], ensureCCW(tris[j]));
    }
  }
  expect(pairOverlap, 'sobreposição par-a-par da malha').toBeLessThan(1e-3);
}

/* ─────────────── bateria unitária partilhada (Round 4.1.1) ─────────────── */

function ensureCCW(ring: readonly Vec2XZ[]): Vec2XZ[] {
  return signedArea2(ring) > 0 ? [...ring] : [...ring].reverse();
}

/**
 * Critérios de aceitação (unitário, float64): Σ áreas == líquida, zero
 * degenerados, ZERO sobreposição par-a-par, intersecção-de-área nula com
 * furos e vértices nunca estrito-interior de um furo.
 */
function assertUnitTriangulation(
  r: TriangulationResult,
  expectedArea: number,
  holes: readonly Vec2XZ[][],
  nome: string,
): void {
  if (!r.ok) throw new Error(`${nome}: ${r.reason} — ${r.explain}`);
  expect(r.indices.length % 3, nome).toBe(0);
  expect(r.indices.length / 3, nome).toBeGreaterThanOrEqual(1);

  const tris: Vec2XZ[][] = [];
  for (let t = 0; t + 2 < r.indices.length; t += 3) {
    const a = r.vertices[r.indices[t]];
    const b = r.vertices[r.indices[t + 1]];
    const c = r.vertices[r.indices[t + 2]];
    expect(triArea(a, b, c), `${nome} — triângulo degenerado`).toBeGreaterThan(1e-9);
    tris.push([a, b, c]);
  }
  const total = tris.reduce((s, [a, b, c]) => s + triArea(a, b, c), 0);
  expect(total, `${nome} — Σ das áreas`).toBeCloseTo(expectedArea, 6);

  // NENHUMA sobreposição entre triângulos (par-a-par, recorte A∩B)
  let overlap = 0;
  for (let i = 0; i < tris.length; i++) {
    for (let j = i + 1; j < tris.length; j++) {
      overlap += convexOverlapArea(tris[i], ensureCCW(tris[j]));
    }
  }
  expect(overlap, `${nome} — sobreposição par-a-par`).toBeLessThan(1e-6);

  // furos: intersecção de ÁREA nula + vértices nunca estrito-interior
  for (const hole of holes) {
    const holeCCW = ensureCCW(hole);
    let holeOverlap = 0;
    for (const tri of tris) holeOverlap += convexOverlapArea(tri, holeCCW);
    expect(holeOverlap, `${nome} — ∩ furo`).toBeLessThan(1e-6);
    for (const tri of tris) {
      for (const p of tri) {
        expect(relation(p, hole) !== 'in', `${nome} — vértice no interior do furo`).toBe(true);
      }
    }
  }
}

function expectDeterministic(
  outer: readonly Vec2XZ[],
  holes: readonly Vec2XZ[][],
  nome: string,
): void {
  const a = triangulatePolygonWithHoles(outer, holes);
  const b = triangulatePolygonWithHoles(outer, holes);
  if (!a.ok) throw new Error(`${nome}: ${a.reason} — ${a.explain}`);
  if (!b.ok) throw new Error(`${nome}: ${b.reason} — ${b.explain}`);
  expect(b.vertices, `${nome} — vértices`).toEqual(a.vertices);
  expect(b.indices, `${nome} — índices`).toEqual(a.indices);
}

/** Plano mínimo à mão para provar o lanço explícito do builder. */
function fakePlan(outer: Vec2XZ[], holes: Vec2XZ[][]): PlatformPlan {
  return {
    regionId: 'reg_fake',
    layer: 0,
    elevation: { baseY: 0, topY: 1 },
    material: 'grass',
    shapeKind: 'quad',
    outline: outer,
    outerRing: outer,
    holes,
    areaSqMeters: 0,
    centroid: { x: 0, z: 0 },
    equivalentSideMeters: 1,
    vertexCount: outer.length,
    strata: [],
    overhangMeters: 0.35,
    silhouetteSeed: 0,
  };
}

/* ─────────────────────────── formas de prova ─────────────────────────── */

const TRI = poly(0, 0, 3, 3);
const QUADRILÁTERO = poly(20, 0, 4, 4);
const PENTÁGONO = poly(40, 0, 5, 4);
/** Côncavo em U: o CENTRÓIDE do anel cai FORA do polígono (na escavação). */
const C_SHAPE: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 3, z: 0 },
  { x: 3, z: 1 },
  { x: 1, z: 1 },
  { x: 1, z: 2 },
  { x: 3, z: 2 },
  { x: 3, z: 3 },
  { x: 0, z: 3 },
];
/** Donut (anéis na convenção do backend, já provada na R3.16). */
const DONUT_OUTER: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 0, z: 10 },
  { x: 10, z: 10 },
  { x: 10, z: 0 },
];
const DONUT_HOLE: Vec2XZ[] = [
  { x: 3, z: 3 },
  { x: 7, z: 3 },
  { x: 7, z: 7 },
  { x: 3, z: 7 },
];

const UNIT_SHAPES: { nome: string; outer: Vec2XZ[]; holes: Vec2XZ[][]; area: number }[] = [
  { nome: 'triângulo', outer: TRI, holes: [], area: Math.abs(signedArea2(TRI)) / 2 },
  { nome: 'quadrilátero', outer: QUADRILÁTERO, holes: [], area: Math.abs(signedArea2(QUADRILÁTERO)) / 2 },
  { nome: 'pentágono', outer: PENTÁGONO, holes: [], area: Math.abs(signedArea2(PENTÁGONO)) / 2 },
  { nome: 'C côncavo', outer: C_SHAPE, holes: [], area: Math.abs(signedArea2(C_SHAPE)) / 2 },
  {
    nome: 'donut',
    outer: DONUT_OUTER,
    holes: [DONUT_HOLE],
    area: Math.abs(signedArea2(DONUT_OUTER)) / 2 - Math.abs(signedArea2(DONUT_HOLE)) / 2,
  },
];

describe('R4.1 · Triangulação própria das5 formas (unitário)', () => {
  it('área exata, sem degenerados, sem sobreposição e determinístico', () => {
    for (const shape of UNIT_SHAPES) {
      const r = triangulatePolygonWithHoles(shape.outer, shape.holes);
      assertUnitTriangulation(r, shape.area, shape.holes, shape.nome);
      expectDeterministic(shape.outer, shape.holes, shape.nome);
    }
  });
});

describe('R4.2 · Côncavo: o centroide NÃO é oráculo (Round 4)', () => {
  it('centróide do C cai FORA — leque de centroide falharia; área total coberta', () => {
    const cent = centroidOf(C_SHAPE);
    expect(relation(cent, C_SHAPE)).toBe('out'); // dentro da escavação

    const r = triangulatePolygonWithHoles(C_SHAPE, []);
    assertUnitTriangulation(r, Math.abs(signedArea2(C_SHAPE)) / 2, [], 'C côncavo');
    if (!r.ok) return;
    // e nenhum vértice caiu fora do C
    for (const v of r.vertices) expect(relation(v, C_SHAPE) !== 'out').toBe(true);
  });
});

describe('R4.3 · Furos: intersecção de ÁREA com o furo é nula (Round 4)', () => {
  it('donut — Σ área(triângulos ∩ furo) ≈ 0, Σ triângulos = área líquida', () => {
    const r = triangulatePolygonWithHoles(DONUT_OUTER, [DONUT_HOLE]);
    // bateria completa (inclui ∩ furo por recorte, vértices e sobreposição)
    assertUnitTriangulation(r, 100 - 16, [DONUT_HOLE], 'donut');
    if (!r.ok) return;
    // vértices do furo podem aparecer (pontes), mas nunca no interior
    for (const v of r.vertices) expect(relation(v, DONUT_HOLE) !== 'in').toBe(true);
  });
});

describe('R4.4 · Integração DCEL → PlatformPlan → TopSurface (kernel real)', () => {
  it('as5 formas passam a bateria completa pela cadeia real', () => {
    const k = new WorldKernel({ seed: 600 });
    // espaçamento: as regiões do DCEL não podem sobrepor-se (as formas
    // base colidiriam — TRI ocupa ±3 em volta de (0,0))
    const shift = (ring: readonly Vec2XZ[], dx: number, dz: number): Vec2XZ[] =>
      ring.map((p) => ({ x: p.x + dx, z: p.z + dz }));
    const cases: { ring: Vec2XZ[]; holes?: Vec2XZ[][] }[] = [
      { ring: TRI },
      { ring: QUADRILÁTERO },
      { ring: PENTÁGONO },
      { ring: shift(C_SHAPE, 0, 8) },
      { ring: shift(DONUT_OUTER, 50, 0), holes: [shift(DONUT_HOLE, 50, 0)] },
    ];
    for (const c of cases) {
      const created = k.createRegion({
        ring: c.ring,
        holes: c.holes,
        material: 'grass',
        topY: 2.5,
        baseY: 0.5,
      });
      expect(created.ok, JSON.stringify(created)).toBe(true);
      const plan = k.planPlatform(created.affected[0]);
      expect('ok' in plan, JSON.stringify(plan)).toBe(false);
      if ('ok' in plan) continue;

      const mesh = buildTopSurface(plan);
      assertSurfaceBattery(mesh, plan, { outer: plan.outerRing, holes: plan.holes });
      expect(plan.elevation).toEqual({ baseY: 0.5, topY: 2.5 });

      // determinismo de ponta a ponta
      const again = buildTopSurface(plan);
      expect(Array.from(again.positions)).toEqual(Array.from(mesh.positions));
      expect(Array.from(again.indices)).toEqual(Array.from(mesh.indices));
      expect(Array.from(again.uvs)).toEqual(Array.from(mesh.uvs));
      expect(Array.from(again.normals)).toEqual(Array.from(mesh.normals));
    }
    expect(k.validate().valid).toBe(true);
  });
});

describe('R4.5 · Contrato e instância do sub-construtor', () => {
  it('topSurfaceBuilder (interface TopSurfaceBuilder) cobre o donut com furos', () => {
    const k = new WorldKernel({ seed: 601 });
    const donut = k.createRegion({
      ring: DONUT_OUTER,
      holes: [DONUT_HOLE],
      material: 'stone',
      topY: 3,
    });
    expect(donut.ok).toBe(true);
    const plan = k.planPlatform(donut.affected[0]);
    expect('ok' in plan).toBe(false);
    if ('ok' in plan) return;

    const mesh = topSurfaceBuilder.build(plan);
    expect(mesh.triangleCount).toBeGreaterThanOrEqual(2);
    expect(meshArea(mesh)).toBeCloseTo(plan.areaSqMeters, 3);
    // intersecção de área com o furo também na malha real
    const holeCCW = signedArea2(DONUT_HOLE) > 0 ? [...DONUT_HOLE] : [...DONUT_HOLE].reverse();
    let overlap = 0;
    for (const tri of meshTriangles(mesh)) overlap += convexOverlapArea(tri, holeCCW);
    expect(overlap).toBeLessThan(1e-3); // tolerância float32
  });
});

/* ─────────── Round 4.1.1 — variedade geométrica e falhas explícitas ─────────── */

/** Convexo ASSIMÉTRICO: lados e ângulos todos diferentes. */
const CONVEXO_ASSIMETRICO: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 7, z: 0 },
  { x: 9, z: 3 },
  { x: 2, z: 5 },
];
/** Côncavo irregular com DUAS reentrâncias (U com poste central). */
const MULTI_REENTRANCIA: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 9, z: 0 },
  { x: 9, z: 7 },
  { x: 6, z: 7 },
  { x: 6, z: 4 },
  { x: 3, z: 4 },
  { x: 3, z: 7 },
  { x: 0, z: 7 },
];
/** Furo DESLOCADO para o canto (não centrado). */
const DESLOCADO_OUTER: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 12, z: 0 },
  { x: 12, z: 8 },
  { x: 0, z: 8 },
];
const DESLOCADO_HOLE: Vec2XZ[] = [
  { x: 1, z: 1 },
  { x: 4, z: 1 },
  { x: 4, z: 4 },
  { x: 1, z: 4 },
];
/** DOIS furos válidos (não se cruzam, ambos dentro). */
const DOIS_FUROS_OUTER: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 16, z: 0 },
  { x: 16, z: 10 },
  { x: 0, z: 10 },
];
const FURO_A: Vec2XZ[] = [
  { x: 2, z: 2 },
  { x: 5, z: 2 },
  { x: 5, z: 5 },
  { x: 2, z: 5 },
];
const FURO_B: Vec2XZ[] = [
  { x: 9, z: 4 },
  { x: 13, z: 4 },
  { x: 13, z: 8 },
  { x: 9, z: 8 },
];

describe('R4.6 · Formas irregulares adversariais (Round 4.1.1)', () => {
  it('convexo assimétrico, multi-reentrância, furo deslocado e2 furos', () => {
    const cases: {
      nome: string;
      outer: Vec2XZ[];
      holes: Vec2XZ[][];
      area: number;
    }[] = [
      { nome: 'convexo assimétrico', outer: CONVEXO_ASSIMETRICO, holes: [], area: 30 },
      { nome: 'multi-reentrância (U+poste)', outer: MULTI_REENTRANCIA, holes: [], area: 54 },
      { nome: 'furo deslocado (canto)', outer: DESLOCADO_OUTER, holes: [DESLOCADO_HOLE], area: 96 - 9 },
      { nome: 'dois furos', outer: DOIS_FUROS_OUTER, holes: [FURO_A, FURO_B], area: 160 - 9 - 16 },
    ];
    for (const c of cases) {
      const r = triangulatePolygonWithHoles(c.outer, c.holes);
      assertUnitTriangulation(r, c.area, c.holes, c.nome);
      expectDeterministic(c.outer, c.holes, c.nome);
    }
  });
});

describe('R4.7 · Orientações de entrada invertidas (Round 4.1.1)', () => {
  it('exterior e furos revertidos dão a mesma área e são determinísticos', () => {
    const revMulti = [...MULTI_REENTRANCIA].reverse();
    assertUnitTriangulation(
      triangulatePolygonWithHoles(revMulti, []),
      54,
      [],
      'reverso multi-reentrância',
    );
    expectDeterministic(revMulti, [], 'reverso multi-reentrância');

    const revOuter = [...DOIS_FUROS_OUTER].reverse();
    const revA = [...FURO_A].reverse();
    const revB = [...FURO_B].reverse();
    assertUnitTriangulation(
      triangulatePolygonWithHoles(revOuter, [revA, revB]),
      135,
      [revA, revB],
      'reverso dois furos',
    );
    expectDeterministic(revOuter, [revA, revB], 'reverso dois furos');

    // (o donut do R4.3 já nasce com exterior CW — convenção invertida vs QUAD)
    assertUnitTriangulation(
      triangulatePolygonWithHoles([...DONUT_OUTER].reverse(), [[...DONUT_HOLE].reverse()]),
      84,
      [[...DONUT_HOLE].reverse()],
      'donut totalmente revertido',
    );
  });
});

describe('R4.8 · Falhas explícitas para geometrias não suportadas (Round 4.1.1)', () => {
  it('input degenerado → INVALID_INPUT preservando a geometria original', () => {
    const tooFew: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 1, z: 1 },
    ];
    const r1 = triangulatePolygonWithHoles(tooFew, []);
    expect(r1.ok).toBe(false);
    if (r1.ok) return;
    expect(r1.reason).toBe('INVALID_INPUT');
    expect(r1.indices).toEqual([]);
    expect(r1.vertices).toEqual(tooFew); // geometria ORIGINAL intacta

    const collinear: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 2, z: 0 },
    ];
    const r2 = triangulatePolygonWithHoles(collinear, []);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toBe('INVALID_INPUT');

    // bowtie: auto-intersecta-se (a área até cancela, mas a SIMPLICIDADE
    // é verificada primeiro — Round 4.1.3)
    const bowtie: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 2, z: 2 },
      { x: 2, z: 0 },
      { x: 0, z: 2 },
    ];
    const r3 = triangulatePolygonWithHoles(bowtie, []);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.reason).toBe('INVALID_INPUT');

    // furo a CRUZAR o exterior → rejeitado antes de qualquer ponte
    const crossingHole: Vec2XZ[] = [
      { x: 5, z: 5 },
      { x: 8, z: 5 },
      { x: 8, z: 8 },
      { x: 5, z: 8 },
    ];
    const r4 = triangulatePolygonWithHoles(
      [
        { x: 0, z: 0 },
        { x: 6, z: 0 },
        { x: 6, z: 6 },
        { x: 0, z: 6 },
      ],
      [crossingHole],
    );
    expect(r4.ok).toBe(false);
    if (!r4.ok) {
      expect(r4.reason).toBe('INVALID_INPUT');
      expect(r4.explain).toContain('cruza');
    }
  });

  it('furo FORA do exterior → BRIDGE_NOT_FOUND — nunca preenchido em silêncio', () => {
    const outer: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 4 },
      { x: 0, z: 4 },
    ];
    const holeOutside: Vec2XZ[] = [
      { x: 10, z: 1 },
      { x: 13, z: 1 },
      { x: 13, z: 4 },
      { x: 10, z: 4 },
    ];
    const r = triangulatePolygonWithHoles(outer, [holeOutside]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe('BRIDGE_NOT_FOUND');
    expect(r.explain).toContain('furo');
    expect(r.indices).toEqual([]); // NENHUM triângulo — nada foi preenchido
    expect(r.vertices).toEqual(outer); // geometria original preservada
  });

  it('TopSurfaceBuilder lança erro identificável em vez de malha mentirosa', () => {
    const outer: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 4 },
      { x: 0, z: 4 },
    ];
    const holeOutside: Vec2XZ[] = [
      { x: 10, z: 1 },
      { x: 13, z: 1 },
      { x: 13, z: 4 },
      { x: 10, z: 4 },
    ];
    expect(() => buildTopSurface(fakePlan(outer, [holeOutside]))).toThrow(
      /BRIDGE_NOT_FOUND/,
    );
    // e input degenerado também lança (INVALID_INPUT)
    expect(() =>
      buildTopSurface(
        fakePlan([{ x: 0, z: 0 }, { x: 1, z: 0 }], []),
      ),
    ).toThrow(/INVALID_INPUT/);
  });
});

describe('R4.9 · Validação topológica de entrada (Round 4.1.2)', () => {
  it('auto-interseção com área NÃO nula → INVALID_INPUT (exterior e furo)', () => {
    // clássico "flor de lis": auto-intersectado com signed area =4 ≠0 —
    // a validação de área sozinha NÃO o apanharia
    const selfCrossing: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 1, z: 2 },
      { x: 4, z: 4 },
    ];
    const rOuter = triangulatePolygonWithHoles(selfCrossing, []);
    expect(rOuter.ok).toBe(false);
    if (!rOuter.ok) {
      expect(rOuter.reason).toBe('INVALID_INPUT');
      expect(rOuter.explain).toContain('auto-intersectado');
      expect(rOuter.indices).toEqual([]);
      expect(rOuter.vertices).toEqual(selfCrossing); // original preservado
    }

    const validOuter: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 8, z: 0 },
      { x: 8, z: 8 },
      { x: 0, z: 8 },
    ];
    const rHole = triangulatePolygonWithHoles(validOuter, [selfCrossing]);
    expect(rHole.ok).toBe(false);
    if (!rHole.ok) {
      expect(rHole.reason).toBe('INVALID_INPUT');
      expect(rHole.explain).toContain('furo #0');
      expect(rHole.explain).toContain('auto-intersectado');
      expect(rHole.indices).toEqual([]);
    }
  });

  it('coordenadas não finitas (NaN/Infinity) rejeitadas antes de qualquer cálculo', () => {
    const nanOuter: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: Number.NaN, z: 1 },
      { x: 1, z: 0 },
    ];
    const r1 = triangulatePolygonWithHoles(nanOuter, []);
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.reason).toBe('INVALID_INPUT');
      expect(r1.explain).toContain('não finita');
      expect(r1.explain).toContain('exterior');
    }

    const infHole: Vec2XZ[] = [
      { x: 1, z: 1 },
      { x: Number.POSITIVE_INFINITY, z: 1 },
      { x: 1, z: 4 },
    ];
    const r2 = triangulatePolygonWithHoles(
      [
        { x: 0, z: 0 },
        { x: 6, z: 0 },
        { x: 6, z: 6 },
        { x: 0, z: 6 },
      ],
      [infHole],
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.reason).toBe('INVALID_INPUT');
      expect(r2.explain).toContain('não finita');
      expect(r2.explain).toContain('furo #0');
    }

    // nem chega ao TopSurfaceBuilder
    expect(() => buildTopSurface(fakePlan(nanOuter, []))).toThrow(/INVALID_INPUT/);
    expect(() => buildTopSurface(fakePlan(nanOuter, []))).toThrow(/não finita/);
  });

  it('furo que toca o exterior e furos aninhados → INVALID_INPUT explícito', () => {
    const outer: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 16, z: 0 },
      { x: 16, z: 10 },
      { x: 0, z: 10 },
    ];
    // furo com vértices NA fronteira do exterior (não estritamente dentro)
    const touchingHole: Vec2XZ[] = [
      { x: 0, z: 1 },
      { x: 3, z: 1 },
      { x: 3, z: 3 },
      { x: 0, z: 3 },
    ];
    const rTouch = triangulatePolygonWithHoles(outer, [touchingHole]);
    expect(rTouch.ok).toBe(false);
    if (!rTouch.ok) {
      expect(rTouch.reason).toBe('INVALID_INPUT');
      expect(rTouch.explain).toContain('toca o anel exterior');
      expect(rTouch.indices).toEqual([]);
    }

    // furos aninhados (A dentro de B) — semântica não definida → rejeitado
    const bigHole: Vec2XZ[] = [
      { x: 2, z: 2 },
      { x: 10, z: 2 },
      { x: 10, z: 8 },
      { x: 2, z: 8 },
    ];
    const innerHole: Vec2XZ[] = [
      { x: 4, z: 4 },
      { x: 6, z: 4 },
      { x: 6, z: 6 },
      { x: 4, z: 6 },
    ];
    const rNest1 = triangulatePolygonWithHoles(outer, [bigHole, innerHole]);
    expect(rNest1.ok).toBe(false);
    if (!rNest1.ok) {
      expect(rNest1.reason).toBe('INVALID_INPUT');
      expect(rNest1.explain).toContain('aninhados');
    }
    // ordem invertida dos furos → mesma recusa
    const rNest2 = triangulatePolygonWithHoles(outer, [innerHole, bigHole]);
    expect(rNest2.ok).toBe(false);
    if (!rNest2.ok) expect(rNest2.explain).toContain('aninhados');
  });

  it('furos que se tocam ou se sobrepõem → INVALID_INPUT explícito', () => {
    const outer: Vec2XZ[] = [
      { x: 0, z: 0 },
      { x: 16, z: 0 },
      { x: 16, z: 10 },
      { x: 0, z: 10 },
    ];
    // sobrepostos: arestas cruzam-se
    const overlapA: Vec2XZ[] = [
      { x: 2, z: 2 },
      { x: 6, z: 2 },
      { x: 6, z: 6 },
      { x: 2, z: 6 },
    ];
    const overlapB: Vec2XZ[] = [
      { x: 5, z: 5 },
      { x: 9, z: 5 },
      { x: 9, z: 9 },
      { x: 5, z: 9 },
    ];
    const rOver = triangulatePolygonWithHoles(outer, [overlapA, overlapB]);
    expect(rOver.ok).toBe(false);
    if (!rOver.ok) {
      expect(rOver.reason).toBe('INVALID_INPUT');
      expect(rOver.explain).toContain('sobrepostos');
      expect(rOver.indices).toEqual([]);
    }

    // tocam-se apenas num vértice (canto comum)
    const cornerA: Vec2XZ[] = [
      { x: 2, z: 2 },
      { x: 5, z: 2 },
      { x: 5, z: 5 },
      { x: 2, z: 5 },
    ];
    const cornerB: Vec2XZ[] = [
      { x: 5, z: 5 },
      { x: 8, z: 5 },
      { x: 8, z: 8 },
      { x: 5, z: 8 },
    ];
    const rTouch = triangulatePolygonWithHoles(outer, [cornerA, cornerB]);
    expect(rTouch.ok).toBe(false);
    if (!rTouch.ok) {
      expect(rTouch.reason).toBe('INVALID_INPUT');
      expect(rTouch.explain).toContain('tocam-se');
      expect(rTouch.indices).toEqual([]);
    }

    // furos DISJUNTOS e válidos continuam a avançar (controlo positivo)
    const ok = triangulatePolygonWithHoles(outer, [
      [
        { x: 2, z: 2 },
        { x: 5, z: 2 },
        { x: 5, z: 5 },
        { x: 2, z: 5 },
      ],
      [
        { x: 9, z: 4 },
        { x: 13, z: 4 },
        { x: 13, z: 8 },
        { x: 9, z: 8 },
      ],
    ]);
    expect(ok.ok).toBe(true);
  });
});

describe('R4.10 · Contactos topológicos furo↔exterior (Round 4.1.3)', () => {
  /** U com escavação em V até (3,3) — vértice exterior. */
  const NOTCH_OUTER: Vec2XZ[] = [
    { x: 0, z: 0 },
    { x: 6, z: 0 },
    { x: 6, z: 6 },
    { x: 4, z: 6 },
    { x: 3, z: 3 },
    { x: 2, z: 6 },
    { x: 0, z: 6 },
  ];
  /** Furo cuja aresta inferior (z=3, x∈[1,5]) é pousada pela ponta (3,3). */
  const TOUCH_HOLE: Vec2XZ[] = [
    { x: 1, z: 3 },
    { x: 5, z: 3 },
    { x: 5, z: 5 },
    { x: 1, z: 5 },
  ];

  it('vértice exterior no interior de aresta do furo → INVALID_INPUT (e invertido)', () => {
    // a ponta (3,3) pousa na aresta inferior do furo — sem cruzamento
    // próprio: edgeBlocks sozinho NÃO deteta (a brecha da Round 4.1.2)
    const r = triangulatePolygonWithHoles(NOTCH_OUTER, [TOUCH_HOLE]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('INVALID_INPUT');
      expect(r.explain).toContain('toca o anel exterior');
      expect(r.explain).toContain('vértice exterior');
      expect(r.indices).toEqual([]); // nenhuma triangulação parcial
      expect(r.vertices).toEqual(NOTCH_OUTER); // geometria original
    }

    // o mesmo caso com as orientações dos anéis invertidas
    const rInv = triangulatePolygonWithHoles(
      [...NOTCH_OUTER].reverse(),
      [[...TOUCH_HOLE].reverse()],
    );
    expect(rInv.ok).toBe(false);
    if (!rInv.ok) {
      expect(rInv.reason).toBe('INVALID_INPUT');
      expect(rInv.explain).toContain('toca o anel exterior');
      expect(rInv.indices).toEqual([]);
      expect(rInv.vertices).toEqual([...NOTCH_OUTER].reverse());
    }
  });

  it('contacto tangencial vértice-a-canto → INVALID_INPUT', () => {
    // a ponta (3,3) da escavação toca o CANTO (3,3) do furo
    const cornerHole: Vec2XZ[] = [
      { x: 3, z: 3 },
      { x: 3, z: 1 },
      { x: 5, z: 1 },
      { x: 5, z: 3 },
    ];
    const r = triangulatePolygonWithHoles(NOTCH_OUTER, [cornerHole]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('INVALID_INPUT');
      expect(r.explain).toContain('toca o anel exterior');
      expect(r.indices).toEqual([]);
      expect(r.vertices).toEqual(NOTCH_OUTER);
    }
  });

  it('controlo válido: mesmo U com furo sem contacto — pontes continuam a funcionar', () => {
    const holeOk: Vec2XZ[] = [
      { x: 1, z: 1 },
      { x: 5, z: 1 },
      { x: 5, z: 2 },
      { x: 1, z: 2 },
    ];
    const r = triangulatePolygonWithHoles(NOTCH_OUTER, [holeOk]);
    // exterior33 − furo4 =29 — bateria completa (área, ∩furos, sobreposição)
    assertUnitTriangulation(r, 33 - 4, [holeOk], 'U com furo válido');
    expectDeterministic(NOTCH_OUTER, [holeOk], 'U com furo válido');

    // regressão das pontes: o donut clássico continua a triangular
    const rd = triangulatePolygonWithHoles(DONUT_OUTER, [DONUT_HOLE]);
    assertUnitTriangulation(rd, 84, [DONUT_HOLE], 'donut pós-4.1.3');
    expectDeterministic(DONUT_OUTER, [DONUT_HOLE], 'donut pós-4.1.3');
  });
});
