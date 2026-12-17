/**
 * WB20 — ROUND 4.1: triangulação de polígonos irregulares COM FUROS.
 *
 * DOCTRINA (Round 4, dono):
 *  - NUNCA leque a partir do centroide (o centroide não é garantia de
 *    interior em côncavos — provado nos testes);
 *  - ear-clipping ("orelhas") sobre o polígono mesclado: cada furo é
 *    ligado ao anel por uma PONTE (diagonal interna visível) e o conjunto
 *    resultante é recortado em triângulos;
 *  - determinístico: mesma geometria → mesmos triângulos na mesma ordem;
 *  - SEM dependências externas — algoritmo próprio (nada de cópias de
 *    bibliotecas sem revisão de licença).
 *
 * Convenção: coordenadas (x, z) tratadas como (x, y); anel exterior com
 * área ASSINADA POSITIVA, furos NEGATIVA (oposto do exterior) antes do
 * recorte. O chamador normaliza o wind final (top surface → +Y).
 */
import type { Vec2XZ } from './contracts';

export interface TriangulationResult {
  /** Vértices do anel mesclado (as pontes duplicam os extremos). */
  vertices: Vec2XZ[];
  /** Índices em triângulos — wind com área xz positiva. */
  indices: number[];
}

const AREA_EPS = 1e-9;
const POINT_EPS = 1e-9;
const CROSS_EPS = 1e-12;

