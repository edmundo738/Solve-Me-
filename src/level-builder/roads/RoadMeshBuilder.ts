import * as THREE from 'three/webgpu';
import type { TileMaterialSlot } from '../materials/TileMaterialLibrary';
import type { Vec3Data } from '../schema/SurfaceProfile';
import type { RoadRouteControlPoint } from '../schema/LevelAsset';
import type { BuiltTileGeometry, SurfaceSampleResult } from '../transitions/TransitionBuilder';

export type RoadModulePreset =
  | 'road_straight'
  | 'road_curve_90'
  | 'road_ramp_up'
  | 'road_jump_ramp'
  | 'road_t_junction'
  | 'road_cross'
  | 'road_bridge'
  | 'dirt_path_bridge'
  | 'bridge_suspended';

export interface RoadRibbonSample {
  center: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  widthMeters: number;
  bankingRad: number;
  distanceAlong: number;
}

export interface RoadBuildOptions {
  segments?: number;
  deckThickness?: number;
  curbWidth?: number;
  curbHeight?: number;
  isBridge?: boolean;
  supportSpacingMeters?: number;
}

const _up = new THREE.Vector3(0, 1, 0);

/**
 * Amostra pontos ao longo de uma CatmullRomCurve3 mantendo quadro tangente/lateral/normal
 * estável e inclinação (banking) suave — referência adaptada de RoadMeshBuilder + BridgeSupports.
 */
export function sampleRoadSpline(
  points: RoadRouteControlPoint[],
  segments = 24
): RoadRibbonSample[] {
  const curvePts = points.map((p) => new THREE.Vector3(p.position.x, p.position.y, p.position.z));
  const curve = new THREE.CatmullRomCurve3(curvePts, false, 'centripetal', 0.5);
  const samples: RoadRibbonSample[] = [];
  let accumDist = 0;
  let prevCenter: THREE.Vector3 | null = null;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();

    if (prevCenter) accumDist += center.distanceTo(prevCenter);
    prevCenter = center.clone();

    // Interpola largura e banking linearmente entre os pontos de controlo
    const fIdx = t * (points.length - 1);
    const i0 = Math.min(points.length - 1, Math.floor(fIdx));
    const i1 = Math.min(points.length - 1, i0 + 1);
    const frac = fIdx - i0;
    const widthMeters = THREE.MathUtils.lerp(points[i0].widthMeters, points[i1].widthMeters, frac);
    const bankingRad = THREE.MathUtils.lerp(points[i0].bankingRad, points[i1].bankingRad, frac);

    const flatRight = new THREE.Vector3().crossVectors(_up, tangent);
    if (flatRight.lengthSq() < 1e-5) flatRight.set(1, 0, 0);
    flatRight.normalize();

    const baseUp = new THREE.Vector3().crossVectors(tangent, flatRight).normalize();
    // Aplica inclinação (roll) ao redor da tangente
    const cosB = Math.cos(bankingRad);
    const sinB = Math.sin(bankingRad);
    const right = flatRight.clone().multiplyScalar(cosB).addScaledVector(baseUp, sinB).normalize();
    const up = new THREE.Vector3().crossVectors(tangent, right).normalize();

    samples.push({
      center,
      tangent,
      right,
      up,
      widthMeters,
      bankingRad,
      distanceAlong: accumDist,
    });
  }
  return samples;
}

/**
 * Avalia altura, normal e superfície sobre uma faixa de estrada amostrada.
 * Projeta nos segmentos transversais [deckL, deckR] para paridade exata mesmo em curvas apertadas com banking.
 */
