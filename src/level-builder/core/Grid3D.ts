import type { Vec3Data } from '../schema/SurfaceProfile';
import type { Direction6, GridOffset, QuarterTurn } from '../schema/TileConnector';
import type { GridFootprint } from '../schema/TileDefinition';

export interface GridDimensions {
  x: number;
  y: number;
  z: number;
}

export interface GridSettings {
  /** 1 unidade Three.js = 1 metro. Padrão estrutural Solve-Me: 2m × 1m × 2m. */
  cellSize: Vec3Data;
  /** Subdivisão vertical configurável para declives e degraus intermédios (0,25m / 0,5m / 1,0m). */
  subdivisionY: 0.25 | 0.5 | 1.0;
  /** Origem no espaço do mundo da célula (0, 0, 0). */
  origin: Vec3Data;
  /** Dimensões da grelha em células inteiras. */
  dimensions: GridDimensions;
}

export const DEFAULT_GRID_SETTINGS: GridSettings = {
  cellSize: { x: 2, y: 1, z: 2 },
  subdivisionY: 0.25,
  origin: { x: 0, y: 0, z: 0 },
  dimensions: { x: 32, y: 16, z: 32 },
};

const OPPOSITE_DIR: Record<Direction6, Direction6> = {
  '+x': '-x',
  '-x': '+x',
  '+y': '-y',
  '-y': '+y',
  '+z': '-z',
  '-z': '+z',
};

const DIR_VEC: Record<Direction6, GridOffset> = {
  '+x': { x: 1, y: 0, z: 0 },
  '-x': { x: -1, y: 0, z: 0 },
  '+y': { x: 0, y: 1, z: 0 },
  '-y': { x: 0, y: -1, z: 0 },
  '+z': { x: 0, y: 0, z: 1 },
  '-z': { x: 0, y: 0, z: -1 },
};

export function getOppositeDirection6(dir: Direction6): Direction6 {
  return OPPOSITE_DIR[dir];
}

export function getDirectionVector(dir: Direction6): GridOffset {
  return DIR_VEC[dir];
}

export function normalizeQuarterTurn(deg: number): QuarterTurn {
  const m = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return m as QuarterTurn;
}

export function quarterTurnToRadians(deg: QuarterTurn): number {
  return (deg * Math.PI) / 180;
}

/**
 * Rotaciona um vetor 2D no plano XZ ao redor do eixo +Y (regra da mão direita, igual a Three.js rotation.y).
 * x' = x * cos(θ) + z * sin(θ)
 * z' = -x * sin(θ) + z * cos(θ)
 */
export function rotateXZ(x: number, z: number, rotation: QuarterTurn): { x: number; z: number } {
  switch (rotation) {
    case 0:
      return { x, z };
    case 90:
      return { x: z, z: -x };
    case 180:
      return { x: -x, z: -z };
    case 270:
      return { x: -z, z: x };
  }
}

export function rotateVec3Y(v: Vec3Data, rotation: QuarterTurn): Vec3Data {
  const xz = rotateXZ(v.x, v.z, rotation);
  return { x: xz.x, y: v.y, z: xz.z };
}

export function rotateGridOffset(offset: GridOffset, rotation: QuarterTurn): GridOffset {
  const xz = rotateXZ(offset.x, offset.z, rotation);
  return {
    x: xz.x === 0 ? 0 : xz.x,
    y: offset.y,
    z: xz.z === 0 ? 0 : xz.z,
  };
}

export function rotateDirection6(dir: Direction6, rotation: QuarterTurn): Direction6 {
  if (dir === '+y' || dir === '-y' || rotation === 0) return dir;
  const v = DIR_VEC[dir];
  const r = rotateGridOffset(v, rotation);
  if (r.x === 1) return '+x';
  if (r.x === -1) return '-x';
  if (r.z === 1) return '+z';
  return '-z';
}

/**
 * Enumera os offsets locais ocupados pela footprint após rotação ao redor da célula âncora (0,0,0).
 */
export function getRotatedFootprintOffsets(
  footprint: GridFootprint,
  rotation: QuarterTurn
): GridOffset[] {
  const cells: GridOffset[] = [];
  for (let ox = 0; ox < footprint.x; ox++) {
    for (let oy = 0; oy < footprint.y; oy++) {
      for (let oz = 0; oz < footprint.z; oz++) {
        cells.push(rotateGridOffset({ x: ox, y: oy, z: oz }, rotation));
      }
    }
  }
  return cells;
}

export function getOccupiedWorldCells(
  anchor: GridOffset,
  footprint: GridFootprint,
  rotation: QuarterTurn
): GridOffset[] {
  return getRotatedFootprintOffsets(footprint, rotation).map((off) => ({
    x: anchor.x + off.x,
    y: anchor.y + off.y,
    z: anchor.z + off.z,
  }));
}

/**
 * Converte célula estrutural para a posição mundial do pivô (centro XZ da célula âncora, base Y = 0 local).
 */
export function gridToWorldAnchor(cell: GridOffset, settings: GridSettings = DEFAULT_GRID_SETTINGS): Vec3Data {
  return {
    x: settings.origin.x + (cell.x + 0.5) * settings.cellSize.x,
    y: settings.origin.y + cell.y * settings.cellSize.y,
    z: settings.origin.z + (cell.z + 0.5) * settings.cellSize.z,
  };
}

