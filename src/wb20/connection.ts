/**
 * WB20 — Ligações entre estruturas próximas (DECISÃO Q-002 DO PROPRIETÁRIO).
 *
 * Comportamento híbrido obrigatório:
 *  - Proximidade NUNCA autoriza ligação automática.
 *  - Avalia: distância, diferença de altura, orientação/geometria,
 *    compatibilidade estrutural (materiais), espaço disponível e
 *    intenção conhecida do designer.
 *  - Válida + baixo risco + autorizada pelas regras → execução automática.
 *  - Várias soluções plausíveis → PROPOSTA (nunca efetiva sozinha).
 *  - Informação insuficiente / inválida → mantém separadas. Intenção
 *    `unknown` = informação insuficiente → SEPARADAS (nunca autoriza).
 *  - "Uma ligação proposta não se torna efetiva só porque o algoritmo
 *    encontrou uma solução geometricamente possível." — e a confirmação
 *    REAVALIA o estado atual (proposta não é autorização permanente).
 *
 * A execução automática passa OBRIGATORIAMENTE pelo DCEL: se a geometria
 * da ponte colide ou é estruturalmente inválida, a decisão degrada para
 * `keep_separate` com a razão real do DCEL.
 */
import { transitionAllowed } from './coAuthor';
import type {
  ConnectionIntent,
  MaterialId,
  OperationReport,
  Vec2XZ,
} from './contracts';
import type { RegionId } from '../level-builder/topology/HalfEdgeTypes';
import type { WorldKernel } from './WorldKernel';

// Compatibilidade: o tipo passa a viver nos contratos (fonte única) —
// os consumidores existentes continuam a importar `ConnectionIntent` daqui.
export type { ConnectionIntent };
export type ConnectionOutcome = 'auto_executed' | 'propose' | 'keep_separate';

export interface ConnectionMetrics {
  gapMeters: number;
  heightDeltaMeters: number;
  materials: string;
  aLocked: boolean;
  bLocked: boolean;
  intent: ConnectionIntent;
}

export interface ConnectionProposal {
  kind: 'bridge' | 'extension';
  outline: Vec2XZ[];
  label: string;
  /** Contexto de criação — a confirmação REAVALIA o estado atual (Q-002). */
  aId: RegionId;
  bId: RegionId;
  intent: ConnectionIntent;
  /** Versão do kernel na proposta — diagnóstico de "o mundo mudou?". */
  worldVersion: number;
}

export interface ConnectionDecision {
  outcome: ConnectionOutcome;
  reasons: string[];
  rulesPassed: string[];
  rulesFailed: string[];
  metrics: ConnectionMetrics;
  /** Presente e executado APENAS em `auto_executed`. */
  executedReport?: OperationReport;
  /** Presente em `propose` — desenhada como proposta, nunca aplicada aqui. */
  proposal?: ConnectionProposal;
  explain: string;
}

/* ───────────────────────── limiares documentados ───────────────────────── */

export const AUTO_GAP_M = 1.5;
export const AUTO_DH_M = 0.3;
/**
 * Tolerância de vírgula flutuante nos limites do auto (Round 4.6): valores
 * exatos do designer (Δh = 1.0 − 0.7 = 0.30000000000000004) não podem
 * escapar ao limiar por ruído binário — a regra é a mesma, só o corte é
 * estável.
 */
export const AUTO_EPS_M = 1e-9;
export const PROPOSE_GAP_M = 4.0;
export const PROPOSE_DH_M = 1.5;
const BRIDGE_HALF_WIDTH_M = 0.5;
/**
 * Área mínima de uma ponte (Round 4.5): pares de arestas COLINEARES
 * (ex.: topo de A e topo de B na mesma linha, empate de distância) geram
 * outline degenerado — têm de saltar para o par transversal seguinte.
 */
