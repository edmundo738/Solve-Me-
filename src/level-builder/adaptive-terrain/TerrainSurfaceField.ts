import { DEFAULT_SURFACE_PROFILES } from '../schema/SurfaceProfile';
import {
  classifyPointInPolygonWithHolesXZ,
  computeRingCentroidXZ,
  pointDistanceToSegmentXZ,
} from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { RegionId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import type {
  AdaptiveGroundFamilyId,
  AdaptiveGroundFamilyPreset,
  AdaptiveSurfaceSample,
  ClassifiedTerrainCorner,
  ClassifiedTerrainEdge,
  TerrainCornerContextKind,
  TerrainEdgeContextKind,
  TerrainSlopeConfig,
} from './AdaptiveTerrainTypes';

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function createAdaptiveGroundFamilyPreset(
  familyId: AdaptiveGroundFamilyId,
  overrides?: Partial<AdaptiveGroundFamilyPreset>
): AdaptiveGroundFamilyPreset {
  switch (familyId) {
    case 'meadow_terrace':
      return {
        familyId: 'meadow_terrace',
        label: 'Prado em Terraço Adaptativo',
        surfaceProfile: DEFAULT_SURFACE_PROFILES.grass,
        reliefMode: 'flat_undulating',
        interiorWaveAmplitudeMeters: 0.055,
        interiorWaveFrequency: 0.85,
        moundCrownHeightMeters: 0.16,
        openEdgeBevelDropMeters: 0.05,
        openEdgeBevelWidthMeters: 0.38,
        openEdgeOverhangMeters: 0.24,
        crownLipThicknessMeters: 0.16,
        sideFootBatterMeters: 0.09,
        meshResolutionMeters: 1.15,
        outerCornerBevelMeters: 0.12,
        seamElevationToleranceMeters: 0.02,
        ...overrides,
      };
    case 'rocky_highland':
      return {
        familyId: 'rocky_highland',
        label: 'Planalto Rochoso Esculpido',
        surfaceProfile: DEFAULT_SURFACE_PROFILES.rock,
        reliefMode: 'flat_undulating',
        interiorWaveAmplitudeMeters: 0.045,
        interiorWaveFrequency: 1.35,
        moundCrownHeightMeters: 0.12,
        openEdgeBevelDropMeters: 0.03,
        openEdgeBevelWidthMeters: 0.26,
        openEdgeOverhangMeters: 0.18,
        crownLipThicknessMeters: 0.22,
        sideFootBatterMeters: 0.14,
        meshResolutionMeters: 1.25,
        outerCornerBevelMeters: 0.08,
        seamElevationToleranceMeters: 0.02,
        ...overrides,
      };
    case 'dirt_mound':
      return {
        familyId: 'dirt_mound',
        label: 'Lomba de Terra Compacta',
        surfaceProfile: DEFAULT_SURFACE_PROFILES.dirt,
        reliefMode: 'rounded_mound',
        interiorWaveAmplitudeMeters: 0.035,
        interiorWaveFrequency: 1.0,
        moundCrownHeightMeters: 0.22,
        openEdgeBevelDropMeters: 0.07,
        openEdgeBevelWidthMeters: 0.45,
        openEdgeOverhangMeters: 0.14,
        crownLipThicknessMeters: 0.14,
        sideFootBatterMeters: 0.18,
        meshResolutionMeters: 1.1,
        outerCornerBevelMeters: 0.15,
        seamElevationToleranceMeters: 0.02,
        ...overrides,
      };
  }
}

export interface AdaptiveSurfaceContext {
  regionId: RegionId;
  baseY: number;
  topY: number;
  outerRing: Vec2XZ[];
  holes: Vec2XZ[][];
  centroid: Vec2XZ;
  preset: AdaptiveGroundFamilyPreset;
  slope?: TerrainSlopeConfig;
  seedOffset: number;
  classifiedEdges: ClassifiedTerrainEdge[];
  classifiedCorners: ClassifiedTerrainCorner[];
}

/**
 * Classifica cada semi-aresta e cada vértice de uma região com base na topologia Half-Edge real:
 *  - partilhada ao mesmo nível (`shared_same_level`) -> altura presa ao plano da costura (zero fenda)
 *  - partilhada com degrau vertical (`shared_step_riser`) -> perfil de degrau lateral coerente
 *  - aberta exterior (`open_exterior`) -> beiral + chanfro suave + saia estratificada
 *  - contorno de furo protegido (`protected_hole_rim`) -> remate nítido sem obstruir o vazio.
 */
export function buildAdaptiveSurfaceContext(
  topology: HalfEdgeTopology,
  regionId: RegionId,
  preset: AdaptiveGroundFamilyPreset,
  slope?: TerrainSlopeConfig,
  seed = 0
): AdaptiveSurfaceContext {
  const reg = topology.getRegion(regionId);
  if (!reg) {
    throw new Error(`Região "${regionId}" não existe na HalfEdgeTopology`);
  }

  const outerEdges = topology.getRegionOuterEdges(regionId);
  const outerRing = topology.getRegionOuterRingXZ(regionId);
  const holes = topology.getRegionHolesRingsXZ(regionId);
  const holeLoops = reg.holeLoopEdgeIds.map((hid) => topology.getLoopEdges(hid));

  const classifiedEdges: ClassifiedTerrainEdge[] = [];

  const classifyLoop = (edges: ReturnType<typeof topology.getRegionOuterEdges>, kind: 'outer' | 'hole') => {
    for (const e of edges) {
      const next = topology.getHalfEdge(e.nextEdgeId);
      const vA = topology.getVertex(e.originVertexId);
      const vB = next ? topology.getVertex(next.originVertexId) : undefined;
      if (!vA || !vB) continue;

      const twin = e.twinEdgeId ? topology.getHalfEdge(e.twinEdgeId) : undefined;
      const neighbor = twin ? topology.getRegion(twin.regionId) : undefined;

      let context: TerrainEdgeContextKind;
      let deltaY = 0;
      let overhang = 0;

      if (neighbor) {
        deltaY = reg.elevation.topY - neighbor.elevation.topY;
        if (Math.abs(deltaY) <= preset.seamElevationToleranceMeters && !neighbor.protectedVoid) {
          context = 'shared_same_level';
          overhang = 0;
        } else {
          context = 'shared_step_riser';
          // Se esta região é mais alta que o vizinho abaixo, pode exibir micro-beiral seguro se houver degrau real
          overhang = deltaY > 0.12 ? Math.min(preset.openEdgeOverhangMeters * 0.5, 0.12) : 0;
        }
      } else if (kind === 'hole') {
        context = 'protected_hole_rim';
        overhang = preset.openEdgeOverhangMeters * 0.4;
      } else {
        context = 'open_exterior';
        overhang = preset.openEdgeOverhangMeters;
      }

      classifiedEdges.push({
        edgeId: e.id,
        loopKind: kind,
        neighborRegionId: neighbor?.id ?? null,
        context,
        effectiveOverhangMeters: overhang,
        boundaryElevationDeltaMeters: deltaY,
        a: { x: vA.x, z: vA.z },
        b: { x: vB.x, z: vB.z },
      });
    }
  };

  classifyLoop(outerEdges, 'outer');
  for (const hLoop of holeLoops) {
    classifyLoop(hLoop, 'hole');
  }

  // Classificação contextual de cantos
  const classifiedCorners: ClassifiedTerrainCorner[] = [];
  for (let i = 0; i < outerEdges.length; i++) {
    const prevE = outerEdges[(i - 1 + outerEdges.length) % outerEdges.length];
    const currE = outerEdges[i];
    const prevClass = classifiedEdges.find((ce) => ce.edgeId === prevE.id)!;
    const currClass = classifiedEdges.find((ce) => ce.edgeId === currE.id)!;
    const vPrev = topology.getVertex(prevE.originVertexId)!;
    const vCurr = topology.getVertex(currE.originVertexId)!;
    const currNext = topology.getHalfEdge(currE.nextEdgeId)!;
    const vNext = topology.getVertex(currNext.originVertexId)!;

    const dx1 = vCurr.x - vPrev.x;
    const dz1 = vCurr.z - vPrev.z;
    const dx2 = vNext.x - vCurr.x;
    const dz2 = vNext.z - vCurr.z;
    // Em CCW visto de +Y: cross = dz1*dx2 - dx1*dz2; positivo = dobra à ESQUERDA (canto convexo), negativo = côncavo
    const cross = dz1 * dx2 - dx1 * dz2;
    const dot = dx1 * dx2 + dz1 * dz2;
    const turnRad = Math.atan2(cross, dot);

    let cornerKind: TerrainCornerContextKind;
    if (
      prevClass.context === 'shared_same_level' ||
      currClass.context === 'shared_same_level' ||
      vCurr.incidentEdgeIds.some((eid) => {
        const he = topology.getHalfEdge(eid);
        return he !== undefined && he.regionId !== regionId;
      })
    ) {
      cornerKind = 'shared_seam_vertex';
    } else if (turnRad < -0.05) {
      cornerKind = 'concave_outer_corner';
    } else {
      cornerKind = 'convex_outer_corner';
    }

    classifiedCorners.push({
      vertexId: vCurr.id,
      positionXZ: { x: vCurr.x, z: vCurr.z },
      context: cornerKind,
      exteriorTurnRad: turnRad,
    });
  }

  for (const hLoop of holeLoops) {
    for (const he of hLoop) {
      const v = topology.getVertex(he.originVertexId);
      if (v) {
        classifiedCorners.push({
          vertexId: v.id,
          positionXZ: { x: v.x, z: v.z },
          context: 'hole_rim_corner',
          exteriorTurnRad: 0,
        });
      }
    }
  }

  return {
    regionId,
    baseY: reg.elevation.baseY,
    topY: reg.elevation.topY,
    outerRing,
    holes,
    centroid: computeRingCentroidXZ(outerRing),
    preset,
    slope,
    seedOffset: ((seed * 2654435761) >>> 0) % 1000 * 0.0137,
    classifiedEdges,
    classifiedCorners,
  };
}

/**
 * Avalia altura contínua do terreno adaptativo num ponto (x, z) qualquer:
 *  - Nas arestas partilhadas (`shared_same_level`), a altura converge EXATAMENTE para o plano base/slope
 *    sem ondulação nem chanfro -> garante costura hermética (zero fenda) entre regiões irregulares vizinhas.
 *  - No interior, aplica ondulação orgânica ou cúpula suave proporcional à distância às costuras.
 *  - Nas bordas exteriores abertas (`open_exterior`), aplica chanfro suave configurável.
 */
export function evaluateAdaptiveTerrainHeightXZ(
  ctx: AdaptiveSurfaceContext,
  x: number,
  z: number
): number {
  let baseHeight = ctx.topY;

  if (ctx.slope && Math.abs(ctx.slope.grade) > 1e-6) {
    const dx = x - ctx.slope.originXZ.x;
    const dz = z - ctx.slope.originXZ.z;
    baseHeight += (dx * ctx.slope.dirXZ.x + dz * ctx.slope.dirXZ.z) * ctx.slope.grade;
  }

  // Distância mínima às bordas com costura estrita vs bordas abertas
  let minDistAnyBoundary = Infinity;
  let minDistSharedSeam = Infinity;
  let minDistOpenExterior = Infinity;

  for (const edge of ctx.classifiedEdges) {
    const d = pointDistanceToSegmentXZ({ x, z }, edge.a, edge.b).distance;
    if (d < minDistAnyBoundary) minDistAnyBoundary = d;
    if (edge.context === 'shared_same_level' || edge.context === 'shared_step_riser') {
      if (d < minDistSharedSeam) minDistSharedSeam = d;
    } else if (edge.context === 'open_exterior') {
      if (d < minDistOpenExterior) minDistOpenExterior = d;
    }
  }

  // Fator de isolamento nas costuras partilhadas (sempre 0 exato em cima da aresta partilhada!)
  const seamBand = 0.65;
  const seamEnvelope =
    minDistSharedSeam === Infinity ? 1.0 : smooth01(minDistSharedSeam / seamBand);
  const boundaryEnvelope = smooth01(minDistAnyBoundary / 0.75);

  let deltaY = 0;

  // 1. Relevo orgânico interior (nulo nas bordas para manter estanqueidade entre regiões)
  if (ctx.preset.interiorWaveAmplitudeMeters > 1e-5) {
    const freq = ctx.preset.interiorWaveFrequency;
    const wave =
      Math.sin((x * 1.15 + ctx.seedOffset) * freq) *
        Math.cos((z * 0.95 - ctx.seedOffset * 0.7) * freq) *
        0.68 +
      Math.sin((x * 1.85 - z * 1.55 + ctx.seedOffset) * freq) * 0.32;
    deltaY += wave * ctx.preset.interiorWaveAmplitudeMeters * boundaryEnvelope * seamEnvelope;
  }

  // 2. Modo cúpula suave para montes / colinas irregulares
  if (ctx.preset.reliefMode === 'rounded_mound' && ctx.preset.moundCrownHeightMeters > 1e-5) {
    const distCenter = Math.hypot(x - ctx.centroid.x, z - ctx.centroid.z);
    const radiusScale = Math.max(1.2, minDistAnyBoundary + distCenter);
    const radialT = smooth01(1 - distCenter / radiusScale);
    deltaY +=
      ctx.preset.moundCrownHeightMeters * radialT * boundaryEnvelope * seamEnvelope;
  }

  // 3. Chanfro natural suave nas bordas exteriores abertas (nunca ao longo de arestas partilhadas!)
  if (
    ctx.preset.openEdgeBevelDropMeters > 1e-5 &&
    ctx.preset.openEdgeBevelWidthMeters > 1e-5 &&
    minDistOpenExterior < ctx.preset.openEdgeBevelWidthMeters
  ) {
    const tOpen = 1 - smooth01(minDistOpenExterior / ctx.preset.openEdgeBevelWidthMeters);
    // atenua perto de vértices de costura partilhada para não abrir rasgão no canto partilhado
    deltaY -= ctx.preset.openEdgeBevelDropMeters * tOpen * seamEnvelope;
  }

  return baseHeight + deltaY;
}

/**
 * Amostragem completa (altura + normal contínua + perfil + flag se ponto está no núcleo lógico).
 * Fonte única de verdade partilhada entre geração de malha e física/gameplay.
 */
export function sampleAdaptiveTerrainSurface(
  ctx: AdaptiveSurfaceContext,
  x: number,
  z: number,
  includeOverhangVisualOuterRing?: readonly Vec2XZ[],
  includeOverhangVisualHoles?: readonly (readonly Vec2XZ[])[]
): AdaptiveSurfaceSample | null {
  const logicalStatus = classifyPointInPolygonWithHolesXZ({ x, z }, ctx.outerRing, ctx.holes);
  const insideLogical = logicalStatus !== 'outside';

  let insideVisual = insideLogical;
  if (!insideLogical && includeOverhangVisualOuterRing) {
    const visHoles = includeOverhangVisualHoles ?? [];
    insideVisual =
      classifyPointInPolygonWithHolesXZ({ x, z }, includeOverhangVisualOuterRing, visHoles) !==
      'outside';
  }

  if (!insideLogical && !insideVisual) return null;

  const h = evaluateAdaptiveTerrainHeightXZ(ctx, x, z);
  const eps = 0.04;
  const hx1 = evaluateAdaptiveTerrainHeightXZ(ctx, x + eps, z);
  const hx0 = evaluateAdaptiveTerrainHeightXZ(ctx, x - eps, z);
  const hz1 = evaluateAdaptiveTerrainHeightXZ(ctx, x, z + eps);
  const hz0 = evaluateAdaptiveTerrainHeightXZ(ctx, x, z - eps);

  const dhdx = (hx1 - hx0) / (2 * eps);
  const dhdz = (hz1 - hz0) / (2 * eps);
  const invLen = 1 / Math.hypot(-dhdx, 1, -dhdz);

  return {
    heightMeters: h,
    normal: {
      x: -dhdx * invLen,
      y: 1 * invLen,
      z: -dhdz * invLen,
    },
    profile: ctx.preset.surfaceProfile,
    insideLogical,
  };
}
