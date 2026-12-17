import { buildAdaptiveTerrain } from '../adaptive-terrain/AdaptiveTerrainBuilder';
import type { AdaptiveTerrainBuildResult } from '../adaptive-terrain/AdaptiveTerrainTypes';
import { createAdaptiveGroundFamilyPreset } from '../adaptive-terrain/TerrainSurfaceField';
import type {
  BuiltLayeredIslandResult,
  BuiltTransitionsBundle,
  NaturalFlowAxis,
  RegionCompositionNode,
} from '../composition/CompositionTypes';
import {
  buildLayeredIslandMesh,
  createDefaultStrataProfile,
} from '../composition/LayeredIslandMeshBuilder';
import { createCompositionGraph } from '../composition/LocalEntropyWfcDirector';
import { buildAdaptiveTransitionsAndSupports } from '../composition/TransitionAndSupportBuilder';
import type { HalfEdgeTopology } from '../topology/HalfEdgeTopology';
import type { RegionId } from '../topology/HalfEdgeTypes';
import { generateBiologicalSurfaceDetails } from './BiologicalScatterAndPhases';
import type {
  AuthorIntentAnchor,
  BiologicalFeaturePlacement,
  IncrementalRebuildMetrics,
  PreviewEditProposal,
  TemperatureControlConfig,
} from './CoAuthorTypes';
import { proposeReversibleLocalAdaptation } from './ProbabilisticCoAuthorSolver';

function computeRegionBuildSignature(
  topology: HalfEdgeTopology,
  nodes: ReadonlyMap<RegionId, RegionCompositionNode>,
  regionId: RegionId
): string {
  const reg = topology.getRegion(regionId);
  const node = nodes.get(regionId);
  if (!reg || !node) return 'missing';

  const outer = topology
    .getRegionOuterRingXZ(regionId)
    .map((p) => `${p.x.toFixed(4)},${p.z.toFixed(4)}`)
    .join(';');
  const neighborSigs = topology
    .findEdgeNeighbors(regionId)
    .sort()
    .map((nid) => {
      const nReg = topology.getRegion(nid);
      const nNode = nodes.get(nid);
      return `${nid}:${nReg?.elevation.topY.toFixed(3) ?? '0'}:${nNode?.biome ?? 'none'}`;
    })
    .join('|');

  return `${outer}#${reg.elevation.baseY.toFixed(3)}:${reg.elevation.topY.toFixed(
    3
  )}#${node.biome}#${node.undersideMode}#${neighborSigs}`;
}

/**
 * Sessão Incremental do Construtor Adaptativo (Etapa 5):
 *  - Mantém cache de geometrias por região e assinaturas topológicas/materiais;
 *  - Ao editar localmente ou expandir fronteiras, reconstrói **apenas** as regiões sujas
 *    e reutiliza 100% das malhas das regiões calmas não afetadas.
 */
export class IncrementalWorldSession {
  public readonly topology: HalfEdgeTopology;
  public readonly nodes: Map<RegionId, RegionCompositionNode>;
  public readonly flowAxes: NaturalFlowAxis[];
  public readonly anchors: AuthorIntentAnchor[];
  public readonly terrains = new Map<RegionId, AdaptiveTerrainBuildResult>();
  public readonly floatingIslands = new Map<RegionId, BuiltLayeredIslandResult>();
  public transitions: BuiltTransitionsBundle;
  public biologicalFeatures: BiologicalFeaturePlacement[] = [];

  private signatures = new Map<RegionId, string>();
  private seed: number;

  constructor(
    topology: HalfEdgeTopology,
    options?: {
      flowAxes?: NaturalFlowAxis[];
      anchors?: AuthorIntentAnchor[];
      seed?: number;
    }
  ) {
    this.topology = topology;
    this.flowAxes = [...(options?.flowAxes ?? [])];
    this.anchors = [...(options?.anchors ?? [])];
    this.seed = options?.seed ?? 1337;

    const overrides: Record<
      RegionId,
      Partial<Pick<RegionCompositionNode, 'biome' | 'locked'>>
    > = {};
    for (const a of this.anchors) {
      overrides[a.regionId] = {
        ...(a.preferredBiome ? { biome: a.preferredBiome } : {}),
        locked: a.locked,
      };
    }

    this.nodes = createCompositionGraph(this.topology, this.flowAxes, overrides);
    this.transitions = buildAdaptiveTransitionsAndSupports(this.topology, this.nodes);
    this.syncDirtyRegions();
  }

