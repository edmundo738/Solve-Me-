import {
  aabbsOverlap,
  classifyPointInPolygonWithHolesXZ,
  computeRingAABB,
  distanceBetweenPolygonsXZ,
} from './GeometryPredicates2D';
import type {
  AABB2D,
  BoundaryNeighborRelation,
  NearbyRegionMatch,
  PointQueryHit,
  RegionId,
} from './HalfEdgeTypes';
import type { Vec2XZ } from './SpatialTolerance';

export interface IndexedRegionGeometry {
  regionId: RegionId;
  layer: number;
  baseY: number;
  topY: number;
  aabb: AABB2D;
  outerRing: Vec2XZ[];
  holes: Vec2XZ[][];
}

/**
 * Índice espacial auxiliar baseado num Spatial Hash 2D de AABBs por camada.
 *
 * IMPORTANTE (CP-0006): este índice existe exclusivamente para acelerar consultas
 * geométricas (ponto-em-região, candidatos próximos, sobreposição inter-camadas).
 * Ele NÃO define a topologia, NÃO força células quadradas nem cria conexões.
 */
export class AuxiliarySpatialIndex {
  private readonly bucketSizeMeters: number;
  private readonly records = new Map<RegionId, IndexedRegionGeometry>();
  /** Chave do bucket: `${layer}:${bx},${bz}` -> Set<RegionId> */
  private readonly buckets = new Map<string, Set<RegionId>>();
  private readonly regionBuckets = new Map<RegionId, string[]>();
  /** Chave espacial global sem camada para queries 2.5D cross-layer: `${bx},${bz}` */
  private readonly xzBuckets = new Map<string, Set<RegionId>>();
  private readonly regionXzBuckets = new Map<RegionId, string[]>();

  constructor(bucketSizeMeters = 4.0) {
    this.bucketSizeMeters = Math.max(0.5, bucketSizeMeters);
  }

  public get size(): number {
    return this.records.size;
  }

  public clear(): void {
    this.records.clear();
    this.buckets.clear();
    this.regionBuckets.clear();
    this.xzBuckets.clear();
    this.regionXzBuckets.clear();
  }

  public getRecord(regionId: RegionId): IndexedRegionGeometry | undefined {
    return this.records.get(regionId);
  }

  public upsertRegion(
    regionId: RegionId,
    layer: number,
    baseY: number,
    topY: number,
    outerRing: readonly Vec2XZ[],
    holes: readonly (readonly Vec2XZ[])[]
  ): void {
    this.removeRegion(regionId);

    const outerCopy = outerRing.map((p) => ({ x: p.x, z: p.z }));
    const holesCopy = holes.map((h) => h.map((p) => ({ x: p.x, z: p.z })));
    const aabb = computeRingAABB(outerCopy);
    const record: IndexedRegionGeometry = {
      regionId,
      layer,
      baseY,
      topY,
      aabb,
      outerRing: outerCopy,
      holes: holesCopy,
    };
    this.records.set(regionId, record);

    const minBx = Math.floor(aabb.minX / this.bucketSizeMeters);
    const maxBx = Math.floor(aabb.maxX / this.bucketSizeMeters);
    const minBz = Math.floor(aabb.minZ / this.bucketSizeMeters);
    const maxBz = Math.floor(aabb.maxZ / this.bucketSizeMeters);

    const layerKeys: string[] = [];
    const xzKeys: string[] = [];

    for (let bx = minBx; bx <= maxBx; bx++) {
      for (let bz = minBz; bz <= maxBz; bz++) {
        const lk = `${layer}:${bx},${bz}`;
        let lSet = this.buckets.get(lk);
        if (!lSet) {
          lSet = new Set();
          this.buckets.set(lk, lSet);
        }
        lSet.add(regionId);
        layerKeys.push(lk);

        const xk = `${bx},${bz}`;
        let xSet = this.xzBuckets.get(xk);
        if (!xSet) {
          xSet = new Set();
          this.xzBuckets.set(xk, xSet);
        }
        xSet.add(regionId);
        xzKeys.push(xk);
      }
    }

    this.regionBuckets.set(regionId, layerKeys);
    this.regionXzBuckets.set(regionId, xzKeys);
  }

  public removeRegion(regionId: RegionId): void {
    if (!this.records.has(regionId)) return;
    this.records.delete(regionId);

    const lKeys = this.regionBuckets.get(regionId) ?? [];
    for (const k of lKeys) {
      const set = this.buckets.get(k);
      if (set) {
        set.delete(regionId);
        if (set.size === 0) this.buckets.delete(k);
      }
    }
    this.regionBuckets.delete(regionId);

    const xKeys = this.regionXzBuckets.get(regionId) ?? [];
    for (const k of xKeys) {
      const set = this.xzBuckets.get(k);
      if (set) {
        set.delete(regionId);
        if (set.size === 0) this.xzBuckets.delete(k);
      }
    }
    this.regionXzBuckets.delete(regionId);
  }

