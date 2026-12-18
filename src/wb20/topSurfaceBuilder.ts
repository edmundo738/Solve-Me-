/**
 * WB20 — ROUND 4.1: superfície superior (1.ª responsabilidade da malha).
 *
 * `PlatformPlan` → `TopSurfaceData` (positions/indices/uvs/normals + count),
 * sem dependência de rendering — um adaptador (futuro) converte para
 * BufferGeometry.
 *
 * Regras (Round 4, dono):
 *  - triangulação própria com furos (`triangulatePolygonWithHoles`) —
 *    NUNCA leque do centroide;
 *  - todas as faces viradas para +Y (normais coerentes, wind corrigido
 *    triângulo a triângulo);
 *  - y de todos os vértices = `plan.elevation.topY` (a superfície pousa
 *    no topo da elevação lógica);
 *  - UVs planares pelo bounding box do contorno exterior (determinístico);
 *  - mesma geometria + mesmo plano → mesmos buffers (byte-a-byte).
 */
import type { PlatformPlan, Vec2XZ } from './contracts';
import type { TopSurfaceBuilder, TopSurfaceData } from './meshContracts';
import { triangulatePolygonWithHoles } from './triangulation';

function buildTopSurfaceData(plan: PlatformPlan): TopSurfaceData {
  const tri = triangulatePolygonWithHoles(plan.outerRing, plan.holes);
  // Round 4.1.1: falha EXPLÍCITA — este construtor nunca preenche um furo
  // em silêncio nem emite malha a partir de geometria não suportada.
  if (!tri.ok) {
    throw new Error(
      `TopSurfaceBuilder: triangulação falhou (${tri.reason}) — ${tri.explain}`,
    );
  }
  const { vertices, indices: raw } = tri;

  // UVs: mapeamento planar estável pelo bounding box do EXTERIOR
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const p of plan.outerRing) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const w = Math.max(maxX - minX, 1e-9);
  const h = Math.max(maxZ - minZ, 1e-9);

  const topY = plan.elevation.topY;
  const positions = new Float32Array(vertices.length * 3);
  const uvs = new Float32Array(vertices.length * 2);
  const normals = new Float32Array(vertices.length * 3);
  for (let i = 0; i < vertices.length; i++) {
    const p = vertices[i];
    positions[i * 3] = p.x;
    positions[i * 3 + 1] = topY;
    positions[i * 3 + 2] = p.z;
    uvs[i * 2] = (p.x - minX) / w;
    uvs[i * 2 + 1] = (p.z - minZ) / h;
    // topo plano: normal +Y — o wind é corrigido abaixo triângulo a triângulo
    normals[i * 3] = 0;
    normals[i * 3 + 1] = 1;
    normals[i * 3 + 2] = 0;
  }

  // wind → face para +Y: área xz POSITIVA dá normal −Y (regra da mão
  // direita em xyz) — inverte os dois últimos índices nesses triângulos.
  const indices = new Uint32Array(raw.length);
  indices.set(raw);
  let triangleCount = 0;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const ia = indices[t];
    const ib = indices[t + 1];
    const ic = indices[t + 2];
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    const area2 = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
    if (area2 > 0) {
      indices[t + 1] = ic;
      indices[t + 2] = ib;
    }
    triangleCount++;
  }

  return { positions, indices, uvs, normals, triangleCount };
}

/** Instância do contrato `PlatformMeshBuilder.TopSurfaceBuilder`. */
export const topSurfaceBuilder: TopSurfaceBuilder = { build: buildTopSurfaceData };

/** Função direta (testes e futuros sub-construtores). */
export function buildTopSurface(plan: PlatformPlan): TopSurfaceData {
  return buildTopSurfaceData(plan);
}
