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
import type { MaterialId, OperationReport, Vec2XZ } from './contracts';
import type { RegionId } from '../level-builder/topology/HalfEdgeTypes';
import type { WorldKernel } from './WorldKernel';

export type ConnectionIntent = 'unknown' | 'requested' | 'forbidden';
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
const AUTO_GAP_M = 1.5;
const AUTO_DH_M = 0.3;
const PROPOSE_GAP_M = 4.0;
const PROPOSE_DH_M = 1.5;
const BRIDGE_HALF_WIDTH_M = 0.5;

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

/** Offset de um ponto para dentro de um segmento, com folga de segurança. */
function offsetAlong(
  p: Vec2XZ,
  s: Vec2XZ,
  e: Vec2XZ,
): [Vec2XZ, Vec2XZ] | null {
  const len = Math.hypot(e.x - s.x, e.z - s.z);
  if (len < 0.2) return null;
  const ux = (e.x - s.x) / len;
  const uz = (e.z - s.z) / len;
  const dp = Math.hypot(p.x - s.x, p.z - s.z);
  const dq = Math.hypot(p.x - e.x, p.z - e.z);
  const half = Math.min(BRIDGE_HALF_WIDTH_M, dp * 0.8, dq * 0.8);
  if (half < 0.05) return null;
  return [
    { x: p.x + ux * half, z: p.z + uz * half },
    { x: p.x - ux * half, z: p.z - uz * half },
  ];
}

/**
 * Outline da ponte:4 pontos EXATAMENTE sobre as arestas mais próximas dos
 * dois anéis (o DCEL divide essas arestas em vez de criar T-junction).
 */
