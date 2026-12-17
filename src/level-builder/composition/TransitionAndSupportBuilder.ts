import * as THREE from 'three/webgpu';
import type { TileMaterialSlot } from '../materials/TileMaterialLibrary';
import {
  classifyPointInPolygonWithHolesXZ,
  computeRingCentroidXZ,
  pointDistanceToSegmentXZ,
} from '../topology/GeometryPredicates2D';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { RegionId } from '../topology/HalfEdgeTypes';
import type { Vec2XZ } from '../topology/SpatialTolerance';
import { inspectGeometryIntegrity } from '../transitions/TransitionBuilder';
import { BIOME_COLORS } from './LayeredIslandMeshBuilder';
import type {
  BiomeMaterialId,
  BuiltTransitionsBundle,
  PillarSupportPlacement,
  RegionCompositionNode,
  TransitionSeamPlan,
} from './CompositionTypes';

function maxInsetDepthInsidePolygon(
  edgeMid: Vec2XZ,
  inwardNormal: Vec2XZ,
  ring: readonly Vec2XZ[],
  holes: readonly (readonly Vec2XZ[])[],
  desiredDepth: number
): number {
  let step = desiredDepth;
  while (step > 0.25) {
    const probe = {
      x: edgeMid.x + inwardNormal.x * step,
      z: edgeMid.z + inwardNormal.z * step,
    };
    const inPoly = classifyPointInPolygonWithHolesXZ(probe, ring, holes) === 'interior';
    if (inPoly) {
      // Verifica também que os flancos não cruzam outra parede perto demais
      let minOppDist = Infinity;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        const d = pointDistanceToSegmentXZ(probe, a, b).distance;
        if (d < minOppDist) minOppDist = d;
      }
      if (minOppDist >= 0.14) return step;
    }
    step *= 0.7;
  }
  return Math.min(desiredDepth, 0.25);
}

function appendQuad(
  positions: number[],
  colors: number[],
  uvs: number[],
  indices: number[],
  p00: { x: number; y: number; z: number },
  p10: { x: number; y: number; z: number },
  p11: { x: number; y: number; z: number },
  p01: { x: number; y: number; z: number },
  c00: THREE.Color,
  c10: THREE.Color,
  c11: THREE.Color,
  c01: THREE.Color,
  uSpan: number,
  vSpan: number
): void {
  const base = positions.length / 3;
  positions.push(
    p00.x, p00.y, p00.z,
    p10.x, p10.y, p10.z,
    p11.x, p11.y, p11.z,
    p01.x, p01.y, p01.z
  );
  colors.push(
    c00.r, c00.g, c00.b,
    c10.r, c10.g, c10.b,
    c11.r, c11.g, c11.b,
    c01.r, c01.g, c01.b
  );
  uvs.push(0, 0, uSpan, 0, uSpan, vSpan, 0, vSpan);
  // Verifica orientação superior (+Y) automaticamente pelo produto vetorial
  const e1x = p10.x - p00.x;
  const e1z = p10.z - p00.z;
  const e2x = p01.x - p00.x;
  const e2z = p01.z - p00.z;
  const ny = e1z * e2x - e1x * e2z;
  if (ny >= 0) {
    indices.push(base, base + 1, base + 2);
    indices.push(base, base + 2, base + 3);
  } else {
    indices.push(base, base + 2, base + 1);
    indices.push(base, base + 3, base + 2);
  }
}

function appendTaperedOctagonPillar(
  positions: number[],
  colors: number[],
  uvs: number[],
  indices: number[],
  cx: number,
  cz: number,
  bottomY: number,
  topY: number,
  radius: number,
  col: THREE.Color
): void {
  const sides = 8;
  const shaftCol = col.clone();
  const baseCol = col.clone().multiplyScalar(0.78);
  const capCol = col.clone().lerp(BIOME_COLORS.rock, 0.25);

  // Secções verticais: sapata de base -> fuste -> capitel
  const midBotY = bottomY + Math.min(0.28, (topY - bottomY) * 0.2);
  const midTopY = topY - Math.min(0.25, (topY - bottomY) * 0.18);
  const rings: Array<{ y: number; r: number; c: THREE.Color }> = [
    { y: bottomY - 0.05, r: radius * 1.32, c: baseCol },
    { y: midBotY, r: radius * 0.94, c: shaftCol },
    { y: midTopY, r: radius * 0.92, c: shaftCol },
    { y: topY + 0.02, r: radius * 1.24, c: capCol },
  ];

  const ringStartVert: number[] = [];
  for (const rSpec of rings) {
    const start = positions.length / 3;
    ringStartVert.push(start);
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const x = cx + Math.cos(ang) * rSpec.r;
      const z = cz + Math.sin(ang) * rSpec.r;
      positions.push(x, rSpec.y, z);
      colors.push(rSpec.c.r, rSpec.c.g, rSpec.c.b);
      uvs.push(s / sides, rSpec.y * 0.5);
    }
  }

  for (let ri = 0; ri < rings.length - 1; ri++) {
    const low = ringStartVert[ri];
    const high = ringStartVert[ri + 1];
    for (let s = 0; s < sides; s++) {
      const next = (s + 1) % sides;
      // Para ângulo crescente em XZ (cos, sin), o contorno visto de +Y é horário -> exterior pede (low+s, low+next, high+s)
      indices.push(low + s, low + next, high + s);
      indices.push(low + next, high + next, high + s);
    }
  }
}

