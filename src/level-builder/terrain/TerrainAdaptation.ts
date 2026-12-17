// TerrainAdaptation — adaptação topológica de TERRENO (pura, determinística).
//
// MISSÃO TERRA: quando uma peça de terreno fica com uma FACE incompatível com
// um vizinho (bioma ou desnível), o plano decide a peça+rotação que resolve a
// fronteira — convertendo APENAS a célula violada, nunca vizinhas saudáveis.
//
// Regras de ouro:
//   * validateAdjacentTiles (o validador REAL do motor) julga cada face.
//   * A paleta de conversão é limitada ao bioma da célula: relva nunca vira
//     pedra às escondidas (só peças que CONTÊM o bioma atual).
//   * Opção 0 = a peça atual em todas as rotações (corrige só a orientação).
//   * Nada de silêncio: o que não tem solução fica em `unresolved` com razão.
//   * Puro: nunca muta `instances`; idempotente (aplicar → plano vazio).
//
// Escopo v1 (honesto): faces HORIZONTAIS entre peças geridas de terreno
// (terrain_grass/dirt/rock + transition, excluindo a família de estradas).
// Bordas para o vazio, verticais (penhascos), estrada↔terreno e WFC ficam
// fora — documentado no relatório da missão.

import type { Direction6, GridOffset, QuarterTurn } from '../schema/TileConnector';
import { getDirectionVector, getOccupiedWorldCells, getOppositeDirection6 } from '../core/Grid3D';
import { validateAdjacentTiles } from '../core/TileCompatibility';
import type { TileRegistry } from '../core/TileRegistry';
import type { RotatedTileView } from '../core/TileRotation';
import { isRoadManaged } from '../roads/RoadGraph';

export type TerrainBiome = 'grass' | 'dirt' | 'rock';

/** Instância mínima necessária ao plano (o motor passa as reais). */
export interface TerrainInstanceLike {
  instanceId: string;
  tileId: string;
  anchorCell: GridOffset;
  rotation: QuarterTurn;
}

export interface TerrainChange {
  instanceId: string;
  tileId: string;
  rotation: QuarterTurn;
  /** Primeira face que obrigou à conversão (para mensagens/depuração). */
  reason: string;
}

export interface TerrainUnresolved {
  instanceId: string;
  anchor: GridOffset;
  reason: string;
}

export interface TerrainAdaptationPlan {
  changes: TerrainChange[];
  unresolved: TerrainUnresolved[];
}

const HORIZONTAL_DIRS: Direction6[] = ['+x', '-x', '+z', '-z'];
const CELL_KEY = (x: number, y: number, z: number): string => `${x},${y},${z}`;

// ---------------------------------------------------------------------------
// Gestão e biomas
// ---------------------------------------------------------------------------

const TERRAIN_CATEGORIES = new Set(['terrain_grass', 'terrain_dirt', 'terrain_rock', 'transition']);

/** A peça pertence ao sistema de terreno (e NÃO à família de estradas)? */
export function isTerrainManaged(tileId: string, registry: TileRegistry): boolean {
  if (isRoadManaged(tileId)) return false; // a missão de estradas é dona destas
  const def = registry.get(tileId);
  if (!def) return false;
  return TERRAIN_CATEGORIES.has(def.category);
}

/** Biomas contidos pela peça (para limitar a paleta de conversão). */
export function terrainBiomesOf(tileId: string, registry: TileRegistry): Set<TerrainBiome> {
  const out = new Set<TerrainBiome>();
  const def = registry.get(tileId);
  if (!def) return out;
  if (def.category === 'terrain_grass') out.add('grass');
  if (def.category === 'terrain_dirt') out.add('dirt');
  if (def.category === 'terrain_rock') out.add('rock');
  if (def.id === 'trans_grass_to_dirt_1x1' || tileId.startsWith('dirt_path')) {
    out.add('grass');
    out.add('dirt');
  }
  if (def.id === 'trans_grass_to_rock_1x1' || def.id === 'trans_slope_to_cliff_1x1') {
    out.add('grass');
    out.add('rock');
  }
  if (def.id === 'trans_dirt_to_rock_1x1' || def.id === 'water_shore_1x1') {
    out.add('dirt');
    out.add('rock');
  }
  if (def.id === 'water_shore_1x1') out.delete('rock');
  return out;
}

