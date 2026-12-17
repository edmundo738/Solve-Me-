import type { Direction6, GridOffset, RoutePort, TileConnector } from '../schema/TileConnector';
import {
  DEFAULT_GRID_SETTINGS,
  getDirectionVector,
  getOppositeDirection6,
  gridToWorldAnchor,
  type GridSettings,
} from './Grid3D';
import type { RotatedTileView } from './TileRotation';

export interface CompatibilityOptions {
  elevationTolerance: number;
  widthTolerance: number;
  routePosTolerance: number;
  routeAlignmentDotMax: number;
}

export const DEFAULT_COMPATIBILITY_OPTIONS: CompatibilityOptions = {
  elevationTolerance: 0.05,
  widthTolerance: 0.25,
  routePosTolerance: 0.15,
  routeAlignmentDotMax: -0.92,
};

export interface ConnectorCompatibilityResult {
  compatible: boolean;
  reason?: string;
}

function hasSharedCompatibilityTag(a: TileConnector, b: TileConnector): boolean {
  if (a.compatibilityTags.length === 0 && b.compatibilityTags.length === 0) {
    return a.profile === b.profile;
  }
  const setB = new Set(b.compatibilityTags);
  return a.compatibilityTags.some((t) => setB.has(t));
}

function canConnectorTypesConnect(a: TileConnector, b: TileConnector): boolean {
  if (a.connectorType === b.connectorType) return true;
  const pair = [a.connectorType, b.connectorType].sort().join('+');
  // Pares válidos entre famílias compatíveis
  return (
    pair === 'bridge+platform' ||
    pair === 'bridge+road' ||
    pair === 'cliff+terrain' ||
    pair === 'air+cliff' ||
    pair === 'air+platform' ||
    pair === 'air+terrain'
  );
}

/**
 * Verifica compatibilidade recíproca entre dois conectores em faces opostas.
 * Os perfis de borda são amostrados olhando para fora da face [esq, centro, dir],
 * logo A.samples[i] deve coincidir com B.samples[2 - i].
 */
export function areConnectorsCompatible(
  a: TileConnector,
  b: TileConnector,
  options: CompatibilityOptions = DEFAULT_COMPATIBILITY_OPTIONS
): ConnectorCompatibilityResult {
  if (b.direction !== getOppositeDirection6(a.direction)) {
    return {
      compatible: false,
      reason: `Direções não opostas (${a.direction} vs ${b.direction})`,
    };
  }

  if (!canConnectorTypesConnect(a, b)) {
    return {
      compatible: false,
      reason: `Tipos incompatíveis (${a.connectorType} vs ${b.connectorType})`,
    };
  }

  if (a.profile !== b.profile && !hasSharedCompatibilityTag(a, b)) {
    return {
      compatible: false,
      reason: `Perfis/tags incompatíveis (${a.profile} vs ${b.profile})`,
    };
  }

  if (Math.abs(a.elevationOffset - b.elevationOffset) > options.elevationTolerance) {
    return {
      compatible: false,
      reason: `Desnível de encaixe (${a.elevationOffset}m vs ${b.elevationOffset}m)`,
    };
  }

  if (Math.abs(a.width - b.width) > options.widthTolerance) {
    return {
      compatible: false,
      reason: `Largura incompatível (${a.width}m vs ${b.width}m)`,
    };
  }

  // Compara perfil de altura sub-métrico da borda (espelhado entre faces opostas)
  if (a.edgeProfile.shape !== 'open_air' && b.edgeProfile.shape !== 'open_air') {
    for (let i = 0; i < 3; i++) {
      const diff = Math.abs(a.edgeProfile.samples[i] - b.edgeProfile.samples[2 - i]);
      if (diff > options.elevationTolerance) {
        return {
          compatible: false,
          reason: `Descontinuidade na borda no ponto ${i} (${a.edgeProfile.samples[i]}m vs ${b.edgeProfile.samples[2 - i]}m)`,
        };
      }
    }
  } else if (
    (a.edgeProfile.shape === 'open_air' && a.required) ||
    (b.edgeProfile.shape === 'open_air' && b.required)
  ) {
    return {
      compatible: false,
      reason: 'Conector obrigatório não pode terminar em espaço vazio (open_air)',
    };
  }

  return { compatible: true };
}

export interface NeighborValidationResult {
  compatible: boolean;
  checkedFaces: number;
  failures: string[];
}

/**
 * Verifica todas as faces adjacentes partilhadas entre dois módulos posicionados (inclusive multi-célula).
 */
/**
 * Regra de uma FACE partilhada (uma célula de cada lado) — a MESMA lógica
 * dentro de validateAdjacentTiles, extraída para o WFC (MISSÃO WFC) reutilizar
 * as regras reais sem as reescrever:
 *   * nenhum lado tem conectores → OK (ambos fechados);
 *   * um lado vazio → falha só se o lado presente for OBRIGATÓRIO (regra do ar);
 *   * senão ≥1 par de conectores compatível (perfil/tags/espeelho/altura…).
 * Nota: para peças multi-célula o validador completo continua a ser a fonte;
 * esta função é o equivalente de face para candidatos 1×1×1 (WFC).
 */
export function areFacesCompatible(
  connsA: readonly TileConnector[],
  connsB: readonly TileConnector[],
  options: CompatibilityOptions = DEFAULT_COMPATIBILITY_OPTIONS
): { compatible: boolean; reason?: string } {
  if (connsA.length === 0 && connsB.length === 0) {
    return { compatible: true };
  }
  if (connsA.length === 0 || connsB.length === 0) {
    const present = connsA.length > 0 ? connsA : connsB;
    if (present.some((c) => c.required)) {
      return { compatible: false, reason: 'Conector obrigatório sem par na face' };
    }
    return { compatible: true };
  }
  const reasons: string[] = [];
  for (const ca of connsA) {
    for (const cb of connsB) {
      const res = areConnectorsCompatible(ca, cb, options);
      if (res.compatible) return { compatible: true };
      if (res.reason) reasons.push(res.reason);
    }
  }
  return { compatible: false, reason: reasons[0] ?? 'sem par válido' };
}