/**
 * Construtor da Etapa 4 para:
 *  1. Transições suaves de material entre regiões adjacentes com biomas distintos
 *     (`material_blend_seam` / `river_shore_bank` sem cortes bruscos de Frankenstein);
 *  2. Rampas/taludes adaptativos em degraus (`step_apron_ramp`) e degraus rochosos (`step_cliff_terracing`)
 *     adaptando-se a larguras diferentes entre regiões;
 *  3. Pilares estruturais automáticos (`structural_pillar`) ligando estradas/plataformas elevadas
 *     ao solo válido abaixo (omitindo sempre que houver vazio protegido ou distância excessiva).
 */
export function buildAdaptiveTransitionsAndSupports(
  topology: HalfEdgeTopology,
  nodes: ReadonlyMap<RegionId, RegionCompositionNode>,
  options?: {
    maxStepRampDeltaY?: number;
    maxPillarReachMeters?: number;
    minPillarSpanMeters?: number;
    seamBlendHalfWidthMeters?: number;
  }
): BuiltTransitionsBundle {
  const maxRampDeltaY = options?.maxStepRampDeltaY ?? 1.85;
  const maxPillarReach = options?.maxPillarReachMeters ?? 9.0;
  const minPillarSpan = options?.minPillarSpanMeters ?? 0.45;
  const blendHalfW = options?.seamBlendHalfWidthMeters ?? 0.3;

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const blendIndices: number[] = [];
  const pillarIndices: number[] = [];

  const seamPlans: TransitionSeamPlan[] = [];
  const pillars: PillarSupportPlacement[] = [];
  let skippedVoidPillars = 0;

  const visitedPairs = new Set<string>();

  for (const reg of topology.getAllRegions()) {
    const nodeA = nodes.get(reg.id);
    if (!nodeA || reg.protectedVoid) continue;

    const ringA = topology.getRegionOuterRingXZ(reg.id);
    const holesA = topology.getRegionHolesRingsXZ(reg.id);
    const edgesA = topology.getRegionOuterEdges(reg.id);
    const widthA =
      Math.max(...ringA.map((p) => p.x)) - Math.min(...ringA.map((p) => p.x));

    for (const eA of edgesA) {
      if (!eA.twinEdgeId) continue;
      const eB = topology.getHalfEdge(eA.twinEdgeId);
      if (!eB) continue;

      const pairKey =
        eA.id < eB.id ? `${eA.id}|${eB.id}` : `${eB.id}|${eA.id}`;
      if (visitedPairs.has(pairKey)) continue;
      visitedPairs.add(pairKey);

      const regB = topology.getRegion(eB.regionId);
      const nodeB = regB ? nodes.get(regB.id) : undefined;
      if (!regB || !nodeB || regB.protectedVoid) continue;

      const nextEA = topology.getHalfEdge(eA.nextEdgeId);
      const v0 = topology.getVertex(eA.originVertexId);
      const v1 = nextEA ? topology.getVertex(nextEA.originVertexId) : undefined;
      if (!v0 || !v1) continue;

      const segLen = Math.hypot(v1.x - v0.x, v1.z - v0.z);
      if (segLen < 0.35) continue;

      const ringB = topology.getRegionOuterRingXZ(regB.id);
      const holesB = topology.getRegionHolesRingsXZ(regB.id);
      const widthB =
        Math.max(...ringB.map((p) => p.x)) - Math.min(...ringB.map((p) => p.x));

      const deltaY = Math.abs(nodeA.topY - nodeB.topY);
      const midXZ = { x: (v0.x + v1.x) * 0.5, z: (v0.z + v1.z) * 0.5 };
      const dx = (v1.x - v0.x) / segLen;
      const dz = (v1.z - v0.z) / segLen;
      // Para A (CCW): exterior = (-dz, dx), interior = (dz, -dx)
      const normIntoA = { x: dz, z: -dx };
      const normIntoB = { x: -dz, z: dx };

      // Caso 1: Mesmo nível com biomas diferentes -> faixa de transição orgânica contínua
      if (deltaY <= 0.06 && nodeA.biome !== nodeB.biome) {
        const isRiverShore = nodeA.biome === 'water' || nodeB.biome === 'water';
        const kind = isRiverShore ? 'river_shore_bank' : 'material_blend_seam';
        const dA = maxInsetDepthInsidePolygon(
          midXZ,
          normIntoA,
          ringA,
          holesA,
          blendHalfW
        );
        const dB = maxInsetDepthInsidePolygon(
          midXZ,
          normIntoB,
          ringB,
          holesB,
          blendHalfW
        );

        const colA = BIOME_COLORS[nodeA.biome];
        const colB = BIOME_COLORS[nodeB.biome];
        const colMid = colA.clone().lerp(colB, 0.5);
        const trim = 0.06;
        const aTrim = { x: v0.x + dx * trim, z: v0.z + dz * trim };
        const bTrim = { x: v1.x - dx * trim, z: v1.z - dz * trim };

        const seamY = Math.max(nodeA.topY, nodeB.topY) + 0.012;
        const featherY = Math.min(nodeA.topY, nodeB.topY) + 0.006;

        // Metade sobre A
        appendQuad(
          positions,
          colors,
          uvs,
          blendIndices,
          { x: aTrim.x, y: seamY, z: aTrim.z },
          { x: bTrim.x, y: seamY, z: bTrim.z },
          { x: bTrim.x + normIntoA.x * dA, y: featherY, z: bTrim.z + normIntoA.z * dA },
          { x: aTrim.x + normIntoA.x * dA, y: featherY, z: aTrim.z + normIntoA.z * dA },
          colMid,
          colMid,
          colA,
          colA,
          segLen,
          dA
        );

        // Metade sobre B
        appendQuad(
          positions,
          colors,
          uvs,
          blendIndices,
          { x: aTrim.x, y: seamY, z: aTrim.z },
          { x: bTrim.x, y: seamY, z: bTrim.z },
          { x: bTrim.x + normIntoB.x * dB, y: featherY, z: bTrim.z + normIntoB.z * dB },
          { x: aTrim.x + normIntoB.x * dB, y: featherY, z: aTrim.z + normIntoB.z * dB },
          colMid,
          colMid,
          colB,
          colB,
          segLen,
          dB
        );

        seamPlans.push({
          id: `trans_${nodeA.regionId}_${nodeB.regionId}_${eA.id}`,
          kind,
          regionA: nodeA.regionId,
          regionB: nodeB.regionId,
          edgeAId: eA.id,
          edgeBId: eB.id,
          fromBiome: nodeA.biome,
          toBiome: nodeB.biome,
          deltaYMeters: 0,
          widthA,
          widthB,
          reason: isRiverShore
            ? 'Margem progressiva entre água e terreno firme'
            : `Fusão gradual de textura/cor entre ${nodeA.biome} e ${nodeB.biome}`,
        });
      }

      // Caso 2: Desnível vertical entre regiões contíguas -> rampa/talude adaptativo vs degrau de rocha
      if (deltaY > 0.08) {
        const aHigher = nodeA.topY > nodeB.topY;
        const highNode = aHigher ? nodeA : nodeB;
        const lowNode = aHigher ? nodeB : nodeA;
        const lowRing = aHigher ? ringB : ringA;
        const lowHoles = aHigher ? holesB : holesA;
        const intoLow = aHigher ? normIntoB : normIntoA;

        const targetSpan = Math.min(1.85, Math.max(0.7, deltaY * 1.6));
        const safeSpan = maxInsetDepthInsidePolygon(
          midXZ,
          intoLow,
          lowRing,
          lowHoles,
          targetSpan
        );

        const canBuildWalkableRamp =
          deltaY <= maxRampDeltaY &&
          lowNode.biome !== 'water' &&
          highNode.biome !== 'water' &&
          safeSpan >= 0.48 &&
          deltaY / safeSpan <= 1.25;

        const colHigh = BIOME_COLORS[highNode.biome];
        const colLow = BIOME_COLORS[lowNode.biome];
        const trim = Math.min(0.12, segLen * 0.14);
        const aTrim = { x: v0.x + dx * trim, z: v0.z + dz * trim };
        const bTrim = { x: v1.x - dx * trim, z: v1.z - dz * trim };

        if (canBuildWalkableRamp) {
          // Afila levemente o bordo na região mais estreita para adaptar larguras distintas
          const narrowTrim = Math.abs(widthA - widthB) > 0.8 ? 0.1 : 0;
          const aOut = {
            x: aTrim.x + dx * narrowTrim + intoLow.x * safeSpan,
            z: aTrim.z + dz * narrowTrim + intoLow.z * safeSpan,
          };
          const bOut = {
            x: bTrim.x - dx * narrowTrim + intoLow.x * safeSpan,
            z: bTrim.z - dz * narrowTrim + intoLow.z * safeSpan,
          };

          appendQuad(
            positions,
            colors,
            uvs,
            blendIndices,
            { x: aTrim.x, y: highNode.topY + 0.008, z: aTrim.z },
            { x: bTrim.x, y: highNode.topY + 0.008, z: bTrim.z },
            { x: bOut.x, y: lowNode.topY + 0.008, z: bOut.z },
            { x: aOut.x, y: lowNode.topY + 0.008, z: aOut.z },
            colHigh,
            colHigh,
            colLow,
            colLow,
            segLen,
            safeSpan
          );

          seamPlans.push({
            id: `ramp_${highNode.regionId}_${lowNode.regionId}_${eA.id}`,
            kind: 'step_apron_ramp',
            regionA: highNode.regionId,
            regionB: lowNode.regionId,
            edgeAId: eA.id,
            edgeBId: eB.id,
            fromBiome: highNode.biome,
            toBiome: lowNode.biome,
            deltaYMeters: deltaY,
            widthA,
            widthB,
            reason: `Rampa adaptativa contínua (${deltaY.toFixed(2)}m em ${safeSpan.toFixed(2)}m) adaptando larguras`,
          });
        } else {
          // Escarpa/terraço rochoso escalonado quando o degrau é íngreme ou toca água
          const ledgeCol = BIOME_COLORS.rock;
          const ledgeDepth = Math.min(0.28, safeSpan);
          const midY = (highNode.topY + lowNode.topY) * 0.5;
          appendQuad(
            positions,
            colors,
            uvs,
            blendIndices,
            { x: aTrim.x, y: highNode.topY + 0.01, z: aTrim.z },
            { x: bTrim.x, y: highNode.topY + 0.01, z: bTrim.z },
            {
              x: bTrim.x + intoLow.x * ledgeDepth,
              y: midY,
              z: bTrim.z + intoLow.z * ledgeDepth,
            },
            {
              x: aTrim.x + intoLow.x * ledgeDepth,
              y: midY,
              z: aTrim.z + intoLow.z * ledgeDepth,
            },
            colHigh,
            colHigh,
            ledgeCol,
            ledgeCol,
            segLen,
            ledgeDepth
          );

          seamPlans.push({
            id: `cliff_${highNode.regionId}_${lowNode.regionId}_${eA.id}`,
            kind: 'step_cliff_terracing',
            regionA: highNode.regionId,
            regionB: lowNode.regionId,
            edgeAId: eA.id,
            edgeBId: eB.id,
            fromBiome: highNode.biome,
            toBiome: lowNode.biome,
            deltaYMeters: deltaY,
            widthA,
            widthB,
            reason: `Cornija/degrau rochoso (ΔY=${deltaY.toFixed(2)}m)`,
          });
        }
      }
    }
  }

  // 3. Pilares estruturais automáticos: estradas/madeira/plataformas sobre terreno firme abaixo
  const allRegs = topology.getAllRegions();
  for (const upper of allRegs) {
    if (upper.protectedVoid) continue;
    const upperNode = nodes.get(upper.id);
    if (!upperNode) continue;

    const wantsSupport =
      upperNode.biome === 'road' ||
      upperNode.biome === 'wood' ||
      (upperNode.layer > 0 && upperNode.undersideMode === 'grounded_flat');
    if (!wantsSupport) continue;

    const upperRing = topology.getRegionOuterRingXZ(upper.id);
    const centroid = computeRingCentroidXZ(upperRing);

    // Amostra centroide + 2 pontos perto das extremidades se largo
    const candidateAnchors: Vec2XZ[] = [centroid];
    if (upperRing.length >= 3) {
      candidateAnchors.push({
        x: (centroid.x + upperRing[0].x) * 0.5,
        z: (centroid.z + upperRing[0].z) * 0.5,
      });
    }

    for (let ai = 0; ai < candidateAnchors.length; ai++) {
      const anchor = candidateAnchors[ai];
      // Evita duplicar pilares demasiado próximos no mesmo bloco
      if (
        pillars.some(
          (p) =>
            p.supportedRegionId === upper.id &&
            Math.hypot(p.anchorXZ.x - anchor.x, p.anchorXZ.z - anchor.z) < 1.8
        )
      ) {
        continue;
      }

      let bestLanding: { id: RegionId; topY: number; biome: BiomeMaterialId } | null =
        null;
      let hitProtectedVoid = false;

      for (const lower of allRegs) {
        if (lower.id === upper.id) continue;
        if (lower.elevation.topY >= upperNode.baseY - 0.1) continue;

        const lOuter = topology.getRegionOuterRingXZ(lower.id);
        const lHoles = topology.getRegionHolesRingsXZ(lower.id);
        if (classifyPointInPolygonWithHolesXZ(anchor, lOuter, lHoles) === 'outside') {
          continue;
        }

        if (lower.protectedVoid) {
          hitProtectedVoid = true;
          continue;
        }

        const lowerNode = nodes.get(lower.id);
        if (lowerNode?.biome === 'water') {
          // Estradas e pontes podem apoiar em leito firme sob água se raso, mas pulamos água profunda/vazio se fora de alcance
        }

        const dropDist = upperNode.baseY - lower.elevation.topY;
        if (dropDist < minPillarSpan || dropDist > maxPillarReach) continue;

        if (!bestLanding || lower.elevation.topY > bestLanding.topY) {
          bestLanding = {
            id: lower.id,
            topY: lower.elevation.topY,
            biome: lowerNode?.biome ?? 'rock',
          };
        }
      }

      if (!bestLanding) {
        if (hitProtectedVoid || upperNode.layer > 0) skippedVoidPillars++;
        continue;
      }

      const pMat: BiomeMaterialId = upperNode.biome === 'wood' ? 'wood' : 'rock';
      const pRadius = upperNode.biome === 'wood' ? 0.22 : 0.34;
      const span = upperNode.baseY - bestLanding.topY;

      appendTaperedOctagonPillar(
        positions,
        colors,
        uvs,
        pillarIndices,
        anchor.x,
        anchor.z,
        bestLanding.topY,
        upperNode.baseY,
        pRadius,
        BIOME_COLORS[pMat]
      );

      pillars.push({
        id: `pillar_${upper.id}_${ai}_to_${bestLanding.id}`,
        supportedRegionId: upper.id,
        landingRegionId: bestLanding.id,
        anchorXZ: anchor,
        topY: upperNode.baseY,
        landingY: bestLanding.topY,
        heightMeters: span,
        radiusMeters: pRadius,
        material: pMat,
      });
    }
  }

  // Monta BufferGeometry única se houver transições ou pilares (ou placeholder micro-seguro se vazio? Melhor: cria atributos mesmo que vazios apenas se há triângulos!)
  const geometry = new THREE.BufferGeometry();
  const allIndices: number[] = [];
  const materialSlots: TileMaterialSlot[] = [];

  if (blendIndices.length > 0) {
    const start = allIndices.length;
    allIndices.push(...blendIndices);
    geometry.addGroup(start, blendIndices.length, materialSlots.length);
    materialSlots.push('blend_terrain');
  }
  if (pillarIndices.length > 0) {
    const start = allIndices.length;
    allIndices.push(...pillarIndices);
    geometry.addGroup(start, pillarIndices.length, materialSlots.length);
    materialSlots.push('blend_terrain');
  }

  if (positions.length > 0 && allIndices.length > 0) {
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(allIndices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }

  const integrity =
    allIndices.length > 0
      ? inspectGeometryIntegrity(geometry)
      : {
          ok: true,
          vertexCount: 0,
          triangleCount: 0,
          hasFinitePositions: true,
          hasUnitNormals: true,
          hasUVs: true,
          minY: 0,
          maxY: 0,
          errors: [],
        };

  return {
    geometry,
    materialSlots,
    integrity,
    seamPlans,
    pillars,
    skippedVoidPillars,
    dispose: () => {
      geometry.dispose();
    },
  };
}