const BRIDGE_MIN_AREA_M2 = 0.05;
/** Teto de candidatos tentados por par (o DCEL julga cada um). */
const MAX_BRIDGE_CANDIDATES = 8;

/* ─────────────── intenção registada no mundo (Round 4.5) ─────────────── */

/**
 * Intenção do par lida do mundo (Q-002): `forbidden` de qualquer lado
 * vence; `requested` só quando AMBAS as peças foram marcadas; caso
 * contrário `unknown` → mantidas separadas (desconhecer não autoriza).
 */
function recordedPairIntent(
  kernel: WorldKernel,
  aId: RegionId,
  bId: RegionId,
): ConnectionIntent {
  const ia = kernel.connectionIntentOf(aId);
  const ib = kernel.connectionIntentOf(bId);
  if (ia === 'forbidden' || ib === 'forbidden') return 'forbidden';
  if (ia === 'requested' && ib === 'requested') return 'requested';
  return 'unknown';
}

/* ───────────────────────── geometria auxiliar ───────────────────────── */

function projectOnSegment(p: Vec2XZ, a: Vec2XZ, b: Vec2XZ): { point: Vec2XZ; t: number } {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const len2 = abx * abx + abz * abz;
  if (len2 < 1e-12) return { point: { ...a }, t: 0 };
  let t = ((p.x - a.x) * abx + (p.z - a.z) * abz) / len2;
  t = Math.max(0, Math.min(1, t));
  return { point: { x: a.x + t * abx, z: a.z + t * abz }, t };
}

function nearestOnSegmentToSegment(
  s1: [Vec2XZ, Vec2XZ],
  s2: [Vec2XZ, Vec2XZ],
): { p1: Vec2XZ; p2: Vec2XZ; dist: number } {
  // Amostragem em s1 + projeção exata em s2. Em arestas PARALELAS todas as
  // amostras empatam em distância — sem desempate, a primeira cairia sempre
  // num canto (dp=0) e a ponte nunca teria largura. Desempate: amostra mais
  // interior (t →0,5).
  const [a, b] = s1;
  const [c, d] = s2;
  const steps = 32;
  let bestDist = Infinity;
  const tied: Array<{ q1: Vec2XZ; p2: Vec2XZ; dist: number; t: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const q1 = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    const proj = projectOnSegment(q1, c, d);
    const dist = Math.hypot(q1.x - proj.point.x, q1.z - proj.point.z);
    if (dist < bestDist - 1e-9) {
      bestDist = dist;
      tied.length = 0;
      tied.push({ q1, p2: proj.point, dist, t });
    } else if (dist <= bestDist + 1e-9) {
      tied.push({ q1, p2: proj.point, dist, t });
    }
  }
  tied.sort((x, y) => Math.abs(x.t - 0.5) - Math.abs(y.t - 0.5));
  const best = tied[0];
  return { p1: best.q1, p2: best.p2, dist: best.dist };
}

function segmentsOf(ring: Vec2XZ[]): Array<[Vec2XZ, Vec2XZ]> {
  return ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as [Vec2XZ, Vec2XZ]);
}

export function nearestBetweenRings(
  ringA: Vec2XZ[],
  ringB: Vec2XZ[],
): { pA: Vec2XZ; pB: Vec2XZ; dist: number } {
  let best = { pA: ringA[0], pB: ringB[0], dist: Infinity };
  for (const s1 of segmentsOf(ringA)) {
    for (const s2 of segmentsOf(ringB)) {
      const n = nearestOnSegmentToSegment(s1, s2);
      if (n.dist < best.dist) best = { pA: n.p1, pB: n.p2, dist: n.dist };
    }
  }
  return best;
}

