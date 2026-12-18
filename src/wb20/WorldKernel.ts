/**
 * WB20 — Kernel integrado da nova geração do World Builder.
 *
 * Nascido INTEGRADO (mandato §2): este kernel é a fronteira única entre
 *  (A) topologia DCEL           → backend `level-builder/topology/` (linha autorizada)
 *  (B) ocupação lógica          → materiais + metadados por região
 *  (C) geometria visual         → estratos/overhang/silhueta (pode exceder limites)
 *  (D) colisão                  → gerada de forma independente
 *  (E) co-autoria               → regras + probabilidades + entropia explicável
 *  (F) sensores                 → OperationReport em TODA operação
 *
 * NÃO importa nenhum componente do sistema antigo (Grid3D, occupancy,
 * editor, catálogo). Consultar o antigo para aprender é permitido;
 * transportar implementação exige autorização do proprietário.
 */
import { HalfEdgeTopology } from '../level-builder/topology/HalfEdgeTopology';
import type {
  CreateRegionInput,
  RegionId,
} from '../level-builder/topology/HalfEdgeTypes';
import type { TopologyValidationReport } from '../level-builder/topology/HalfEdgeTypes';
import {
  proposeAlternatives as coAuthorPropose,
  DEFAULT_RULES,
  transitionAllowed,
  type CoAuthorInput,
  type CoAuthorResult,
} from './coAuthor';
import { planPlatform, strataForMaterial, type PlanPlatformFailure } from './platformPlan';
// Round 4.5: o kernel é quem DISPARA a adaptação de proximidade —
// connection.ts importa apenas TIPOS deste ficheiro (sem ciclo runtime).
import {
  evaluateConnection,
  PROPOSE_GAP_M,
  type ConnectionDecision,
} from './connection';
// Round 4.6: estruturas maiores — módulo puro de leitura (sem ciclo).
import { buildStructureReport, type StructureReport } from './structure';

/** Materiais sólidos admitidos em adaptação automática (água = edição explícita). */
const ADAPT_CANDIDATES: MaterialId[] = ['grass', 'dirt', 'sand', 'stone'];
import type {
  AdaptationSummary,
  Alternative,
  CollisionShape,
  ConnectionIntent,
  EntropyReport,
  FillConfirmation,
  FillProposal,
  LogicalOccupancy,
  MaterialId,
  OperationReport,
  PlatformPlan,
  RegionAuthority,
  RegionOccupancy,
  RegionRelations,
  RegionSpec,
  Selection,
  VisualGeometry,
} from './contracts';

/* ─────────────── Round 4.5 — adaptação de proximidade ─────────────── */

/** Par ligado automaticamente durante a adaptação (ponte criada). */
export interface AdaptationExecuted {
  aId: RegionId;
  bId: RegionId;
  bridgeIds: RegionId[];
  report: OperationReport;
}

/** Par mantido separado + a regra que decidiu (transparência total). */
export interface AdaptationKeptSeparate {
  aId: RegionId;
  bId: RegionId;
  rule: string;
  reason: string;
}

/**
 * Resultado de `adaptNearbyConnections`: o sistema TENTOU resolver cada
 * par próximo — executou o que as regras permitiram, guardou propostas
 * para o designer e explicou cada separação. Nunca muta sem regra.
 */
export interface AdaptationReport {
  evaluated: number;
  executed: AdaptationExecuted[];
  proposed: ConnectionDecision[];
  keptSeparate: AdaptationKeptSeparate[];
}

function toAdaptationSummary(r: AdaptationReport): AdaptationSummary {
  return {
    evaluated: r.evaluated,
    executedPairs: r.executed.map((e) => ({
      aId: e.aId,
      bId: e.bId,
      bridgeIds: e.bridgeIds,
    })),
    proposed: r.proposed.map((d) => ({
      aId: d.proposal?.aId ?? '?',
      bId: d.proposal?.bId ?? '?',
      label: d.proposal?.label ?? 'proposta',
    })),
    keptSeparate: r.keptSeparate.map((k) => ({
      aId: k.aId,
      bId: k.bId,
      rule: k.rule,
    })),
  };
}

/** Entropia vazia para respostas NOT_FOUND (grandezas presentes, tudo a zero). */
const EMPTY_ENTROPY: EntropyReport = {
  shannonUncertainty: 0,
  structuralCoherence: 0,
  repetitionRisk: 0,
  candidateDiversity: 0,
  note: 'shannonUncertainty, structuralCoherence, repetitionRisk e candidateDiversity são grandezas distintas — não fundir',
};

type ResolvedOccupancy =
  | { ok: true; occupancy: RegionOccupancy; protectedVoid: boolean }
  | { ok: false; explain: string };

/**
 * Round 3.2.1 — cópia INDEPENDENTE e CONGELADA em profundidade de uma
 * alternativa: `Object.freeze({ ...a })` congelava só o objeto exterior;
 * os três arrays internos (hardViolations/satisfiedRules/violatedRules)
 * ficavam partilhados e mutáveis — brecha fechada aqui.
 */
function freezeAlternativeDeep(a: Alternative): Alternative {
  return Object.freeze({
    ...a,
    hardViolations: Object.freeze([...a.hardViolations]),
    satisfiedRules: Object.freeze([...a.satisfiedRules]),
    violatedRules: Object.freeze([...a.violatedRules]),
  });
}

/** Round 3.2 — igualdade estrutural de ocupações (verificação de proposta). */
function sameOccupancy(a: RegionOccupancy, b: RegionOccupancy): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'solid' && b.kind === 'solid') return a.material === b.material;
  if (a.kind === 'void' && b.kind === 'void') {
    return a.intent === b.intent && a.fillPolicy === b.fillPolicy;
  }
  return false;
}

/**
 * Round 3 — resolve a ocupação do spec ANTES de criar: sólido com
 * material; vazio com política de preenchimento; ambições (material +
 * vazio, ou vazio protegido com material) são erros de spec — nunca
 * resultam num material fictício.
 */
function resolveOccupancy(spec: RegionSpec): ResolvedOccupancy {
  if (spec.occupancy) {
    if (spec.occupancy.kind === 'void') {
      if (spec.material) {
        return {
          ok: false,
          explain: `ocupação void não pode declarar material "${spec.material}" — vazio sem superfície sólida`,
        };
      }
      if (spec.protectedVoid === true && spec.occupancy.fillPolicy !== 'forbidden') {
        return {
          ok: false,
          explain: 'protectedVoid:true exige fillPolicy=forbidden (incoerente)',
        };
      }
      // Round 3.1 (linha de auditoria1): o OCCUPANCY é a fonte de verdade —
      // um espelho de compatibilidade contraditório é RECUSADO antes do
      // DCEL (nunca criação aceita + mundo inválido).
      if (spec.protectedVoid === false && spec.occupancy.fillPolicy === 'forbidden') {
        return {
          ok: false,
          explain:
            'protectedVoid:false contradiz fillPolicy=forbidden — occupancy é a fonte de verdade (sem espelho contraditório)',
        };
      }
      return {
        ok: true,
        occupancy: spec.occupancy,
        protectedVoid: spec.occupancy.fillPolicy === 'forbidden',
      };
    }
    // sólido explícito
    if (spec.material && spec.material !== spec.occupancy.material) {
      return {
        ok: false,
        explain: `material "${spec.material}" conflita com occupancy.material "${spec.occupancy.material}"`,
      };
    }
    if (spec.protectedVoid === true) {
      return { ok: false, explain: 'região sólida não pode ser protectedVoid' };
    }
    return {
      ok: true,
      occupancy: { kind: 'solid', material: spec.occupancy.material },
      protectedVoid: false,
    };
  }
  // sem occupancy explícito (forma legada)
  if (spec.protectedVoid && spec.material) {
    return {
      ok: false,
      explain: `protectedVoid:true não pode carregar material "${spec.material}" — declare occupancy {kind:'void'} sem material`,
    };
  }
  if (spec.protectedVoid) {
    return {
      ok: true,
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
      protectedVoid: true,
    };
  }
  if (spec.material) {
    return {
      ok: true,
      occupancy: { kind: 'solid', material: spec.material },
      protectedVoid: false,
    };
  }
  return { ok: false, explain: 'spec sem material nem occupancy — região sem ocupação definida' };
}

export interface WorldKernelOptions {
  seed?: number;
  bucketSizeMeters?: number;
}

