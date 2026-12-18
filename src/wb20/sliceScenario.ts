/**
 * VERTICAL SLICE — cenário jogável determinístico (rota §3).
 *
 * Constrói com o WorldKernel REAL (nada ilustrativo):
 *   · plataforma IRREGULAR principal (gerada, seed7)
 *   · secundária gerada (seed42) a gap1 → LIGAÇÃO NATURAL (auto,4.5)
 *   · passagem entre duas secundárias quad com VAZIO PROTEGIDO no meio
 *     (requested em ambos → a proteção/sensor de espaço mantém a abertura)
 *   · ELEVAÇÃO (degraus1.55→2.10→2.65) e DESCIDA (pad a0.5)
 *   · ESTRUTURA SUSPENSA (laje flutuante base2.4 top2.9, camada1, por
 *     cima do pad — livre para passar por baixo)
 *
 * Devolve o checklist das9 capacidades do roteiro (avaliado de verdade,
 * com detalhe) + os sólidos para a física + o resultado do percurso do
 * personagem (spawn → ponte → secundária).
 */
import { WorldKernel } from './WorldKernel';
import { generateOutline, type ShapeParams } from './shapeGenerator';
import { nearestBetweenRings } from './connection';
import { assembleSideWalls } from './regionAssembly';
import {
  DEFAULT_PARAMS,
  initialCharState,
  stepPhysics,
  type CharState,
  type SliceSolid,
} from './slicePhysics';
import type { RegionSpec, Vec2XZ } from './contracts';
import type { RegionId } from '../level-builder/topology/HalfEdgeTypes';

export interface SliceCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface SliceScenario {
  kernel: WorldKernel;
  spawn: { x: number; y: number; z: number };
  ids: {
    main: RegionId;
    s1: RegionId;
    bridge: RegionId | null;
    s2: RegionId;
    voidId: RegionId;
    s3: RegionId;
    stairs: RegionId[];
    pad: RegionId;
    suspended: RegionId;
  };
  solids: SliceSolid[];
  checks: SliceCheck[];
  allOk: boolean;
}

const GEN_MAIN: ShapeParams = {
  radiusMin: 6, radiusMax: 9, vertexCountMin: 6, vertexCountMax: 9,
  radiusJitter: 0.55, angleJitter: 0.3, concavity: 0.45, asymmetry: 0.6,
  minEdgeMeters: 1.2, minAngleRad: 0.3, maxAttempts: 60,
};
const GEN_SECONDARY: ShapeParams = {
  radiusMin: 3, radiusMax: 5, vertexCountMin: 5, vertexCountMax: 8,
  radiusJitter: 0.6, angleJitter: 0.35, concavity: 0.5, asymmetry: 0.65,
  minEdgeMeters: 0.8, minAngleRad: 0.3, maxAttempts: 60,
};

const QUAD = (x0: number, z0: number, x1: number, z1: number): Vec2XZ[] => [
  { x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 },
];

function centroid(ring: Vec2XZ[]): { x: number; z: number } {
  let x = 0, z = 0;
  for (const p of ring) { x += p.x; z += p.z; }
  return { x: x / ring.length, z: z / ring.length };
}

function alignToGap(target: Vec2XZ[], moving: Vec2XZ[], gap: number): Vec2XZ[] {
  let ring = moving;
  for (let i = 0; i < 12; i++) {
    const near = nearestBetweenRings(target, ring);
    if (Math.abs(near.dist - gap) < 0.01) break;
    const dx = (near.pA.x - near.pB.x) / near.dist;
    const dz = (near.pA.z - near.pB.z) / near.dist;
    const move = near.dist - gap;
    ring = ring.map((p) => ({ x: p.x + dx * move, z: p.z + dz * move }));
  }
  return ring;
}

function idOf(report: { ok: boolean; affected: RegionId[] }): RegionId {
  if (!report.ok || report.affected.length === 0) {
    throw new Error(`criação de região falhou: ${JSON.stringify(report)}`);
  }
  return report.affected[0];
}

