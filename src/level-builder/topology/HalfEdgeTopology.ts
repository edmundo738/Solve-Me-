import {
  classifyPointInPolygonWithHolesXZ,
  classifySegmentIntersectionXZ,
  computeRingAABB,
  isPointStrictlyOnSegmentXZ,
  normalizeRingWinding,
  signedAreaXZ,
  validateSimpleRingXZ,
} from './GeometryPredicates2D';
import type {
  AABB2D,
  BoundaryNeighborRelation,
  CreateRegionInput,
  HalfEdgeId,
  HalfEdgeLoopKind,
  NearbyRegionMatch,
  PointQueryHit,
  RegionId,
  SpatialHalfEdge,
  SpatialRegion,
  SpatialVertex,
  TopologyInvariantIssue,
  TopologyMutationResult,
  TopologyValidationReport,
  VertexId,
} from './HalfEdgeTypes';
import { AuxiliarySpatialIndex } from './SpatialIndex';
import {
  TOPOLOGY_TOLERANCE,
  distanceXZ,
  pointsCoincideXZ,
  quantizeCoordKey,
  type Vec2XZ,
} from './SpatialTolerance';

interface LoopSpec {
  kind: HalfEdgeLoopKind;
  index: number;
  ring: Vec2XZ[];
}

/**
 * Entrada do diário transacional para rollback O(k local) sem clonar o mundo inteiro.
 */
interface TransactionUndoLog {
  prevVertices: Map<VertexId, SpatialVertex | undefined>;
  prevEdges: Map<HalfEdgeId, SpatialHalfEdge | undefined>;
  prevRegions: Map<RegionId, SpatialRegion | undefined>;
  prevSpatialRegions: Set<RegionId>;
  prevCounters: { v: number; e: number; r: number };
}

/**
 * Subdivisão planar 2.5D em Half-Edge/DCEL leve com suporte a:
 *  - polígonos irregulares (triângulos, quads, pentágonos, polígonos arbitrários)
 *  - contornos interiores (furos / vazios protegidos)
 *  - camadas verticais (`layer`) sem contaminação horizontal entre camadas
 *  - arestas partilhadas conformes (divisão automática de T-junctions na fronteira)
 *  - transações atómicas O(k local) com rollback garantido e validador exaustivo.
 */
export class HalfEdgeTopology {
  private readonly vertices = new Map<VertexId, SpatialVertex>();
  private readonly edges = new Map<HalfEdgeId, SpatialHalfEdge>();
  private readonly regions = new Map<RegionId, SpatialRegion>();
  /** Índice auxiliar de vértices por camada: `${layer}:${quantizeCoordKey(x,z)}` -> VertexId */
  private readonly vertexLookup = new Map<string, VertexId>();
  private readonly spatialIndex: AuxiliarySpatialIndex;

  private nextVertexSeq = 1;
  private nextEdgeSeq = 1;
  private nextRegionSeq = 1;

  constructor(bucketSizeMeters = 4.0) {
    this.spatialIndex = new AuxiliarySpatialIndex(bucketSizeMeters);
  }

  public get vertexCount(): number {
    return this.vertices.size;
  }

  public get halfEdgeCount(): number {
    return this.edges.size;
  }

  public get regionCount(): number {
    return this.regions.size;
  }

  public getVertex(id: VertexId): SpatialVertex | undefined {
    return this.vertices.get(id);
  }

  public getHalfEdge(id: HalfEdgeId): SpatialHalfEdge | undefined {
    return this.edges.get(id);
  }

  public getRegion(id: RegionId): SpatialRegion | undefined {
    return this.regions.get(id);
  }

  public getAllRegions(): SpatialRegion[] {
    return Array.from(this.regions.values()).sort((a, b) => a.id.localeCompare(b.id));
  }

  public getAllVertices(): SpatialVertex[] {
    return Array.from(this.vertices.values()).sort((a, b) => a.id.localeCompare(b.id));
  }

  public getAllHalfEdges(): SpatialHalfEdge[] {
    return Array.from(this.edges.values()).sort((a, b) => a.id.localeCompare(b.id));
  }

  public getRegionsByLayer(layer: number): SpatialRegion[] {
    return this.getAllRegions().filter((r) => r.layer === layer);
  }

  public getCounters(): { nextVertexSeq: number; nextEdgeSeq: number; nextRegionSeq: number } {
    return {
      nextVertexSeq: this.nextVertexSeq,
      nextEdgeSeq: this.nextEdgeSeq,
      nextRegionSeq: this.nextRegionSeq,
    };
  }

  /**
   * Hidratação direta usada exclusivamente pela desserialização determinística.
   */
  public static fromRawSnapshot(snapshot: {
    vertices: SpatialVertex[];
    halfEdges: SpatialHalfEdge[];
    regions: SpatialRegion[];
    counters: { nextVertexSeq: number; nextEdgeSeq: number; nextRegionSeq: number };
    bucketSizeMeters?: number;
  }): HalfEdgeTopology {
    const topo = new HalfEdgeTopology(snapshot.bucketSizeMeters ?? 4.0);
    topo.nextVertexSeq = snapshot.counters.nextVertexSeq;
    topo.nextEdgeSeq = snapshot.counters.nextEdgeSeq;
    topo.nextRegionSeq = snapshot.counters.nextRegionSeq;

    for (const v of snapshot.vertices) {
      const copy: SpatialVertex = { ...v, incidentEdgeIds: [...v.incidentEdgeIds] };
      topo.vertices.set(copy.id, copy);
      topo.vertexLookup.set(`${copy.layer}:${quantizeCoordKey(copy.x, copy.z)}`, copy.id);
    }
    for (const e of snapshot.halfEdges) {
      topo.edges.set(e.id, { ...e });
    }
    for (const r of snapshot.regions) {
      const copy: SpatialRegion = {
        ...r,
        elevation: { ...r.elevation },
        holeLoopEdgeIds: [...r.holeLoopEdgeIds],
        metadata: r.metadata ? { ...r.metadata, tags: r.metadata.tags ? [...r.metadata.tags] : undefined } : undefined,
      };
      topo.regions.set(copy.id, copy);
    }
    for (const r of topo.regions.values()) {
      topo.refreshSpatialIndexForRegion(r.id);
    }
    return topo;
  }

  // ─── LEITURAS TOPOLÓGICAS & CONTORNOS ─────────────────────────────────────

  public getLoopEdges(startEdgeId: HalfEdgeId): SpatialHalfEdge[] {
    const result: SpatialHalfEdge[] = [];
    const seen = new Set<HalfEdgeId>();
    let currId: HalfEdgeId | undefined = startEdgeId;
    const limit = this.edges.size + 2;
    while (currId && !seen.has(currId) && result.length < limit) {
      const edge = this.edges.get(currId);
      if (!edge) break;
      seen.add(currId);
      result.push(edge);
      currId = edge.nextEdgeId;
      if (currId === startEdgeId) break;
    }
    return result;
  }

  public getRegionOuterEdges(regionId: RegionId): SpatialHalfEdge[] {
    const reg = this.regions.get(regionId);
    if (!reg) return [];
    return this.getLoopEdges(reg.outerLoopEdgeId);
  }

  public getRegionOuterVertices(regionId: RegionId): SpatialVertex[] {
    return this.getRegionOuterEdges(regionId)
      .map((e) => this.vertices.get(e.originVertexId))
      .filter((v): v is SpatialVertex => Boolean(v));
  }

  public getRegionOuterRingXZ(regionId: RegionId): Vec2XZ[] {
    return this.getRegionOuterVertices(regionId).map((v) => ({ x: v.x, z: v.z }));
  }

  public getRegionHolesRingsXZ(regionId: RegionId): Vec2XZ[][] {
    const reg = this.regions.get(regionId);
    if (!reg) return [];
    return reg.holeLoopEdgeIds.map((startId) =>
      this.getLoopEdges(startId)
        .map((e) => this.vertices.get(e.originVertexId))
        .filter((v): v is SpatialVertex => Boolean(v))
        .map((v) => ({ x: v.x, z: v.z }))
    );
  }

