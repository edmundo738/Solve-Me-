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
import { triangulatePolygonWithHoles } from './triangulation';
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
function triangleHoleOverlapArea(t: Vec2XZ[], holeCCW: Vec2XZ[]): number {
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
  it('área exata, sem degenerados e determinístico em cada forma', () => {
    for (const shape of UNIT_SHAPES) {
      const r1 = triangulatePolygonWithHoles(shape.outer, shape.holes);
      expect(r1.indices.length % 3, shape.nome).toBe(0);
      expect(r1.indices.length / 3, shape.nome).toBeGreaterThanOrEqual(1); // triângulo = n−2 =1

      const areas: number[] = [];
      for (let t = 0; t + 2 < r1.indices.length; t += 3) {
        const a = r1.vertices[r1.indices[t]];
        const b = r1.vertices[r1.indices[t + 1]];
        const c = r1.vertices[r1.indices[t + 2]];
        const area = triArea(a, b, c);
        expect(area, `${shape.nome} — triângulo degenerado`).toBeGreaterThan(1e-9);
        areas.push(area);
      }
      const total = areas.reduce((s, a) => s + a, 0);
      expect(total, `${shape.nome} — soma das áreas`).toBeCloseTo(shape.area, 6);

      // determinismo: segunda execução idêntica
      const r2 = triangulatePolygonWithHoles(shape.outer, shape.holes);
      expect(r2.vertices).toEqual(r1.vertices);
      expect(r2.indices).toEqual(r1.indices);
    }
  });
});

describe('R4.2 · Côncavo: o centroide NÃO é oráculo (Round 4)', () => {
  it('centróide do C cai FORA — leque de centroide falharia; área total coberta', () => {
    const cent = centroidOf(C_SHAPE);
    expect(relation(cent, C_SHAPE)).toBe('out'); // dentro da escavação

    const r = triangulatePolygonWithHoles(C_SHAPE, []);
    const total = r.indices.reduce((s, _, i) => {
      if (i % 3 !== 0) return s;
      return (
        s +
        triArea(
          r.vertices[r.indices[i]],
          r.vertices[r.indices[i + 1]],
          r.vertices[r.indices[i + 2]],
        )
      );
    }, 0);
    expect(total).toBeCloseTo(Math.abs(signedArea2(C_SHAPE)) / 2, 6);
    // e nenhum vértice caiu fora do C
    for (const v of r.vertices) expect(relation(v, C_SHAPE) !== 'out').toBe(true);
  });
});

describe('R4.3 · Furos: intersecção de ÁREA com o furo é nula (Round 4)', () => {
  it('donut — Σ área(triângulos ∩ furo) ≈ 0, Σ triângulos = área líquida', () => {
    const r = triangulatePolygonWithHoles(DONUT_OUTER, [DONUT_HOLE]);
    const holeCCW =
      signedArea2(DONUT_HOLE) > 0 ? [...DONUT_HOLE] : [...DONUT_HOLE].reverse();

    let overlap = 0;
    let total = 0;
    for (let t = 0; t + 2 < r.indices.length; t += 3) {
      const tri = [
        r.vertices[r.indices[t]],
        r.vertices[r.indices[t + 1]],
        r.vertices[r.indices[t + 2]],
      ];
      total += triArea(tri[0], tri[1], tri[2]);
      overlap += triangleHoleOverlapArea(tri, holeCCW);
    }
    expect(overlap).toBeLessThan(1e-6); // a ÁREA TODA do furo está livre
    expect(total).toBeCloseTo(100 - 16, 6); // exterior − furo =84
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
    for (const tri of meshTriangles(mesh)) overlap += triangleHoleOverlapArea(tri, holeCCW);
    expect(overlap).toBeLessThan(1e-3); // tolerância float32
  });
});
