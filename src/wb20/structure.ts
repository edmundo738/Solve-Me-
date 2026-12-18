/**
 * Round 4.6 — Construção de estruturas maiores.
 *
 * Uma ESTRUTURA é o componente conexo (por aresta partilhada) da malha de
 * regiões: peças + pontes combinadas em superfícies coerentes. A partir dos
 * membros o módulo reconstrói:
 *
 *   1. o CONTORNO exterior da estrutura (e os buracos/vazios encerrados),
 *      por caminhamento das arestas-fronteira (aparecem exatamente UMA vez
 *      entre os membros; arestas partilhadas por dois membros são costuras
 *      internas e ficam de fora);
 *   2. as TRANSIÇÕES geométricas (pontes com a diferença de elevação);
 *   3. métricas de coerência: área do contorno vs. soma das áreas dos
 *      membros (a diferença = vazio encerrado que NÃO é membro).
 *
 * O DCEL continua autoridade: este módulo apenas LÊ a topologia.
 * Vertex-only (toque num vértice) NÃO é ligação — `findEdgeNeighbors`
 * (regra4.3: identidade lógica antes da coincidência).
 */
import type { HalfEdgeTopology } from '../level-builder/topology/HalfEdgeTopology';
import type { RegionId } from '../level-builder/topology/HalfEdgeTypes';
import type { PlatformPlan, Vec2XZ } from './contracts';
import type { PlanPlatformFailure } from './platformPlan';

export interface StructureTransition {
  bridgeId: RegionId;
  aId: RegionId;
  bId: RegionId;
  deltaHeightMeters: number;
}

export interface StructureReport {
  seedRegionId: RegionId;
  /** Membros ordenados (localeCompare — determinismo). */
  regionIds: RegionId[];
  /** Membros que NÃO são pontes (peças de terreno). */
  pieceIds: RegionId[];
  /** Membros com semanticFamily 'connection'. */
  bridgeIds: RegionId[];
  /**
   * Contorno reconstruído: [exterior, ...buracos/vazios encerrados].
   * Cada anel é fechado e orientado de forma consistente (exterior e
   * buracos em sentidos opostos).
   */
  outlineRings: Vec2XZ[][];
  /** |exterior| − Σ|buracos| do contorno reconstruído (m²). */
  outlineAreaSqMeters: number;
  /** Σ (exterior − furos) das ÁREAS DOS MEMBROS (m²). */
  memberAreaSqMeters: number;
  /**
   * memberArea − outlineArea: deve ser ≈0 quando coerente (o vazio
   * encerrado desconta no contorno E fica fora dos membros — mesmo valor).
   * |delta| grande = contorno ou membros inconsistentes (honestidade).
   */
  areaDeltaSqMeters: number;
  /** Anéis de contorno além do exterior: buracos/vazios encerrados. */
  outlineHoleCount: number;
  /** Arestas internas partilhadas por dois membros (excluídas do contorno). */
  seamEdgeCount: number;
  transitions: StructureTransition[];
  /** Membros sem plano de plataforma (superfície incoerente). */
  unplannedMembers: RegionId[];
  valid: boolean;
  explain: string;
}

const AREA_EPS = 1e-6;