export function evaluateRoadSamplesAt(
  samples: RoadRibbonSample[],
  localX: number,
  localZ: number
): SurfaceSampleResult | null {
  let bestDistSq = Infinity;
  let bestSample: RoadRibbonSample | null = null;
  let bestLateral = 0;

  for (const s of samples) {
    const rLenSqXZ = s.right.x * s.right.x + s.right.z * s.right.z;
    if (rLenSqXZ < 1e-6) continue;

    const dx = localX - s.center.x;
    const dz = localZ - s.center.z;
    // Parâmetro escalar t ao longo de s.right tal que s.center + s.right * t projeta (localX, localZ)
    const tLat = (dx * s.right.x + dz * s.right.z) / rLenSqXZ;
    const halfW = s.widthMeters * 0.5;
    const clampedLat = Math.max(-halfW, Math.min(halfW, tLat));

    const closestX = s.center.x + s.right.x * clampedLat;
    const closestZ = s.center.z + s.right.z * clampedLat;
    const ex = localX - closestX;
    const ez = localZ - closestZ;
    const segDistSq = ex * ex + ez * ez;

    if (segDistSq < bestDistSq) {
      bestDistSq = segDistSq;
      bestSample = s;
      bestLateral = tLat;
    }
  }

  if (!bestSample) return null;
  const halfMargin = bestSample.widthMeters * 0.5 + 0.35;
  if (Math.abs(bestLateral) > halfMargin || Math.sqrt(bestDistSq) > 1.2) {
    return null;
  }

  const heightMeters = bestSample.center.y + bestSample.right.y * bestLateral;
  return {
    heightMeters,
    normal: {
      x: bestSample.up.x,
      y: bestSample.up.y,
      z: bestSample.up.z,
    },
  };
}

/**
 * Constrói uma faixa contínua de estrada/ponte a partir de RoadRibbonSample[] já amostrados.
 */
