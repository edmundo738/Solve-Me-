/**
 * MISSÃO AUTORIDADE DO DESIGNER — regras puras (audit P1):
 *  - `locked` / `lockedCells` passam a ter comportamento (antes eram só dados);
 *  - reconstrução de nível reporta descartes em vez de os engolir;
 *  - histórico de desfazer/refazer (pilha com limite).
 * Sem THREE nem DOM — testável em vitest (environment node).
 */
import type { GridOccupancyMap } from '../core/Grid3D';
import type { TileRegistry } from '../core/TileRegistry';
import type { TileInstance } from '../schema/LevelAsset';
import type { GridOffset } from '../schema/TileConnector';

/** A célula está na lista de células bloqueadas do designer? (lockedCells) */
export function isCellLocked(cells: readonly GridOffset[], cell: GridOffset): boolean {
  return cells.some((c) => c.x === cell.x && c.y === cell.y && c.z === cell.z);
}

/** Pode apagar/remover esta instância? Peças `locked` são intocáveis. */
export function canEraseInstance(
  inst: TileInstance | undefined,
): { ok: boolean; reason?: string } {
  if (!inst) return { ok: true };
  if (inst.locked) {
    return { ok: false, reason: '🔒 Peça bloqueada — prima L (ou 🔒) para desbloquear' };
  }
  return { ok: true };
}

/** Limpar o mapa mantém as peças que o designer bloqueou. */
export function partitionLockedForClear(instances: readonly TileInstance[]): {
  keep: TileInstance[];
  removed: number;
} {
  const keep = instances.filter((i) => i.locked);
  return { keep, removed: instances.length - keep.length };
}

export interface RebuildDrop {
  tileId: string;
  cell: GridOffset;
  reason: 'id_desconhecido' | 'ocupacao';
}

/**
 * Reconstrói a validade das instâncias contra o registo e a ocupação.
 * Devolve as válidas (já reservadas na ocupação) e o relatório de descartes —
 * nada é removido em silêncio.
 */
export function reconcileInstances(
  instances: readonly TileInstance[],
  registry: TileRegistry,
  occupancy: GridOccupancyMap,
): { valid: TileInstance[]; drops: RebuildDrop[] } {
  const valid: TileInstance[] = [];
  const drops: RebuildDrop[] = [];
  for (const inst of instances) {
    const def = registry.get(inst.tileId);
    if (!def) {
      drops.push({ tileId: inst.tileId, cell: { ...inst.anchorCell }, reason: 'id_desconhecido' });
      continue;
    }
    if (!occupancy.reserve(inst.instanceId, inst.anchorCell, def.footprint, inst.rotation)) {
      drops.push({ tileId: inst.tileId, cell: { ...inst.anchorCell }, reason: 'ocupacao' });
      continue;
    }
    valid.push(inst);
  }
  return { valid, drops };
}

/** Pilha de desfazer/refazer sobre serializações do LevelAsset. */
export class HistoryStack {
  private undoStack: string[] = [];
  private redoStack: string[] = [];

  constructor(private readonly max = 50) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  push(state: string): void {
    this.undoStack.push(state);
    if (this.undoStack.length > this.max) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Devolve o estado anterior e arquiva o atual para o redo; null se vazio. */
  undo(current: string): string | null {
    const prev = this.undoStack.pop();
    if (prev === undefined) return null;
    this.redoStack.push(current);
    return prev;
  }

  /** Devolve o estado refeito; null se não há redo pendente. */
  redo(current: string): string | null {
    const next = this.redoStack.pop();
    if (next === undefined) return null;
    this.undoStack.push(current);
    return next;
  }
}