export type SelectResult =
  | { ok: true; selection: Selection }
  | { ok: false; reason: string };

export interface BoundaryCheck {
  neighborId: RegionId;
  ok: boolean;
  note?: string;
}

export class WorldKernel {
  readonly topology: HalfEdgeTopology;
  readonly seed: number;

  /**
   * Fonte de verdade da ocupação (Round 3): sólido com material OU vazio
   * com política de preenchimento — nunca material fictício em vazios.
   */
  private readonly occupancies = new Map<RegionId, RegionOccupancy>();
  /** Autoridade por região (quem decidiu / o que o sistema pode mudar). */
  private readonly authorities = new Map<RegionId, RegionAuthority>();
  /**
   * Superfícies INTERNAS públicas (mesmo precedente de `topology`): um
   * adulterador que mexa aqui é detetado por `validateOccupancy()` —
   * os getters oficiais (`getVisual`/`getCollision`) devolvem cópias e
   * nunca permitem modificação silenciosa do estado.
   */
  readonly visuals = new Map<RegionId, VisualGeometry>();
  readonly collisions = new Map<RegionId, CollisionShape>();
  private seq = 0;
  private fillSeq = 0;
  private lastReport?: OperationReport;
  /**
   * Round 3.1/3.2: propostas de preenchimento em aberto — cada uma guarda
   * um snapshot INDEPENDENTE e imutável do CONTEXTO (candidatos copiados e
   * congelados) + a ocupação INICIAL do alvo; a confirmação reavalia o
   * estado atual E verifica que o alvo continua no estado da proposta.
   */
  private readonly fillProposals = new Map<
    string,
    {
      proposal: FillProposal;
      candidates: ReadonlyArray<CoAuthorInput['candidates'][number]>;
      voidContext: boolean;
      /** Ocupação do alvo NO MOMENTO da proposta (Round 3.2). */
      initialOccupancy: RegionOccupancy;
    }
  >();
  /** Propostas já consumidas — reutilizar o id → `PROPOSAL_ALREADY_CONSUMED`. */
  private readonly consumedProposals = new Set<string>();
  /* Round 4.5 — intenção de ligação do designer por região (Q-002). */
  private readonly connectionIntents = new Map<RegionId, ConnectionIntent>();
  /** Propostas de conexão pendentes — só o designer as torna efetivas. */
  private pendingConnProposals: ConnectionDecision[] = [];
  /** Re-entrância: pontes criadas DURANTE adaptação não disparam nova adaptação. */
  private adapting = false;
  /** Contador de mutações (diagnóstico de propostas Q-002: "o mundo mudou?"). */
  private version = 0;

  constructor(options: WorldKernelOptions = {}) {
    this.seed = options.seed ?? 42;
    this.topology = new HalfEdgeTopology(options.bucketSizeMeters ?? 4.0);
  }

  /** Versão monotónica do estado — incrementa em CADA mutação efetiva. */
  get worldVersion(): number {
    return this.version;
  }

  /**
   * Assinatura de estado fronteiriço (anel externo + vizinhos por aresta)
   * — base para propagar dependênciAS INDIRETAS: quem teve a aresta
   * dividida (T-junction) ou o conjunto de fronteiras alterado mudou de
   * estado mesmo sem ser o alvo direto da operação.
   */
  private stateSignature(): Map<RegionId, string> {
    const m = new Map<RegionId, string>();
    for (const r of this.topology.getAllRegions()) {
      m.set(
        r.id,
        JSON.stringify({
          ring: this.topology.getRegionOuterRingXZ(r.id),
          neighbors: [...this.topology.findEdgeNeighbors(r.id)].sort(),
        }),
      );
    }
    return m;
  }

  /**
   * Regiões (restantes) cujo estado fronteiriço mudou face à assinatura
   * anterior. `ringSplit` = anel alterado (arestas divididas);
   * `all` = anel OU conjunto de vizinhos alterado.
   */
  private stateChangedAfter(
    before: Map<RegionId, string>,
    exclude?: RegionId,
  ): { ringSplit: RegionId[]; all: RegionId[] } {
    const ringSplit: RegionId[] = [];
    const all: RegionId[] = [];
    for (const [id, sig] of before) {
      if (id === exclude) continue;
      const ring = this.topology.getRegionOuterRingXZ(id);
      if (!ring) continue; // removida
      const prev = JSON.parse(sig) as { ring: unknown; neighbors: RegionId[] };
      const ringNow = JSON.stringify(ring);
      const ringChanged = ringNow !== JSON.stringify(prev.ring);
      const neighborsChanged =
        JSON.stringify([...this.topology.findEdgeNeighbors(id)].sort()) !==
        JSON.stringify(prev.neighbors);
      if (ringChanged) ringSplit.push(id);
      if (ringChanged || neighborsChanged) all.push(id);
    }
    return { ringSplit, all };
  }

  /**
   * Fronteira de paragem: vizinhos (por aresta) das regiões afetadas cujo
   * estado NÃO mudou — a consequência real chegou até aqui e parou.
   */
  private frontierFrom(affected: Iterable<RegionId>): RegionId[] {
    const affectedSet = new Set(affected);
    const frontier = new Set<RegionId>();
    for (const id of affectedSet) {
      for (const n of this.topology.findEdgeNeighbors(id)) {
        if (!affectedSet.has(n)) frontier.add(n);
      }
    }
    return [...frontier];
  }

  /* ─────────────────── Criação / remoção (intenção) ─────────────────── */

