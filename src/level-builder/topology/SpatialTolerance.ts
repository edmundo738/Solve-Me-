/**
 * Tolerâncias numéricas centralizadas e determinísticas para a topologia Half-Edge/DCEL 2.5D.
 * Unidade base: 1 unidade = 1 metro (plano horizontal XZ, eixo vertical +Y).
 *
 * Nenhuma comparação aproximada arbitrária deve ser espalhada pelos módulos:
 * todas as decisões geométricas da topologia passam por estas constantes.
 */
export const TOPOLOGY_TOLERANCE = {
  /** Distância máxima (m) para fundir dois vértices na mesma camada como o mesmo SpatialVertex. */
  vertexSnapMeters: 1e-4,
  /** Comprimento mínimo permitido (m) para qualquer aresta válida. */
  edgeMinLengthMeters: 1e-3,
  /** Área mínima (m²) para um contorno ser considerado não-degenerado. */
  areaMinSqMeters: 1e-4,
  /** Tolerância perpendicular (m) para considerar um ponto colinear sobre um segmento. */
  collinearDistanceMeters: 1e-4,
  /** Epsilon para testes escalares normalizados (determinantes, parâmetros t ∈ [0,1]). */
  parametricEpsilon: 1e-7,
  /** Tolerância métrica para comparação de elevações e planos 2.5D. */
  elevationEpsilonMeters: 1e-4,
} as const;

export interface Vec2XZ {
  x: number;
  z: number;
}

export function isFiniteVec2XZ(p: Vec2XZ): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.z);
}

export function distanceXZ(a: Vec2XZ, b: Vec2XZ): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function distanceSqXZ(a: Vec2XZ, b: Vec2XZ): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

export function pointsCoincideXZ(
  a: Vec2XZ,
  b: Vec2XZ,
  tol: number = TOPOLOGY_TOLERANCE.vertexSnapMeters
): boolean {
  return distanceSqXZ(a, b) <= tol * tol;
}

/**
 * Arredonda uma coordenada para chave canónica determinística consistente com `vertexSnapMeters`.
 */
export function quantizeCoordKey(x: number, z: number): string {
  const qx = Math.round(x * 1e4);
  const qz = Math.round(z * 1e4);
  const nx = Object.is(qx, -0) ? 0 : qx;
  const nz = Object.is(qz, -0) ? 0 : qz;
  return `${nx},${nz}`;
}