/** Paleta ordenada de conversão por bioma (plana → transição → declive). */
function paletteFor(biomes: ReadonlySet<TerrainBiome>): string[] {
  const order: string[] = [];
  const push = (id: string) => {
    if (!order.includes(id)) order.push(id);
  };
  if (biomes.has('grass')) {
    push('grass_flat_1x1');
    push('trans_grass_to_dirt_1x1');
    push('trans_grass_to_rock_1x1');
    push('grass_slope_half_1x1');
  }
  if (biomes.has('dirt')) {
    push('dirt_flat_1x1');
    push('trans_grass_to_dirt_1x1');
    push('trans_dirt_to_rock_1x1');
    push('dirt_slope_half_1x1');
  }
  if (biomes.has('rock')) {
    push('rock_flat_1x1');
    push('rock_ledge_1x1');
    push('trans_grass_to_rock_1x1');
    push('trans_dirt_to_rock_1x1');
  }
  return order;
}

// ---------------------------------------------------------------------------
// Estado de trabalho + índice de células
// ---------------------------------------------------------------------------

interface WorkEntry {
  instanceId: string;
  tileId: string;
  rotation: QuarterTurn;
  anchor: GridOffset;
}

function buildManagedState(
  instances: readonly TerrainInstanceLike[],
  registry: TileRegistry,
): { work: Map<string, WorkEntry>; index: Map<string, string> } {
  const work = new Map<string, WorkEntry>();
  const index = new Map<string, string>();
  for (const inst of instances) {
    if (!isTerrainManaged(inst.tileId, registry)) continue;
    work.set(inst.instanceId, {
      instanceId: inst.instanceId,
      tileId: inst.tileId,
      rotation: inst.rotation,
      anchor: { ...inst.anchorCell },
    });
    const def = registry.get(inst.tileId)!;
    const cells = getOccupiedWorldCells(inst.anchorCell, def.footprint, inst.rotation);
    for (const c of cells) index.set(CELL_KEY(c.x, c.y, c.z), inst.instanceId);
  }
  return { work, index };
}

/** Faces do candidato contra os vizinhos — usa o validador REAL. */
function candidateFacesOk(
  tileId: string,
  rotation: QuarterTurn,
  anchor: GridOffset,
  neighbors: readonly WorkEntry[],
  registry: TileRegistry,
): { ok: boolean; reason: string } {
  const def = registry.get(tileId);
  if (!def) return { ok: false, reason: `Peça desconhecida: ${tileId}` };
  const view = registry.getRotatedView(tileId, rotation);
  if (!view) return { ok: false, reason: `Sem vista rotacionada: ${tileId}@${rotation}` };
  for (const n of neighbors) {
    const nView = registry.getRotatedView(n.tileId, n.rotation);
    if (!nView) continue;
    const res = validateAdjacentTiles(anchor, view, n.anchor, nView);
    if (!res.compatible) return { ok: false, reason: res.failures[0] ?? 'Face incompatível' };
  }
  return { ok: true, reason: '' };
}

