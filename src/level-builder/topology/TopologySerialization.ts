import { HalfEdgeTopology } from './HalfEdgeTopology';
import type {
  SpatialHalfEdge,
  SpatialRegion,
  SpatialVertex,
  TopologyValidationReport,
} from './HalfEdgeTypes';

export const TOPOLOGY_SERIALIZATION_VERSION = 1 as const;

export interface SerializedTopologySnapshot {
  schemaVersion: number;
  counters: {
    nextVertexSeq: number;
    nextEdgeSeq: number;
    nextRegionSeq: number;
  };
  vertices: SpatialVertex[];
  halfEdges: SpatialHalfEdge[];
  regions: SpatialRegion[];
}

function canonicalizeVertex(v: SpatialVertex): SpatialVertex {
  const base: SpatialVertex = {
    id: v.id,
    layer: v.layer,
    x: v.x,
    z: v.z,
    incidentEdgeIds: [...v.incidentEdgeIds].sort(),
  };
  if (v.elevationY !== undefined) {
    base.elevationY = v.elevationY;
  }
  return base;
}

function canonicalizeHalfEdge(e: SpatialHalfEdge): SpatialHalfEdge {
  return {
    id: e.id,
    regionId: e.regionId,
    loopKind: e.loopKind,
    loopIndex: e.loopIndex,
    originVertexId: e.originVertexId,
    twinEdgeId: e.twinEdgeId,
    nextEdgeId: e.nextEdgeId,
    prevEdgeId: e.prevEdgeId,
  };
}

function canonicalizeRegion(r: SpatialRegion): SpatialRegion {
  const out: SpatialRegion = {
    id: r.id,
    layer: r.layer,
    elevation: {
      baseY: r.elevation.baseY,
      topY: r.elevation.topY,
    },
    semanticFamily: r.semanticFamily,
    outerLoopEdgeId: r.outerLoopEdgeId,
    holeLoopEdgeIds: [...r.holeLoopEdgeIds],
    locked: r.locked,
    origin: r.origin,
    protectedVoid: r.protectedVoid,
    seed: r.seed,
  };
  if (r.metadata) {
    out.metadata = {
      ...(r.metadata.label !== undefined ? { label: r.metadata.label } : {}),
      ...(r.metadata.legacyInstanceId !== undefined
        ? { legacyInstanceId: r.metadata.legacyInstanceId }
        : {}),
      ...(r.metadata.legacyTileId !== undefined ? { legacyTileId: r.metadata.legacyTileId } : {}),
      ...(r.metadata.legacyRotation !== undefined
        ? { legacyRotation: r.metadata.legacyRotation }
        : {}),
      ...(r.metadata.tags !== undefined ? { tags: [...r.metadata.tags].sort() } : {}),
    };
  }
  return out;
}

/**
 * Produz um snapshot canónico e determinístico da topologia Half-Edge.
 */
export function buildCanonicalTopologySnapshot(
  topology: HalfEdgeTopology
): SerializedTopologySnapshot {
  return {
    schemaVersion: TOPOLOGY_SERIALIZATION_VERSION,
    counters: topology.getCounters(),
    vertices: topology.getAllVertices().map(canonicalizeVertex),
    halfEdges: topology.getAllHalfEdges().map(canonicalizeHalfEdge),
    regions: topology.getAllRegions().map(canonicalizeRegion),
  };
}

/**
 * Serializa a topologia para JSON determinístico (ordens de entidades e chaves canónicas).
 */
export function serializeTopology(topology: HalfEdgeTopology, pretty = false): string {
  const snapshot = buildCanonicalTopologySnapshot(topology);
  return JSON.stringify(snapshot, null, pretty ? 2 : undefined);
}

export class TopologyDeserializationError extends Error {
  public readonly validationReport?: TopologyValidationReport;

  constructor(message: string, report?: TopologyValidationReport) {
    super(message);
    this.name = 'TopologyDeserializationError';
    this.validationReport = report;
  }
}

/**
 * Desserializa JSON para `HalfEdgeTopology` e valida rigorosamente esquema + todas as invariantes topológicas.
 */
