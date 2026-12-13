import type { Vec3Data } from '../schema/SurfaceProfile';
import type { GridOffset } from '../schema/TileConnector';

export type DecorationKind = 'grass_tuft' | 'pebble' | 'small_crystal';

export interface DecorationPlacement {
  kind: DecorationKind;
  position: Vec3Data;
  rotationYRad: number;
  scale: number;
  colorTintHex: number;
}

/** Hash determinístico rápido (SplitMix32-like) para scatter sem estado global. */
function hashCoords(seed: number, x: number, y: number, z: number, index: number): number {
  let h = (seed ^ (x * 374761393) ^ (y * 668265263) ^ (z * 2147483647) ^ (index * 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/**
 * Passagem determinística de decoração (Nível 4) — separada do WFC estrutural.
 * Nunca gera colisores pesados nem decorações em estradas ou água.
 */
export function generateTileDecorations(params: {
  seed: number;
  cell: GridOffset;
  tileId: string;
  worldCenter: Vec3Data;
  surfaceHeight: number;
  density: number;
}): DecorationPlacement[] {
  const { seed, cell, tileId, worldCenter, surfaceHeight, density } = params;
  if (
    tileId.includes('road') ||
    tileId.includes('water') ||
    tileId.includes('bridge') ||
    tileId.includes('gameplay') ||
    density <= 0.01
  ) {
    return [];
  }

  const out: DecorationPlacement[] = [];
  const maxItems = tileId.includes('grass') ? 5 : 3;
  const count = Math.round(maxItems * Math.min(1, Math.max(0, density)));

  for (let i = 0; i < count; i++) {
    const rx = hashCoords(seed, cell.x, cell.y, cell.z, i * 4 + 0) - 0.5;
    const rz = hashCoords(seed, cell.x, cell.y, cell.z, i * 4 + 1) - 0.5;
    const rRot = hashCoords(seed, cell.x, cell.y, cell.z, i * 4 + 2) * Math.PI * 2;
    const rKind = hashCoords(seed, cell.x, cell.y, cell.z, i * 4 + 3);

    let kind: DecorationKind = 'pebble';
    let tint = 0x8f8070;
    if (tileId.includes('grass') && rKind < 0.78) {
      kind = 'grass_tuft';
      tint = rKind < 0.4 ? 0x7ab855 : 0x94c65f;
    } else if (tileId.includes('rock') && rKind > 0.86) {
      kind = 'small_crystal';
      tint = 0x4e6bbf;
    }

    out.push({
      kind,
      position: {
        x: worldCenter.x + rx * 1.35,
        y: worldCenter.y + surfaceHeight,
        z: worldCenter.z + rz * 1.35,
      },
      rotationYRad: rRot,
      scale: 0.75 + (rKind * 0.45),
      colorTintHex: tint,
    });
  }

  return out;
}
