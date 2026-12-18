/**
 * WB20 — Co-autoria: regras + probabilidades + entropia explicável.
 *
 * Princípios (MANDATO WB2.0 §3):
 *  - WFC-esque selection NÃO é sorte puro: candidatos são pontuados por
 *    regras explícitas, penalização de repetição e contexto espacial.
 *  - Softmax com temperatura e seed → probabilidades reproduzíveis.
 *  - Entropia de Shannon reportada JUNTO, mas separada, de coerência
 *    estrutural, risco de repetição e diversidade (§14 do mandato:
 *    "a entropia não deve ser confundida com naturalidade").
 *  - Regras do designer > preferências probabilísticas: se nenhuma
 *    alternativa satisfaz as regras, o sistema REPORTA o conflito em
 *    vez de inventar solução destrutiva.
 */
import type {
  Alternative,
  EntropyReport,
  MaterialId,
  Rule,
  RuleContext,
} from './contracts';

/* ───────────────────────── RNG determinística ───────────────────────── */

/** mulberry32 — reprodutível por seed (§3.3 do mandato). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ───────────────────────── Regras embutidas ───────────────────────── */

/** Pares de materiais que fazem transição natural na fronteira. */
const ALLOWED_TRANSITIONS: ReadonlyArray<readonly [MaterialId, MaterialId]> = [
  ['grass', 'dirt'],
  ['grass', 'stone'],
  ['grass', 'sand'],
  ['dirt', 'stone'],
  ['dirt', 'sand'],
  ['sand', 'stone'],
  ['water', 'sand'],
];

export function transitionAllowed(a: MaterialId, b: MaterialId): boolean {
  if (a === b) return true; // mesmo material é sempre compatível
  return ALLOWED_TRANSITIONS.some(
    ([x, y]) => (x === a && y === b) || (x === b && y === a),
  );
}

/** Regra: transições de material coerentes nas fronteiras. */
export const materialTransitionRule: Rule = {
  id: 'material_transition',
  kind: 'hard', // restrição obrigatória: composição do mundo, não gosto
  description: 'Materiais vizinhos devem ter transição natural (ex.: água só com areia)',
  evaluate(ctx: RuleContext): { satisfied: boolean; weight: number; note?: string } {
    // Contexto de vazio NÃO desativa a regra (WB20-03 #3): um vazio junto
    // de materiais incompatíveis continua a ter de os respeitar — preenchido
    // ou não, a fronteira tem de ser coerente.
    if (!ctx.candidateMaterial) {
      return { satisfied: true, weight: 1 };
    }
    const bad = ctx.neighborMaterials.filter(
      (m) => !transitionAllowed(ctx.candidateMaterial as MaterialId, m),
    );
    return bad.length === 0
      ? { satisfied: true, weight: 3, note: 'transições compatíveis' }
      : {
          satisfied: false,
          weight: 3,
          note: `transição inválida com: ${[...new Set(bad)].join(', ')}`,
        };
  },
};

/** Regra: evitar repetição artificial do mesmo material na vizinhança. */
export const avoidRepetitionRule: Rule = {
  id: 'avoid_repetition',
  kind: 'soft', // preferência estética (visível na entropia, não bloqueia)
  description: 'O candidato não deve repetir o material já dominante na vizinhança',
  evaluate(ctx: RuleContext): { satisfied: boolean; weight: number; note?: string } {
    if (!ctx.candidateMaterial || ctx.neighborMaterials.length === 0) {
      return { satisfied: true, weight: 2 };
    }
    const count = ctx.neighborMaterials.filter(
      (m) => m === ctx.candidateMaterial,
    ).length;
    const ratio = count / ctx.neighborMaterials.length;
    if (ratio < 0.5) return { satisfied: true, weight: 2 };
    return {
      satisfied: false,
      weight: 2,
      note: `repetição ${(ratio * 100).toFixed(0)}% na vizinhança`,
    };
  },
};

