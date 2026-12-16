// ═══════════════════════════════════════════════════════════════════════════
// ILHA DO VENTO — mapa de teste "Sonic × Mario" construído SÓ com peças
// existentes do catálogo StarterTile (35 peças) e validado com o validador
// real do motor (validateTilePlacementInWorld) — nenhum sistema novo.
//
// Conceito de jogo (pedido do designer):
//   • começa tudo em RELVA (pradaria da ilha);
//   • há um circuito de CAMINHO de terra (momentum tipo Sonic);
//   • subem-se PEÇAS/PLATAFORMAS até ao topo (escalada tipo Mario);
//   • quem cai sai da ilha → respawn no ponto de partida (y < −10);
//   • no cume está o ENCAIXE (gameplay_socket_pad) — a meta.
//
// Geometria verificada contra os números reais do motor:
//   relva 0.5 m · passo 1.0 m · coluna de rocha +2.0 m · ilha +1.5 m
//   salto esfera ≈3.2 m / cubo ≈1.75 m → todos os degraus da rota ≤1.5 m.
// ═══════════════════════════════════════════════════════════════════════════

import { GridOccupancyMap } from '../core/Grid3D';
import type { TileRegistry } from '../core/TileRegistry';
import {
  createEmptyLevelAsset,
  type LevelAsset,
  type TileInstance,
} from '../schema/LevelAsset';
import type { QuarterTurn } from '../schema/TileConnector';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';
import { validateTilePlacementInWorld } from './DemoShowcaseBuilder';

interface SeedTile {
  tileId: string;
  x: number;
  y: number;
  z: number;
  rotation: QuarterTurn;
}

/**
 * Ponto da rota percorrida pelo jogador: célula + altura da superfície
 * pisável nessa célula (metros). Usado pelo teste de continuidade.
 */
export interface RoutePoint {
  x: number;
  y: number;
  z: number;
  top: number;
}

/** Células do circuito de caminho (anel interno da pradaria). */
function ringCells(): Set<string> {
  const ring = new Set<string>();
  for (let x = 4; x <= 11; x++) {
    ring.add(`${x},4`);
    ring.add(`${x},8`);
  }
  for (let z = 5; z <= 7; z++) {
    ring.add(`4,${z}`);
    ring.add(`11,${z}`);
  }
  return ring;
}

