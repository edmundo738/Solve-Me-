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
 * do plano: nunca há caixa, bounding box nem parede única, furos nunca
 * preenchidos.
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
 *  - falha EXPLÍCITA (throw) para entrada estruturalmente impossível —
 *    nunca malha parcial em silêncio.
 *
 * Round 4.2.1 (fecho): finitude ANTES da comparação; alcance Float32 de
 * topY/baseY, altura (subtração!), coordenadas e perímetro (fonte do u)
 * validados ANTES de qualquer alocação/conversão de buffer.
 *
 * Round 4.3 (conexões): a preparação e a emissão de um segmento foram
 * EXTRAÍDAS (`prepareWallPlan` / `emitWallSegment`) para serem a fonte
 * única partilhada com `regionAssembly.ts` — o construtor por plano
 * mantém o comportamento byte-a-byte (R4.11/R4.12 verdes).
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
export function signedAreaXZ(ring: readonly Vec2XZ[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

export interface WallRingSource {
  role: 'outer' | 'hole';
  ring: readonly Vec2XZ[];
  label: string;
}

/**
 * Validação estrutural COMPLETA de um plano para paredes (Round4.2 +
 * fecho4.2.1) — fonte única usada pelo construtor POR PLANO e pela
 * montagem multi-região (Round4.3). Levanta sempre ANTES de qualquer
 * buffer existir. Retorna anéis prontos + elevação validada.
 */
export function prepareWallPlan(plan: PlatformPlan): {
  rings: WallRingSource[];
  topY: number;
  baseY: number;
  height: number;
} {
  const { outerRing, holes, elevation } = plan;
  const topY = elevation.topY;
  const baseY = elevation.baseY;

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
  // topY e baseY podem ser FINITOS e ainda assim a SUBTRAÇÃO transbordar
  // (ex.: ±3e38 →6e38 > Float32). A altura será escrita nos buffers.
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
  const rings: WallRingSource[] = [
    { role: 'outer', ring: outerRing, label: 'exterior' },
    ...holes.map((ring, i) => ({ role: 'hole' as const, ring, label: `furo #${i}` })),
  ];
  for (const src of rings) {
    if (src.ring.length < 3) {
      throw new Error(
        `SideWallBuilder: ${src.label} com ${src.ring.length} vértices (mínimo 3)`,
      );
    }
    for (const p of src.ring) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) {
        throw new Error(
          `SideWallBuilder: coordenada não finita em ${src.label} (${p.x}, ${p.z})`,
        );
      }
      if (Math.abs(p.x) > FLOAT32_MAX || Math.abs(p.z) > FLOAT32_MAX) {
        // finito em Float64 mas → Infinity ao escrever em Float32Array
        throw new Error(
          `SideWallBuilder: coordenada fora do alcance Float32 em ${src.label} (${p.x}, ${p.z})`,
        );
      }
    }
    if (Math.abs(signedAreaXZ(src.ring)) === 0) {
      throw new Error(`SideWallBuilder: ${src.label} com área nula (anel degenerado)`);
    }
    // o `u` das UVs é comprimento acumulado — o perímetro total tem de
    // ser representável em Float32 (validado antes de alocar/escrever)
    let perimeter = 0;
    for (let i = 0; i < src.ring.length; i++) {
      const a = src.ring[i];
      const b = src.ring[(i + 1) % src.ring.length];
      perimeter += Math.hypot(b.x - a.x, b.z - a.z);
    }
    if (!Number.isFinite(perimeter) || perimeter > FLOAT32_MAX) {
      throw new Error(
        `SideWallBuilder: perímetro do ${src.label} não representável em Float32 (${perimeter})`,
      );
    }
  }
  return { rings, topY, baseY, height };
}

/**
 * Material À DIREITA do percurso? Convenção DCEL: exterior CW / furo CCW.
 * Anel invertido → `false` e a emissão vira winding+normal juntos.
 */
export function ringMaterialRight(role: 'outer' | 'hole', area: number): boolean {
  return role === 'outer' ? area < 0 : area > 0;
}

/** Comprimento acumulado do anel (UV contínua; costura no fecho). */
export function ringCumLengths(ring: readonly Vec2XZ[]): Float64Array {
  const n = ring.length;
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  return cum;
}

/** Saída mutável de emissão (partilhada com regionAssembly — Round4.3). */
export interface WallEmitTarget {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  vertCursor: number;
  posCursor: number;
  uvCursor: number;
  idxCursor: number;
}