function cross2(o: Vec2XZ, a: Vec2XZ, b: Vec2XZ): number {
  return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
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

function samePoint(a: Vec2XZ, b: Vec2XZ): boolean {
  return Math.abs(a.x - b.x) < POINT_EPS && Math.abs(a.z - b.z) < POINT_EPS;
}

/** Remove pontos repetidos (consecutivos e fecho primeiro==último). */
function dedupe(ring: readonly Vec2XZ[]): Vec2XZ[] {
  const out: Vec2XZ[] = [];
  for (const p of ring) {
    const last = out[out.length - 1];
    if (last && samePoint(last, p)) continue;
    out.push({ x: p.x, z: p.z });
  }
  while (out.length > 1 && samePoint(out[0], out[out.length - 1])) out.pop();
  return out;
}

/** Normaliza orientação: `positive=true` ⇒ área assinada > 0. */
function oriented(ring: Vec2XZ[], positive: boolean): Vec2XZ[] {
  const area = signedArea2(ring);
  if ((positive && area < 0) || (!positive && area > 0)) return [...ring].reverse();
  return ring;
}

type Edge = readonly [Vec2XZ, Vec2XZ];

function edgesOf(ring: readonly Vec2XZ[]): Edge[] {
  const out: Edge[] = [];
  for (let i = 0; i < ring.length; i++) out.push([ring[i], ring[(i + 1) % ring.length]]);
  return out;
}

/**
 * Interseção PRÓPRIA (interiores cruzam-se) ou colinear-sobreposta —
 * qualquer uma bloqueia uma ponte.
 */
function edgeBlocks(p1: Vec2XZ, p2: Vec2XZ, q1: Vec2XZ, q2: Vec2XZ): boolean {
  const d1 = cross2(q1, q2, p1);
  const d2 = cross2(q1, q2, p2);
  const d3 = cross2(p1, p2, q1);
  const d4 = cross2(p1, p2, q2);
  const s = (v: number) => (Math.abs(v) <= CROSS_EPS ? 0 : Math.sign(v));
  const [s1, s2, s3, s4] = [s(d1), s(d2), s(d3), s(d4)];
  if (s1 * s2 < 0 && s3 * s4 < 0) return true; // cruzamento próprio
  if (s1 === 0 && s2 === 0 && s3 === 0 && s4 === 0) {
    // colineares: sobreposição de projeções?
    const overlap = (a0: number, a1: number, b0: number, b1: number) =>
      !(Math.max(a0, a1) < Math.min(b0, b1) - POINT_EPS ||
        Math.max(b0, b1) < Math.min(a0, a1) - POINT_EPS);
    const ox = overlap(p1.x, p2.x, q1.x, q2.x);
    const oz = overlap(p1.z, p2.z, q1.z, q2.z);
    if (ox && oz) return true;
  }
  return false;
}

/** 'in' (interior estrito) | 'on' (na fronteira) | 'out'. */
function pointRelation(p: Vec2XZ, ring: readonly Vec2XZ[]): 'in' | 'on' | 'out' {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (Math.abs(cross2(a, b, p)) <= POINT_EPS) {
      const inX = p.x >= Math.min(a.x, b.x) - POINT_EPS && p.x <= Math.max(a.x, b.x) + POINT_EPS;
      const inZ = p.z >= Math.min(a.z, b.z) - POINT_EPS && p.z <= Math.max(a.z, b.z) + POINT_EPS;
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

/**
 * Melhor ponte furo→anel: par (vértice do furo, vértice do anel) VISÍVEL
 * (sem cruzar nenhuma aresta — anel atual + todos os furos) com menor
 * distância; desempate determinístico por índices. Passe1 com testes de
 * ponto médio (fora do próprio furo e de todos os outros); passe2 só
 * visibilidade (rede de segurança — nunca crash).
 */
function findBridge(
  hole: readonly Vec2XZ[],
  holeIndex: number,
  holes: readonly { ring: Vec2XZ[] }[],
  ring: readonly Vec2XZ[],
  ringEdges: Edge[],
): { mIdx: number; vIdx: number } | null {
  const allHoleEdges: Edge[] = holes.flatMap((h) => edgesOf(h.ring));
  const mid = (a: Vec2XZ, b: Vec2XZ): Vec2XZ => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });

  for (const relaxed of [false, true]) {
    let best: { mIdx: number; vIdx: number; d2: number } | null = null;
    for (let mIdx = 0; mIdx < hole.length; mIdx++) {
      const M = hole[mIdx];
      for (let vIdx = 0; vIdx < ring.length; vIdx++) {
        const V = ring[vIdx];
        const d2 = (M.x - V.x) ** 2 + (M.z - V.z) ** 2;
        if (d2 < POINT_EPS * POINT_EPS) continue;
        if (best && d2 >= best.d2) continue; // primeiro vence empates
        let blocked = false;
        for (const [a, b] of ringEdges) {
          if (edgeBlocks(M, V, a, b)) { blocked = true; break; }
        }
        if (!blocked) {
          for (const [a, b] of allHoleEdges) {
            if (edgeBlocks(M, V, a, b)) { blocked = true; break; }
          }
        }
        if (blocked) continue;
        if (!relaxed) {
          const m = mid(M, V);
          if (pointRelation(m, hole) !== 'out') continue; // não entra no próprio furo
          let bad = false;
          for (let h = 0; h < holes.length; h++) {
            if (h === holeIndex) continue;
            if (pointRelation(m, holes[h].ring) === 'in') { bad = true; break; }
          }
          if (bad) continue;
        }
        best = { mIdx, vIdx, d2 };
      }
    }
    if (best) return { mIdx: best.mIdx, vIdx: best.vIdx };
  }
  return null;
}

/**
 * Ear-clipping sobre `ring` (área positiva, já com furos mesclados).
 * Escaneio determinístico do início a cada passo; nunca trava: se não
 * existir orelha limpa, faz progresso pelo pior-tripla (emite se positiva)
 * ou removendo vértice achatado (área ~0).
 */
function earClip(ring: readonly Vec2XZ[]): number[] {
  const idx = ring.map((_, i) => i);
  const out: number[] = [];
  const maxPasses = idx.length * idx.length + 100;
  let passes = 0;

  while (idx.length > 3 && passes < maxPasses) {
    passes++;
    let clipped = false;
    for (let s = 0; s < idx.length; s++) {
      const ia = idx[s];
      const ib = idx[(s + 1) % idx.length];
      const ic = idx[(s + 2) % idx.length];
      const a = ring[ia];
      const b = ring[ib];
      const c = ring[ic];
      const area2 = cross2(a, b, c);
      if (area2 <= AREA_EPS) continue; // reflexo/degenerado
      let contains = false;
      for (const iv of idx) {
        if (iv === ia || iv === ib || iv === ic) continue;
        const p = ring[iv];
        if (
          cross2(a, b, p) > CROSS_EPS &&
          cross2(b, c, p) > CROSS_EPS &&
          cross2(c, a, p) > CROSS_EPS
        ) {
          contains = true;
          break;
        }
      }
      if (contains) continue;
      out.push(ia, ib, ic);
      idx.splice((s + 1) % idx.length, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // progresso garantido: melhor tripla (maior cross) ou achatamento
      let bestS = 0;
      let bestCross = -Infinity;
      for (let s = 0; s < idx.length; s++) {
        const a = ring[idx[s]];
        const b = ring[idx[(s + 1) % idx.length]];
        const c = ring[idx[(s + 2) % idx.length]];
        const area2 = cross2(a, b, c);
        if (area2 > bestCross) { bestCross = area2; bestS = s; }
      }
      if (bestCross > AREA_EPS) {
        out.push(idx[bestS], idx[(bestS + 1) % idx.length], idx[(bestS + 2) % idx.length]);
        idx.splice((bestS + 1) % idx.length, 1);
      } else {
        idx.splice((bestS + 1) % idx.length, 1); // achatado: remove sem emitir
      }
    }
  }
  if (idx.length === 3) {
    const a = ring[idx[0]];
    const b = ring[idx[1]];
    const c = ring[idx[2]];
    if (Math.abs(cross2(a, b, c)) > AREA_EPS) out.push(idx[0], idx[1], idx[2]);
  }
  return out;
}

/**
 * Triangula `outer` com `holes` — polígono côncavo suportado; cada furo
 * entra por ponte visível; resultado determinístico.
 */
export function triangulatePolygonWithHoles(
  outer: readonly Vec2XZ[],
  holes: readonly Vec2XZ[][],
): TriangulationResult {
  let ring = oriented(dedupe(outer), true);
  if (ring.length < 3) return { vertices: ring, indices: [] };

  const prepared = holes
    .map((h) => oriented(dedupe(h), false))
    .filter((h) => h.length >= 3 && Math.abs(signedArea2(h)) > AREA_EPS)
    .map((h, i) => ({ ring: h, i }));

  // ordem determinística: furo com maior x máximo primeiro
  const maxX = (r: readonly Vec2XZ[]) => r.reduce((m, p) => Math.max(m, p.x), -Infinity);
  prepared.sort((a, b) => maxX(b.ring) - maxX(a.ring) || a.i - b.i);

  for (let h = 0; h < prepared.length; h++) {
    const hole = prepared[h].ring;
    const bridge = findBridge(hole, h, prepared, ring, edgesOf(ring));
    if (!bridge) continue; // impossível (não acontece em polígonos simples válidos)
    const rotated = [...hole.slice(bridge.mIdx), ...hole.slice(0, bridge.mIdx)];
    const M: Vec2XZ = { ...rotated[0] };
    const V: Vec2XZ = { ...ring[bridge.vIdx] };
    // keyhole correto: … V → M → (furo) → M → V → V+1 … — TANTO M como V
    // se repetem (caminho de volta exatamente sobre a aresta da ponte);
    // sem a duplicação de V a cunha (V, M, V+1) fica fora do polígono.
    ring = [
      ...ring.slice(0, bridge.vIdx + 1),
      M,
      ...rotated.slice(1).map((p) => ({ ...p })),
      { ...M },
      V,
      ...ring.slice(bridge.vIdx + 1),
    ];
  }

  return { vertices: ring, indices: earClip(ring) };
}