function bridgeOutline(
  ringA: Vec2XZ[],
  ringB: Vec2XZ[],
): Vec2XZ[] | null {
  // pares de segmentos por ordem de distância; o primeiro que produzir um
  // outline válido vence (o par mais próximo pode ser um canto sem folga
  // para a largura da ponte — ex.: arestas viradas ao fundo emparelhadas
  // empatadas com as arestas que se encaram).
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

  for (const cand of candidates) {
    const [a1, a2] = cand.s1;
    const [b1, b2] = cand.s2;
    const near = nearestOnSegmentToSegment(cand.s1, cand.s2);
    const onA = projectOnSegment(near.p2, a1, a2).point; // ponto de A mais próximo de B
    const onB = projectOnSegment(near.p1, b1, b2).point;
    const pairA = offsetAlong(onA, a1, a2);
    const pairB = offsetAlong(onB, b1, b2);
    if (pairA && pairB) {
      // As direções das duas arestas podem ser opostas (anel A e anel B
      // percorridos em sentidos diferentes) → uma das ordens dá bowtie.
      // Escolher a de MAIOR área assinada: o laço auto-cancele para ~0.
      const opt1 = [pairA[0], pairA[1], pairB[1], pairB[0]];
      const opt2 = [pairA[0], pairA[1], pairB[0], pairB[1]];
      const area1 = Math.abs(ringSignedArea(opt1));
      const area2 = Math.abs(ringSignedArea(opt2));
      return area1 >= area2 ? opt1 : opt2;
    }
  }
  return null;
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
  intent: ConnectionIntent = 'unknown',
): ConnectionDecision {
  const reasons: string[] = [];
  const rulesPassed: string[] = [];
  const rulesFailed: string[] = [];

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
        intent,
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
  const matA = logA?.material ?? 'grass';
  const matB = logB?.material ?? 'stone';

  const metrics: ConnectionMetrics = {
    gapMeters: Math.round(gap * 1000) / 1000,
    heightDeltaMeters: Math.round(dh * 1000) / 1000,
    materials: `${matA} ↔ ${matB}`,
    aLocked: regA.locked,
    bLocked: regB.locked,
    intent,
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
      explain: `${headline} · gap=${metrics.gapMeters} m · Δh=${metrics.heightDeltaMeters} m · materiais=${metrics.materials} · intenção=${intent}. Motivos: ${reasons.join(' | ')}`,
      ...extra,
    };
  };

  /*1 · intenção do designer (autoridade máxima) */
  if (intent === 'forbidden') {
    reasons.push('Designer proibiu a ligação (intenção=forbidden)');
    rulesFailed.push('designer_intent');
    return finish('keep_separate');
  }
  rulesPassed.push('designer_intent');

  /*1b · informação insuficiente → SEPARADAS (decisão Q-002 do proprietário):
     desconhecer a intenção do designer NÃO é autorização. */
  if (intent === 'unknown') {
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

  /*5b · geometria da ponte (necessária ao espaço e à execução) */
  const outline = bridgeOutline(ringA, ringB);
  if (!outline) {
    reasons.push('Geometria das extremidades não permite outline de ponte');
    rulesFailed.push('bridge_geometry');
    return finish('keep_separate');
  }

  /*5c · espaço disponível INDEPENDENTE do DCEL: pegada + faixa de altura */
  const bridgeBaseY = Math.max(regA.elevation.baseY, regB.elevation.baseY);
  const bridgeTopY = Math.min(regA.elevation.topY, regB.elevation.topY);
  const occupant = spaceOccupant(kernel, aId, bId, outline, bridgeBaseY, bridgeTopY);
  if (occupant) {
    reasons.push(
      `Espaço ocupado por "${occupant}" na pegada+altura da ponte — disponibilidade não comprovada (sensor independente do DCEL)`,
    );
    rulesFailed.push('space_available');
    return finish('keep_separate');
  }
  rulesPassed.push('space_available');

  /*6 · claramente válida e baixo risco → execução automática (DCEL = veto final) */
  if (gap <= AUTO_GAP_M && dh <= AUTO_DH_M) {
    const res = kernel.createRegion({
      ring: outline,
      material: pickBridgeMaterial(matA, matB),
      semanticFamily: 'connection',
      layer: regA.layer,
      baseY: bridgeBaseY,
      topY: bridgeTopY,
      seed: kernel.seed,
    });
    if (res.ok) {
      rulesPassed.push('dcel_accepts_bridge');
      reasons.push(
        `Todas as regras satisfeitas (gap ${metrics.gapMeters}≤${AUTO_GAP_M}, Δh ${metrics.heightDeltaMeters}≤${AUTO_DH_M}, espaço livre) e o DCEL aceitou a ponte`,
      );
      return finish('auto_executed', { executedReport: res });
    }
    // O algoritmo encontrou uma solução geometricamente possível, mas o
    // DCEL recusou → estruturalmente inválida → NÃO executar.
    rulesFailed.push('dcel_rejects_bridge');
    reasons.push(`Ponte geometricamente possível, mas o DCEL recusou (${res.reason ?? 'falha'}) — estruturalmente inválida`);
    return finish('keep_separate');
  }

  /*7 · plausível mas ambígua → PROPOSTA (nunca efetiva sozinha) */
  const ambiguous: string[] = [];
  if (gap > AUTO_GAP_M) ambiguous.push(`gap ${metrics.gapMeters} m acima do limiar automático`);
  if (dh > AUTO_DH_M) ambiguous.push(`Δh ${metrics.heightDeltaMeters} m acima do limiar automático`);
  reasons.push(`Várias leituras plausíveis: ${ambiguous.join('; ')} — decisão de design pendente`);
  return finish('propose', {
    proposal: {
      kind: dh > AUTO_DH_M ? 'extension' : 'bridge',
      outline,
      label: dh > AUTO_DH_M ? 'Extensão adaptativa (degrau)' : 'Ponte rasa',
      aId,
      bId,
      intent,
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
  return {
    ...res,
    intent: 'confirm_connection',
    explain: `Proposta "${p.label}" reavaliada e confirmada${kernel.worldVersion !== p.worldVersion ? ` (mundo mudou v${p.worldVersion}→v${kernel.worldVersion}; reavaliação sustentou a geometria)` : ''}: ${res.explain}`,
  };
}