  public queryCandidatesInAABB(aabb: AABB2D, layer?: number): RegionId[] {
    const minBx = Math.floor(aabb.minX / this.bucketSizeMeters);
    const maxBx = Math.floor(aabb.maxX / this.bucketSizeMeters);
    const minBz = Math.floor(aabb.minZ / this.bucketSizeMeters);
    const maxBz = Math.floor(aabb.maxZ / this.bucketSizeMeters);

    const candidates = new Set<RegionId>();
    for (let bx = minBx; bx <= maxBx; bx++) {
      for (let bz = minBz; bz <= maxBz; bz++) {
        const set =
          layer !== undefined
            ? this.buckets.get(`${layer}:${bx},${bz}`)
            : this.xzBuckets.get(`${bx},${bz}`);
        if (!set) continue;
        for (const id of set) {
          const rec = this.records.get(id);
          if (rec && aabbsOverlap(rec.aabb, aabb)) {
            candidates.add(id);
          }
        }
      }
    }
    return Array.from(candidates).sort();
  }

  public queryPoint(x: number, z: number, layer = 0): PointQueryHit | null {
    const hits = this.queryPointAllLayers(x, z).filter((h) => h.layer === layer);
    return hits[0] ?? null;
  }

  public queryPointAllLayers(x: number, z: number): PointQueryHit[] {
    const bx = Math.floor(x / this.bucketSizeMeters);
    const bz = Math.floor(z / this.bucketSizeMeters);
    const candidateIds = this.xzBuckets.get(`${bx},${bz}`);
    if (!candidateIds || candidateIds.size === 0) return [];

    const p: Vec2XZ = { x, z };
    const hits: PointQueryHit[] = [];

    for (const id of candidateIds) {
      const rec = this.records.get(id);
      if (!rec) continue;
      if (x < rec.aabb.minX - 1e-3 || x > rec.aabb.maxX + 1e-3 || z < rec.aabb.minZ - 1e-3 || z > rec.aabb.maxZ + 1e-3) {
        continue;
      }
      const status = classifyPointInPolygonWithHolesXZ(p, rec.outerRing, rec.holes);
      if (status !== 'outside') {
        hits.push({
          regionId: rec.regionId,
          layer: rec.layer,
          topY: rec.topY,
          baseY: rec.baseY,
          location: status,
        });
      }
    }

    // Ordenação determinística: interior prevalece sobre borda na mesma camada;
    // topo mais alto primeiro; camada maior primeiro; desempate lexical por regionId.
    const locRank = { interior: 0, boundary_edge: 1, boundary_vertex: 2 };
    hits.sort(
      (a, b) =>
        b.layer - a.layer ||
        b.topY - a.topY ||
        locRank[a.location] - locRank[b.location] ||
        a.regionId.localeCompare(b.regionId)
    );
    return hits;
  }

  /**
   * Consulta regiões próximas dentro de `radiusMeters` na mesma camada (ou noutra),
   * usando `classifyRelation` fornecido pela topologia para distinguir explicitamente:
   *  - `edge_shared` (partilha aresta)
   *  - `vertex_only` (partilha apenas vértice)
   *  - `nearby_disconnected` (apenas proximidade métrica, sem ligação topológica)
   */
  public queryNearbyRegions(
    regionId: RegionId,
    radiusMeters: number,
    classifyRelation: (otherId: RegionId) => BoundaryNeighborRelation,
    options?: { includeOtherLayers?: boolean }
  ): NearbyRegionMatch[] {
    const rec = this.records.get(regionId);
    if (!rec) return [];

    const radius = Math.max(0, radiusMeters);
    const expanded: AABB2D = {
      minX: rec.aabb.minX - radius,
      minZ: rec.aabb.minZ - radius,
      maxX: rec.aabb.maxX + radius,
      maxZ: rec.aabb.maxZ + radius,
    };

    const candidateIds = this.queryCandidatesInAABB(
      expanded,
      options?.includeOtherLayers ? undefined : rec.layer
    );
    const results: NearbyRegionMatch[] = [];

    for (const cid of candidateIds) {
      if (cid === regionId) continue;
      const other = this.records.get(cid);
      if (!other) continue;
      const relation = classifyRelation(cid);
      const dist = distanceBetweenPolygonsXZ(
        rec.outerRing,
        rec.holes,
        other.outerRing,
        other.holes
      );
      if (dist <= radius + 1e-6) {
        results.push({
          regionId: cid,
          layer: other.layer,
          relation,
          distanceMeters: dist,
        });
      }
    }

    results.sort(
      (a, b) => a.distanceMeters - b.distanceMeters || a.regionId.localeCompare(b.regionId)
    );
    return results;
  }

  /**
   * Encontra regiões noutras camadas verticais cujo volume XZ se sobrepõe ao desta região.
   */
  public queryVerticallyOverlappingRegions(regionId: RegionId): IndexedRegionGeometry[] {
    const rec = this.records.get(regionId);
    if (!rec) return [];
    const candidateIds = this.queryCandidatesInAABB(rec.aabb);
    const out: IndexedRegionGeometry[] = [];
    for (const cid of candidateIds) {
      if (cid === regionId) continue;
      const other = this.records.get(cid);
      if (!other || other.layer === rec.layer) continue;
      const dist = distanceBetweenPolygonsXZ(
        rec.outerRing,
        rec.holes,
        other.outerRing,
        other.holes
      );
      if (dist <= 1e-4) {
        out.push(other);
      }
    }
    out.sort((a, b) => a.layer - b.layer || a.regionId.localeCompare(b.regionId));
    return out;
  }
}
