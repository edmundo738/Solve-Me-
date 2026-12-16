// WfcSolver — Wave Function Collapse REAL sobre o catálogo (MISSÃO WFC).
//
// Segue a receita do vídeo de referência, mapeada para a arquitetura do
// Solve-Me (Topologia decide · WFC só escolhe módulos compatíveis):
//
//   * "socket IDs nas arestas"      → os CONECTORES do catálogo (profile+tags);
//   * "script que automatiza sockets" → matriz de compatibilidade derivada de
//     areConnectorsCompatible/areFacesCompatible — zero tabela escrita à mão;
//   * S (simétrico)/F (espelhado)   → compatibilityTags + edgeProfile espelhado;
//   * −1 (só ar)                    → face para fora da região = ar (a mesma
//     regra do validador: face sem par só falha se for obrigatória);
//   * V (vertical + rotações)       → faces ±y (V1: região de camada única);
//   * dicionário malha+rotação+dirs → registry.getRotatedView;
//   * "menos módulos primeiro"      → observação de mínima entropia;
//   * colapsar aleatoriamente       → escolha PONDERADA pelo weight do catálogo,
//     com RNG semeado (determinístico — não é escolha às cegas: só sobra o
//     que as regras de compatibilidade deixaram viver).
//
// Propagação AC-3 + retrocesso CRONOLÓGICO LIMITADO (maxBacktracks): nunca
// entra em loop infinito — ao esgotar o orçamento devolve ok:false+razão.
//
// V1 (honesto): células 1×1×1, camada única (y fixo), fronteira = ar ou
// restrições das peças existentes (validadas com validateAdjacentTiles REAL).
// Peças multi-célula (estradas 2×2), V em várias camadas e WFC sobre postos
// de gameplay ficam fora — documentado no relatório.

import type { Direction6, GridOffset, QuarterTurn } from '../schema/TileConnector';
import { getOppositeDirection6, getOccupiedWorldCells } from '../core/Grid3D';
import {
  areFacesCompatible,
  validateAdjacentTiles,
} from '../core/TileCompatibility';
import type { RotatedTileView } from '../core/TileRotation';
import type { TileRegistry } from '../core/TileRegistry';

// ---------------------------------------------------------------------------
// RNG semeado (mulberry32) — determinístico para cada seed
// ---------------------------------------------------------------------------

export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Núcleo puro (índices) — testável com adjacência sintética
// ---------------------------------------------------------------------------

/** Direções do núcleo: índice 0=+z, 1=−z, 2=+x, 3=−x (vizinho ±width / ±1). */
export const WFC_DIRS: readonly Direction6[] = ['+z', '-z', '+x', '-x'];

export interface WfcCoreGrid {
  width: number;
  height: number;
  /** Onda inicial por célula (índices de opção, ordem canónica). */
  waves: ReadonlyArray<readonly number[]>;
  /**
   * compat[d][a * n + b] === 1 → a opção `a` com face na direção `d` pode
   * encostar-se à opção `b` (face oposta). n = nº de opções.
   */
  compat: readonly Uint8Array[];
  n: number;
  /** Peso por opção (weight do catálogo) para a escolha ponderada. */
  weights: readonly number[];
}

export interface WfcCoreOutcome {
  ok: boolean;
  /** Opção atribuída por célula (−1 = não atribuída). */
  assigned: Int32Array;
  /** Células na ordem em que foram colapsadas (para estatísticas/testes). */
  collapseOrder: number[];
  backtracks: number;
  reason?: string;
}

interface WfcDecision {
  cell: number;
  /** opts[0] = escolhida; resto = por tentar (ordem canónica). */
  opts: number[];
  triedIdx: number;
  original: number[];
  logMark: number;
}

interface UndoEntry {
  cell: number;
  prev: number[];
}

function weightedPick(opts: readonly number[], weights: readonly number[], rng: () => number): number {
  let total = 0;
  for (const o of opts) total += Math.max(1, weights[o] ?? 1);
  let r = rng() * total;
  for (const o of opts) {
    r -= Math.max(1, weights[o] ?? 1);
    if (r <= 0) return o;
  }
  return opts[opts.length - 1];
}

/**
 * Solve WFC puro: observa (mínima entropia + desempate semeado), colapsa
 * (escolha ponderada), propaga (AC-3) e retrocede cronologicamente até
 * `maxBacktracks`. Puro: não muta `grid.waves` de entrada.
 */
