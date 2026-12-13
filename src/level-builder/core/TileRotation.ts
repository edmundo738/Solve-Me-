import type { Vec3Data } from '../schema/SurfaceProfile';
import type { GridOffset, QuarterTurn, RoutePort, TileConnector } from '../schema/TileConnector';
import type { LocalColliderBox, TileDefinition } from '../schema/TileDefinition';
import {
  getRotatedFootprintOffsets,
  rotateDirection6,
  rotateGridOffset,
  rotateVec3Y,
} from './Grid3D';

export interface RotatedTileView {
  definition: TileDefinition;
  rotation: QuarterTurn;
  occupiedLocalCells: GridOffset[];
  connectors: TileConnector[];
  routePorts: RoutePort[];
  colliderBoxes: LocalColliderBox[];
  slopeElevation?: {
    /** Vetor unitário horizontal apontando para a direção de subida da rampa após rotação. */
    upDirectionXZ: { x: number; z: number };
    startY: number;
    endY: number;
  };
}

function rotateColliderSizeXZ(size: Vec3Data, rotation: QuarterTurn): Vec3Data {
  if (rotation === 90 || rotation === 270) {
    return { x: size.z, y: size.y, z: size.x };
  }
  return { ...size };
}

export function rotateTileConnector(
  connector: TileConnector,
  rotation: QuarterTurn
): TileConnector {
  return {
    ...connector,
    localCell: rotateGridOffset(connector.localCell, rotation),
    direction: rotateDirection6(connector.direction, rotation),
    edgeProfile: {
      shape: connector.edgeProfile.shape,
      samples: [...connector.edgeProfile.samples] as [number, number, number],
    },
    compatibilityTags: [...connector.compatibilityTags],
  };
}

export function rotateRoutePort(port: RoutePort, rotation: QuarterTurn): RoutePort {
  const rotatedPos = rotateVec3Y(port.localPos, rotation);
  const rotatedDir = rotateVec3Y(
    { x: port.directionXZ.x, y: 0, z: port.directionXZ.z },
    rotation
  );
  const rotatedTan = rotateVec3Y(port.tangent, rotation);

  return {
    ...port,
    localPos: rotatedPos,
    directionXZ: { x: rotatedDir.x, z: rotatedDir.z },
    tangent: rotatedTan,
    connectsToPortIds: [...port.connectsToPortIds],
  };
}

export function buildRotatedTileView(
  definition: TileDefinition,
  rotation: QuarterTurn
): RotatedTileView {
  const occupiedLocalCells = getRotatedFootprintOffsets(definition.footprint, rotation);
  const connectors = definition.connectors.map((c) => rotateTileConnector(c, rotation));
  const routePorts = definition.routePorts.map((p) => rotateRoutePort(p, rotation));
  const colliderBoxes: LocalColliderBox[] = definition.collision.boxes.map((box) => ({
    center: rotateVec3Y(box.center, rotation),
    size: rotateColliderSizeXZ(box.size, rotation),
    kind: box.kind,
  }));

  let slopeElevation: RotatedTileView['slopeElevation'];
  if (definition.collision.slopeElevation) {
    const upDir = rotateVec3Y({ x: 0, y: 0, z: 1 }, rotation);
    slopeElevation = {
      upDirectionXZ: { x: upDir.x, z: upDir.z },
      startY: definition.collision.slopeElevation.startY,
      endY: definition.collision.slopeElevation.endY,
    };
  }

  return {
    definition,
    rotation,
    occupiedLocalCells,
    connectors,
    routePorts,
    colliderBoxes,
    slopeElevation,
  };
}
