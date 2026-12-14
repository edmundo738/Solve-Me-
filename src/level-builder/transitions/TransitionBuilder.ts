import * as THREE from 'three/webgpu';
import type { TileMaterialSlot } from '../materials/TileMaterialLibrary';
import type { Vec3Data } from '../schema/SurfaceProfile';
import type { GridFootprint } from '../schema/TileDefinition';

export interface SurfaceSampleResult {
  heightMeters: number;
  normal: Vec3Data;
}

export type TerrainPatchPreset =
  | 'grass_flat'
  | 'grass_edge'
  | 'grass_corner_outer'
  | 'grass_corner_inner'
  | 'grass_slope_half'
  | 'grass_slope_full'
  | 'dirt_flat'
  | 'dirt_path'
  | 'dirt_path_curve'
  | 'dirt_path_t'
  | 'dirt_path_cross'
  | 'dirt_slope_half'
  | 'rock_flat'
  | 'rock_ledge'
  | 'rock_cliff_wall'
  | 'rock_cliff_corner'
  | 'water_shore'
  | 'trans_grass_to_dirt'
  | 'trans_dirt_to_rock'
  | 'trans_grass_to_rock'
  | 'trans_slope_to_cliff'
  | 'floating_island_small'
  | 'floating_island_large'
  | 'floating_stone_step'
  | 'gameplay_socket_pad'
  | 'gameplay_checkpoint_pad';

export interface BuiltTileGeometry {
  geometry: THREE.BufferGeometry;
  materialSlots: TileMaterialSlot[];
  evaluateSurface: (localX: number, localZ: number) => SurfaceSampleResult | null;
}

export interface GeometryIntegrityReport {
  ok: boolean;
  vertexCount: number;
  triangleCount: number;
  hasFinitePositions: boolean;
  hasUnitNormals: boolean;
  hasUVs: boolean;
  minY: number;
  maxY: number;
  errors: string[];
}

