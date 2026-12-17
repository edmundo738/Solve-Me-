import { describe, expect, it } from 'vitest';
import {
  HalfEdgeTopology,
  buildSeparatedOverhangMesh,
  buildSeparationDebugOverlayGroup,
  computeOutwardEdgeNormalXZ,
  createCliffCanopyOverhangPreset,
  createDefaultWalkableCollisionSpec,
  createTerraceGrassOverhangPreset,
  disposeSeparationGroup,
  evaluateSeparatedComponent,
  offsetPolygonRingVariableXZ,
} from '../index';

describe('Etapa 2 — Separação Lógico / Visual / Colisão & Beiral Controlado', () => {
  it('S2.1 · Região irregular com beiral visual: visualBounds > logicalBounds e topologia inalterada', () => {
    const topo = new HalfEdgeTopology();
    const pent = topo.createRegion({
      semanticFamily: 'meadow_terrace',
      elevation: { baseY: 0, topY: 1.0 },
      outerRing: [
        { x: 0, z: 0 },
        { x: -0.5, z: 2.5 },
        { x: 2.0, z: 4.0 },
        { x: 4.2, z: 2.2 },
        { x: 3.1, z: -0.4 },
      ],
    }).value!;

    const evaluated = evaluateSeparatedComponent(topo, {
      regionId: pent.id,
      visual: createTerraceGrassOverhangPreset({ overhangMeters: 0.3 }),
      collision: createDefaultWalkableCollisionSpec('grass'),
    });

    expect(evaluated.validation.valid).toBe(true);
    expect(evaluated.validation.classifications).toContain('permitted_visual_overhang');

    // A envolvente visual expande além da lógica; a colisão permanece estritamente na região lógica
    expect(evaluated.visual.visualAreaSqMeters).toBeGreaterThan(evaluated.logical.areaSqMeters + 2.0);
    expect(evaluated.visual.aabb3D.minX).toBeLessThan(evaluated.logical.aabb3D.minX - 0.25);
    expect(evaluated.visual.aabb3D.maxX).toBeGreaterThan(evaluated.logical.aabb3D.maxX + 0.25);
    expect(evaluated.collision.walkableAreaSqMeters).toBeCloseTo(evaluated.logical.areaSqMeters, 5);
    expect(evaluated.collision.aabb3D.maxX).toBeCloseTo(evaluated.logical.aabb3D.maxX, 5);

    // Topologia lógica NÃO foi alterada pelo beiral
    expect(topo.regionCount).toBe(1);
    expect(topo.getRegionOuterEdges(pent.id)).toHaveLength(5);
    expect(topo.queryRegionAtPoint(-0.65, 2.5, 0)).toBeNull();
  });

  it('S2.2 · Ponto sobre o beiral visual NÃO é caminhável nem pertence à região lógica', () => {
    const topo = new HalfEdgeTopology();
    const quad = topo.createRegion({
      elevation: { baseY: 0, topY: 1.0 },
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    }).value!;

    const evaluated = evaluateSeparatedComponent(topo, {
      regionId: quad.id,
      visual: createCliffCanopyOverhangPreset({ overhangMeters: 0.45 }),
      collision: createDefaultWalkableCollisionSpec('rock', {
        colliderPolicy: 'safety_inset',
        safetyInsetMeters: 0.1,
      }),
    });

    expect(evaluated.validation.valid).toBe(true);
    // Ponto (4.25, 2.0) está DENTRO do beiral visual (+0.45m), mas FORA da lógica e da colisão!
    expect(4.25).toBeLessThan(evaluated.visual.aabb2D.maxX);
    expect(topo.queryRegionAtPoint(4.25, 2.0, 0)).toBeNull();
    expect(evaluated.collision.evaluateWalkableAtXZ(4.25, 2.0)).toBeNull();

    // Ponto (3.95, 2.0) está na zona de recuo de segurança da borda lógica -> também não caminhável
    expect(evaluated.collision.evaluateWalkableAtXZ(3.95, 2.0)).toBeNull();

    // Ponto (2.0, 2.0) no centro é caminhável com normal +Y e perfil rock
    const sample = evaluated.collision.evaluateWalkableAtXZ(2.0, 2.0);
    expect(sample).not.toBeNull();
    expect(sample!.heightMeters).toBeCloseTo(1.0, 6);
    expect(sample!.normal).toEqual({ x: 0, y: 1, z: 0 });
    expect(sample!.profile.materialId).toBe('rock');
  });

  it('S2.3 · Duas regiões vizinhas fundem a aresta partilhada (0m beiral interno) e expandem só para fora', () => {
    const topo = new HalfEdgeTopology();
    const rA = topo.createRegion({
      elevation: { baseY: 0, topY: 1.0 },
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    }).value!;
    const rB = topo.createRegion({
      elevation: { baseY: 0, topY: 1.0 },
      outerRing: [
        { x: 4, z: 0 },
        { x: 4, z: 4 },
        { x: 7, z: 3 },
        { x: 7, z: 0.5 },
      ],
    }).value!;

    const evalA = evaluateSeparatedComponent(topo, {
      regionId: rA.id,
      visual: createTerraceGrassOverhangPreset({ overhangMeters: 0.3 }),
      collision: createDefaultWalkableCollisionSpec('grass'),
    });
    const evalB = evaluateSeparatedComponent(
      topo,
      {
        regionId: rB.id,
        visual: createTerraceGrassOverhangPreset({ overhangMeters: 0.3 }),
        collision: createDefaultWalkableCollisionSpec('grass'),
      },
      [evalA]
    );

    expect(evalA.validation.valid).toBe(true);
    expect(evalB.validation.valid).toBe(true);
    expect(evalA.validation.classifications).toContain('shared_boundary_fusion');
    expect(evalB.validation.classifications).toContain('shared_boundary_fusion');

    // Aresta partilhada (x=4) permanece em x=4.0 em ambas (0m de invasão mútua!)
    const sharedA = topo.getSharedEdgesBetween(rA.id, rB.id)[0];
    expect(evalA.visual.effectiveEdgeOverhangs[sharedA.id]).toBe(0);
    expect(evalA.visual.fusedSharedEdgeIds).toContain(sharedA.id);
    expect(evalA.visual.aabb2D.maxX).toBeCloseTo(4.0, 4);
    expect(evalB.visual.aabb2D.minX).toBeCloseTo(4.0, 4);

    // Mas identidades lógicas continuam separadas
    expect(evalA.logical.regionId).not.toBe(evalB.logical.regionId);
    expect(evalA.collision.evaluateWalkableAtXZ(5.5, 2.0)).toBeNull();
    expect(evalB.collision.evaluateWalkableAtXZ(5.5, 2.0)).not.toBeNull();
  });

  it('S2.4 · Sobreposição visual intencional sem z-fighting vs rejeição automática de z-fighting coplanar', () => {
    const topo = new HalfEdgeTopology();
    const baseRock = topo.createRegion({
      elevation: { baseY: 0, topY: 1.0 },
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    }).value!;
    const sideCanopy = topo.createRegion({
      elevation: { baseY: 0, topY: 1.0 },
      outerRing: [
        { x: 4.15, z: 0 },
        { x: 4.15, z: 4 },
        { x: 8, z: 4 },
        { x: 8, z: 0 },
      ],
    }).value!;

    const baseEval = evaluateSeparatedComponent(topo, {
      regionId: baseRock.id,
      visual: createTerraceGrassOverhangPreset({ overhangMeters: 0, topCrownBiasMeters: 0.02 }),
      collision: createDefaultWalkableCollisionSpec('rock'),
    });

    // Caso A: beiral com mesma altura topY (1.02 vs 1.02) invade baseRock -> COPLANAR Z-FIGHTING REJEITADO!
    const zFightEval = evaluateSeparatedComponent(
      topo,
      {
        regionId: sideCanopy.id,
        visual: createCliffCanopyOverhangPreset({
          overhangMeters: 0.45,
          topCrownBiasMeters: 0.021, // diferença = 0.001m < 0.005m!
          overlapPolicy: 'intentional_visual_overlap',
          clipToSafeClearance: false,
        }),
        collision: createDefaultWalkableCollisionSpec('rock'),
      },
      [baseEval]
    );
    expect(zFightEval.validation.valid).toBe(false);
    expect(zFightEval.validation.classifications).toContain('forbidden_z_fighting_coplanar');

    // Caso B: mesmo beiral elevado +0.25m acima da rocha inferior -> SOBREPOSIÇÃO VISUAL INTENCIONAL VÁLIDA!
    const validOverlapEval = evaluateSeparatedComponent(
      topo,
      {
        regionId: sideCanopy.id,
        visual: createCliffCanopyOverhangPreset({
          overhangMeters: 0.45,
          topCrownBiasMeters: 0.25, // 1.25m vs 1.02m -> separação segura
          overlapPolicy: 'intentional_visual_overlap',
          clipToSafeClearance: false,
        }),
        collision: createDefaultWalkableCollisionSpec('rock'),
      },
      [baseEval]
    );
    expect(validOverlapEval.validation.valid).toBe(true);
    expect(validOverlapEval.validation.classifications).toContain('intentional_visual_overlap');
    // Sobreposição visual NÃO fundiu propriedade lógica nem colisão
    expect(topo.findEdgeNeighbors(baseRock.id)).toEqual([]);
    expect(validOverlapEval.collision.evaluateWalkableAtXZ(3.9, 2.0)).toBeNull();
  });

  it('S2.5 · Vão intencional / vazio protegido / geometria locked impedem ponte falsa ou invasão de beiral', () => {
    const topo = new HalfEdgeTopology();
    const islandLeft = topo.createRegion({
      elevation: { baseY: 0, topY: 1.0 },
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    }).value!;
    const protectedCourtyard = topo.createRegion({
      protectedVoid: true,
      locked: true,
      elevation: { baseY: 0, topY: 0.2 },
      outerRing: [
        { x: 4.3, z: 0 },
        { x: 4.3, z: 4 },
        { x: 7.3, z: 4 },
        { x: 7.3, z: 0 },
      ],
    }).value!;

    // Sem recorte automático: tentar projetar +0.45m sobre o vão protegido de 0.30m deve falhar explicitamente
    const rejected = evaluateSeparatedComponent(topo, {
      regionId: islandLeft.id,
      visual: createCliffCanopyOverhangPreset({
        overhangMeters: 0.45,
        clipToSafeClearance: false,
        gapSafetyClearanceMeters: 0.08,
      }),
      collision: createDefaultWalkableCollisionSpec('rock'),
    });
    expect(rejected.validation.valid).toBe(false);
    expect(rejected.validation.classifications).toContain('forbidden_protected_void_intrusion');

    // Com recorte automático (`clipToSafeClearance: true`): recorta a aresta direita para <= 0.22m preservando folga de 0.08m!
    const clipped = evaluateSeparatedComponent(topo, {
      regionId: islandLeft.id,
      visual: createTerraceGrassOverhangPreset({
        overhangMeters: 0.35,
        clipToSafeClearance: true,
        gapSafetyClearanceMeters: 0.08,
      }),
      collision: createDefaultWalkableCollisionSpec('grass'),
    });
    expect(clipped.validation.valid).toBe(true);
    expect(clipped.visual.aabb2D.maxX).toBeLessThanOrEqual(4.22 + 1e-4);
    expect(clipped.validation.warnings.length).toBeGreaterThan(0);

    // Tentar construir ativo sólido diretamente sobre o vazio protegido falha sempre
    const onVoid = evaluateSeparatedComponent(topo, {
      regionId: protectedCourtyard.id,
      visual: createTerraceGrassOverhangPreset(),
      collision: createDefaultWalkableCollisionSpec('grass'),
    });
    expect(onVoid.validation.valid).toBe(false);
    expect(onVoid.collision.evaluateWalkableAtXZ(5.5, 2.0)).toBeNull();
  });

  it('S2.6 · Rejeitar colisão que tente estender-se automaticamente sobre o beiral visual sem suporte', () => {
    const topo = new HalfEdgeTopology();
    const tri = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 1, z: 4 },
        { x: 4, z: 0 },
      ],
    }).value!;

    const unsafeCollision = evaluateSeparatedComponent(topo, {
      regionId: tri.id,
      visual: createTerraceGrassOverhangPreset(),
      collision: createDefaultWalkableCollisionSpec('grass', {
        explicitCollisionOverhangMeters: 0.3,
      }),
    });
    expect(unsafeCollision.validation.valid).toBe(false);
    expect(unsafeCollision.validation.classifications).toContain(
      'forbidden_collision_overhang_mismatch'
    );
  });

  it('S2.7 · Malha 3D Three.js extrudada em polígono irregular com furo + overlay de inspeção visual íntegro', () => {
    const topo = new HalfEdgeTopology();
    const donutL = topo.createRegion({
      elevation: { baseY: 0, topY: 1.5 },
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 8 },
        { x: 5, z: 8 },
        { x: 5, z: 5 },
        { x: 9, z: 5 },
        { x: 9, z: 0 },
      ],
      holes: [
        [
          { x: 2, z: 2 },
          { x: 4, z: 2 },
          { x: 4, z: 4 },
          { x: 2, z: 4 },
        ],
      ],
    }).value!;

    const evalDonut = evaluateSeparatedComponent(topo, {
      regionId: donutL.id,
      visual: createTerraceGrassOverhangPreset({ overhangMeters: 0.3, eaveDropMeters: 0.2 }),
      collision: createDefaultWalkableCollisionSpec('grass'),
    });
    expect(evalDonut.validation.valid).toBe(true);

    const mesh = buildSeparatedOverhangMesh(evalDonut);
    expect(mesh.integrity.ok).toBe(true);
    expect(mesh.integrity.hasFinitePositions).toBe(true);
    expect(mesh.integrity.hasUnitNormals).toBe(true);
    expect(mesh.integrity.hasUVs).toBe(true);
    expect(mesh.topTriangleCount).toBeGreaterThanOrEqual(6);
    expect(mesh.bottomTriangleCount).toBeGreaterThanOrEqual(6);
    expect(mesh.sideTriangleCount).toBeGreaterThanOrEqual(16);
    expect(mesh.integrity.minY).toBeCloseTo(0, 4);
    expect(mesh.integrity.maxY).toBeCloseTo(1.52, 4);

    // Verifica orientação real das normais do topo (+Y) e da base (-Y)
    const pos = mesh.geometry.getAttribute('position');
    const nrm = mesh.geometry.getAttribute('normal');
    let hasUpwardTop = false;
    let hasDownwardBottom = false;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) - 1.52) < 1e-3 && nrm.getY(i) > 0.9) hasUpwardTop = true;
      if (Math.abs(pos.getY(i) - 0.0) < 1e-3 && nrm.getY(i) < -0.5) hasDownwardBottom = true;
    }
    expect(hasUpwardTop).toBe(true);
    expect(hasDownwardBottom).toBe(true);

    const overlayGroup = buildSeparationDebugOverlayGroup(evalDonut);
    expect(overlayGroup.children).toHaveLength(3);
    expect(overlayGroup.children.map((c) => c.name)).toEqual([
      'logical_outline',
      'visual_overhang_outline',
      'walkable_collision_outline',
    ]);

    mesh.geometry.dispose();
    disposeSeparationGroup(overlayGroup);
  });

  it('S2.8 · Matemática de normal exterior e offset com clamp em canto agudo mantém polígono simples', () => {
    const tri = [
      { x: 0, z: 0 },
      { x: 0.2, z: 5 },
      { x: 3, z: 0.2 },
    ];
    const n0 = computeOutwardEdgeNormalXZ(tri[0], tri[1]);
    expect(n0.x).toBeLessThan(0); // aponta para fora (-X)
    const offsetRes = offsetPolygonRingVariableXZ(tri, [0.4, 0.4, 0.4], {
      miterLimitMultiplier: 2.2,
    });
    expect(offsetRes.ok).toBe(true);
    expect(offsetRes.ring.length).toBeGreaterThanOrEqual(3);
  });

  it('S2.9 · Medição de custo CPU em 200 regiões irregulares com avaliação + geração de malha separada', () => {
    const topo = new HalfEdgeTopology(4.0);
    const cols = 15;
    for (let i = 0; i < 200; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const x0 = c * 3.0;
      const z0 = r * 3.0;
      // Mistura quads ligados e pentágonos com fenda de 0.4m entre faixas pares/ímpares
      const ring =
        c % 2 === 0
          ? [
              { x: x0, z: z0 },
              { x: x0, z: z0 + 2.6 },
              { x: x0 + 2.6, z: z0 + 2.6 },
              { x: x0 + 2.6, z: z0 },
            ]
          : [
              { x: x0, z: z0 },
              { x: x0, z: z0 + 2.6 },
              { x: x0 + 1.3, z: z0 + 2.9 },
              { x: x0 + 2.6, z: z0 + 2.6 },
              { x: x0 + 2.6, z: z0 },
            ];
      expect(topo.createRegion({ outerRing: ring }).ok).toBe(true);
    }

    const t0 = performance.now();
    const evals = [];
    for (const reg of topo.getAllRegions()) {
      const ev = evaluateSeparatedComponent(topo, {
        regionId: reg.id,
        visual: createTerraceGrassOverhangPreset({ overhangMeters: 0.15 }),
        collision: createDefaultWalkableCollisionSpec('grass'),
      });
      expect(ev.validation.valid).toBe(true);
      evals.push(ev);
    }
    const evalMs = performance.now() - t0;

    const tMesh0 = performance.now();
    let totalTriangles = 0;
    for (const ev of evals) {
      const built = buildSeparatedOverhangMesh(ev);
      expect(built.integrity.ok).toBe(true);
      totalTriangles += built.integrity.triangleCount;
      built.geometry.dispose();
    }
    const meshMs = performance.now() - tMesh0;

    console.info(
      '[STAGE2_BENCHMARK_JSON]',
      JSON.stringify({
        regions: evals.length,
        evalMs: Number(evalMs.toFixed(2)),
        meshBuildMs: Number(meshMs.toFixed(2)),
        totalTriangles,
      })
    );

    expect(evals).toHaveLength(200);
    expect(totalTriangles).toBeGreaterThan(2000);
  });
});