  public getExteriorBoundaryEdges(layer?: number): SpatialHalfEdge[] {
    const out: SpatialHalfEdge[] = [];
    for (const e of this.edges.values()) {
      if (e.twinEdgeId !== null || e.loopKind !== 'outer') continue;
      if (layer !== undefined) {
        const reg = this.regions.get(e.regionId);
        if (!reg || reg.layer !== layer) continue;
      }
      out.push(e);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  public getHoleBoundaryEdges(regionId?: RegionId): SpatialHalfEdge[] {
    const out: SpatialHalfEdge[] = [];
    for (const e of this.edges.values()) {
      if (e.twinEdgeId !== null || e.loopKind !== 'hole') continue;
      if (regionId !== undefined && e.regionId !== regionId) continue;
      out.push(e);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  public getSharedEdgesBetween(regionA: RegionId, regionB: RegionId): SpatialHalfEdge[] {
    const out: SpatialHalfEdge[] = [];
    for (const e of this.getAllRegionEdges(regionA)) {
      if (!e.twinEdgeId) continue;
      const twin = this.edges.get(e.twinEdgeId);
      if (twin && twin.regionId === regionB) out.push(e);
    }
    return out;
  }

  public findEdgeNeighbors(regionId: RegionId): RegionId[] {
    const neighbors = new Set<RegionId>();
    for (const e of this.getAllRegionEdges(regionId)) {
      if (!e.twinEdgeId) continue;
      const twin = this.edges.get(e.twinEdgeId);
      if (twin && twin.regionId !== regionId) {
        neighbors.add(twin.regionId);
      }
    }
    return Array.from(neighbors).sort();
  }

  /**
   * Regiões que partilham pelo menos um SpatialVertex com `regionId`,
   * EXCLUINDO as que partilham uma aresta (separação rigorosa aresta vs vértice).
   */
  public findVertexOnlyNeighbors(regionId: RegionId): RegionId[] {
    const edgeNeighbors = new Set(this.findEdgeNeighbors(regionId));
    const vertexNeighbors = new Set<RegionId>();
    const regionEdges = this.getAllRegionEdges(regionId);

    for (const e of regionEdges) {
      const v = this.vertices.get(e.originVertexId);
      if (!v) continue;
      for (const incId of v.incidentEdgeIds) {
        const inc = this.edges.get(incId);
        if (!inc || inc.regionId === regionId) continue;
        if (!edgeNeighbors.has(inc.regionId)) {
          vertexNeighbors.add(inc.regionId);
        }
      }
    }
    return Array.from(vertexNeighbors).sort();
  }

  public classifyRegionRelation(a: RegionId, b: RegionId): BoundaryNeighborRelation {
    if (this.findEdgeNeighbors(a).includes(b)) return 'edge_shared';
    if (this.findVertexOnlyNeighbors(a).includes(b)) return 'vertex_only';
    return 'nearby_disconnected';
  }

  // ─── CONSULTAS ESPACIAIS (DELEGANDO AO ÍNDICE AUXILIAR) ───────────────────

  public queryRegionAtPoint(x: number, z: number, layer = 0): PointQueryHit | null {
    return this.spatialIndex.queryPoint(x, z, layer);
  }

  public queryRegionsAtPointXZ(x: number, z: number): PointQueryHit[] {
    return this.spatialIndex.queryPointAllLayers(x, z);
  }

  public queryNearbyRegions(
    regionId: RegionId,
    radiusMeters: number,
    options?: { includeOtherLayers?: boolean }
  ): NearbyRegionMatch[] {
    return this.spatialIndex.queryNearbyRegions(
      regionId,
      radiusMeters,
      (otherId) => this.classifyRegionRelation(regionId, otherId),
      options
    );
  }

  public queryVerticallyOverlappingRegions(regionId: RegionId): RegionId[] {
    return this.spatialIndex
      .queryVerticallyOverlappingRegions(regionId)
      .map((r) => r.regionId);
  }

  public queryAffectedRegionsForVertex(vertexId: VertexId): RegionId[] {
    const v = this.vertices.get(vertexId);
    if (!v) return [];
    const direct = new Set<RegionId>();
    for (const eid of v.incidentEdgeIds) {
      const e = this.edges.get(eid);
      if (e) direct.add(e.regionId);
    }
    return Array.from(direct).sort();
  }

  // ─── TRANSAÇÕES & OPERAÇÕES LOCAIS ────────────────────────────────────────

  private beginTransaction(): TransactionUndoLog {
    return {
      prevVertices: new Map(),
      prevEdges: new Map(),
      prevRegions: new Map(),
      prevSpatialRegions: new Set(),
      prevCounters: {
        v: this.nextVertexSeq,
        e: this.nextEdgeSeq,
        r: this.nextRegionSeq,
      },
    };
  }

  private recordVertex(log: TransactionUndoLog, id: VertexId): void {
    if (log.prevVertices.has(id)) return;
    const existing = this.vertices.get(id);
    log.prevVertices.set(
      id,
      existing ? { ...existing, incidentEdgeIds: [...existing.incidentEdgeIds] } : undefined
    );
  }

  private recordEdge(log: TransactionUndoLog, id: HalfEdgeId): void {
    if (log.prevEdges.has(id)) return;
    const existing = this.edges.get(id);
    log.prevEdges.set(id, existing ? { ...existing } : undefined);
  }

  private recordRegion(log: TransactionUndoLog, id: RegionId): void {
    if (!log.prevRegions.has(id)) {
      const existing = this.regions.get(id);
      log.prevRegions.set(
        id,
        existing
          ? {
              ...existing,
              elevation: { ...existing.elevation },
              holeLoopEdgeIds: [...existing.holeLoopEdgeIds],
              metadata: existing.metadata ? { ...existing.metadata } : undefined,
            }
          : undefined
      );
    }
    log.prevSpatialRegions.add(id);
  }

  private rollbackTransaction(log: TransactionUndoLog): void {
    this.nextVertexSeq = log.prevCounters.v;
    this.nextEdgeSeq = log.prevCounters.e;
    this.nextRegionSeq = log.prevCounters.r;

    for (const [id, prev] of log.prevVertices) {
      const curr = this.vertices.get(id);
      if (curr) {
        this.vertexLookup.delete(`${curr.layer}:${quantizeCoordKey(curr.x, curr.z)}`);
      }
      if (!prev) {
        this.vertices.delete(id);
      } else {
        this.vertices.set(id, prev);
        this.vertexLookup.set(`${prev.layer}:${quantizeCoordKey(prev.x, prev.z)}`, prev.id);
      }
    }

    for (const [id, prev] of log.prevEdges) {
      if (!prev) this.edges.delete(id);
      else this.edges.set(id, prev);
    }

    for (const [id, prev] of log.prevRegions) {
      if (!prev) this.regions.delete(id);
      else this.regions.set(id, prev);
    }

    for (const regId of log.prevSpatialRegions) {
      if (this.regions.has(regId)) {
        this.refreshSpatialIndexForRegion(regId);
      } else {
        this.spatialIndex.removeRegion(regId);
      }
    }
  }

  /**
   * Cria e insere uma nova região poligonal 2.5D de forma transacional.
   * Resolve automaticamente vértices partilhados, divisões de arestas colineares na fronteira
   * (prevenção de T-junctions) e emparelhamento recíproco de `twinEdgeId`.
   */
  public createRegion(input: CreateRegionInput): TopologyMutationResult<SpatialRegion> {
    const layer = input.layer ?? 0;
    if (!Number.isInteger(layer)) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        reason: `Camada vertical deve ser inteira (recebeu ${layer})`,
        affectedRegionIds: [],
      };
    }

    const baseY = input.elevation?.baseY ?? layer * 1.0;
    const topY = input.elevation?.topY ?? baseY + 0.5;
    if (!Number.isFinite(baseY) || !Number.isFinite(topY) || topY < baseY) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        reason: `Elevação 2.5D inválida: baseY=${baseY}, topY=${topY}`,
        affectedRegionIds: [],
      };
    }

    const regionId = input.id ?? this.allocRegionId();
    if (this.regions.has(regionId)) {
      return {
        ok: false,
        code: 'DUPLICATE_ID',
        reason: `Já existe uma região com id "${regionId}"`,
        affectedRegionIds: [],
      };
    }

    // 1. Valida contorno exterior
    const outerCheck = validateSimpleRingXZ(input.outerRing);
    if (!outerCheck.valid) {
      return {
        ok: false,
        code: outerCheck.reason?.includes('Autointerseção')
          ? 'SELF_INTERSECTION'
          : outerCheck.reason?.includes('área')
            ? 'DEGENERATE_AREA'
            : 'DEGENERATE_EDGE',
        reason: outerCheck.reason,
        affectedRegionIds: [],
      };
    }
    const outerCCW = normalizeRingWinding(input.outerRing, 'ccw');

    // 2. Valida furos / contornos interiores
    const holesInput = input.holes ?? [];
    const holesCW: Vec2XZ[][] = [];
    for (let hIdx = 0; hIdx < holesInput.length; hIdx++) {
      const hole = holesInput[hIdx];
      const hCheck = validateSimpleRingXZ(hole);
      if (!hCheck.valid) {
        return {
          ok: false,
          code: 'INVALID_HOLE',
          reason: `Furo #${hIdx} inválido: ${hCheck.reason}`,
          affectedRegionIds: [],
        };
      }
      const holeCW = normalizeRingWinding(hole, 'cw');
      // Todos os vértices do furo devem estar estritamente no interior do contorno exterior
      for (let vi = 0; vi < holeCW.length; vi++) {
        const st = classifyPointInPolygonWithHolesXZ(holeCW[vi], outerCCW, []);
        if (st !== 'interior') {
          return {
            ok: false,
            code: 'INVALID_HOLE',
            reason: `Furo #${hIdx} não está estritamente contido no interior da região`,
            affectedRegionIds: [],
          };
        }
      }
      // Nenhuma aresta do furo pode tocar ou cruzar o contorno exterior ou outro furo
      for (let i = 0; i < holeCW.length; i++) {
        const ha = holeCW[i];
        const hb = holeCW[(i + 1) % holeCW.length];
        for (let j = 0; j < outerCCW.length; j++) {
          const oa = outerCCW[j];
          const ob = outerCCW[(j + 1) % outerCCW.length];
          if (classifySegmentIntersectionXZ(ha, hb, oa, ob) !== 'disjoint') {
            return {
              ok: false,
              code: 'INVALID_HOLE',
              reason: `Furo #${hIdx} interseta ou toca o contorno exterior`,
              affectedRegionIds: [],
            };
          }
        }
        for (let prevIdx = 0; prevIdx < holesCW.length; prevIdx++) {
          const prevHole = holesCW[prevIdx];
          for (let j = 0; j < prevHole.length; j++) {
            const pa = prevHole[j];
            const pb = prevHole[(j + 1) % prevHole.length];
            if (classifySegmentIntersectionXZ(ha, hb, pa, pb) !== 'disjoint') {
              return {
                ok: false,
                code: 'INVALID_HOLE',
                reason: `Furo #${hIdx} interseta o furo #${prevIdx}`,
                affectedRegionIds: [],
              };
            }
          }
          if (classifyPointInPolygonWithHolesXZ(ha, prevHole, []) !== 'outside') {
            return {
              ok: false,
              code: 'INVALID_HOLE',
              reason: `Furo #${hIdx} está contido dentro do furo #${prevIdx}`,
              affectedRegionIds: [],
            };
          }
          if (classifyPointInPolygonWithHolesXZ(prevHole[0], holeCW, []) !== 'outside') {
            return {
              ok: false,
              code: 'INVALID_HOLE',
              reason: `Furo #${prevIdx} está contido dentro do furo #${hIdx}`,
              affectedRegionIds: [],
            };
          }
        }
      }
      holesCW.push(holeCW);
    }

    // 3. Candidatos na mesma camada que intersetam AABB expandida
    const newAABB = computeRingAABB(outerCCW);
    const expandedAABB: AABB2D = {
      minX: newAABB.minX - TOPOLOGY_TOLERANCE.collinearDistanceMeters * 2,
      minZ: newAABB.minZ - TOPOLOGY_TOLERANCE.collinearDistanceMeters * 2,
      maxX: newAABB.maxX + TOPOLOGY_TOLERANCE.collinearDistanceMeters * 2,
      maxZ: newAABB.maxZ + TOPOLOGY_TOLERANCE.collinearDistanceMeters * 2,
    };
    const nearbyIds = this.spatialIndex.queryCandidatesInAABB(expandedAABB, layer);

    // Verifica conflito de sobreposição interior antes de iniciar mutações
    // (permite contacto fronteiriço parcial em sentidos opostos antes do split 4a/4b)
    const overlapErr = this.checkNonOverlapOnLayer(
      outerCCW,
      holesCW,
      nearbyIds,
      undefined,
      { allowOppositeCollinearPartialEdge: true }
    );
    if (overlapErr) {
      return {
        ok: false,
        code: 'OVERLAP_CONFLICT',
        reason: overlapErr,
        affectedRegionIds: [],
      };
    }

    // 4. Transação com diário de rollback O(k local)
    const log = this.beginTransaction();
    const touchedNeighbors = new Set<RegionId>();

    try {
      // 4a. Subdivide arestas fronteiriças existentes (twin === null) onde algum novo vértice assenta
      const allNewPoints: Vec2XZ[] = [...outerCCW, ...holesCW.flat()];
      for (const np of allNewPoints) {
        for (const nid of nearbyIds) {
          const boundaryEdges = this.getAllRegionEdges(nid).filter((e) => e.twinEdgeId === null);
          for (const be of boundaryEdges) {
            const vA = this.vertices.get(be.originVertexId);
            const nextE = this.edges.get(be.nextEdgeId);
            const vB = nextE ? this.vertices.get(nextE.originVertexId) : undefined;
            if (!vA || !vB) continue;
            const check = isPointStrictlyOnSegmentXZ(np, vA, vB);
            if (check.onSegment) {
              const splitRes = this.splitEdgeInternal(be.id, np, log);
              if (!splitRes.ok) {
                this.rollbackTransaction(log);
                return {
                  ok: false,
                  code: splitRes.code ?? 'TOPOLOGY_INVARIANT_FAILED',
                  reason: splitRes.reason,
                  affectedRegionIds: [],
                };
              }
              touchedNeighbors.add(nid);
              break;
            }
          }
        }
      }

      // 4b. Subdivide arestas dos anéis novos quando passam por vértices existentes na mesma camada
      const existingBoundaryVerts = this.collectBoundaryVerticesInAABB(expandedAABB, layer);
      const refinedOuter = this.subdivideRingAtExistingVertices(outerCCW, existingBoundaryVerts);
      const refinedHoles = holesCW.map((h) =>
        this.subdivideRingAtExistingVertices(h, existingBoundaryVerts)
      );

      const loopSpecs: LoopSpec[] = [
        { kind: 'outer', index: 0, ring: refinedOuter },
        ...refinedHoles.map((ring, idx) => ({ kind: 'hole' as const, index: idx, ring })),
      ];

      // 4c. Cria região, vértices (com snap na camada) e semi-arestas
      this.recordRegion(log, regionId);
      const holeEdgeStarts: HalfEdgeId[] = [];
      let outerStartEdgeId = '';

      for (const loop of loopSpecs) {
        const ringVertIds: VertexId[] = [];
        for (const pt of loop.ring) {
          const vid = this.getOrCreateVertex(layer, pt, log);
          ringVertIds.push(vid);
        }

        const edgeIds: HalfEdgeId[] = [];
        for (let i = 0; i < ringVertIds.length; i++) {
          const eid = this.allocEdgeId();
          edgeIds.push(eid);
          this.recordEdge(log, eid);
        }

        for (let i = 0; i < ringVertIds.length; i++) {
          const eid = edgeIds[i];
          const originId = ringVertIds[i];
          const destId = ringVertIds[(i + 1) % ringVertIds.length];
          const nextId = edgeIds[(i + 1) % ringVertIds.length];
          const prevId = edgeIds[(i - 1 + ringVertIds.length) % ringVertIds.length];

          // Procura gémea oposta destId -> originId na mesma camada
          const twin = this.findMatchingOppositeHalfEdge(originId, destId);
          if (twin) {
            if (twin.twinEdgeId !== null) {
              throw new Error(
                `Aresta partilhada (${originId}->${destId}) já tem gémea ligada em "${twin.regionId}"`
              );
            }
            this.recordEdge(log, twin.id);
            twin.twinEdgeId = eid;
            touchedNeighbors.add(twin.regionId);
          }

          const newEdge: SpatialHalfEdge = {
            id: eid,
            regionId,
            loopKind: loop.kind,
            loopIndex: loop.index,
            originVertexId: originId,
            twinEdgeId: twin ? twin.id : null,
            nextEdgeId: nextId,
            prevEdgeId: prevId,
          };
          this.edges.set(eid, newEdge);

          const originV = this.vertices.get(originId)!;
          this.recordVertex(log, originId);
          originV.incidentEdgeIds.push(eid);
          originV.incidentEdgeIds.sort();
        }

        if (loop.kind === 'outer') outerStartEdgeId = edgeIds[0];
        else holeEdgeStarts.push(edgeIds[0]);
      }

      const region: SpatialRegion = {
        id: regionId,
        layer,
        elevation: { baseY, topY },
        semanticFamily: input.semanticFamily ?? 'generic',
        outerLoopEdgeId: outerStartEdgeId,
        holeLoopEdgeIds: holeEdgeStarts,
        locked: input.locked ?? false,
        origin: input.origin ?? 'manual',
        protectedVoid: input.protectedVoid ?? false,
        seed: input.seed ?? 0,
        metadata: input.metadata ? { ...input.metadata } : undefined,
      };
      this.regions.set(regionId, region);
      this.refreshSpatialIndexForRegion(regionId);
      for (const nid of touchedNeighbors) {
        this.refreshSpatialIndexForRegion(nid);
      }

      // Validação local + invariantes dos afetados
      const checkSet = new Set<RegionId>([regionId, ...touchedNeighbors]);
      const invariantCheck = this.validateRegionsSubset(checkSet);
      if (!invariantCheck.valid) {
        this.rollbackTransaction(log);
        return {
          ok: false,
          code: 'TOPOLOGY_INVARIANT_FAILED',
          reason: invariantCheck.issues[0]?.message ?? 'Violação de invariante topológica',
          affectedRegionIds: [],
        };
      }

      return {
        ok: true,
        value: region,
        affectedRegionIds: Array.from(checkSet).sort(),
      };
    } catch (err) {
      this.rollbackTransaction(log);
      return {
        ok: false,
        code: 'OVERLAP_CONFLICT',
        reason: err instanceof Error ? err.message : 'Erro inesperado ao criar região',
        affectedRegionIds: [],
      };
    }
  }