const COLOR_GRASS = new THREE.Color('#75AB54');
const COLOR_DIRT = new THREE.Color('#9A5F3D');
const COLOR_ROCK = new THREE.Color('#8D7E6E');
const COLOR_SAND = new THREE.Color('#C8A474');
const COLOR_WATER_BED = new THREE.Color('#2E6F67');
const COLOR_TERRACOTTA = new THREE.Color('#C84B31');
const COLOR_OCHRE = new THREE.Color('#E5A93C');

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function segDist2D(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Máscara do traçado do caminho em uv (0 = erva, 1 = terra do caminho).
 * Curva/T/cruzamento desenham o traçado certo em qualquer rotação.
 */
function pathMaskFor(preset: string, u: number, v: number): number {
  const half = 0.17;
  const soft = 0.12;
  const band = (d: number) => smooth01((half + soft - d) / soft);
  let d = Number.POSITIVE_INFINITY;
  if (preset === 'dirt_path_curve') {
    d = Math.min(segDist2D(u, v, 0.5, 0, 0.5, 0.5), segDist2D(u, v, 0.5, 0.5, 1, 0.5));
  } else if (preset === 'dirt_path_t') {
    d = Math.min(segDist2D(u, v, 0.5, 0, 0.5, 1), segDist2D(u, v, 0.5, 0.5, 1, 0.5));
  } else if (preset === 'dirt_path_cross') {
    d = Math.min(segDist2D(u, v, 0.5, 0, 0.5, 1), segDist2D(u, v, 0, 0.5, 1, 0.5));
  }
  return band(d);
}

/**
 * Garante ruído orgânico estritamente zero nas fronteiras (u=0,1; v=0,1),
 * eliminando qualquer fenda entre peças vizinhas.
 */
function interiorWave(u: number, v: number, amp: number, freq = 1): number {
  const env = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
  const wave = Math.sin((u * 2.7 + v * 1.9) * Math.PI * freq) * 0.65 +
    Math.cos((u * 1.4 - v * 2.3) * Math.PI * freq) * 0.35;
  return env * wave * amp;
}

/**
 * Avalia altura contínua local (em metros, relativo ao pivô base da célula âncora)
 * para qualquer preset de terreno, rampa ou transição. Fonte única de verdade para malha e colisão.
 */
export function evaluatePresetHeight(
  preset: TerrainPatchPreset,
  footprint: GridFootprint,
  cellSizeXZ: number,
  localX: number,
  localZ: number
): number | null {
  const minX = -cellSizeXZ * 0.5;
  const minZ = -cellSizeXZ * 0.5;
  const width = footprint.x * cellSizeXZ;
  const depth = footprint.z * cellSizeXZ;
  const u = (localX - minX) / width;
  const v = (localZ - minZ) / depth;

  if (u < -0.001 || u > 1.001 || v < -0.001 || v > 1.001) {
    return null;
  }
  const cu = Math.max(0, Math.min(1, u));
  const cv = Math.max(0, Math.min(1, v));

  switch (preset) {
    case 'grass_flat':
      return 0.5 + interiorWave(cu, cv, 0.045);

    case 'dirt_flat':
      return 0.5 + interiorWave(cu, cv, 0.035, 1.3);

    case 'dirt_path_curve':
    case 'dirt_path_t':
    case 'dirt_path_cross': {
      return 0.5 - pathMaskFor(preset, cu, cv) * 0.07;
    }

    case 'dirt_path': {
      // Trilho rebaixado subtilmente ao centro (ao longo de Z)
      const distCenter = Math.abs(cu - 0.5) * 2;
      const dip = (1 - smooth01(distCenter)) * 0.08 * Math.sin(Math.PI * cv);
      return 0.5 - dip;
    }

    case 'rock_flat':
      return 0.5 + interiorWave(cu, cv, 0.06, 1.8);

    case 'rock_ledge':
      return 0.75 + interiorWave(cu, cv, 0.04, 1.5);

    case 'grass_slope_half':
    case 'dirt_slope_half':
      return 0.5 + 0.5 * cv;

    case 'grass_slope_full':
      return 0.5 + 1.0 * cv;

    case 'grass_edge':
      // Topo 0.5m na metade -Z descendo para borda 0.25m na face +Z
      return 0.5 - 0.25 * smooth01(Math.max(0, (cv - 0.35) / 0.65));

    case 'grass_corner_outer': {
      const dropZ = smooth01(Math.max(0, (cv - 0.35) / 0.65));
      const dropX = smooth01(Math.max(0, (cu - 0.35) / 0.65));
      const d = Math.max(dropX, dropZ);
      return 0.5 - 0.25 * d;
    }

    case 'grass_corner_inner': {
      const dropZ = smooth01(Math.max(0, (cv - 0.35) / 0.65));
      const dropX = smooth01(Math.max(0, (cu - 0.35) / 0.65));
      return 0.5 - 0.25 * dropX * dropZ;
    }

    case 'trans_grass_to_dirt':
      return 0.5 + interiorWave(cu, cv, 0.03);

    case 'trans_dirt_to_rock':
      // Sobe suavemente +0,25m de terra (-Z) para platô de rocha (+Z)
      return 0.5 + 0.25 * smooth01(cv);

    case 'trans_grass_to_rock':
      // Plana a 0,5m (relva e rocha plana partilham o mesmo nível)
      return 0.5 + interiorWave(cu, cv, 0.03);

    case 'trans_slope_to_cliff':
      // Declive que encontra o topo de penhasco a 1,5m
      return 0.5 + 1.0 * smooth01(cv);

    case 'rock_cliff_wall':
      // Parede de penhasco: topo a 2.0m na metade -Z, queda escarpada para 0.5m em +Z
      return 2.0 - 1.5 * smooth01(Math.max(0, (cv - 0.55) / 0.35));

    case 'rock_cliff_corner': {
      const f = Math.max(
        smooth01(Math.max(0, (cv - 0.55) / 0.35)),
        smooth01(Math.max(0, (cu - 0.55) / 0.35))
      );
      return 2.0 - 1.5 * f;
    }

    case 'water_shore': {
      // Margem desce de 0.5m em -Z até leito 0.08m sob plano de água em +Z
      return 0.5 - 0.42 * smooth01(cv);
    }

    case 'floating_island_small':
    case 'floating_island_large': {
      return 1.5 + interiorWave(cu, cv, 0.04);
    }

    case 'floating_stone_step':
      return 1.0 + interiorWave(cu, cv, 0.025);

    case 'gameplay_socket_pad':
    case 'gameplay_checkpoint_pad':
      return 0.5;
  }
}

export function evaluatePresetSurface(
  preset: TerrainPatchPreset,
  footprint: GridFootprint,
  cellSizeXZ: number,
  localX: number,
  localZ: number
): SurfaceSampleResult | null {
  const h = evaluatePresetHeight(preset, footprint, cellSizeXZ, localX, localZ);
  if (h === null) return null;

  const eps = 0.05;
  const hx1 = evaluatePresetHeight(preset, footprint, cellSizeXZ, localX + eps, localZ) ?? h;
  const hx0 = evaluatePresetHeight(preset, footprint, cellSizeXZ, localX - eps, localZ) ?? h;
  const hz1 = evaluatePresetHeight(preset, footprint, cellSizeXZ, localX, localZ + eps) ?? h;
  const hz0 = evaluatePresetHeight(preset, footprint, cellSizeXZ, localX, localZ - eps) ?? h;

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
  };
}

