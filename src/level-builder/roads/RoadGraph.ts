// RoadGraph — grafo topológico puro de uma rede de estradas/caminhos.
//
// MISSÃO "RECONSTRUIR O SISTEMA DE ESTRADAS INTELIGENTES":
//   * Separa CONEXÃO (vizinhança topológica) de ORIENTAÇÃO (rotação geométrica).
//   * buildRoadGraph()     → classifica cada peça pela topologia real (0/1/2/2/3/4 direções).
//   * resolveRoadConfig()  → devolve a peça + rotação canónica que representa essas ligações.
//   * planRoadAdaptation() → plano DETERMINISTA e PURO (não muta nada) para o motor aplicar.
//
// Convenções (herdadas do nível): Direction6 '±z'/'±x'; rotações QuarterTurn
// (0/90/180/270) aplicadas com rotateDirection6 (mesma convenção do motor) —
// logo o plano é válido para qualquer família com a mesma semântica de rotação.
//
// Ligação entre duas peças = face partilhada COMPLETA (contagem de células) E
// ambos os lados têm conector da família (perfil road_3_2m / dirt_path_05).
// Contactos parciais (2×2 desalinhados) NÃO contam — igual ao critério de
// validação "face completa" do Grid3D.

import type { Direction6, GridOffset, QuarterTurn } from '../schema/TileConnector';
import { getOccupiedWorldCells, rotateDirection6 } from '../core/Grid3D';
import { areConnectorsCompatible } from '../core/TileCompatibility';
import type { TileRegistry } from '../core/TileRegistry';

export type RoadKind = 'isolated' | 'end' | 'straight' | 'curve' | 't' | 'cross';
export type RoadFamilyId = 'road_3_2m' | 'dirt_path';

export interface RoadFamily {
  id: RoadFamilyId;
  /** Perfil dos conectores que contam como "ligação de rede" (filtra lados de grama). */
  profile: string;
  /** Todas as peças geridas pela família. */
  tileIds: string[];
  /** Peça-alvo por classificação (isolated = ausente → preserva a peça atual). */
  kindTile: Partial<Record<RoadKind, string>>;
  /** Peças-ponte: preservadas pela adaptação (só rotação corrigida, nunca trocadas). */
  bridgeTiles: string[];
  /** Direções canónicas da peça ao rotação 0 (comparação por conjunto). */
  canonical: Partial<Record<Exclude<RoadKind, 'isolated'>, Direction6[]>>;
}

export const ROAD_FAMILIES: RoadFamily[] = [
  {
    id: 'road_3_2m',
    profile: 'road_3_2m',
    tileIds: [
      'road_straight_2x1x2',
      'road_curve_90_2x1x2',
      'road_t_junction_2x1x2',
      'road_cross_2x1x2',
      'road_bridge_2x1x1',
    ],
    kindTile: {
      end: 'road_straight_2x1x2',
      straight: 'road_straight_2x1x2',
      curve: 'road_curve_90_2x1x2',
      t: 'road_t_junction_2x1x2',
      cross: 'road_cross_2x1x2',
    },
    bridgeTiles: ['road_bridge_2x1x1'],
    canonical: {
      straight: ['+z', '-z'],
      curve: ['-z', '+x'],
      t: ['-z', '+z', '+x'],
      cross: ['+z', '-z', '+x', '-x'],
    },
  },
  {
    id: 'dirt_path',
    profile: 'dirt_path_05',
    tileIds: [
      'dirt_path_1x1',
      'dirt_path_curve_1x1',
      'dirt_path_t_1x1',
      'dirt_path_cross_1x1',
      'dirt_path_bridge_1x1',
    ],
    kindTile: {
      end: 'dirt_path_1x1',
      straight: 'dirt_path_1x1',
      curve: 'dirt_path_curve_1x1',
      t: 'dirt_path_t_1x1',
      cross: 'dirt_path_cross_1x1',
    },
    bridgeTiles: ['dirt_path_bridge_1x1'],
    canonical: {
      straight: ['+z', '-z'],
      curve: ['-z', '+x'],
      t: ['-z', '+z', '+x'],
      cross: ['+z', '-z', '+x', '-x'],
    },
  },
];

const FAMILY_BY_TILE = new Map<string, RoadFamily>();
for (const fam of ROAD_FAMILIES) for (const id of fam.tileIds) FAMILY_BY_TILE.set(id, fam);