  private buildOneRegionMesh(regionId: RegionId): void {
    const reg = this.topology.getRegion(regionId);
    const node = this.nodes.get(regionId);
    if (!reg || !node || reg.protectedVoid) return;

    this.terrains.get(regionId)?.dispose();
    this.terrains.delete(regionId);
    this.floatingIslands.get(regionId)?.dispose();
    this.floatingIslands.delete(regionId);

    if (node.undersideMode !== 'grounded_flat') {
      this.floatingIslands.set(
        regionId,
        buildLayeredIslandMesh(
          this.topology,
          regionId,
          createDefaultStrataProfile(node.biome, node.undersideMode)
        )
      );
      return;
    }

    const familyId =
      node.biome === 'rock'
        ? 'rocky_highland'
        : node.biome === 'dirt' || node.biome === 'sand'
          ? 'dirt_mound'
          : 'meadow_terrace';

    const preset = createAdaptiveGroundFamilyPreset(familyId, {
      interiorWaveAmplitudeMeters:
        node.biome === 'water' || node.biome === 'road' ? 0 : 0.045,
      openEdgeOverhangMeters: node.biome === 'water' ? 0.04 : 0.22,
    });

    const built = buildAdaptiveTerrain(this.topology, {
      regionId,
      preset,
      seed: reg.seed,
    });
    this.terrains.set(regionId, built);
  }

  /**
   * Pré-visualiza uma edição local (sem mutar a cena 3D ainda), devolvendo diffs + apply/reject.
   */
  public previewEdit(
    seedRegionIds: readonly RegionId[],
    temperatureConfig?: Partial<TemperatureControlConfig>
  ): PreviewEditProposal {
    return proposeReversibleLocalAdaptation(
      this.topology,
      this.nodes,
      seedRegionIds,
      this.anchors,
      {
        flowAxes: this.flowAxes,
        temperatureConfig: { seed: this.seed, ...temperatureConfig },
      }
    );
  }

  /**
   * Aplica alterações (ex.: nova região expandida ou preview aceite) e reconstrói
   * seletivamente apenas as regiões cuja assinatura local mudou.
   */
  public syncDirtyRegions(): IncrementalRebuildMetrics {
    const t0 = performance.now();

    // Garante nós para regiões recém-criadas na topologia
    const existingIds = new Set(
      this.topology
        .getAllRegions()
        .filter((r) => !r.protectedVoid)
        .map((r) => r.id)
    );

    // Regiões removidas
    for (const oldId of Array.from(this.signatures.keys())) {
      if (!existingIds.has(oldId)) {
        this.terrains.get(oldId)?.dispose();
        this.terrains.delete(oldId);
        this.floatingIslands.get(oldId)?.dispose();
        this.floatingIslands.delete(oldId);
        this.nodes.delete(oldId);
        this.signatures.delete(oldId);
      }
    }

    // Regiões novas recebem nó de composição
    const missingRegs = Array.from(existingIds).filter((id) => !this.nodes.has(id));
    if (missingRegs.length > 0) {
      const freshGraph = createCompositionGraph(this.topology, this.flowAxes);
      for (const id of missingRegs) {
        const fn = freshGraph.get(id);
        if (fn) this.nodes.set(id, fn);
      }
    }

    const dirtyRegionIds: RegionId[] = [];
    let reusedCount = 0;

    for (const rid of existingIds) {
      const newSig = computeRegionBuildSignature(this.topology, this.nodes, rid);
      const oldSig = this.signatures.get(rid);
      if (newSig !== oldSig) {
        dirtyRegionIds.push(rid);
        this.buildOneRegionMesh(rid);
        this.signatures.set(rid, newSig);
      } else {
        reusedCount++;
      }
    }

    if (dirtyRegionIds.length > 0) {
      this.transitions.dispose();
      this.transitions = buildAdaptiveTransitionsAndSupports(this.topology, this.nodes);
      this.biologicalFeatures = generateBiologicalSurfaceDetails(
        this.topology,
        this.terrains,
        this.nodes,
        this.flowAxes,
        { seed: this.seed }
      );
    }

    return {
      dirtyRegionIds,
      rebuiltCount: dirtyRegionIds.length,
      reusedCount,
      elapsedMs: performance.now() - t0,
      flowAxes: this.flowAxes,
    };
  }

  public dispose(): void {
    this.terrains.forEach((t) => t.dispose());
    this.terrains.clear();
    this.floatingIslands.forEach((f) => f.dispose());
    this.floatingIslands.clear();
    this.transitions.dispose();
    this.signatures.clear();
  }
}
