/**
 * WB20 — ROUND 4 (PREPARAÇÃO): contratos do construtor geométrico.
 *
 * ESTE FICHEIRO NÃO CONSTRÓI MALHA — fixa o contrato que a Round 4 tem de
 * cumprir, aprovado pelo proprietário antes de qualquer geometria:
 *
 *  - `PlatformPlan` (contracts.ts) é a ÚNICA entrada — independente de
 *    Three.js/rendering;
 *  - o construtor produz DADOS (positions/indices/uvs/normais/bandas);
 *    um adaptador (fora destes contratos) converte para BufferGeometry;
 *  - colisão nasce da OCUPAÇÃO LÓGICA (footprint com furos), nunca do
 *    overhang decorativo;
 *  - água NÃO é plataforma de pedra colorida — fica fora da1.ª prova.
 *
 * Estratégia de triangulação (decisão documentada):
 *  - superfície: constrained triangulation tipo Earcut sobre
 *    (outerRing + holes) — NUNCA leque a partir do centroide (o centroide
 *    não garante interior em polígonos côncavos);
 *  - paredes: extrusão dos anéis DCEL com orientação herdada (exterior
 *    CCW, furos CW — convenção do backend);
 *  - bandas de estrato: recorte das paredes por espessuras variáveis,
 *    sem tocar na ocupação lógica;
 *  - overhang: desloca vértices APENAS na geometria VISUAL;
 *  - determinismo: mesma seed + mesmo plano → mesmos buffers byte-a-byte.
 */
import type { RegionId, Vec2XZ } from './contracts';
import type { PlatformPlan, StrataLayer } from './contracts';

/* ─────────────────────────── DADOS DE MESH ─────────────────────────── */

/** Buffers de geometria puros — sem dependência de engine/rendering. */
export interface MeshData {
  /** Posições intercaladas xyz. */
  positions: Float32Array;
  /** Índices (triângulos, wind-order consistente). */
  indices: Uint32Array;
  /** UVs intercaladas uv. */
  uvs: Float32Array;
  /** Normais intercaladas xyz (coerentes com o wind-order). */
  normals: Float32Array;
}

/** Superfície superior com furos respeitados (área = plan.areaSqMeters). */
export interface TopSurfaceData extends MeshData {
  /** Triângulos gerados — teste anti-degenerado usa este count. */
  triangleCount: number;
}

/** Paredes exteriores + interiores (furos) com orientação DCEL. */
export interface SideWallData extends MeshData {
  /** Anéis que produziram paredes (exterior + cada furo). */
  ringCount: number;
}

/** Bandas geológicas visíveis nas paredes (espessura variável). */
export interface StrataBandData extends MeshData {
  bands: StrataLayer[];
}

/** Base/underside da plataforma (silhueta rochosa). */
export interface UndersideData extends MeshData {}

/**
 * Próximo de colisão — GERADO DA OCUPAÇÃO LÓGICA: footprint original
 * (outerRing − holes), altura elevação, SEM overhang decorativo.
 */
export interface CollisionProxy {
  regionId: RegionId;
  /** Footprint lógico idêntico ao DCEL (furos preservados). */
  footprint: { outerRing: Vec2XZ[]; holes: Vec2XZ[][] };
  baseY: number;
  topY: number;
  /** Colisão NUNCA excede o footprint lógico. */
  overhangMeters: 0;
}

/* ────────────────────────── CONSTRUTOR ─────────────────────────── */

/**
 * Contrato do construtor (Round 4): `build(plan)` → geometria completa.
 * Implementação futura delega em sub-construtores com responsabilidade
 * única — a estrutura é parte do contrato aprovado.
 */
export interface PlatformMeshBuilder {
  build(plan: PlatformPlan): PlatformMeshResult;
}

export interface PlatformMeshResult {
  regionId: RegionId;
  top: TopSurfaceData;
  sides: SideWallData;
  strata: StrataBandData;
  underside: UndersideData;
  collision: CollisionProxy;
  /** Proveniência determinística para provas de repetição. */
  provenance: { silhouetteSeed: number; planHash: string };
}

/* ───────────── SEMÂNTICA VERTICAL (Round 3.2 — decisão documentada) ─────────────
 * DUAS GRANDEZAS INDEPENDENTES (não fundir — proposta aceite pelo dono):
 *
 * 1. EXTENSÃO LÓGICA DE COLISÃO = `elevation { baseY, topY }` — a caixa de
 *    colisão ocupa exatamente `[baseY, topY] × footprint` (com furos). É o
 *    que o jogador encosta/pisa; nasce só de `CollisionSource`.
 *
 * 2. PROFUNDIDADE VISUAL DOS ESTRATOS = `Σ strata[].thicknessMeters`
 *    (grass 4.0, dirt 3.6, sand 3.6, stone 3.0) — desce a partir de `topY`
 *    como DESENHO das bandas nas paredes. Pode exceder `topY − baseY`
 *    (ex.: pedra 3.0 vs pilha padrão `baseY=0, topY=1`): as bandas abaixo
 *    de `baseY` são APENAS VISUAIS (vértices sem colisão — underside
 *    decorativo). Uma ilha pode ter base rochosa visualmente profunda sem
 *    criar colisão artificial; lógica/grade/ocupação ficam intactas.
 *
 * REGRA DE OURO: colisão nasce apenas de `CollisionSource` (footprint +
 * elevação). Overhang, estratos e underside NUNCA entram na colisão.
 */

/** Sub-construtores (responsabilidades fixadas antes da implementação). */
export interface TopSurfaceBuilder {
  build(plan: PlatformPlan): TopSurfaceData;
}
export interface SideWallBuilder {
  build(plan: PlatformPlan): SideWallData;
}
export interface StrataBandBuilder {
  build(plan: PlatformPlan, walls: SideWallData): StrataBandData;
}
export interface UndersideBuilder {
  build(plan: PlatformPlan): UndersideData;
}

/**
 * ENTRADA DA COLISÃO (Round 3.2): só o que representa a ocupação lógica.
 * `Pick` do plano — o construtor de colisão NÃO RECEBE `overhangMeters`,
 * `strata`, `material`, `centroid` nem mais nada que possa expandir a
 * colisão para além do footprint. O tipo impõe a separação que o
 * comentário sozinho não garantia.
 */
export type CollisionSource = Pick<
  PlatformPlan,
  'regionId' | 'layer' | 'elevation' | 'outerRing' | 'holes'
>;

export interface CollisionProxyBuilder {
  /** Nunca recebe overhang — nasce do footprint lógico. */
  buildFromOccupancy(source: CollisionSource): CollisionProxy;
}

/* ─────────────────── CRITÉRIOS DE APROVAÇÃO (Round 4) ───────────────────
 * | Teste     | Prova obrigatória                                        |
 * | área      | Σ triângulos == plan.areaSqMeters (exterior − furos)     |
 * | triângulos| nenhum degenerado (área > ε)                             |
 * | furos     | Σ área(triângulos ∩ furos) = 0 (ε) — a ÁREA TODA do     |
 *             | furo tem de ficar livre (centro livre é insuficiente);   |
 *             | soma dos triângulos = área LÍQUIDA                       |
 * | normais   | wind-order consistente (mesmo sentido em toda a malha)   |
 * | silhueta  | determinística e sem auto-interseção                     |
 * | colisão   | footprint == DCEL; overhang não aumenta colisão         |
 * | repetição | mesma seed → buffers idênticos                           |
 * | visual    | capturas reais de triângulo/quadrilátero/pentágono/      |
 *             | côncavo/furo na aplicação                                */