function buildRoadRibbonFromSamples(
  samples: RoadRibbonSample[],
  options: RoadBuildOptions = {}
): { geometry: THREE.BufferGeometry; materialSlots: TileMaterialSlot[]; samples: RoadRibbonSample[] } {
  const deckThickness = options.deckThickness ?? 0.25;
  const curbWidth = options.curbWidth ?? 0.22;
  const curbHeight = options.curbHeight ?? 0.14;
  const isBridge = options.isBridge ?? false;

  const positions: number[] = [];
  const uvs: number[] = [];
  const deckIndices: number[] = [];
  const curbIndices: number[] = [];
  const baseIndices: number[] = [];

  const pushV = (v: THREE.Vector3, uCoord: number, vCoord: number) => {
    const idx = positions.length / 3;
    positions.push(v.x, v.y, v.z);
    uvs.push(uCoord, vCoord);
    return idx;
  };

  const rows: Array<{
    deckL: number;
    deckR: number;
    curbLIn: number;
    curbLOut: number;
    curbRIn: number;
    curbROut: number;
    botL: number;
    botR: number;
  }> = [];

  for (const s of samples) {
    const halfW = s.widthMeters * 0.5;
    const totalHalf = halfW + curbWidth;
    const vCoord = s.distanceAlong / Math.max(1, s.widthMeters);

    const pDeckL = s.center.clone().addScaledVector(s.right, -halfW);
    const pDeckR = s.center.clone().addScaledVector(s.right, halfW);

    const pCurbLIn = pDeckL.clone().addScaledVector(s.up, curbHeight);
    const pCurbLOut = s.center.clone().addScaledVector(s.right, -totalHalf).addScaledVector(s.up, curbHeight * 0.65);
    const pCurbRIn = pDeckR.clone().addScaledVector(s.up, curbHeight);
    const pCurbROut = s.center.clone().addScaledVector(s.right, totalHalf).addScaledVector(s.up, curbHeight * 0.65);

    const pBotL = isBridge
      ? s.center.clone().addScaledVector(s.right, -totalHalf * 0.92).addScaledVector(s.up, -deckThickness)
      : new THREE.Vector3(pCurbLOut.x, 0, pCurbLOut.z);
    const pBotR = isBridge
      ? s.center.clone().addScaledVector(s.right, totalHalf * 0.92).addScaledVector(s.up, -deckThickness)
      : new THREE.Vector3(pCurbROut.x, 0, pCurbROut.z);

    rows.push({
      deckL: pushV(pDeckL, 0, vCoord),
      deckR: pushV(pDeckR, 1, vCoord),
      curbLIn: pushV(pCurbLIn, 0.1, vCoord),
      curbLOut: pushV(pCurbLOut, 0, vCoord),
      curbRIn: pushV(pCurbRIn, 0.9, vCoord),
      curbROut: pushV(pCurbROut, 1, vCoord),
      botL: pushV(pBotL, 0, vCoord),
      botR: pushV(pBotR, 1, vCoord),
    });
  }

  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i];
    const b = rows[i + 1];
    // Faixa principal (topo +up)
    deckIndices.push(a.deckL, b.deckL, b.deckR, a.deckL, b.deckR, a.deckR);

    // Lancis esquerdo e direito (faces viradas para cima/dentro)
    curbIndices.push(a.curbLOut, b.curbLOut, b.curbLIn, a.curbLOut, b.curbLIn, a.curbLIn);
    curbIndices.push(a.curbLIn, b.curbLIn, b.deckL, a.curbLIn, b.deckL, a.deckL);

    curbIndices.push(a.deckR, b.deckR, b.curbRIn, a.deckR, b.curbRIn, a.curbRIn);
    curbIndices.push(a.curbRIn, b.curbRIn, b.curbROut, a.curbRIn, b.curbROut, a.curbROut);

    // Laterais externas (-right, +right) e fundo (-up)
    baseIndices.push(a.botL, b.botL, b.curbLOut, a.botL, b.curbLOut, a.curbLOut);
    baseIndices.push(a.curbROut, b.curbROut, b.botR, a.curbROut, b.botR, a.botR);
    baseIndices.push(a.botR, b.botR, b.botL, a.botR, b.botL, a.botL);
  }

  // Tampas nos extremos inicial e final
  const first = rows[0];
  const last = rows[rows.length - 1];
  baseIndices.push(first.botL, first.curbLOut, first.curbROut, first.botL, first.curbROut, first.botR);
  baseIndices.push(last.botR, last.curbROut, last.curbLOut, last.botR, last.curbLOut, last.botL);

  const allIndices = [...deckIndices, ...curbIndices, ...baseIndices];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(allIndices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  geometry.clearGroups();
  geometry.addGroup(0, deckIndices.length, 0);
  geometry.addGroup(deckIndices.length, curbIndices.length, 1);
  geometry.addGroup(deckIndices.length + curbIndices.length, baseIndices.length, 2);

  const materialSlots: TileMaterialSlot[] = isBridge
    ? ['bridge_wood', 'road_curb', 'rock']
    : ['road', 'road_curb', 'rock'];

  return { geometry, materialSlots, samples };
}

/**
 * Constrói uma malha contínua de estrada/ponte a partir de pontos de controlo,
 * com faixa pavimentada, lancis laterais inclinados (terracota/ocre) e base sólida.
 */
export function buildRoadRibbonFromPoints(
  points: RoadRouteControlPoint[],
  options: RoadBuildOptions = {}
): { geometry: THREE.BufferGeometry; materialSlots: TileMaterialSlot[]; samples: RoadRibbonSample[] } {
  const segments = options.segments ?? 24;
  const samples = sampleRoadSpline(points, segments);
  return buildRoadRibbonFromSamples(samples, options);
}

/**
 * Construtor dedicado para entroncamento em T (2x1x2m, centro em local (1, 0, 1))
 * evitando sobreposição de faixas coplanares (Z-fighting).
 */