/**
 * Offset de um ponto para dentro de um segmento, com folga de segurança.
 *
 * Round 4.5 (correção): com formas RADIAIS o contacto mais próximo é
 * frequentemente vértice-a-vértice — a projeção caía na PONTA da aresta e
 * `dp/dq≈0` rejeitava tudo (40/40 candidatas a falharem). Agora a âncora
 * ESCORREGA para o sub-interior da aresta (clamp com folga) e os cantos
 * da ponte ficam sempre Sobre o segmento, ≥0.05 das pontas. Caso paralelo
 * clássico (projeção já interior) produz EXATAMENTE o mesmo resultado
 * de antes — os testes Q-002 existentes não mudam.
 */
function offsetAlong(
  p: Vec2XZ,
  s: Vec2XZ,
  e: Vec2XZ,
): [Vec2XZ, Vec2XZ] | null {
  const len = Math.hypot(e.x - s.x, e.z - s.z);
  const ux = (e.x - s.x) / len;
  const uz = (e.z - s.z) / len;
  const half = Math.min(BRIDGE_HALF_WIDTH_M, len * 0.4);
  const margin = half + 0.05;
  if (len <= margin * 2) return null; // aresta demasiado p/ hospedar a ponte
  // parâmetro da projeção de p, escorregado para o interior [margin, len-margin]
  let t = (p.x - s.x) * ux + (p.z - s.z) * uz;
  t = Math.max(margin, Math.min(len - margin, t));
  const ax = s.x + ux * t;
  const az = s.z + uz * t;
  return [
    { x: ax + ux * half, z: az + uz * half },
    { x: ax - ux * half, z: az - uz * half },
  ];
}

/**
 * Outlines candidatos da ponte (Round 4.5):4 pontos EXATAMENTE sobre
 * pares de arestas dos dois anéis (o DCEL divide essas arestas em vez de
 * criar T-junction), ordenados por distância do par.
 *
 * NÃO pré-julgamos cortes contra as peças com geometria própria (ruído
 * de ponto flutuante rejeitava contactos legítimos): o DCEL — a
 * AUTORIDADE — recusa o que colidir e a avaliação tenta o candidato
 * seguinte. Só a geometria degenerada (área ~0, ex. pares colineares
 * topo-topo) é filtrada de antemão.
 */
/**
 * Corte REAL ao meio dos segmentos (parâmetros normalizados fora da
 * zona de extremidade): contactos/arranhões nas pontas são o propósito
 * da ponte (cantos sobre as arestas), mas um outline que atravessa o
 * INTERIOR de A ou B a meia distância recorta a peça — rejeitado aqui
 * para a proposta; o DCEL continua a ser o veto final da execução.
 */
function outlineCutsShapes(
  outline: Vec2XZ[],
  ringA: Vec2XZ[],
  ringB: Vec2XZ[],
): boolean {
  const EPS = 0.01; //1% de cada segmento: fora = extremidade = contacto
  const cuts = (shape: Vec2XZ[]): boolean => {
    for (const [p1, p2] of segmentsOf(outline)) {
      for (const [q1, q2] of segmentsOf(shape)) {
        const rx = p2.x - p1.x;
        const rz = p2.z - p1.z;
        const sx = q2.x - q1.x;
        const sz = q2.z - q1.z;
        const denom = rx * sz - rz * sx;
        if (Math.abs(denom) < 1e-12) continue; // paralelas/colineares
        const qpx = q1.x - p1.x;
        const qpz = q1.z - p1.z;
        const t = (qpx * sz - qpz * sx) / denom; // ao longo do outline
        // Cramer em [r | −s]: u = −cross(r, qp)/cross(r,s)
        const u = -(rx * qpz - rz * qpx) / denom; // ao longo da aresta
        if (t > EPS && t < 1 - EPS && u > EPS && u < 1 - EPS) return true;
      }
    }
    return false;
  };
  return cuts(ringA) || cuts(ringB);
}

