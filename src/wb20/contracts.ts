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

/** Especificação de criação de região expressa como intenção do designer. */
export interface RegionSpec {
  ring: Vec2XZ[];
  holes?: Vec2XZ[][];
  material: MaterialId;
  layer?: number;
  baseY?: number;
  topY?: number;
  semanticFamily?: string;
  locked?: boolean;
  protectedVoid?: boolean;
  seed?: number;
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

/** Ocupação lógica: quem detém cada região (fonte de verdade topológica). */
export interface LogicalOccupancy {
  regionId: RegionId;
  layer: number;
  material: MaterialId;
  semanticFamily: string;
  locked: boolean;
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
  shapeKind: PlatformShapeKind;
  outline: Vec2XZ[];
  areaSqMeters: number;
  centroid: { x: number; z: number };
  equivalentSideMeters: number;
  vertexCount: number;
  strata: StrataLayer[];
  overhangMeters: number;
  silhouetteSeed: number;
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
  /** Probabilidade softmax (soma =1) — determinística dado score+temperatura. */
  probability: number;
  score: number;
  satisfiedRules: string[];
  violatedRules: string[];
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
  entropyBefore?: EntropyReport;
  entropyAfter?: EntropyReport;
  alternatives?: Alternative[];
  explain: string;
}