function buildTJunctionGeometry(): BuiltTileGeometry {
  const w = 3.2;
  const h = 0.25;
  const positions: number[] = [];
  const uvs: number[] = [];
  const deckIndices: number[] = [];
  const baseIndices: number[] = [];

  // Caixa central + braços contínuos unificados em 1 plataforma poligonal em T (pivô em (0,0,0), footprint 2x1x2 ocupa X:[-1..3], Z:[-1..3])
  const cx = 1;
  const cz = 1;
  const hw = w * 0.5; // 1.6m -> encaixe perfeito nas faces -Z, +Z e +X centradas em x=1 / z=1

  const polyXZ: Array<[number, number]> = [
    [cx - hw, -1],
    [cx + hw, -1],
    [cx + hw, cz - hw],
    [3, cz - hw],
    [3, cz + hw],
    [cx + hw, cz + hw],
    [cx + hw, 3],
    [cx - hw, 3],
  ];

  // Centro do hub + contorno superior (fan livre de interseções)
  const topCenterIdx = 0;
  positions.push(cx, h, cz);
  uvs.push(0.5, 0.5);

  const topRimStart = 1;
  for (const [x, z] of polyXZ) {
    positions.push(x, h, z);
    uvs.push((x + 1) / 4, (z + 1) / 4);
  }
  const n = polyXZ.length;
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    // Fan CCW olhando de cima: (center, next, curr) ou (center, curr, next) dependendo do sentido de polyXZ
    // polyXZ segue sentido anti-horário quando +Z aponta para baixo -> invertendo para normal +Y
    deckIndices.push(topCenterIdx, topRimStart + next, topRimStart + i);
  }

  // Paredes laterais + base inferior
  const botCenterIdx = positions.length / 3;
  positions.push(cx, 0, cz);
  uvs.push(0.5, 0.5);
  const botRimStart = positions.length / 3;
  for (const [x, z] of polyXZ) {
    positions.push(x, 0, z);
    uvs.push((x + 1) / 4, (z + 1) / 4);
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const t0 = topRimStart + i;
    const t1 = topRimStart + next;
    const b0 = botRimStart + i;
    const b1 = botRimStart + next;
    baseIndices.push(t0, t1, b0, t1, b1, b0);
    baseIndices.push(botCenterIdx, b0, b1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex([...deckIndices, ...baseIndices]);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  geometry.clearGroups();
  geometry.addGroup(0, deckIndices.length, 0);
  geometry.addGroup(deckIndices.length, baseIndices.length, 1);

  return {
    geometry,
    materialSlots: ['road', 'rock'],
    evaluateSurface: (lx, lz): SurfaceSampleResult | null => {
      const eps = 1e-4;
      const inMain = Math.abs(lx - cx) <= hw + eps && lz >= -1.001 && lz <= 3.001;
    const inBranch = lx >= cx - hw - eps && lx <= 3.001 && Math.abs(lz - cz) <= hw + eps;
    if (!inMain && !inBranch) return null;
      return { heightMeters: h, normal: { x: 0, y: 1, z: 0 } };
    },
  };
}



function buildCrossGeometry(): BuiltTileGeometry {
  const w = 3.2;
  const h = 0.25;
  const positions: number[] = [];
  const uvs: number[] = [];
  const deckIndices: number[] = [];
  const baseIndices: number[] = [];

  // Cruzamento de 4 braços (pivô em (0,0,0), footprint 2x1x2 ocupa X:[-1..3], Z:[-1..3]) — clonado da T com braço oeste adicional
  const cx = 1;
  const cz = 1;
  const hw = w * 0.5; // 1.6m -> encaixe perfeito nas faces -Z, +Z e +X centradas em x=1 / z=1

  const polyXZ: Array<[number, number]> = [
    [cx - hw, -1],
    [cx + hw, -1],
    [cx + hw, cz - hw],
    [3, cz - hw],
    [3, cz + hw],
    [cx + hw, cz + hw],
    [cx + hw, 3],
    [cx - hw, 3],
    [cx - hw, cz + hw],
    [-1, cz + hw],
    [-1, cz - hw],
    [cx - hw, cz - hw],
  ];

  // Centro do hub + contorno superior (fan livre de interseções)
  const topCenterIdx = 0;
  positions.push(cx, h, cz);
  uvs.push(0.5, 0.5);

  const topRimStart = 1;
  for (const [x, z] of polyXZ) {
    positions.push(x, h, z);
    uvs.push((x + 1) / 4, (z + 1) / 4);
  }
  const n = polyXZ.length;
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    // Fan CCW olhando de cima: (center, next, curr) ou (center, curr, next) dependendo do sentido de polyXZ
    // polyXZ segue sentido anti-horário quando +Z aponta para baixo -> invertendo para normal +Y
    deckIndices.push(topCenterIdx, topRimStart + next, topRimStart + i);
  }

  // Paredes laterais + base inferior
  const botCenterIdx = positions.length / 3;
  positions.push(cx, 0, cz);
  uvs.push(0.5, 0.5);
  const botRimStart = positions.length / 3;
  for (const [x, z] of polyXZ) {
    positions.push(x, 0, z);
    uvs.push((x + 1) / 4, (z + 1) / 4);
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const t0 = topRimStart + i;
    const t1 = topRimStart + next;
    const b0 = botRimStart + i;
    const b1 = botRimStart + next;
    baseIndices.push(t0, t1, b0, t1, b1, b0);
    baseIndices.push(botCenterIdx, b0, b1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex([...deckIndices, ...baseIndices]);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  geometry.clearGroups();
  geometry.addGroup(0, deckIndices.length, 0);
  geometry.addGroup(deckIndices.length, baseIndices.length, 1);

  return {
    geometry,
    materialSlots: ['road', 'rock'],
    evaluateSurface: (lx, lz): SurfaceSampleResult | null => {
      const eps = 1e-4;
      const inNS = Math.abs(lx - cx) <= hw + eps && lz >= -1.001 && lz <= 3.001;
    const inEW = Math.abs(lz - cz) <= hw + eps && lx >= -1.001 && lx <= 3.001;
    if (!inNS && !inEW) return null;
      return { heightMeters: h, normal: { x: 0, y: 1, z: 0 } };
    },
  };
}


function sampleQuarterArcCurve90(segments = 24): RoadRibbonSample[] {
  const radius = 2.0;
  const centerX = 3.0;
  const centerZ = -1.0;
  const widthMeters = 3.2;
  const samples: RoadRibbonSample[] = [];
  const arcLen = radius * (Math.PI * 0.5);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const theta = t * (Math.PI * 0.5);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const center = new THREE.Vector3(centerX - radius * cosT, 0.25, centerZ + radius * sinT);
    const tangent = new THREE.Vector3(sinT, 0, cosT).normalize();
    const bankingRad = -0.14 * Math.sin(t * Math.PI);

    const flatRight = new THREE.Vector3().crossVectors(_up, tangent).normalize();
    const baseUp = new THREE.Vector3().crossVectors(tangent, flatRight).normalize();
    const right = flatRight
      .clone()
      .multiplyScalar(Math.cos(bankingRad))
      .addScaledVector(baseUp, Math.sin(bankingRad))
      .normalize();
    const up = new THREE.Vector3().crossVectors(tangent, right).normalize();

    samples.push({
      center,
      tangent,
      right,
      up,
      widthMeters,
      bankingRad,
      distanceAlong: t * arcLen,
    });
  }
  return samples;
}

/**
 * Gera os módulos iniciais de estrada, curva inclinada, rampa de salto e ponte suspensa.
 */
export function buildRoadModuleGeometry(preset: RoadModulePreset): BuiltTileGeometry {
  if (preset === 'road_t_junction') {
    return buildTJunctionGeometry();
  }
  if (preset === 'road_cross') {
    return buildCrossGeometry();
  }

  if (preset === 'road_curve_90') {
    const built = buildRoadRibbonFromSamples(sampleQuarterArcCurve90(24), {
      deckThickness: 0.25,
      curbHeight: 0.14,
      isBridge: false,
    });
    return {
      geometry: built.geometry,
      materialSlots: built.materialSlots,
      evaluateSurface: (lx, lz) => evaluateRoadSamplesAt(built.samples, lx, lz),
    };
  }

  const mkPt = (x: number, y: number, z: number, widthMeters = 3.2, bankingRad = 0, speed = 18): RoadRouteControlPoint => ({
    position: { x, y, z },
    widthMeters,
    bankingRad,
    intendedSpeedMetersPerSec: speed,
  });

  let points: RoadRouteControlPoint[];
  let isBridge = false;

  switch (preset) {
    case 'road_straight':
      // Footprint 2x1x2: X=[-1..3], Z=[-1..3], eixo da estrada centrado em X=1
      points = [
        mkPt(1, 0.25, -1),
        mkPt(1, 0.25, 0.3),
        mkPt(1, 0.25, 1.7),
        mkPt(1, 0.25, 3),
      ];
      break;

    case 'road_ramp_up':
      // Sobe suavemente de 0.25m (Z=-1) para 1.25m (Z=3) -> +1.0m
      points = [
        mkPt(1, 0.25, -1),
        mkPt(1, 0.45, 0.3),
        mkPt(1, 1.05, 1.7),
        mkPt(1, 1.25, 3),
      ];
      break;

    case 'road_bridge':
      // MISSÃO PONTES — tabuleiro de estrada 2x1x1 (2m ao longo de Z, eixo em X=1)
      // ao mesmo nível da estrada (0.25m), com guardas: encaixa sem degrau.
      isBridge = true;
      points = [
        mkPt(1, 0.25, -1),
        mkPt(1, 0.25, 0),
        mkPt(1, 0.25, 1),
      ];
      break;

    case 'dirt_path_bridge':
      // MISSÃO PONTES — tábua de caminho 1x1 (2m ao longo de Z, eixo em X=0)
      // ao nível do caminho (0.5m).
      isBridge = true;
      points = [
        mkPt(0, 0.5, -1),
        mkPt(0, 0.5, 0),
        mkPt(0, 0.5, 1),
      ];
      break;

    case 'road_jump_ramp':
      // Rampa estilo Sonic/Bounce: embalo plano em -Z e lançamento inclinado em +Z (altura 1.15m)
      points = [
        mkPt(1, 0.25, -1),
        mkPt(1, 0.34, 0.4),
        mkPt(1, 0.72, 1.8),
        mkPt(1, 1.15, 3),
      ];
      break;

    case 'bridge_suspended':
      // Ponte suspensa 2x1x1 (comprimento 4m ao longo de X=[-1..3], centrada em Z=0, Y=1.5m)
      isBridge = true;
      points = [
        mkPt(-1, 1.5, 0, 2.0, 0, 12),
        mkPt(0.3, 1.58, 0, 2.0, 0, 12),
        mkPt(1.7, 1.58, 0, 2.0, 0, 12),
        mkPt(3, 1.5, 0, 2.0, 0, 12),
      ];
      break;
  }

  const built = buildRoadRibbonFromPoints(points, {
    segments: 18,
    isBridge,
    deckThickness: isBridge ? 0.28 : 0.25,
    curbHeight: isBridge ? 0.12 : 0.14,
  });

  // A ponte de ESTRADA mantém o tabuleiro asfáltico (só as guardas/apoios
  // são de madeira); a ponte de caminho fica toda em madeira.
  const materialSlots =
    preset === 'road_bridge' ? (['road', built.materialSlots[1], built.materialSlots[2]] as typeof built.materialSlots) : built.materialSlots;

  return {
    geometry: built.geometry,
    materialSlots,
    evaluateSurface: (lx, lz) => evaluateRoadSamplesAt(built.samples, lx, lz),
  };
}