function getBiomeVertexColor(
  preset: TerrainPatchPreset,
  u: number,
  v: number,
  out: THREE.Color
): THREE.Color {
  switch (preset) {
    case 'grass_flat':
    case 'grass_edge':
    case 'grass_corner_outer':
    case 'grass_corner_inner':
    case 'grass_slope_half':
    case 'grass_slope_full':
      return out.copy(COLOR_GRASS);

    case 'dirt_flat':
    case 'dirt_slope_half':
      return out.copy(COLOR_DIRT);

    case 'dirt_path_curve':
    case 'dirt_path_t':
    case 'dirt_path_cross': {
      return out.copy(COLOR_GRASS).lerp(COLOR_DIRT, pathMaskFor(preset, u, v));
    }

    case 'dirt_path': {
      const centerDist = Math.abs(u - 0.5) * 2;
      const t = smooth01(Math.max(0, (centerDist - 0.3) / 0.55));
      return out.copy(COLOR_DIRT).lerp(COLOR_GRASS, t);
    }

    case 'rock_flat':
    case 'rock_ledge':
    case 'rock_cliff_wall':
    case 'rock_cliff_corner':
      return out.copy(COLOR_ROCK);

    case 'trans_grass_to_dirt':
      return out.copy(COLOR_GRASS).lerp(COLOR_DIRT, smooth01(v));

    case 'trans_dirt_to_rock':
      return out.copy(COLOR_DIRT).lerp(COLOR_ROCK, smooth01(v));

    case 'trans_grass_to_rock':
      return out.copy(COLOR_GRASS).lerp(COLOR_ROCK, smooth01(v));

    case 'trans_slope_to_cliff':
      return out.copy(COLOR_GRASS).lerp(COLOR_ROCK, smooth01(v));

    case 'water_shore':
      return out.copy(COLOR_SAND).lerp(COLOR_WATER_BED, smooth01(v));

    case 'floating_island_small':
    case 'floating_island_large':
      return out.copy(COLOR_GRASS);

    case 'floating_stone_step':
      return out.copy(COLOR_ROCK);

    case 'gameplay_socket_pad':
      return out.copy(COLOR_TERRACOTTA).lerp(COLOR_ROCK, 0.45);

    case 'gameplay_checkpoint_pad':
      return out.copy(COLOR_OCHRE).lerp(COLOR_ROCK, 0.5);
  }
}

/**
 * Constrói a geometria 3D modular completa (topo orgânico com zero fendas nas bordas,
 * saia lateral, fundo cónico para ilhas voadoras, lâmina de água para margens)
 * com múltiplos grupos de materiais e normais calculadas com exatidão.
 */