function buildSeeds(): SeedTile[] {
  const s: SeedTile[] = [];
  const push = (tileId: string, x: number, y: number, z: number, rotation: QuarterTurn = 0): void => {
    s.push({ tileId, x, y, z, rotation });
  };

  // ── 1. Pradaria de relva (interior x3..12, z3..9) ──────────────────────
  const ring = ringCells();
  const reserved = new Set<string>([
    '7,9', // spawn (checkpoint pad)
    '6,3', // escada (stepA/stepB empilhados)
    '7,6', // coluna de rocha (torre)
    '8,6',
  ]);
  for (let x = 3; x <= 12; x++) {
    for (let z = 3; z <= 9; z++) {
      if (ring.has(`${x},${z}`) || reserved.has(`${x},${z}`)) continue;
      push('grass_flat_1x1', x, 0, z, 0);
    }
  }

  // ── 2. Perímetro da ilha (bordas com queda para o vazio) ───────────────
  //  rotação0 = queda a sul; 90 = este; 180 = norte; 270 = oeste.
  push('grass_corner_outer_1x1', 2, 0, 2, 180); // cantos N+W / N+E / S+W / S+E
  push('grass_corner_outer_1x1', 13, 0, 2, 90);
  push('grass_corner_outer_1x1', 2, 0, 10, 270);
  push('grass_corner_outer_1x1', 13, 0, 10, 0);
  for (let x = 3; x <= 12; x++) push('grass_edge_1x1', x, 0, 2, 180); // norte
  for (let z = 3; z <= 9; z++) {
    push('grass_edge_1x1', 2, 0, z, 270); // oeste
    push('grass_edge_1x1', 13, 0, z, 90); // este
  }
  for (let x = 5; x <= 12; x++) push('grass_edge_1x1', x, 0, 10, 0); // sul
  // laguna surreal na borda sul (a água virada para o vazio, como na demo)
  push('water_shore_1x1', 3, 0, 10, 0);
  push('water_shore_1x1', 4, 0, 10, 0);

  // ── 3. Circuitos de caminho (anel; curvas calculadas face a face) ──────
  for (let x = 5; x <= 10; x++) {
    if (x === 7) continue; // (7,8) recebe o T
    push('dirt_path_1x1', x, 0, 8, 90);
  }
  for (let x = 5; x <= 10; x++) push('dirt_path_1x1', x, 0, 4, 90);
  for (let z = 5; z <= 7; z++) {
    push('dirt_path_1x1', 4, 0, z, 0);
    push('dirt_path_1x1', 11, 0, z, 0);
  }
  // curvas: rot0 liga N+E; rot90 N+W; rot180 S+W; rot270 S+E
  push('dirt_path_curve_1x1', 4, 0, 4, 270); // precisa E+S
  push('dirt_path_curve_1x1', 11, 0, 4, 180); // precisa W+S
  push('dirt_path_curve_1x1', 4, 0, 8, 0); // precisa N+E
  push('dirt_path_curve_1x1', 11, 0, 8, 90); // precisa N+W
  push('dirt_path_1x1', 7, 0, 8, 90); // reta E-W (estado final do plano de estradas)

  // ── 4. Ponto de partida ────────────────────────────────────────────────
  push('gameplay_checkpoint_pad_1x1', 7, 0, 9, 0);

  // ── 5. A escada (Mario) — peças sem conectores, empilhadas ─────────────
  push('platform_stone_step_1x1', 6, 0, 3, 0); // topo 1.0 m
  push('platform_stone_step_1x1', 6, 1, 3, 0); // topo 2.0 m (céu aberto)

  // ── 6. A torre — colunas de penhasco + praia flutuante + meta ──────────
  // coluna1 assenta na relva (y0, topo 2.0); coluna2 assenta na coluna1
  // (y2, topo 4.0); o encaixe coroa o topo (y4, topo 4.5).
  push('rock_cliff_wall_1x2x1', 7, 0, 6, 0);
  push('rock_cliff_wall_1x2x1', 8, 0, 6, 0);
  push('rock_cliff_wall_1x2x1', 7, 2, 6, 0);
  push('rock_cliff_wall_1x2x1', 8, 2, 6, 0);
  // praia flutuante (y3, topo 3.5): duas faixas a flanquear a torre.
  // As colunas só têm conectores nas faces N (topo rock_20) e S (foot
  // rock_05+grass_05 ao nível do piso) — por isso NADA de relva encosta
  // às laterais da coluna: a faixa ocupa x5..6 e x9..10, deixando x7..8
  // inteiramente livre (o vão por onde a torre sobe).
  for (let x = 5; x <= 10; x++) {
    if (x === 7 || x === 8) continue; // vão da torre (N/S incluídos)
    for (let z = 4; z <= 7; z++) {
      if (x === 6 && z === 5) continue; // degrau de acessos (stepC)
      push('grass_flat_1x1', x, 3, z, 0);
    }
  }
  push('platform_stone_step_1x1', 6, 3, 5, 0); // topo 4.0 m, céu aberto
  push('gameplay_socket_pad_1x1', 7, 4, 6, 0); // ⭐ META no topo da torre

  // ── 7. Estrada celeste sobre o vazio (topologia da demo deslocada) ─────
  push('road_straight_2x1x2', 15, 0, 2, 0);
  push('road_straight_2x1x2', 15, 0, 4, 0); // final: reta N-S (ramo E morria no vazio)
  push('road_ramp_up_2x1x2', 15, 0, 6, 0);
  push('road_straight_2x1x2', 18, 0, 4, 90); // final: orientação canónica E-W
  push('road_straight_2x1x2', 20, 0, 4, 90); // final: o T sem ramo é reta
  push('road_jump_ramp_2x1x2', 20, 0, 6, 0);
  push('road_straight_2x1x2', 22, 0, 4, 90); // final: curva sem W é reta

  // ── 8. Arquipélago SE: ilha → ponte → ilha grande → degraus no céu ─────
  push('platform_island_small_2x2x2', 14, 0, 11, 0);
  push('bridge_suspended_2x1x1', 16, 0, 11, 0);
  push('platform_island_large_3x2x3', 18, 0, 10, 0); // z = ponte.z − 1
  push('platform_stone_step_1x1', 21, 1, 14, 0);
  push('platform_stone_step_1x1', 22, 1, 14, 0);

  return s;
}

