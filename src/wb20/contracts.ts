/**
 * WB20 — Contratos da nova geração do World Builder (Solve-Me).
 *
 * Princípios (MANDATO WB2.0):
 *  - Sistema nasce INTEGRADO: estes contratos são a única fronteira entre
 *    topologia, composição, co-autoria, geometria visual e colisão.
 *  - Três camadas separadas: ocupação lógica ≠ geometria visual ≠ colisão.
 *  - Proximidade NUNCA é ligação: relação é sempre classificada.
 *  - Toda operação devolve um relatório explicável (sensores §8.3).
 *  - Entropia ≠ naturalidade: `EntropyReport` mantém grandezas distintas.
 *
 * IMPORTANTE: este módulo importa APENAS do backend topológico novo
 * (`level-builder/topology/` — linha Half-Edge autorizada). Nenhum componente
 * do sistema antigo (Grid3D, occupancy, editor, catálogo) é importado aqui.
 */
import type {
  BoundaryNeighborRelation,
  HalfEdgeId,
  RegionId,
  VertexId,
} from '../level-builder/topology/HalfEdgeTypes';
import type { Vec2XZ } from '../level-builder/topology/SpatialTolerance';

export type { RegionId, HalfEdgeId, VertexId, Vec2XZ };
export type { BoundaryNeighborRelation };

/** Materiais de superfície do primeiro conjunto (família plataforma + terreno). */
export type MaterialId = 'grass' | 'dirt' | 'sand' | 'stone' | 'water';

/* ────────────────────────────── INTENÇÃO ────────────────────────────── */

/**
 * Ocupação de uma região (Round 3): distingue SUPERFÍCIE SÓLIDA de VAZIO
 * reconhecido — uma região vazia NUNCA é obrigada a carregar um material
 * fictício. `fillPolicy` é a regra verificável que substitui a vaga
 * "protectedVoid" como etiqueta.
 */
export type RegionOccupancy =
  | { kind: 'solid'; material: MaterialId }
  | {
      kind: 'void';
      /** Porque é que o vazio existe. */
      intent: 'intentional' | 'reserved' | 'unresolved';
      /** O que se pode fazer com o vazio. */
      fillPolicy: 'forbidden' | 'proposal-only' | 'allowed';
    };

/**
 * Autoridade sobre uma região: quem decidiu e o que o sistema pode mudar.
 * `locked` = intocável; `autoAdapt` = aceita adaptação em cascata;
 * `owner` = procedência da decisão.
 */
export interface RegionAuthority {
  locked: boolean;
  autoAdapt: boolean;
  owner: 'designer' | 'generator';
}

/**
 * Especificação de criação de região expressa como intenção do designer.
 * Migração segura (Round 3): sólidos continuam a passar `material`
 * (opcional aqui, obrigatório por validação); vazios passam `occupancy`
 * {kind:'void'} (ou `protectedVoid:true` → vazio intencional proibido).
 * `material` + vazio no mesmo spec = erro de spec, nunca material fictício.
 */
/**
 * Intenção de ligação do DESIGNER com peças próximas (Q-002 · Round 4.5).
 * `unknown` = informação insuficiente → mantidas separadas (desconhecer
 * nunca autoriza); `requested` = o designer quer ligação quando as regras
 * permitirem; `forbidden` = proibido — vence qualquer métrica favorável.
 */
export type ConnectionIntent = 'unknown' | 'requested' | 'forbidden';

export interface RegionSpec {
  ring: Vec2XZ[];
  holes?: Vec2XZ[][];
  /** Sólidos. Obrigatório quando `occupancy` não é especificado. */
  material?: MaterialId;
  /** Forma explícita da ocupação (sólido ou vazio com política de preenchimento). */
  occupancy?: RegionOccupancy;
  layer?: number;
  baseY?: number;
  topY?: number;
  semanticFamily?: string;
  locked?: boolean;
  protectedVoid?: boolean;
  seed?: number;
  /**
   * Round 4.5 — decisão explícita do designer sobre ligações a peças
   * próximas; registada no mundo para sobreviver a operações. Default
   * `unknown` (Q-002: proximidade sozinha nunca autoriza ligação).
   */
  connectionIntent?: ConnectionIntent;
}

/** Seleção de face / aresta / vértice (objetos selecionáveis da nova arquitetura). */
export interface Selection {
  regionId: RegionId;
  target:
    | { kind: 'face'; face: 'top' | 'side' }
    | { kind: 'edge'; edgeId: HalfEdgeId }
    | { kind: 'vertex'; vertexId: VertexId };
}

/* ─────────────────────── RELAÇÕES ESPACIAIS ─────────────────────── */

/**
 * Relações de uma região com as vizinhas — as três categorias são disjointas:
 * `edgeShared` e `vertexOnly` são ligações topológicas; `nearbyDisconnected`
 * é apenas proximidade e NÃO autoriza ligação automática.
 */
