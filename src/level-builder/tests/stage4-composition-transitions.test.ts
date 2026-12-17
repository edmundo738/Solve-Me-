import { describe, expect, it } from 'vitest';
import {
  HalfEdgeTopology,
  applyLocalEditAndPropagateEntropy,
  buildAdaptiveTransitionsAndSupports,
  buildLayeredIslandMesh,
  composeAdaptiveWorld,
  createCompositionGraph,
  createDefaultStrataProfile,
  evaluateFlowAxisInfluence,
  expandGridFromBoundaryEdge,
  generateAdaptiveCenterToPeripheryGrid,
  inspectGeometryIntegrity,
  suggestFaceAction,
  type NaturalFlowAxis,
} from '../index';

describe('Etapa 4 — Composição, Transições Inteligentes, Camadas, Eixos Naturais e Entropia Local', () => {
  it('S4.1 — Grelha centro-regular -> periferia-orgânica e expansão incremental na fronteira', () => {
    const topo = new HalfEdgeTopology();
    const { cells, centerRegionIds, peripheralRegionIds } =
      generateAdaptiveCenterToPeripheryGrid(topo, {
        cols: 6,
        rows: 6,
        baseCellSizeMeters: 2.6,
        peripheralIrregularity: 0.85,
        allowPeripheralShapeVariety: true,
        relaxIterations: 5,
        seed: 42,
      });

    expect(cells.length).toBeGreaterThanOrEqual(36);
    expect(centerRegionIds.length).toBeGreaterThan(0);
    expect(peripheralRegionIds.length).toBeGreaterThan(0);
    expect(topo.validateTopology().valid).toBe(true);

    const avgCenterReg =
      cells
        .filter((c) => centerRegionIds.includes(c.regionId))
        .reduce((s, c) => s + c.regularityScore, 0) / centerRegionIds.length;
    const avgPeriphReg =
      cells
        .filter((c) => peripheralRegionIds.includes(c.regionId))
        .reduce((s, c) => s + c.regularityScore, 0) / peripheralRegionIds.length;

    expect(avgCenterReg).toBeGreaterThan(avgPeriphReg + 0.08);
    expect(avgCenterReg).toBeGreaterThan(0.85);

    // Expande a partir de uma aresta exterior aberta (estilo fazenda/fronteira expansível)
    const borderRegId = peripheralRegionIds[0];
    const openEdge = topo
      .getRegionOuterEdges(borderRegId)
      .find((e) => e.twinEdgeId === null)!;
    expect(openEdge).toBeDefined();

    const expanded = expandGridFromBoundaryEdge(topo, openEdge.id, {
      newRegionId: 'expanded_frontier_pent',
      depthMeters: 2.4,
      sides: 5,
    });
    expect(expanded.ok, expanded.reason).toBe(true);
    expect(topo.findEdgeNeighbors(borderRegId)).toContain('expanded_frontier_pent');
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('S4.2 — Ilha flutuante em camadas geológicas com ponta rochosa escavada e camadas separáveis', () => {
    const topo = new HalfEdgeTopology();
    const islandId = topo.createRegion({
      id: 'floating_spire',
      layer: 1,
      outerRing: [
        { x: 0, z: 0 },
        { x: -0.6, z: 3.1 },
        { x: 2.2, z: 4.9 },
        { x: 5.0, z: 3.2 },
        { x: 4.4, z: -0.2 },
      ],
      elevation: { baseY: 3.0, topY: 4.6 },
    }).value!.id;

    const profile = createDefaultStrataProfile('grass', 'faceted_excavated', {
      undersideKeelDepthMeters: 2.4,
      exportSeparableLayers: true,
    });
    const built = buildLayeredIslandMesh(topo, islandId, profile);

    expect(built.integrity.ok, built.integrity.errors.join('; ')).toBe(true);
    expect(built.keelWorldPos).not.toBeNull();
    expect(built.keelWorldPos!.y).toBeCloseTo(4.6 - 2.4, 3);
    expect(built.separableLayers).toHaveLength(4);
    expect(built.separableLayers.map((l) => l.role)).toEqual([
      'surface_turf',
      'upper_dirt',
      'sub_rock',
      'deep_bedrock',
    ]);

    for (const layer of built.separableLayers) {
      const rep = inspectGeometryIntegrity(layer.geometry);
      expect(rep.ok, `${layer.role}: ${rep.errors.join('; ')}`).toBe(true);
      expect(layer.triangleCount).toBeGreaterThan(4);
    }

    built.dispose();
  });

  it('S4.3 — Eixos naturais (meandro de rio): orientação, margens esquerda/direita e sugestão de leito/praia', () => {
    const riverAxis: NaturalFlowAxis = {
      id: 'rio_principal',
      kind: 'river',
      pointsXZ: [
        { x: -6, z: 0 },
        { x: 0, z: 1.4 },
        { x: 6, z: -0.8 },
        { x: 12, z: 0.9 },
      ],
      widthMeters: 2.8,
      bankTransitionWidthMeters: 2.4,
      carveDepthMeters: 0.6,
    };

    const inChannel = evaluateFlowAxisInfluence(riverAxis, { x: 0, z: 1.4 })!;
    expect(inChannel.inChannel).toBe(true);
    expect(inChannel.suggestedBankBiome).toBe('water');
    expect(inChannel.carveOffsetY).toBeLessThan(-0.45);
    expect(Math.hypot(inChannel.flowDirectionXZ.x, inChannel.flowDirectionXZ.z)).toBeCloseTo(1, 5);

    const bankLeft = evaluateFlowAxisInfluence(riverAxis, { x: 0, z: 3.6 })!;
    const bankRight = evaluateFlowAxisInfluence(riverAxis, { x: 0, z: -0.9 })!;
    expect(bankLeft.inBankMargin).toBe(true);
    expect(bankLeft.suggestedBankBiome).toBe('sand');
    expect(bankLeft.signedBankSide * bankRight.signedBankSide).toBeLessThan(0);
  });

  it('S4.4 — Transições adaptativas entre biomas, larguras diferentes e rampas em degrau', () => {
    const topo = new HalfEdgeTopology();

    // Relva larga (width=5) ao lado de terra estreita (width=3) ao mesmo nível -> material_blend_seam
    const rGrass = topo.createRegion({
      id: 'grass_wide',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4.5 },
        { x: 5.0, z: 4.5 },
        { x: 5.0, z: 0 },
      ],
      elevation: { baseY: 0, topY: 1.0 },
    }).value!.id;

    const rDirt = topo.createRegion({
      id: 'dirt_narrow',
      outerRing: [
        { x: 5.0, z: 0 },
        { x: 5.0, z: 4.5 },
        { x: 8.0, z: 4.2 },
        { x: 8.0, z: 0.3 },
      ],
      elevation: { baseY: 0, topY: 1.0 },
    }).value!.id;

    // Planalto elevado contíguo em degrau (ΔY = 0.9m) -> step_apron_ramp
    const rRockHigh = topo.createRegion({
      id: 'rock_step',
      outerRing: [
        { x: 8.0, z: 0.3 },
        { x: 8.0, z: 4.2 },
        { x: 12.2, z: 4.4 },
        { x: 12.0, z: 0.0 },
      ],
      elevation: { baseY: 0, topY: 1.9 },
    }).value!.id;

    const nodes = createCompositionGraph(topo, [], {
      [rGrass]: { biome: 'grass' },
      [rDirt]: { biome: 'dirt' },
      [rRockHigh]: { biome: 'rock' },
    });

    const trans = buildAdaptiveTransitionsAndSupports(topo, nodes);
    expect(trans.integrity.ok, trans.integrity.errors.join('; ')).toBe(true);
    expect(trans.integrity.triangleCount).toBeGreaterThan(2);

    const blend = trans.seamPlans.find((s) => s.kind === 'material_blend_seam');
    expect(blend).toBeDefined();
    expect(blend!.widthA).not.toBeCloseTo(blend!.widthB, 1);

    const ramp = trans.seamPlans.find((s) => s.kind === 'step_apron_ramp');
    expect(ramp).toBeDefined();
    expect(ramp!.deltaYMeters).toBeCloseTo(0.9, 3);

    trans.dispose();
  });

  it('S4.5 — Pilares estruturais automáticos ligam estrada elevada ao solo firme e evitam vazio protegido', () => {
    const topo = new HalfEdgeTopology();

    // Solo firme em baixo (0..5 em X)
    topo.createRegion({
      id: 'ground_pad',
      layer: 0,
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 5 },
        { x: 5, z: 5 },
        { x: 5, z: 0 },
      ],
      elevation: { baseY: 0, topY: 1.0 },
    });

    // Vazio protegido em baixo (5..10 em X)
    topo.createRegion({
      id: 'abyss_void',
      layer: 0,
      protectedVoid: true,
      outerRing: [
        { x: 5, z: 0 },
        { x: 5, z: 5 },
        { x: 10, z: 5 },
        { x: 10, z: 0 },
      ],
      elevation: { baseY: 0, topY: 0.2 },
    });

    // Viaduto em cima do solo firme
    const rRoadGrounded = topo.createRegion({
      id: 'viaduct_grounded',
      layer: 1,
      semanticFamily: 'road_deck',
      outerRing: [
        { x: 1.0, z: 1.0 },
        { x: 1.0, z: 4.0 },
        { x: 4.0, z: 4.0 },
        { x: 4.0, z: 1.0 },
      ],
      elevation: { baseY: 4.0, topY: 4.4 },
    }).value!.id;

    // Tabuleiro elevado sobre o vazio protegido
    const rRoadOverVoid = topo.createRegion({
      id: 'viaduct_over_void',
      layer: 1,
      semanticFamily: 'road_deck',
      outerRing: [
        { x: 6.0, z: 1.0 },
        { x: 6.0, z: 4.0 },
        { x: 9.0, z: 4.0 },
        { x: 9.0, z: 1.0 },
      ],
      elevation: { baseY: 4.0, topY: 4.4 },
    }).value!.id;

    const nodes = createCompositionGraph(topo, [], {
      [rRoadGrounded]: { biome: 'road', undersideMode: 'grounded_flat' },
      [rRoadOverVoid]: { biome: 'road', undersideMode: 'grounded_flat' },
    });

    const bundle = buildAdaptiveTransitionsAndSupports(topo, nodes);
    expect(bundle.integrity.ok, bundle.integrity.errors.join('; ')).toBe(true);
    expect(
      bundle.pillars.some(
        (p) => p.supportedRegionId === rRoadGrounded && p.landingRegionId === 'ground_pad'
      )
    ).toBe(true);
    expect(
      bundle.pillars.some((p) => p.supportedRegionId === rRoadOverVoid)
    ).toBe(false);
    expect(bundle.skippedVoidPillars).toBeGreaterThanOrEqual(1);

    bundle.dispose();
  });

  it('S4.6 — Entropia local ("cão nervoso") + WFC adapta vizinhança perturbada preservando regiões calmas e locked', () => {
    const topo = new HalfEdgeTopology();
    const { cells } = generateAdaptiveCenterToPeripheryGrid(topo, {
      cols: 7,
      rows: 3,
      baseCellSizeMeters: 2.5,
      peripheralIrregularity: 0.45,
      relaxIterations: 2,
      seed: 10,
    });

    const seedCell = cells.find((c) => c.gridX === 0 && c.gridZ === 1)!.regionId;
    const lockedNeighbor = cells.find((c) => c.gridX === 2 && c.gridZ === 1)!.regionId;
    const calmFarCell = cells.find((c) => c.gridX === 6 && c.gridZ === 1)!.regionId;

    const nodes = createCompositionGraph(topo, [], {
      [seedCell]: { biome: 'water' },
      [lockedNeighbor]: { biome: 'grass', locked: true },
    });

    const res = applyLocalEditAndPropagateEntropy(topo, nodes, [seedCell], {
      maxRadiusHops: 2,
      maxIterations: 40,
      preserveSeedIntent: true,
    });

    expect(res.residualMaxEntropy).toBe(0);
    expect(res.calmUntouchedCount).toBeGreaterThan(8);
    expect(res.preservedLockedIds).toContain(lockedNeighbor);
    // Região bloqueada e região distante calma permanecem intactas
    expect(nodes.get(lockedNeighbor)!.biome).toBe('grass');
    expect(nodes.get(calmFarCell)!.biome).toBe('grass');
    expect(nodes.get(calmFarCell)!.localEntropy).toBe(0);

    // Vizinho imediato desbloqueado da água (1,1) deve adaptar para margem natural (areia/terra)
    const adj11 = cells.find((c) => c.gridX === 1 && c.gridZ === 1)!.regionId;
    expect(['sand', 'dirt']).toContain(nodes.get(adj11)!.biome);
  });

  it('S4.7 — Face inteligente estilo Townscaper e composição mundial integrada (Etapa 3 + Etapa 4)', () => {
    const topo = new HalfEdgeTopology();
    const { cells } = generateAdaptiveCenterToPeripheryGrid(topo, {
      cols: 4,
      rows: 3,
      baseCellSizeMeters: 2.8,
      peripheralIrregularity: 0.7,
      seed: 55,
    });

    // Ilha flutuante desligada próxima da fronteira para acionar sugestão de ponte
    const island = topo.createRegion({
      id: 'detached_isle',
      layer: 0,
      outerRing: [
        { x: 7.4, z: -1.5 },
        { x: 7.4, z: 1.5 },
        { x: 10.6, z: 1.3 },
        { x: 10.2, z: -1.4 },
      ],
      elevation: { baseY: 0, topY: 1.2 },
    }).value!.id;

    // Plataforma aérea elevada em cima de tudo
    const skyIsle = topo.createRegion({
      id: 'sky_terrace',
      layer: 1,
      outerRing: [
        { x: 12.0, z: -1.0 },
        { x: 12.0, z: 2.5 },
        { x: 15.5, z: 2.5 },
        { x: 15.5, z: -1.0 },
      ],
      elevation: { baseY: 3.5, topY: 4.8 },
    }).value!.id;

    const river: NaturalFlowAxis = {
      id: 'creek',
      kind: 'river',
      pointsXZ: [
        { x: -7, z: 0 },
        { x: 7, z: 0.4 },
      ],
      widthMeters: 2.4,
      bankTransitionWidthMeters: 2.0,
    };

    const nodes = createCompositionGraph(topo, [river]);
    const borderRight = cells.find((c) => c.gridX === 3 && c.gridZ === 1)!.regionId;

    const faceToIsland = suggestFaceAction(topo, nodes, borderRight, { x: 5.5, z: 0 });
    expect(faceToIsland).not.toBeNull();
    expect(faceToIsland!.suggestedAction).toBe('bridge_to_neighbor');

    const faceSky = suggestFaceAction(topo, nodes, skyIsle, { x: 15.5, z: 0.5 });
    expect(faceSky!.suggestedAction).toBe('carve_floating_drop');

    const t0 = performance.now();
    const world = composeAdaptiveWorld(topo, nodes);
    const elapsed = performance.now() - t0;

    expect(world.terrains.length).toBeGreaterThanOrEqual(cells.length + 1);
    expect(world.floatingIslands).toHaveLength(1);
    expect(world.floatingIslands[0].regionId).toBe(skyIsle);
    expect(world.terrains.every((t) => t.integrity.ok)).toBe(true);
    expect(world.floatingIslands.every((f) => f.integrity.ok)).toBe(true);
    expect(world.transitions.integrity.ok).toBe(true);
    expect(world.transitions.seamPlans.length).toBeGreaterThan(0);

    console.info(
      `[Stage 4 Benchmark] Mundo composto (${world.terrains.length} terrenos + ${world.floatingIslands.length} ilha em camadas + ${world.transitions.seamPlans.length} transições): ${elapsed.toFixed(1)}ms`
    );

    expect(island).toBe('detached_isle');
    world.dispose();
  });
});