export function solveWfcCore(
  grid: WfcCoreGrid,
  rng: () => number,
  maxBacktracks = 300,
): WfcCoreOutcome {
  const { width, height, compat, n, weights } = grid;
  const cells = width * height;
  const waves: number[][] = grid.waves.map((w) => [...w]);
  const assigned = new Int32Array(cells).fill(-1);
  const collapsed = new Uint8Array(cells);
  const collapseOrder: number[] = [];
  const undo: UndoEntry[] = [];
  const stack: WfcDecision[] = [];
  let backtracks = 0;

  const fail = (reason: string): WfcCoreOutcome => ({
    ok: false,
    assigned,
    collapseOrder,
    backtracks,
    reason,
  });

  const restoreTo = (mark: number): void => {
    while (undo.length > mark) {
      const e = undo.pop()!;
      waves[e.cell] = e.prev;
    }
  };

  /** AC-3 a partir das sementes; devolve false em contradição (onda vazia). */
  const propagate = (seeds: readonly number[]): boolean => {
    const queue = [...seeds];
    let qi = 0;
    while (qi < queue.length) {
      const c = queue[qi++];
      const cx = c % width;
      const cz = (c / width) | 0;
      for (let d = 0; d < 4; d++) {
        let nx = cx;
        let nz = cz;
        if (d === 0) nz++;
        else if (d === 1) nz--;
        else if (d === 2) nx++;
        else nx--;
        if (nx < 0 || nx >= width || nz < 0 || nz >= height) continue; // ar (fora)
        const nb = nz * width + nx;
        const wc = waves[c];
        const wn = waves[nb];
        if (wn.length === 0) return false;
        const row = compat[d];
        // 1.ª passagem sem mutar: decidir se há queda e guardar cópia antes.
        let kept = 0;
        const keep = new Uint8Array(wn.length);
        for (let i = 0; i < wn.length; i++) {
          const b = wn[i];
          let okB = false;
          for (let j = 0; j < wc.length; j++) {
            if (row[wc[j] * n + b]) {
              okB = true;
              break;
            }
          }
          keep[i] = okB ? 1 : 0;
          kept += okB ? 1 : 0;
        }
        if (kept === wn.length) continue; // nada a podar
        undo.push({ cell: nb, prev: wn.slice() }); // cópia ANTES do filtro
        let k = 0;
        for (let i = 0; i < wn.length; i++) {
          if (keep[i]) wn[k++] = wn[i];
        }
        wn.length = k;
        if (k === 0) return false;
        queue.push(nb);
      }
    }
    return true;
  };

  /** Mínima entropia: menos opções primeiro; desempate aleatório semeado. */
  const observe = (): number => {
    let best = -1;
    let bestCount = Infinity;
    const ties: number[] = [];
    for (let c = 0; c < cells; c++) {
      if (collapsed[c]) continue;
      const k = waves[c].length;
      if (k === 0) return -2;
      if (k < bestCount) {
        bestCount = k;
        best = c;
        ties.length = 0;
        ties.push(c);
      } else if (k === bestCount) {
        ties.push(c);
      }
    }
    if (best === -1) return -1;
    return ties[Math.min(ties.length - 1, Math.floor(rng() * ties.length))];
  };

  /**
   * Retrocesso cronológico: desfaz a decisão mais recente e tenta a próxima
   * opção; se esgotar, sobe na pilha. 'budget' = orçamento de retrocessos.
   */
  const recover = (): 'recovered' | 'exhausted' | 'budget' => {
    while (stack.length > 0) {
      const d = stack.pop()!;
      restoreTo(d.logMark);
      waves[d.cell] = d.original;
      assigned[d.cell] = -1;
      collapsed[d.cell] = 0;
      if (collapseOrder[collapseOrder.length - 1] === d.cell) collapseOrder.pop();
      while (d.triedIdx + 1 < d.opts.length) {
        d.triedIdx++;
        backtracks++;
        if (backtracks > maxBacktracks) return 'budget';
        restoreTo(d.logMark);
        const opt = d.opts[d.triedIdx];
        waves[d.cell] = [opt];
        assigned[d.cell] = opt;
        collapsed[d.cell] = 1;
        collapseOrder.push(d.cell);
        d.logMark = undo.length;
        if (propagate([d.cell])) {
          stack.push(d);
          return 'recovered';
        }
      }
    }
    return 'exhausted';
  };

  // Ondas vazias à entrada = contradição que nenhum retrocesso resolve.
  for (let c = 0; c < cells; c++) {
    if (waves[c].length === 0) {
      return fail(`sem opções na célula (${c % width},${(c / width) | 0})`);
    }
  }
  if (!propagate(Array.from({ length: cells }, (_, i) => i))) {
    return fail('compatibilidade inicial impossível');
  }

  for (;;) {
    const c = observe();
    if (c === -1) return { ok: true, assigned, collapseOrder, backtracks };
    if (c === -2) {
      const r = recover();
      if (r === 'budget') return fail('limite de retrocessos atingido');
      if (r === 'exhausted') return fail('contradição sem retrocesso disponível');
      continue;
    }

    const original = [...waves[c]];
    const chosen = weightedPick(original, weights, rng);
    const opts = [chosen, ...original.filter((o) => o !== chosen)];
    stack.push({ cell: c, opts, triedIdx: 0, original, logMark: undo.length });
    waves[c] = [chosen];
    assigned[c] = chosen;
    collapsed[c] = 1;
    collapseOrder.push(c);
    if (!propagate([c])) {
      const r = recover();
      if (r === 'budget') return fail('limite de retrocessos atingido');
      if (r === 'exhausted') return fail('contradição sem retrocesso disponível');
    }
  }
}