function bridgeOutlines(ringA: Vec2XZ[], ringB: Vec2XZ[]): Vec2XZ[][] {
  const candidates: Array<{
    s1: [Vec2XZ, Vec2XZ];
    s2: [Vec2XZ, Vec2XZ];
    dist: number;
  }> = [];
  for (const s1 of segmentsOf(ringA)) {
    for (const s2 of segmentsOf(ringB)) {
      candidates.push({ s1, s2, dist: nearestOnSegmentToSegment(s1, s2).dist });
    }
  }
  candidates.sort((p, q) => p.dist - q.dist);

  const outlines: Vec2XZ[][] = [];
  for (const cand of candidates) {
    const [a1, a2] = cand.s1;
    const [b1, b2] = cand.s2;
    const near = nearestOnSegmentToSegment(cand.s1, cand.s2);
    const onA = projectOnSegment(near.p2, a1, a2).point; // ponto de A mais próximo de B
    const onB = projectOnSegment(near.p1, b1, b2).point;
    const pairA = offsetAlong(onA, a1, a2);
    const pairB = offsetAlong(onB, b1, b2);
    if (!pairA || !pairB) continue;
    // As direções das duas arestas podem ser opostas (anel A e anel B
    // percorridos em sentidos diferentes) → uma das ordens dá bowtie.
    // Escolher a de MAIOR área assinada: o laço auto-cancele para ~0.
    const opt1 = [pairA[0], pairA[1], pairB[1], pairB[0]];
    const opt2 = [pairA[0], pairA[1], pairB[0], pairB[1]];
    const area1 = Math.abs(ringSignedArea(opt1));
    const area2 = Math.abs(ringSignedArea(opt2));
    const outline = area1 >= area2 ? opt1 : opt2;
    const area = Math.max(area1, area2);
    // Par colinear (empate topo-topo etc.) não atravessa nada — degrau
    // zero que o DCEL recusaria com DEGENERATE_AREA. Filtrado já aqui.
    if (area < BRIDGE_MIN_AREA_M2) continue;
    // Outline que recorta o interior de A ou B a meia distância não serve
    // (a proposta não pode depender de tentativa-e-erro do DCEL).
    if (outlineCutsShapes(outline, ringA, ringB)) continue;
    outlines.push(outline);
    if (outlines.length >= MAX_BRIDGE_CANDIDATES) break;
  }
  return outlines;
}

function ringSignedArea(ring: Vec2XZ[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    s += p.x * q.z - q.x * p.z;
  }
  return s / 2;
}

function pickBridgeMaterial(a: MaterialId, b: MaterialId): MaterialId {
  for (const m of ['dirt', 'sand', 'stone', 'grass'] as MaterialId[]) {
    if (transitionAllowed(m, a) && transitionAllowed(m, b)) return m;
  }
  return 'dirt';
}

/* ─────────────────── espaço disponível (sensor independente) ─────────────────── */