export interface RegionRelations {
  regionId: RegionId;
  edgeShared: RegionId[];
  vertexOnly: RegionId[];
  nearbyDisconnected: { regionId: RegionId; distanceMeters: number }[];
}

/* ─────────────────── TRÊS CAMADAS (lógico/visual/colisão) ─────────────────── */

/**
 * Ocupação lógica: quem detém cada região (fonte de verdade topológica).
 * Round 3: `occupancy` é a fonte de verdade (sólido vs vazio);
 * `material` fica opcional e só existe para sólidos (nunca fictício);
 * `authority` torna verificável o que antes eram etiquetas vagas.
 * `locked`/`protectedVoid` mantêm-se como espelhos de leitura (compat).
 */
export interface LogicalOccupancy {
  regionId: RegionId;
  layer: number;
  /** Presente APENAS para ocupação sólida. */
  material?: MaterialId;
  occupancy: RegionOccupancy;
  authority: RegionAuthority;
  semanticFamily: string;
  /** Espelho de leitura: `authority.locked`. */
  locked: boolean;
  /** Espelho de leitura: vazio com fillPolicy 'forbidden'. */
  protectedVoid: boolean;
}

/** Camada de estrato geológico de uma plataforma (material, espessura). */
export interface StrataLayer {
  material: MaterialId;
  thicknessMeters: number;
}

/**
 * Geometria VISUAL — pode ultrapassar a fronteira lógica (`overhangMeters`)
 * sem reivindicar a região vizinha (a relação topológica não muda).
 */
export interface VisualGeometry {
  regionId: RegionId;
  overhangMeters: number;
  strata: StrataLayer[];
  silhouetteSeed: number;
}

/** Colisão — gerada de forma independente da extensão decorativa. */
export interface CollisionShape {
  regionId: RegionId;
  walkableTop: boolean;
  baseY: number;
  topY: number;
  clearanceMeters: number;
}

/* ─────────────────────── PLATAFORMA (Frente B) ─────────────────────── */

export type PlatformShapeKind = 'triangle' | 'quad' | 'polygon';

/**
 * Plano de adaptação de uma plataforma voadora a uma região.
 * É PLANO de dados (adaptativo): a mesma região gera sempre o mesmo plano;
 * regiões diferentes geram planos diferentes (variação de silhueta/dimensão).
 */
export interface PlatformPlan {
  regionId: RegionId;
  /** Camada DCEL da região. */
  layer: number;
  /** Elevação completa — dados suficientes para construção independente. */
  elevation: { baseY: number; topY: number };
  /**
   * Material da OCUPAÇÃO LÓGICA ATUAL — passado EXPLICITAMENTE pelo
   * `WorldKernel.planPlatform` (Round 3.2): nunca deriva de
   * `semanticFamily`, que pode ficar desatualizado após
   * `assignMaterial`/confirmação de proposta.
   */
  material: MaterialId;
  shapeKind: PlatformShapeKind;
  /** Alias legado de `outerRing`. */
  outline: Vec2XZ[];
  /** Contorno exterior (fonte da superfície e das paredes exteriores). */
  outerRing: Vec2XZ[];
  /** Furos (contornos interiores) — a malha NÃO os preenche. */
  holes: Vec2XZ[][];
  /** Área LÍQUIDA: exterior − furos (Round 4: área da superfície real). */
  areaSqMeters: number;
  /**
   * Centroide do contorno exterior — APENAS referência: NÃO garante ponto
   * dentro de polígonos cônccavos (usar point-in-polygon/earcut na malha).
   */
  centroid: { x: number; z: number };
  equivalentSideMeters: number;
  vertexCount: number;
  strata: StrataLayer[];
  overhangMeters: number;
  silhouetteSeed: number;
}

/* ─────────────── PROPOSTAS DE PREENCHIMENTO (Round 3.1) ─────────────── */

/**
 * Proposta de preenchimento produzida por `proposeFill` — guarda o
 * CONTEXTO em que foi criada; a confirmação reavalia o estado atual
 * (mesma filosofia de `confirmConnectionProposal`).
 *
 * CICLO DE VIDA (Round 3.2): snapshot INDEPENDENTE e imutável — os
 * candidatos são copiados e congelados no momento da proposta (adulteração
 * externa do array original não afeta o guardado); a ocupação inicial do
 * alvo fica registada para verificação na confirmação; após confirmação
 * bem-sucedida a proposta é CONSUMIDA (reutilizar o id →
 * `PROPOSAL_ALREADY_CONSUMED`).
 */
export interface FillProposal {
  id: string;
  regionId: RegionId;
  /** Versão do mundo quando a proposta foi produzida (diagnóstico). */
  worldVersion: number;
  /** Snapshot congelado das alternativas apresentadas ao designer. */
  alternatives: readonly Alternative[];
}

/** Confirmação explícita de uma proposta escolhida pelo designer. */
export interface FillConfirmation {
  proposalId: string;
  alternativeId: string;
}

