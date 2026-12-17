import { describe, expect, it } from 'vitest';
import {
  HalfEdgeTopology,
  IncrementalWorldSession,
  computeAuthorHopDistances,
  createCompositionGraph,
  evaluateRegionBiomeDistribution,
  executeCausal4PhaseWorldBuild,
  expandGridFromBoundaryEdge,
  generateAdaptiveCenterToPeripheryGrid,
  proposeReversibleLocalAdaptation,
  type AuthorIntentAnchor,
  type NaturalFlowAxis,
} from '../index';

describe('Etapa 5 — Probabilidade Co-Autoral, Ordem Causal em 4 Fases e Reconstrução Incremental', () => {
  it('S5.1 e S5.2 — Temperatura baixa junto ao autor vs criativa na fronteira + penalidade anti-repetição', () => {
    const topo = new HalfEdgeTopology();
    const { cells } = generateAdaptiveCenterToPeripheryGrid(topo, {
      cols: 6,
      rows: 3,
      baseCellSizeMeters: 2.5,
      peripheralIrregularity: 0.4,
      relaxIterations: 2,
      seed: 12,
    });

    const authorId = cells.find((c) => c.gridX === 0 && c.gridZ === 1)!.regionId;
    const nearAuthorId = cells.find((c) => c.gridX === 1 && c.gridZ === 1)!.regionId;
    const frontierId = cells.find((c) => c.gridX === 5 && c.gridZ === 1)!.regionId;

    const nodes = createCompositionGraph(topo, [], {
      [authorId]: { biome: 'road', locked: true },
    });

    const anchors: AuthorIntentAnchor[] = [
      { regionId: authorId, trustWeight: 1.0, preferredBiome: 'road', locked: true },
    ];
    const hops = computeAuthorHopDistances(topo, anchors);

    const nearReport = evaluateRegionBiomeDistribution(topo, nodes, nearAuthorId, hops);
    const frontierReport = evaluateRegionBiomeDistribution(topo, nodes, frontierId, hops);

    expect(nearReport.temperature).toBeLessThan(frontierReport.temperature);
    expect(nearReport.shannonEntropyBits).toBeLessThan(frontierReport.shannonEntropyBits);

    // Penalidade anti-repetição reduz probabilidade de 'grass' quando rodeado por 4 vizinhos iguais
    const centerId = cells.find((c) => c.gridX === 3 && c.gridZ === 1)!.regionId;
    const noPenalty = evaluateRegionBiomeDistribution(topo, nodes, centerId, hops, [], {
      authorNearTemperature: 0.18,
      frontierTemperature: 0.85,
      authorFalloffHops: 2,
      antiRepetitionPenalty: 0,
      seed: 12,
    });
    const withPenalty = evaluateRegionBiomeDistribution(topo, nodes, centerId, hops, [], {
      authorNearTemperature: 0.18,
      frontierTemperature: 0.85,
      authorFalloffHops: 2,
      antiRepetitionPenalty: 2.2,
      seed: 12,
    });

    const grassNoPen = noPenalty.candidates.find((c) => c.biome === 'grass')!;
    const grassWithPen = withPenalty.candidates.find((c) => c.biome === 'grass')!;
    expect(grassWithPen.repetitionPenaltyApplied).toBeGreaterThan(0);
    expect(grassWithPen.probability).toBeLessThan(grassNoPen.probability);
  });

  it('S5.3 — Regras Nível 1 invioláveis no canal do rio e Ghost Preview reversível (apply / reject)', () => {
    const topo = new HalfEdgeTopology();
    const { cells } = generateAdaptiveCenterToPeripheryGrid(topo, {
      cols: 6,
      rows: 3,
      baseCellSizeMeters: 2.4,
      peripheralIrregularity: 0.35,
      seed: 88,
    });

    const river: NaturalFlowAxis = {
      id: 'rio_central',
      kind: 'river',
      pointsXZ: [
        { x: -8, z: 0 },
        { x: 8, z: 0 },
      ],
      widthMeters: 2.2,
      bankTransitionWidthMeters: 2.2,
    };

    const seedCell = cells.find((c) => c.gridX === 1 && c.gridZ === 1)!.regionId;
    const lockedCell = cells.find((c) => c.gridX === 2 && c.gridZ === 1)!.regionId;
    const nodes = createCompositionGraph(topo, [river], {
      [lockedCell]: { biome: 'rock', locked: true },
    });

    // Regra Nível 1 rígida: leito de rio bloqueia relva (`hardAllowed = false`)
    const hops = computeAuthorHopDistances(topo, []);
    const riverDist = evaluateRegionBiomeDistribution(topo, nodes, seedCell, hops, [river]);
    const grassOpt = riverDist.candidates.find((c) => c.biome === 'grass')!;
    expect(grassOpt.hardAllowed).toBe(false);
    expect(grassOpt.blockedReason).toBeDefined();

    // Perturba região e força proposta preview SEM mutar o estado vivo
    const adjCell = cells.find((c) => c.gridX === 1 && c.gridZ === 0)!.regionId;
    nodes.get(seedCell)!.biome = 'water';
    const beforeBiome = nodes.get(adjCell)!.biome;

    const previewReject = proposeReversibleLocalAdaptation(topo, nodes, [seedCell], [], {
      flowAxes: [river],
      maxRadiusHops: 2,
    });
    expect(previewReject.diffs.length).toBeGreaterThan(0);
    // Antes de apply(), grafo vivo está 100% intacto
    expect(nodes.get(adjCell)!.biome).toBe(beforeBiome);
    previewReject.reject();
    expect(nodes.get(adjCell)!.biome).toBe(beforeBiome);
    expect(nodes.get(lockedCell)!.biome).toBe('rock');

    // Novo preview com apply() comita alterações preservando locked
    const previewApply = proposeReversibleLocalAdaptation(topo, nodes, [seedCell], [], {
      flowAxes: [river],
      maxRadiusHops: 2,
    });
    previewApply.apply();
    expect(nodes.get(lockedCell)!.biome).toBe('rock');
    expect(previewApply.calmUntouchedCount).toBeGreaterThan(0);
  });

  it('S5.4 — Pipeline causal em 4 fases ("receita do bolo/casa") e inibição lateral Blue Noise na vegetação', () => {
    const topo = new HalfEdgeTopology();
    const { cells } = generateAdaptiveCenterToPeripheryGrid(topo, {
      cols: 5,
      rows: 4,
      baseCellSizeMeters: 2.8,
      peripheralIrregularity: 0.65,
      seed: 31,
    });

    // Adiciona ponte rodoviária elevada na camada 1 sobre o centro do vale -> deve criar pilares na Fase 2
    const bridgeId = topo.createRegion({
      id: 'elevated_bridge_deck',
      layer: 1,
      semanticFamily: 'road_deck',
      outerRing: [
        { x: -1.4, z: -1.4 },
        { x: -1.4, z: 1.4 },
        { x: 1.4, z: 1.4 },
        { x: 1.4, z: -1.4 },
      ],
      elevation: { baseY: 3.8, topY: 4.2 },
    }).value!.id;

    const river: NaturalFlowAxis = {
      id: 'ribeira',
      kind: 'river',
      pointsXZ: [
        { x: -8, z: 3.2 },
        { x: 8, z: 3.4 },
      ],
      widthMeters: 2.2,
      bankTransitionWidthMeters: 2.0,
    };

    const grassAnchor = cells.find((c) => c.gridX === 0 && c.gridZ === 0)!.regionId;
    const out = executeCausal4PhaseWorldBuild(
      topo,
      [
        { regionId: bridgeId, trustWeight: 1.0, preferredBiome: 'road', locked: true },
        { regionId: grassAnchor, trustWeight: 1.0, preferredBiome: 'grass', locked: true },
      ],
      [river]
    );

    expect(out.report.phaseOrder).toEqual([
      'phase1_foundation_axes',
      'phase2_infrastructure_supports',
      'phase3_envelope_transitions',
      'phase4_biological_surface',
    ]);
    expect(out.report.phase2PillarsCount).toBeGreaterThanOrEqual(1);
    expect(out.report.phase4BiologicalCount).toBeGreaterThanOrEqual(4);

    // Zero vegetação em água/estrada + espaçamento mínimo Blue Noise + aderência exata à malha lógica
    for (const bio of out.biologicalFeatures) {
      const nBiome = out.nodes.get(bio.regionId)!.biome;
      expect(['water', 'road', 'wood']).not.toContain(nBiome);

      const terrain = out.terrains.get(bio.regionId)!;
      const s = terrain.sampleSurfaceAtXZ(bio.position.x, bio.position.z)!;
      expect(s).not.toBeNull();
      expect(s.insideLogical).toBe(true);
      expect(s.normal.y).toBeGreaterThanOrEqual(0.87);
      expect(Math.abs(bio.position.y - s.heightMeters)).toBeLessThan(1e-5);

      if (bio.kind === 'tree_mature') {
        expect(bio.distanceToNearestSameMeters).toBeGreaterThanOrEqual(2.05);
      } else if (bio.kind === 'grass_cluster') {
        expect(bio.distanceToNearestSameMeters).toBeGreaterThanOrEqual(0.6);
      }
    }

    out.dispose();
  });

  it('S5.5 — Sessão Incremental reconstrói apenas vizinhança suja e reutiliza referências das regiões calmas', () => {
    const topo = new HalfEdgeTopology();
    const { cells, peripheralRegionIds } = generateAdaptiveCenterToPeripheryGrid(topo, {
      cols: 6,
      rows: 6,
      baseCellSizeMeters: 2.5,
      peripheralIrregularity: 0.55,
      seed: 19,
    });

    const session = new IncrementalWorldSession(topo, { seed: 19 });
    expect(session.terrains.size).toBe(cells.length);

    // Guarda referências vivas de regiões longe da edição
    const editCell = cells.find((c) => c.gridX === 0 && c.gridZ === 0)!.regionId;
    const farCell = cells.find((c) => c.gridX === 5 && c.gridZ === 5)!.regionId;
    const farTerrainBefore = session.terrains.get(farCell)!;
    expect(farTerrainBefore).toBeDefined();

    // Edita apenas (0,0) -> (0,0) e vizinhos imediatos mudam; (5,5) permanece intacto!
    session.nodes.get(editCell)!.biome = 'water';
    const preview = session.previewEdit([editCell]);
    preview.apply();

    const m1 = session.syncDirtyRegions();
    expect(m1.rebuiltCount).toBeLessThanOrEqual(12);
    expect(m1.reusedCount).toBeGreaterThanOrEqual(24);
    expect(m1.dirtyRegionIds).not.toContain(farCell);
    // Identidade estrita de referência prova que BufferGeometry calma NÃO foi reconstruída
    expect(session.terrains.get(farCell)).toBe(farTerrainBefore);

    // Expande uma nova região na borda (0,5) -> reconstrói só a nova + vizinho de costura
    const expandHost = peripheralRegionIds[0];
    const openEdge = topo
      .getRegionOuterEdges(expandHost)
      .find((e) => e.twinEdgeId === null)!;
    const exp = expandGridFromBoundaryEdge(topo, openEdge.id, {
      newRegionId: 'inc_frontier_new',
      depthMeters: 2.2,
    });
    expect(exp.ok).toBe(true);

    const m2 = session.syncDirtyRegions();
    expect(m2.dirtyRegionIds).toContain('inc_frontier_new');
    expect(m2.rebuiltCount).toBeLessThanOrEqual(4);
    expect(m2.reusedCount).toBeGreaterThanOrEqual(32);

    session.dispose();
  });
});