// ---------------------------------------------------------------------------
// Casamento com o catálogo
// ---------------------------------------------------------------------------

export interface WfcInstanceLike {
  tileId: string;
  anchorCell: GridOffset;
  rotation: QuarterTurn;
}

export interface WfcPlacement {
  instanceId: string;
  tileId: string;
  anchor: GridOffset;
  rotation: QuarterTurn;
}

export interface WfcRegionOptions {
  registry: TileRegistry;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y?: number;
  seed: number;
  /** Instâncias existentes (restrições de fronteira + células já ocupadas). */
  neighbors?: readonly WfcInstanceLike[];
  /** Subconjunto do catálogo (por omissão: peças 1×1×1 de terreno/caminho). */
  tileIds?: readonly string[];
  maxBacktracks?: number;
}

export interface WfcRegionStats {
  seed: number;
  cells: number;
  options: number;
  collapses: number;
  backtracks: number;
  reason?: string;
}

export interface WfcRegionResult {
  ok: boolean;
  placements: WfcPlacement[];
  stats: WfcRegionStats;
}

/** Região máxima (células) — orçamento honesto de CPU (Intel UHD 620). */
export const WFC_MAX_REGION_CELLS = 1024; // 32×32

/**
 * Conjunto padrão do WFC: peças 1×1×1 de terreno, transições e caminhos.
 * Exclui gameplay, ilhas flutuantes e pontes (precisam de vazio/âncoras).
 */
export function wfcDefaultTileIds(registry: TileRegistry): string[] {
  const excluded = new Set(['gameplay', 'floating_platform', 'bridge']);
  return registry
    .getAllDefinitions()
    .filter((d) => d.footprint.x === 1 && d.footprint.y === 1 && d.footprint.z === 1)
    .filter((d) => !excluded.has(d.category))
    .filter((d) => !d.id.includes('bridge')) // ponte de caminho é categoria terrain_dirt
    .map((d) => d.id)
    .sort();
}

interface WfcOption {
  tileId: string;
  rotation: QuarterTurn;
  view: RotatedTileView;
  weight: number;
}

/**
 * Preenche uma região retangular com WFC real:
 *  1) opções = peças 1×1×1 × rotações (catálogo);
 *  2) matriz de compatibilidade por face via areFacesCompatible (as regras
 *     REAIS do validador — perfil, tags, espelho, altura, obrigatórios);
 *  3) fronteira: células junto a peças existentes são filtradas com
 *     validateAdjacentTiles (o validador completo do motor);
 *  4) núcleo: min-entropia + colapso ponderado + AC-3 + retrocesso limitado.
 * PURO: não muta `neighbors`. Determinístico por seed.
 */