  createRegion(spec: RegionSpec): OperationReport {
    const t0 = performance.now();
    const versionBefore = this.version;
    const beforeIds = this.topology.getAllRegions().map((r) => r.id);
    const stateBefore = this.stateSignature();
    const baseY = spec.baseY ?? 0;
    const topY = spec.topY ?? baseY + 1;

    // Round 3: ocupação formal ANTES de tocar no DCEL — um spec ambíguo
    // (material + vazio, ou nada) é rejeitado, nunca "resolvido" com um
    // material fictício.
    const resolved = resolveOccupancy(spec);
    if (!resolved.ok) {
      return this.finish({
        intent: 'create_region',
        ok: false,
        reason: 'SPEC_INVALID',
        affected: [],
        preserved: beforeIds,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain: `Criação rejeitada (SPEC_INVALID): ${resolved.explain} — estado anterior preservado.`,
      });
    }
    const { occupancy, protectedVoid } = resolved;
    const solidMaterial = occupancy.kind === 'solid' ? occupancy.material : undefined;

    const input: CreateRegionInput = {
      layer: spec.layer ?? 0,
      elevation: { baseY, topY },
      semanticFamily: spec.semanticFamily ?? solidMaterial ?? 'void',
      outerRing: spec.ring,
      holes: spec.holes,
      locked: spec.locked ?? false,
      origin: 'manual',
      protectedVoid,
      seed: spec.seed ?? this.seed,
    };

    const res = this.topology.createRegion(input);
    const costMs = performance.now() - t0;

    if (!res.ok || !res.value) {
      return this.finish({
        intent: 'create_region',
        ok: false,
        reason: res.reason ?? res.code ?? 'falha desconhecida',
        affected: [],
        preserved: beforeIds,
        propagationStoppedAt: [],
        costMs,
        explain: `Criação rejeitada (${res.code}): ${res.reason ?? ''} — estado anterior preservado.`,
      });
    }

    const region = res.value;
    this.occupancies.set(region.id, occupancy);
    this.authorities.set(region.id, {
      locked: spec.locked ?? false,
      autoAdapt: true,
      owner: 'designer',
    });
    // Round 4.5: decisão de ligação do designer fica REGISTADA no mundo.
    this.connectionIntents.set(region.id, spec.connectionIntent ?? 'unknown');

    // Round 4.5 — comportamento predefinido: peças próximas → o sistema
    // TENTA resolver a conexão (Q-002). ANTES de calcular affected/preserved:
    // uma ponte criada aqui parte arestas dos vizinhos e essas mudanças
    // têm de ser honestamente reportadas como afetadas. Re-entrância: pontes
    // criadas durante adaptação não disparam nova adaptação (`adapting`).
    const adaptation = this.adapting
      ? undefined
      : toAdaptationSummary(
          this.adaptNearbyConnections({ scopeRegionId: region.id }),
        );

    // Dependências INDIRETAS: vértices da nova região pousados no interior
    // de arestas existentes dividem essas arestas com os donos, e toda a
    // nova fronteira altera os vizinhos — todos mudaram de estado e têm de
    // constar como afetados (não "preservados").
    const changed = this.stateChangedAfter(stateBefore);
    const affected = [region.id, ...changed.all];
    const frontier = this.frontierFrom(affected);
    this.version++;

    if (occupancy.kind === 'solid') {
      const plan = planPlatform(this.topology, region.id, { material: occupancy.material });
      const visual: VisualGeometry = {
        regionId: region.id,
        overhangMeters: 'overhangMeters' in plan ? plan.overhangMeters : 0.35,
        strata: 'strata' in plan ? plan.strata : [],
        silhouetteSeed: 'silhouetteSeed' in plan ? plan.silhouetteSeed : 0,
      };
      this.visuals.set(region.id, visual);
      this.collisions.set(region.id, {
        regionId: region.id,
        walkableTop: occupancy.material !== 'water',
        baseY,
        topY,
        clearanceMeters: 1.5,
      });
    } else {
      // Vazio: área reconhecida, sem superfície sólida — estratos coerentes
      // com a ausência de ocupação (nada de material fictício).
      this.visuals.set(region.id, {
        regionId: region.id,
        overhangMeters: 0,
        strata: [],
        silhouetteSeed: (region.id.length * 2654435761) >>> 0,
      });
      this.collisions.set(region.id, {
        regionId: region.id,
        walkableTop: false,
        baseY,
        topY,
        clearanceMeters: 1.5,
      });
    }

    const preservedCount = beforeIds.filter((id) => !affected.includes(id)).length;
    const indirect =
      changed.ringSplit.length > 0
        ? `; dependência indireta: ${changed.ringSplit.join(', ')} tiveram arestas divididas`
        : changed.all.length > 0
          ? `; dependência indireta: ${changed.all.join(', ')} passaram a fazer fronteira`
          : '';
    // Sensor de coerência (Round 3, linha de auditoria6): criar pode até
    // ser topologicamente aceite, mas uma fronteira incoerente NÃO passa
    // despercebida — o mundo não é declarado válido.
    const badPairs = this.invalidBoundaryPairs().filter(
      (p) => p.a === region.id || p.b === region.id,
    );
    const warn =
      badPairs.length > 0
        ? `; ATENÇÃO: fronteira(s) incoerente(s) ${badPairs.map((p) => `${p.ma}|${p.mb}`).join(', ')} — mundo INVÁLIDO até correção`
        : '';
    const occupancyDesc =
      occupancy.kind === 'solid' ? occupancy.material : `vazio (${occupancy.intent}/${occupancy.fillPolicy})`;

    return this.finish({
      intent: 'create_region',
      ok: true,
      affected,
      preserved: beforeIds.filter((id) => !affected.includes(id)),
      propagationStoppedAt: frontier,
      provenance: { before: versionBefore, after: this.version },
      // Custo final inclui a adaptação de proximidade (Round 4.5).
      costMs: performance.now() - t0,
      ...(adaptation && adaptation.evaluated > 0 ? { adaptation } : {}),
      explain: `Região "${region.id}" criada (${occupancyDesc}, ${spec.ring.length} vértices, camada ${spec.layer ?? 0})${indirect}; ${preservedCount} regiões existentes preservadas${frontier.length > 0 ? `; fronteira de paragem: ${frontier.join(', ')}` : ''}${warn}${adaptation && adaptation.evaluated > 0 ? `; adaptação de proximidade: ${adaptation.executedPairs.length} ligada(s), ${adaptation.proposed.length} proposta(s), ${adaptation.keptSeparate.length} separada(s)` : ''}.`,
    });
  }

  removeRegion(
    regionId: RegionId,
    options: { intentional?: boolean } = {},
  ): OperationReport {
    const t0 = performance.now();
    const versionBefore = this.version;
    const allBefore = this.topology.getAllRegions().map((r) => r.id);
    const stateBefore = this.stateSignature();
    if (!this.topology.getRegion(regionId)) {
      return this.finish({
        intent: 'remove_region',
        ok: false,
        reason: 'NOT_FOUND',
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain: `Região "${regionId}" não encontrada — nada foi alterado.`,
      });
    }
    // Round 3 (autoridade): apagar um vazio protegido = destruir a decisão
    // do designer — recusado no kernel, não só no backend.
    const occ = this.occupancies.get(regionId);
    if (occ && occ.kind === 'void' && occ.fillPolicy === 'forbidden') {
      return this.finish({
        intent: 'remove_region',
        ok: false,
        reason: 'VOID_PROTECTED',
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain: `Remoção rejeitada: "${regionId}" é um vazio protegido (fillPolicy=forbidden) — apagar seria destruir a intenção do designer. Nada foi alterado.`,
      });
    }
    const res = this.topology.removeRegion(regionId); // respectLocks por defeito
    const costMs = performance.now() - t0;
    if (!res.ok) {
      return this.finish({
        intent: 'remove_region',
        ok: false,
        reason: res.code,
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs,
        explain: `Remoção rejeitada (${res.code}): ${res.reason ?? ''} — estado preservado.`,
      });
    }

    this.occupancies.delete(regionId);
    this.authorities.delete(regionId);
    this.visuals.delete(regionId);
    this.collisions.delete(regionId);
    // Round 4.5: intenção e propostas pendentes ligadas à região removida.
    this.connectionIntents.delete(regionId);
    this.pendingConnProposals = this.pendingConnProposals.filter(
      (d) =>
        d.proposal &&
        d.proposal.aId !== regionId &&
        d.proposal.bId !== regionId,
    );
    this.version++;

    // Dependências INDIRETAS: os vizinhos de aresta perdem o twin partilhado
    // (a aresta passa a ser fronteira com o vazio) — o estado deles MUDA
    // (não são "preservados"). A consequência segue pelos estados alterados
    // e para na primeira fronteira inalterada (sem raio fixo, sem auto-fill).
    const changedRemaining = this.stateChangedAfter(stateBefore, regionId).all;
    const affected = [regionId, ...changedRemaining];
    const frontier = this.frontierFrom(changedRemaining);
    const afterIds = this.topology.getAllRegions().map((r) => r.id);
    const preserved = afterIds.filter((id) => !affected.includes(id));

    return this.finish({
      intent: options.intentional === false ? 'remove_region' : 'remove_region_intencional',
      ok: true,
      affected,
      preserved,
      propagationStoppedAt: frontier,
      provenance: { before: versionBefore, after: this.version },
      costMs,
      explain: `Remoção ${options.intentional === false ? '' : 'intencional '}de "${regionId}": ${changedRemaining.length} vizinho(s) com estado fronteiriço alterado por dependência indireta; ${frontier.length} fronteira(s) avaliadas e inalteradas; nada é reconstruído — o vazio fica NÃO preenchido (auto-fill proibido).`,
    });
  }

  /* ─────────────────── Materiais / adaptação localizada ─────────────────── */

  /**
   * Round 3 — operação TRANSACIONAL: verificar autoridade → estado
   * provisório → cascata → restrições obrigatórias (fronteiras) → ou
   * confirma ATÔMICA ou NADA muda. Sem estado parcial, nunca.
   */
  assignMaterial(regionId: RegionId, material: MaterialId): OperationReport {
    const t0 = performance.now();
    const versionBefore = this.version;
    const allBefore = this.topology.getAllRegions().map((r) => r.id);
    const fail = (reason: string, explain: string): OperationReport =>
      this.finish({
        intent: 'assign_material',
        ok: false,
        reason,
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain,
      });

    const region = this.topology.getRegion(regionId);
    const occupancy = this.occupancies.get(regionId);
    if (!region || !occupancy) {
      return fail('NOT_FOUND', `Região "${regionId}" não encontrada — nada foi alterado.`);
    }

    /* 1 · AUTORIDADE — a alteração direta do próprio alvo tem de passar
       pelas mesmas regras que a cascata respeita nos vizinhos. */
    if (region.locked) {
      return fail(
        'REGION_LOCKED',
        `Recusado: "${regionId}" está locked — decisão do designer intocável. Estado preservado, nada foi alterado.`,
      );
    }
    if (occupancy.kind === 'void') {
      if (occupancy.fillPolicy === 'forbidden') {
        return fail(
          'VOID_PROTECTED',
          `Recusado: "${regionId}" é um vazio protegido (fillPolicy=forbidden) — preenchimento direto não é automático. Use proposeFill para uma proposta. Nada foi alterado.`,
        );
      }
      if (occupancy.fillPolicy === 'proposal-only') {
        return fail(
          'VOID_PROPOSAL_ONLY',
          `Recusado: "${regionId}" é um vazio com fillPolicy=proposal-only — só via proposta (proposeFill). Nada foi alterado.`,
        );
      }
      // fillPolicy 'allowed' → o preenchimento direto é legítimo (prossegue)
    }

    /* 2 · NO-OP — atribuir o material que já existe não pode acender a
       cascata nem sequer bumpar a versão. */
    if (occupancy.kind === 'solid' && occupancy.material === material) {
      return this.finish({
        intent: 'assign_material',
        ok: true,
        reason: 'NO_OP',
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        adapted: [],
        costMs: performance.now() - t0,
        explain: `"${regionId}" já é ${material} — operação sem efeito; nenhuma cascata, nenhuma região tocada.`,
      });
    }

    return this.transactionalAssign(regionId, material, {
      t0,
      versionBefore,
      allBefore,
      intent: 'assign_material',
    });
  }