/** Regra: vazio protegido / remoção intencional permanece aberto. */
export const protectedVoidRule: Rule = {
  id: 'protected_void_stays_open',
  kind: 'hard', // restrição obrigatória: intenção do designer é intocável
  description: 'Vazio intencional não é preenchido automaticamente',
  evaluate(ctx: RuleContext): { satisfied: boolean; weight: number; note?: string } {
    if (!ctx.voidContext) return { satisfied: true, weight: 1 };
    // WB20-03 (auditoria A): em contexto de vazio PROTEGIDO, só a alternativa
    // "manter aberto" (sem material) é recompensada. Candidatos com material
    // são VIOLADOS — preenchimento indevido não pode ser premiado pela mesma
    // regra que protege o vazio.
    if (ctx.candidateMaterial) {
      return {
        satisfied: false,
        weight: 4,
        note: 'vazio protegido: preenchimento não autorizado',
      };
    }
    return { satisfied: true, weight: 4, note: 'vazio preservado como decisão' };
  },
};

export const DEFAULT_RULES: Rule[] = [
  materialTransitionRule,
  avoidRepetitionRule,
  protectedVoidRule,
];

/* ───────────────────────── Proposta de alternativas ───────────────────────── */

export interface CoAuthorInput {
  candidates: { id: string; label: string; material?: MaterialId }[];
  context: RuleContext;
  rules?: Rule[];
  temperature: number;
  seed: number;
}

export interface CoAuthorResult {
  alternatives: readonly Alternative[];
  entropy: EntropyReport;
  /** false → nenhuma alternativa satisfez todas as regras de peso alto. */
  coherent: boolean;
  explain: string;
}

interface Scored {
  alt: Alternative;
  rawScore: number;
  material?: MaterialId;
  _coherence: number;
}

