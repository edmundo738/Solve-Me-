/**
 * WB20 — Propagação de consequências (adaptação localizada).
 *
 * Regra do mandato: "React as far as the consequences genuinely reach,
 * but no farther." NÃO há raio fixo: a fronteira avança apenas enquanto
 * uma fronteira (a,b) tiver sofrido alteração REAL de estado entre o
 * snapshot antes e depois da edição. Quando nenhuma fronteira adicional
 * muda, a propagação para — por consequência, não por limite arbitrário.
 */
import type { HalfEdgeTopology } from '../level-builder/topology/HalfEdgeTopology';
import type { RegionId } from '../level-builder/topology/HalfEdgeTypes';
import type { MaterialId } from './contracts';

export interface ImpactResult {
  /** Regiões cuja fronteira mudou (inclui as seeds). */
  affected: RegionId[];
  /** Vizinhos avaliados cuja fronteira NÃO mudou → paragem documentada. */
  frontier: RegionId[];
}

function boundaryChanged(
  a: RegionId,
  b: RegionId,
  before: ReadonlyMap<RegionId, MaterialId>,
  after: ReadonlyMap<RegionId, MaterialId>,
): boolean {
  const changed = (id: RegionId): boolean => before.get(id) !== after.get(id);
  return changed(a) || changed(b);
}

/**
 * Calcula o conjunto afetado por uma edição partindo das seeds.
 * @param before snapshot de materiais anterior à edição
 * @param after  estado de materiais atual (inclui a edição)
 */
export function computeImpact(
  topology: HalfEdgeTopology,
  seeds: RegionId[],
  before: ReadonlyMap<RegionId, MaterialId>,
  after: ReadonlyMap<RegionId, MaterialId>,
): ImpactResult {
  const affected = new Set<RegionId>(seeds);
  const frontier = new Set<RegionId>();
  const queue: RegionId[] = [...seeds];

  while (queue.length > 0) {
    const current = queue.shift() as RegionId;
    for (const neighbor of topology.findEdgeNeighbors(current)) {
      if (affected.has(neighbor)) continue;
      if (boundaryChanged(current, neighbor, before, after)) {
        affected.add(neighbor);
        queue.push(neighbor);
      } else {
        // Fronteira (current,neighbor) inalterada → consequência não chega aqui.
        frontier.add(neighbor);
      }
    }
  }

  return { affected: [...affected], frontier: [...frontier] };
}