export function solveWfcRegion(options: WfcRegionOptions): WfcRegionResult {
  const {
    registry,
    minX,
    maxX,
    minZ,
    maxZ,
    y = 0,
    seed,
    neighbors = [],
    maxBacktracks = 300,
  } = options;
  const width = maxX - minX + 1;
  const height = maxZ - minZ + 1;
  const cells = width * height;
  const baseStats = { seed, cells: 0, options: 0, collapses: 0, backtracks: 0 };

  if (width < 1 || height < 1) {
    return { ok: false, placements: [], stats: { ...baseStats, reason: 'região inválida' } };
  }
  if (cells > WFC_MAX_REGION_CELLS) {
    return {
      ok: false,
      placements: [],
      stats: { ...baseStats, reason: `região demasiado grande (máx ${WFC_MAX_REGION_CELLS} células)` },
    };
  }

  // ── 1) opções ──
  const tileIds = [...(options.tileIds ?? wfcDefaultTileIds(registry))].sort();
  const opts: WfcOption[] = [];
  for (const id of tileIds) {
    const def = registry.get(id);
    if (!def) continue;
    const rots: readonly QuarterTurn[] =
      def.allowedRotations.length > 0 ? def.allowedRotations : [0, 90, 180, 270];
    for (const r of rots) {
      const view = registry.getRotatedView(id, r);
      if (view) opts.push({ tileId: id, rotation: r, view, weight: Math.max(1, def.weight ?? 1) });
    }
  }
  const n = opts.length;
  if (n === 0) {
    return { ok: false, placements: [], stats: { ...baseStats, reason: 'catálogo vazio' } };
  }

  // ── 2) matriz de compatibilidade por face (regras reais) ──
  const compat: Uint8Array[] = WFC_DIRS.map(() => new Uint8Array(n * n));
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      const va = opts[a].view;
      const vb = opts[b].view;
      for (let d = 0; d < 4; d++) {
        const dir = WFC_DIRS[d];
        const connsA = va.connectors.filter((c) => c.direction === dir);
        const connsB = vb.connectors.filter((c) => c.direction === getOppositeDirection6(dir));
        compat[d][a * n + b] = areFacesCompatible(connsA, connsB).compatible ? 1 : 0;
      }
    }
  }

  // ── 3) ondas iniciais + restrições das peças existentes ──
  const inBounds = (x: number, z: number): boolean =>
    x >= minX && x <= maxX && z >= minZ && z <= maxZ;
  const cellIndexOf = (x: number, z: number): number =>
    (z - minZ) * width + (x - minX);

  // células já ocupadas por instâncias existentes (dentro da região)
  const occupied = new Set<number>();
  for (const nb of neighbors) {
    const def = registry.get(nb.tileId);
    if (!def) continue;
    for (const c of getOccupiedWorldCells(nb.anchorCell, def.footprint, nb.rotation)) {
      if (c.y === y && inBounds(c.x, c.z)) occupied.add(cellIndexOf(c.x, c.z));
    }
  }

  const allOpts = Array.from({ length: n }, (_, i) => i);
  const waves: number[][] = Array.from({ length: cells }, () => [...allOpts]);

  const cellAnchor = (c: number): GridOffset => ({
    x: minX + (c % width),
    y,
    z: minZ + ((c / width) | 0),
  });

  const neighborViews = new Map<string, RotatedTileView>();
  for (const nb of neighbors) {
    const view = registry.getRotatedView(nb.tileId, nb.rotation);
    if (view) neighborViews.set(`${nb.anchorCell.x},${nb.anchorCell.y},${nb.anchorCell.z}`, view);
  }

  for (let c = 0; c < cells; c++) {
    if (occupied.has(c)) continue;
    const anchor = cellAnchor(c);
    // instâncias existentes que partilham FACE com a célula
    for (const nb of neighbors) {
      const nbView = neighborViews.get(
        `${nb.anchorCell.x},${nb.anchorCell.y},${nb.anchorCell.z}`,
      );
      if (!nbView) continue;
      let touches = false;
      for (const [dx, dy, dz] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 0, 1],
        [0, 0, -1],
        [0, 1, 0],
        [0, -1, 0],
      ]) {
        const cellsOfNb = getOccupiedWorldCells(
          nb.anchorCell,
          registry.get(nb.tileId)!.footprint,
          nb.rotation,
        );
        if (cellsOfNb.some((k) => k.x === anchor.x + dx && k.y === anchor.y + dy && k.z === anchor.z + dz)) {
          touches = true;
          break;
        }
      }
      if (!touches) continue;
      // regra REAL do motor para a fronteira
      waves[c] = waves[c].filter((o) =>
        validateAdjacentTiles(anchor, opts[o].view, nb.anchorCell, nbView).compatible,
      );
      if (waves[c].length === 0) break;
    }
  }

  // ── 4) núcleo ──
  const rng = createRng(seed);
  const outcome = solveWfcCore(
    { width, height, waves, compat, n, weights: opts.map((o) => o.weight) },
    rng,
    maxBacktracks,
  );
  const stats: WfcRegionStats = {
    seed,
    cells,
    options: n,
    collapses: outcome.collapseOrder.length,
    backtracks: outcome.backtracks,
    reason: outcome.reason,
  };
  if (!outcome.ok) return { ok: false, placements: [], stats };

  const placements: WfcPlacement[] = [];
  for (let c = 0; c < cells; c++) {
    if (occupied.has(c)) continue;
    const o = outcome.assigned[c];
    if (o < 0) continue;
    const anchor = cellAnchor(c);
    placements.push({
      instanceId: `wfc_${anchor.x}_${anchor.y}_${anchor.z}`,
      tileId: opts[o].tileId,
      anchor,
      rotation: opts[o].rotation,
    });
  }
  placements.sort((a, b) => a.instanceId.localeCompare(b.instanceId));
  return { ok: true, placements, stats };
}