/** A peça pertence a uma rede gerida (estrada ou caminho)? */
export function isRoadManaged(tileId: string): boolean {
  return FAMILY_BY_TILE.has(tileId);
}

/** Peça-ponte (tabuleiro sobre o vazio) — preservada pela adaptação. */
export function isBridgeTile(tileId: string): boolean {
  return FAMILY_BY_TILE.get(tileId)?.bridgeTiles.includes(tileId) ?? false;
}

export function getRoadFamily(tileId: string): RoadFamily | null {
  return FAMILY_BY_TILE.get(tileId) ?? null;
}

// ---------------------------------------------------------------------------
// Classificação topológica (0, 1, 2 opostas, 2 adjacentes, 3, 4 direções)
// ---------------------------------------------------------------------------

const OPPOSITE: Record<string, Direction6> = {
  '+z': '-z',
  '-z': '+z',
  '+x': '-x',
  '-x': '+x',
};

export function classifyRoadConnections(dirs: ReadonlySet<Direction6>): RoadKind {
  const n = dirs.size;
  if (n === 0) return 'isolated';
  if (n === 1) return 'end';
  if (n === 4) return 'cross';
  if (n === 3) return 't';
  const [a, b] = [...dirs];
  if (OPPOSITE[a] === b) return 'straight';
  return 'curve';
}

// ---------------------------------------------------------------------------
// Grafo
// ---------------------------------------------------------------------------

/** Mínima descrição de uma peça para o plano (o motor passa as instâncias reais). */
export interface RoadInstanceLike {
  instanceId: string;
  tileId: string;
  anchorCell: GridOffset;
  rotation: QuarterTurn;
}

export interface RoadNode {
  instanceId: string;
  tileId: string;
  family: RoadFamily;
  anchor: GridOffset;
  rotation: QuarterTurn;
  /** Direções (XZ) com ligação confirmada a vizinhos da mesma família. */
  dirs: Set<Direction6>;
  kind: RoadKind;
}

const CELL_KEY = (c: GridOffset): string => `${c.x},${c.y},${c.z}`;
const DIR_VEC: Record<string, GridOffset> = {
  '+z': { x: 0, y: 0, z: 1 },
  '-z': { x: 0, y: 0, z: -1 },
  '+x': { x: 1, y: 0, z: 0 },
  '-x': { x: -1, y: 0, z: 0 },
};
const ALL4: Direction6[] = ['+z', '-z', '+x', '-x'];

/** Todos os conectores da peça já rotacionados (a face julga-se pela compatibilidade). */
function faceConnectors(
  tileId: string,
  rotation: QuarterTurn,
  registry: TileRegistry,
): { direction: Direction6; connector: import('../schema/TileConnector').TileConnector }[] {
  const view = registry.getRotatedView(tileId, rotation);
  if (!view) return [];
  return view.connectors.map((connector) => ({ direction: connector.direction, connector }));
}

function footprintOf(inst: RoadInstanceLike, registry: TileRegistry): { x: number; y: number; z: number } {
  return registry.get(inst.tileId)?.footprint ?? { x: 1, y: 1, z: 1 };
}

/** Células de `cells` cujo passo na direção `vec` sai do próprio conjunto = face nessa direção. */
function faceCells(cells: Set<string>, vec: GridOffset): string[] {
  const out: string[] = [];
  for (const key of cells) {
    const [x, y, z] = key.split(',').map(Number);
    const stepKey = `${x + vec.x},${y},${z + vec.z}`;
    if (!cells.has(stepKey)) out.push(key);
  }
  return out;
}

/**
 * Constrói o grafo da rede: cada nó é uma instância gerida; uma aresta existe
 * quando as duas peças partilham uma FACE COMPLETA na mesma camada, ambas com
 * conector da família nessa face. Puro: não muta `instances`.
 */
