/**
 * WB20 — ROUND 4.1.1: triangulação de polígonos irregulares COM FUROS.
 *
 * DOCTRINA (Round 4, dono):
 *  - NUNCA leque a partir do centroide (o centroide não é garantia de
 *    interior em côncavos — provado nos testes);
 *  - ear-clipping ("orelhas") sobre o polígono mesclado: cada furo é
 *    ligado ao anel por uma PONTE (diagonal interna visível);
 *  - NUNCA mentir sobre a geometria (Round 4.1.1):
 *      · furo sem ponte → FALHA EXPLÍCITA (`BRIDGE_NOT_FOUND`) — nunca
 *        ignorar o furo e preencher a área que devia ficar vazia;
 *      · só se emitem triângulos PROVADOS (orelha convexa sem vértices
 *        no interior) — o caminho de emergência que emitia a "melhor
 *        tripla" foi REMOVIDO;
 *      · remoções sem emissão só quando NÃO alteram a região coberta
 *        (ponto duplicado consecutivo ou vértice colinear ENTRE os
 *        vizinhos); sem operação segura → `EARCLIP_IMPOSSIBLE`;
 *      · em qualquer falha devolve a geometria ORIGINAL intacta
 *        (`vertices` = exterior de entrada, `indices` = []).
 *  - determinístico: mesma geometria → mesmos triângulos na mesma ordem;
 *  - SEM dependências externas — algoritmo próprio.
 *
 * Convenção: (x, z) como (x, y); exterior com área assinada POSITIVA,
 * furos NEGATIVA antes do recorte. O chamador normaliza o wind final.
 */
import type { Vec2XZ } from './contracts';

export type TriangulationFailureReason =
  | 'INVALID_INPUT'
  | 'BRIDGE_NOT_FOUND'
  | 'EARCLIP_IMPOSSIBLE';

export interface TriangulationSuccess {
  ok: true;
  vertices: Vec2XZ[];
  indices: number[];
}

export interface TriangulationFailure {
  ok: false;
  reason: TriangulationFailureReason;
  explain: string;
  /** Geometria ORIGINAL preservada — sem mesclagem parcial, sem triângulos. */
  vertices: Vec2XZ[];
  indices: [];
}

export type TriangulationResult = TriangulationSuccess | TriangulationFailure;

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
 * Interseção PRÓPRIA (interiores cruzam-se) — bloqueia pontes e valida
 * que furos não cruzam o exterior nem outros furos. Colinear-sobreposta
 * também conta como bloqueio para pontes.
 */
function edgeBlocks(p1: Vec2XZ, p2: Vec2XZ, q1: Vec2XZ, q2: Vec2XZ): boolean {
  const d1 = cross2(q1, q2, p1);
  const d2 = cross2(q1, q2, p2);
  const d3 = cross2(p1, p2, q1);
  const d4 = cross2(p1, p2, q2);
  const s = (v: number) => (Math.abs(v) <= CROSS_EPS ? 0 : Math.sign(v));
  const [s1, s2, s3, s4] = [s(d1), s(d2), s(d3), s(d4)];
  if (s1 * s2 < 0 && s3 * s4 < 0) return true;
  if (s1 === 0 && s2 === 0 && s3 === 0 && s4 === 0) {
    // colineares: só bloqueia se houver sobreposição de comprimento
    // POSITIVO — contacto num único ponto (fim-a-fim) é legítimo entre
    // anéis distintos (Round 4.1.2: toque ≠ sobreposição)
    const between = (m: Vec2XZ, p: Vec2XZ, q: Vec2XZ): boolean =>
      (m.x - p.x) * (m.x - q.x) + (m.z - p.z) * (m.z - q.z) < -1e-9;
    const midP: Vec2XZ = { x: (p1.x + p2.x) / 2, z: (p1.z + p2.z) / 2 };
    const midQ: Vec2XZ = { x: (q1.x + q2.x) / 2, z: (q1.z + q2.z) / 2 };
    if (between(midP, q1, q2) || between(midQ, p1, p2)) return true;
  }
  return false;
}

