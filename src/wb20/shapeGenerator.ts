/**
 * WB20 — ROUND 4.4: GERAÇÃO DE NOVAS FORMAS GEOMÉTRICAS.
 *
 * "Antes: fornecemos um polígono e o sistema constrói a geometria.
 *  Agora: fornecemos condições e o sistema propõe uma geometria que
 *  satisfaça essas condições." (proprietário)
 *
 * `generateOutline(seed, params)` → contorno NOVO, determinístico e
 * validado — não há coleção de polígonos pré-escritos: o resultado nasce
 * dos parâmetros + seed e é rejeitado explicitamente quando viola as
 * restrições.
 *
 * MECANISMO (irregularidade CONTROLADA, não aleatoriedade):
 *  1. PRNG próprio (mulberry32, in-repo — sem dependências) semeado com
 *     `seed`; mesmo seed + mesmos params → MESMO anel (byte-a-byte);
 *  2. polígono RADIAL: ângulos em ordem estritamente crescente
 *     (jitter angular ≤0.45 do passo → ordem garantida) + raio base
 *     entre `radiusMin` e `radiusMax`;
 *  3. irregularidade por parâmetros: `radiusJitter` (variação por vértice),
 *     `angleJitter` (distorção angular), `concavity` (sectores de raio
 *     rebaixado → reentrâncias), `asymmetry` (viés de baixa frequência
 *     cos(θ−φ) → lopsided natural, nunca simétrico-forçado);
 *  4. REJEIÇÃO: cada candidato passa por validação COMPLETA — finitude,
 *     aresta ≥ `minEdgeMeters`, ângulo ≥ `minAngleRad`, simplicidade
 *     (`hasSelfIntersection` — fonte única partilhada com a triangulação)
 *     — até `maxAttempts`; sem sucesso → `NO_VALID_SHAPE` EXPLÍCITO
 *     (nunca um polígono inválido, nunca silêncio);
 *  5. parâmetros inválidos (NaN, intervals vazios, jitter fora de gama)
 *     → `INVALID_PARAMS` explícito ANTES de gerar.
 *
 * SEPARAÇÃO DE RESPONSABILIDADES (3.2): o gerador é PURO — devolve um
 * anel e não toca no mundo. Quem decide topologia é o `WorldKernel`
 * (DCEL): `createRegion({ring})` pode vetar sobreposição; quem decide
 * ocupação é o planPlatform; os construtores consomem. Nenhuma adjacência
 * inventada, nenhuma propriedade lógica alterada, nenhuma região
 * bloqueada/vazio protegido tocados (o gerador nem os vê).
 *
 * NÃO faz: erosão, adaptação por proximidade, preenchimento de vazios,
 * modificação de regiões existentes (Round4.4 — âmbito do proprietário).
 */
import type { Vec2XZ } from './contracts';
import { hasSelfIntersection } from './triangulation';

/* ─────────────────────────── parâmetros ─────────────────────────── */

export interface ShapeParams {
  /** Raio mínimo/máximo da base radial (metros, >0). */
  radiusMin: number;
  radiusMax: number;
  /** Intervalo de vértices do candidato (mínimo ≥3, inteiros). */
  vertexCountMin: number;
  vertexCountMax: number;
  /** [0,1] variação de raio por vértice. */
  radiusJitter: number;
  /** [0,0.45] deslocamento angular como fração do passo (ordem garantida). */
  angleJitter: number;
  /** [0,1] probabilidade/profundidade de sectores rebaixados (reentrâncias). */
  concavity: number;
  /** [0,1] viés de baixa frequência (assimetria natural). */
  asymmetry: number;
  /** Restrição: comprimento mínimo de aresta (metros, >0). */
  minEdgeMeters: number;
  /** Restrição: ângulo mínimo de vértice (rad, em (0,π]). */
  minAngleRad: number;
  /** Orçamento de rejeição (inteiro ≥1). */
  maxAttempts: number;
}