/**
 * Rota do jogador: spawn → circuito → escada → praia flutuante → meta.
 * Cada salto consecutivo tem subida ≤1.5 m e distância ≤5.5 m — dentro do
 * envelope do pior formato (cubo: salto ≈1.75 m, velocidade 9.8 m/s).
 */
export const WIND_ISLAND_ROUTE: RoutePoint[] = [
  { x: 7, y: 0, z: 9, top: 0.5 }, // spawn
  { x: 7, y: 0, z: 8, top: 0.5 }, // T do caminho
  { x: 8, y: 0, z: 8, top: 0.5 },
  { x: 11, y: 0, z: 8, top: 0.5 }, // curva SE
  { x: 11, y: 0, z: 7, top: 0.5 },
  { x: 11, y: 0, z: 5, top: 0.5 },
  { x: 11, y: 0, z: 4, top: 0.5 }, // curva NE
  { x: 10, y: 0, z: 4, top: 0.5 },
  { x: 10, y: 0, z: 5, top: 0.5 }, // entra na pradaria
  { x: 10, y: 0, z: 7, top: 0.5 },
  { x: 6, y: 0, z: 7, top: 0.5 }, // atravessa até à escada
  { x: 6, y: 0, z: 6, top: 0.5 },
  { x: 6, y: 0, z: 5, top: 0.5 },
  { x: 6, y: 0, z: 4, top: 0.5 }, // caminho norte
  { x: 6, y: 0, z: 3, top: 1.0 }, // stepA
  { x: 6, y: 1, z: 3, top: 2.0 }, // stepB (empilhado)
  { x: 6, y: 3, z: 4, top: 3.5 }, // praia flutuante
  { x: 6, y: 3, z: 5, top: 4.0 }, // stepC
  { x: 7, y: 4, z: 6, top: 4.5 }, // ⭐ meta (encaixe)
];

/**
 * Constrói o asset da Ilha do Vento. Lança erro se alguma peça violar
 * ocupação ou compatibilidade — o validador real do motor é a lei.
 */
export function createWindIslandLevelAsset(
  registry: TileRegistry = createStarterTileRegistry()
): LevelAsset {
  const asset = createEmptyLevelAsset('wind_island', 'Ilha do Vento · Subida ao Cume', 42019);
  const occupancy = new GridOccupancyMap(asset.gridSettings.dimensions);

  buildSeeds().forEach((seed, idx) => {
    const def = registry.get(seed.tileId);
    if (!def) throw new Error(`Ilha do Vento: peça desconhecida ${seed.tileId}`);
    const instanceId = `wi_${idx}_${seed.tileId}`;
    const check = validateTilePlacementInWorld(
      { tileId: seed.tileId, anchor: { x: seed.x, y: seed.y, z: seed.z }, rotation: seed.rotation },
      asset.instances,
      registry,
      occupancy
    );
    if (!check.occupancyOk || !check.compatibilityOk) {
      throw new Error(
        `Ilha do Vento inválida em ${seed.tileId} @ (${seed.x},${seed.y},${seed.z}) rot ${seed.rotation}: ${check.reasons.join(' | ')}`
      );
    }
    occupancy.reserve(instanceId, { x: seed.x, y: seed.y, z: seed.z }, def.footprint, seed.rotation);
    const inst: TileInstance = {
      instanceId,
      tileId: seed.tileId,
      anchorCell: { x: seed.x, y: seed.y, z: seed.z },
      rotation: seed.rotation,
      variantId: 'base',
      locked: false,
      origin: 'manual',
    };
    asset.instances.push(inst);
  });

  asset.validation = {
    valid: true,
    checkedAtIso: new Date().toISOString(),
    issues: [],
  };
  return asset;
}