/** softmax(x/τ) determinístico. */
function softmax(scores: number[], temperature: number): number[] {
  const tau = Math.max(0.05, temperature);
  const scaled = scores.map((s) => s / tau);
  const max = Math.max(...scaled);
  const exps = scaled.map((s) => Math.exp(s - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

/**
 * Round 3 — "restrições obrigatórias primeiro; probabilidades depois":
 *  1. candidatos que violam regras `hard` ficam `eligible:false`,
 *     `hardViolations` preenchidas e `probability:0` — visíveis no
 *     relatório, NUNCA selecionáveis;
 *  2. softmax corre só entre os elegíveis;
 *  3. `coherent` = existe pelo menos um candidato elegível.
 */
export function proposeAlternatives(input: CoAuthorInput): CoAuthorResult {
  const rules = input.rules ?? DEFAULT_RULES;
  const { candidates, context } = input;

  // Round 3.1 (linha de auditoria2): lista vazia é uma resposta EXPLÍCITA,
  // nunca uma exceção num caminho público (`scored[0]` não existe).
  if (candidates.length === 0) {
    return {
      alternatives: [],
      entropy: {
        shannonUncertainty: 0,
        structuralCoherence: 0,
        repetitionRisk: 0,
        candidateDiversity: 0,
        note: 'shannonUncertainty, structuralCoherence, repetitionRisk e candidateDiversity são grandezas distintas — não fundir',
      },
      coherent: false,
      explain: 'NO_CANDIDATES: lista de candidatos vazia — nada para avaliar, nada alterado.',
    };
  }

  const scored: Scored[] = candidates.map((c) => {
    const ctx: RuleContext = { ...context, candidateMaterial: c.material };
    const satisfied: string[] = [];
    const violated: string[] = [];
    const hardViolations: string[] = [];
    let score = 0;
    let softScore = 0;
    let weightTotal = 0;
    let weightSatisfied = 0;
    for (const rule of rules) {
      const verdict = rule.evaluate(ctx);
      weightTotal += verdict.weight;
      if (verdict.satisfied) {
        score += verdict.weight;
        weightSatisfied += verdict.weight;
        if (rule.kind === 'soft') softScore += verdict.weight;
        satisfied.push(rule.id);
      } else {
        score -= verdict.weight * 1.5; // violação custa mais do que satisfazer
        if (rule.kind === 'soft') softScore -= verdict.weight * 1.5;
        violated.push(rule.id);
        if (rule.kind === 'hard') hardViolations.push(rule.id);
      }
    }
    const eligible = hardViolations.length === 0;
    return {
      alt: {
        id: c.id,
        label: c.label,
        probability: 0,
        score,
        hardViolations,
        eligible,
        softScore,
        satisfiedRules: satisfied,
        violatedRules: violated,
      },
      rawScore: score,
      material: c.material,
      _coherence: weightTotal > 0 ? weightSatisfied / weightTotal : 1,
    };
  });

  // Elegíveis primeiro (por score desc, desempate por id) — depois os
  // eliminados pelas obrigações (continuam visíveis, para explicar).
  scored.sort(
    (a, b) =>
      Number(b.alt.eligible) - Number(a.alt.eligible) ||
      b.rawScore - a.rawScore ||
      a.alt.id.localeCompare(b.alt.id),
  );

  // Probabilidade = softmax APENAS entre elegíveis; eliminados ficam a 0.
  const eligibleScores = scored.filter((s) => s.alt.eligible).map((s) => s.rawScore);
  const eligibleProbs =
    eligibleScores.length > 0 ? softmax(eligibleScores, input.temperature) : [];
  let e = 0;
  scored.forEach((s) => {
    s.alt.probability = s.alt.eligible ? eligibleProbs[e++] : 0;
  });

  const best = scored[0];
  const bestCoherence = best._coherence;

  // Entropia de Shannon normalizada (sobre probabilidades de SELEÇÃO)
  const n = candidates.length;
  const shannon =
    n > 1
      ? -scored.reduce((acc, s) => {
          const p = s.alt.probability;
          return p > 0 ? acc + p * Math.log(p) : acc;
        }, 0) / Math.log(n)
      : 0;

  // Risco de repetição do melhor candidato na vizinhança
  let repetitionRisk = 0;
  if (best?.material && context.neighborMaterials.length > 0) {
    repetitionRisk =
      context.neighborMaterials.filter((m) => m === best.material).length /
      context.neighborMaterials.length;
  }

  // Diversidade do conjunto de candidatos (métrica de naturalidade, à parte)
  const materials = candidates.map((c) => c.material).filter(Boolean) as MaterialId[];
  const diversity =
    materials.length > 0
      ? new Set(materials).size / materials.length
      : n > 0
        ? 1
        : 0;

  const entropy: EntropyReport = {
    shannonUncertainty: round4(shannon),
    structuralCoherence: round4(bestCoherence),
    repetitionRisk: round4(repetitionRisk),
    candidateDiversity: round4(diversity),
    note: 'shannonUncertainty, structuralCoherence, repetitionRisk e candidateDiversity são grandezas distintas — não fundir',
  };

  const eligibleCount = scored.filter((s) => s.alt.eligible).length;
  const eliminated = candidates.length - eligibleCount;
  const coherent = eligibleCount > 0;
  const explain = coherent
    ? `${candidates.length} alternativas avaliadas${eliminated > 0 ? ` (${eliminated} eliminada(s) por restrições obrigatórias)` : ''}; melhor = "${best.alt.label}" (p=${best.alt.probability.toFixed(3)}, regras: ${best.alt.satisfiedRules.join('+') || 'nenhuma'}); Shannon=${entropy.shannonUncertainty}, coerência=${entropy.structuralCoherence}, repetição=${entropy.repetitionRisk}, diversidade=${entropy.candidateDiversity}`
    : `CONFLITO: restrições obrigatórias eliminaram todos os candidatos — "${best.alt.label}" viola ${best.alt.hardViolations.join(', ')}. Sistema reporta em vez de inventar solução destrutiva.`;

  return {
    alternatives: scored.map((s) => s.alt),
    entropy,
    coherent,
    explain,
  };
}

/**
 * Seleção aleatória controlada por seed entre candidatos ELEGÍVEIS,
 * proporcional às probabilidades (reproduzível). Candidatos que violam
 * restrições obrigatórias nunca são retornados — se nenhum for elegível,
 * a seleção é um erro explícito (nunca uma escolha silenciosa).
 */
export function selectAlternative(
  alternatives: readonly Alternative[],
  seed: number,
): Alternative {
  const eligible = alternatives.filter((a) => a.eligible);
  if (eligible.length === 0) {
    throw new Error('WB20: nenhuma alternativa elegível para seleção');
  }
  const rng = mulberry32(seed);
  const r = rng();
  let acc = 0;
  for (const alt of eligible) {
    acc += alt.probability;
    if (r <= acc) return alt;
  }
  return eligible[eligible.length - 1];
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}