function ptKey(p: Vec2XZ): string {
  // Arredonda a1e-9 m — funde apenas fp-ruído; pontos distintos ficam distintos.
  return `${Math.round(p.x * 1e9) / 1e9},${Math.round(p.z * 1e9) / 1e9}`;
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function shoelace(ring: Vec2XZ[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    sum += p.x * q.z - q.x * p.z;
  }
  return sum / 2;
}

/**
 * Componente conexo a partir de `seed` + contorno reconstruído.
 * `plan` (opcional) — o kernel passa o wrapper público de planPlatform
 * para detetar membros sem superfície coerente.
 */
export function buildStructureReport(
  topology: HalfEdgeTopology,
  seed: RegionId,
  plan?: (id: RegionId) => PlatformPlan | PlanPlatformFailure,
): StructureReport {
  const fail = (explain: string, partial: Partial<StructureReport> = {}): StructureReport => ({
    seedRegionId: seed,
    regionIds: [seed],
    pieceIds: [],
    bridgeIds: [],
    outlineRings: [],
    outlineAreaSqMeters: 0,
    memberAreaSqMeters: 0,
    areaDeltaSqMeters: 0,
    outlineHoleCount: 0,
    seamEdgeCount: 0,
    transitions: [],
    unplannedMembers: [],
    valid: false,
    explain,
    ...partial,
  });

  if (!topology.getRegion(seed)) {
    return fail(`REGIÃO ${seed} não existe`);
  }

  /*1 · componente conexo por ARESTA (BFS; toque em vértice não liga) */
  const members = new Set<RegionId>([seed]);
  const queue: RegionId[] = [seed];
  while (queue.length > 0) {
    const cur = queue.shift() as RegionId;
    for (const n of topology.findEdgeNeighbors(cur)) {
      if (!members.has(n)) {
        members.add(n);
        queue.push(n);
      }
    }
  }
  const regionIds = [...members].sort((a, b) => a.localeCompare(b));
  const pieceIds: RegionId[] = [];
  const bridgeIds: RegionId[] = [];
  for (const id of regionIds) {
    const r = topology.getRegion(id);
    if (r?.semanticFamily === 'connection') bridgeIds.push(id);
    else pieceIds.push(id);
  }

  /*2 · arestas-fronteira: aparecem exatamente UMA vez entre os membros.
        (Chave direcional guardada — o caminhamento preserva o sentido do
        anel de origem, mantendo exterior e buracos em sentidos opostos.) */
  interface Directed { start: string; end: string; }
  const edgeCount = new Map<string, number>();
  const edgeDir = new Map<string, Directed>();
  const memberRings = new Map<RegionId, Vec2XZ[][]>();
  let memberArea = 0;

  for (const id of regionIds) {
    const outer = topology.getRegionOuterRingXZ(id);
    const holes = topology.getRegionHolesRingsXZ(id);
    const rings: Vec2XZ[][] = [outer, ...holes];
    memberRings.set(id, rings);
    memberArea += Math.abs(shoelace(outer)) - holes.reduce((s, h) => s + Math.abs(shoelace(h)), 0);

    for (const ring of rings) {
      if (ring.length < 3) continue;
      for (let i = 0; i < ring.length; i++) {
        const ka = ptKey(ring[i]);
        const kb = ptKey(ring[(i + 1) % ring.length]);
        if (ka === kb) continue; // aresta degenerada (não deveria existir)
        const ek = edgeKey(ka, kb);
        edgeCount.set(ek, (edgeCount.get(ek) ?? 0) + 1);
        if (!edgeDir.has(ek)) edgeDir.set(ek, { start: ka, end: kb });
      }
    }
  }

  const boundary: Directed[] = [];
  let seamEdgeCount = 0;
  for (const [ek, count] of edgeCount) {
    if (count === 1) boundary.push(edgeDir.get(ek) as Directed);
    else seamEdgeCount += count - 1; // cada repetição é uma costura
  }
  if (boundary.length === 0) {
    return fail('sem arestas-fronteira (estrutura vazia?)', {
      regionIds, pieceIds, bridgeIds, memberAreaSqMeters: memberArea,
    });
  }

  /*3 · grau de saída: cada vértice do contorno inicia exatamente UMA
        aresta — senão o contorno é pinçado (figura-8) e não é simples. */
  const outFrom = new Map<string, Directed[]>();
  for (const e of boundary) {
    const list = outFrom.get(e.start);
    if (list) list.push(e);
    else outFrom.set(e.start, [e]);
  }
  for (const [, list] of outFrom) {
    if (list.length > 1) {
      return fail(
        'vértice de contorno com grau>1 (pinça) — contorno não simplez; ' +
          'toque em vértice entre membros não é ligação',
        { regionIds, pieceIds, bridgeIds, memberAreaSqMeters: memberArea, seamEdgeCount },
      );
    }
  }

  /*4 · caminhamento determinístico: aresta inicial = menor chave de início;
        anel rotacionado para começar no menor ponto. */
  const unused = new Set<Directed>(boundary);
  const rings: Vec2XZ[][] = [];
  while (unused.size > 0) {
    // aresta inicial = menor chave (determinismo)
    let first: Directed | null = null;
    for (const e of unused) {
      if (!first || e.start < first.start || (e.start === first.start && e.end < first.end)) {
        first = e;
      }
    }
    const startKey = (first as Directed).start;
    const pts: Vec2XZ[] = [];
    let cur: Directed | null = first;
    let endKey = startKey;
    let guard = 0;
    while (cur) {
      if (guard++ > boundary.length + 2) {
        return fail('caminhamento de contorno não fechou (lasso infinito?)', {
          regionIds, pieceIds, bridgeIds, memberAreaSqMeters: memberArea, seamEdgeCount,
        });
      }
      unused.delete(cur);
      const [xs, zs] = cur.start.split(',');
      pts.push({ x: Number(xs), z: Number(zs) });
      endKey = cur.end;
      if (endKey === startKey) break; // ciclo fechou
      const next = outFrom.get(endKey);
      cur = next && unused.has(next[0]) ? next[0] : null;
    }
    if (endKey !== startKey) {
      return fail('anel de contorno não fecha (aresta órfã?)', {
        regionIds, pieceIds, bridgeIds, memberAreaSqMeters: memberArea, seamEdgeCount,
      });
    }
    if (pts.length < 3) {
      return fail('anel de contorno com <3 vértices', {
        regionIds, pieceIds, bridgeIds, memberAreaSqMeters: memberArea, seamEdgeCount,
      });
    }
    // rotação determinística: começa no menor ponto
    let minIdx = 0;
    for (let i = 1; i < pts.length; i++) {
      if (ptKey(pts[i]) < ptKey(pts[minIdx])) minIdx = i;
    }
    rings.push([...pts.slice(minIdx), ...pts.slice(0, minIdx)]);
  }

  /*5 · ordenação e métricas: maior |área| primeiro (exterior), depois
        buracos; tie-break por primeira chave (determinismo byte-a-byte). */
  rings.sort((a, b) => {
    const da = Math.abs(shoelace(a));
    const db = Math.abs(shoelace(b));
    if (Math.abs(da - db) > AREA_EPS) return db - da;
    return ptKey(a[0]) < ptKey(b[0]) ? -1 : 1;
  });
  const absAreas = rings.map((r) => Math.abs(shoelace(r)));
  const outlineArea = absAreas.length > 0
    ? absAreas[0] - absAreas.slice(1).reduce((s, a) => s + a, 0)
    : 0;
  if (outlineArea < -AREA_EPS) {
    return fail('área do contorno negativa (orientação inconsistente)', {
      regionIds, pieceIds, bridgeIds, memberAreaSqMeters: memberArea,
      outlineRings: rings, seamEdgeCount,
    });
  }
  const areaDelta = memberArea - outlineArea;
  const outlineHoleCount = Math.max(0, rings.length - 1);

  /*6 · transições geométricas: cada ponte liga duas peças com Δh. */
  const transitions: StructureTransition[] = [];
  for (const id of bridgeIds) {
    const neighbors = topology.findEdgeNeighbors(id).filter((n) => members.has(n));
    if (neighbors.length < 2) continue;
    const [aId, bId] = neighbors;
    const ra = topology.getRegion(aId);
    const rb = topology.getRegion(bId);
    if (!ra || !rb) continue;
    transitions.push({
      bridgeId: id,
      aId,
      bId,
      deltaHeightMeters: Math.abs(ra.elevation.topY - rb.elevation.topY),
    });
  }
  transitions.sort((x, y) => x.bridgeId.localeCompare(y.bridgeId));

  /*7 · superfícies coerentes: todos os membros têm plano. */
  const unplannedMembers: RegionId[] = [];
  if (plan) {
    for (const id of regionIds) {
      if ('ok' in plan(id)) unplannedMembers.push(id);
    }
  }

  const coherent = Math.abs(areaDelta) < 1e-3;
  const valid = unplannedMembers.length === 0 && outlineArea > 0 && coherent;
  return {
    seedRegionId: seed,
    regionIds,
    pieceIds,
    bridgeIds,
    outlineRings: rings,
    outlineAreaSqMeters: outlineArea,
    memberAreaSqMeters: memberArea,
    areaDeltaSqMeters: areaDelta,
    outlineHoleCount,
    seamEdgeCount,
    transitions,
    unplannedMembers,
    valid,
    explain: valid
      ? `${regionIds.length} membros (${pieceIds.length} peças + ${bridgeIds.length} pontes) · ${rings.length} anel(is) de contorno`
      : unplannedMembers.length > 0
        ? `membros sem plano: ${unplannedMembers.join(', ')}`
        : !coherent
          ? `área incoerente: membros ${memberArea.toFixed(3)} vs contorno ${outlineArea.toFixed(3)}`
          : 'contorno inválido',
  };
}