export type ShapeGenerationResult =
  | {
      ok: true;
      /** Contorno gerado (CCW, vértices em ordem angular, validado). */
      ring: Vec2XZ[];
      seed: number;
      params: ShapeParams;
      vertexCount: number;
      /** Candidatos rejeitados até ao sucesso (transparência do processo). */
      rejected: number;
    }
  | {
      ok: false;
      reason: 'INVALID_PARAMS' | 'NO_VALID_SHAPE';
      explain: string;
    };

/** Teto de vértices (sanidade — candidatos maiores não são prova real). */
const MAX_VERTEX_CAP = 256;

/* ─────────────────────────── PRNG próprio ─────────────────────────── */

/** mulberry32 — determinístico,32 bits, sem dependências. */
function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ─────────────────────────── validação de parâmetros ─────────────────────────── */

function validateParams(params: ShapeParams): string | null {
  const nums: Array<[string, number]> = [
    ['radiusMin', params.radiusMin],
    ['radiusMax', params.radiusMax],
    ['vertexCountMin', params.vertexCountMin],
    ['vertexCountMax', params.vertexCountMax],
    ['radiusJitter', params.radiusJitter],
    ['angleJitter', params.angleJitter],
    ['concavity', params.concavity],
    ['asymmetry', params.asymmetry],
    ['minEdgeMeters', params.minEdgeMeters],
    ['minAngleRad', params.minAngleRad],
    ['maxAttempts', params.maxAttempts],
  ];
  for (const [name, v] of nums) {
    if (!Number.isFinite(v)) return `${name} não é finito (${v})`;
  }
  if (!Number.isInteger(params.vertexCountMin) || !Number.isInteger(params.vertexCountMax)) {
    return 'vertexCountMin/Max têm de ser inteiros';
  }
  if (params.vertexCountMin < 3) return `vertexCountMin ${params.vertexCountMin} < 3`;
  if (params.vertexCountMax < params.vertexCountMin) {
    return `vertexCountMax ${params.vertexCountMax} < vertexCountMin ${params.vertexCountMin}`;
  }
  if (params.vertexCountMax > MAX_VERTEX_CAP) {
    return `vertexCountMax ${params.vertexCountMax} > teto ${MAX_VERTEX_CAP}`;
  }
  if (!(params.radiusMin > 0)) return `radiusMin ${params.radiusMin} deve ser > 0`;
  if (params.radiusMax < params.radiusMin) {
    return `radiusMax ${params.radiusMax} < radiusMin ${params.radiusMin}`;
  }
  if (params.radiusJitter < 0 || params.radiusJitter > 1) {
    return `radiusJitter ${params.radiusJitter} fora de [0,1]`;
  }
  if (params.angleJitter < 0 || params.angleJitter > 0.45) {
    return `angleJitter ${params.angleJitter} fora de [0,0.45] (ordem angular garantida)`;
  }
  if (params.concavity < 0 || params.concavity > 1) {
    return `concavity ${params.concavity} fora de [0,1]`;
  }
  if (params.asymmetry < 0 || params.asymmetry > 1) {
    return `asymmetry ${params.asymmetry} fora de [0,1]`;
  }
  if (!(params.minEdgeMeters > 0)) return `minEdgeMeters ${params.minEdgeMeters} deve ser > 0`;
  if (!(params.minAngleRad > 0) || params.minAngleRad > Math.PI) {
    return `minAngleRad ${params.minAngleRad} fora de (0,π]`;
  }
  if (!Number.isInteger(params.maxAttempts) || params.maxAttempts < 1) {
    return `maxAttempts ${params.maxAttempts} tem de ser inteiro ≥1`;
  }
  return null;
}

/* ─────────────────────────── validação do candidato ─────────────────────────── */