export function deserializeTopology(
  jsonText: string,
  options?: { bucketSizeMeters?: number }
): HalfEdgeTopology {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    throw new TopologyDeserializationError(
      `JSON de topologia inválido: ${(err as Error).message}`
    );
  }

  if (!raw || typeof raw !== 'object') {
    throw new TopologyDeserializationError('Snapshot de topologia deve ser um objeto JSON');
  }

  const snap = raw as Partial<SerializedTopologySnapshot>;
  if (snap.schemaVersion !== TOPOLOGY_SERIALIZATION_VERSION) {
    throw new TopologyDeserializationError(
      `Versão de topologia não suportada: ${String(snap.schemaVersion)}`
    );
  }

  if (
    !snap.counters ||
    !Number.isInteger(snap.counters.nextVertexSeq) ||
    !Number.isInteger(snap.counters.nextEdgeSeq) ||
    !Number.isInteger(snap.counters.nextRegionSeq) ||
    snap.counters.nextVertexSeq < 1 ||
    snap.counters.nextEdgeSeq < 1 ||
    snap.counters.nextRegionSeq < 1
  ) {
    throw new TopologyDeserializationError('Contadores sequenciais inválidos ou ausentes');
  }

  if (!Array.isArray(snap.vertices) || !Array.isArray(snap.halfEdges) || !Array.isArray(snap.regions)) {
    throw new TopologyDeserializationError(
      'Snapshot deve conter arrays válidos de vertices, halfEdges e regions'
    );
  }

  const seenV = new Set<string>();
  for (const v of snap.vertices) {
    if (
      !v ||
      typeof v.id !== 'string' ||
      !Number.isInteger(v.layer) ||
      !Number.isFinite(v.x) ||
      !Number.isFinite(v.z) ||
      !Array.isArray(v.incidentEdgeIds)
    ) {
      throw new TopologyDeserializationError(`Vértice malformado: ${JSON.stringify(v)}`);
    }
    if (seenV.has(v.id)) {
      throw new TopologyDeserializationError(`ID de vértice duplicado: "${v.id}"`);
    }
    seenV.add(v.id);
  }

  const seenE = new Set<string>();
  for (const e of snap.halfEdges) {
    if (
      !e ||
      typeof e.id !== 'string' ||
      typeof e.regionId !== 'string' ||
      (e.loopKind !== 'outer' && e.loopKind !== 'hole') ||
      !Number.isInteger(e.loopIndex) ||
      typeof e.originVertexId !== 'string' ||
      (e.twinEdgeId !== null && typeof e.twinEdgeId !== 'string') ||
      typeof e.nextEdgeId !== 'string' ||
      typeof e.prevEdgeId !== 'string'
    ) {
      throw new TopologyDeserializationError(`Semi-aresta malformada: ${JSON.stringify(e)}`);
    }
    if (seenE.has(e.id)) {
      throw new TopologyDeserializationError(`ID de semi-aresta duplicado: "${e.id}"`);
    }
    seenE.add(e.id);
  }

  const seenR = new Set<string>();
  for (const r of snap.regions) {
    if (
      !r ||
      typeof r.id !== 'string' ||
      !Number.isInteger(r.layer) ||
      !r.elevation ||
      !Number.isFinite(r.elevation.baseY) ||
      !Number.isFinite(r.elevation.topY) ||
      r.elevation.topY < r.elevation.baseY ||
      typeof r.outerLoopEdgeId !== 'string' ||
      !Array.isArray(r.holeLoopEdgeIds)
    ) {
      throw new TopologyDeserializationError(`Região malformada: ${JSON.stringify(r)}`);
    }
    if (seenR.has(r.id)) {
      throw new TopologyDeserializationError(`ID de região duplicado: "${r.id}"`);
    }
    seenR.add(r.id);
  }

  const topo = HalfEdgeTopology.fromRawSnapshot({
    vertices: snap.vertices,
    halfEdges: snap.halfEdges,
    regions: snap.regions,
    counters: snap.counters,
    bucketSizeMeters: options?.bucketSizeMeters,
  });

  const report = topo.validateTopology();
  if (!report.valid) {
    throw new TopologyDeserializationError(
      `Topologia desserializada violou invariantes (${report.issues[0]?.code}: ${report.issues[0]?.message})`,
      report
    );
  }

  return topo;
}