/** Ponto sobre o SEGMENTO (colinear e dentro das projeções). */
function pointOnSegment(p: Vec2XZ, a: Vec2XZ, b: Vec2XZ): boolean {
  if (Math.abs(cross2(a, b, p)) > POINT_EPS) return false;
  return (
    p.x >= Math.min(a.x, b.x) - POINT_EPS &&
    p.x <= Math.max(a.x, b.x) + POINT_EPS &&
    p.z >= Math.min(a.z, b.z) - POINT_EPS &&
    p.z <= Math.max(a.z, b.z) + POINT_EPS
  );
}

/**
 * Round 4.1.2 — simplicidade do anel: alguma aresta NÃO ADJACENTE
 * cruza-se ou toca-se? (Polígonos auto-intersectados com área assinada
 * NÃO nula passam pela validação de área — têm de ser apanhados aqui.)
 */
export function hasSelfIntersection(ring: readonly Vec2XZ[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a1 = ring[i];
    const a2 = ring[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) continue; // arestas vizinhas partilham vértice legitimamente
      const b1 = ring[j];
      const b2 = ring[(j + 1) % n];
      if (edgeBlocks(a1, a2, b1, b2)) return true; // cruzam ou sobrepõem
      // contacto: vértice de uma aresta sobre a outra (pinch/topologia inválida)
      if (
        pointOnSegment(a1, b1, b2) ||
        pointOnSegment(a2, b1, b2) ||
        pointOnSegment(b1, a1, a2) ||
        pointOnSegment(b2, a1, a2)
      ) {
        return true;
      }
    }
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
 * com menor distância; desempate determinístico por índices. As DUAS
 * passagens exigem que o ponto médio esteja DENTRO do anel (um furo fora
 * do exterior nunca ganha ponte — falha explícita, não preenchimento).
 */
function findBridge(
  hole: readonly Vec2XZ[],
  holeIndex: number,
  holes: readonly { ring: Vec2XZ[]; i: number }[],
  ring: readonly Vec2XZ[],
  ringEdges: Edge[],
): { mIdx: number; vIdx: number } | null {
  const allHoleEdges: Edge[] = holes.flatMap((h) => edgesOf(h.ring));
  const mid = (a: Vec2XZ, b: Vec2XZ): Vec2XZ => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });

  // Round 4.1.2: UMA passagem, checks OBRIGATÓRIOS (não há passe "relaxado"):
  // a ponte nunca sai do anel, nunca entra em furo algum (inclui contacto —
  // "não permitir que a procura de uma ponte atravesse outro furo").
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
      // Round 4.1.3 — contacto pontual INDEVIDO: vértice de qualquer
      // fronteira pousado no INTERIOR da ponte (os EXTREMOS M e V são
      // legítimos — são os pontos de ligação da própria ponte)
      let grazed = false;
      for (const [a, b] of ringEdges) {
        if (
          (!samePoint(a, M) && !samePoint(a, V) && pointOnSegment(a, M, V)) ||
          (!samePoint(b, M) && !samePoint(b, V) && pointOnSegment(b, M, V))
        ) {
          grazed = true;
          break;
        }
      }
      if (!grazed) {
        for (const [a, b] of allHoleEdges) {
          if (
            (!samePoint(a, M) && !samePoint(a, V) && pointOnSegment(a, M, V)) ||
            (!samePoint(b, M) && !samePoint(b, V) && pointOnSegment(b, M, V))
          ) {
            grazed = true;
            break;
          }
        }
      }
      if (grazed) continue;
      const m = mid(M, V);
      // dentro do anel (furo fora → nunca ganha ponte)…
      if (pointRelation(m, ring) === 'out') continue;
      // …fora do próprio furo…
      if (pointRelation(m, hole) !== 'out') continue;
      // …e fora de QUALQUER outro furo (inclusive na fronteira)
      let crossesHole = false;
      for (let h = 0; h < holes.length; h++) {
        if (h === holeIndex) continue;
        if (pointRelation(m, holes[h].ring) !== 'out') { crossesHole = true; break; }
      }
      if (crossesHole) continue;
      best = { mIdx, vIdx, d2 };
    }
  }
  return best ? { mIdx: best.mIdx, vIdx: best.vIdx } : null;
}

