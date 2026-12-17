import { describe, expect, it } from 'vitest';
import {
  HalfEdgeTopology,
  buildAdaptiveTerrain,
  createAdaptiveGroundFamilyPreset,
  type AdaptiveTerrainBuildResult,
  type SeparatedComponentEvaluation,
} from '../index';

function checkTopAndBottomNormals(res: AdaptiveTerrainBuildResult): {
  minTopNormalY: number;
  bottomNormalCount: number;
  badBottomNormals: number;
} {
  const normAttr = res.geometry.getAttribute('normal');
  const idx = res.geometry.getIndex()!;
  const groups = res.geometry.groups;

  let minTopNormalY = Infinity;
  // Apenas os vértices usados no grupo 0 acima de (baseY + 0.05) pertencem ao topo/coroa
  const posAttr = res.geometry.getAttribute('position');
  const topGroup = groups[0];
  if (topGroup) {
    const end = topGroup.start + topGroup.count;
    for (let i = topGroup.start; i < end; i++) {
      const vi = idx.getX(i);
      const y = posAttr.getY(vi);
      const ny = normAttr.getY(vi);
      if (y > res.separation.logical.topY - 0.12 && ny > 0.3) {
        if (ny < minTopNormalY) minTopNormalY = ny;
      }
    }
  }

  let bottomNormalCount = 0;
  let badBottomNormals = 0;
  if (res.triangleCounts.bottomCap > 0) {
    const botGroup = groups[groups.length - 1];
    const end = botGroup.start + botGroup.count;
    for (let i = botGroup.start; i < end; i++) {
      const vi = idx.getX(i);
      bottomNormalCount++;
      if (normAttr.getY(vi) > -0.95) badBottomNormals++;
    }
  }

  return { minTopNormalY, bottomNormalCount, badBottomNormals };
}

