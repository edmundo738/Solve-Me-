import { validateSurfaceProfile } from '../schema/SurfaceProfile';
import type { QuarterTurn } from '../schema/TileConnector';
import type { TileCategory, TileDefinition } from '../schema/TileDefinition';
import { getExteriorBoundaryFaces } from './Grid3D';
import { buildRotatedTileView, type RotatedTileView } from './TileRotation';

export function validateTileDefinition(def: TileDefinition): string[] {
  const errors: string[] = [];
  if (!def.id.trim()) errors.push('TileDefinition sem id');
  if (def.version < 1) errors.push(`Versão inválida em "${def.id}"`);
  if (def.footprint.x < 1 || def.footprint.y < 1 || def.footprint.z < 1) {
    errors.push(`Footprint inválida em "${def.id}"`);
  }
  if (!Number.isInteger(def.footprint.x) || !Number.isInteger(def.footprint.y) || !Number.isInteger(def.footprint.z)) {
    errors.push(`Footprint de "${def.id}" deve conter inteiros`);
  }
  if (def.allowedRotations.length === 0) {
    errors.push(`Tile "${def.id}" sem rotações permitidas`);
  }
  if (def.weight <= 0) {
    errors.push(`Peso WFC inválido em "${def.id}"`);
  }
  if (def.surfaceProfiles.length === 0 && def.collision.walkable) {
    errors.push(`Tile caminhável "${def.id}" precisa de pelo menos um SurfaceProfile`);
  }
  for (const sp of def.surfaceProfiles) {
    errors.push(...validateSurfaceProfile(sp));
  }

  // Conectores devem estar dentro da footprint e numa face exterior
  const exteriorSet = new Set(
    getExteriorBoundaryFaces(def.footprint, 0).map(
      (f) => `${f.localCell.x},${f.localCell.y},${f.localCell.z}:${f.direction}`
    )
  );
  for (const conn of def.connectors) {
    const key = `${conn.localCell.x},${conn.localCell.y},${conn.localCell.z}:${conn.direction}`;
    if (!exteriorSet.has(key)) {
      errors.push(
        `Conector "${conn.id}" em "${def.id}" não está numa face exterior da footprint (${key})`
      );
    }
  }

  // Valida integridade do grafo interno de Route Ports
  const portIds = new Set(def.routePorts.map((p) => p.id));
  for (const port of def.routePorts) {
    for (const target of port.connectsToPortIds) {
      if (!portIds.has(target)) {
        errors.push(`RoutePort "${port.id}" em "${def.id}" aponta para porta inexistente "${target}"`);
      }
    }
  }

  return errors;
}

export class TileRegistry {
  private readonly definitions = new Map<string, TileDefinition>();
  private readonly rotatedViews = new Map<string, RotatedTileView>();

  public register(def: TileDefinition): void {
    const errors = validateTileDefinition(def);
    if (errors.length > 0) {
      throw new Error(`TileDefinition "${def.id}" inválida: ${errors.join('; ')}`);
    }
    this.definitions.set(def.id, def);
    for (const rot of def.allowedRotations) {
      this.rotatedViews.set(this.viewKey(def.id, rot), buildRotatedTileView(def, rot));
    }
  }

  public registerAll(defs: TileDefinition[]): void {
    for (const d of defs) this.register(d);
  }

  public get(id: string): TileDefinition | undefined {
    return this.definitions.get(id);
  }

  public getRotatedView(id: string, rotation: QuarterTurn): RotatedTileView | undefined {
    return this.rotatedViews.get(this.viewKey(id, rotation));
  }

  public getAllDefinitions(): TileDefinition[] {
    return Array.from(this.definitions.values());
  }

  public getAllRotatedViews(): RotatedTileView[] {
    return Array.from(this.rotatedViews.values());
  }

  public getByCategory(category: TileCategory): TileDefinition[] {
    return this.getAllDefinitions().filter((d) => d.category === category);
  }

  public getByBiome(biomeTag: string): TileDefinition[] {
    return this.getAllDefinitions().filter((d) => d.biomeTags.includes(biomeTag));
  }

  public get size(): number {
    return this.definitions.size;
  }

  private viewKey(id: string, rotation: QuarterTurn): string {
    return `${id}@${rotation}`;
  }
}