export function buildTerrainOrTransitionGeometry(
  preset: TerrainPatchPreset,
  footprint: GridFootprint,
  cellSizeXZ = 2
): BuiltTileGeometry {
  const segX = Math.max(4, footprint.x * 6);
  const segZ = Math.max(4, footprint.z * 6);
  const minX = -cellSizeXZ * 0.5;
  const minZ = -cellSizeXZ * 0.5;
  const width = footprint.x * cellSizeXZ;
  const depth = footprint.z * cellSizeXZ;

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const topIndices: number[] = [];
  const skirtIndices: number[] = [];
  const waterIndices: number[] = [];

  const tmpColor = new THREE.Color();

  const pushVertex = (x: number, y: number, z: number, u: number, v: number, col: THREE.Color) => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    colors.push(col.r, col.g, col.b);
    uvs.push(u, v);
    return idx;
  };

  // 1. Grelha superior contínua (altura da fonte única de verdade)
  const topGrid: number[][] = [];
  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ;
    const z = minZ + v * depth;
    const row: number[] = [];
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const x = minX + u * width;
      const y = evaluatePresetHeight(preset, footprint, cellSizeXZ, x, z) ?? 0.5;
      getBiomeVertexColor(preset, u, v, tmpColor);
      row.push(pushVertex(x, y, z, u * footprint.x, v * footprint.z, tmpColor));
    }
    topGrid.push(row);
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = topGrid[iz][ix];
      const b = topGrid[iz + 1][ix];
      const c = topGrid[iz + 1][ix + 1];
      const d = topGrid[iz][ix + 1];
      // CCW visto de +Y
      topIndices.push(a, b, d, b, c, d);
    }
  }

  // 2. Saias laterais ou volume cónico inferior de ilha flutuante
  const isIsland =
    preset === 'floating_island_small' ||
    preset === 'floating_island_large' ||
    preset === 'floating_stone_step';

  const skirtColor =
    preset.includes('rock') || preset.includes('cliff') || isIsland ? COLOR_ROCK : COLOR_DIRT;

  if (isIsland) {
    // Escultura de fundo cónico estilo Mario 64 (anel intermediário + vértice ápice inferior em y = 0)
    const cx = minX + width * 0.5;
    const cz = minZ + depth * 0.5;
    const rimVerts: number[] = [];
    const midVerts: number[] = [];

    // Percorre perímetro em sentido horário visto de cima para manter faces externas para fora
    const perimeter: Array<[number, number]> = [];
    for (let ix = 0; ix < segX; ix++) perimeter.push([ix, 0]);
    for (let iz = 0; iz < segZ; iz++) perimeter.push([segX, iz]);
    for (let ix = segX; ix > 0; ix--) perimeter.push([ix, segZ]);
    for (let iz = segZ; iz > 0; iz--) perimeter.push([0, iz]);

    for (const [ix, iz] of perimeter) {
      const u = ix / segX;
      const v = iz / segZ;
      const px = minX + u * width;
      const pz = minZ + v * depth;
      const py = evaluatePresetHeight(preset, footprint, cellSizeXZ, px, pz) ?? 1.0;

      rimVerts.push(pushVertex(px, py, pz, u, 1.0, skirtColor));
      const midX = cx + (px - cx) * 0.62;
      const midZ = cz + (pz - cz) * 0.62;
      const midY = py * 0.45;
      midVerts.push(pushVertex(midX, midY, midZ, u, 0.45, COLOR_ROCK));
    }

    const apexIdx = pushVertex(cx, 0.0, cz, 0.5, 0.0, COLOR_ROCK);
    const n = perimeter.length;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      // Lateral superior -> anel médio
      skirtIndices.push(rimVerts[i], rimVerts[next], midVerts[i]);
      skirtIndices.push(rimVerts[next], midVerts[next], midVerts[i]);
      // Anel médio -> ápice inferior
      skirtIndices.push(midVerts[i], midVerts[next], apexIdx);
    }
  } else {
    // Saias verticais da borda até Y = 0
    const addSideStrip = (coords: Array<[number, number]>, flip: boolean) => {
      const topSide: number[] = [];
      const botSide: number[] = [];
      for (let i = 0; i < coords.length; i++) {
        const [ix, iz] = coords[i];
        const u = ix / segX;
        const v = iz / segZ;
        const px = minX + u * width;
        const pz = minZ + v * depth;
        const py = evaluatePresetHeight(preset, footprint, cellSizeXZ, px, pz) ?? 0.5;
        const t = i / (coords.length - 1);
        topSide.push(pushVertex(px, py, pz, t, py, skirtColor));
        botSide.push(pushVertex(px, 0, pz, t, 0, skirtColor));
      }
      for (let i = 0; i < coords.length - 1; i++) {
        if (!flip) {
          skirtIndices.push(topSide[i], botSide[i], topSide[i + 1]);
          skirtIndices.push(botSide[i], botSide[i + 1], topSide[i + 1]);
        } else {
          skirtIndices.push(topSide[i], topSide[i + 1], botSide[i]);
          skirtIndices.push(botSide[i], topSide[i + 1], botSide[i + 1]);
        }
      }
    };

    const northEdge: Array<[number, number]> = [];
    const southEdge: Array<[number, number]> = [];
    const westEdge: Array<[number, number]> = [];
    const eastEdge: Array<[number, number]> = [];
    for (let ix = 0; ix <= segX; ix++) {
      northEdge.push([ix, 0]);
      southEdge.push([ix, segZ]);
    }
    for (let iz = 0; iz <= segZ; iz++) {
      westEdge.push([0, iz]);
      eastEdge.push([segX, iz]);
    }

    // Sentido das normais apontando para fora das faces (-Z, +Z, -X, +X)
    addSideStrip(northEdge, true);
    addSideStrip(southEdge, false);
    addSideStrip(westEdge, false);
    addSideStrip(eastEdge, true);
  }

  // 3. Superfície de água estilizada para margem (water_shore)
  const materialSlots: TileMaterialSlot[] = ['blend_terrain', isIsland || preset.includes('rock') || preset.includes('cliff') ? 'rock' : 'dirt'];
  if (preset === 'water_shore') {
    materialSlots.push('water');
    const wy = 0.34;
    const w0 = pushVertex(minX, wy, minZ + depth * 0.28, 0, 0, COLOR_WATER_BED);
    const w1 = pushVertex(minX, wy, minZ + depth, 0, 1, COLOR_WATER_BED);
    const w2 = pushVertex(minX + width, wy, minZ + depth, 1, 1, COLOR_WATER_BED);
    const w3 = pushVertex(minX + width, wy, minZ + depth * 0.28, 1, 0, COLOR_WATER_BED);
    waterIndices.push(w0, w1, w3, w1, w2, w3);
  }

  const allIndices = [...topIndices, ...skirtIndices, ...waterIndices];
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(allIndices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  geom.clearGroups();
  geom.addGroup(0, topIndices.length, 0);
  geom.addGroup(topIndices.length, skirtIndices.length, 1);
  if (waterIndices.length > 0) {
    geom.addGroup(topIndices.length + skirtIndices.length, waterIndices.length, 2);
  }

  return {
    geometry: geom,
    materialSlots,
    evaluateSurface: (lx, lz) => evaluatePresetSurface(preset, footprint, cellSizeXZ, lx, lz),
  };
}