  /**
   * Núcleo TRANSACIONAL partilhado (assignMaterial + confirmFillProposal):
   * estado provisório → cascata de adaptações → restrições obrigatórias →
   * rollback total OU confirmação atómica. Autoridade e no-op são
   * verificações prévias do chamador (específicas de cada operação).
   */
  private transactionalAssign(
    regionId: RegionId,
    material: MaterialId,
    opts: {
      t0: number;
      versionBefore: number;
      allBefore: RegionId[];
      intent: string;
      note?: string;
    },
  ): OperationReport {
    const { t0, versionBefore, allBefore, intent, note } = opts;
    const fail = (reason: string, explain: string): OperationReport =>
      this.finish({
        intent,
        ok: false,
        reason,
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain,
      });

    /* 1 · ESTADO PROVISÓRIO — a cascata corre num mapa NÃO comprometido. */
    const next = new Map(this.occupancies);
    next.set(regionId, { kind: 'solid', material });
    const viewMat = (id: RegionId): MaterialId | undefined => {
      const o = next.get(id);
      return o && o.kind === 'solid' ? o.material : undefined;
    };

    const affected = new Set<RegionId>([regionId]);
    const changed = new Set<RegionId>([regionId]);
    const adapted: RegionId[] = [];
    const stopped = new Set<RegionId>();
    const conflictNotes: string[] = [];
    const blockedNotes: string[] = [];
    const queue: RegionId[] = [regionId];

    while (queue.length > 0) {
      const cur = queue.shift() as RegionId;
      const curChanged = changed.has(cur);
      for (const n of this.topology.findEdgeNeighbors(cur)) {
        if (affected.has(n)) continue;
        if (!curChanged) {
          stopped.add(n); // `cur` avaliada e NÃO mudou → consequência não chega
          continue;
        }
        affected.add(n);
        queue.push(n);
        const regN = this.topology.getRegion(n);
        const occN = next.get(n);
        if (!regN || !occN) {
          stopped.add(n);
          continue;
        }
        if (occN.kind === 'void') {
          stopped.add(n); // vazio: sem tocar — consequência para aqui
          blockedNotes.push(`${n} bloqueada (vazio)`);
          continue;
        }
        const curMat = occN.material;
        const authority = this.authorities.get(n);
        if (regN.locked || authority?.autoAdapt === false) {
          stopped.add(n); // bloqueada: sem tocar — consequência para aqui
          blockedNotes.push(`${n} bloqueada (locked/vazio/autoAdapt=false)`);
          continue;
        }
        const decision = this.adaptMaterialDecision(n, curMat, viewMat);
        if (!decision.coherent) {
          stopped.add(n);
          conflictNotes.push(`${n}: ${decision.note ?? 'sem alternativa coerente'}`);
          continue;
        }
        if (decision.next !== curMat) {
          next.set(n, { kind: 'solid', material: decision.next });
          adapted.push(n);
          changed.add(n);
        } else {
          stopped.add(n); // adaptação avaliada, sem mudança → cadeia termina
        }
      }
    }

    /* 2 · RESTRIÇÕES OBRIGATÓRIAS sobre o estado provisório — qualquer
       fronteira inválida que a operação tocou → CONFLITO: rollback total. */
    const violations: string[] = [];
    for (const id of changed) {
      const ma = viewMat(id);
      if (!ma) continue;
      for (const n of this.topology.findEdgeNeighbors(id)) {
        const mb = viewMat(n);
        if (!mb) continue;
        if (!transitionAllowed(ma, mb)) {
          const blocked = blockedNotes.find((b) => b.startsWith(n + ' '));
          violations.push(
            `${id}(${ma}) ↔ ${n}(${mb})${blocked ? ` — ${blocked}` : ''}`,
          );
        }
      }
    }
    if (violations.length > 0) {
      return fail(
        'BOUNDARY_CONFLICT',
        `Conflito de fronteiras: ${violations.join('; ')}. NENHUMA alteração aplicada (transação revertida — sem estado parcial).`,
      );
    }

    /* 3 · CONFIRMAÇÃO ATÔMICA — só agora o estado comprometido é publicado. */
    this.occupancies.clear();
    for (const [id, occ] of next) this.occupancies.set(id, occ);
    const commitIds = [...changed];
    for (const id of commitIds) {
      const occ = next.get(id);
      if (occ && occ.kind === 'solid') this.syncStrata(id, occ.material);
    }
    this.version++;

    const validation = this.topology.validateTopology();
    const costMs = performance.now() - t0;
    const affectedList = [...affected];
    const preserved = allBefore.filter((id) => !affected.has(id));
    const adaptedDesc =
      adapted.length > 0
        ? adapted.map((id) => `${id}→${viewMat(id)}`).join(', ')
        : 'nenhuma (estado atual já era o ótimo)';
    const conflictDesc =
      conflictNotes.length > 0 ? ` Conflitos reportados: ${conflictNotes.join('; ')}.` : '';
    const blockedDesc =
      blockedNotes.length > 0 ? ` Bloqueios: ${blockedNotes.join('; ')}.` : '';
    return this.finish({
      intent,
      ok: validation.valid,
      reason: validation.valid ? undefined : 'TOPOLOGY_INVARIANT_FAILED',
      affected: affectedList,
      preserved,
      propagationStoppedAt: [...stopped],
      adapted,
      provenance: { before: versionBefore, after: this.version },
      costMs,
      explain: `Material de "${regionId}" → ${material}. Adaptações em cascata: ${adaptedDesc}; consequências reais: ${affectedList.length} região(ões) afetada(s); propagação parou em ${stopped.size} (avaliação sem mudança ou fronteira inalterada); ${preserved.length} intacta(s). Invariantes: ${validation.valid ? 'OK' : 'FALHAM'}.${conflictDesc}${blockedDesc}${note ?? ''}`,
    });
  }

  /** Round 3.2 — consumo: apaga a proposta e bloqueia reutilização do id. */
  private consumeProposal(proposalId: string): void {
    this.fillProposals.delete(proposalId);
    this.consumedProposals.add(proposalId);
  }

