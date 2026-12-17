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
  type CoAuthorInput,
  type CoAuthorResult,
} from './coAuthor';
import { planPlatform, strataForMaterial } from './platformPlan';

/** Materiais sólidos admitidos em adaptação automática (água = edição explícita). */
const ADAPT_CANDIDATES: MaterialId[] = ['grass', 'dirt', 'sand', 'stone'];
import type {
  CollisionShape,
  LogicalOccupancy,
  MaterialId,
  OperationReport,
  PlatformPlan,
  RegionRelations,
  RegionSpec,
  Selection,
  VisualGeometry,
} from './contracts';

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

  private readonly materials = new Map<RegionId, MaterialId>();
  private readonly visuals = new Map<RegionId, VisualGeometry>();
  private readonly collisions = new Map<RegionId, CollisionShape>();
  private seq = 0;
  private lastReport?: OperationReport;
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
    const beforeIds = this.topology.getAllRegions().map((r) => r.id);
    const stateBefore = this.stateSignature();
    const baseY = spec.baseY ?? 0;
    const topY = spec.topY ?? baseY + 1;

    const input: CreateRegionInput = {
      layer: spec.layer ?? 0,
      elevation: { baseY, topY },
      semanticFamily: spec.semanticFamily ?? spec.material,
      outerRing: spec.ring,
      holes: spec.holes,
      locked: spec.locked ?? false,
      origin: 'manual',
      protectedVoid: spec.protectedVoid ?? false,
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
    this.materials.set(region.id, spec.material);

    // Dependências INDIRETAS: vértices da nova região pousados no interior
    // de arestas existentes dividem essas arestas com os donos, e toda a
    // nova fronteira altera os vizinhos — todos mudaram de estado e têm de
    // constar como afetados (não "preservados").
    const changed = this.stateChangedAfter(stateBefore);
    const affected = [region.id, ...changed.all];
    const frontier = this.frontierFrom(affected);
    this.version++;

    const plan = planPlatform(this.topology, region.id, { material: spec.material });
    const visual: VisualGeometry = {
      regionId: region.id,
      overhangMeters: 'overhangMeters' in plan ? plan.overhangMeters : 0.35,
      strata: 'strata' in plan ? plan.strata : [],
      silhouetteSeed: 'silhouetteSeed' in plan ? plan.silhouetteSeed : 0,
    };
    this.visuals.set(region.id, visual);
    this.collisions.set(region.id, {
      regionId: region.id,
      walkableTop: spec.material !== 'water',
      baseY,
      topY,
      clearanceMeters: 1.5,
    });

    const preservedCount = beforeIds.filter((id) => !affected.includes(id)).length;
    const indirect =
      changed.ringSplit.length > 0
        ? `; dependência indireta: ${changed.ringSplit.join(', ')} tiveram arestas divididas`
        : changed.all.length > 0
          ? `; dependência indireta: ${changed.all.join(', ')} passaram a fazer fronteira`
          : '';
    return this.finish({
      intent: 'create_region',
      ok: true,
      affected,
      preserved: beforeIds.filter((id) => !affected.includes(id)),
      propagationStoppedAt: frontier,
      costMs,
      explain: `Região "${region.id}" criada (${spec.material}, ${spec.ring.length} vértices, camada ${spec.layer ?? 0})${indirect}; ${preservedCount} regiões existentes preservadas${frontier.length > 0 ? `; fronteira de paragem: ${frontier.join(', ')}` : ''}.`,
    });
  }

  removeRegion(
    regionId: RegionId,
    options: { intentional?: boolean } = {},
  ): OperationReport {
    const t0 = performance.now();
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

    this.materials.delete(regionId);
    this.visuals.delete(regionId);
    this.collisions.delete(regionId);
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
      costMs,
      explain: `Remoção ${options.intentional === false ? '' : 'intencional '}de "${regionId}": ${changedRemaining.length} vizinho(s) com estado fronteiriço alterado por dependência indireta; ${frontier.length} fronteira(s) avaliadas e inalteradas; nada é reconstruído — o vazio fica NÃO preenchido (auto-fill proibido).`,
    });
  }

  /* ─────────────────── Materiais / adaptação localizada ─────────────────── */

  assignMaterial(regionId: RegionId, material: MaterialId): OperationReport {
    const t0 = performance.now();
    const allBefore = this.topology.getAllRegions().map((r) => r.id);
    if (!this.topology.getRegion(regionId)) {
      return this.finish({
        intent: 'assign_material',
        ok: false,
        reason: 'NOT_FOUND',
        affected: [],
        preserved: allBefore,
        propagationStoppedAt: [],
        costMs: performance.now() - t0,
        explain: `Região "${regionId}" não encontrada — nada foi alterado.`,
      });
    }

    this.materials.set(regionId, material);
    this.version++;
    this.syncStrata(regionId, material);

    /* Cascata de ADAPTAÇÕES por dependências indiretas (WB20-03 —
       auditoria B): a mudança real do seed altera fronteiras; cada região
       atingida é REAVALIADA pela co-autoria e EFETIVAMENTE adaptada quando
       a composição ótima difere do estado atual; a cadeia para onde a
       consequência deixa de mudar estado (ou encontra região bloqueada).
       O seed nunca é re-adaptado (edição explícita do designer é final). */
    const affected = new Set<RegionId>([regionId]);
    const changed = new Set<RegionId>([regionId]);
    const adapted: RegionId[] = [];
    const stopped = new Set<RegionId>();
    const conflictNotes: string[] = [];
    const queue: RegionId[] = [regionId];

    while (queue.length > 0) {
      const cur = queue.shift() as RegionId;
      const curChanged = changed.has(cur);
      for (const n of this.topology.findEdgeNeighbors(cur)) {
        if (affected.has(n)) continue;
        if (!curChanged) {
          // `cur` foi avaliada mas NÃO mudou → a consequência não chega aqui
          stopped.add(n);
          continue;
        }
        // fronteira (cur,n) mudou de verdade → n é afetada e avaliada
        affected.add(n);
        queue.push(n);
        const regN = this.topology.getRegion(n);
        const curMat = this.materials.get(n);
        if (!regN || !curMat) {
          stopped.add(n);
          continue;
        }
        if (regN.locked || regN.protectedVoid) {
          stopped.add(n); // bloqueada: sem tocar — consequência para aqui
          continue;
        }
        const decision = this.adaptMaterialDecision(n, curMat);
        if (!decision.coherent) {
          stopped.add(n);
          conflictNotes.push(`${n}: ${decision.note ?? 'sem alternativa coerente'}`);
          continue;
        }
        if (decision.next !== curMat) {
          this.materials.set(n, decision.next);
          this.syncStrata(n, decision.next);
          adapted.push(n);
          changed.add(n);
        } else {
          stopped.add(n); // adaptação avaliada, sem mudança → cadeia termina
        }
      }
    }

    const validation = this.topology.validateTopology();
    const costMs = performance.now() - t0;
    const affectedList = [...affected];
    const preserved = allBefore.filter((id) => !affected.has(id));
    const adaptedDesc =
      adapted.length > 0
        ? adapted.map((id) => `${id}→${this.materials.get(id)}`).join(', ')
        : 'nenhuma (estado atual já era o ótimo)';
    const conflictDesc =
      conflictNotes.length > 0 ? ` Conflitos reportados: ${conflictNotes.join('; ')}.` : '';
    return this.finish({
      intent: 'assign_material',
      ok: validation.valid,
      reason: validation.valid ? undefined : 'TOPOLOGY_INVARIANT_FAILED',
      affected: affectedList,
      preserved,
      propagationStoppedAt: [...stopped],
      adapted,
      costMs,
      explain: `Material de "${regionId}" → ${material}. Adaptações em cascata: ${adaptedDesc}; consequências reais: ${affectedList.length} região(ões) afetada(s); propagação parou em ${stopped.size} (avaliação sem mudança ou fronteira inalterada); ${preserved.length} intacta(s). Invariantes: ${validation.valid ? 'OK' : 'FALHAM'}.${conflictDesc}`,
    });
  }

  /**
   * Decisão de adaptação de composição para uma região atingida pela
   * cascata: co-autoria determinística sobre os materiais SÓLIDOS (água
   * só entra por edição explícita do designer), com ESTABILIDADE — se o
   * material atual empatar no score com o melhor candidato, mantém-se.
   */
  private adaptMaterialDecision(
    regionId: RegionId,
    current: MaterialId,
  ): { next: MaterialId; coherent: boolean; note?: string } {
    const neighborMaterials = this.topology
      .findEdgeNeighbors(regionId)
      .map((id) => this.materials.get(id))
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

  /* ─────────────────── Sensores (§8.3) ─────────────────── */

  /** Diagnóstico de fronteiras: por que é que uma ligação é válida ou rejeitada. */
  evaluateBoundaries(regionId: RegionId): BoundaryCheck[] {
    const material = this.materials.get(regionId);
    if (!material) return [];
    const rule = DEFAULT_RULES.find((r) => r.id === 'material_transition');
    if (!rule) return [];
    return this.topology.findEdgeNeighbors(regionId).map((neighborId) => {
      const neighborMaterial = this.materials.get(neighborId);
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
  ): CoAuthorResult & { reason?: string } {
    const t0 = performance.now();
    const neighborMaterials = this.topology
      .findEdgeNeighbors(regionId)
      .map((id) => this.materials.get(id))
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
      alternatives: result.alternatives,
      explain: result.explain,
    });
    return { ...result, reason: result.coherent ? undefined : 'NO_COHERENT_ALTERNATIVE' };
  }

  /* ─────────────────── Plataforma (Frente B) ─────────────────── */

  planPlatform(
    regionId: RegionId,
  ): PlatformPlan | { ok: false; reason: string } {
    return planPlatform(this.topology, regionId);
  }

  /* ─────────────────── Acessos às três camadas ─────────────────── */

  getLogical(regionId: RegionId): LogicalOccupancy | undefined {
    const region = this.topology.getRegion(regionId);
    const material = this.materials.get(regionId);
    if (!region || !material) return undefined;
    return {
      regionId,
      layer: region.layer,
      material,
      semanticFamily: region.semanticFamily,
      locked: region.locked,
      protectedVoid: region.protectedVoid,
    };
  }

  getVisual(regionId: RegionId): VisualGeometry | undefined {
    return this.visuals.get(regionId);
  }

  getCollision(regionId: RegionId): CollisionShape | undefined {
    return this.collisions.get(regionId);
  }

  /* ─────────────────── Validação & determinismo ─────────────────── */

  /**
   * Validação SEMÂNTICA (separada da topológica — WB20-03 #4):
   * coerência entre os três estratos. A topologia pode estar perfeita
   * enquanto os estratos estão dessincronizados — por isso são relatórios
   * DISTINTOS e só o combinador `validate()` os funde em `valid`.
   */
  validateSemantics(): { valid: boolean; problems: string[] } {
    const problems: string[] = [];
    const materialIds = new Set(this.materials.keys());
    for (const id of materialIds) {
      const material = this.materials.get(id);
      if (!material) {
        problems.push(`${id}: sem material lógico`);
        continue;
      }
      const visual = this.visuals.get(id);
      const collision = this.collisions.get(id);
      if (!visual) {
        problems.push(`${id}: sem estrato visual`);
      } else if (
        JSON.stringify(visual.strata) !== JSON.stringify(strataForMaterial(material))
      ) {
        problems.push(`${id}: visual.strata dessincronizado do material lógico=${material}`);
      }
      if (!collision) {
        problems.push(`${id}: sem estrato de colisão`);
      } else if (collision.walkableTop !== (material !== 'water')) {
        problems.push(`${id}: walkableTop=${collision.walkableTop} incoerente com material=${material}`);
      }
    }
    for (const id of this.visuals.keys()) {
      if (!materialIds.has(id)) problems.push(`${id}: órfã no estrato visual`);
    }
    for (const id of this.collisions.keys()) {
      if (!materialIds.has(id)) problems.push(`${id}: órfã no estrato de colisão`);
    }
    // Auditoria (observação4a): o mapa lógico tem de cobrir TODAS as
    // regiões do DCEL — `topology` é público e uma região criada
    // direto no backend sem passar pelo kernel não pode passar despercebida.
    for (const r of this.topology.getAllRegions()) {
      if (!materialIds.has(r.id)) problems.push(`${r.id}: região DCEL sem material lógico`);
    }
    return { valid: problems.length === 0, problems };
  }

  /**
   * Validação COMBINADA: topológica (DCEL) + semântica (estratos).
   * Mantém o shape de `TopologyValidationReport` para compatibilidade
   * (`.valid`, `.regionCount`) mas `valid` exige AMBAS — e `.semantics`
   * deixa a separação explícita.
   */
  validate(): TopologyValidationReport & {
    semantics: { valid: boolean; problems: string[] };
  } {
    const topology = this.topology.validateTopology();
    const semantics = this.validateSemantics();
    return {
      ...topology,
      semantics,
      valid: topology.valid && semantics.valid,
    };
  }

  /** Alias explícito (mesmo contrato do backend): SÓ a topologia. */
  validateTopology(): TopologyValidationReport {
    return this.topology.validateTopology();
  }

  /** Snapshot determinístico do estado do kernel (para provas de preservação). */
  snapshotState(regionIds?: RegionId[]): string {
    const ids = (regionIds ?? [...this.materials.keys()]).sort();
    const payload = ids.map((id) => {
      const region = this.topology.getRegion(id);
      return {
        id,
        material: this.materials.get(id) ?? null,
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

  private finish(partial: Omit<OperationReport, 'opId'>): OperationReport {
    const report: OperationReport = {
      opId: `wb20-op-${++this.seq}`,
      ...partial,
    };
    this.lastReport = report;
    return report;
  }
}