/** Aplica a ponte numa cópia de trabalho (keyhole: repete M e V). */
function mergeBridge(
  ring: readonly Vec2XZ[],
  hole: readonly Vec2XZ[],
  bridge: { mIdx: number; vIdx: number },
): Vec2XZ[] {
  const rotated = [...hole.slice(bridge.mIdx), ...hole.slice(0, bridge.mIdx)];
  const M: Vec2XZ = { ...rotated[0] };
  const V: Vec2XZ = { ...ring[bridge.vIdx] };
  return [
    ...ring.slice(0, bridge.vIdx + 1),
    M,
    ...rotated.slice(1).map((p) => ({ ...p })),
    { ...M },
    V,
    ...ring.slice(bridge.vIdx + 1),
  ];
}

/** Orelha PROVADA: convexa (cross > eps) e sem vértices estritamente dentro. */
function findValidEar(
  idx: readonly number[],
  ring: readonly Vec2XZ[],
): { pos: number; ia: number; ib: number; ic: number } | null {
  for (let s = 0; s < idx.length; s++) {
    const ia = idx[s];
    const ib = idx[(s + 1) % idx.length];
    const ic = idx[(s + 2) % idx.length];
    const a = ring[ia];
    const b = ring[ib];
    const c = ring[ic];
    if (cross2(a, b, c) <= AREA_EPS) continue;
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
    return { pos: s, ia, ib, ic };
  }
  return null;
}

/**
 * Remoção SEGURA (não altera a região coberta): ponto duplicado
 * consecutivo OU vértice colinear estritamente ENTRE os vizinhos
 * (a borda só encurta — o polígono cobre o mesmo espaço).
 */
function findSafeRemoval(
  idx: readonly number[],
  ring: readonly Vec2XZ[],
): number | null {
  const n = idx.length;
  for (let s = 0; s < n; s++) {
    const prev = ring[idx[(s + n - 1) % n]];
    const cur = ring[idx[s]];
    const next = ring[idx[(s + 1) % n]];
    if (samePoint(cur, prev) || samePoint(cur, next)) return s; // duplicado
    const cross = cross2(prev, cur, next);
    if (Math.abs(cross) > AREA_EPS) continue;
    // colinear: só seguro se cur estiver ENTRE prev e next
    const abx = cur.x - prev.x;
    const abz = cur.z - prev.z;
    const bcx = next.x - cur.x;
    const bcz = next.z - cur.z;
    if (abx * bcx + abz * bcz >= -POINT_EPS) return s; // mesmo sentido → entre
  }
  return null;
}

/**
 * Ear-clipping: só emite orelhas PROVADAS; remoções sem emissão apenas
 * quando region-preserving; sem operação segura → `null` (falha explícita
 * no chamador — nunca triângulos inventados, nunca progresso a qualquer
 * custo).
 */
function earClip(ring: readonly Vec2XZ[]): number[] | null {
  const idx = ring.map((_, i) => i);
  const out: number[] = [];

  while (idx.length > 3) {
    const ear = findValidEar(idx, ring);
    if (ear) {
      out.push(ear.ia, ear.ib, ear.ic);
      idx.splice((ear.pos + 1) % idx.length, 1);
      continue;
    }
    const safe = findSafeRemoval(idx, ring);
    if (safe !== null) {
      idx.splice(safe, 1); // não altera a região — sem emissão
      continue;
    }
    return null; // sem operação segura → falha explícita
  }
  if (idx.length === 3) {
    const a = ring[idx[0]];
    const b = ring[idx[1]];
    const c = ring[idx[2]];
    if (Math.abs(cross2(a, b, c)) <= AREA_EPS) return null; // final degenerado
    out.push(idx[0], idx[1], idx[2]);
  }
  return out;
}