/**
 * Emite UM segmento de parede (4 vértices +2 triângulos) — FONTE ÚNICA
 * de winding, normal plana e UVs, partilhada pelo construtor por plano e
 * pela montagem multi-região (Round4.3).
 *
 * @param spanTop/spanBase topo/base reais do trecho a emitir (a montagem
 *   emite apenas a parte EXPOSTA de uma fronteira partilhada);
 * @param vRefBase base de referência do PLANO que emite — `v = y − vRefBase`
 *   alinha o trecho com as paredes completas da mesma região.
 */
export function emitWallSegment(
  target: WallEmitTarget,
  a: Vec2XZ,
  b: Vec2XZ,
  uA: number,
  uB: number,
  spanTop: number,
  spanBase: number,
  vRefBase: number,
  materialRight: boolean,
): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len <= SEGMENT_EPS) return; // duplicado consecutivo — não é segmento

  const { positions, normals, uvs, indices } = target;
  const v = target.vertCursor;
  const posCursor = target.posCursor;
  const uvCursor = target.uvCursor;
  const idxCursor = target.idxCursor;

  // normal plana do segmento = para fora do sólido (horizontal, unitária)
  const nx = materialRight ? -dz / len : dz / len;
  const nz = materialRight ? dx / len : -dx / len;

  // posições: A_topo, B_topo, A_base, B_base
  positions[posCursor] = a.x;
  positions[posCursor + 1] = spanTop;
  positions[posCursor + 2] = a.z;
  positions[posCursor + 3] = b.x;
  positions[posCursor + 4] = spanTop;
  positions[posCursor + 5] = b.z;
  positions[posCursor + 6] = a.x;
  positions[posCursor + 7] = spanBase;
  positions[posCursor + 8] = a.z;
  positions[posCursor + 9] = b.x;
  positions[posCursor + 10] = spanBase;
  positions[posCursor + 11] = b.z;

  for (let k = 0; k < 4; k++) {
    normals[posCursor + k * 3] = nx;
    normals[posCursor + k * 3 + 1] = 0;
    normals[posCursor + k * 3 + 2] = nz;
  }

  uvs[uvCursor] = uA;
  uvs[uvCursor + 1] = spanTop - vRefBase;
  uvs[uvCursor + 2] = uB;
  uvs[uvCursor + 3] = spanTop - vRefBase;
  uvs[uvCursor + 4] = uA;
  uvs[uvCursor + 5] = spanBase - vRefBase;
  uvs[uvCursor + 6] = uB;
  uvs[uvCursor + 7] = spanBase - vRefBase;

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

  target.posCursor = posCursor + 12;
  target.uvCursor = uvCursor + 8;
  target.vertCursor = v + 4;
  target.idxCursor = idxCursor + 6;
}

function buildSideWallData(plan: PlatformPlan): SideWallData {
  const { rings, topY, baseY, height } = prepareWallPlan(plan);

  // ── passe1: contagem determinística (alocação única) ──
  let segmentTotal = 0;
  for (const { ring } of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (Math.hypot(b.x - a.x, b.z - a.z) > SEGMENT_EPS) segmentTotal++;
    }
  }

  //4 vértices por segmento: [A_topo, B_topo, A_base, B_base]
  const target: WallEmitTarget = {
    positions: new Float32Array(segmentTotal * 4 * 3),
    normals: new Float32Array(segmentTotal * 4 * 3),
    uvs: new Float32Array(segmentTotal * 4 * 2),
    indices: new Uint32Array(segmentTotal * 6),
    vertCursor: 0,
    posCursor: 0,
    uvCursor: 0,
    idxCursor: 0,
  };

  let ringCount = 0;
  for (const { role, ring } of rings) {
    const area = signedAreaXZ(ring);
    const materialRight = ringMaterialRight(role, area);
    const cum = ringCumLengths(ring);
    const before = target.idxCursor;
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      emitWallSegment(
        target,
        ring[i],
        ring[j],
        cum[i],
        cum[i + 1],
        topY,
        baseY,
        baseY,
        materialRight,
      );
    }
    if (target.idxCursor > before) ringCount++;
  }

  return {
    positions: target.positions,
    indices: target.indices,
    uvs: target.uvs,
    normals: target.normals,
    ringCount,
  };
}

/** Instância do contrato `PlatformMeshBuilder.SideWallBuilder`. */
export const sideWallBuilder: SideWallBuilder = { build: buildSideWallData };

/** Função direta (testes e adaptadores). */
export function buildSideWalls(plan: PlatformPlan): SideWallData {
  return buildSideWallData(plan);
}
