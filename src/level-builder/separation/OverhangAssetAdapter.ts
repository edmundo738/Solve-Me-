import { DEFAULT_SURFACE_PROFILES } from '../schema/SurfaceProfile';
import {
  aabbsOverlap,
  classifyPointInPolygonWithHolesXZ,
  classifySegmentIntersectionXZ,
  computeRingAABB,
  distanceBetweenPolygonsXZ,
  pointDistanceToSegmentXZ,
  signedAreaXZ,
} from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { AABB2D, HalfEdgeId, RegionId, SpatialHalfEdge } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import {
  computeRingEdgesIntersection,
  offsetPolygonRingVariableXZ,
} from './PolygonOffset2D';
import type {
  AABB3D,
  GameplayCollisionSpec,
  OverlapPolicyClassification,
  PolicyEvaluationEntry,
  SeparatedAssetSpec,
  SeparatedComponentEvaluation,
  VisualOverhangSpec,
} from './SpatialSeparationTypes';

/**
 * Presets demonstrativos iniciais da Etapa 2 para famílias adaptativas com beiral controlado.
 */
export function createTerraceGrassOverhangPreset(
  overrides?: Partial<VisualOverhangSpec>
): VisualOverhangSpec {
  return {
    assetFamilyId: 'terrace_overhang_grass',
    overhangMeters: 0.28,
    maxPermittedOverhangMeters: 0.45,
    edgeFilter: 'open_exterior_only',
    eaveDropMeters: 0.14,
    topCrownBiasMeters: 0.02,
    overlapPolicy: 'overhang_open_air',
    clipToSafeClearance: true,
    gapSafetyClearanceMeters: 0.08,
    zFightMinSeparationMeters: 0.005,
    ...overrides,
  };
}

export function createCliffCanopyOverhangPreset(
  overrides?: Partial<VisualOverhangSpec>
): VisualOverhangSpec {
  return {
    assetFamilyId: 'cliff_canopy_ledge',
    overhangMeters: 0.45,
    maxPermittedOverhangMeters: 0.65,
    edgeFilter: 'open_exterior_only',
    eaveDropMeters: 0.24,
    topCrownBiasMeters: 0.04,
    overlapPolicy: 'overhang_open_air',
    clipToSafeClearance: false,
    gapSafetyClearanceMeters: 0.1,
    zFightMinSeparationMeters: 0.005,
    ...overrides,
  };
}

export function createDefaultWalkableCollisionSpec(
  materialKey: keyof typeof DEFAULT_SURFACE_PROFILES = 'grass',
  overrides?: Partial<GameplayCollisionSpec>
): GameplayCollisionSpec {
  return {
    colliderPolicy: 'logical_core_only',
    safetyInsetMeters: 0,
    explicitCollisionOverhangMeters: 0,
    surfaceProfile: DEFAULT_SURFACE_PROFILES[materialKey] ?? DEFAULT_SURFACE_PROFILES.grass,
    ...overrides,
  };
}

function makeAABB3D(aabb2: AABB2D, minY: number, maxY: number): AABB3D {
  return {
    minX: aabb2.minX,
    minY,
    minZ: aabb2.minZ,
    maxX: aabb2.maxX,
    maxY,
    maxZ: aabb2.maxZ,
  };
}

function aabbs3DOverlapXZ(a: AABB2D, b: AABB2D, margin = 1e-4): boolean {
  return aabbsOverlap(a, b, margin);
}