  /**
   * Round 3.1 — ciclo COMPLETO de propostas (proposal-only):
   * proposeFill produz a proposta com contexto → o designer escolhe →
   * ESTA operação reavalia o estado ATUAL (filosofia de
   * `confirmConnectionProposal`) e só então efetiva transacionalmente.
   * Vazio `forbidden` é recusa ABSOLUTA; candidate/cenário obsoletos →
   * `PROPOSAL_STALE` sem qualquer mutação; id reutilizado →
   * `PROPOSAL_ALREADY_CONSUMED` (Round 3.2).
   */
  confirmFillProposal(confirmation: FillConfirmation): OperationReport {
    const t0 = performance.now();
    const versionBefore = this.version;
    const allBefore = this.topology.getAllRegions().map((r) => r.id);
    const fail = (reason: string, explain: string): OperationReport =>
      this.finish({
        intent: 'confirm_fill',
        ok: false,
        reason,
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain,
      });

    const record = this.fillProposals.get(confirmation.proposalId);
    if (!record) {
      // Round 3.2: proposta já consumida → recusa explícita de reutilização
      if (this.consumedProposals.has(confirmation.proposalId)) {
        return fail(
          'PROPOSAL_ALREADY_CONSUMED',
          `Proposta "${confirmation.proposalId}" já foi consumida — o mesmo id não executa outra mutação. Nada foi alterado.`,
        );
      }
      return fail(
        'NO_PROPOSAL',
        `Proposta "${confirmation.proposalId}" não encontrada — nada foi alterado.`,
      );
    }
    const { proposal, voidContext } = record;
    // cópia mutável de TRABALHO — a fonte é o snapshot congelado guardado
    const candidates: CoAuthorInput['candidates'][number][] = record.candidates.map((c) => ({
      ...c,
    }));
    const regionId = proposal.regionId;
    const region = this.topology.getRegion(regionId);
    const occupancy = this.occupancies.get(regionId);
    if (!region || !occupancy) {
      return fail(
        'PROPOSAL_STALE',
        `Proposta "${proposal.id}" obsoleta: região "${regionId}" já não existe (versão ${proposal.worldVersion}→${this.version}) — nada foi alterado.`,
      );
    }
    // Round 3.2: o alvo tem de CONTINUAR na ocupação em que a proposta
    // nasceu — mudou por fora → obsoleta (worldVersion é só diagnóstico;
    // a prova é o estado REAL, doutrina Q-002).
    if (!sameOccupancy(occupancy, record.initialOccupancy)) {
      return fail(
        'PROPOSAL_STALE',
        `Proposta "${proposal.id}" obsoleta: ocupação de "${regionId}" mudou desde a criação (era ${JSON.stringify(record.initialOccupancy)}, é ${JSON.stringify(occupancy)}) — nada foi alterado.`,
      );
    }
    // Recusa ABSOLUTA: vazio protegido nunca é preenchível, nem por proposta
    if (occupancy.kind === 'void' && occupancy.fillPolicy === 'forbidden') {
      return fail(
        'VOID_PROTECTED',
        `Recusa absoluta: "${regionId}" é vazio protegido (fillPolicy=forbidden) — a proposta "${proposal.id}" não pode ser confirmada. Nada foi alterado.`,
      );
    }
    const chosen = candidates.find((c) => c.id === confirmation.alternativeId);
    if (!chosen) {
      return fail(
        'PROPOSAL_STALE',
        `Proposta "${proposal.id}" obsoleta: alternativa "${confirmation.alternativeId}" já não pertence ao contexto da proposta — nada foi alterado.`,
      );
    }
    // "manter aberto" é uma decisão legítima — confirmar não muta nada
    if (!chosen.material) {
      this.consumeProposal(proposal.id); // decisão tomada → proposta fechada
      return this.finish({
        intent: 'confirm_fill',
        ok: true,
        reason: 'KEPT_OPEN',
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain: `Proposta "${proposal.id}" confirmada como manter aberto — "${regionId}" continua como estava; nenhuma mutação.`,
      });
    }

    // REAVALIAÇÃO do estado ATUAL com o contexto gravado da proposta
    const neighborMaterials = this.topology
      .findEdgeNeighbors(regionId)
      .map((id) => this.materialOf(id))
      .filter((m): m is MaterialId => m !== undefined);
    const fresh = coAuthorPropose({
      candidates,
      context: {
        neighborMaterials,
        allCandidateMaterials: candidates
          .map((c) => c.material)
          .filter((m): m is MaterialId => m !== undefined),
        voidContext,
      },
      rules: DEFAULT_RULES,
      temperature: 1,
      seed: this.seed,
    });
    const freshAlt = fresh.alternatives.find((a) => a.id === confirmation.alternativeId);
    if (!freshAlt) {
      return fail(
        'PROPOSAL_STALE',
        `Proposta "${proposal.id}" obsoleta: "${confirmation.alternativeId}" não existe na reavaliação (versão ${proposal.worldVersion}→${this.version}) — nada foi alterado.`,
      );
    }
    if (!fresh.coherent || !freshAlt.eligible) {
      return fail(
        'PROPOSAL_STALE',
        `Proposta "${proposal.id}" obsoleta: o estado atual não mantém "${confirmation.alternativeId}" elegível (${freshAlt.hardViolations.join(', ') || 'sem alternativa coerente'}; versão ${proposal.worldVersion}→${this.version}) — nada foi alterado.`,
      );
    }
    // Autoridade sobre o alvo — mesma regra do assign direto
    if (region.locked) {
      return fail(
        'REGION_LOCKED',
        `Recusado: "${regionId}" está locked — a proposta "${proposal.id}" não pode ser confirmada. Nada foi alterado.`,
      );
    }
    // No-op: o alvo já é o material escolhido
    if (occupancy.kind === 'solid' && occupancy.material === chosen.material) {
      this.consumeProposal(proposal.id); // decisão realizada → proposta fechada
      return this.finish({
        intent: 'confirm_fill',
        ok: true,
        reason: 'NO_OP',
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        adapted: [],
        costMs: performance.now() - t0,
        explain: `"${regionId}" já é ${chosen.material} — confirmação sem efeito; nenhuma mutação.`,
      });
    }
    // Núcleo transacional: fronteiras obrigatórias + commit atómico
    const outcome = this.transactionalAssign(regionId, chosen.material, {
      t0,
      versionBefore,
      allBefore,
      intent: 'confirm_fill',
      note: ` Proposta "${proposal.id}" confirmada → "${confirmation.alternativeId}" (reavaliada no estado atual).`,
    });
    // Round 3.2: consumir APÓS confirmação bem-sucedida (falha → pode repetir)
    if (outcome.ok) this.consumeProposal(proposal.id);
    return outcome;
  }

  /**
   * Decisão de adaptação de composição para uma região atingida pela
   * cascata: co-autoria determinística sobre os materiais SÓLIDOS (água
   * só entra por edição explícita do designer), com ESTABILIDADE — se o
   * material atual empatar no score com o melhor candidato, mantém-se.
   * `viewMat` lê o estado PROVISÓRIO da transação em curso.
   */
  private adaptMaterialDecision(
    regionId: RegionId,
    current: MaterialId,
    viewMat: (id: RegionId) => MaterialId | undefined,
  ): { next: MaterialId; coherent: boolean; note?: string } {
    const neighborMaterials = this.topology
      .findEdgeNeighbors(regionId)
      .map((id) => viewMat(id))
      .filter((m): m is MaterialId => m !== undefined);
    const result = coAuthorPropose({
      candidates: ADAPT_CANDIDATES.map((m) => ({ id: m, label: m, material: m })),
      context: {
        neighborMaterials,
        allCandidateMaterials: ADAPT_CANDIDATES,
        voidContext: false,
      },
      rules: DEFAULT_RULES,
      temperature: 1,
      seed: this.seed,
    });
    const best = result.alternatives[0];
    if (!result.coherent || !best) {
      return { next: current, coherent: false, note: result.explain };
    }
    const bestMaterial = ADAPT_CANDIDATES.find((m) => m === best.id);
    if (!bestMaterial) return { next: current, coherent: true };
    // estabilidade: empate com o material atual → manter o atual
    const tied = result.alternatives
      .filter((a) => a.score === best.score)
      .map((a) => a.id);
    if (tied.includes(current)) return { next: current, coherent: true };
    return { next: bestMaterial, coherent: true };
  }

  /** Sincroniza os estratos visual + colisão a um novo material. */
  private syncStrata(regionId: RegionId, material: MaterialId): void {
    const visual = this.visuals.get(regionId);
    if (visual) visual.strata = strataForMaterial(material);
    const collision = this.collisions.get(regionId);
    if (collision) collision.walkableTop = material !== 'water';
  }

  /* ─────────────────── Seleção (faces, arestas, vértices) ─────────────────── */

  select(
    regionId: RegionId,
    target: Selection['target'],
  ): SelectResult {
    if (!this.topology.getRegion(regionId)) {
      return { ok: false, reason: `Região "${regionId}" não encontrada` };
    }
    if (target.kind === 'face') {
      if (target.face !== 'top' && target.face !== 'side') {
        return { ok: false, reason: `Face desconhecida: ${String(target.face)}` };
      }
      return { ok: true, selection: { regionId, target } };
    }
    if (target.kind === 'edge') {
      const edge = this.topology.getHalfEdge(target.edgeId);
      if (!edge) return { ok: false, reason: `Aresta "${target.edgeId}" não encontrada` };
      if (edge.regionId !== regionId) {
        return {
          ok: false,
          reason: `Aresta "${target.edgeId}" pertence à região "${edge.regionId}", não a "${regionId}"`,
        };
      }
      return { ok: true, selection: { regionId, target } };
    }
    const owned = this.topology
      .getRegionOuterVertices(regionId)
      .some((v) => v.id === target.vertexId);
    if (!owned) {
      return {
        ok: false,
        reason: `Vértice "${target.vertexId}" não pertence ao contorno de "${regionId}"`,
      };
    }
    return { ok: true, selection: { regionId, target } };
  }