function segmentsProperCross(
  p1: Vec2XZ, p2: Vec2XZ, q1: Vec2XZ, q2: Vec2XZ,
): boolean {
  const d = (a: Vec2XZ, b: Vec2XZ, c: Vec2XZ): number =>
    (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const d1 = d(q1, q2, p1);
  const d2 = d(q1, q2, p2);
  const d3 = d(p1, p2, q1);
  const d4 = d(p1, p2, q2);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

function pointStrictlyInside(p: Vec2XZ, ring: Vec2XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function ringsOverlapXZ(a: Vec2XZ[], b: Vec2XZ[]): boolean {
  for (const [s1a, s1b] of segmentsOf(a)) {
    for (const [s2a, s2b] of segmentsOf(b)) {
      if (segmentsProperCross(s1a, s1b, s2a, s2b)) return true;
    }
  }
  // vértice estritamente no interior do outro (cobertura de contenção)
  for (const v of a) if (pointStrictlyInside(v, b)) return true;
  for (const v of b) if (pointStrictlyInside(v, a)) return true;
  return false;
}

/**
 * Disponibilidade de espaço INDEPENDENTE do DCEL (Q-002 · requisito A):
 * a pegada da ponte em XZ sobreposta a outra região OU a outra região na
 * mesma faixa de altura → espaço não comprovado. Topologia válida não
 * prova espaço físico — por isso este sensor existe à parte.
 */
function spaceOccupant(
  kernel: WorldKernel,
  aId: RegionId,
  bId: RegionId,
  outline: Vec2XZ[],
  bridgeBaseY: number,
  bridgeTopY: number,
): RegionId | null {
  for (const { id } of kernel.topology.getAllRegions()) {
    if (id === aId || id === bId) continue;
    const reg = kernel.topology.getRegion(id);
    if (!reg) continue;
    const ring = kernel.topology.getRegionOuterRingXZ(id);
    if (!ringsOverlapXZ(outline, ring)) continue;
    const heightOverlap =
      !(reg.elevation.topY <= bridgeBaseY) && !(reg.elevation.baseY >= bridgeTopY);
    if (heightOverlap) return id;
  }
  return null;
}

/* ───────────────────────── avaliação híbrida ───────────────────────── */

export function evaluateConnection(
  kernel: WorldKernel,
  aId: RegionId,
  bId: RegionId,
  /** Override explícito (cenários/testes); omitido → intenção registada no mundo. */
  intent?: ConnectionIntent,
): ConnectionDecision {
  const reasons: string[] = [];
  const rulesPassed: string[] = [];
  const rulesFailed: string[] = [];
  const effIntent: ConnectionIntent = intent ?? recordedPairIntent(kernel, aId, bId);

  const regA = kernel.topology.getRegion(aId);
  const regB = kernel.topology.getRegion(bId);
  if (!regA || !regB) {
    return {
      outcome: 'keep_separate',
      reasons: ['Uma das regiões não existe'],
      rulesPassed: [],
      rulesFailed: ['region_exists'],
      metrics: {
        gapMeters: NaN,
        heightDeltaMeters: NaN,
        materials: '?',
        aLocked: false,
        bLocked: false,
        intent: effIntent,
      },
      explain: 'Estruturas mantidas separadas: referência inválida.',
    };
  }

  const ringA = kernel.topology.getRegionOuterRingXZ(aId);
  const ringB = kernel.topology.getRegionOuterRingXZ(bId);
  const near = nearestBetweenRings(ringA, ringB);
  const gap = near.dist;
  const dh = Math.abs(regA.elevation.topY - regB.elevation.topY);
  const logA = kernel.getLogical(aId);
  const logB = kernel.getLogical(bId);
  // Round 4.5: material vem SEM default — vazio não finge ser sólido
  // (a regra `not_solid` abaixo decide; ver também os `?? 'grass'` que
  // escondiam a ausência de ocupação).
  const matA = logA?.material;
  const matB = logB?.material;

  const metrics: ConnectionMetrics = {
    gapMeters: Math.round(gap * 1000) / 1000,
    heightDeltaMeters: Math.round(dh * 1000) / 1000,
    materials: `${matA ?? '∅'} ↔ ${matB ?? '∅'}`,
    aLocked: regA.locked,
    bLocked: regB.locked,
    intent: effIntent,
  };

  const finish = (
    outcome: ConnectionOutcome,
    extra: Partial<ConnectionDecision> = {},
  ): ConnectionDecision => {
    const headline =
      outcome === 'auto_executed'
        ? 'EXECUTADA AUTOMATICAMENTE'
        : outcome === 'propose'
          ? 'PROPOSTA — não executada'
          : 'MANTIDAS SEPARADAS';
    return {
      outcome,
      reasons,
      rulesPassed,
      rulesFailed,
      metrics,
      explain: `${headline} · gap=${metrics.gapMeters} m · Δh=${metrics.heightDeltaMeters} m · materiais=${metrics.materials} · intenção=${effIntent}. Motivos: ${reasons.join(' | ')}`,
      ...extra,
    };
  };

  /*1 · intenção do designer (autoridade máxima) */
  if (effIntent === 'forbidden') {
    reasons.push('Designer proibiu a ligação (intenção=forbidden)');
    rulesFailed.push('designer_intent');
    return finish('keep_separate');
  }
  rulesPassed.push('designer_intent');

  /*1b · informação insuficiente → SEPARADAS (decisão Q-002 do proprietário):
     desconhecer a intenção do designer NÃO é autorização. */
  if (effIntent === 'unknown') {
    reasons.push(
      'Intenção do designer desconhecida — informação insuficiente; Q-002: estruturas mantidas separadas (desconhecer não autoriza)',
    );
    rulesFailed.push('intent_known');
    return finish('keep_separate');
  }
  rulesPassed.push('intent_known');

  /*2 · proteções */
  if (regA.locked || regB.locked) {
    reasons.push('Estrutura bloqueada (locked) — sem tocar');
    rulesFailed.push('locked');
    return finish('keep_separate');
  }
  if (regA.protectedVoid || regB.protectedVoid) {
    reasons.push('Vazio protegido envolvido');
    rulesFailed.push('protected_void');
    return finish('keep_separate');
  }
  rulesPassed.push('not_locked');

  /*2b · identidade de camada (Round 4.3.1 — a MESMA regra da montagem de
     paredes: coincidência XZ nunca é ligação entre camadas diferentes). */
  if (regA.layer !== regB.layer) {
    reasons.push(
      `Camadas diferentes (A=${regA.layer}, B=${regB.layer}) — ligação estrutural só dentro da mesma camada`,
    );
    rulesFailed.push('layer_match');
    return finish('keep_separate');
  }
  rulesPassed.push('layer_match');

  /*2c · sólidos apenas: ponte estrutural não liga a vazios (Round 4.5 —
     o material já NÃO recebe default; ausência de ocupação é decisão). */
  if (!matA || !matB) {
    reasons.push(
      'Uma das peças não tem ocupação sólida (vazio) — ligação estrutural não se aplica a vazios',
    );
    rulesFailed.push('not_solid');
    return finish('keep_separate');
  }
  rulesPassed.push('not_solid');

  /*3 · distância */
  if (gap > PROPOSE_GAP_M) {
    reasons.push(`Distância ${metrics.gapMeters} m > limite ${PROPOSE_GAP_M} m — sem informação para ligar`);
    rulesFailed.push('distance');
    return finish('keep_separate');
  }

  /*4 · diferença de altura */
  if (dh > PROPOSE_DH_M) {
    reasons.push(`Δh ${metrics.heightDeltaMeters} m > limite ${PROPOSE_DH_M} m — desnível estrutural demais`);
    rulesFailed.push('height_delta');
    return finish('keep_separate');
  }

  /*5 · compatibilidade estrutural (materiais) */
  if (!transitionAllowed(matA, matB) && !transitionAllowed(matA, pickBridgeMaterial(matA, matB))) {
    reasons.push(`Materiais incompatíveis: ${metrics.materials}`);
    rulesFailed.push('material_transition');
    return finish('keep_separate');
  }
  if (matA === 'water' || matB === 'water') {
    reasons.push('Água não recebe ligação estrutural automática');
    rulesFailed.push('water');
    return finish('keep_separate');
  }
  rulesPassed.push('material_transition');

  /*5b · geometria da ponte: VÁRIOS candidatos (Round 4.5) — o DCEL
     (autoridade) recusa os que colidirem e a avaliação tenta o seguinte;
     desistir no primeiro rejeitado era o bug que fazia `bridge_geometry`
     em formas radiais com contacto vértice-a-vértice. */
  const outlines = bridgeOutlines(ringA, ringB);
  if (outlines.length === 0) {
    reasons.push('Geometria das extremidades não permite outline de ponte');
    rulesFailed.push('bridge_geometry');
    return finish('keep_separate');
  }

  /*5c · espaço disponível INDEPENDENTE do DCEL: pegada + faixa de altura */
  const bridgeBaseY = Math.max(regA.elevation.baseY, regB.elevation.baseY);
  const bridgeTopY = Math.min(regA.elevation.topY, regB.elevation.topY);
  const freeOutlines: Vec2XZ[][] = []; // um outline = um anel de4 pontos
  let occupant: RegionId | null = null;
  for (const candidate of outlines) {
    const occ = spaceOccupant(kernel, aId, bId, candidate, bridgeBaseY, bridgeTopY);
    if (occ) {
      occupant = occ;
      continue;
    }
    freeOutlines.push(candidate);
  }
  if (freeOutlines.length === 0) {
    reasons.push(
      `Espaço ocupado por "${occupant}" na pegada+altura de TODOS os candidatos de ponte — disponibilidade não comprovada (sensor independente do DCEL)`,
    );
    rulesFailed.push('space_available');
    return finish('keep_separate');
  }
  rulesPassed.push('space_available');

  /*6 · claramente válida e baixo risco → execução automática (DCEL = veto final) */
  if (gap <= AUTO_GAP_M + AUTO_EPS_M && dh <= AUTO_DH_M + AUTO_EPS_M) {
    let executed: OperationReport | null = null;
    let lastDcelReason = '';
    for (const candidate of freeOutlines) {
      const res = kernel.createRegion({
        ring: candidate,
        material: pickBridgeMaterial(matA, matB),
        semanticFamily: 'connection',
        layer: regA.layer,
        baseY: bridgeBaseY,
        topY: bridgeTopY,
        seed: kernel.seed,
      });
      if (res.ok) {
        executed = res;
        break;
      }
      lastDcelReason = res.reason ?? 'falha';
    }
    if (executed) {
      rulesPassed.push('dcel_accepts_bridge');
      reasons.push(
        `Todas as regras satisfeitas (gap ${metrics.gapMeters}≤${AUTO_GAP_M}, Δh ${metrics.heightDeltaMeters}≤${AUTO_DH_M}, espaço livre) e o DCEL aceitou a ponte`,
      );
      return finish('auto_executed', { executedReport: executed });
    }
    // Todos os candidatos geometricamente plausíveis passaram o sensor de
    // espaço, mas o DCEL recusou todos → estruturalmente inválida.
    rulesFailed.push('dcel_rejects_bridge');
    reasons.push(
      `Pontes geometricamente possíveis, mas o DCEL recusou todos os candidatos (${lastDcelReason || 'falha'}) — estruturalmente inválida`,
    );
    return finish('keep_separate');
  }

  /*7 · plausível mas ambígua → PROPOSTA (nunca efetiva sozinha) */
  const outline = freeOutlines[0];
  const ambiguous: string[] = [];
  if (gap > AUTO_GAP_M + AUTO_EPS_M) ambiguous.push(`gap ${metrics.gapMeters} m acima do limiar automático`);
  if (dh > AUTO_DH_M + AUTO_EPS_M) ambiguous.push(`Δh ${metrics.heightDeltaMeters} m acima do limiar automático`);
  reasons.push(`Várias leituras plausíveis: ${ambiguous.join('; ')} — decisão de design pendente`);
  return finish('propose', {
    proposal: {
      kind: dh > AUTO_DH_M + AUTO_EPS_M ? 'extension' : 'bridge',
      outline,
      label: dh > AUTO_DH_M + AUTO_EPS_M ? 'Extensão adaptativa (degrau)' : 'Ponte rasa',
      aId,
      bId,
      intent: effIntent,
      worldVersion: kernel.worldVersion,
    },
  });
}

/**
 * Confirmação EXPLÍCITA do designer — a única forma de uma proposta
 * tornar-se efetiva (Q-002: proposta nunca executa sozinha).
 *
 * WB20-03 (requisito B): a proposta NÃO é autorização permanente para
 * executar geometria antiga. Na confirmação reavalia-se o estado ATUAL:
 * decisões classificadas como `propose`, regiões ainda existentes e
 * destravadas, geometria e métricas reavaliadas — só então o DCEL decide.
 */
export function confirmConnectionProposal(
  kernel: WorldKernel,
  decision: ConnectionDecision,
): OperationReport {
  const fail = (reason: string, explain: string): OperationReport => ({
    opId: 'wb20-noop',
    intent: 'confirm_connection',
    ok: false,
    reason,
    affected: [],
    preserved: kernel.topology.getAllRegions().map((r) => r.id),
    propagationStoppedAt: [],
    costMs: 0,
    explain,
  });

  if (!decision.proposal || decision.outcome !== 'propose') {
    return fail(
      'NO_PROPOSAL',
      'Sem proposta efetivamente classificada como `propose` para confirmar.',
    );
  }
  const p = decision.proposal;
  if (!kernel.topology.getRegion(p.aId) || !kernel.topology.getRegion(p.bId)) {
    return fail(
      'PROPOSAL_STALE',
      `Proposta obsoleta: uma das regiões (${p.aId}/${p.bId}) já não existe — mundo alterado desde a proposta (v${p.worldVersion}→v${kernel.worldVersion}).`,
    );
  }

  // Reavaliação do estado ATUAL (nunca confiar na geometria antiga).
  const fresh = evaluateConnection(kernel, p.aId, p.bId, p.intent);
  if (fresh.outcome !== 'propose' || !fresh.proposal) {
    return fail(
      'PROPOSAL_STALE',
      `Reavaliação atual não sustenta a proposta (outcome=${fresh.outcome}) — ${fresh.reasons.join(' | ')}`,
    );
  }
  const sameOutline =
    fresh.proposal.outline.length === p.outline.length &&
    fresh.proposal.outline.every(
      (pt, i) =>
        Math.abs(pt.x - p.outline[i].x) < 1e-9 &&
        Math.abs(pt.z - p.outline[i].z) < 1e-9,
    );
  if (!sameOutline || fresh.proposal.label !== p.label) {
    return fail(
      'PROPOSAL_STALE',
      `Geometria da proposta mudou (v${p.worldVersion}→v${kernel.worldVersion}) — reavaliar antes de confirmar.`,
    );
  }

  const matA = kernel.getLogical(p.aId)?.material ?? 'grass';
  const matB = kernel.getLogical(p.bId)?.material ?? 'stone';
  const regA = kernel.topology.getRegion(p.aId);
  const regB = kernel.topology.getRegion(p.bId);
  const res = kernel.createRegion({
    ring: fresh.proposal.outline,
    material: pickBridgeMaterial(matA, matB),
    semanticFamily: 'connection',
    layer: regA?.layer ?? 0,
    baseY: Math.max(regA?.elevation.baseY ?? 0, regB?.elevation.baseY ?? 0),
    topY: Math.min(regA?.elevation.topY ?? 1, regB?.elevation.topY ?? 1),
    seed: kernel.seed,
  });
  if (!res.ok) {
    return {
      ...res,
      intent: 'confirm_connection',
      explain: `Confirmação recusada pelo DCEL (${res.reason ?? 'falha'}) — estruturas mantidas separadas.`,
    };
  }
  // Sucesso → consome da fila: confirmada não fica a "aguardar decisão".
  kernel.consumeConnectionProposal(decision);
  return {
    ...res,
    intent: 'confirm_connection',
    explain: `Proposta "${p.label}" reavaliada e confirmada${kernel.worldVersion !== p.worldVersion ? ` (mundo mudou v${p.worldVersion}→v${kernel.worldVersion}; reavaliação sustentou a geometria)` : ''}: ${res.explain}`,
  };
}
