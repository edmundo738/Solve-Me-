/**
 * WB20 — ROUND 4.2: paredes laterais (2.ª responsabilidade da malha).
 *
 * `PlatformPlan` → `SideWallData` (positions/indices/uvs/normals +
 * ringCount), geometria pura — sem dependência de engine (um adaptador
 * futuro converte para BufferGeometry).
 *
 * PRINCÍPIO: uma parede lateral é a extrusão vertical de UM segmento de
 * UM anel. Para cada segmento horizontal A→B do `outerRing` ou de cada
 * furo, emitem-se4 vértices (A/B no topo e A/B na base) e2 triângulos —
 * o número, posição e orientação dos segmentos resultam DOS ANÉIS REAIS
 * do plano: nunca há caixa, bounding box nem parede única.
 *
 * Regras (Round 4.2, dono):
 *  - topo em `plan.elevation.topY`, base em `plan.elevation.baseY`;
 *  - normais para FORA do sólido: exterior → para o ar exterior, furo →
 *    para dentro do vazio (orientação matematicamente consistente —
 *    convenção DCEL do backend: percurso com o MATERIAL À DIREITA,
 *    exterior CW / furo CCW). Anéis que cheguem com a orientação
 *    invertida são normalizados na EMISSÃO (winding + normal viram
 *    juntos); o `PlatformPlan` original NUNCA é modificado;
 *  - cantos e reentrâncias respeitados literalmente: segmentos retos,
 *    sem suavização, sem curvas inventadas; cada segmento tem a SUA
 *    normal plana (canto duro) — os vértices de canto partilham a
 *    posição exata entre segmentos contíguos (continuidade sem fendas);
 *  - UVs contínuas ao longo do anel: `u` = comprimento acumulado em
 *    metros desde o início do anel (canto a canto, sem reiniciar a
 *    textura em cada segmento; costura apenas no fecho do anel),
 *    `v` =0 na base e `topY−baseY` no topo (escala métrica coerente);
 *  - determinístico: mesma geometria + mesmo plano → mesmos buffers;
 *  - falha EXPLÍCITA (throw) para entrada estruturalmente impossível
 *    (exterior <3 vértices, coordenada não finita, anel de área nula,
 *    alturas invertidas) — nunca malha parcial em silêncio.
 *
 * Separação (Round 4): as paredes são geometria VISUAL — não alteram
 * `outerRing`, `holes`, topologia DCEL, ocupação lógica, colisão nem
 * relações entre regiões; não criam overhang.
 */
import type { PlatformPlan, Vec2XZ } from './contracts';
import type { SideWallBuilder, SideWallData } from './meshContracts';

/** Comprimento abaixo do qual um "segmento" é degenerado (duplicado). */
const SEGMENT_EPS = 1e-12;

/**
 * Máximo representável em Float32 (Round 4.2.1, fecho): um número finito
 * em Float64 acima deste valor converter-se-ia em `Infinity` DENTRO dos
 * buffers — todos os valores escritos são validados ANTES da conversão.
 */
const FLOAT32_MAX = 3.4028234663852886e38;

/** Área assinada no plano XZ (positiva = CCW no papel). */
function signedAreaXZ(ring: readonly Vec2XZ[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

function assertFiniteRing(ring: readonly Vec2XZ[], label: string): void {
  for (const p of ring) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) {
      throw new Error(`SideWallBuilder: coordenada não finita em ${label} (${p.x}, ${p.z})`);
    }
    if (Math.abs(p.x) > FLOAT32_MAX || Math.abs(p.z) > FLOAT32_MAX) {
      // finito em Float64 mas → Infinity ao escrever em Float32Array
      throw new Error(
        `SideWallBuilder: coordenada fora do alcance Float32 em ${label} (${p.x}, ${p.z})`,
      );
    }
  }
}

interface RingSource {
  role: 'outer' | 'hole';
  ring: readonly Vec2XZ[];
  label: string;
}