  /**
   * Divide uma semi-aresta (e a sua gémea, se existir) inserindo um novo vértice no segmento.
   * Mantém a geometria poligonal exata e preserva invariantes DCEL de ambos os lados.
   */
  public splitEdge(
    halfEdgeId: HalfEdgeId,
    splitPoint?: Vec2XZ,
    options?: { respectLocks?: boolean }
  ): TopologyMutationResult<{ vertexId: VertexId; createdEdgeIds: HalfEdgeId[] }> {
    const edge = this.edges.get(halfEdgeId);
    if (!edge) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        reason: `Semi-aresta "${halfEdgeId}" não encontrada`,
        affectedRegionIds: [],
      };
    }

    const respectLocks = options?.respectLocks ?? true;
    const regA = this.regions.get(edge.regionId);
    const twin = edge.twinEdgeId ? this.edges.get(edge.twinEdgeId) : undefined;
    const regB = twin ? this.regions.get(twin.regionId) : undefined;

    if (respectLocks && (regA?.locked || regB?.locked)) {
      return {
        ok: false,
        code: 'LOCKED_PROTECTED',
        reason: `Região protegida (locked) impede divisão da aresta "${halfEdgeId}"`,
        affectedRegionIds: [],
      };
    }

    const log = this.beginTransaction();
    const res = this.splitEdgeInternal(halfEdgeId, splitPoint, log);
    if (!res.ok || !res.value) {
      this.rollbackTransaction(log);
      return {
        ok: false,
        code: res.code ?? 'INVALID_SPLIT_POINT',
        reason: res.reason,
        affectedRegionIds: [],
      };
    }

    const affected = [edge.regionId, ...(regB ? [regB.id] : [])].sort();
    for (const rid of affected) {
      this.refreshSpatialIndexForRegion(rid);
    }

    const inv = this.validateRegionsSubset(new Set(affected));
    if (!inv.valid) {
      this.rollbackTransaction(log);
      return {
        ok: false,
        code: 'TOPOLOGY_INVARIANT_FAILED',
        reason: inv.issues[0]?.message ?? 'Falha de invariante após divisão de aresta',
        affectedRegionIds: [],
      };
    }

    return {
      ok: true,
      value: res.value,
      affectedRegionIds: affected,
    };
  }

  /**
   * Move um vértice na sua camada vertical, validando todas as regiões incidentes
   * (sem autointerseção, sem inversão de área, sem sobreposição, respeitando `locked`).
   * Regiões não incidentes permanecem intactas.
   */
  public moveVertex(
    vertexId: VertexId,
    newPos: Vec2XZ,
    options?: { respectLocks?: boolean }
  ): TopologyMutationResult<SpatialVertex> {
    const v = this.vertices.get(vertexId);
    if (!v) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        reason: `Vértice "${vertexId}" não encontrado`,
        affectedRegionIds: [],
      };
    }
    if (!Number.isFinite(newPos.x) || !Number.isFinite(newPos.z)) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        reason: 'Posição destino contém coordenadas não-finitas',
        affectedRegionIds: [],
      };
    }

    const affectedIds = this.queryAffectedRegionsForVertex(vertexId);
    const respectLocks = options?.respectLocks ?? true;
    if (respectLocks) {
      for (const rid of affectedIds) {
        if (this.regions.get(rid)?.locked) {
          return {
            ok: false,
            code: 'LOCKED_PROTECTED',
            reason: `Região "${rid}" está bloqueada (locked) e impede mover o vértice "${vertexId}"`,
            affectedRegionIds: [],
          };
        }
      }
    }

    // Não permitir colisão com outro vértice existente na mesma camada
    for (const other of this.vertices.values()) {
      if (other.id === vertexId || other.layer !== v.layer) continue;
      if (pointsCoincideXZ(other, newPos, TOPOLOGY_TOLERANCE.edgeMinLengthMeters)) {
        return {
          ok: false,
          code: 'DEGENERATE_EDGE',
          reason: `Mover vértice para (${newPos.x}, ${newPos.z}) colide com o vértice existente "${other.id}"`,
          affectedRegionIds: [],
        };
      }
    }

    const log = this.beginTransaction();
    this.recordVertex(log, vertexId);

    this.vertexLookup.delete(`${v.layer}:${quantizeCoordKey(v.x, v.z)}`);
    v.x = newPos.x;
    v.z = newPos.z;
    this.vertexLookup.set(`${v.layer}:${quantizeCoordKey(v.x, v.z)}`, v.id);

    for (const rid of affectedIds) {
      this.recordRegion(log, rid);
      this.refreshSpatialIndexForRegion(rid);
    }

    // Validação geométrica e topológica das regiões incidentes + adjacência na mesma camada
    const check = this.validateMovedRegions(affectedIds, v.layer);
    if (!check.ok) {
      this.rollbackTransaction(log);
      return {
        ok: false,
        code: check.code,
        reason: check.reason,
        affectedRegionIds: [],
      };
    }

    return {
      ok: true,
      value: { ...v, incidentEdgeIds: [...v.incidentEdgeIds] },
      affectedRegionIds: affectedIds,
    };
  }

  /**
   * Remove uma região da topologia, desligando todas as arestas gémeas dos vizinhos
   * e limpando vértices órfãos, sem corromper nem re-identificar as regiões restantes.
   */
  public removeRegion(
    regionId: RegionId,
    options?: { respectLocks?: boolean }
  ): TopologyMutationResult<void> {
    const reg = this.regions.get(regionId);
    if (!reg) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        reason: `Região "${regionId}" não encontrada`,
        affectedRegionIds: [],
      };
    }
    const respectLocks = options?.respectLocks ?? true;
    if (respectLocks && reg.locked) {
      return {
        ok: false,
        code: 'LOCKED_PROTECTED',
        reason: `Região "${regionId}" está bloqueada (locked) e não pode ser removida`,
        affectedRegionIds: [],
      };
    }

    const log = this.beginTransaction();
    const neighborIds = new Set<RegionId>();
    const allEdges = this.getAllRegionEdges(regionId);
    const touchedVertices = new Set<VertexId>();

    this.recordRegion(log, regionId);

    for (const e of allEdges) {
      this.recordEdge(log, e.id);
      touchedVertices.add(e.originVertexId);
      if (e.twinEdgeId) {
        const twin = this.edges.get(e.twinEdgeId);
        if (twin) {
          this.recordEdge(log, twin.id);
          twin.twinEdgeId = null;
          neighborIds.add(twin.regionId);
        }
      }
      const origV = this.vertices.get(e.originVertexId);
      if (origV) {
        this.recordVertex(log, origV.id);
        origV.incidentEdgeIds = origV.incidentEdgeIds.filter((id) => id !== e.id);
      }
      this.edges.delete(e.id);
    }

    this.regions.delete(regionId);
    this.spatialIndex.removeRegion(regionId);

    // Remove vértices que ficaram completamente órfãos
    for (const vid of touchedVertices) {
      const v = this.vertices.get(vid);
      if (v && v.incidentEdgeIds.length === 0) {
        this.recordVertex(log, vid);
        this.vertexLookup.delete(`${v.layer}:${quantizeCoordKey(v.x, v.z)}`);
        this.vertices.delete(vid);
      }
    }

    const affected = Array.from(neighborIds).sort();
    const inv = this.validateRegionsSubset(neighborIds);
    if (!inv.valid) {
      this.rollbackTransaction(log);
      return {
        ok: false,
        code: 'TOPOLOGY_INVARIANT_FAILED',
        reason: inv.issues[0]?.message ?? 'Falha de invariante ao remover região',
        affectedRegionIds: [],
      };
    }

    return {
      ok: true,
      affectedRegionIds: affected,
    };
  }

  public setRegionLocked(regionId: RegionId, locked: boolean): boolean {
    const reg = this.regions.get(regionId);
    if (!reg) return false;
    reg.locked = locked;
    return true;
  }

  // ─── VALIDADOR EXAUSTIVO DE INVARIANTES ───────────────────────────────────

  public validateTopology(): TopologyValidationReport {
    const issues: TopologyInvariantIssue[] = [];
    const seenInLoops = new Set<HalfEdgeId>();

    // 1. Invariantes estruturais de HalfEdge
    for (const e of this.edges.values()) {
      if (!this.vertices.has(e.originVertexId)) {
        issues.push({
          code: 'MISSING_ORIGIN_VERTEX',
          message: `Semi-aresta "${e.id}" aponta para vértice inexistente "${e.originVertexId}"`,
          entityIds: [e.id, e.originVertexId],
        });
      }
      if (!this.regions.has(e.regionId)) {
        issues.push({
          code: 'MISSING_REGION',
          message: `Semi-aresta "${e.id}" pertence a região inexistente "${e.regionId}"`,
          entityIds: [e.id, e.regionId],
        });
      }
      const next = this.edges.get(e.nextEdgeId);
      const prev = this.edges.get(e.prevEdgeId);
      if (!next || next.prevEdgeId !== e.id) {
        issues.push({
          code: 'BROKEN_NEXT_PREV',
          message: `Ligação next/prev inconsistente em "${e.id}" -> "${e.nextEdgeId}"`,
          entityIds: [e.id, e.nextEdgeId],
        });
      }
      if (!prev || prev.nextEdgeId !== e.id) {
        issues.push({
          code: 'BROKEN_PREV_NEXT',
          message: `Ligação prev/next inconsistente em "${e.id}" <- "${e.prevEdgeId}"`,
          entityIds: [e.id, e.prevEdgeId],
        });
      }

      if (e.twinEdgeId !== null) {
        const twin = this.edges.get(e.twinEdgeId);
        if (!twin) {
          issues.push({
            code: 'MISSING_TWIN',
            message: `Semi-aresta "${e.id}" aponta para gémea inexistente "${e.twinEdgeId}"`,
            entityIds: [e.id, e.twinEdgeId],
          });
        } else {
          if (twin.twinEdgeId !== e.id) {
            issues.push({
              code: 'NON_RECIPROCAL_TWIN',
              message: `Gémeas não recíprocas entre "${e.id}" e "${twin.id}"`,
              entityIds: [e.id, twin.id],
            });
          }
          if (twin.regionId === e.regionId) {
            issues.push({
              code: 'SELF_TWIN_REGION',
              message: `Semi-aresta "${e.id}" tem gémea na mesma região "${e.regionId}"`,
              entityIds: [e.id, twin.id],
            });
          }
          const eDest = next?.originVertexId;
          const twinNext = this.edges.get(twin.nextEdgeId);
          const twinDest = twinNext?.originVertexId;
          if (twin.originVertexId !== eDest || twinDest !== e.originVertexId) {
            issues.push({
              code: 'TWIN_VERTEX_MISMATCH',
              message: `Gémeas "${e.id}" e "${twin.id}" não têm extremidades opostas coincidentes`,
              entityIds: [e.id, twin.id],
            });
          }
          const regA = this.regions.get(e.regionId);
          const regB = this.regions.get(twin.regionId);
          if (regA && regB && regA.layer !== regB.layer) {
            issues.push({
              code: 'CROSS_LAYER_TWIN',
              message: `Gémeas horizontais entre camadas distintas (${regA.layer} vs ${regB.layer})`,
              entityIds: [e.id, twin.id],
            });
          }
        }
      }

      // Comprimento da aresta
      if (next) {
        const vA = this.vertices.get(e.originVertexId);
        const vB = this.vertices.get(next.originVertexId);
        if (vA && vB && distanceXZ(vA, vB) < TOPOLOGY_TOLERANCE.edgeMinLengthMeters) {
          issues.push({
            code: 'DEGENERATE_EDGE_LENGTH',
            message: `Aresta "${e.id}" com comprimento inferior ao mínimo (${distanceXZ(vA, vB).toFixed(6)}m)`,
            entityIds: [e.id],
          });
        }
      }
    }

    // 2. Invariantes de vértices (incidentEdgeIds exatos)
    for (const v of this.vertices.values()) {
      for (const eid of v.incidentEdgeIds) {
        const e = this.edges.get(eid);
        if (!e || e.originVertexId !== v.id) {
          issues.push({
            code: 'STALE_INCIDENT_EDGE',
            message: `Vértice "${v.id}" lista semi-aresta inválida "${eid}"`,
            entityIds: [v.id, eid],
          });
        }
      }
    }
    for (const e of this.edges.values()) {
      const v = this.vertices.get(e.originVertexId);
      if (v && !v.incidentEdgeIds.includes(e.id)) {
        issues.push({
          code: 'MISSING_INCIDENT_EDGE',
          message: `Vértice "${v.id}" não regista semi-aresta de saída "${e.id}"`,
          entityIds: [v.id, e.id],
        });
      }
    }

    // 3. Fecho dos contornos, orientação e validade poligonal por região
    for (const reg of this.regions.values()) {
      const outer = this.getLoopEdges(reg.outerLoopEdgeId);
      if (outer.length < 3 || outer[outer.length - 1]?.nextEdgeId !== reg.outerLoopEdgeId) {
        issues.push({
          code: 'UNCLOSED_OUTER_LOOP',
          message: `Contorno exterior da região "${reg.id}" não fecha corretamente`,
          entityIds: [reg.id],
        });
      } else {
        for (const e of outer) seenInLoops.add(e.id);
        const pts = outer.map((e) => this.vertices.get(e.originVertexId)!).filter(Boolean);
        const area = signedAreaXZ(pts);
        if (area < TOPOLOGY_TOLERANCE.areaMinSqMeters) {
          issues.push({
            code: 'INVALID_OUTER_WINDING_OR_AREA',
            message: `Contorno exterior de "${reg.id}" tem área assinada inválida (${area.toFixed(5)} m²)`,
            entityIds: [reg.id],
          });
        }
        const check = validateSimpleRingXZ(pts);
        if (!check.valid) {
          issues.push({
            code: 'INVALID_OUTER_RING',
            message: `Região "${reg.id}" contorno exterior inválido: ${check.reason}`,
            entityIds: [reg.id],
          });
        }
      }

      for (const hStart of reg.holeLoopEdgeIds) {
        const hole = this.getLoopEdges(hStart);
        if (hole.length < 3 || hole[hole.length - 1]?.nextEdgeId !== hStart) {
          issues.push({
            code: 'UNCLOSED_HOLE_LOOP',
            message: `Contorno interior da região "${reg.id}" não fecha corretamente`,
            entityIds: [reg.id, hStart],
          });
        } else {
          for (const e of hole) seenInLoops.add(e.id);
          const pts = hole.map((e) => this.vertices.get(e.originVertexId)!).filter(Boolean);
          const area = signedAreaXZ(pts);
          if (area > -TOPOLOGY_TOLERANCE.areaMinSqMeters) {
            issues.push({
              code: 'INVALID_HOLE_WINDING_OR_AREA',
              message: `Furo de "${reg.id}" tem orientação/área inválida (${area.toFixed(5)} m²)`,
              entityIds: [reg.id, hStart],
            });
          }
        }
      }
    }

    // 4. Nenhuma semi-aresta órfã fora de loops
    for (const eid of this.edges.keys()) {
      if (!seenInLoops.has(eid)) {
        issues.push({
          code: 'ORPHAN_HALF_EDGE',
          message: `Semi-aresta "${eid}" não pertence a nenhum contorno de região`,
          entityIds: [eid],
        });
      }
    }

    // 5. Sem sobreposição entre regiões na mesma camada
    const regionsByLayer = new Map<number, RegionId[]>();
    for (const r of this.regions.values()) {
      const list = regionsByLayer.get(r.layer) ?? [];
      list.push(r.id);
      regionsByLayer.set(r.layer, list);
    }
    for (const [layer, ids] of regionsByLayer) {
      for (const idA of ids) {
        const outerA = this.getRegionOuterRingXZ(idA);
        const holesA = this.getRegionHolesRingsXZ(idA);
        const aabbA = computeRingAABB(outerA);
        const candidates = this.spatialIndex.queryCandidatesInAABB(aabbA, layer);
        for (const idB of candidates) {
          if (idB <= idA) continue;
          const overlap = this.checkNonOverlapPair(
            outerA,
            holesA,
            this.getRegionOuterRingXZ(idB),
            this.getRegionHolesRingsXZ(idB),
            idB
          );
          if (overlap) {
            issues.push({
              code: 'SAME_LAYER_OVERLAP',
              message: `Sobreposição na camada ${layer} entre "${idA}" e "${idB}": ${overlap}`,
              entityIds: [idA, idB],
            });
          }
        }
      }
    }

    return {
      valid: issues.length === 0,
      regionCount: this.regions.size,
      vertexCount: this.vertices.size,
      halfEdgeCount: this.edges.size,
      issues,
    };
  }

  // ─── HELPERS INTERNOS DE TRANSAÇÃO & SUBDIVISÃO ───────────────────────────

  private allocVertexId(): VertexId {
    let id = `v_${String(this.nextVertexSeq++).padStart(5, '0')}`;
    while (this.vertices.has(id)) {
      id = `v_${String(this.nextVertexSeq++).padStart(5, '0')}`;
    }
    return id;
  }

  private allocEdgeId(): HalfEdgeId {
    let id = `he_${String(this.nextEdgeSeq++).padStart(5, '0')}`;
    while (this.edges.has(id)) {
      id = `he_${String(this.nextEdgeSeq++).padStart(5, '0')}`;
    }
    return id;
  }

  private allocRegionId(): RegionId {
    let id = `reg_${String(this.nextRegionSeq++).padStart(5, '0')}`;
    while (this.regions.has(id)) {
      id = `reg_${String(this.nextRegionSeq++).padStart(5, '0')}`;
    }
    return id;
  }

  private getAllRegionEdges(regionId: RegionId): SpatialHalfEdge[] {
    const reg = this.regions.get(regionId);
    if (!reg) return [];
    const out = [...this.getLoopEdges(reg.outerLoopEdgeId)];
    for (const h of reg.holeLoopEdgeIds) {
      out.push(...this.getLoopEdges(h));
    }
    return out;
  }

  private getOrCreateVertex(layer: number, pt: Vec2XZ, log: TransactionUndoLog): VertexId {
    const key = `${layer}:${quantizeCoordKey(pt.x, pt.z)}`;
    const exact = this.vertexLookup.get(key);
    if (exact && this.vertices.has(exact)) return exact;

    for (const v of this.vertices.values()) {
      if (v.layer === layer && pointsCoincideXZ(v, pt, TOPOLOGY_TOLERANCE.vertexSnapMeters)) {
        return v.id;
      }
    }

    const vid = this.allocVertexId();
    this.recordVertex(log, vid);
    const created: SpatialVertex = {
      id: vid,
      layer,
      x: pt.x,
      z: pt.z,
      incidentEdgeIds: [],
    };
    this.vertices.set(vid, created);
    this.vertexLookup.set(key, vid);
    return vid;
  }

  private findMatchingOppositeHalfEdge(
    originId: VertexId,
    destId: VertexId
  ): SpatialHalfEdge | null {
    const destV = this.vertices.get(destId);
    if (!destV) return null;
    const candidates: SpatialHalfEdge[] = [];
    for (const eid of destV.incidentEdgeIds) {
      const e = this.edges.get(eid);
      if (!e) continue;
      const next = this.edges.get(e.nextEdgeId);
      if (next && next.originVertexId === originId) {
        candidates.push(e);
      }
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.id.localeCompare(b.id));
    return candidates[0];
  }

  private splitEdgeInternal(
    halfEdgeId: HalfEdgeId,
    splitPoint: Vec2XZ | undefined,
    log: TransactionUndoLog
  ): TopologyMutationResult<{ vertexId: VertexId; createdEdgeIds: HalfEdgeId[] }> {
    const e1 = this.edges.get(halfEdgeId);
    if (!e1) {
      return { ok: false, code: 'NOT_FOUND', reason: 'Aresta não encontrada', affectedRegionIds: [] };
    }
    const e1Next = this.edges.get(e1.nextEdgeId);
    const vStart = this.vertices.get(e1.originVertexId);
    const vEnd = e1Next ? this.vertices.get(e1Next.originVertexId) : undefined;
    const reg1 = this.regions.get(e1.regionId);
    if (!e1Next || !vStart || !vEnd || !reg1) {
      return {
        ok: false,
        code: 'TOPOLOGY_INVARIANT_FAILED',
        reason: 'Estrutura de aresta corrompida antes da divisão',
        affectedRegionIds: [],
      };
    }

    const pt: Vec2XZ = splitPoint
      ? { x: splitPoint.x, z: splitPoint.z }
      : { x: (vStart.x + vEnd.x) * 0.5, z: (vStart.z + vEnd.z) * 0.5 };

    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.z)) {
      return { ok: false, code: 'INVALID_SPLIT_POINT', reason: 'Ponto de divisão inválido', affectedRegionIds: [] };
    }

    const segCheck = isPointStrictlyOnSegmentXZ(pt, vStart, vEnd);
    if (!segCheck.onSegment) {
      return {
        ok: false,
        code: 'INVALID_SPLIT_POINT',
        reason: `Ponto (${pt.x.toFixed(3)}, ${pt.z.toFixed(3)}) não está no interior do segmento da aresta "${halfEdgeId}"`,
        affectedRegionIds: [],
      };
    }

    if (
      distanceXZ(pt, vStart) < TOPOLOGY_TOLERANCE.edgeMinLengthMeters ||
      distanceXZ(pt, vEnd) < TOPOLOGY_TOLERANCE.edgeMinLengthMeters
    ) {
      return {
        ok: false,
        code: 'DEGENERATE_EDGE',
        reason: 'Divisão produziria aresta inferior ao comprimento mínimo',
        affectedRegionIds: [],
      };
    }

    const midVid = this.getOrCreateVertex(reg1.layer, pt, log);
    const midV = this.vertices.get(midVid)!;
    this.recordVertex(log, midVid);
    this.recordEdge(log, e1.id);
    this.recordEdge(log, e1Next.id);
    this.recordRegion(log, reg1.id);

    const e2Id = this.allocEdgeId();
    this.recordEdge(log, e2Id);
    const oldNextId = e1.nextEdgeId;
    const e2: SpatialHalfEdge = {
      id: e2Id,
      regionId: e1.regionId,
      loopKind: e1.loopKind,
      loopIndex: e1.loopIndex,
      originVertexId: midVid,
      twinEdgeId: null,
      nextEdgeId: oldNextId,
      prevEdgeId: e1.id,
    };
    this.edges.set(e2Id, e2);
    e1.nextEdgeId = e2Id;
    e1Next.prevEdgeId = e2Id;
    midV.incidentEdgeIds.push(e2Id);

    const createdEdgeIds: HalfEdgeId[] = [e2Id];

    // Se havia aresta gémea, divide-a simetricamente para manter conformidade total
    if (e1.twinEdgeId) {
      const t1 = this.edges.get(e1.twinEdgeId);
      if (!t1) {
        return {
          ok: false,
          code: 'TOPOLOGY_INVARIANT_FAILED',
          reason: `Gémea "${e1.twinEdgeId}" ausente durante split`,
          affectedRegionIds: [],
        };
      }
      const t1Next = this.edges.get(t1.nextEdgeId)!;
      this.recordRegion(log, t1.regionId);
      this.recordEdge(log, t1.id);
      this.recordEdge(log, t1Next.id);

      const t2Id = this.allocEdgeId();
      this.recordEdge(log, t2Id);
      const t2: SpatialHalfEdge = {
        id: t2Id,
        regionId: t1.regionId,
        loopKind: t1.loopKind,
        loopIndex: t1.loopIndex,
        originVertexId: midVid,
        twinEdgeId: e1.id,
        nextEdgeId: t1.nextEdgeId,
        prevEdgeId: t1.id,
      };
      this.edges.set(t2Id, t2);
      t1.nextEdgeId = t2Id;
      t1Next.prevEdgeId = t2Id;

      // Re-emparelha gémeas opostas:
      // e1 (vStart -> mid) <-> t2 (mid -> vStart)
      // e2 (mid -> vEnd)   <-> t1 (vEnd -> mid)
      e1.twinEdgeId = t2Id;
      e2.twinEdgeId = t1.id;
      t1.twinEdgeId = e2Id;
      midV.incidentEdgeIds.push(t2Id);
      createdEdgeIds.push(t2Id);
    }

    midV.incidentEdgeIds.sort();

    return {
      ok: true,
      value: { vertexId: midVid, createdEdgeIds },
      affectedRegionIds: [reg1.id],
    };
  }

  private collectBoundaryVerticesInAABB(aabb: AABB2D, layer: number): SpatialVertex[] {
    const out: SpatialVertex[] = [];
    for (const v of this.vertices.values()) {
      if (v.layer !== layer) continue;
      if (
        v.x >= aabb.minX - 1e-3 &&
        v.x <= aabb.maxX + 1e-3 &&
        v.z >= aabb.minZ - 1e-3 &&
        v.z <= aabb.maxZ + 1e-3
      ) {
        out.push(v);
      }
    }
    return out;
  }

  private subdivideRingAtExistingVertices(
    ring: readonly Vec2XZ[],
    candidates: readonly SpatialVertex[]
  ): Vec2XZ[] {
    const out: Vec2XZ[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      out.push(a);

      const splits: Array<{ t: number; pt: Vec2XZ }> = [];
      for (const v of candidates) {
        const res = isPointStrictlyOnSegmentXZ(v, a, b);
        if (res.onSegment) {
          splits.push({ t: res.t, pt: { x: v.x, z: v.z } });
        }
      }
      splits.sort((s1, s2) => s1.t - s2.t);
      for (const s of splits) {
        if (
          distanceXZ(out[out.length - 1], s.pt) >= TOPOLOGY_TOLERANCE.edgeMinLengthMeters &&
          distanceXZ(b, s.pt) >= TOPOLOGY_TOLERANCE.edgeMinLengthMeters
        ) {
          out.push(s.pt);
        }
      }
    }
    return out;
  }

  private checkNonOverlapOnLayer(
    outerA: readonly Vec2XZ[],
    holesA: readonly (readonly Vec2XZ[])[],
    candidateRegionIds: readonly RegionId[],
    ignoreRegionIds?: ReadonlySet<RegionId>,
    options?: { allowOppositeCollinearPartialEdge?: boolean }
  ): string | null {
    for (const cid of candidateRegionIds) {
      if (ignoreRegionIds?.has(cid)) continue;
      const outerB = this.getRegionOuterRingXZ(cid);
      const holesB = this.getRegionHolesRingsXZ(cid);
      const err = this.checkNonOverlapPair(outerA, holesA, outerB, holesB, cid, options);
      if (err) return err;
    }
    return null;
  }

  private checkNonOverlapPair(
    outerA: readonly Vec2XZ[],
    holesA: readonly (readonly Vec2XZ[])[],
    outerB: readonly Vec2XZ[],
    holesB: readonly (readonly Vec2XZ[])[],
    otherId: RegionId,
    options?: { allowOppositeCollinearPartialEdge?: boolean }
  ): string | null {
    const ringsA = [outerA, ...holesA];
    const ringsB = [outerB, ...holesB];
    const allowOppCollinear = options?.allowOppositeCollinearPartialEdge ?? false;

    // 1. Interseção ou sobreposição de arestas proibida
    for (const rA of ringsA) {
      for (let i = 0; i < rA.length; i++) {
        const a1 = rA[i];
        const a2 = rA[(i + 1) % rA.length];
        for (const rB of ringsB) {
          for (let j = 0; j < rB.length; j++) {
            const b1 = rB[j];
            const b2 = rB[(j + 1) % rB.length];
            const rel = classifySegmentIntersectionXZ(a1, a2, b1, b2);
            if (rel === 'proper_cross') {
              return `Interseção proibida com região "${otherId}" (${rel})`;
            }
            if (rel === 'collinear_overlap') {
              const dot = (a2.x - a1.x) * (b2.x - b1.x) + (a2.z - a1.z) * (b2.z - b1.z);
              if (!allowOppCollinear || dot >= 0) {
                return `Interseção proibida com região "${otherId}" (${rel})`;
              }
            }
            if (rel === 'same_segment') {
              // Duas regiões na mesma camada só podem partilhar aresta em sentidos OPOSTOS.
              const sameDir = pointsCoincideXZ(a1, b1) && pointsCoincideXZ(a2, b2);
              if (sameDir) {
                return `Sobreposição de aresta com mesmo sentido contra região "${otherId}"`;
              }
            }
          }
        }
      }
    }

    // 2. Pontos interiores (vértices e pontos médios das arestas) de A dentro de B
    for (const rA of ringsA) {
      for (let i = 0; i < rA.length; i++) {
        const p = rA[i];
        const next = rA[(i + 1) % rA.length];
        if (classifyPointInPolygonWithHolesXZ(p, outerB, holesB) === 'interior') {
          return `Vértice no interior da região existente "${otherId}"`;
        }
        const mid = { x: (p.x + next.x) * 0.5, z: (p.z + next.z) * 0.5 };
        if (classifyPointInPolygonWithHolesXZ(mid, outerB, holesB) === 'interior') {
          return `Aresta atravessa o interior da região existente "${otherId}"`;
        }
      }
    }

    // 3. Pontos interiores de B dentro de A
    for (const rB of ringsB) {
      for (let i = 0; i < rB.length; i++) {
        const p = rB[i];
        const next = rB[(i + 1) % rB.length];
        if (classifyPointInPolygonWithHolesXZ(p, outerA, holesA) === 'interior') {
          return `Região existente "${otherId}" fica contida no interior da nova região`;
        }
        const mid = { x: (p.x + next.x) * 0.5, z: (p.z + next.z) * 0.5 };
        if (classifyPointInPolygonWithHolesXZ(mid, outerA, holesA) === 'interior') {
          return `Aresta da região existente "${otherId}" atravessa o interior da nova região`;
        }
      }
    }

    return null;
  }

  private checkSegmentDisjointOrSharedPair(
    outerA: readonly Vec2XZ[],
    holesA: readonly (readonly Vec2XZ[])[],
    outerB: readonly Vec2XZ[],
    holesB: readonly (readonly Vec2XZ[])[],
    otherId: RegionId
  ): string | null {
    const ringsA = [outerA, ...holesA];
    const ringsB = [outerB, ...holesB];
    for (const rA of ringsA) {
      for (let i = 0; i < rA.length; i++) {
        const a1 = rA[i];
        const a2 = rA[(i + 1) % rA.length];
        for (const rB of ringsB) {
          for (let j = 0; j < rB.length; j++) {
            const b1 = rB[j];
            const b2 = rB[(j + 1) % rB.length];
            const rel = classifySegmentIntersectionXZ(a1, a2, b1, b2);
            if (rel === 'endpoint_on_interior') {
              return `T-junction ou encosto ilegal de vértice em aresta da região "${otherId}"`;
            }
          }
        }
      }
    }
    return null;
  }

  private validateMovedRegions(
    affectedIds: readonly RegionId[],
    layer: number
  ): { ok: boolean; code?: TopologyMutationResult<unknown>['code']; reason?: string } {
    const affectedSet = new Set(affectedIds);
    for (const rid of affectedIds) {
      const outer = this.getRegionOuterRingXZ(rid);
      const holes = this.getRegionHolesRingsXZ(rid);

      const outerCheck = validateSimpleRingXZ(outer);
      if (!outerCheck.valid) {
        return {
          ok: false,
          code: outerCheck.reason?.includes('Autointerseção') ? 'SELF_INTERSECTION' : 'DEGENERATE_AREA',
          reason: `Região "${rid}" inválida após mover vértice: ${outerCheck.reason}`,
        };
      }
      if (signedAreaXZ(outer) < TOPOLOGY_TOLERANCE.areaMinSqMeters) {
        return {
          ok: false,
          code: 'DEGENERATE_AREA',
          reason: `Região "${rid}" inverteria a orientação ao mover vértice`,
        };
      }
      for (let hi = 0; hi < holes.length; hi++) {
        const hole = holes[hi];
        const hCheck = validateSimpleRingXZ(hole);
        if (!hCheck.valid || signedAreaXZ(hole) > -TOPOLOGY_TOLERANCE.areaMinSqMeters) {
          return {
            ok: false,
            code: 'INVALID_HOLE',
            reason: `Furo #${hi} da região "${rid}" ficou inválido ao mover vértice`,
          };
        }
        for (const hp of hole) {
          if (classifyPointInPolygonWithHolesXZ(hp, outer, []) !== 'interior') {
            return {
              ok: false,
              code: 'INVALID_HOLE',
              reason: `Furo #${hi} da região "${rid}" saiu do contorno exterior`,
            };
          }
        }
        // Nenhuma aresta do furo pode tocar ou cruzar o contorno exterior
        for (let i = 0; i < hole.length; i++) {
          const ha = hole[i];
          const hb = hole[(i + 1) % hole.length];
          for (let j = 0; j < outer.length; j++) {
            const oa = outer[j];
            const ob = outer[(j + 1) % outer.length];
            if (classifySegmentIntersectionXZ(ha, hb, oa, ob) !== 'disjoint') {
              return {
                ok: false,
                code: 'INVALID_HOLE',
                reason: `Furo #${hi} da região "${rid}" interseta ou toca o contorno exterior após mover vértice`,
              };
            }
          }
        }
        // Furos não podem cruzar-se nem aninhar-se entre si
        for (let hj = hi + 1; hj < holes.length; hj++) {
          const otherHole = holes[hj];
          for (let i = 0; i < hole.length; i++) {
            const ha = hole[i];
            const hb = hole[(i + 1) % hole.length];
            for (let j = 0; j < otherHole.length; j++) {
              if (classifySegmentIntersectionXZ(ha, hb, otherHole[j], otherHole[(j + 1) % otherHole.length]) !== 'disjoint') {
                return {
                  ok: false,
                  code: 'INVALID_HOLE',
                  reason: `Furos #${hi} e #${hj} da região "${rid}" intersetam-se após mover vértice`,
                };
              }
            }
          }
          if (
            classifyPointInPolygonWithHolesXZ(hole[0], otherHole, []) !== 'outside' ||
            classifyPointInPolygonWithHolesXZ(otherHole[0], hole, []) !== 'outside'
          ) {
            return {
              ok: false,
              code: 'INVALID_HOLE',
              reason: `Furos #${hi} e #${hj} da região "${rid}" ficaram aninhados após mover vértice`,
            };
          }
        }
      }

      const aabb = computeRingAABB(outer);
      const nearby = this.spatialIndex.queryCandidatesInAABB(aabb, layer);
      const overlap = this.checkNonOverlapOnLayer(outer, holes, nearby, affectedSet);
      if (overlap) {
        return { ok: false, code: 'OVERLAP_CONFLICT', reason: overlap };
      }

      for (const cid of nearby) {
        if (affectedSet.has(cid)) continue;
        const tj = this.checkSegmentDisjointOrSharedPair(
          outer,
          holes,
          this.getRegionOuterRingXZ(cid),
          this.getRegionHolesRingsXZ(cid),
          cid
        );
        if (tj) {
          return { ok: false, code: 'OVERLAP_CONFLICT', reason: tj };
        }
      }

      // Verifica também sobreposição e T-junctions entre as próprias regiões afetadas
      for (const otherId of affectedIds) {
        if (otherId <= rid) continue;
        const otherOuter = this.getRegionOuterRingXZ(otherId);
        const otherHoles = this.getRegionHolesRingsXZ(otherId);
        const pairErr = this.checkNonOverlapPair(outer, holes, otherOuter, otherHoles, otherId);
        if (pairErr) {
          return { ok: false, code: 'OVERLAP_CONFLICT', reason: pairErr };
        }
        const tjErr = this.checkSegmentDisjointOrSharedPair(outer, holes, otherOuter, otherHoles, otherId);
        if (tjErr) {
          return { ok: false, code: 'OVERLAP_CONFLICT', reason: tjErr };
        }
      }
    }

    const inv = this.validateRegionsSubset(affectedSet);
    if (!inv.valid) {
      return {
        ok: false,
        code: 'TOPOLOGY_INVARIANT_FAILED',
        reason: inv.issues[0]?.message ?? 'Invariante violada após mover vértice',
      };
    }

    return { ok: true };
  }

  private validateRegionsSubset(regionIds: ReadonlySet<RegionId>): TopologyValidationReport {
    const issues: TopologyInvariantIssue[] = [];
    for (const rid of regionIds) {
      const reg = this.regions.get(rid);
      if (!reg) continue;
      const outer = this.getLoopEdges(reg.outerLoopEdgeId);
      if (outer.length < 3 || outer[outer.length - 1]?.nextEdgeId !== reg.outerLoopEdgeId) {
        issues.push({
          code: 'UNCLOSED_OUTER_LOOP',
          message: `Contorno exterior de "${rid}" não fecha após edição`,
          entityIds: [rid],
        });
        continue;
      }
      const all = [...outer];
      for (const hs of reg.holeLoopEdgeIds) {
        const hole = this.getLoopEdges(hs);
        if (hole.length < 3 || hole[hole.length - 1]?.nextEdgeId !== hs) {
          issues.push({
            code: 'UNCLOSED_HOLE_LOOP',
            message: `Contorno interior de "${rid}" não fecha após edição`,
            entityIds: [rid, hs],
          });
        }
        all.push(...hole);
      }
      for (const e of all) {
        const next = this.edges.get(e.nextEdgeId);
        const prev = this.edges.get(e.prevEdgeId);
        if (!next || next.prevEdgeId !== e.id || !prev || prev.nextEdgeId !== e.id) {
          issues.push({
            code: 'BROKEN_NEXT_PREV',
            message: `next/prev inconsistente em "${e.id}"`,
            entityIds: [e.id],
          });
        } else {
          const vA = this.vertices.get(e.originVertexId);
          const vB = this.vertices.get(next.originVertexId);
          if (vA && vB && distanceXZ(vA, vB) < TOPOLOGY_TOLERANCE.edgeMinLengthMeters) {
            issues.push({
              code: 'DEGENERATE_EDGE_LENGTH',
              message: `Aresta "${e.id}" com comprimento inferior ao mínimo (${distanceXZ(vA, vB).toFixed(6)}m)`,
              entityIds: [e.id],
            });
          }
        }
        if (e.twinEdgeId !== null) {
          const twin = this.edges.get(e.twinEdgeId);
          if (!twin || twin.twinEdgeId !== e.id) {
            issues.push({
              code: 'NON_RECIPROCAL_TWIN',
              message: `Twin inconsistente em "${e.id}"`,
              entityIds: [e.id],
            });
          }
        }
      }
    }
    return {
      valid: issues.length === 0,
      regionCount: this.regions.size,
      vertexCount: this.vertices.size,
      halfEdgeCount: this.edges.size,
      issues,
    };
  }

  private refreshSpatialIndexForRegion(regionId: RegionId): void {
    const reg = this.regions.get(regionId);
    if (!reg) return;
    const outer = this.getRegionOuterRingXZ(regionId);
    if (outer.length < 3) return;
    const holes = this.getRegionHolesRingsXZ(regionId);
    this.spatialIndex.upsertRegion(
      regionId,
      reg.layer,
      reg.elevation.baseY,
      reg.elevation.topY,
      outer,
      holes
    );
  }
}