function buildRoadGraphInternal(
  instances: readonly RoadInstanceLike[],
  registry: TileRegistry,
): { nodes: RoadNode[]; edges: Array<[string, string]> } {
  const managed = instances.filter((i) => FAMILY_BY_TILE.has(i.tileId));
  const cellsOf = new Map<string, Set<string>>();
  const connsOf = new Map<string, { direction: Direction6; connector: import('../schema/TileConnector').TileConnector }[]>();

  for (const inst of managed) {
    const cells = getOccupiedWorldCells(inst.anchorCell, footprintOf(inst, registry), inst.rotation);
    cellsOf.set(inst.instanceId, new Set(cells.map(CELL_KEY)));
    connsOf.set(inst.instanceId, faceConnectors(inst.tileId, inst.rotation, registry));
  }

  const links = new Map<string, Set<Direction6>>();
  for (const inst of managed) links.set(inst.instanceId, new Set());
  const edges: Array<[string, string]> = [];

  for (let i = 0; i < managed.length; i++) {
    for (let j = i + 1; j < managed.length; j++) {
      const a = managed[i];
      const b = managed[j];
      if (a.anchorCell.y !== b.anchorCell.y) continue;
      if (FAMILY_BY_TILE.get(a.tileId)?.id !== FAMILY_BY_TILE.get(b.tileId)?.id) continue;
      const cellsA = cellsOf.get(a.instanceId)!;
      const cellsB = cellsOf.get(b.instanceId)!;
      const connsA = connsOf.get(a.instanceId)!;
      const connsB = connsOf.get(b.instanceId)!;
      if (connsA.length === 0 || connsB.length === 0) continue;

      for (const d of ALL4) {
        const opp = OPPOSITE[d];
        // A face liga se os dois lados têm conectores COMPATÍVEIS nela.
        // (Para caminhos, os lados de grama também contam: é por aí que duas
        // peças de caminho se ligamEste-Oeste quando a faixa corre em X.)
        const faceAConns = connsA.filter((c) => c.direction === d).map((c) => c.connector);
        const faceBConns = connsB.filter((c) => c.direction === opp).map((c) => c.connector);
        if (faceAConns.length === 0 || faceBConns.length === 0) continue;
        const compatible = faceAConns.some((ca) =>
          faceBConns.some((cb) => areConnectorsCompatible(ca, cb).compatible)
        );
        if (!compatible) continue;
        const vec = DIR_VEC[d];
        const oppVec = DIR_VEC[opp];

        // Face completa de A nesta direção (células cujo passo sai de A)…
        const fA = faceCells(cellsA, vec);
        if (fA.length === 0) continue;
        // …todas caem em B…
        let allInB = true;
        for (const key of fA) {
          const [x, y, z] = key.split(',').map(Number);
          if (!cellsB.has(`${x + vec.x},${y},${z + vec.z}`)) {
            allInB = false;
            break;
          }
        }
        if (!allInB) continue;
        // …e o nº de células da face de B (lado oposto) é igual (sem contactos parciais).
        const fB = faceCells(cellsB, oppVec);
        if (fB.length !== fA.length) continue;

        links.get(a.instanceId)!.add(d);
        links.get(b.instanceId)!.add(opp);
        edges.push([a.instanceId, b.instanceId]);
      }
    }
  }

  const nodes = managed.map((inst) => {
    const dirs = links.get(inst.instanceId)!;
    return {
      instanceId: inst.instanceId,
      tileId: inst.tileId,
      family: FAMILY_BY_TILE.get(inst.tileId)!,
      anchor: { ...inst.anchorCell },
      rotation: inst.rotation,
      dirs,
      kind: classifyRoadConnections(dirs),
    };
  });
  return { nodes, edges };
}

/** Constrói o grafo da rede (API pública — ver doc de buildRoadGraphInternal). */
export function buildRoadGraph(
  instances: readonly RoadInstanceLike[],
  registry: TileRegistry,
): RoadNode[] {
  return buildRoadGraphInternal(instances, registry).nodes;
}

// ---------------------------------------------------------------------------
// Resolução: classificação → peça + rotação canónica
// ---------------------------------------------------------------------------

export interface RoadConfig {
  tileId: string;
  rotation: QuarterTurn;
}

