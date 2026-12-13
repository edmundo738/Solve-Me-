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
    ],
    kindTile: {
      end: 'road_straight_2x1x2',
      straight: 'road_straight_2x1x2',
      curve: 'road_curve_90_2x1x2',
      t: 'road_t_junction_2x1x2',
      cross: 'road_cross_2x1x2',
    },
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
    ],
    kindTile: {
      end: 'dirt_path_1x1',
      straight: 'dirt_path_1x1',
      curve: 'dirt_path_curve_1x1',
      t: 'dirt_path_t_1x1',
      cross: 'dirt_path_cross_1x1',
    },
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
export function buildRoadGraph(
  instances: readonly RoadInstanceLike[],
  registry: TileRegistry,
): RoadNode[] {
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
      }
    }
  }

  return managed.map((inst) => {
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
  node: Pick<RoadNode, 'kind' | 'dirs' | 'family'>,
  registry: TileRegistry,
): RoadConfig | null {
  if (node.kind === 'isolated') return null;
  const targetTile = node.family.kindTile[node.kind];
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

export interface RoadAdaptationPlan {
  changes: RoadChange[];
  nodes: RoadNodeSummary[];
}

/**
 * Plano completo da rede para as instâncias atuais. PURO (não muta `instances`),
 * determinístico e idempotente: aplicar o plano e planar de novo devolve [].
 */
export function planRoadAdaptation(
  instances: readonly RoadInstanceLike[],
  registry: TileRegistry,
): RoadAdaptationPlan {
  const nodes = buildRoadGraph(instances, registry);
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
  return { changes, nodes: summaries };
}