/** Sólidos da física: apenas ocupações SÓLIDAS (vazios = buraco). */
export function solidsFromKernel(k: WorldKernel): SliceSolid[] {
  const out: SliceSolid[] = [];
  for (const r of k.topology.getAllRegions()) {
    const logical = k.getLogical(r.id);
    if (!logical || logical.occupancy.kind !== 'solid') continue;
    const collision = k.getCollision(r.id);
    out.push({
      regionId: r.id,
      outer: k.topology.getRegionOuterRingXZ(r.id),
      holes: k.topology.getRegionHolesRingsXZ(r.id),
      baseY: r.elevation.baseY,
      topY: r.elevation.topY,
      walkable: collision?.walkableTop ?? true,
    });
  }
  return out;
}

export interface TraverseResult {
  ok: boolean;
  detail: string;
  end: CharState;
}

/**
 * Percurso do personagem: anda em direção a cada WAYPOINT; se ficar
 * encalhado (parede/aresta) e estiver no chão, SALTA. Determinístico.
 */
export function simulateTraverse(
  solids: readonly SliceSolid[],
  spawn: { x: number; y: number; z: number },
  waypoints: Array<{ x: number; z: number }>,
  tickLimitPerWaypoint = 900,
): TraverseResult {
  let state: CharState = initialCharState(solids, spawn);
  const dt = 1 / 60;
  let reached = 0;
  let stuckJump = 0;

  for (const wp of waypoints) {
    let ticks = 0;
    let last = { x: state.x, z: state.z };
    let lastMoveTick = 0;
    while (ticks < tickLimitPerWaypoint) {
      const dx = wp.x - state.x;
      const dz = wp.z - state.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.4) { reached++; break; }

      const moved = Math.hypot(state.x - last.x, state.z - last.z);
      const stuck = state.grounded && moved < 0.004 && ticks - lastMoveTick > 4;
      const jump = stuck;
      if (stuck) stuckJump++;

      state = stepPhysics(
        solids,
        state,
        { mx: dx / dist, mz: dz / dist, jump },
        dt,
        DEFAULT_PARAMS,
      );
      if (moved >= 0.004) lastMoveTick = ticks;
      last = { x: state.x, z: state.z };
      ticks++;
    }
  }

  const ok = reached === waypoints.length && state.respawns === 0;
  return {
    ok,
    detail: `${reached}/${waypoints.length} pontos alcançados · ${state.traveled.toFixed(1)} m percorridos · respawns=${state.respawns} · saltos-de-emergência=${stuckJump}`,
    end: state,
  };
}