function sameSet(a: ReadonlySet<Direction6>, b: ReadonlySet<Direction6>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

/**
 * Determina a peça e a rotação que representam EXATAMENTE as ligações do nó.
 * Determinístico: itera `allowedRotations` pela ordem do catálogo e devolve a
 * primeira que casa — sempre o mesmo resultado para as mesmas entradas.
 * Devolve null para 'isolated' (peça preservada) ou combinação não suportada.
 */
export function resolveRoadConfig(
  node: Pick<RoadNode, 'kind' | 'dirs' | 'family' | 'tileId'>,
  registry: TileRegistry,
): RoadConfig | null {
  if (node.kind === 'isolated') return null;
  // MISSÃO PONTES: a ponte mantém a sua identidade — corrige-se só a rotação
  // (nunca é rebaixada para reta/curva). Ponte não tem curva/T/X.
  const isBridge = node.family.bridgeTiles.includes(node.tileId);
  if (isBridge && node.kind !== 'straight' && node.kind !== 'end') return null;
  const targetTile = isBridge ? node.tileId : node.family.kindTile[node.kind];
  if (!targetTile) return null;
  const def = registry.get(targetTile);
  if (!def) return null;

  // 'end' resolve com a canónica da reta (a peça-alvo É a reta): basta conter a direção.
  const canonicalDirs =
    node.kind === 'end' ? node.family.canonical.straight : node.family.canonical[node.kind];
  if (!canonicalDirs) return null;

  const rotations: readonly QuarterTurn[] =
    def.allowedRotations.length > 0 ? def.allowedRotations : [0, 90, 180, 270];

  for (const rot of rotations) {
    const rotated = new Set(canonicalDirs.map((d) => rotateDirection6(d, rot)));
    if (node.kind === 'end') {
      if (rotated.has([...node.dirs][0])) return { tileId: targetTile, rotation: rot };
    } else if (sameSet(rotated, node.dirs)) {
      return { tileId: targetTile, rotation: rot };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Planeador de adaptação (puro → testável)
// ---------------------------------------------------------------------------

export interface RoadChange {
  instanceId: string;
  tileId: string;
  rotation: QuarterTurn;
  kind: RoadKind;
}

export interface RoadNodeSummary {
  instanceId: string;
  tileId: string;
  anchor: GridOffset;
  rotation: QuarterTurn;
  kind: RoadKind;
  dirs: Direction6[];
  desired: RoadConfig | null;
}

export interface RoadAddition {
  instanceId: string;
  tileId: string;
  anchor: GridOffset;
  rotation: QuarterTurn;
}

export interface RoadAdaptationPlan {
  changes: RoadChange[];
  nodes: RoadNodeSummary[];
  /** MISSÃO PONTES — tabuleiros criados para tapar o vazio entre topos alinhados. */
  additions: RoadAddition[];
  /** MISSÃO PONTES — pontes que ficaram sem âncora (apagou-se a estrada que as sustentava). */
  removals: string[];
}

/** Vão máximo (em células) que uma ponte atravessa sobre o vazio. */
export const MAX_BRIDGE_SPAN_CELLS = 6;

// ---------------------------------------------------------------------------
// MISSÃO PONTES — preenchimento de vazio entre topos da mesma família
// ---------------------------------------------------------------------------

/**
 * Ancoragem da ponte para cada célula do vão, por direção da face de origem.
 * Footprint 2×1×1 rotacionado: rot0/180 ocupam {a, a+(±1,0)}; rot90/270
 * ocupam {a, a+(0,∓1)} — o âncora escolhe-se para cobrir exatamente a linha.
 */
function bridgeAnchorFor(
  dir: Direction6,
  face: readonly GridOffset[],
  step: number,
): { anchor: GridOffset; rotation: QuarterTurn } {
  const xs = face.map((c) => c.x);
  const zs = face.map((c) => c.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const y = face[0].y;
  switch (dir) {
    case '+z':
      return { anchor: { x: minX, y, z: maxZ + step }, rotation: 0 };
    case '-z':
      return { anchor: { x: maxX, y, z: minZ - step }, rotation: 180 };
    case '+x':
      return { anchor: { x: maxX + step, y, z: maxZ }, rotation: 90 };
    case '-x':
      return { anchor: { x: minX - step, y, z: minZ }, rotation: 270 };
    default:
      // faces verticais não ocorrem (só se chamam direções horizontais)
      return { anchor: { x: minX, y, z: minZ }, rotation: 0 };
  }
}

/**
 * Percorre o vazio à frente de cada FACE de família sem vizinho até encontrar
 * o topo oposto da MESMA família (alinhado e com conector a apontar de volta).
 * Se found, devolve as pontes (uma por célula de vão). Puro e determinístico:
 * caras pendentes ordenadas por instanceId; células reivindicadas pela primeira.
 */
function planBridgeFills(
  instances: readonly RoadInstanceLike[],
  registry: TileRegistry,
): RoadAddition[] {
  const occupied = new Map<string, RoadInstanceLike>();
  for (const inst of instances) {
    const def = registry.get(inst.tileId);
    if (!def) continue;
    for (const c of getOccupiedWorldCells(inst.anchorCell, def.footprint, inst.rotation)) {
      occupied.set(`${c.x},${c.y},${c.z}`, inst);
    }
  }
  const claimed = new Set<string>();

  interface DanglingFace {
    inst: RoadInstanceLike;
    family: RoadFamily;
    dir: Direction6;
    face: GridOffset[];
  }
  const faces: DanglingFace[] = [];
  for (const inst of instances) {
    const family = FAMILY_BY_TILE.get(inst.tileId);
    if (!family) continue;
    const view = registry.getRotatedView(inst.tileId, inst.rotation);
    if (!view) continue;
    const familyDirs = new Set(
      view.connectors.filter((c) => c.profile === family.profile).map((c) => c.direction),
    );
    if (familyDirs.size === 0) continue;
    const def = registry.get(inst.tileId)!;
    const cells = getOccupiedWorldCells(inst.anchorCell, def.footprint, inst.rotation);
    const cellSet = new Set(cells.map(CELL_KEY));
    for (const dir of ALL4) {
      if (!familyDirs.has(dir)) continue;
      const vec = DIR_VEC[dir];
      const face = cells.filter(
        (c) => !cellSet.has(`${c.x + vec.x},${c.y},${c.z + vec.z}`),
      );
      if (face.length > 0) faces.push({ inst, family, dir, face });
    }
  }
  faces.sort(
    (a, b) =>
      a.inst.instanceId.localeCompare(b.inst.instanceId) ||
      ALL4.indexOf(a.dir) - ALL4.indexOf(b.dir),
  );

  const additions: RoadAddition[] = [];
  for (const f of faces) {
    const vec = DIR_VEC[f.dir];
    const opp = OPPOSITE[f.dir];
    const oppVec = DIR_VEC[opp];
    const filled: GridOffset[][] = []; // uma linha (== um tabuleiro) por entrada
    let target: RoadInstanceLike | null = null;

    // +1: o alvo pode estar exatamente no passo MAX+1 (vão de MAX células).
    for (let step = 1; step <= MAX_BRIDGE_SPAN_CELLS + 1; step++) {
      const row = f.face.map((c) => ({
        x: c.x + vec.x * step,
        y: c.y,
        z: c.z + vec.z * step,
      }));
      const rowKeys = row.map(CELL_KEY);
      const hits = rowKeys.map((k) => (claimed.has(k) ? '__claimed__' : occupied.get(k)));
      const allEmpty = hits.every((h) => h === undefined);
      if (allEmpty) {
        if (step > MAX_BRIDGE_SPAN_CELLS) break; // vão demasiado longo
        filled.push(row);
        continue;
      }
      // Linha ocupada: só conta como alvo se for a MESMA peça de família,
      // alinhada (face oposta == linha) e com conector da família a apontar de volta.
      if (hits.some((h) => h === '__claimed__')) break;
      const j = hits[0];
      if (!j || typeof j === 'string') break;
      if (!hits.every((h) => h === j)) break;
      const jFamily = FAMILY_BY_TILE.get(j.tileId);
      if (!jFamily || jFamily.id !== f.family.id || j.anchorCell.y !== f.inst.anchorCell.y) break;
      const jDef = registry.get(j.tileId)!;
      const jCells = getOccupiedWorldCells(j.anchorCell, jDef.footprint, j.rotation);
      const jSet = new Set(jCells.map(CELL_KEY));
      const jFace = jCells.filter(
        (c) => !jSet.has(`${c.x + oppVec.x},${c.y},${c.z + oppVec.z}`),
      );
      const jFaceSet = new Set(jFace.map(CELL_KEY));
      const aligned = jFace.length === row.length && rowKeys.every((k) => jFaceSet.has(k));
      const jView = registry.getRotatedView(j.tileId, j.rotation);
      const hasConn = !!jView?.connectors.some(
        (c) => c.profile === jFamily.profile && c.direction === opp,
      );
      if (aligned && hasConn) target = j;
      break;
    }

    if (!target || filled.length === 0) continue;
    const bridgeTile = f.family.bridgeTiles[0];
    if (!bridgeTile) continue;
    for (let i = 0; i < filled.length; i++) {
      const row = filled[i];
      if (row.some((cell) => claimed.has(CELL_KEY(cell)) || occupied.has(CELL_KEY(cell)))) {
        continue;
      }
      for (const cell of row) claimed.add(CELL_KEY(cell));
      const { anchor, rotation } = bridgeAnchorFor(f.dir, f.face, i + 1);
      additions.push({
        instanceId: `br_${f.family.id}_${anchor.x}_${anchor.y}_${anchor.z}`,
        tileId: bridgeTile,
        anchor,
        rotation,
      });
    }
  }

  additions.sort((a, b) => a.instanceId.localeCompare(b.instanceId));
  return additions;
}

/**
 * Componentes só-de-pontes (sem nenhuma peça normal no meio) = sem âncora →
 * removidos por inteio. Cadeias agarradas a qualquer estrada/caminho ficam.
 */
function planUnanchoredBridges(
  nodes: readonly RoadNode[],
  edges: ReadonlyArray<[string, string]>,
): string[] {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.instanceId, []);
  for (const [a, b] of edges) {
    adj.get(a)?.push(b);
    adj.get(b)?.push(a);
  }
  const tileOf = new Map(nodes.map((n) => [n.instanceId, n.tileId]));
  const visited = new Set<string>();
  const removals: string[] = [];
  for (const node of nodes) {
    if (visited.has(node.instanceId)) continue;
    const members: string[] = [];
    const queue = [node.instanceId];
    visited.add(node.instanceId);
    while (queue.length > 0) {
      const id = queue.pop()!;
      members.push(id);
      for (const nb of adj.get(id) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    const anchored = members.some((id) => !isBridgeTile(tileOf.get(id) ?? ''));
    if (!anchored) removals.push(...members);
  }
  removals.sort((a, b) => a.localeCompare(b));
  return removals;
}

/**
 * Plano completo da rede para as instâncias atuais. PURO (não muta `instances`),
 * determinístico e idempotente: aplicar o plano e planar de novo devolve [].
 *
 * MISSÃO PONTES: `additions` tapa o vazio entre topos alinhados da mesma
 * família (máx. MAX_BRIDGE_SPAN_CELLS células, só sobre vazio verdadeiro);
 * `removals` desfaz pontes sem âncora. `nodes`/`changes` são calculados sobre
 * o estado VIRTUAL (− removidas + adicionadas) para o plano ser estável à
 * primeira aplicação.
 */
export function planRoadAdaptation(
  instances: readonly RoadInstanceLike[],
  registry: TileRegistry,
): RoadAdaptationPlan {
  // 1) pontes por preencher + pontes por remover (estado atual)
  const additions = planBridgeFills(instances, registry);
  const current = buildRoadGraphInternal(instances, registry);
  const removalIds = new Set(planUnanchoredBridges(current.nodes, current.edges));
  const removals = [...removalIds].sort((a, b) => a.localeCompare(b));

  // 2) estado virtual: − removidas + novas pontes
  const virtual: RoadInstanceLike[] = [
    ...instances.filter((i) => !removalIds.has(i.instanceId)),
    ...additions.map((a) => ({
      instanceId: a.instanceId,
      tileId: a.tileId,
      anchorCell: a.anchor,
      rotation: a.rotation,
    })),
  ];
  const { nodes } = buildRoadGraphInternal(virtual, registry);

  // 3) classificação → peça+rotação (inclui as pontes: preservadas, só rotação)
  const changes: RoadChange[] = [];
  const summaries: RoadNodeSummary[] = [];
  for (const node of nodes) {
    const desired = resolveRoadConfig(node, registry);
    summaries.push({
      instanceId: node.instanceId,
      tileId: node.tileId,
      anchor: { ...node.anchor },
      rotation: node.rotation,
      kind: node.kind,
      dirs: [...node.dirs].sort(),
      desired,
    });
    if (desired && (desired.tileId !== node.tileId || desired.rotation !== node.rotation)) {
      changes.push({
        instanceId: node.instanceId,
        tileId: desired.tileId,
        rotation: desired.rotation,
        kind: node.kind,
      });
    }
  }

  // Ordenação estável por instanceId → mesmo plano em qualquer ordem de entrada.
  changes.sort((a, b) => a.instanceId.localeCompare(b.instanceId));
  summaries.sort((a, b) => a.instanceId.localeCompare(b.instanceId));
  return { changes, nodes: summaries, additions, removals };
}
