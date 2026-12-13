import type { ShapeForm } from '../../game/types';
import type { SurfaceProfile, Vec3Data } from './SurfaceProfile';
import type { QuarterTurn, RoutePort, TileConnector } from './TileConnector';

export type TileCategory =
  | 'terrain_grass'
  | 'terrain_dirt'
  | 'terrain_rock'
  | 'transition'
  | 'road'
  | 'ramp'
  | 'bridge'
  | 'floating_platform'
  | 'gameplay'
  | 'decoration';

export interface GridFootprint {
  /** Quantidade de células estruturais inteiras (>= 1) em cada eixo antes da rotação. */
  x: number;
  y: number;
  z: number;
}

export type TileColliderKind =
  | 'box'
  | 'analytic_slope'
  | 'spline_road'
  | 'cliff_wall'
  | 'none';

export interface LocalColliderBox {
  center: Vec3Data;
  size: Vec3Data;
  kind: 'solid' | 'wall_climb' | 'hazard';
}

export interface TileCollisionDefinition {
  kind: TileColliderKind;
  walkable: boolean;
  boxes: LocalColliderBox[];
  /** Para declives analíticos ou perfis inclinados: elevação inicial e final ao longo do eixo +Z local. */
  slopeElevation?: {
    startY: number;
    endY: number;
  };
}

export interface TileGeometryDefinition {
  generatorKey: string;
  materialPresetIds: string[];
  pivot: 'bottom_center_anchor';
  subdivisionY: 0.25 | 0.5 | 1.0;
  visualPaddingMeters?: number;
  supportsInstancing: boolean;
}

export interface TileGameplayMetadata {
  requiredShapes?: ShapeForm[];
  recommendedShapes?: ShapeForm[];
  isWalkableSurface: boolean;
  supportsCheckpoints: boolean;
  supportsSpawnOrGoal: boolean;
  anchorKind?:
    | 'spawn'
    | 'goal'
    | 'checkpoint'
    | 'shape_socket'
    | 'pressure_plate'
    | 'resonance_crystal'
    | 'boost_pad'
    | 'launch_pad';
  minSpeedRecommended?: number;
}

export interface TileVariant {
  id: string;
  weight: number;
  materialPresetOverride?: string;
  detailSeedOffset?: number;
}

export interface TileDefinition {
  id: string;
  version: number;
  name: string;
  category: TileCategory;
  footprint: GridFootprint;
  geometry: TileGeometryDefinition;
  allowedRotations: QuarterTurn[];
  allowMirroring: boolean;
  connectors: TileConnector[];
  routePorts: RoutePort[];
  surfaceProfiles: SurfaceProfile[];
  collision: TileCollisionDefinition;
  gameplay: TileGameplayMetadata;
  biomeTags: string[];
  semanticTags: string[];
  weight: number;
  variants: TileVariant[];
}