/* ─────────────────────── CO-AUTORIA: REGRAS ─────────────────────── */

export interface RuleContext {
  candidateMaterial?: MaterialId;
  /** Materiais das regiões que fazem fronteira (edge_shared) com o alvo. */
  neighborMaterials: MaterialId[];
  /** Materiais de todos os candidatos em disputa (para diversidade/repetição). */
  allCandidateMaterials: MaterialId[];
  /** true quando o contexto é um vazio/remoção intencional. */
  voidContext?: boolean;
}

export interface RuleVerdict {
  satisfied: boolean;
  weight: number;
  note?: string;
}

export interface Rule {
  id: string;
  description: string;
  /**
   * Round 3 — "restrições obrigatórias primeiro; probabilidades depois":
   * `hard` = restrição obrigatória (candidato que viola fica INELIGÍVEL e
   * nunca é selecionado); `soft` = preferência estética pontuada no score.
   */
  kind: 'hard' | 'soft';
  evaluate(ctx: RuleContext): RuleVerdict;
}

/* ───────────────── ENTROPIA (distinta de naturalidade) ───────────────── */

/**
 * O proprietário fixou: "a entropia não deve ser confundida com naturalidade".
 * Estas grandezas são reportadas SEPARADAMENTE e nunca colapsadas num só número.
 */
export interface EntropyReport {
  /** Incerteza das alternativas: entropia de Shannon normalizada (0..1). */
  shannonUncertainty: number;
  /** Coerência estrutural: fração ponderada de regras satisfeitas do melhor candidato (0..1). */
  structuralCoherence: number;
  /** Risco de repetição artificial do melhor candidato na vizinhança (0..1). */
  repetitionRisk: number;
  /** Diversidade do conjunto de candidatos (0..1) — métrica de naturalidade, separada. */
  candidateDiversity: number;
  readonly note: 'shannonUncertainty, structuralCoherence, repetitionRisk e candidateDiversity são grandezas distintas — não fundir';
}

export interface Alternative {
  id: string;
  label: string;
  /**
   * Probabilidade de SELEÇÃO (Round 3): softmax APENAS entre elegíveis;
   * candidatos que violam restrições obrigatórias ficam a 0 — visíveis
   * no relatório, jamais escolhidos.
   */
  probability: number;
  score: number;
  /** Round 3: violações de restrições OBRIGATÓRIAS (hard). */
  hardViolations: readonly string[];
  /** false → viola pelo menos uma restrição obrigatória (nunca selecionável). */
  eligible: boolean;
  /** Score só das preferências (soft) — distinto do score total. */
  softScore: number;
  satisfiedRules: readonly string[];
  violatedRules: readonly string[];
}

/* ─────────────────────── RELATÓRIO DE OPERAÇÃO ─────────────────────── */

/**
 * Sensor universal (§8.3): toda operação consegue explicar-se com dados
 * observáveis — afetados, preservados, onde parou a propagação, custo,
 * entropia e alternativas consideradas.
 */
export interface OperationReport {
  opId: string;
  intent: string;
  ok: boolean;
  reason?: string;
  affected: RegionId[];
  preserved: RegionId[];
  /** Regiões avaliadas onde a propagação parou (consequências justificaram parar). */
  propagationStoppedAt: RegionId[];
  /**
   * WB20-03: regiões cuja composição foi EFETIVAMENTE adaptada em cascata
   * (distinto de apenas "afetada" — marcação sem mudança de estado).
   */
  adapted?: RegionId[];
  costMs: number;
  /**
   * Proveniência (Round 3 — fluxo transacional): versão do mundo antes e
   * depois da confirmação. Operações recusadas/no-op não publicam
   * proveniência (não houve mutação).
   */
  provenance?: { before: number; after: number };
  entropyBefore?: EntropyReport;
  entropyAfter?: EntropyReport;
  alternatives?: readonly Alternative[];
  /**
   * Round 4.5 — comportamento predefinido: após criar uma região, o
   * sistema TENTA resolver ligações com peças próximas (Q-002). Resumo
   * da adaptação: pares avaliados, ligados automaticamente, propostas
   * pendentes (não executadas) e mantidas separadas com a regra que
   * decidiu. Nunca altera `affected`/`preserved` da criação em si.
   */
  adaptation?: AdaptationSummary;
  explain: string;
}

/** Resumo da adaptação automática de proximidade (Round 4.5). */
export interface AdaptationSummary {
  evaluated: number;
  /** Pares ligados automaticamente (pontes criadas — ids das regiões). */
  executedPairs: Array<{ aId: RegionId; bId: RegionId; bridgeIds: RegionId[] }>;
  /** Propostas pendentes para decisão do designer (NÃO executadas). */
  proposed: Array<{ aId: RegionId; bId: RegionId; label: string }>;
  /** Mantidas separadas + regra responsável (transparência total). */
  keptSeparate: Array<{ aId: RegionId; bId: RegionId; rule: string }>;
}