function segmentToPolygonDistanceXZ(
  sA: Vec2XZ,
  sB: Vec2XZ,
  outer: readonly Vec2XZ[],
  holes: readonly (readonly Vec2XZ[])[]
): number {
  if (
    classifyPointInPolygonWithHolesXZ(sA, outer, holes) !== 'outside' ||
    classifyPointInPolygonWithHolesXZ(sB, outer, holes) !== 'outside' ||
    classifyPointInPolygonWithHolesXZ(
      { x: (sA.x + sB.x) * 0.5, z: (sA.z + sB.z) * 0.5 },
      outer,
      holes
    ) !== 'outside'
  ) {
    return 0;
  }
  const rings = [outer, ...holes];
  let minDist = Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const b1 = ring[i];
      const b2 = ring[(i + 1) % ring.length];
      if (classifySegmentIntersectionXZ(sA, sB, b1, b2) !== 'disjoint') {
        return 0;
      }
      minDist = Math.min(
        minDist,
        pointDistanceToSegmentXZ(sA, b1, b2).distance,
        pointDistanceToSegmentXZ(sB, b1, b2).distance,
        pointDistanceToSegmentXZ(b1, sA, sB).distance,
        pointDistanceToSegmentXZ(b2, sA, sB).distance
      );
    }
  }
  return minDist;
}

/**
 * Avalia um componente adaptativo sobre uma região existente na `HalfEdgeTopology`,
 * mantendo estritamente separadas:
 *   1. Propriedade / região lógica (`HalfEdgeTopology`) — nunca modificada pelo beiral;
 *   2. Envolvente visual + beiral controlado e regras de sobreposição explícitas;
 *   3. Superfície caminhável e colisão de gameplay.
 */