/**
 * Inspeciona integridade geométrica real: vértices finitos, normais unitárias, UVs e alinhamento ao pivô.
 */
export function inspectGeometryIntegrity(geometry: THREE.BufferGeometry): GeometryIntegrityReport {
  const errors: string[] = [];
  const pos = geometry.getAttribute('position');
  const norm = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const index = geometry.getIndex();

  if (!pos || pos.count === 0) {
    return {
      ok: false,
      vertexCount: 0,
      triangleCount: 0,
      hasFinitePositions: false,
      hasUnitNormals: false,
      hasUVs: false,
      minY: 0,
      maxY: 0,
      errors: ['Geometria sem atributo position ou vazia'],
    };
  }

  let hasFinitePositions = true;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      hasFinitePositions = false;
      errors.push(`Posição não-finita no vértice ${i}`);
      break;
    }
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  let hasUnitNormals = Boolean(norm && norm.count === pos.count);
  if (!hasUnitNormals) {
    errors.push('Normais ausentes ou contagem divergente');
  } else if (norm) {
    for (let i = 0; i < norm.count; i++) {
      const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
      if (!Number.isFinite(len) || Math.abs(len - 1) > 0.05) {
        hasUnitNormals = false;
        errors.push(`Normal não-unitária no vértice ${i} (len=${len.toFixed(3)})`);
        break;
      }
    }
  }

  const hasUVs = Boolean(uv && uv.count === pos.count);
  if (!hasUVs) errors.push('UVs ausentes ou contagem divergente');

  const triangleCount = index ? index.count / 3 : pos.count / 3;
  if (triangleCount < 1) errors.push('Geometria sem triângulos');

  return {
    ok: errors.length === 0,
    vertexCount: pos.count,
    triangleCount,
    hasFinitePositions,
    hasUnitNormals,
    hasUVs,
    minY,
    maxY,
    errors,
  };
}