export function validateAdjacentTiles(
  anchorA: GridOffset,
  viewA: RotatedTileView,
  anchorB: GridOffset,
  viewB: RotatedTileView,
  options: CompatibilityOptions = DEFAULT_COMPATIBILITY_OPTIONS
): NeighborValidationResult {
  const failures: string[] = [];
  let checkedFaces = 0;

  const worldCellsB = new Map<string, GridOffset>();
  for (const offB of viewB.occupiedLocalCells) {
    const wc = { x: anchorB.x + offB.x, y: anchorB.y + offB.y, z: anchorB.z + offB.z };
    worldCellsB.set(`${wc.x},${wc.y},${wc.z}`, offB);
  }

  const dirs: Direction6[] = ['+x', '-x', '+y', '-y', '+z', '-z'];

  for (const offA of viewA.occupiedLocalCells) {
    const wcA = { x: anchorA.x + offA.x, y: anchorA.y + offA.y, z: anchorA.z + offA.z };
    for (const dir of dirs) {
      const step = getDirectionVector(dir);
      const targetKey = `${wcA.x + step.x},${wcA.y + step.y},${wcA.z + step.z}`;
      const localOffB = worldCellsB.get(targetKey);
      if (!localOffB) continue;

      checkedFaces++;
      const oppDir = getOppositeDirection6(dir);

      const connsA = viewA.connectors.filter(
        (c) =>
          c.localCell.x === offA.x &&
          c.localCell.y === offA.y &&
          c.localCell.z === offA.z &&
          c.direction === dir
      );
      const connsB = viewB.connectors.filter(
        (c) =>
          c.localCell.x === localOffB.x &&
          c.localCell.y === localOffB.y &&
          c.localCell.z === localOffB.z &&
          c.direction === oppDir
      );

      if (connsA.length === 0 && connsB.length === 0) {
        continue;
      }

      if (connsA.length === 0 || connsB.length === 0) {
        const reqA = connsA.some((c) => c.required);
        const reqB = connsB.some((c) => c.required);
        if (reqA || reqB) {
          failures.push(
            `Conector obrigatório sem par na face ${dir} da célula (${wcA.x},${wcA.y},${wcA.z})`
          );
        }
        continue;
      }

      // Pelo menos um par compatível deve existir nessa face partilhada
      let matched = false;
      const reasons: string[] = [];
      for (const ca of connsA) {
        for (const cb of connsB) {
          const res = areConnectorsCompatible(ca, cb, options);
          if (res.compatible) {
            matched = true;
            break;
          } else if (res.reason) {
            reasons.push(res.reason);
          }
        }
        if (matched) break;
      }
      if (!matched) {
        failures.push(
          `Incompatibilidade em (${wcA.x},${wcA.y},${wcA.z}) face ${dir}: ${reasons[0] ?? 'sem par válido'}`
        );
      }
    }
  }

  return {
    compatible: failures.length === 0,
    checkedFaces,
    failures,
  };
}

export interface RoutePortLinkResult {
  connected: boolean;
  distanceMeters: number;
  directionDot: number;
  reason?: string;
}

/**
 * Verifica continuidade geométrica entre duas Route Ports no espaço mundial (posição, elevação, largura e direção oposta).
 */
export function areRoutePortsConnected(
  portA: RoutePort,
  anchorA: GridOffset,
  portB: RoutePort,
  anchorB: GridOffset,
  gridSettings: GridSettings = DEFAULT_GRID_SETTINGS,
  options: CompatibilityOptions = DEFAULT_COMPATIBILITY_OPTIONS
): RoutePortLinkResult {
  const worldAnchorA = gridToWorldAnchor(anchorA, gridSettings);
  const worldAnchorB = gridToWorldAnchor(anchorB, gridSettings);

  const posA = {
    x: worldAnchorA.x + portA.localPos.x,
    y: worldAnchorA.y + portA.localPos.y,
    z: worldAnchorA.z + portA.localPos.z,
  };
  const posB = {
    x: worldAnchorB.x + portB.localPos.x,
    y: worldAnchorB.y + portB.localPos.y,
    z: worldAnchorB.z + portB.localPos.z,
  };

  const distanceMeters = Math.hypot(posA.x - posB.x, posA.y - posB.y, posA.z - posB.z);
  const directionDot =
    portA.directionXZ.x * portB.directionXZ.x + portA.directionXZ.z * portB.directionXZ.z;

  if (distanceMeters > options.routePosTolerance) {
    return {
      connected: false,
      distanceMeters,
      directionDot,
      reason: `RoutePorts afastadas (${distanceMeters.toFixed(2)}m > ${options.routePosTolerance}m)`,
    };
  }

  if (directionDot > options.routeAlignmentDotMax) {
    return {
      connected: false,
      distanceMeters,
      directionDot,
      reason: `Direções de saída não confrontantes (dot=${directionDot.toFixed(2)})`,
    };
  }

  if (Math.abs(portA.widthMeters - portB.widthMeters) > options.widthTolerance) {
    return {
      connected: false,
      distanceMeters,
      directionDot,
      reason: `Larguras de estrada incompatíveis (${portA.widthMeters}m vs ${portB.widthMeters}m)`,
    };
  }

  return { connected: true, distanceMeters, directionDot };
}