export function evaluateSeparatedComponent(
  topology: HalfEdgeTopology,
  spec: SeparatedAssetSpec,
  existingEvaluations: ReadonlyArray<SeparatedComponentEvaluation> = []
): SeparatedComponentEvaluation {
  const reg = topology.getRegion(spec.regionId);
  if (!reg) {
    throw new Error(`Região "${spec.regionId}" não encontrada na topologia`);
  }

  const outerEdges = topology.getRegionOuterEdges(reg.id);
  const outerRing = topology.getRegionOuterRingXZ(reg.id);
  const holes = topology.getRegionHolesRingsXZ(reg.id);
  const logicalArea = Math.abs(signedAreaXZ(outerRing)) -
    holes.reduce((acc, h) => acc + Math.abs(signedAreaXZ(h)), 0);
  const logicalAABB2D = computeRingAABB(outerRing);
  const logicalAABB3D = makeAABB3D(logicalAABB2D, reg.elevation.baseY, reg.elevation.topY);

  const logical = {
    regionId: reg.id,
    layer: reg.layer,
    baseY: reg.elevation.baseY,
    topY: reg.elevation.topY,
    outerRing,
    holes,
    aabb2D: logicalAABB2D,
    aabb3D: logicalAABB3D,
    areaSqMeters: logicalArea,
    locked: reg.locked,
    protectedVoid: reg.protectedVoid,
  };

  const entries: PolicyEvaluationEntry[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  if (reg.protectedVoid) {
    errors.push(`Região "${reg.id}" é um vazio protegido e não deve receber geometria sólida nem beiral`);
  }

  // 1. Determina beiral inicial pedido por aresta e identifica arestas fundidas
  const effectiveEdgeOverhangs: Record<HalfEdgeId, number> = {};
  const fusedSharedEdgeIds: HalfEdgeId[] = [];
  const fusedSegments: Array<{ a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number }; edgeId: HalfEdgeId }> = [];

  const desiredOuterOffsets: number[] = [];

  for (const e of outerEdges) {
    const isShared = e.twinEdgeId !== null;
    if (isShared) {
      fusedSharedEdgeIds.push(e.id);
      const nextE = topology.getHalfEdge(e.nextEdgeId);
      const vA = topology.getVertex(e.originVertexId);
      const vB = nextE ? topology.getVertex(nextE.originVertexId) : undefined;
      if (vA && vB) {
        fusedSegments.push({
          a: { x: vA.x, y: reg.elevation.topY, z: vA.z },
          b: { x: vB.x, y: reg.elevation.topY, z: vB.z },
          edgeId: e.id,
        });
      }
      const twin = topology.getHalfEdge(e.twinEdgeId!);
      if (twin) {
        entries.push({
          classification: 'shared_boundary_fusion',
          allowed: true,
          targetRegionId: twin.regionId,
          edgeId: e.id,
          measuredValueMeters: 0,
          message: `Aresta "${e.id}" partilhada com "${twin.regionId}" usa fusão visual sem parede dupla nem beiral invasivo`,
        });
      }
    }

    let requested = 0;
    if (spec.visual.overlapPolicy === 'clip_to_logical') {
      requested = 0;
    } else if (spec.visual.edgeFilter === 'explicit_edges') {
      requested = spec.visual.perEdgeOverhangMeters?.[e.id] ?? 0;
    } else if (spec.visual.edgeFilter === 'open_exterior_only') {
      requested = isShared
        ? 0
        : spec.visual.perEdgeOverhangMeters?.[e.id] ?? spec.visual.overhangMeters;
    } else {
      requested = isShared
        ? 0
        : spec.visual.perEdgeOverhangMeters?.[e.id] ?? spec.visual.overhangMeters;
    }

    if (requested < 0) requested = 0;
    if (requested > spec.visual.maxPermittedOverhangMeters) {
      warnings.push(
        `Beiral pedido (${requested.toFixed(3)}m) na aresta "${e.id}" excede máximo permitido (${spec.visual.maxPermittedOverhangMeters.toFixed(3)}m)`
      );
      if (spec.visual.clipToSafeClearance) {
        requested = spec.visual.maxPermittedOverhangMeters;
      } else {
        errors.push(
          `Beiral (${requested.toFixed(3)}m) excede o máximo permitido para "${spec.visual.assetFamilyId}" (${spec.visual.maxPermittedOverhangMeters.toFixed(3)}m)`
        );
      }
    }

    effectiveEdgeOverhangs[e.id] = requested;
    desiredOuterOffsets.push(requested);
  }

  // 2. Verifica restrições de proximidade contra outras regiões na mesma camada:
  //    - Vazios protegidos (`protectedVoid`)
  //    - Regiões vizinhas desligadas (prevenção de ponte falsa / gap bridge)
  //    - Regiões bloqueadas (`locked`)
  const maxReq = desiredOuterOffsets.reduce((m, x) => Math.max(m, x), 0);
  const searchRadius = maxReq + spec.visual.gapSafetyClearanceMeters + 0.5;
  const nearby = topology.queryNearbyRegions(reg.id, searchRadius);

  const checkAndClipEdgeForNeighbor = (
    edge: SpatialHalfEdge,
    edgeIdx: number,
    neighborId: RegionId,
    neighborOuter: Vec2XZ[],
    neighborHoles: Vec2XZ[][],
    distToNeighbor: number,
    isVoidOrGap: boolean,
    neighborLocked: boolean
  ) => {
    const req = desiredOuterOffsets[edgeIdx];
    if (req <= 1e-5 || edge.twinEdgeId !== null) return;

    // A distância mínima desta aresta específica ao contorno do vizinho
    const vA = topology.getVertex(edge.originVertexId);
    const nextE = topology.getHalfEdge(edge.nextEdgeId);
    const vB = nextE ? topology.getVertex(nextE.originVertexId) : undefined;
    if (!vA || !vB) return;

    const edgeSegDist = segmentToPolygonDistanceXZ(vA, vB, neighborOuter, neighborHoles);
    const actualDist = Math.max(distToNeighbor, edgeSegDist);
    const maxSafe = Math.max(0, actualDist - spec.visual.gapSafetyClearanceMeters);

    // Só interfere se o beiral desta aresta chegar perto/atravessar a distância até o vizinho
    if (req <= maxSafe + 1e-5) return;

    if (isVoidOrGap) {
      if (spec.visual.clipToSafeClearance) {
        desiredOuterOffsets[edgeIdx] = maxSafe;
        effectiveEdgeOverhangs[edge.id] = maxSafe;
        warnings.push(
          `Beiral na aresta "${edge.id}" recortado de ${req.toFixed(3)}m para ${maxSafe.toFixed(3)}m para preservar vão/vazio "${neighborId}"`
        );
      } else {
        errors.push(
          `Beiral de ${req.toFixed(3)}m na aresta "${edge.id}" invade vazio protegido ou fecha vão intencional até "${neighborId}" (dist=${actualDist.toFixed(3)}m)`
        );
        entries.push({
          classification: 'forbidden_protected_void_intrusion',
          allowed: false,
          targetRegionId: neighborId,
          edgeId: edge.id,
          measuredValueMeters: req,
          message: `Beiral invade vazio protegido/vão intencional até "${neighborId}"`,
        });
      }
      return;
    }

    // Região vizinha sólida desligada (não-void):
    if (spec.visual.overlapPolicy === 'intentional_visual_overlap' && !neighborLocked) {
      // Permite sobreposição visual intencional se houver separação vertical contra z-fighting
      return;
    }

    if (spec.visual.clipToSafeClearance) {
      desiredOuterOffsets[edgeIdx] = maxSafe;
      effectiveEdgeOverhangs[edge.id] = maxSafe;
      warnings.push(
        `Beiral na aresta "${edge.id}" ajustado para ${maxSafe.toFixed(3)}m para evitar ponte falsa com "${neighborId}"`
      );
    } else {
      const cls: OverlapPolicyClassification = neighborLocked
        ? 'forbidden_neighbor_claim'
        : 'forbidden_gap_bridge';
      errors.push(
        `Beiral de ${req.toFixed(3)}m na aresta "${edge.id}" cria ponte/invasão sobre "${neighborId}" (folga livre ${actualDist.toFixed(3)}m)`
      );
      entries.push({
        classification: cls,
        allowed: false,
        targetRegionId: neighborId,
        edgeId: edge.id,
        measuredValueMeters: req,
        message: neighborLocked
          ? `Beiral invade geometria protegida (locked) de "${neighborId}"`
          : `Beiral transpõe vão intencional para "${neighborId}"`,
      });
    }
  };

  for (const match of nearby) {
    if (match.relation === 'edge_shared') continue;
    const neighbor = topology.getRegion(match.regionId);
    if (!neighbor) continue;
    const nOuter = topology.getRegionOuterRingXZ(neighbor.id);
    const nHoles = topology.getRegionHolesRingsXZ(neighbor.id);
    const isVoidOrGap =
      neighbor.protectedVoid ||
      (match.relation === 'nearby_disconnected' &&
        spec.visual.overlapPolicy !== 'intentional_visual_overlap');

    for (let i = 0; i < outerEdges.length; i++) {
      checkAndClipEdgeForNeighbor(
        outerEdges[i],
        i,
        neighbor.id,
        nOuter,
        nHoles,
        match.distanceMeters,
        isVoidOrGap,
        neighbor.locked
      );
    }
  }

  // 3. Gera contorno visual exterior (offset variável por aresta) + furos (preservando furos protegidos!)
  const visualTopY = reg.elevation.topY + spec.visual.topCrownBiasMeters;
  const eaveBottomY = visualTopY - spec.visual.eaveDropMeters;

  const visualOuterOffsetRes = offsetPolygonRingVariableXZ(outerRing, desiredOuterOffsets);
  if (!visualOuterOffsetRes.ok) {
    errors.push(
      `Falha ao gerar contorno de beiral visual: ${visualOuterOffsetRes.reason ?? 'geometria inválida'}`
    );
  }
  const visualOuterRing = visualOuterOffsetRes.ok ? visualOuterOffsetRes.ring : outerRing;

  // Para furos internos protegidos: beiral nunca pode fechar um furo (máximo metade de folga ou 0 em clip)
  const holeStartEdges = reg.holeLoopEdgeIds.map((id) => topology.getLoopEdges(id));
  const visualHoles: Vec2XZ[][] = [];

  for (let hi = 0; hi < holes.length; hi++) {
    const holeRing = holes[hi];
    const hEdges = holeStartEdges[hi] ?? [];
    const holeOffsets: number[] = [];

    for (let j = 0; j < holeRing.length; j++) {
      const he = hEdges[j];
      const isShared = he ? he.twinEdgeId !== null : false;
      let off =
        isShared || spec.visual.overlapPolicy === 'clip_to_logical'
          ? 0
          : spec.visual.overhangMeters * 0.5;
      if (he && spec.visual.perEdgeOverhangMeters?.[he.id] !== undefined) {
        off = isShared ? 0 : spec.visual.perEdgeOverhangMeters[he.id];
      }
      if (he) effectiveEdgeOverhangs[he.id] = off;
      holeOffsets.push(off);
    }

    const hRes = offsetPolygonRingVariableXZ(holeRing, holeOffsets);
    if (!hRes.ok) {
      if (spec.visual.clipToSafeClearance) {
        visualHoles.push(holeRing.map((p) => ({ x: p.x, z: p.z })));
      } else {
        errors.push(`Beiral fecharia ou corromperia furo #${hi} da região "${reg.id}"`);
        entries.push({
          classification: 'forbidden_protected_void_intrusion',
          allowed: false,
          measuredValueMeters: Math.max(...holeOffsets),
          message: `Beiral compromete abertura/furo #${hi} de "${reg.id}"`,
        });
        visualHoles.push(holeRing.map((p) => ({ x: p.x, z: p.z })));
      }
    } else {
      // Verifica que nenhum beiral no furo colide com ilhas dentro do furo
      let safeHoleRing = hRes.ring;
      for (const match of nearby) {
        const other = topology.getRegion(match.regionId);
        if (!other) continue;
        const otherOuter = topology.getRegionOuterRingXZ(other.id);
        const insideLogicalHole =
          classifyPointInPolygonWithHolesXZ(otherOuter[0], holeRing, []) !== 'outside';
        if (!insideLogicalHole) continue;
        const crosses = computeRingEdgesIntersection(safeHoleRing, otherOuter);
        const islandEscapedVisualHole =
          classifyPointInPolygonWithHolesXZ(otherOuter[0], safeHoleRing, []) === 'outside';
        if (crosses || islandEscapedVisualHole) {
          if (spec.visual.clipToSafeClearance) {
            safeHoleRing = holeRing.map((p) => ({ x: p.x, z: p.z }));
          } else {
            errors.push(`Beiral de furo em "${reg.id}" colide com região interna "${other.id}"`);
            entries.push({
              classification: 'forbidden_gap_bridge',
              allowed: false,
              targetRegionId: other.id,
              message: `Beiral de furo preenche fosso até "${other.id}"`,
            });
          }
        }
      }
      visualHoles.push(safeHoleRing);
    }
  }

  // 4. Verifica interações visuais entre componentes já avaliados (z-fighting / sobreposição intencional / invasão pós-miter)
  const visualAABB2D = computeRingAABB(visualOuterRing);
  const visualAABB3D = makeAABB3D(visualAABB2D, Math.min(reg.elevation.baseY, eaveBottomY), visualTopY);
  const maxAppliedOverhangMeters = Object.values(effectiveEdgeOverhangs).reduce(
    (m, v) => Math.max(m, v),
    0
  );

  if (maxAppliedOverhangMeters > 1e-5) {
    entries.push({
      classification: 'permitted_visual_overhang',
      allowed: true,
      measuredValueMeters: maxAppliedOverhangMeters,
      message: `Beiral visual controlado até ${maxAppliedOverhangMeters.toFixed(3)}m sem reclamar propriedade lógica`,
    });
  }

  for (const other of existingEvaluations) {
    if (other.regionId === reg.id) continue;
    if (!aabbs3DOverlapXZ(visualAABB2D, other.visual.aabb2D)) continue;

    // Sobreposição horizontal das malhas visuais existe
    const dist = distanceBetweenPolygonsXZ(
      visualOuterRing,
      visualHoles,
      other.visual.visualOuterRing,
      other.visual.visualHoles
    );
    if (dist > 1e-4) continue;

    // Verifica se a sobreposição é entre vizinhos ligados por aresta partilhada (shared_boundary_fusion)
    const shareEdge = topology.findEdgeNeighbors(reg.id).includes(other.regionId);
    const sameTop = Math.abs(visualTopY - other.visual.topY) < spec.visual.zFightMinSeparationMeters;

    if (shareEdge) {
      // Para vizinhos já fundidos por aresta, só há conflito se o beiral invadir o INTERIOR lógico do vizinho
      const entersOtherLogical = visualOuterRing.some(
        (p) =>
          classifyPointInPolygonWithHolesXZ(p, other.logical.outerRing, other.logical.holes) ===
          'interior'
      );
      if (!entersOtherLogical) {
        continue;
      }
    }

    // Verifica se visual de A entra no interior sólido/visual de B (ou vice-versa)
    const entersInteriorOfOther =
      visualOuterRing.some(
        (p) =>
          classifyPointInPolygonWithHolesXZ(p, other.visual.visualOuterRing, other.visual.visualHoles) ===
          'interior'
      ) ||
      other.visual.visualOuterRing.some(
        (p) => classifyPointInPolygonWithHolesXZ(p, visualOuterRing, visualHoles) === 'interior'
      ) ||
      computeRingEdgesIntersection(visualOuterRing, other.visual.visualOuterRing);

    if (!entersInteriorOfOther) continue;

    if (other.logical.protectedVoid) {
      errors.push(`Geometria visual de "${reg.id}" invade o vazio protegido de "${other.regionId}"`);
      entries.push({
        classification: 'forbidden_protected_void_intrusion',
        allowed: false,
        targetRegionId: other.regionId,
        message: `Beiral invade vazio protegido "${other.regionId}"`,
      });
      continue;
    }

    if (sameTop && Math.max(eaveBottomY, other.visual.eaveBottomY) < Math.min(visualTopY, other.visual.topY)) {
      errors.push(
        `Risco de z-fighting coplanar entre "${reg.id}" (topY=${visualTopY.toFixed(4)}) e "${other.regionId}" (topY=${other.visual.topY.toFixed(4)})`
      );
      entries.push({
        classification: 'forbidden_z_fighting_coplanar',
        allowed: false,
        targetRegionId: other.regionId,
        measuredValueMeters: Math.abs(visualTopY - other.visual.topY),
        message: `Superfícies visuais coplanares causam z-fighting com "${other.regionId}"`,
      });
    } else if (spec.visual.overlapPolicy === 'intentional_visual_overlap') {
      entries.push({
        classification: 'intentional_visual_overlap',
        allowed: true,
        targetRegionId: other.regionId,
        measuredValueMeters: Math.abs(visualTopY - other.visual.topY),
        message: `Sobreposição visual intencional com "${other.regionId}" preservando identidade lógica separada`,
      });
    } else {
      errors.push(
        `Sobreposição visual não autorizada com "${other.regionId}" sob política "${spec.visual.overlapPolicy}"`
      );
      entries.push({
        classification: 'forbidden_neighbor_claim',
        allowed: false,
        targetRegionId: other.regionId,
        message: `Sobreposição visual não autorizada sobre "${other.regionId}"`,
      });
    }
  }

  // 5. Envolvente de Colisão e Superfície Caminhável (estritamente desacoplada do beiral decorativo)
  const explicitCollOverhang = spec.collision.explicitCollisionOverhangMeters ?? 0;
  if (explicitCollOverhang > 1e-4) {
    errors.push(
      `Colisão tentou estender-se ${explicitCollOverhang.toFixed(3)}m para fora da região lógica sem suporte estrutural`
    );
    entries.push({
      classification: 'forbidden_collision_overhang_mismatch',
      allowed: false,
      measuredValueMeters: explicitCollOverhang,
      message: 'Colisão não pode copiar automaticamente o beiral visual sobre o vazio',
    });
  }

  let walkableOuterRing = outerRing.map((p) => ({ x: p.x, z: p.z }));
  let walkableHoles = holes.map((h) => h.map((p) => ({ x: p.x, z: p.z })));

  if (spec.collision.colliderPolicy === 'safety_inset' && spec.collision.safetyInsetMeters > 1e-4) {
    const insetOffsets = outerRing.map(() => -spec.collision.safetyInsetMeters);
    const insetRes = offsetPolygonRingVariableXZ(outerRing, insetOffsets);
    if (!insetRes.ok) {
      errors.push(
        `Recuo de segurança (${spec.collision.safetyInsetMeters}m) colapsou a superfície caminhável`
      );
      entries.push({
        classification: 'forbidden_collision_overhang_mismatch',
        allowed: false,
        message: 'Recuo de segurança colapsou colisão caminhável',
      });
    } else {
      walkableOuterRing = insetRes.ring;
    }
  }

  const collisionAABB2D = computeRingAABB(walkableOuterRing);
  const collisionAABB3D = makeAABB3D(collisionAABB2D, reg.elevation.baseY, reg.elevation.topY);
  const walkableAreaSqMeters =
    Math.abs(signedAreaXZ(walkableOuterRing)) -
    walkableHoles.reduce((acc, h) => acc + Math.abs(signedAreaXZ(h)), 0);

  const evaluateWalkableAtXZ = (x: number, z: number) => {
    if (reg.protectedVoid) return null;
    if (
      x < collisionAABB2D.minX - 1e-4 ||
      x > collisionAABB2D.maxX + 1e-4 ||
      z < collisionAABB2D.minZ - 1e-4 ||
      z > collisionAABB2D.maxZ + 1e-4
    ) {
      return null;
    }
    const status = classifyPointInPolygonWithHolesXZ({ x, z }, walkableOuterRing, walkableHoles);
    if (status === 'outside') return null;
    return {
      heightMeters: reg.elevation.topY,
      normal: { x: 0, y: 1, z: 0 },
      profile: spec.collision.surfaceProfile,
    };
  };

  const visualAreaSqMeters =
    Math.abs(signedAreaXZ(visualOuterRing)) -
    visualHoles.reduce((acc, h) => acc + Math.abs(signedAreaXZ(h)), 0);

  const classifications = Array.from(new Set(entries.map((e) => e.classification)));

  return {
    regionId: reg.id,
    assetFamilyId: spec.visual.assetFamilyId,
    logical,
    visual: {
      visualOuterRing,
      visualHoles,
      effectiveEdgeOverhangs,
      fusedSharedEdgeIds,
      topY: visualTopY,
      eaveBottomY,
      aabb2D: visualAABB2D,
      aabb3D: visualAABB3D,
      visualAreaSqMeters,
      maxAppliedOverhangMeters,
    },
    collision: {
      walkableOuterRing,
      walkableHoles,
      solidBodyOuterRing: outerRing.map((p) => ({ x: p.x, z: p.z })),
      solidBodyHoles: holes.map((h) => h.map((p) => ({ x: p.x, z: p.z }))),
      topY: reg.elevation.topY,
      baseY: reg.elevation.baseY,
      aabb2D: collisionAABB2D,
      aabb3D: collisionAABB3D,
      walkableAreaSqMeters,
      surfaceProfile: spec.collision.surfaceProfile,
      evaluateWalkableAtXZ,
    },
    validation: {
      valid: errors.length === 0,
      classifications,
      entries,
      errors,
      warnings,
    },
    debugOverlay: {
      logicalLoop: outerRing.map((p) => ({ x: p.x, y: reg.elevation.topY + 0.01, z: p.z })),
      visualOverhangLoop: visualOuterRing.map((p) => ({ x: p.x, y: visualTopY + 0.02, z: p.z })),
      walkableCollisionLoop: walkableOuterRing.map((p) => ({
        x: p.x,
        y: reg.elevation.topY + 0.015,
        z: p.z,
      })),
      holeLogicalLoops: holes.map((h) =>
        h.map((p) => ({ x: p.x, y: reg.elevation.topY + 0.01, z: p.z }))
      ),
      holeVisualLoops: visualHoles.map((h) =>
        h.map((p) => ({ x: p.x, y: visualTopY + 0.02, z: p.z }))
      ),
      fusedSegments,
    },
  };
}
