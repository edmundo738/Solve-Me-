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
import { computeImpact } from './impact';
import { planPlatform } from './platformPlan';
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

  constructor(options: WorldKernelOptions = {}) {
    this.seed = options.seed ?? 42;
    this.topology = new HalfEdgeTopology(options.bucketSizeMeters ?? 4.0);
  }

  /* ─────────────────── Criação / remoção (intenção) ─────────────────── */

  createRegion(spec: RegionSpec): OperationReport {
    const t0 = performance.now();
    const beforeIds = this.topology.getAllRegions().map((r) => r.id);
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

    return this.finish({
      intent: 'create_region',
      ok: true,
      affected: [region.id],
      preserved: beforeIds,
      propagationStoppedAt: [],
      costMs,
      explain: `Região "${region.id}" criada (${spec.material}, ${spec.ring.length} vértices, camada ${spec.layer ?? 0}); ${beforeIds.length} regiões existentes preservadas.`,
    });
  }

  removeRegion(
    regionId: RegionId,
    options: { intentional?: boolean } = {},
  ): OperationReport {
    const t0 = performance.now();
    const allBefore = this.topology.getAllRegions().map((r) => r.id);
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
    const neighbors = this.topology.findEdgeNeighbors(regionId);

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

    const afterIds = this.topology.getAllRegions().map((r) => r.id);
    return this.finish({
      intent: options.intentional === false ? 'remove_region' : 'remove_region_intencional',
      ok: true,
      affected: [regionId],
      preserved: afterIds,
      // Vizinhos tiveram fronteira alterada mas mantêm-se íntegros:
      // nada é reconstruído, nada é reenchido — o vazio é decisão.
      propagationStoppedAt: neighbors,
      costMs,
      explain: `Remoção ${options.intentional === false ? '' : 'intencional '}de "${regionId}": ${neighbors.length} vizinho(s) avaliado(s) e preservados sem reconstrução; vazio NÃO preenchido (auto-fill proibido).`,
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

    const before = new Map(this.materials);
    this.materials.set(regionId, material);
    const after = new Map(this.materials);

    const impact = computeImpact(this.topology, [regionId], before, after);
    const validation = this.topology.validateTopology();
    const costMs = performance.now() - t0;

    const preserved = allBefore.filter((id) => !impact.affected.includes(id));
    return this.finish({
      intent: 'assign_material',
      ok: validation.valid,
      reason: validation.valid ? undefined : 'TOPOLOGY_INVARIANT_FAILED',
      affected: impact.affected,
      preserved,
      propagationStoppedAt: impact.frontier,
      costMs,
      explain: `Material de "${regionId}" → ${material}. Consequências reais: ${impact.affected.length} região(ões) afetada(s); propagação parou em ${impact.frontier.length} fronteira(s) inalterada(s); ${preserved.length} intacta(s). Invariantes: ${validation.valid ? 'OK' : 'FALHAM'}.`,
    });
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
  ): CoAuthorResult {
    const t0 = performance.now();
    const neighborMaterials = this.topology
      .findEdgeNeighbors(regionId)
      .map((id) => this.materials.get(id))
      .filter((m): m is MaterialId => m !== undefined);

    const voidContext = options.voidContext ?? false;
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
    return result;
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

  validate(): TopologyValidationReport {
    return this.topology.validateTopology();
  }

  /** Alias explícito (mesmo contrato do backend) para uso em cenários/sensores. */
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
