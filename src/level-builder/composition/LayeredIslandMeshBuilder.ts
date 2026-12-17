import * as THREE from 'three/webgpu';
import type { TileMaterialSlot } from '../materials/TileMaterialLibrary';
import {
  computeRingCentroidXZ,
  cross2DXZ,
} from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { RegionId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import { inspectGeometryIntegrity } from '../transitions/TransitionBuilder';
import type {
  BiomeMaterialId,
  BuiltLayeredIslandResult,
  BuiltStratumLayerMesh,
  FloatingIslandUndersideMode,
  LayeredStrataProfile,
  TerrainStratumLayerSpec,
} from './CompositionTypes';

export const BIOME_COLORS: Record<BiomeMaterialId, THREE.Color> = {
  grass: new THREE.Color('#75AB54'),
  dirt: new THREE.Color('#9A5F3D'),
  rock: new THREE.Color('#8D7E6E'),
  sand: new THREE.Color('#C8A474'),
  water: new THREE.Color('#3B9B8E'),
  road: new THREE.Color('#6F7682'),
  wood: new THREE.Color('#A67143'),
};

export function createDefaultStrataProfile(
  topBiome: BiomeMaterialId = 'grass',
  undersideMode: FloatingIslandUndersideMode = 'faceted_excavated',
  overrides?: Partial<LayeredStrataProfile>
): LayeredStrataProfile {
  const topColorHex =
    topBiome === 'rock'
      ? '#8D7E6E'
      : topBiome === 'dirt'
        ? '#9A5F3D'
        : topBiome === 'sand'
          ? '#C8A474'
          : topBiome === 'road'
            ? '#6F7682'
            : topBiome === 'wood'
              ? '#A67143'
              : '#75AB54';

  const layers: TerrainStratumLayerSpec[] = [
    {
      role: 'surface_turf',
      materialId: topBiome,
      thicknessMeters: 0.18,
      taperScaleBottom: undersideMode === 'grounded_flat' ? 1.0 : 0.96,
      colorHex: topColorHex,
    },
    {
      role: 'upper_dirt',
      materialId: topBiome === 'rock' ? 'rock' : 'dirt',
      thicknessMeters: 0.42,
      taperScaleBottom: undersideMode === 'grounded_flat' ? 1.0 : 0.76,
      colorHex: topBiome === 'rock' ? '#7D7062' : '#9A5F3D',
    },
    {
      role: 'sub_rock',
      materialId: 'rock',
      thicknessMeters: 0.65,
      taperScaleBottom: undersideMode === 'grounded_flat' ? 1.0 : 0.42,
      colorHex: '#8D7E6E',
    },
    {
      role: 'deep_bedrock',
      materialId: 'rock',
      thicknessMeters: 0.75,
      taperScaleBottom: undersideMode === 'grounded_flat' ? 1.0 : 0.08,
      colorHex: '#5F554B',
    },
  ];

  return {
    profileId: `strata_${topBiome}_${undersideMode}`,
    undersideMode,
    layers,
    undersideKeelDepthMeters: undersideMode === 'grounded_flat' ? 0 : 2.0,
    keelSkewFactor: undersideMode === 'tapered_wedge' ? 0.18 : 0.09,
    exportSeparableLayers: true,
    ...overrides,
  };
}

function scaleRingTowardPointXZ(
  ring: readonly Vec2XZ[],
  target: Vec2XZ,
  scale: number,
  skewX: number,
  skewZ: number,
  seed: number,
  layerIdx: number,
  organicJitter: number
): Vec2XZ[] {
  return ring.map((p, vi) => {
    const t = Math.max(0.04, Math.min(1.05, scale));
    const jitter =
      organicJitter > 1e-4 && t < 0.98
        ? Math.sin(vi * 2.17 + layerIdx * 1.9 + seed) * organicJitter * (1 - t)
        : 0;
    const dx = p.x - target.x;
    const dz = p.z - target.z;
    return {
      x: target.x + skewX * (1 - t) + dx * (t + jitter),
      z: target.z + skewZ * (1 - t) + dz * (t - jitter * 0.5),
    };
  });
}

function buildBandGeometry(
  topRing: readonly Vec2XZ[],
  topHoles: readonly (readonly Vec2XZ[])[],
  botRing: readonly Vec2XZ[],
  botHoles: readonly (readonly Vec2XZ[])[],
  topY: number,
  botY: number,
  color: THREE.Color,
  includeTopCap: boolean,
  includeBottomCap: boolean,
  surfaceWaveAmplitude: number,
  seed: number
): {
  positions: number[];
  colors: number[];
  uvs: number[];
  indices: number[];
  topNormalsFixed: Set<number>;
  botNormalsFixed: Set<number>;
} {
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const topNormalsFixed = new Set<number>();
  const botNormalsFixed = new Set<number>();

  const pushVert = (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    col: THREE.Color,
    fixedKind?: 'top' | 'bot'
  ): number => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    colors.push(col.r, col.g, col.b);
    uvs.push(u, v);
    if (fixedKind === 'top') topNormalsFixed.add(idx);
    if (fixedKind === 'bot') botNormalsFixed.add(idx);
    return idx;
  };

  const evalSurfaceY = (x: number, z: number) =>
    surfaceWaveAmplitude > 1e-5
      ? topY + Math.sin(x * 0.8 + seed) * Math.cos(z * 0.75 - seed) * surfaceWaveAmplitude
      : topY;

  // 1. Tampa superior (+Y)
  if (includeTopCap) {
    const contour2D = topRing.map((p) => new THREE.Vector2(p.x, p.z));
    const holes2D = topHoles.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
    const allPts: Vec2XZ[] = [...topRing, ...topHoles.flat()];
    const tris = THREE.ShapeUtils.triangulateShape(contour2D, holes2D);
    const vMap = new Map<number, number>();
    const getV = (i: number) => {
      const ex = vMap.get(i);
      if (ex !== undefined) return ex;
      const p = allPts[i];
      const vi = pushVert(p.x, evalSurfaceY(p.x, p.z), p.z, p.x * 0.25, p.z * 0.25, color, 'top');
      vMap.set(i, vi);
      return vi;
    };
    for (const [ia, ib, ic] of tris) {
      const cr = cross2DXZ(allPts[ia], allPts[ib], allPts[ic]);
      if (Math.abs(cr) < 1e-9) continue;
      const va = getV(ia);
      const vb = getV(ib);
      const vc = getV(ic);
      if (cr > 0) indices.push(va, vb, vc);
      else indices.push(va, vc, vb);
    }
  }

  // 2. Paredes laterais do estrato (liga topRing -> botRing)
  const addWallLoop = (tRing: readonly Vec2XZ[], bRing: readonly Vec2XZ[], isOuter: boolean) => {
    const n = tRing.length;
    const darker = color.clone().multiplyScalar(0.84);
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const ta = tRing[i];
      const tb = tRing[next];
      const ba = bRing[i];
      const bb = bRing[next];
      const tYA = isOuter && includeTopCap ? evalSurfaceY(ta.x, ta.z) : topY;
      const tYB = isOuter && includeTopCap ? evalSurfaceY(tb.x, tb.z) : topY;
      const len = Math.hypot(tb.x - ta.x, tb.z - ta.z);

      const vTA = pushVert(ta.x, tYA, ta.z, 0, tYA * 0.5, color);
      const vTB = pushVert(tb.x, tYB, tb.z, len * 0.5, tYB * 0.5, color);
      const vBA = pushVert(ba.x, botY, ba.z, 0, botY * 0.5, darker);
      const vBB = pushVert(bb.x, botY, bb.z, len * 0.5, botY * 0.5, darker);

      indices.push(vTA, vBA, vTB);
      indices.push(vBA, vBB, vTB);
    }
  };

  addWallLoop(topRing, botRing, true);
  for (let hi = 0; hi < topHoles.length; hi++) {
    addWallLoop(topHoles[hi], botHoles[hi], false);
  }

  // 3. Tampa inferior (-Y)
  if (includeBottomCap) {
    const contour2D = botRing.map((p) => new THREE.Vector2(p.x, p.z));
    const holes2D = botHoles.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
    const allPts: Vec2XZ[] = [...botRing, ...botHoles.flat()];
    const tris = THREE.ShapeUtils.triangulateShape(contour2D, holes2D);
    const vMap = new Map<number, number>();
    const botCol = color.clone().multiplyScalar(0.76);
    const getV = (i: number) => {
      const ex = vMap.get(i);
      if (ex !== undefined) return ex;
      const p = allPts[i];
      const vi = pushVert(p.x, botY, p.z, p.x * 0.25, p.z * 0.25, botCol, 'bot');
      vMap.set(i, vi);
      return vi;
    };
    for (const [ia, ib, ic] of tris) {
      const cr = cross2DXZ(allPts[ia], allPts[ib], allPts[ic]);
      if (Math.abs(cr) < 1e-9) continue;
      const va = getV(ia);
      const vb = getV(ib);
      const vc = getV(ic);
      if (cr > 0) indices.push(va, vc, vb);
      else indices.push(va, vb, vc);
    }
  }

  return { positions, colors, uvs, indices, topNormalsFixed, botNormalsFixed };
}

