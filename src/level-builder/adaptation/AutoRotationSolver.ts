import type { GridOccupancyMap } from '../core/Grid3D';
import type { TileRegistry } from '../core/TileRegistry';
import type { TileInstance } from '../schema/LevelAsset';
import type { GridOffset, QuarterTurn } from '../schema/TileConnector';
import {
  validateTilePlacementInWorld,
  type PlacementCheckResult,
} from '../dev/DemoShowcaseBuilder';

/**
 * MISSION 01 — Spatial Understanding / Auto-Snap.
 *
 * O utilizador não deve ter de carregar repetidamente em R para encontrar a
 * orientação correta. Dada uma colocação que NÃO encaixa com a rotação atual,
 * este resolvedor pesquisa as rotações cardeais permitidas pela peça e devolve
 * a primeira (na ordem de preferência) que valida:
 *
 *   1. ocupação da grelha (sem sobreposição, dentro dos limites);
 *   2. compatibilidade de conectores com os vizinhos (modo estrito).
 *
 * Regras de determinismo e controlo manual:
 *   - A rotação atual é sempre testada primeiro e é preservada se for válida
 *     (a auto-rotação só intervém quando a colocação atual está bloqueada);
 *   - A mesma entrada produz sempre a mesma saída (ordem fixa 0→90→180→270);
 *   - `preferMoreConnections` (default off) permite, opcional, upgrade para a
 *     rotação que estabelece mais faces ligadas — nunca abaixo da atual.
 */

export interface AutoRotationParams {
  tileId: string;
  anchor: GridOffset;
  currentRotation: QuarterTurn;
  existing: TileInstance[];
  registry: TileRegistry;
  occupancy: GridOccupancyMap;
  /** Instância a ignorar (edição de uma peça existente). */
  ignoreInstanceId?: string;
  /** Espelho do gate `strictConnectors` do motor: valida conectores ou só ocupação. */
  requireConnectors?: boolean;
  /** Permite trocar uma rotação válida por outra com mais faces ligadas. */
  preferMoreConnections?: boolean;
}

export interface AutoRotationSolution {
  /** Rotação a aplicar (a atual quando não há solução melhor). */
  rotation: QuarterTurn;
  /** Resultado de validação completo da rotação escolhida. */
  check: PlacementCheckResult;
  /** true quando a rotação atual era inválida e outra foi encontrada (ou upgrade). */
  autoRotated: boolean;
  /** true quando a rotação atual já era válida (controlo manual preservado). */
  currentWasValid: boolean;
  /** Rotações testadas, atual primeiro (ordem determinística). */
  tested: QuarterTurn[];
}

const CARDINAL: QuarterTurn[] = [0, 90, 180, 270];

export function solveAutoRotation(params: AutoRotationParams): AutoRotationSolution {
  const requireConnectors = params.requireConnectors ?? true;
  const isAllowed = (check: PlacementCheckResult): boolean =>
    requireConnectors ? check.canPlace : check.occupancyOk;

  const def = params.registry.get(params.tileId);
  const allowedRotations: QuarterTurn[] =
    def && def.allowedRotations.length > 0 ? def.allowedRotations : CARDINAL;

  // Ordem: rotação atual primeiro, depois as permitidas pela peça (0→90→180→270).
  const order: QuarterTurn[] = [
    params.currentRotation,
    ...allowedRotations.filter((r) => r !== params.currentRotation),
  ];

  const tested: QuarterTurn[] = [];
  let currentCheck: PlacementCheckResult | null = null;
  let best: { rotation: QuarterTurn; check: PlacementCheckResult } | null = null;

  for (const rotation of order) {
    const check = validateTilePlacementInWorld(
      { tileId: params.tileId, anchor: params.anchor, rotation },
      params.existing,
      params.registry,
      params.occupancy,
      params.ignoreInstanceId
    );
    tested.push(rotation);
    if (rotation === params.currentRotation) currentCheck = check;
    if (!isAllowed(check)) continue;

    if (!best) {
      best = { rotation, check };
      // Sem caça a mais ligações: a primeira ordem de preferência vence.
      if (!params.preferMoreConnections) break;
      continue;
    }
    if (params.preferMoreConnections && check.checkedFaces > best.check.checkedFaces) {
      best = { rotation, check };
    }
  }

  if (!best) {
    // Nenhuma rotação é válida — devolve a atual com as suas razões para o
    // chamador mostrar o bloqueio (nunca inventa uma solução inválida).
    return {
      rotation: params.currentRotation,
      check:
        currentCheck ??
        ({
          canPlace: false,
          occupancyOk: false,
          compatibilityOk: false,
          checkedFaces: 0,
          reasons: ['Peça desconhecida ou sem rotações permitidas'],
        } satisfies PlacementCheckResult),
      autoRotated: false,
      currentWasValid: false,
      tested,
    };
  }

  return {
    rotation: best.rotation,
    check: best.check,
    autoRotated: best.rotation !== params.currentRotation,
    currentWasValid: currentCheck !== null && isAllowed(currentCheck),
    tested,
  };
}