/** Violações atuais de uma entrada (par a par, com o estado de trabalho). */
function violationsOf(
  entry: WorkEntry,
  work: Map<string, WorkEntry>,
  index: Map<string, string>,
  registry: TileRegistry,
): { neighbor: WorkEntry; reason: string }[] {
  const def = registry.get(entry.tileId)!;
  const cells = getOccupiedWorldCells(entry.anchor, def.footprint, entry.rotation);
  const seen = new Set<string>();
  const out: { neighbor: WorkEntry; reason: string }[] = [];
  const view = registry.getRotatedView(entry.tileId, entry.rotation);
  if (!view) return out;
  for (const c of cells) {
    for (const dir of HORIZONTAL_DIRS) {
      const v = getDirectionVector(dir);
      const nId = index.get(CELL_KEY(c.x + v.x, c.y + v.y, c.z + v.z));
      if (!nId || nId === entry.instanceId || seen.has(nId)) continue;
      seen.add(nId);
      const n = work.get(nId);
      if (!n) continue;
      const nView = registry.getRotatedView(n.tileId, n.rotation);
      if (!nView) continue;
      const res = validateAdjacentTiles(entry.anchor, view, n.anchor, nView);
      if (!res.compatible) out.push({ neighbor: n, reason: res.failures[0] ?? 'Face incompatível' });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Resolução de uma célula violada
// ---------------------------------------------------------------------------

export interface TerrainResolution {
  tileId: string;
  rotation: QuarterTurn;
}

/**
 * Pontua uma configuração candidata pelas faces partilhadas com os vizinhos
 * (mesma varredura do validador): perfil direto = 3, só tags = 2, face vazia
 * contra não-obrigatória = 1. Escolhe o MAIOR score; empate → a primeira
 * opção testada (peça atual primeiro, rotação atual primeiro).
 */
function pairScore(
  viewA: RotatedTileView,
  anchorA: GridOffset,
  viewB: RotatedTileView,
  anchorB: GridOffset
): number {
  const worldB = new Map<string, GridOffset>();
  for (const off of viewB.occupiedLocalCells) {
    const wc = { x: anchorB.x + off.x, y: anchorB.y + off.y, z: anchorB.z + off.z };
    worldB.set(`${wc.x},${wc.y},${wc.z}`, off);
  }
  let score = 0;
  for (const offA of viewA.occupiedLocalCells) {
    const wcA = { x: anchorA.x + offA.x, y: anchorA.y + offA.y, z: anchorA.z + offA.z };
    for (const dir of HORIZONTAL_DIRS) {
      const step = getDirectionVector(dir);
      const localOffB = worldB.get(`${wcA.x + step.x},${wcA.y + step.y},${wcA.z + step.z}`);
      if (!localOffB) continue;
      const opp = getOppositeDirection6(dir);
      const connsA = viewA.connectors.filter(
        (c) => c.localCell.x === offA.x && c.localCell.y === offA.y && c.localCell.z === offA.z && c.direction === dir
      );
      const connsB = viewB.connectors.filter(
        (c) => c.localCell.x === localOffB.x && c.localCell.y === localOffB.y && c.localCell.z === localOffB.z && c.direction === opp
      );
      if (!connsA.length && !connsB.length) continue;
      if (connsA.length && connsB.length) {
        score += connsA.some((a) => connsB.some((b) => a.profile === b.profile)) ? 3 : 2;
      } else {
        score += 1;
      }
    }
  }
  return score;
}

/** Rotação atual primeiro, depois as restantes (estabilidade). */
function rotationOrder(current: QuarterTurn): QuarterTurn[] {
  return [current, ((current + 90) % 360) as QuarterTurn, ((current + 180) % 360) as QuarterTurn, ((current + 270) % 360) as QuarterTurn];
}

/**
 * Procura a opção que torna TODAS as faces da célula compatíveis, com o
 * MAIOR score de alinhamento: 0) a peça atual em todas as rots (corrige só
 * a orientação); 1) paleta do bioma. Empate → a primeira testada.
 */
function resolveTerrainCell(
  entry: WorkEntry,
  neighbors: readonly WorkEntry[],
  work: Map<string, WorkEntry>,
  index: Map<string, string>,
  registry: TileRegistry
): TerrainResolution | null {
  const options: { tileId: string }[] = [{ tileId: entry.tileId }];
  // Peças de altura (declive/penhasco/laje) NÃO se desfazem sozinhas: só
  // rotação. Sem encaixe → ⚠ visível com razão (preserva o que há).
  const isHeightPiece = /slope|cliff|ledge/.test(entry.tileId);
  if (!isHeightPiece) {
    for (const id of paletteFor(terrainBiomesOf(entry.tileId, registry))) {
      if (id !== entry.tileId) options.push({ tileId: id });
    }
  }
  const rots = rotationOrder(entry.rotation);
  let best: TerrainResolution | null = null;
  let bestScore = -1;
  for (const opt of options) {
    if (!registry.get(opt.tileId)) continue;
    for (const rot of rots) {
      const cand: WorkEntry = { ...entry, tileId: opt.tileId, rotation: rot };
      if (violationsOf(cand, work, index, registry).length > 0) continue;
      const view = registry.getRotatedView(opt.tileId, rot);
      if (!view) continue;
      let score = 0;
      for (const n of neighbors) {
        const nv = registry.getRotatedView(n.tileId, n.rotation);
        if (nv) score += pairScore(view, entry.anchor, nv, n.anchor);
      }
      if (score > bestScore) {
        bestScore = score;
        best = { tileId: opt.tileId, rotation: rot };
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Plano completo (puro)
// ---------------------------------------------------------------------------

/**
 * Plano de adaptação de terreno para as instâncias atuais.
 * PURO (não muta `instances`), determinístico (ordem por instanceId),
 * converte apenas células com violações e só quando TODAS as faces resolvem.
 */
export function planTerrainAdaptation(
  instances: readonly TerrainInstanceLike[],
  registry: TileRegistry,
): TerrainAdaptationPlan {
  const { work, index } = buildManagedState(instances, registry);

  // Conjunto envolvido: células com ≥1 violação no estado inicial.
  const involved: string[] = [];
  for (const entry of work.values()) {
    if (violationsOf(entry, work, index, registry).length > 0) involved.push(entry.instanceId);
  }
  // Mais RECENTE primeiro (ids do motor embutem timestamp): a peça nova
  // adapta-se ao mapa já estabelecido — nunca o contrário.
  involved.sort((a, b) => b.localeCompare(a));

  const changes: TerrainChange[] = [];
  const unresolved: TerrainUnresolved[] = [];

  for (const id of involved) {
    const entry = work.get(id)!;
    // Recalcula no estado ATUAL (vizinhos podem ter sido convertidos antes).
    const violations = violationsOf(entry, work, index, registry);
    if (violations.length === 0) continue; // par consertado pela conversão vizinha
    const neighbors = collectNeighbors(entry, work, index, registry);
    const resolution = resolveTerrainCell(entry, neighbors, work, index, registry);
    if (resolution) {
      changes.push({
        instanceId: entry.instanceId,
        tileId: resolution.tileId,
        rotation: resolution.rotation,
        reason: violations[0].reason,
      });
      // Atualiza o estado de trabalho (as próprias faces foram verificadas).
      entry.tileId = resolution.tileId;
      entry.rotation = resolution.rotation;
    } else {
      unresolved.push({
        instanceId: entry.instanceId,
        anchor: { ...entry.anchor },
        reason: violations[0].reason,
      });
    }
  }

  // Fase 2: re-verifica os "sem peça" contra o estado FINAL — conversões
  // vizinhas podem ter consertado o par (nada de ⚠ falso).
  for (let i = unresolved.length - 1; i >= 0; i--) {
    const entry = work.get(unresolved[i].instanceId);
    if (entry && violationsOf(entry, work, index, registry).length === 0) {
      unresolved.splice(i, 1);
    }
  }

  changes.sort((a, b) => a.instanceId.localeCompare(b.instanceId));
  unresolved.sort((a, b) => a.instanceId.localeCompare(b.instanceId));
  return { changes, unresolved };
}

function collectNeighbors(
  entry: WorkEntry,
  work: Map<string, WorkEntry>,
  index: Map<string, string>,
  registry: TileRegistry,
): WorkEntry[] {
  const def = registry.get(entry.tileId)!;
  const cells = getOccupiedWorldCells(entry.anchor, def.footprint, entry.rotation);
  const seen = new Set<string>();
  const out: WorkEntry[] = [];
  for (const c of cells) {
    for (const dir of HORIZONTAL_DIRS) {
      const v = getDirectionVector(dir);
      const nId = index.get(CELL_KEY(c.x + v.x, c.y + v.y, c.z + v.z));
      if (!nId || nId === entry.instanceId || seen.has(nId)) continue;
      seen.add(nId);
      const n = work.get(nId);
      if (n) out.push(n);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pré-check de colocação (gate do modo Automático)
// ---------------------------------------------------------------------------

export interface TerrainPrecheck {
  ok: boolean;
  reason: string;
  /** Resolução sugerida (peça/rotação) quando a colocação exige conversão. */
  resolved: TerrainResolution | null;
}

/**
 * O candidato PODE ser colocado (talvez convertido) sem deixar faces quebradas?
 * Barato: só os 4 vizinhos do candidato — usado no hover e na colocação.
 */
export function precheckTerrainCandidate(
  instances: readonly TerrainInstanceLike[],
  candidate: { tileId: string; anchor: GridOffset; rotation: QuarterTurn },
  registry: TileRegistry,
): TerrainPrecheck {
  if (!isTerrainManaged(candidate.tileId, registry)) {
    return { ok: true, reason: '', resolved: null };
  }
  const def = registry.get(candidate.tileId)!;
  const cells = getOccupiedWorldCells(candidate.anchor, def.footprint, candidate.rotation);
  const index = new Map<string, string>();
  for (const inst of instances) {
    if (!isTerrainManaged(inst.tileId, registry)) continue;
    const d = registry.get(inst.tileId)!;
    for (const c of getOccupiedWorldCells(inst.anchorCell, d.footprint, inst.rotation)) {
      index.set(CELL_KEY(c.x, c.y, c.z), inst.instanceId);
    }
  }
  const byId = new Map(instances.map((i) => [i.instanceId, i]));
  const work = new Map<string, WorkEntry>();
  for (const n of byId.values()) {
    work.set(n.instanceId, {
      instanceId: n.instanceId,
      tileId: n.tileId,
      rotation: n.rotation,
      anchor: { ...n.anchorCell },
    });
  }
  const neighbors: WorkEntry[] = [];
  const seen = new Set<string>();
  for (const c of cells) {
    for (const dir of HORIZONTAL_DIRS) {
      const v = getDirectionVector(dir);
      const nId = index.get(CELL_KEY(c.x + v.x, c.y + v.y, c.z + v.z));
      if (!nId || seen.has(nId)) continue;
      seen.add(nId);
      const n = byId.get(nId);
      if (!n) continue;
      neighbors.push({
        instanceId: n.instanceId,
        tileId: n.tileId,
        rotation: n.rotation,
        anchor: { ...n.anchorCell },
      });
    }
  }

  const entry: WorkEntry = {
    instanceId: '__candidate__',
    tileId: candidate.tileId,
    rotation: candidate.rotation,
    anchor: { ...candidate.anchor },
  };

  const first = candidateFacesOk(candidate.tileId, candidate.rotation, candidate.anchor, neighbors, registry);
  if (first.ok) return { ok: true, reason: '', resolved: null };

  // Rotação da peça atual pode bastar (auto-orientação) ou uma conversão
  // de bioma compatível — resolveTerrainCell já tenta as duas, pela ordem.
  const own = resolveTerrainCell(entry, neighbors, work, index, registry);
  if (own) return { ok: true, reason: '', resolved: own };
  return { ok: false, reason: first.reason, resolved: null };
}