function finalizeGeometryWithNormals(
  positions: number[],
  colors: number[],
  uvs: number[],
  indices: number[],
  topFixed: ReadonlySet<number>,
  botFixed: ReadonlySet<number>,
  groups?: Array<{ start: number; count: number; materialIndex: number }>
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const norm = geo.getAttribute('normal');
  for (const vi of topFixed) {
    norm.setXYZ(vi, 0, 1, 0);
  }
  for (const vi of botFixed) {
    norm.setXYZ(vi, 0, -1, 0);
  }
  for (let i = 0; i < norm.count; i++) {
    const x = norm.getX(i);
    const y = norm.getY(i);
    const z = norm.getZ(i);
    const len = Math.hypot(x, y, z);
    if (len < 1e-6 || !Number.isFinite(len)) {
      norm.setXYZ(i, 0, 1, 0);
    } else if (Math.abs(len - 1) > 1e-4) {
      norm.setXYZ(i, x / len, y / len, z / len);
    }
  }
  norm.needsUpdate = true;

  if (groups) {
    for (const g of groups) {
      geo.addGroup(g.start, g.count, g.materialIndex);
    }
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Constrói um bloco/ilha geológica estratificada em múltiplas camadas coerentes
 * (relva -> terra -> sub-rocha -> ponta rochosa escavada), gerando:
 *  - Uma malha unificada com grupos por material (`blend_terrain`);
 *  - Opcionalmente, malhas separáveis por camada geológica (`separableLayers`) conectadas
 *    nos planos verticais exatos entre camadas.
 */
export function buildLayeredIslandMesh(
  topology: HalfEdgeTopology,
  regionId: RegionId,
  profile: LayeredStrataProfile
): BuiltLayeredIslandResult {
  const reg = topology.getRegion(regionId);
  if (!reg) {
    throw new Error(`Região "${regionId}" não encontrada na topologia`);
  }

  const outerRing = topology.getRegionOuterRingXZ(regionId);
  const holes = topology.getRegionHolesRingsXZ(regionId);
  const centroid = computeRingCentroidXZ(outerRing);

  const layerCount = Math.max(1, profile.layers.length);
  const totalThickness = profile.layers.reduce((s, l) => s + Math.max(0.05, l.thicknessMeters), 0);
  const targetDepth =
    profile.undersideMode === 'grounded_flat'
      ? Math.max(0.25, reg.elevation.topY - reg.elevation.baseY)
      : Math.max(0.6, profile.undersideKeelDepthMeters);
  const depthScale = targetDepth / Math.max(0.01, totalThickness);

  const skewDirX = Math.cos(reg.seed * 0.73) * profile.keelSkewFactor * 1.4;
  const skewDirZ = Math.sin(reg.seed * 1.19) * profile.keelSkewFactor * 1.4;
  const organicJitter =
    profile.undersideMode === 'grounded_flat'
      ? 0
      : profile.undersideMode === 'tapered_wedge'
        ? 0.14
        : 0.08;

  const unifiedPos: number[] = [];
  const unifiedCol: number[] = [];
  const unifiedUv: number[] = [];
  const unifiedIdx: number[] = [];
  const unifiedTopFixed = new Set<number>();
  const unifiedBotFixed = new Set<number>();
  const groups: Array<{ start: number; count: number; materialIndex: number }> = [];
  const materialSlots: TileMaterialSlot[] = [];

  const separableLayers: BuiltStratumLayerMesh[] = [];

  let currY = reg.elevation.topY;
  let currRing = outerRing.map((p) => ({ x: p.x, z: p.z }));
  let currHoles = holes.map((h) => h.map((p) => ({ x: p.x, z: p.z })));

  for (let li = 0; li < layerCount; li++) {
    const spec = profile.layers[li];
    const isFirst = li === 0;
    const isLast = li === layerCount - 1;
    const bandH = Math.max(0.05, spec.thicknessMeters * depthScale);
    const nextY = isLast && profile.undersideMode === 'grounded_flat'
      ? reg.elevation.baseY
      : currY - bandH;

    const nextScale =
      profile.undersideMode === 'grounded_flat' ? 1.0 : spec.taperScaleBottom;

    const nextRing = scaleRingTowardPointXZ(
      outerRing,
      centroid,
      nextScale,
      skewDirX,
      skewDirZ,
      reg.seed,
      li + 1,
      organicJitter
    );
    const nextHoles = holes.map((h) =>
      scaleRingTowardPointXZ(
        h,
        centroid,
        Math.min(1, nextScale + (1 - nextScale) * 0.55),
        skewDirX * 0.4,
        skewDirZ * 0.4,
        reg.seed,
        li + 1,
        organicJitter * 0.35
      )
    );

    const col = new THREE.Color(spec.colorHex);

    // 1. Fatia para a malha unificada (só fecha topo na 1.ª e fundo na última)
    const uBand = buildBandGeometry(
      currRing,
      currHoles,
      nextRing,
      nextHoles,
      currY,
      nextY,
      col,
      isFirst,
      isLast,
      isFirst && spec.materialId === 'grass' ? 0.025 : 0,
      reg.seed
    );

    const vOffset = unifiedPos.length / 3;
    const idxStart = unifiedIdx.length;
    unifiedPos.push(...uBand.positions);
    unifiedCol.push(...uBand.colors);
    unifiedUv.push(...uBand.uvs);
    for (const i of uBand.indices) unifiedIdx.push(i + vOffset);
    for (const tv of uBand.topNormalsFixed) unifiedTopFixed.add(tv + vOffset);
    for (const bv of uBand.botNormalsFixed) unifiedBotFixed.add(bv + vOffset);

    groups.push({
      start: idxStart,
      count: uBand.indices.length,
      materialIndex: materialSlots.length,
    });
    materialSlots.push('blend_terrain');

    // 2. Malha separável independente para cada camada (fechada por cima e por baixo)
    if (profile.exportSeparableLayers ?? true) {
      const sBand = buildBandGeometry(
        currRing,
        currHoles,
        nextRing,
        nextHoles,
        currY,
        nextY,
        col,
        true,
        true,
        isFirst && spec.materialId === 'grass' ? 0.025 : 0,
        reg.seed
      );
      const sGeo = finalizeGeometryWithNormals(
        sBand.positions,
        sBand.colors,
        sBand.uvs,
        sBand.indices,
        sBand.topNormalsFixed,
        sBand.botNormalsFixed
      );
      separableLayers.push({
        role: spec.role,
        materialId: spec.materialId,
        materialSlot: 'blend_terrain',
        geometry: sGeo,
        triangleCount: sBand.indices.length / 3,
        dispose: () => sGeo.dispose(),
      });
    }

    currY = nextY;
    currRing = nextRing;
    currHoles = nextHoles;
  }

  const unifiedGeo = finalizeGeometryWithNormals(
    unifiedPos,
    unifiedCol,
    unifiedUv,
    unifiedIdx,
    unifiedTopFixed,
    unifiedBotFixed,
    groups
  );
  const integrity = inspectGeometryIntegrity(unifiedGeo);

  const keelWorldPos =
    profile.undersideMode === 'grounded_flat'
      ? null
      : {
          x: centroid.x + skewDirX,
          y: currY,
          z: centroid.z + skewDirZ,
        };

  return {
    regionId,
    geometry: unifiedGeo,
    materialSlots,
    integrity,
    separableLayers,
    keelWorldPos,
    dispose: () => {
      unifiedGeo.dispose();
      separableLayers.forEach((l) => l.dispose());
    },
  };
}