function buildSideWallData(plan: PlatformPlan): SideWallData {
  const { outerRing, holes, elevation } = plan;
  const topY = elevation.topY;
  const baseY = elevation.baseY;

  // ── validação estrutural EXPLÍCITA (antes de qualquer buffer) ──
  // Round 4.2.1: NaN/infinito NUNCA chega à geometria — `Infinity > x`
  // é verdade, portanto a ordem importa: finitude ANTES da comparação.
  if (!Number.isFinite(topY) || !Number.isFinite(baseY)) {
    throw new Error(
      `SideWallBuilder: elevação não finita (topY=${topY}, baseY=${baseY})`,
    );
  }
  if (Math.abs(topY) > FLOAT32_MAX || Math.abs(baseY) > FLOAT32_MAX) {
    throw new Error(
      `SideWallBuilder: elevação fora do alcance Float32 (topY=${topY}, baseY=${baseY})`,
    );
  }
  if (!(topY > baseY)) {
    throw new Error(
      `SideWallBuilder: elevação inválida (topY=${topY} deve ser > baseY=${baseY})`,
    );
  }
  // Round 4.2.1 (fecho): topY e baseY podem ser FINITOS e ainda assim a
  // SUBTRAÇÃO transbordar (ex.: ±3e38 →6e38 > Float32). A altura é um
  // valor que será escrito nos buffers — validada ANTES de qualquer alocação.
  const height = topY - baseY;
  if (!Number.isFinite(height) || height > FLOAT32_MAX) {
    throw new Error(
      `SideWallBuilder: altura calculada não representável em Float32 (topY−baseY=${height})`,
    );
  }
  if (outerRing.length < 3) {
    throw new Error(
      `SideWallBuilder: exterior com ${outerRing.length} vértices (mínimo 3)`,
    );
  }
  const rings: RingSource[] = [
    { role: 'outer', ring: outerRing, label: 'exterior' },
    ...holes.map((ring, i) => ({ role: 'hole' as const, ring, label: `furo #${i}` })),
  ];
  for (const src of rings) {
    if (src.ring.length < 3) {
      throw new Error(
        `SideWallBuilder: ${src.label} com ${src.ring.length} vértices (mínimo 3)`,
      );
    }
    assertFiniteRing(src.ring, src.label);
    if (Math.abs(signedAreaXZ(src.ring)) === 0) {
      throw new Error(`SideWallBuilder: ${src.label} com área nula (anel degenerado)`);
    }
  }

  // ── passe1: contagem determinística + perímetros (alocação única) ──
  // Round 4.2.1 (fecho): o `u` das UVs é comprimento acumulado — o
  // perímetro total de cada anel é validado ANTES de alocar/escrever.
  let segmentTotal = 0;
  const segmentCounts: number[] = [];
  for (const { ring, label } of rings) {
    let count = 0;
    let perimeter = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len > SEGMENT_EPS) count++;
      perimeter += len;
    }
    if (!Number.isFinite(perimeter) || perimeter > FLOAT32_MAX) {
      throw new Error(
        `SideWallBuilder: perímetro do ${label} não representável em Float32 (${perimeter})`,
      );
    }
    segmentCounts.push(count);
    segmentTotal += count;
  }

  //4 vértices por segmento: [A_topo, B_topo, A_base, B_base]
  const positions = new Float32Array(segmentTotal * 4 * 3);
  const normals = new Float32Array(segmentTotal * 4 * 3);
  const uvs = new Float32Array(segmentTotal * 4 * 2);
  const indices = new Uint32Array(segmentTotal * 6);

  let ringCount = 0;
  let vertCursor = 0; // vértices escritos
  let idxCursor = 0;
  let posCursor = 0;
  let uvCursor = 0;

  // ── passe2: emissão ──
  for (let r = 0; r < rings.length; r++) {
    const { role, ring } = rings[r];
    const n = ring.length;
    const area = signedAreaXZ(ring);

    // Material à direita do percurso (convenção DCEL: exterior CW /
    // furo CCW). Se o anel chegou invertido, `materialRight` é falso e o
    // winding+normal são emitidos virados — normalização só na saída.
    const materialRight = role === 'outer' ? area < 0 : area > 0;

    // comprimento acumulado do anel (UV contínua; costura no fecho)
    const cum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % n];
      cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.z - a.z);
    }

    let emitted = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = ring[i];
      const b = ring[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len <= SEGMENT_EPS) continue; // duplicado consecutivo — não é segmento

      const v = vertCursor;
      // normal plana do segmento = para fora do sólido (horizontal, unitária)
      const nx = materialRight ? -dz / len : dz / len;
      const nz = materialRight ? dx / len : -dx / len;
      const uA = cum[i];
      const uB = cum[i + 1];

      // posições: A_topo, B_topo, A_base, B_base
      positions[posCursor] = a.x;
      positions[posCursor + 1] = topY;
      positions[posCursor + 2] = a.z;
      positions[posCursor + 3] = b.x;
      positions[posCursor + 4] = topY;
      positions[posCursor + 5] = b.z;
      positions[posCursor + 6] = a.x;
      positions[posCursor + 7] = baseY;
      positions[posCursor + 8] = a.z;
      positions[posCursor + 9] = b.x;
      positions[posCursor + 10] = baseY;
      positions[posCursor + 11] = b.z;

      for (let k = 0; k < 4; k++) {
        normals[posCursor + k * 3] = nx;
        normals[posCursor + k * 3 + 1] = 0;
        normals[posCursor + k * 3 + 2] = nz;
      }

      uvs[uvCursor] = uA;
      uvs[uvCursor + 1] = height;
      uvs[uvCursor + 2] = uB;
      uvs[uvCursor + 3] = height;
      uvs[uvCursor + 4] = uA;
      uvs[uvCursor + 5] = 0;
      uvs[uvCursor + 6] = uB;
      uvs[uvCursor + 7] = 0;

      // winding coerente com a normal: (A_topo,B_topo,B_base) tem normal
      // para a direita do percurso; (B_topo,A_topo,A_base) para a esquerda.
      if (materialRight) {
        indices[idxCursor] = v + 1;
        indices[idxCursor + 1] = v + 0;
        indices[idxCursor + 2] = v + 2;
        indices[idxCursor + 3] = v + 1;
        indices[idxCursor + 4] = v + 2;
        indices[idxCursor + 5] = v + 3;
      } else {
        indices[idxCursor] = v + 0;
        indices[idxCursor + 1] = v + 1;
        indices[idxCursor + 2] = v + 3;
        indices[idxCursor + 3] = v + 0;
        indices[idxCursor + 4] = v + 3;
        indices[idxCursor + 5] = v + 2;
      }

      posCursor += 12;
      uvCursor += 8;
      vertCursor += 4;
      idxCursor += 6;
      emitted++;
    }
    if (emitted > 0) ringCount++;
  }

  return { positions, indices, uvs, normals, ringCount };
}

/** Instância do contrato `PlatformMeshBuilder.SideWallBuilder`. */
export const sideWallBuilder: SideWallBuilder = { build: buildSideWallData };

/** Função direta (testes e adaptadores). */
export function buildSideWalls(plan: PlatformPlan): SideWallData {
  return buildSideWallData(plan);
}