function ringViolations(ring: Vec2XZ[], params: ShapeParams): string | null {
  if (ring.length < 3) return `anel com ${ring.length} vértices (<3)`;
  for (const p of ring) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) {
      return `coordenada não finita (${p.x}, ${p.z})`;
    }
  }
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < params.minEdgeMeters) {
      return `aresta ${i} com ${len.toFixed(6)} m < minEdgeMeters ${params.minEdgeMeters}`;
    }
  }
  for (let i = 0; i < n; i++) {
    const prev = ring[(i + n - 1) % n]; // vértice ANTERIOR (bug4.4: (i+1+n)%n era o próximo)
    const cur = ring[i];
    const next = ring[(i + 1) % n];
    const a1 = Math.atan2(prev.z - cur.z, prev.x - cur.x);
    const a2 = Math.atan2(next.z - cur.z, next.x - cur.x);
    let da = Math.abs(a2 - a1);
    if (da > Math.PI) da = 2 * Math.PI - da;
    if (da < params.minAngleRad) {
      return `ângulo ${i} = ${da.toFixed(6)} rad < minAngleRad ${params.minAngleRad}`;
    }
  }
  if (hasSelfIntersection(ring)) return 'anel auto-intersectado';
  return null;
}

/* ─────────────────────────── geração ─────────────────────────── */

/**
 * Gera UM contorno novo a partir de restrições + seed. Puro, sem efeitos
 * laterais: não vê regiões, vazios nem decisões do designer — apenas
 * produz uma proposta geométrica para o sistema topológico aceitar ou
 * vetar.
 */
export function generateOutline(seed: number, params: ShapeParams): ShapeGenerationResult {
  if (!Number.isFinite(seed)) {
    return { ok: false, reason: 'INVALID_PARAMS', explain: `seed não finita (${seed})` };
  }
  const perr = validateParams(params);
  if (perr) {
    return { ok: false, reason: 'INVALID_PARAMS', explain: `parâmetros inválidos: ${perr}` };
  }

  const rand = mulberry32(Math.trunc(seed));

  let rejected = 0;

  for (let attempt = 0; attempt < params.maxAttempts; attempt++) {
    //1) nº de vértices do candidato (dentro do intervalo pedido)
    const n =
      params.vertexCountMin +
      Math.floor(rand() * (params.vertexCountMax - params.vertexCountMin + 1));

    //2) fase da assimetria (viés de baixa frequência)
    const phase = rand() * 2 * Math.PI;

    //3) sectores de concavidade (reentrâncias controladas)
    const notchCount = params.concavity > 0 ? Math.floor(rand() * (params.concavity * 4)) : 0;
    const notches: Array<[number, number]> = [];
    for (let k = 0; k < notchCount; k++) {
      const start = Math.floor(rand() * n);
      const width = 1 + Math.floor(rand() * Math.min(3, n - 1));
      notches.push([start, width]);
    }
    const inNotch = (i: number): boolean =>
      notches.some(([s, w]) => {
        const d = (i - s + n) % n;
        return d < w;
      });

    //4) vértices: ângulos ordenados + raio irregular
    const stepReal = (2 * Math.PI) / n;
    const ring: Vec2XZ[] = [];
    for (let i = 0; i < n; i++) {
      // jitter = ±angleJitter do passo REAL (2π/n): com ≤0.45, a
      // separação mínima entre ângulos consecutivos fica >0 (ordenados)
      const theta =
        ((i + 0.5) / n) * 2 * Math.PI + (rand() - 0.5) * 2 * params.angleJitter * stepReal;
      const rBase = params.radiusMin + rand() * (params.radiusMax - params.radiusMin);
      let r = rBase * (1 + params.radiusJitter * (rand() - 0.5));
      if (inNotch(i)) r *= 1 - 0.55 * params.concavity;
      r *= 1 + params.asymmetry * 0.6 * Math.cos(theta - phase);
      r = Math.max(r, 1e-6);
      ring.push({ x: r * Math.cos(theta), z: r * Math.sin(theta) });
    }

    //5) validação COMPLETA — rejeição explícita, nunca silêncio
    const violation = ringViolations(ring, params);
    if (violation) {
      rejected++;
      continue; // novo candidato na mesma seed (fluxo determinístico)
    }
    return { ok: true, ring, seed, params, vertexCount: n, rejected };
  }

  return {
    ok: false,
    reason: 'NO_VALID_SHAPE',
    explain: `nenhuma forma válida em ${params.maxAttempts} tentativas (restrições incompatíveis ou demasiado restritivas para os parâmetros dados)`,
  };
}