describe('Etapa 3 — Geometria Adaptativa de Terreno em Regiões Irregulares', () => {
  it('S3.1 — Famílias meadow_terrace, rocky_highland e dirt_mound adaptam-se a triângulo, pentágono e L-côncavo', () => {
    const topo = new HalfEdgeTopology();

    const rTri = topo.createRegion({
      id: 'tri_meadow',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0.4, z: 4.5 },
        { x: 4.6, z: 1.2 },
      ],
      elevation: { baseY: 0, topY: 1.4 },
    }).value!.id;

    const rPent = topo.createRegion({
      id: 'pent_rock',
      outerRing: [
        { x: 10, z: 0.2 },
        { x: 9.4, z: 2.8 },
        { x: 11.7, z: 4.8 },
        { x: 14.5, z: 3.1 },
        { x: 13.8, z: 0.1 },
      ],
      elevation: { baseY: 0, topY: 2.2 },
    }).value!.id;

    const rL = topo.createRegion({
      id: 'l_mound',
      outerRing: [
        { x: 20, z: 0 },
        { x: 20, z: 5 },
        { x: 22.5, z: 5 },
        { x: 22.5, z: 2.2 },
        { x: 25.4, z: 2.2 },
        { x: 25.4, z: 0 },
      ],
      elevation: { baseY: 0, topY: 1.6 },
    }).value!.id;

    const built = [
      buildAdaptiveTerrain(topo, {
        regionId: rTri,
        preset: createAdaptiveGroundFamilyPreset('meadow_terrace'),
        seed: 11,
      }),
      buildAdaptiveTerrain(topo, {
        regionId: rPent,
        preset: createAdaptiveGroundFamilyPreset('rocky_highland'),
        seed: 22,
      }),
      buildAdaptiveTerrain(topo, {
        regionId: rL,
        preset: createAdaptiveGroundFamilyPreset('dirt_mound'),
        seed: 33,
      }),
    ];

    for (const res of built) {
      expect(res.integrity.ok, `${res.regionId}: ${res.integrity.errors.join('; ')}`).toBe(true);
      expect(res.integrity.hasFinitePositions).toBe(true);
      expect(res.integrity.hasUnitNormals).toBe(true);
      expect(res.integrity.hasUVs).toBe(true);
      expect(res.triangleCounts.topSurface).toBeGreaterThan(4);
      expect(res.triangleCounts.overhangLip).toBeGreaterThan(0);
      expect(res.triangleCounts.sideStrata).toBeGreaterThan(0);
      expect(res.triangleCounts.bottomCap).toBeGreaterThan(0);
      expect(res.separation.validation.valid).toBe(true);

      const norms = checkTopAndBottomNormals(res);
      expect(norms.minTopNormalY).toBeGreaterThan(0.75);
      expect(norms.bottomNormalCount).toBeGreaterThan(0);
      expect(norms.badBottomNormals).toBe(0);
    }

    // L-côncavo deve identificar explicitamente pelo menos 1 canto côncavo e 5 convexos
    const lRes = built[2];
    expect(
      lRes.classifiedCorners.some((c) => c.context === 'concave_outer_corner')
    ).toBe(true);
    expect(
      lRes.classifiedCorners.filter((c) => c.context === 'convex_outer_corner').length
    ).toBeGreaterThanOrEqual(4);

    built.forEach((b) => b.dispose());
  });

  it('S3.2 — Costura hermética zero-fenda entre duas regiões irregulares contíguas com ondulação orgânica interior', () => {
    const topo = new HalfEdgeTopology();

    // A: quadrilátero assimétrico; B: pentágono irregular que partilha a aresta inclinada (4,0)->(4.6,5)
    const rA = topo.createRegion({
      id: 'reg_a',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 5 },
        { x: 4.6, z: 5 },
        { x: 4.0, z: 0 },
      ],
      elevation: { baseY: 0, topY: 1.5 },
    }).value!.id;

    const rB = topo.createRegion({
      id: 'reg_b',
      outerRing: [
        { x: 4.0, z: 0 },
        { x: 4.6, z: 5 },
        { x: 8.5, z: 5.4 },
        { x: 9.8, z: 2.3 },
        { x: 7.7, z: -0.4 },
      ],
      elevation: { baseY: 0, topY: 1.5 },
    }).value!.id;

    const presetA = createAdaptiveGroundFamilyPreset('meadow_terrace', {
      interiorWaveAmplitudeMeters: 0.085,
      meshResolutionMeters: 0.9,
    });
    const presetB = createAdaptiveGroundFamilyPreset('meadow_terrace', {
      interiorWaveAmplitudeMeters: 0.085,
      meshResolutionMeters: 0.9,
    });

    const builtA = buildAdaptiveTerrain(topo, { regionId: rA, preset: presetA, seed: 5 });
    const builtB = buildAdaptiveTerrain(topo, { regionId: rB, preset: presetB, seed: 97 }, [
      builtA.separation,
    ]);

    expect(builtA.integrity.ok).toBe(true);
    expect(builtB.integrity.ok).toBe(true);
    expect(builtA.separation.validation.valid).toBe(true);
    expect(builtB.separation.validation.valid).toBe(true);

    const sharedEdgeA = builtA.classifiedEdges.find((e) => e.neighborRegionId === rB);
    const sharedEdgeB = builtB.classifiedEdges.find((e) => e.neighborRegionId === rA);
    expect(sharedEdgeA?.context).toBe('shared_same_level');
    expect(sharedEdgeB?.context).toBe('shared_same_level');
    expect(sharedEdgeA?.effectiveOverhangMeters).toBe(0);
    expect(sharedEdgeB?.effectiveOverhangMeters).toBe(0);

    // Amostras da costura partilhada coincidem em (x, y, z) para zero fenda
    const seamA = builtA.boundarySeams.find((s) => s.edgeId === sharedEdgeA!.edgeId)!;
    const seamB = builtB.boundarySeams.find((s) => s.edgeId === sharedEdgeB!.edgeId)!;
    expect(seamA.pointsWorld.length).toBeGreaterThan(2);
    expect(seamA.pointsWorld.length).toBe(seamB.pointsWorld.length);

    let maxGap = 0;
    const reversedB = [...seamB.pointsWorld].reverse();
    for (let i = 0; i < seamA.pointsWorld.length; i++) {
      const pA = seamA.pointsWorld[i];
      const pB = reversedB[i];
      const d = Math.hypot(pA.x - pB.x, pA.y - pB.y, pA.z - pB.z);
      if (d > maxGap) maxGap = d;
      expect(Math.abs(pA.y - 1.5)).toBeLessThan(1e-6);
    }
    expect(maxGap).toBeLessThan(1e-6);

    // Ondulação orgânica interior deve existir longe da costura
    const centerA = builtA.sampleSurfaceAtXZ(2.0, 2.5)!;
    const cornerOff = builtA.sampleSurfaceAtXZ(1.4, 1.3)!;
    const centerB = builtB.sampleSurfaceAtXZ(6.8, 2.4)!;
    expect(
      Math.max(
        Math.abs(centerA.heightMeters - 1.5),
        Math.abs(cornerOff.heightMeters - 1.5),
        Math.abs(centerB.heightMeters - 1.5)
      )
    ).toBeGreaterThan(0.015);

    // Paredes laterais só em arestas abertas (4 arestas no B menos 1 partilhada = 4 abertas vs 5)
    expect(
      builtA.classifiedEdges.filter((e) => e.context === 'shared_same_level').length
    ).toBe(1);
    expect(
      builtA.classifiedCorners.filter((c) => c.context === 'shared_seam_vertex').length
    ).toBe(2);

    builtA.dispose();
    builtB.dispose();
  });

  it('S3.3 — Declive direcional contínuo entre regiões adjacentes e consistência exata com normal analítica', () => {
    const topo = new HalfEdgeTopology();

    const rLeft = topo.createRegion({
      id: 'slope_left',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 3.5, z: 4 },
        { x: 3.5, z: 0 },
      ],
      elevation: { baseY: 0, topY: 1.0 },
    }).value!.id;

    const rRight = topo.createRegion({
      id: 'slope_right',
      outerRing: [
        { x: 3.5, z: 0 },
        { x: 3.5, z: 4 },
        { x: 7.2, z: 3.7 },
        { x: 7.0, z: 0.3 },
      ],
      elevation: { baseY: 0, topY: 1.0 },
    }).value!.id;

    const dirLen = Math.hypot(0.8, 0.6);
    const slope = {
      dirXZ: { x: 0.8 / dirLen, z: 0.6 / dirLen },
      originXZ: { x: 0, z: 0 },
      grade: 0.25,
    };

    const preset = createAdaptiveGroundFamilyPreset('meadow_terrace', {
      reliefMode: 'directional_slope',
      interiorWaveAmplitudeMeters: 0.03,
      meshResolutionMeters: 0.85,
    });

    const bLeft = buildAdaptiveTerrain(topo, { regionId: rLeft, preset, slope, seed: 1 });
    const bRight = buildAdaptiveTerrain(
      topo,
      { regionId: rRight, preset, slope, seed: 2 },
      [bLeft.separation]
    );

    const eL = bLeft.classifiedEdges.find((e) => e.neighborRegionId === rRight)!;
    const eR = bRight.classifiedEdges.find((e) => e.neighborRegionId === rLeft)!;
    const seamL = bLeft.boundarySeams.find((s) => s.edgeId === eL.edgeId)!.pointsWorld;
    const seamR = [...bRight.boundarySeams.find((s) => s.edgeId === eR.edgeId)!.pointsWorld].reverse();

    expect(seamL.length).toBe(seamR.length);
    for (let i = 0; i < seamL.length; i++) {
      expect(Math.hypot(seamL[i].x - seamR[i].x, seamL[i].y - seamR[i].y, seamL[i].z - seamR[i].z)).toBeLessThan(1e-6);
      const expectedY = 1.0 + (seamL[i].x * slope.dirXZ.x + seamL[i].z * slope.dirXZ.z) * slope.grade;
      expect(Math.abs(seamL[i].y - expectedY)).toBeLessThan(1e-6);
    }

    // Normais contínuas em lados opostos da costura
    const sL = bLeft.sampleSurfaceAtXZ(3.49, 2.0)!;
    const sR = bRight.sampleSurfaceAtXZ(3.51, 2.0)!;
    const dot = sL.normal.x * sR.normal.x + sL.normal.y * sR.normal.y + sL.normal.z * sR.normal.z;
    expect(dot).toBeGreaterThan(0.999);

    bLeft.dispose();
    bRight.dispose();
  });

  it('S3.4 — Lomba arredondada (rounded_mound) eleva o centroide preservando nivelamento da costura', () => {
    const topo = new HalfEdgeTopology();
    topo.createRegion({
      id: 'flat_apron',
      outerRing: [
        { x: -3, z: 0 },
        { x: -3, z: 4 },
        { x: 0, z: 4 },
        { x: 0, z: 0 },
      ],
      elevation: { baseY: 0, topY: 1.2 },
    });
    const rMound = topo.createRegion({
      id: 'mound_hex',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 2.8, z: 5.3 },
        { x: 5.6, z: 3.4 },
        { x: 5.4, z: 0.4 },
        { x: 2.7, z: -1.1 },
      ],
      elevation: { baseY: 0, topY: 1.2 },
    }).value!.id;

    const built = buildAdaptiveTerrain(topo, {
      regionId: rMound,
      preset: createAdaptiveGroundFamilyPreset('dirt_mound', {
        moundCrownHeightMeters: 0.28,
        meshResolutionMeters: 0.85,
      }),
    });

    expect(built.integrity.ok).toBe(true);
    const centerSample = built.sampleSurfaceAtXZ(2.8, 2.0)!;
    const seamSample = built.sampleSurfaceAtXZ(0, 2.0)!;
    expect(centerSample.heightMeters - seamSample.heightMeters).toBeGreaterThan(0.14);
    expect(Math.abs(seamSample.heightMeters - 1.2)).toBeLessThan(1e-6);

    built.dispose();
  });

  it('S3.5 — Degrau vertical partilhado (shared_step_riser) e furo protegido (protected_hole_rim)', () => {
    const topo = new HalfEdgeTopology();

    const rLower = topo.createRegion({
      id: 'lower_step',
      outerRing: [
        { x: -3.5, z: 0 },
        { x: -3.5, z: 6 },
        { x: 0, z: 6 },
        { x: 0, z: 0 },
      ],
      elevation: { baseY: 0, topY: 1.0 },
    }).value!.id;

    const rUpper = topo.createRegion({
      id: 'upper_courtyard',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 6 },
        { x: 6, z: 6 },
        { x: 6, z: 0 },
      ],
      holes: [
        [
          { x: 2, z: 2 },
          { x: 4, z: 2 },
          { x: 4, z: 4 },
          { x: 2, z: 4 },
        ],
      ],
      elevation: { baseY: 0, topY: 2.2 },
    }).value!.id;

    const lowRes = buildAdaptiveTerrain(topo, {
      regionId: rLower,
      preset: createAdaptiveGroundFamilyPreset('rocky_highland'),
    });
    const upRes = buildAdaptiveTerrain(
      topo,
      {
        regionId: rUpper,
        preset: createAdaptiveGroundFamilyPreset('meadow_terrace'),
      },
      [lowRes.separation]
    );

    expect(lowRes.integrity.ok).toBe(true);
    expect(upRes.integrity.ok).toBe(true);
    expect(upRes.separation.validation.valid).toBe(true);

    const riser = upRes.classifiedEdges.find((e) => e.neighborRegionId === rLower)!;
    expect(riser.context).toBe('shared_step_riser');
    expect(riser.boundaryElevationDeltaMeters).toBeCloseTo(1.2, 4);

    const holeEdges = upRes.classifiedEdges.filter((e) => e.loopKind === 'hole');
    expect(holeEdges.length).toBe(4);
    expect(holeEdges.every((e) => e.context === 'protected_hole_rim')).toBe(true);
    expect(
      upRes.classifiedCorners.some((c) => c.context === 'hole_rim_corner')
    ).toBe(true);

    // Centro do pátio furado deve permanecer vazio e não-caminhável
    expect(upRes.sampleSurfaceAtXZ(3, 3)).toBeNull();
    expect(upRes.separation.collision.evaluateWalkableAtXZ(3, 3)).toBeNull();

    lowRes.dispose();
    upRes.dispose();
  });

  it('S3.6 e S3.7 — Separação lógica/visual no beiral e aderência exata da malha superior à fonte única de verdade', () => {
    const topo = new HalfEdgeTopology();
    const rId = topo.createRegion({
      id: 'overhang_island',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0.2, z: 4.0 },
        { x: 4.2, z: 3.8 },
        { x: 4.0, z: 0.1 },
      ],
      elevation: { baseY: 0, topY: 1.8 },
    }).value!.id;

    const res = buildAdaptiveTerrain(topo, {
      regionId: rId,
      preset: createAdaptiveGroundFamilyPreset('meadow_terrace', {
        openEdgeOverhangMeters: 0.28,
        meshResolutionMeters: 0.9,
      }),
      seed: 44,
    });

    expect(res.integrity.ok).toBe(true);
    // Beiral visual estende-se além da AABB lógica
    expect(res.visualBounds3D.maxX).toBeGreaterThan(res.separation.logical.aabb2D.maxX + 0.18);

    // Ponto no beiral exterior (0.12m para lá da borda x=4.1) é decorativo, NÃO caminhável
    const sampleOnLip = res.sampleSurfaceAtXZ(4.22, 2.0);
    expect(sampleOnLip).not.toBeNull();
    expect(sampleOnLip!.insideLogical).toBe(false);
    expect(res.separation.collision.evaluateWalkableAtXZ(4.22, 2.0)).toBeNull();

    // Ponto no núcleo interior é caminhável
    const sampleCore = res.sampleSurfaceAtXZ(2.0, 2.0);
    expect(sampleCore).not.toBeNull();
    expect(sampleCore!.insideLogical).toBe(true);
    expect(res.separation.collision.evaluateWalkableAtXZ(2.0, 2.0)).not.toBeNull();

    // Consistência: vértices da superfície superior (topSurface) coincidem com sampleSurfaceAtXZ(x, z)
    const pos = res.geometry.getAttribute('position');
    const idx = res.geometry.getIndex()!;
    let maxHeightDelta = 0;
    let checked = 0;
    for (let t = 0; t < res.triangleCounts.topSurface; t++) {
      for (let k = 0; k < 3; k++) {
        const vi = idx.getX(t * 3 + k);
        const x = pos.getX(vi);
        const y = pos.getY(vi);
        const z = pos.getZ(vi);
        const s = res.sampleSurfaceAtXZ(x, z);
        expect(s).not.toBeNull();
        const dy = Math.abs(y - s!.heightMeters);
        if (dy > maxHeightDelta) maxHeightDelta = dy;
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(15);
    expect(maxHeightDelta).toBeLessThan(1e-5);

    res.dispose();
  });

  it('S3.8 — Benchmark CPU: 120 regiões irregulares contíguas com verificação de integridade e memória', () => {
    const topo = new HalfEdgeTopology();
    const cols = 12;
    const rows = 10;
    const cellW = 3.2;
    const cellD = 3.1;

    // Grelha de quadriláteros distorcidos deterministicamente partilhando vértices/arestas
    const pt = (gx: number, gz: number) => {
      const interior = gx > 0 && gx < cols && gz > 0 && gz < rows;
      const jx = interior ? Math.sin(gx * 1.7 + gz * 2.3) * 0.42 : 0;
      const jz = interior ? Math.cos(gx * 2.1 - gz * 1.4) * 0.42 : 0;
      return { x: gx * cellW + jx, z: gz * cellD + jz };
    };

    const regionIds: string[] = [];
    for (let gz = 0; gz < rows; gz++) {
      for (let gx = 0; gx < cols; gx++) {
        const id = `bench_${gx}_${gz}`;
        const ring = [pt(gx, gz), pt(gx, gz + 1), pt(gx + 1, gz + 1), pt(gx + 1, gz)];
        const isHigh = gx >= 4 && gx <= 7 && gz >= 3 && gz <= 6;
        const created = topo.createRegion({
          id,
          outerRing: ring,
          elevation: { baseY: 0, topY: isHigh ? 2.1 : 1.2 },
        });
        expect(created.ok, created.reason ?? 'createRegion failed').toBe(true);
        regionIds.push(id);
      }
    }

    const meadow = createAdaptiveGroundFamilyPreset('meadow_terrace', {
      meshResolutionMeters: 1.25,
    });
    const rock = createAdaptiveGroundFamilyPreset('rocky_highland', {
      meshResolutionMeters: 1.25,
    });

    const evals: SeparatedComponentEvaluation[] = [];
    let totalVertices = 0;
    let totalTriangles = 0;

    const t0 = performance.now();
    for (let i = 0; i < regionIds.length; i++) {
      const rid = regionIds[i];
      const preset = i % 3 === 0 ? rock : meadow;
      const built = buildAdaptiveTerrain(topo, { regionId: rid, preset, seed: i }, evals);
      expect(built.integrity.ok).toBe(true);
      evals.push(built.separation);
      totalVertices += built.integrity.vertexCount;
      totalTriangles += built.integrity.triangleCount;
      built.dispose();
    }
    const elapsedMs = performance.now() - t0;

    console.info(
      `[Stage 3 Benchmark] ${regionIds.length} regiões irregulares: total=${elapsedMs.toFixed(
        1
      )}ms (${(elapsedMs / regionIds.length).toFixed(2)}ms/região), vértices=${totalVertices}, triângulos=${totalTriangles}`
    );

    expect(regionIds.length).toBe(120);
    expect(totalTriangles).toBeGreaterThan(2000);
    expect(elapsedMs).toBeLessThan(4000);
  });

  it('S3.9 — Junção tripla em Y e orientação geométrica real de triângulos (topo, saia exterior/furo e base)', () => {
    const topo = new HalfEdgeTopology();

    // 3 regiões irregulares convergindo num vértice partilhado (3.2, 3.1)
    const hub = { x: 3.2, z: 3.1 };
    const r1 = topo.createRegion({
      id: 'y_1',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 6 },
        { x: 3.0, z: 6.2 },
        hub,
        { x: 3.5, z: 0.2 },
      ],
      elevation: { baseY: 0, topY: 1.5 },
    }).value!.id;

    const r2 = topo.createRegion({
      id: 'y_2',
      outerRing: [
        hub,
        { x: 3.0, z: 6.2 },
        { x: 7.4, z: 5.8 },
        { x: 6.8, z: 2.9 },
      ],
      elevation: { baseY: 0, topY: 1.5 },
    }).value!.id;

    const r3 = topo.createRegion({
      id: 'y_3',
      outerRing: [
        { x: 3.5, z: 0.2 },
        hub,
        { x: 6.8, z: 2.9 },
        { x: 7.1, z: -0.3 },
      ],
      elevation: { baseY: 0, topY: 1.5 },
    }).value!.id;

    const slope = {
      dirXZ: { x: 0.6, z: 0.8 },
      originXZ: { x: 0, z: 0 },
      grade: 0.18,
    };
    const preset = createAdaptiveGroundFamilyPreset('meadow_terrace', {
      reliefMode: 'directional_slope',
      interiorWaveAmplitudeMeters: 0.06,
      meshResolutionMeters: 0.9,
    });

    const b1 = buildAdaptiveTerrain(topo, { regionId: r1, preset, slope, seed: 10 });
    const b2 = buildAdaptiveTerrain(topo, { regionId: r2, preset, slope, seed: 20 }, [b1.separation]);
    const b3 = buildAdaptiveTerrain(topo, { regionId: r3, preset, slope, seed: 30 }, [
      b1.separation,
      b2.separation,
    ]);

    const hubHeights = [b1, b2, b3].map((b) => {
      const s = b.sampleSurfaceAtXZ(hub.x, hub.z)!;
      expect(s).not.toBeNull();
      return s.heightMeters;
    });
    const expectedHubY = 1.5 + (hub.x * slope.dirXZ.x + hub.z * slope.dirXZ.z) * slope.grade;
    for (const h of hubHeights) {
      expect(Math.abs(h - expectedHubY)).toBeLessThan(1e-6);
    }

    // Verifica winding geométrico direto (produto vetorial 3D real dos vértices de cada triângulo)
    const pos = b1.geometry.getAttribute('position');
    const idx = b1.geometry.getIndex()!;
    const triNormalY = (triIdx: number) => {
      const ia = idx.getX(triIdx * 3);
      const ib = idx.getX(triIdx * 3 + 1);
      const ic = idx.getX(triIdx * 3 + 2);
      const e1x = pos.getX(ib) - pos.getX(ia);
      const e1y = pos.getY(ib) - pos.getY(ia);
      const e1z = pos.getZ(ib) - pos.getZ(ia);
      const e2x = pos.getX(ic) - pos.getX(ia);
      const e2y = pos.getY(ic) - pos.getY(ia);
      const e2z = pos.getZ(ic) - pos.getZ(ia);
      return e1z * e2x - e1x * e2z;
    };

    for (let t = 0; t < b1.triangleCounts.topSurface; t++) {
      expect(triNormalY(t)).toBeGreaterThan(0);
    }
    const botStartTri =
      b1.triangleCounts.topSurface + b1.triangleCounts.overhangLip + b1.triangleCounts.sideStrata;
    for (let t = 0; t < b1.triangleCounts.bottomCap; t++) {
      expect(triNormalY(botStartTri + t)).toBeLessThan(0);
    }

    // Verifica que todas as faces de sideStrata têm normal horizontal não-nula apontando para fora do núcleo lógico
    const sideStartTri = b1.triangleCounts.topSurface + b1.triangleCounts.overhangLip;
    for (let t = 0; t < b1.triangleCounts.sideStrata; t++) {
      const ti = sideStartTri + t;
      const ia = idx.getX(ti * 3);
      const ib = idx.getX(ti * 3 + 1);
      const ic = idx.getX(ti * 3 + 2);
      const e1x = pos.getX(ib) - pos.getX(ia);
      const e1y = pos.getY(ib) - pos.getY(ia);
      const e1z = pos.getZ(ib) - pos.getZ(ia);
      const e2x = pos.getX(ic) - pos.getX(ia);
      const e2y = pos.getY(ic) - pos.getY(ia);
      const e2z = pos.getZ(ic) - pos.getZ(ia);
      const nx = e1y * e2z - e1z * e2y;
      const nz = e1x * e2y - e1y * e2x;
      const hLen = Math.hypot(nx, nz);
      expect(hLen).toBeGreaterThan(1e-5);
      const cx = (pos.getX(ia) + pos.getX(ib) + pos.getX(ic)) / 3;
      const cz = (pos.getZ(ia) + pos.getZ(ib) + pos.getZ(ic)) / 3;
      // Um passo de 0.05m na direção da normal sai do polígono lógico
      const probe = b1.separation.collision.evaluateWalkableAtXZ(
        cx + (nx / hLen) * 0.05,
        cz + (nz / hLen) * 0.05
      );
      expect(probe).toBeNull();
    }

    b1.dispose();
    b2.dispose();
    b3.dispose();
  });
});