  /* ─────────────────── Relações (aresta × vértice × proximidade) ─────────────────── */

  relations(regionId: RegionId, nearbyRadiusMeters = 2.0): RegionRelations {
    const edgeShared = this.topology.findEdgeNeighbors(regionId);
    const vertexOnly = this.topology.findVertexOnlyNeighbors(regionId);
    const nearbyDisconnected = this.topology
      .queryNearbyRegions(regionId, nearbyRadiusMeters)
      .filter((m) => m.relation === 'nearby_disconnected')
      .map((m) => ({ regionId: m.regionId, distanceMeters: m.distanceMeters }));
    return { regionId, edgeShared, vertexOnly, nearbyDisconnected };
  }

  /* ─────────── Round 4.5 — adaptação inteligente de proximidade ─────────── */

  /**
   * Intenção de ligação REGISTADA no mundo (default `unknown` = Q-002:
   * proximidade sozinha nunca autoriza). O designer marca `requested` ou
   * `forbidden` no `RegionSpec.connectionIntent` — a decisão sobrevive
   * a operações e é lida por toda a avaliação.
   */
  connectionIntentOf(regionId: RegionId): ConnectionIntent {
    return this.connectionIntents.get(regionId) ?? 'unknown';
  }

  /**
   * Round 4.7 — edição da decisão do designer: a intenção de conexão pode
   * mudar DEPOIS da criação (mudar de ideias é edição legítima; as regras
   * Q-002 continuam a decidir na próxima avaliação).
   */
  setConnectionIntent(regionId: RegionId, intent: ConnectionIntent): OperationReport {
    const t0 = performance.now();
    const allBefore = this.topology.getAllRegions().map((r) => r.id);
    const fail = (reason: string, explain: string): OperationReport =>
      this.finish({
        intent: 'set_connection_intent',
        ok: false,
        reason,
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain,
      });

    if (!this.topology.getRegion(regionId)) {
      return fail('NOT_FOUND', `Região "${regionId}" não encontrada — nada foi alterado.`);
    }
    const prev = this.connectionIntentOf(regionId);
    this.connectionIntents.set(regionId, intent);
    this.version++;
    return this.finish({
      intent: 'set_connection_intent',
      ok: true,
      affected: [regionId],
      preserved: allBefore.filter((id) => id !== regionId),
      propagationStoppedAt: [],
      costMs: performance.now() - t0,
      explain: `Intenção de "${regionId}": ${prev} → ${intent}. A próxima avaliação de proximidade usará esta decisão; bloqueios e proteções continuam absolutos.`,
    });
  }

  /**
   * Consome uma proposta da fila (sucesso da confirmação) — a fila é a
   * memória do que aguarda decisão; confirmada deixa de aguardar.
   * Chamado por `confirmConnectionProposal` no caminho de sucesso.
   */
  consumeConnectionProposal(decision: ConnectionDecision): void {
    const before = this.pendingConnProposals.length;
    this.pendingConnProposals = this.pendingConnProposals.filter((d) => d !== decision);
    if (this.pendingConnProposals.length < before) this.version++;
  }

  /**
   * Round 4.7 — recusa explícita do designer a uma proposta pendente:
   * remove-a da fila (o par permanece SEPARADO; nada de geometria muda).
   */
  declineConnectionProposal(decision: ConnectionDecision): OperationReport {
    const t0 = performance.now();
    const allBefore = this.topology.getAllRegions().map((r) => r.id);
    const before = this.pendingConnProposals.length;
    this.pendingConnProposals = this.pendingConnProposals.filter((d) => d !== decision);
    const removed = this.pendingConnProposals.length < before;
    if (removed) this.version++;
    return this.finish({
      intent: 'decline_connection',
      ok: removed,
      reason: removed ? undefined : 'NO_PROPOSAL',
      affected: [],
      preserved: allBefore,
      propagationStoppedAt: [],
      costMs: performance.now() - t0,
      explain: removed
        ? `Proposta "${decision.proposal?.aId ?? '?'}↔${decision.proposal?.bId ?? '?'}" recusada pelo designer — o par mantém-se separado (nada foi construído).`
        : 'Essa proposta já não está pendente (consumida ou limpa) — nada foi alterado.',
    });
  }

  /**
   * Comportamento predefinido (Round 4.5): para cada par de peças
   * próximas e desconectadas (raio por omissão = limiar de proposta),
   * o sistema TENTA resolver a conexão pelas regras Q-002 — executa o
   * que for claramente seguro, guarda propostas ambíguas para o
   * designer e explica cada separação. Proteções (locked, vazios,
   * intenção forbidden, camadas, espaço) são inerentes às regras.
   *
   * Determinístico: pares ordenados por distância e id.
   */
  adaptNearbyConnections(
    options: { scopeRegionId?: RegionId; radiusMeters?: number } = {},
  ): AdaptationReport {
    const radius = options.radiusMeters ?? PROPOSE_GAP_M;
    const pairs = new Map<string, { a: RegionId; b: RegionId; dist: number }>();
    const collect = (id: RegionId): void => {
      for (const m of this.topology.queryNearbyRegions(id, radius, {
        includeOtherLayers: true,
      })) {
        if (m.relation !== 'nearby_disconnected') continue;
        const [a, b] = id < m.regionId ? [id, m.regionId] : [m.regionId, id];
        const key = `${a}|${b}`;
        const prev = pairs.get(key);
        if (!prev || m.distanceMeters < prev.dist) {
          pairs.set(key, { a, b, dist: m.distanceMeters });
        }
      }
    };
    if (options.scopeRegionId) {
      collect(options.scopeRegionId);
    } else {
      for (const { id } of this.topology.getAllRegions()) collect(id);
    }
    const ordered = [...pairs.values()].sort(
      (p, q) =>
        p.dist - q.dist ||
        (p.a === q.a ? p.b.localeCompare(q.b) : p.a.localeCompare(q.b)),
    );

    const report: AdaptationReport = {
      evaluated: ordered.length,
      executed: [],
      proposed: [],
      keptSeparate: [],
    };
    this.adapting = true;
    try {
      for (const p of ordered) {
        // Sem override: a intenção vem do mundo (Q-002).
        const decision = evaluateConnection(this, p.a, p.b);
        if (decision.outcome === 'auto_executed' && decision.executedReport?.ok) {
          // affected do relatório da ponte inclui os vizinhos MODIFICADOS
          // (arestas divididas) — bridgeIds = só as regiões NOVAS criadas.
          report.executed.push({
            aId: p.a,
            bId: p.b,
            bridgeIds: decision.executedReport.affected.filter(
              (id) => id !== p.a && id !== p.b,
            ),
            report: decision.executedReport,
          });
        } else if (decision.outcome === 'propose' && decision.proposal) {
          // Só a proposta MAIS recente do par fica pendente.
          this.pendingConnProposals = this.pendingConnProposals.filter(
            (d) =>
              !(
                d.proposal &&
                ((d.proposal.aId === p.a && d.proposal.bId === p.b) ||
                  (d.proposal.aId === p.b && d.proposal.bId === p.a))
              ),
          );
          this.pendingConnProposals.push(decision);
          report.proposed.push(decision);
        } else {
          report.keptSeparate.push({
            aId: p.a,
            bId: p.b,
            rule: decision.rulesFailed[0] ?? 'unknown',
            reason: decision.reasons.join(' | '),
          });
        }
      }
    } finally {
      this.adapting = false;
    }
    return report;
  }

  /**
   * Propostas de conexão pendentes (não executadas) cujas regiões ainda
   * existem — a fila de decisão do designer. `confirmConnectionProposal`
   * reavalia cada uma no momento da confirmação (Q-002).
   */
  pendingConnectionProposals(): ConnectionDecision[] {
    return this.pendingConnProposals.filter(
      (d) =>
        d.proposal &&
        !!this.topology.getRegion(d.proposal.aId) &&
        !!this.topology.getRegion(d.proposal.bId),
    );
  }

  /* ─────────────────── Sensores (§8.3) ─────────────────── */