/** Constrói o cenário completo e avalia o checklist do roteiro. */
export function buildSliceScenario(): SliceScenario {
  const k = new WorldKernel({ seed: 47 });

  /*1 · plataforma irregular principal (gerada) */
  const gMain = generateOutline(7, GEN_MAIN);
  if (!gMain.ok) throw new Error(`geração do principal: ${gMain.reason}`);
  const mainRing = gMain.ring;
  const mainC = centroid(mainRing);
  const mainReport = k.createRegion({
    ring: mainRing,
    material: 'grass',
    topY: 1,
    connectionIntent: 'requested',
  });
  const mainId = idOf(mainReport);

  /*2 · secundária gerada a gap1 → LIGAÇÃO NATURAL (auto4.5) */
  const gS1 = generateOutline(42, GEN_SECONDARY);
  if (!gS1.ok) throw new Error(`geração da secundária: ${gS1.reason}`);
  let ringS1 = gS1.ring.map((p) => ({ x: p.x + mainC.x, z: p.z + mainC.z - 34 }));
  ringS1 = alignToGap(mainRing, ringS1, 1);
  const s1Report = k.createRegion({
    ring: ringS1,
    material: 'dirt',
    topY: 1,
    connectionIntent: 'requested',
  });
  const s1Id = idOf(s1Report);
  const bridgeId =
    s1Report.adaptation?.executedPairs[0]?.bridgeIds[0] ?? null;

  /*3 · segunda secundária (quad) — lado da passagem */
  const s2Id = idOf(
    k.createRegion({
      ring: QUAD(-6, -22, -2, -19),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    }),
  );

  /*4 · VAZIO PROTEGIDO no meio da passagem (decisão do designer) */
  const voidId = idOf(
    k.createRegion({
      ring: QUAD(-1.75, -21.75, -0.25, -19.25),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
      connectionIntent: 'requested',
    }),
  );

  /*5 · terceira secundária — adaptação tenta e é REPELIDA pelo vazio */
  const s3Report = k.createRegion({
    ring: QUAD(0, -22, 4, -19),
    material: 'sand',
    topY: 1,
    connectionIntent: 'requested',
  });
  const s3Id = idOf(s3Report);

  /*6 · ELEVAÇÃO: degraus (intenção default → sem pontas automáticas) */
  const mainMaxX = Math.max(...mainRing.map((p) => p.x));
  const x0 = mainMaxX + 0.6; // gap0.6 → saltar para começar a subida
  const stairSpec = (
    xa: number, xb: number, topY: number, material: 'dirt' | 'sand' | 'stone',
  ): RegionSpec => ({
    ring: QUAD(xa, -1.5, xb, 1.5),
    material,
    topY,
  });
  const stairIds: RegionId[] = [];
  stairIds.push(idOf(k.createRegion(stairSpec(x0, x0 + 3, 1.55, 'dirt'))));
  stairIds.push(idOf(k.createRegion(stairSpec(x0 + 3, x0 + 6, 2.1, 'sand'))));
  stairIds.push(idOf(k.createRegion(stairSpec(x0 + 6, x0 + 9, 2.65, 'stone'))));

  /*7 · DESCIDA: pad baixo abastecido ao pé do último degrau */
  const padId = idOf(
    k.createRegion({
      ring: QUAD(x0 + 9, -1.5, x0 + 13, 1.5),
      material: 'grass',
      topY: 0.5,
    }),
  );

  /*8 · ESTRUTURA SUSPENSA: laje por cima do pad, camada1 (sobrevoa) */
  const suspendedId = idOf(
    k.createRegion({
      ring: QUAD(x0 + 9, -1.5, x0 + 13, 1.5),
      material: 'stone',
      layer: 1,
      baseY: 2.4,
      topY: 2.9,
    }),
  );

  /* ── checklist das9 capacidades (avaliado de verdade) ── */
  const solids = solidsFromKernel(k);
  const topo = k.validateTopology();
  const plans = k.topology
    .getAllRegions()
    .map((r) => k.planPlatform(r.id))
    .filter((p): p is import('./contracts').PlatformPlan => !('ok' in p));
  const asm = plans.length > 0 ? assembleSideWalls(plans) : null;
  const wallsFinite = !!asm && asm.positions.every((v) => Number.isFinite(v));

  const structMain = k.structureOf(mainId);
  const s2Neighbors = k.topology.findEdgeNeighbors(s2Id);
  const voidRegion = k.topology.getRegion(voidId);
  const keptRules = [
    ...(s1Report.adaptation?.keptSeparate ?? []),
    ...(s3Report.adaptation?.keptSeparate ?? []),
  ];
  const passageBlocked =
    !s2Neighbors.includes(s3Id) &&
    keptRules.some(
      (e) =>
        (e.aId === s2Id && e.bId === s3Id) || (e.aId === s3Id && e.bId === s2Id),
    );

  /* edição real (roundtrip de material) mantém o mundo válido */
  const editA = k.assignMaterial(mainId, 'sand');
  const afterEdit = k.validateTopology().valid;
  const editB = k.assignMaterial(mainId, 'grass');
  const editOk = editA.ok && editB.ok && afterEdit;

  /* percurso: spawn → ponte → secundária */
  const spawn = { x: mainC.x, y: 1.2, z: mainC.z };
  const waypoints: Array<{ x: number; z: number }> = [];
  if (bridgeId) {
    const br = k.topology.getRegion(bridgeId);
    if (br) waypoints.push(centroid(k.topology.getRegionOuterRingXZ(bridgeId)));
  }
  const s1Ring = k.topology.getRegionOuterRingXZ(s1Id);
  waypoints.push(centroid(s1Ring));
  const traverse = simulateTraverse(solids, spawn, waypoints);

  const tops = k.topology.getAllRegions().map((r) => r.elevation.topY);
  const minTop = Math.min(...tops);
  const maxTop = Math.max(...tops);
  const suspendedReg = k.topology.getRegion(suspendedId);

  const checks: SliceCheck[] = [
    {
      id: 'construcao',
      label: 'Construção — peças com diferentes dimensões e formatos',
      ok: k.topology.getAllRegions().length >= 8 && maxTop - minTop >= 2,
      detail: `${k.topology.getAllRegions().length} regiões · alturas ${minTop}→${maxTop} m · geradas + quads + laje`,
    },
    {
      id: 'geracao',
      label: 'Geração — contornos novos sem coordenadas manuais',
      ok: gMain.ok && gS1.ok && gMain.vertexCount >= 6 && gS1.vertexCount >= 5,
      detail: `principal seed7=${gMain.vertexCount} v · secundária seed42=${gS1.vertexCount} v (ambas irreulares, não desenhadas)`,
    },
    {
      id: 'conexao',
      label: 'Conexão — aproximar peças compatíveis e ligar coerentemente',
      ok: !!bridgeId && structMain.regionIds.includes(s1Id) && structMain.valid,
      detail: bridgeId
        ? `ponte ${bridgeId} · estrutura principal=${structMain.regionIds.length} membros · válida=${structMain.valid}`
        : 'SEM PONTE — ligação automática não executou',
    },
    {
      id: 'independencia',
      label: 'Independência — passagem mantida vazia por decisão do designer',
      ok:
        voidRegion?.protectedVoid === true &&
        !s2Neighbors.includes(s3Id) &&
        passageBlocked,
      detail: `vazio ${voidId} protectedVoid=${voidRegion?.protectedVoid} · s2↔s3 ligadas=${s2Neighbors.includes(s3Id)} · repulsão registada=${passageBlocked}`,
    },
    {
      id: 'adaptacao',
      label: 'Adaptação — reconstrução automática só das dependências',
      ok:
        (s1Report.adaptation?.executedPairs.length ?? 0) >= 1 &&
        (s3Report.adaptation?.keptSeparate.length ?? 0) >= 1,
      detail: `criação da s1 executou=${s1Report.adaptation?.executedPairs.length ?? 0} · criação da s3 manteve separados=${s3Report.adaptation?.keptSeparate.length ?? 0} (regras: ${keptRules.map((e) => e.rule).join(',') || '—'})`,
    },
    {
      id: 'topologia',
      label: 'Topologia — regiões, limites, vazios e adjacências válidos',
      ok: topo.valid,
      detail: `valid=${topo.valid} · regiões=${topo.regionCount} · issues=${topo.issues.length}`,
    },
    {
      id: 'geometria',
      label: 'Geometria — malhas sem buracos, duplicadas ou interseções',
      // O VAZIO PROTEGIDO não tem plano de chão por design (não-material):
      // conta apenas as regiões sólidas — é contra elas que a malha tem de estar completa.
      ok:
        plans.length === k.topology.getAllRegions().filter((r) => !r.protectedVoid).length &&
        wallsFinite,
      detail: `planos=${plans.length}/${k.topology.getAllRegions().filter((r) => !r.protectedVoid).length} sólidos (vazio protegido sem plano = por design) · paredes finitas=${wallsFinite} · triângulos=${asm ? asm.indices.length / 3 : 0}`,
    },
    {
      id: 'edicao',
      label: 'Edição — alterar e o mundo continua válido (reteste)',
      ok: editOk,
      detail: `assignMaterial ida+volta=${editOk} · topologia após edição=${afterEdit}`,
    },
    {
      id: 'jogabilidade',
      label: 'Jogabilidade — personagem percorre, aterrissa e não cai',
      ok: traverse.ok,
      detail: traverse.detail,
    },
  ];

  return {
    kernel: k,
    spawn,
    ids: {
      main: mainId,
      s1: s1Id,
      bridge: bridgeId,
      s2: s2Id,
      voidId,
      s3: s3Id,
      stairs: stairIds,
      pad: padId,
      suspended: suspendedId,
    },
    solids,
    checks,
    allOk: checks.every((c) => c.ok),
  };
}