/**
 * Triangula `outer` com `holes` — polígono côncavo suportado; cada furo
 * entra por ponte visível; resultado determinístico; FALHAS EXPLÍCITAS
 * preservam a geometria original (Round 4.1.1).
 */
export function triangulatePolygonWithHoles(
  outer: readonly Vec2XZ[],
  holes: readonly Vec2XZ[][],
): TriangulationResult {
  const fail = (
    reason: TriangulationFailureReason,
    explain: string,
  ): TriangulationFailure => ({
    ok: false,
    reason,
    explain,
    vertices: outer.map((p) => ({ x: p.x, z: p.z })),
    indices: [],
  });

  // ── validação de entrada — sequência REAL (Round 4.1.3):            ──
  //    1) coordenadas finitas sobre a geometria RAW (antes de tudo)     ──
  //    2) cópias preparadas (dedupe) SEM alterar a geometria original   ──
  //    3) SIMPLICIDADE topológica (auto-intersecção) ANTES da          ──
  //       orientação e ANTES de usar a área como critério geométrico    ──
  //    4) orientação + área                                            ──
  //    5) relações de contacto/contenção furo↔exterior e furo↔furo      ──
  //    6) pontes → ear clipping                                       ──

  //1) coordenadas não finitas: NaN/Infinity rejeitados IMEDIATAMENTE
  for (const p of outer) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) {
      return fail('INVALID_INPUT', 'coordenada não finita no anel exterior (NaN ou Infinity)');
    }
  }
  for (let i = 0; i < holes.length; i++) {
    for (const p of holes[i]) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) {
        return fail('INVALID_INPUT', `coordenada não finita no furo #${i} (NaN ou Infinity)`);
      }
    }
  }

  //2)+3) exterior: cópia preparada → SIMPLICIDADE (antes de orientar
  //      e antes de qualquer critério de área)
  const outerD = dedupe(outer);
  if (outerD.length < 3) {
    return fail('INVALID_INPUT', `exterior com ${outerD.length} vértice(s) distintos — mínimo3`);
  }
  if (hasSelfIntersection(outerD)) {
    return fail(
      'INVALID_INPUT',
      'anel exterior auto-intersectado (arestas não adjacentes cruzam-se ou tocam-se)',
    );
  }

  //4) orientação + área (critério geométrico — depois da topologia)
  const normOuter = oriented(outerD, true);
  if (Math.abs(signedArea2(normOuter)) <= AREA_EPS) {
    return fail('INVALID_INPUT', 'anel exterior com área nula (degenerado)');
  }

  // furos: cópia → <3 → SIMPLICIDADE → orientação → área
  const prepared: { ring: Vec2XZ[]; i: number }[] = [];
  for (let i = 0; i < holes.length; i++) {
    const d = dedupe(holes[i]);
    if (d.length < 3) {
      return fail('INVALID_INPUT', `furo #${i} com menos de ${3} vértices distintos`);
    }
    if (hasSelfIntersection(d)) {
      return fail(
        'INVALID_INPUT',
        `furo #${i} auto-intersectado (arestas não adjacentes cruzam-se ou tocam-se)`,
      );
    }
    const o = oriented(d, false);
    if (Math.abs(signedArea2(o)) <= AREA_EPS) {
      return fail('INVALID_INPUT', `furo #${i} com área nula (degenerado)`);
    }
    prepared.push({ ring: o, i });
  }

  //5a) furo ↔ exterior: QUALQUER contacto entre fronteiras é inválido —
  //    validação SIMÉTRICA e completa (Round 4.1.3): vértice-do-furo na
  //    fronteira exterior, vértice-DO-EXTERIOR na fronteira do furo
  //    (contacto pontual sem cruzamento — a brecha da4.1.2), cruzamentos
  //    e sobreposições colineares. Estar totalmente FORO cai no estágio
  //    de ponte → BRIDGE_NOT_FOUND (caso do R4.8).
  for (const { ring: h, i } of prepared) {
    for (const v of h) {
      if (pointRelation(v, normOuter) === 'on') {
        return fail(
          'INVALID_INPUT',
          `furo #${i} toca o anel exterior (vértice do furo na fronteira — tem de estar estritamente dentro)`,
        );
      }
    }
    // NOVO (4.1.3): vértice do EXTERIOR pousado na fronteira do furo —
    // edgeBlocks não deteta contacto isolado vértice→interior-de-aresta
    for (const v of normOuter) {
      if (pointRelation(v, h) === 'on') {
        return fail(
          'INVALID_INPUT',
          `furo #${i} toca o anel exterior (vértice exterior pousado na fronteira do furo)`,
        );
      }
    }
    for (const [ha, hb] of edgesOf(h)) {
      for (const [ea, eb] of edgesOf(normOuter)) {
        if (edgeBlocks(ha, hb, ea, eb)) {
          return fail('INVALID_INPUT', `furo #${i} cruza o anel exterior`);
        }
      }
    }
  }

  //5b) furo ↔ furo: cruzam → sobrepostos; tocam → tocados; contenção
  //    total → aninhados (semântica de furos aninhados NÃO definida)
  for (let a = 0; a < prepared.length; a++) {
    for (let b = a + 1; b < prepared.length; b++) {
      const pa = prepared[a];
      const pb = prepared[b];
      let crossing = false;
      for (const [ha, hb] of edgesOf(pa.ring)) {
        for (const [gb, gc] of edgesOf(pb.ring)) {
          if (edgeBlocks(ha, hb, gb, gc)) { crossing = true; break; }
        }
        if (crossing) break;
      }
      if (crossing) {
        return fail('INVALID_INPUT', `furos #${pa.i} e #${pb.i} sobrepostos (arestas cruzam-se)`);
      }
      let touch = false;
      for (const v of pa.ring) {
        if (pointRelation(v, pb.ring) === 'on') { touch = true; break; }
      }
      if (!touch) {
        for (const v of pb.ring) {
          if (pointRelation(v, pa.ring) === 'on') { touch = true; break; }
        }
      }
      if (touch) {
        return fail('INVALID_INPUT', `furos #${pa.i} e #${pb.i} tocam-se`);
      }
      const aInB = pa.ring.every((v) => pointRelation(v, pb.ring) === 'in');
      const bInA = pb.ring.every((v) => pointRelation(v, pa.ring) === 'in');
      if (aInB || bInA) {
        return fail(
          'INVALID_INPUT',
          `furos #${pa.i} e #${pb.i} aninhados — aninhamento de furos não suportado`,
        );
      }
    }
  }

  // ── sequência de pontes sobre CÓPIA de trabalho ──
  // se alguma ponte falhar → FALHA EXPLÍCITA com a geometria ORIGINAL
  // (nunca se ignora um furo — preencher a sua área seria mentira)
  let ring = normOuter;
  const maxX = (r: readonly Vec2XZ[]) => r.reduce((m, p) => Math.max(m, p.x), -Infinity);
  const order = [...prepared].sort((a, b) => maxX(b.ring) - maxX(a.ring) || a.i - b.i);
  for (let h = 0; h < order.length; h++) {
    const bridge = findBridge(order[h].ring, h, order, ring, edgesOf(ring));
    if (!bridge) {
      return fail(
        'BRIDGE_NOT_FOUND',
        `nenhuma ponte visível para o furo #${order[h].i} (fora do exterior ou sem diagonal interna) — triangulação RECUSADA; nenhum furo foi preenchido`,
      );
    }
    ring = mergeBridge(ring, order[h].ring, bridge);
  }

  // ── ear clipping: só orelhas provadas ──
  const indices = earClip(ring);
  if (!indices) {
    return fail(
      'EARCLIP_IMPOSSIBLE',
      'sem orelha válida nem remoção segura — triangulação RECUSADA em vez de inventar triângulos',
    );
  }
  return { ok: true, vertices: ring, indices };
}