  /** Diagnóstico de fronteiras: por que é que uma ligação é válida ou rejeitada. */
  evaluateBoundaries(regionId: RegionId): BoundaryCheck[] {
    const material = this.materialOf(regionId);
    if (!material) return [];
    const rule = DEFAULT_RULES.find((r) => r.id === 'material_transition');
    if (!rule) return [];
    return this.topology.findEdgeNeighbors(regionId).map((neighborId) => {
      const neighborMaterial = this.materialOf(neighborId);
      const verdict = rule.evaluate({
        candidateMaterial: material,
        neighborMaterials: neighborMaterial ? [neighborMaterial] : [],
        allCandidateMaterials: [],
      });
      return {
        neighborId,
        ok: verdict.satisfied,
        note: verdict.note,
      };
    });
  }

  explainLast(): OperationReport | undefined {
    return this.lastReport;
  }

  /* ─────────────────── Co-autoria: alternativas coerentes ─────────────────── */

  proposeFill(
    regionId: RegionId,
    options: { voidContext?: boolean; input?: Partial<CoAuthorInput> } = {},
  ): CoAuthorResult & { reason?: string; proposal?: FillProposal } {
    const t0 = performance.now();
    // Round 3 (linha de auditoria7): consultar uma região inexistente é
    // NOT_FOUND explícito — nunca uma proposta para o vazio nem exceção.
    if (!this.topology.getRegion(regionId)) {
      this.finish({
        intent: 'propose_fill',
        ok: false,
        reason: 'NOT_FOUND',
        affected: [],
        preserved: this.topology.getAllRegions().map((r) => r.id),
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain: `Região "${regionId}" não encontrada — nada foi proposto.`,
      });
      return {
        alternatives: [],
        entropy: EMPTY_ENTROPY,
        coherent: false,
        explain: `Região "${regionId}" não encontrada — nada foi proposto.`,
        reason: 'NOT_FOUND',
      };
    }
    const neighborMaterials = this.topology
      .findEdgeNeighbors(regionId)
      .map((id) => this.materialOf(id))
      .filter((m): m is MaterialId => m !== undefined);

    // WB20-03 (auditoria A): a propriedade protectedVoid da região É
    // consultada — um vazio protegido força contexto de vazio mesmo que o
    // chamador não o peça (não dá para "esquecer" a proteção por omissão).
    const region = this.topology.getRegion(regionId);
    const voidContext = (options.voidContext ?? false) || region?.protectedVoid === true;
    const candidates = options.input?.candidates ?? [
      { id: 'keep_open', label: 'Manter aberto (decisão do designer)' },
      { id: 'fill_grass', label: 'Preencher com relva', material: 'grass' as MaterialId },
      { id: 'fill_sand', label: 'Preencher com areia', material: 'sand' as MaterialId },
      { id: 'fill_stone', label: 'Preencher com pedra', material: 'stone' as MaterialId },
    ];

    // Round 3.1 (linha de auditoria2): lista vazia → resposta explícita,
    // sem exceção e sem alterações ao mundo.
    if (candidates.length === 0) {
      const explain = 'NO_CANDIDATES: lista de candidatos vazia — nada para avaliar, nada alterado.';
      this.finish({
        intent: 'propose_fill',
        ok: false,
        reason: 'NO_CANDIDATES',
        affected: [],
        preserved: this.topology.getAllRegions().map((r) => r.id),
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain,
      });
      return { alternatives: [], entropy: EMPTY_ENTROPY, coherent: false, explain, reason: 'NO_CANDIDATES' };
    }

    const result = coAuthorPropose({
      candidates,
      context: {
        neighborMaterials,
        allCandidateMaterials: candidates
          .map((c) => c.material)
          .filter((m): m is MaterialId => m !== undefined),
        voidContext,
      },
      rules: DEFAULT_RULES,
      temperature: options.input?.temperature ?? 1.0,
      seed: options.input?.seed ?? this.seed,
    });

    // Round 3.2: snapshots INDEPENDENTES e IMUTÁVEIS — os candidatos de
    // INPUT (com material, para a reavaliação) e as alternativas de
    // RESULTADO (para o designer) são copiados e congelados: adulteração
    // externa do array original NÃO afeta o guardado. Junto fica a
    // ocupação inicial do alvo, verificada na confirmação.
    const frozenCandidates = Object.freeze(
      candidates.map((c) => Object.freeze({ ...c })),
    );
    const frozenAlternatives = Object.freeze(
      result.alternatives.map((a) => freezeAlternativeDeep(a)),
    );
    const proposal: FillProposal = Object.freeze({
      id: `fill_prop_${++this.fillSeq}`,
      regionId,
      worldVersion: this.version,
      alternatives: frozenAlternatives,
    });
    // invariante região⇔ocupação (validateOccupancy) garante a existência
    const initialOccupancy = Object.freeze({ ...this.occupancies.get(regionId)! });
    this.fillProposals.set(proposal.id, {
      proposal,
      candidates: frozenCandidates,
      voidContext,
      initialOccupancy,
    });

    this.lastReport = this.finish({
      intent: 'propose_fill',
      ok: result.coherent,
      reason: result.coherent ? undefined : 'NO_COHERENT_ALTERNATIVE',
      affected: [regionId],
      preserved: this.topology
        .getAllRegions()
        .map((r) => r.id)
        .filter((id) => id !== regionId),
      propagationStoppedAt: [],
      costMs: performance.now() - t0,
      entropyAfter: result.entropy,
      // Round 3.2.1: o relatório apresenta o MESMO snapshot congelado
      alternatives: frozenAlternatives,
      explain: result.explain,
    });
    return {
      ...result,
      // Round 3.2.1: a decisão apresentada ao designer É o snapshot
      // profundo-congelado — adulterar arrays internos não muda nada
      alternatives: frozenAlternatives,
      reason: result.coherent ? undefined : 'NO_COHERENT_ALTERNATIVE',
      proposal,
    };
  }

  /* ─────────────────── Plataforma (Frente B) ─────────────────── */

  planPlatform(
    regionId: RegionId,
  ): PlatformPlan | PlanPlatformFailure {
    // Round 3.2: o material vem da OCUPAÇÃO LÓGICA ATUAL — nunca de
    // `semanticFamily` (que pode ficar desatualizado após
    // assignMaterial/confirmação de proposta). Sem ocupação sólida →
    // NÃO existe plano de plataforma terrestre.
    const material = this.materialOf(regionId);
    if (!material) {
      return this.topology.getRegion(regionId)
        ? { ok: false, reason: 'REGION_NOT_SOLID' }
        : { ok: false, reason: 'REGION_NOT_FOUND' };
    }
    return planPlatform(this.topology, regionId, { material });
  }

  /* ─────────────────── Estruturas maiores (Round 4.6) ─────────────────── */

  /**
   * Estrutura que contém `regionId`: componente conexo por ARESTA (peças +
   * pontes), contorno reconstruído, transições geométricas e coerência de
   * superfícies (todos os membros com plano). Toque em vértice não liga.
   */
  structureOf(regionId: RegionId): StructureReport {
    return buildStructureReport(this.topology, regionId, (id) =>
      this.planPlatform(id),
    );
  }

  /* ─────────────────── Acessos às três camadas ─────────────────── */

  getLogical(regionId: RegionId): LogicalOccupancy | undefined {
    const region = this.topology.getRegion(regionId);
    const occupancy = this.occupancies.get(regionId);
    if (!region || !occupancy) return undefined;
    const authority = this.authorities.get(regionId) ?? {
      locked: region.locked,
      autoAdapt: true,
      owner: 'designer' as const,
    };
    return {
      regionId,
      layer: region.layer,
      material: occupancy.kind === 'solid' ? occupancy.material : undefined,
      occupancy: { ...occupancy },
      authority: { ...authority },
      semanticFamily: region.semanticFamily,
      locked: region.locked,
      protectedVoid: region.protectedVoid,
    };
  }

  /** Round 3: devolve CÓPIA — mutar o retorno nunca muda o kernel. */
  getVisual(regionId: RegionId): VisualGeometry | undefined {
    const v = this.visuals.get(regionId);
    if (!v) return undefined;
    return { ...v, strata: v.strata.map((s) => ({ ...s })) };
  }

  /** Round 3: devolve CÓPIA — mutar o retorno nunca muda o kernel. */
  getCollision(regionId: RegionId): CollisionShape | undefined {
    const c = this.collisions.get(regionId);
    return c ? { ...c } : undefined;
  }

  /* ─────────────────── Validação & determinismo ─────────────────── */

