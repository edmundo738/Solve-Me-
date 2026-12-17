import type { Vec2XZ } from './SpatialTolerance';

export type VertexId = string;
export type HalfEdgeId = string;
export type RegionId = string;

export type HalfEdgeLoopKind = 'outer' | 'hole';

export type RegionOrigin = 'manual' | 'generated' | 'proposal' | 'legacy_grid';

export type BoundaryNeighborRelation =
  | 'edge_shared'
  | 'vertex_only'
  | 'nearby_disconnected';

/**
 * Vértice topológico na subdivisão planar da sua camada vertical (`layer`).
 * Vértices em camadas diferentes não se fundem nem partilham arestas gémeas horizontais.
 */
export interface SpatialVertex {
  id: VertexId;
  layer: number;
  x: number;
  z: number;
  /** Elevação de referência opcional do vértice (em metros) para futuras rampas/inclinações 2.5D. */
  elevationY?: number;
  /** Semi-arestas que partem deste vértice (`originVertexId === id`), ordenadas de forma determinística. */
  incidentEdgeIds: HalfEdgeId[];
}

/**
 * Semi-aresta orientada (Half-Edge) pertencente a exatamente um contorno de uma região.
 *
 * Convenção de orientação no sistema de mão direita do Solve-Me (+Y para cima):
 *  - Contorno exterior (`outer`): anti-horário (CCW) visto de +Y (`signedAreaXZ > 0`),
 *    de modo que o interior da região fica sempre à ESQUERDA da semi-aresta.
 *  - Contorno interior / furo (`hole`): horário (CW) visto de +Y (`signedAreaXZ < 0`),
 *    mantendo igualmente o sólido da região à ESQUERDA da semi-aresta.
 *  - Fronteiras exteriores sem vizinho têm `twinEdgeId === null` explicitamente.
 */
export interface SpatialHalfEdge {
  id: HalfEdgeId;
  regionId: RegionId;
  loopKind: HalfEdgeLoopKind;
  loopIndex: number;
  originVertexId: VertexId;
  twinEdgeId: HalfEdgeId | null;
  nextEdgeId: HalfEdgeId;
  prevEdgeId: HalfEdgeId;
}

export interface RegionElevation25D {
  baseY: number;
  topY: number;
}

export interface SpatialRegionMetadata {
  label?: string;
  legacyInstanceId?: string;
  legacyTileId?: string;
  legacyRotation?: 0 | 90 | 180 | 270;
  tags?: string[];
}

/**
 * Região poligonal irregular 2.5D na topologia Half-Edge/DCEL.
 */
export interface SpatialRegion {
  id: RegionId;
  layer: number;
  elevation: RegionElevation25D;
  semanticFamily: string;
  /** Semi-aresta inicial do contorno exterior fechado (CCW visto de +Y). */
  outerLoopEdgeId: HalfEdgeId;
  /** Semi-arestas iniciais dos contornos interiores / vazios protegidos (CW visto de +Y). */
  holeLoopEdgeIds: HalfEdgeId[];
  /** Autoridade do designer: regiões bloqueadas não são modificadas por operações automáticas. */
  locked: boolean;
  origin: RegionOrigin;
  /** Vazios internos explícitos protegidos pelo designer. */
  protectedVoid: boolean;
  seed: number;
  metadata?: SpatialRegionMetadata;
}

export interface CreateRegionInput {
  id?: RegionId;
  layer?: number;
  elevation?: Partial<RegionElevation25D>;
  semanticFamily?: string;
  outerRing: Vec2XZ[];
  holes?: Vec2XZ[][];
  locked?: boolean;
  origin?: RegionOrigin;
  protectedVoid?: boolean;
  seed?: number;
  metadata?: SpatialRegionMetadata;
}

export type TopologyErrorCode =
  | 'INVALID_INPUT'
  | 'DUPLICATE_ID'
  | 'NOT_FOUND'
  | 'LOCKED_PROTECTED'
  | 'DEGENERATE_EDGE'
  | 'DEGENERATE_AREA'
  | 'SELF_INTERSECTION'
  | 'INVALID_HOLE'
  | 'OVERLAP_CONFLICT'
  | 'INVALID_SPLIT_POINT'
  | 'TOPOLOGY_INVARIANT_FAILED';

export interface TopologyMutationResult<T> {
  ok: boolean;
  value?: T;
  code?: TopologyErrorCode;
  reason?: string;
  affectedRegionIds: RegionId[];
}

export interface TopologyInvariantIssue {
  code: string;
  message: string;
  entityIds: string[];
}

export interface TopologyValidationReport {
  valid: boolean;
  regionCount: number;
  vertexCount: number;
  halfEdgeCount: number;
  issues: TopologyInvariantIssue[];
}

export interface AABB2D {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface NearbyRegionMatch {
  regionId: RegionId;
  layer: number;
  relation: BoundaryNeighborRelation;
  distanceMeters: number;
}

export interface PointQueryHit {
  regionId: RegionId;
  layer: number;
  topY: number;
  baseY: number;
  location: 'interior' | 'boundary_edge' | 'boundary_vertex';
}