export function worldToGridCell(world: Vec3Data, settings: GridSettings = DEFAULT_GRID_SETTINGS): GridOffset {
  return {
    x: Math.floor((world.x - settings.origin.x) / settings.cellSize.x),
    y: Math.floor((world.y - settings.origin.y) / settings.cellSize.y),
    z: Math.floor((world.z - settings.origin.z) / settings.cellSize.z),
  };
}

export function snapVerticalSubdivision(yMeters: number, subdivisionY: 0.25 | 0.5 | 1.0): number {
  return Math.round(yMeters / subdivisionY) * subdivisionY;
}

export function isCellInBounds(cell: GridOffset, dims: GridDimensions): boolean {
  return (
    cell.x >= 0 &&
    cell.x < dims.x &&
    cell.y >= 0 &&
    cell.y < dims.y &&
    cell.z >= 0 &&
    cell.z < dims.z
  );
}

export function cellKey(cell: GridOffset): string {
  return `${cell.x},${cell.y},${cell.z}`;
}

export interface OccupancyRecord {
  instanceId: string;
  anchor: GridOffset;
  cells: GridOffset[];
}

/**
 * Mapa de ocupação atómica para módulos uni-célula e multi-célula.
 * Garante que nenhuma célula seja parcialmente ocupada nem libertada pela metade durante backtracking.
 */
export class GridOccupancyMap {
  private readonly cellToInstance = new Map<string, string>();
  private readonly instances = new Map<string, OccupancyRecord>();

  constructor(public readonly dimensions: GridDimensions) {}

  public canPlace(
    anchor: GridOffset,
    footprint: GridFootprint,
    rotation: QuarterTurn,
    ignoreInstanceId?: string
  ): { ok: boolean; reason?: string; conflictingCell?: GridOffset; conflictingInstanceId?: string } {
    const cells = getOccupiedWorldCells(anchor, footprint, rotation);
    for (const c of cells) {
      if (!isCellInBounds(c, this.dimensions)) {
        return {
          ok: false,
          reason: `Célula (${c.x},${c.y},${c.z}) fora dos limites da grelha`,
          conflictingCell: c,
        };
      }
      const existingId = this.cellToInstance.get(cellKey(c));
      if (existingId && existingId !== ignoreInstanceId) {
        return {
          ok: false,
          reason: `Sobreposição com instância "${existingId}" na célula (${c.x},${c.y},${c.z})`,
          conflictingCell: c,
          conflictingInstanceId: existingId,
        };
      }
    }
    return { ok: true };
  }

  public reserve(
    instanceId: string,
    anchor: GridOffset,
    footprint: GridFootprint,
    rotation: QuarterTurn
  ): boolean {
    if (this.instances.has(instanceId)) {
      throw new Error(`Instância "${instanceId}" já está reservada no GridOccupancyMap`);
    }
    const check = this.canPlace(anchor, footprint, rotation);
    if (!check.ok) return false;

    const cells = getOccupiedWorldCells(anchor, footprint, rotation);
    for (const c of cells) {
      this.cellToInstance.set(cellKey(c), instanceId);
    }
    this.instances.set(instanceId, { instanceId, anchor: { ...anchor }, cells });
    return true;
  }

  public release(instanceId: string): GridOffset[] {
    const record = this.instances.get(instanceId);
    if (!record) return [];
    for (const c of record.cells) {
      const k = cellKey(c);
      if (this.cellToInstance.get(k) === instanceId) {
        this.cellToInstance.delete(k);
      }
    }
    this.instances.delete(instanceId);
    return record.cells;
  }

  public getOccupantAt(cell: GridOffset): string | null {
    return this.cellToInstance.get(cellKey(cell)) ?? null;
  }

  public getRecord(instanceId: string): OccupancyRecord | undefined {
    return this.instances.get(instanceId);
  }

  public getReservedInstanceIds(): string[] {
    return Array.from(this.instances.keys());
  }

  public get occupiedCellCount(): number {
    return this.cellToInstance.size;
  }

  public clear(): void {
    this.cellToInstance.clear();
    this.instances.clear();
  }
}

/**
 * Determina as faces exteriores de uma footprint rotacionada (excluindo faces internas entre células do mesmo módulo).
 */
export function getExteriorBoundaryFaces(
  footprint: GridFootprint,
  rotation: QuarterTurn
): Array<{ localCell: GridOffset; direction: Direction6 }> {
  const offsets = getRotatedFootprintOffsets(footprint, rotation);
  const occupied = new Set(offsets.map(cellKey));
  const dirs: Direction6[] = ['+x', '-x', '+y', '-y', '+z', '-z'];
  const result: Array<{ localCell: GridOffset; direction: Direction6 }> = [];

  for (const cell of offsets) {
    for (const dir of dirs) {
      const d = DIR_VEC[dir];
      const neighbor = { x: cell.x + d.x, y: cell.y + d.y, z: cell.z + d.z };
      if (!occupied.has(cellKey(neighbor))) {
        result.push({ localCell: cell, direction: dir });
      }
    }
  }
  return result;
}