  /**
   * Round 3 — validação de OCUPAÇÃO (antes "semântica"): o mapa lógico
   * cobre todas as regiões do DCEL, sólidos estão sincronizados com os
   * estratos visual/colisão, e vazios NÃO têm material fictício.
   */
  validateOccupancy(): { valid: boolean; problems: string[] } {
    const problems: string[] = [];
    for (const [id, occ] of this.occupancies) {
      if (!this.topology.getRegion(id)) {
        problems.push(`${id}: ocupação órfã (sem região DCEL)`);
        continue;
      }
      const visual = this.visuals.get(id);
      const collision = this.collisions.get(id);
      if (occ.kind === 'solid') {
        if (!visual) {
          problems.push(`${id}: sem estrato visual`);
        } else if (
          JSON.stringify(visual.strata) !== JSON.stringify(strataForMaterial(occ.material))
        ) {
          problems.push(`${id}: visual.strata dessincronizado do material lógico=${occ.material}`);
        }
        if (!collision) {
          problems.push(`${id}: sem estrato de colisão`);
        } else if (collision.walkableTop !== (occ.material !== 'water')) {
          problems.push(`${id}: walkableTop=${collision.walkableTop} incoerente com material=${occ.material}`);
        }
      } else {
        // vazio: estratos coerentes com a AUSCÊNCIA de superfície sólida
        if (!visual) {
          problems.push(`${id}: sem estrato visual`);
        } else if (visual.strata.length !== 0) {
          problems.push(`${id}: vazio com estratos visuais (material fictício?)`);
        }
        if (!collision) {
          problems.push(`${id}: sem estrato de colisão`);
        } else if (collision.walkableTop) {
          problems.push(`${id}: vazio com colisão caminhável`);
        }
      }
    }
    for (const id of this.visuals.keys()) {
      if (!this.occupancies.has(id)) problems.push(`${id}: órfã no estrato visual`);
    }
    for (const id of this.collisions.keys()) {
      if (!this.occupancies.has(id)) problems.push(`${id}: órfã no estrato de colisão`);
    }
    // Linha de auditoria4a: `topology` é público — uma região criada
    // direto no backend sem passar pelo kernel não pode passar despercebida.
    for (const r of this.topology.getAllRegions()) {
      if (!this.occupancies.has(r.id)) problems.push(`${r.id}: região DCEL sem material lógico`);
    }
    return { valid: problems.length === 0, problems };
  }

  /**
   * Round 3 — validação GLOBAL de FRONTERRAS (linha de auditoria C):
   * um mundo pode ter topologia perfeita e estratos sincronizados e
   * ainda assim uma fronteira semanticamente incoerente (ex.: relva|água).
   * Este validador apanha também pares novos criados por mutações
   * diretas no DCEL (fora do kernel).
   */
  validateBoundaries(): { valid: boolean; problems: string[] } {
    const problems = this.invalidBoundaryPairs().map(
      (p) => `${p.a} ↔ ${p.b}: transição inválida (${p.ma} ↔ ${p.mb})`,
    );
    return { valid: problems.length === 0, problems };
  }

  /**
   * Round 3 — validação de AUTORIDADE: locked, fillPolicy e proveniência
   * coerentes entre o DCEL e o kernel (adulteração de mapas apanhada).
   */
  validateAuthority(): { valid: boolean; problems: string[] } {
    const problems: string[] = [];
    for (const r of this.topology.getAllRegions()) {
      const auth = this.authorities.get(r.id);
      const occ = this.occupancies.get(r.id);
      if (!auth) {
        problems.push(`${r.id}: sem autoridade registada`);
        continue;
      }
      if (auth.locked !== Boolean(r.locked)) {
        problems.push(
          `${r.id}: authority.locked=${auth.locked} dessincronizado do DCEL locked=${String(r.locked)}`,
        );
      }
      const shouldProtect = occ?.kind === 'void' && occ.fillPolicy === 'forbidden';
      if (Boolean(r.protectedVoid) !== Boolean(shouldProtect)) {
        problems.push(
          `${r.id}: protectedVoid DCEL=${String(r.protectedVoid)} incoerente com fillPolicy=${occ?.kind === 'void' ? occ.fillPolicy : 'solid'}`,
        );
      }
    }
    for (const id of this.authorities.keys()) {
      if (!this.topology.getRegion(id)) problems.push(`${id}: autoridade órfã (sem região DCEL)`);
    }
    return { valid: problems.length === 0, problems };
  }

  /**
   * Round 3 — "topologia válida" NUNCA é "mundo coerente": `validateWorld`
   * combina os quatro domínios e só declara válido quem passa em todos.
   */
  validateWorld(): TopologyValidationReport & {
    occupancy: { valid: boolean; problems: string[] };
    boundaries: { valid: boolean; problems: string[] };
    authority: { valid: boolean; problems: string[] };
    /** Alias legado de `occupancy` (compat com WB20-03). */
    semantics: { valid: boolean; problems: string[] };
  } {
    const topology = this.topology.validateTopology();
    const occupancy = this.validateOccupancy();
    const boundaries = this.validateBoundaries();
    const authority = this.validateAuthority();
    return {
      ...topology,
      occupancy,
      boundaries,
      authority,
      semantics: occupancy,
      valid: topology.valid && occupancy.valid && boundaries.valid && authority.valid,
    };
  }

  /** Alias legado (WB20-03): mesma inspeção de `validateOccupancy`. */
  validateSemantics(): { valid: boolean; problems: string[] } {
    return this.validateOccupancy();
  }

  /** Combinador (shape legado): funde os quatro domínios em `valid`. */
  validate(): ReturnType<WorldKernel['validateWorld']> {
    return this.validateWorld();
  }

  /** Alias explícito (mesmo contrato do backend): SÓ a topologia. */
  validateTopology(): TopologyValidationReport {
    return this.topology.validateTopology();
  }

  /** Snapshot determinístico do estado do kernel (para provas de preservação). */
  snapshotState(regionIds?: RegionId[]): string {
    const ids = (regionIds ?? [...this.occupancies.keys()]).sort();
    const payload = ids.map((id) => {
      const region = this.topology.getRegion(id);
      const occ = this.occupancies.get(id);
      return {
        id,
        material: occ && occ.kind === 'solid' ? occ.material : null,
        occupancy: occ ?? null,
        authority: this.authorities.get(id) ?? null,
        locked: region?.locked ?? null,
        protectedVoid: region?.protectedVoid ?? null,
        semanticFamily: region?.semanticFamily ?? null,
        ring: region ? this.topology.getRegionOuterRingXZ(id) : null,
        visual: this.visuals.get(id) ?? null,
        collision: this.collisions.get(id) ?? null,
      };
    });
    return JSON.stringify(payload);
  }

  /* ─────────────────── interno ─────────────────── */

  /** Material sólido da região (undefined para vazios e desconhecidas). */
  private materialOf(id: RegionId): MaterialId | undefined {
    const occ = this.occupancies.get(id);
    return occ && occ.kind === 'solid' ? occ.material : undefined;
  }

  /**
   * Pares de fronteira com transição de material inválida (sobre o mapa
   * indicado — por omissão o estado comprometido atual). Base do validador
   * global e do aviso de criação incoerente.
   */
  private invalidBoundaryPairs(
    view?: Map<RegionId, RegionOccupancy>,
  ): Array<{ a: RegionId; b: RegionId; ma: MaterialId; mb: MaterialId }> {
    const occMap = view ?? this.occupancies;
    const mat = (id: RegionId): MaterialId | undefined => {
      const o = occMap.get(id);
      return o && o.kind === 'solid' ? o.material : undefined;
    };
    const out: Array<{ a: RegionId; b: RegionId; ma: MaterialId; mb: MaterialId }> = [];
    const seen = new Set<string>();
    for (const r of this.topology.getAllRegions()) {
      const ma = mat(r.id);
      if (!ma) continue;
      for (const n of this.topology.findEdgeNeighbors(r.id)) {
        const mb = mat(n);
        if (!mb) continue;
        const key = [r.id, n].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        if (!transitionAllowed(ma, mb)) out.push({ a: r.id, b: n, ma, mb });
      }
    }
    return out;
  }

  private finish(partial: Omit<OperationReport, 'opId'>): OperationReport {
    const report: OperationReport = {
      opId: `wb20-op-${++this.seq}`,
      ...partial,
    };
    this.lastReport = report;
    return report;
  }
}
