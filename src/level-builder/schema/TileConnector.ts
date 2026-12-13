import type { Vec3Data } from './SurfaceProfile';

/** 6 direções cardeais no espaço da grelha 3D (1 unidade = 1 metro). */
export type Direction6 = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';

/** Rotações discretas ao redor do eixo vertical +Y (regra da mão direita). */
export type QuarterTurn = 0 | 90 | 180 | 270;

export type ConnectorType =
  | 'terrain'
  | 'road'
  | 'cliff'
  | 'platform'
  | 'bridge'
  | 'wall'
  | 'air';

export type EdgeShapeProfile =
  | 'flat'
  | 'slope_up'
  | 'slope_down'
  | 'cliff_wall'
  | 'road_bed'
  | 'bridge_deck'
  | 'open_air';

/**
 * Amostragem de altura da borda [esquerda, centro, direita] em metros relativos à base local (Y = 0),
 * observando para fora da face do conector. Garante alinhamento sub-métrico (0,25m / 0,5m) entre peças vizinhas.
 */
export interface EdgeHeightProfile {
  shape: EdgeShapeProfile;
  samples: readonly [number, number, number];
}

export interface GridOffset {
  x: number;
  y: number;
  z: number;
}

/**
 * Conector físico numa face exterior de uma célula do módulo.
 */
export interface TileConnector {
  id: string;
  /** Célula local ocupada dentro da footprint (padrão {x:0, y:0, z:0}). */
  localCell: GridOffset;
  direction: Direction6;
  connectorType: ConnectorType;
  profile: string;
  /** Elevação sub-métrica da superfície de encaixe em metros relativos à base do módulo. */
  elevationOffset: number;
  width: number;
  edgeProfile: EdgeHeightProfile;
  compatibilityTags: string[];
  required: boolean;
}

/**
 * Porta topológica de percurso (Route Port) para estradas, curvas, cruzamentos, rampas e pontes.
 * Permite múltiplas ligações com posição, direção, tangente e banking independentes da grelha base.
 */
export interface RoutePort {
  id: string;
  /** Posição local da porta em metros relativos ao pivô base do módulo (centro XZ da célula âncora). */
  localPos: Vec3Data;
  /** Direção horizontal de saída normalizada (no plano XZ). */
  directionXZ: { x: number; z: number };
  /** Tangente 3D unitária de saída (inclui inclinação de rampa). */
  tangent: Vec3Data;
  elevationMeters: number;
  widthMeters: number;
  bankingRad: number;
  intendedSpeedMetersPerSec: number;
  bidirectional: boolean;
  /** Ligações internas válidas para outras portas do mesmo módulo (topologia de curva/cruzamento). */
  connectsToPortIds: string[];
}
