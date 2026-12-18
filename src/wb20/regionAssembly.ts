/**
 * WB20 — ROUND 4.3: montagem de regiões (conexões geométricas).
 *
 * PERGUNTA-GUIA (proprietário): quando duas regiões passam a partilhar
 * uma fronteira, como construímos uma geometria única e coerente, sem
 * paredes internas duplicadas?
 *
 * REGRA GEOMÉTRICA (fundação — CLASSIFICAR, não esconder):
 * cada segmento de fronteira de cada anel de cada plano sólido é
 * classificado pela sua relação com os OUTROS planos do conjunto:
 *
 *  1. FRONTIERA EXTERIOR — não coincide com nenhum outro plano:
 *     emite-se a parede completa (preservação de paredes exteriores,
 *     de furos e de fronteiras lógicas: VAZIOS e regiões não sólidas
 *     não estão no conjunto, logo as suas fronteiras nunca casam e
 *     continuam a ter parede — proximidade não é ligação).
 *
 *  2. FRONTEIRA PARTILHADA — extremidades coincidentes (invertidas, com
 *     tolerância) com um segmento de OUTRO plano sólido: é fronteira
 *     INTERNA. A regra de elevações decide o que se vê:
 *       - intersecção dos intervalos [base,top] → material dos DOIS
 *         lados → NENHUMA parede (nada interno a emitir);
 *       - DIFERENÇA SIMÉTRICA → apenas um lado tem material → emite-se
 *         o trecho exposto, do lado do material que o ocupa (a normapara
 *         fora do sólido continua a apontar para o lado sem material).
 *     Ex.: A[0,2] e B[0,1] colados → só a faixa [1,2] de A; A[0,2] e
 *     B[0,2] idênticas → nenhuma parede na aresta partilhada.
 *
 *  3. IDENTIFICAÇÃO: extremidades dentro de `MATCH_EPS` (1e-9) e em
 *     ORDEM INVERTIDA (A→B contra B→A) — o DCEL garante vértices
 *     coincidentes em arestas genuinamente partilhadas; ambos os anéis
 *     vêm dos mesmos vértices. Sobreposição PARCIAL (T-junction: uma
 *     aresta dividida em duas do outro lado) fica como LIMITE
 *     documentado — exige split de outline (futura rodada), não é
 *     escondida.
 *
 *  4. IDENTIDADE LÓGICA ANTES DA COINCIDÊNCIA (Round4.3.1, revisão do
 *     dono): **a coincidência geométrica em XZ NÃO prova ligação
 *     topológica.** Duas estruturas suspensas em CAMADAS DCEL diferentes
 *     podem ter contornos coincidentes em XZ sem serem vizinhas — as
 *     paredes dessas regiões NUNCA são suprimidas entre si. Regra:
 *       - mesmo `layer` (camada DCEL do plano) E
 *       - (opcional) oráculo de adjacência do chamador
 *         (`options.isAdjacent`) — a topologia DCEL continua a
 *         AUTORIDADE: a montagem nunca importa o kernel; quando o
 *         chamador tem o DCEL, consulta-a EXPLICITAMENTE sem duplicar
 *         autoridade. Sem oráculo, a igualdade de `layer` (proveniência
 *         DCEL já presente no plano) é a identidade mínima.
 *     Sobreposição de sólidos na mesma camada continua inválida (o DCEL
 *     não a produz); a primeira correspondência vence (determinística).
 *
 * Comportamento do buffer:
 *  - devolve `SideWallData` (contrato existente — sem mudar contratos);
 *  - UVs: `u` = comprimento acumulado do ANEL ORIGINAL (os trechos
 *    removidos continuam a avançar o parâmetro — a textura das paredes
 *    que ficam mantém a posição que teria no plano completo); `v` =
 *    altura relativa à base do plano que emite;
 *  - determinístico (ordem dos planos e dos anéis), planos NUNCA
 *    modificados, validação reutilizada de `prepareWallPlan`
 *    (Round4.2/4.2.1 — NaN, alcance Float32, área nula, etc.).
 *
 * Âmbito4.3 (proprietário): NÃO faz geração orgânica, erosão nem
 * adaptação automática por proximidade (Round4.4/4.5).
 */
import type { PlatformPlan, RegionId, Vec2XZ } from './contracts';
import type { SideWallData } from './meshContracts';
import {
  emitWallSegment,
  prepareWallPlan,
  ringCumLengths,
  ringMaterialRight,
  signedAreaXZ,
  type WallEmitTarget,
  type WallRingSource,
} from './sideWallBuilder';

/** Tolerância de coincidência de extremidades (vértices vêm do DCEL). */
const MATCH_EPS = 1e-9;

interface PrepEntry {
  plan: PlatformPlan;
  rings: WallRingSource[];
  topY: number;
  baseY: number;
}

interface SegRef {
  entry: number;
  ring: number;
  i: number;
  a: Vec2XZ;
  b: Vec2XZ;
  materialRight: boolean;
  cum: Float64Array;
}

function samePoint(p: Vec2XZ, q: Vec2XZ): boolean {
  return Math.abs(p.x - q.x) <= MATCH_EPS && Math.abs(p.z - q.z) <= MATCH_EPS;
}

/** Segmento de `s` coincide (invertido) com o segmento de `t`? */
function isReversedMatch(s: SegRef, t: SegRef): boolean {
  return samePoint(s.a, t.b) && samePoint(s.b, t.a);
}

/**
 * Trechos do intervalo `[a0,a1]` que NÃO pertencem a `[b0,b1]`
 * (diferença simétrica — lado do material que ocupa o espaço exposto).
 * Intervalos válidos: a0<a1, b0<b1 (elevações já validadas).
 */
function exposedSpans(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  if (a0 < b0) spans.push([a0, Math.min(a1, b0)]);
  if (b1 < a1) spans.push([Math.max(a0, b1), a1]);
  return spans.filter(([t0, t1]) => t1 > t0);
}

/**
 * Monta as paredes de VÁRIOS planos sólidos numa única `SideWallData`
 * aplicando a regra de fronteiras acima. `plans` na ordem determinística
 * do chamador (a primeira correspondência vence — entradas coincidentes
 * são inválidas e não são produzidas pelo DCEL).
 *
 * Round4.3.1: `options.isAdjacent` permite consultar a adjacência
 * DCEL EXPLICITAMENTE (autoridade do chamador — a montagem não importa
 * o kernel). Sem oráculo, a identidade mínima é a igualdade de `layer`.
 */
export interface AssemblyOptions {
  /**
   * Oráculo de adjacência lógica (tipicamente o DCEL do `WorldKernel`).
   * `false` impede a supressão mesmo com coincidência geométrica e
   * mesma camada — a topologia manda, não as coordenadas.
   */
  isAdjacent?: (a: RegionId, b: RegionId) => boolean;
}

export function assembleSideWalls(
  plans: readonly PlatformPlan[],
  options?: AssemblyOptions,
): SideWallData {
  if (plans.length === 0) {
    throw new Error('Assembly: nenhum plano para montar');
  }
  const prepped: PrepEntry[] = plans.map((plan) => {
    const { rings, topY, baseY } = prepareWallPlan(plan);
    return { plan, rings, topY, baseY };
  });

  // ── segmentos de todos os anéis (com acumulados de UV por anel) ──
  const segs: SegRef[] = [];
  for (let e = 0; e < prepped.length; e++) {
    const { rings } = prepped[e];
    for (let r = 0; r < rings.length; r++) {
      const { role, ring } = rings[r];
      const cum = ringCumLengths(ring);
      const materialRight = ringMaterialRight(role, signedAreaXZ(ring));
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        const a = ring[i];
        const b = ring[j];
        if (Math.hypot(b.x - a.x, b.z - a.z) <= 1e-12) continue; // não-segmento
        segs.push({ entry: e, ring: r, i, a, b, materialRight, cum });
      }
    }
  }

  // ── classificação: casar fronteiras partilhadas (inverted match) ──
  // Round4.3.1: coincidência XZ NÃO basta — identidade lógica primeiro:
  // mesmo `layer` (camada DCEL do plano) e, se existir, o oráculo de
  // adjacência do chamador (autoridade DCEL consultada, não duplicada).
  const partner: Array<SegRef | null> = segs.map(() => null);
  for (let s = 0; s < segs.length; s++) {
    for (let t = 0; t < segs.length; t++) {
      if (segs[t].entry === segs[s].entry) continue; // nunca consigo próprio
      const planS = prepped[segs[s].entry].plan;
      const planT = prepped[segs[t].entry].plan;
      if (planS.layer !== planT.layer) continue; // camadas distintas nunca casam
      if (options?.isAdjacent && !options.isAdjacent(planS.regionId, planT.regionId)) {
        continue; // a topologia diz que não são vizinhas
      }
      if (isReversedMatch(segs[s], segs[t])) {
        partner[s] = segs[t];
        break; // primeira correspondência (ordem determinística)
      }
    }
  }

  // ── passe de contagem (alocação única) ──
  let stripTotal = 0;
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s];
    const p = partner[s];
    if (!p) {
      stripTotal++; // fronteira exterior/furo/vazio → parede completa
      continue;
    }
    const own = prepped[seg.entry];
    const other = prepped[p.entry];
    stripTotal += exposedSpans(
      own.baseY,
      own.topY,
      other.baseY,
      other.topY,
    ).length;
  }

  const target: WallEmitTarget = {
    positions: new Float32Array(stripTotal * 4 * 3),
    normals: new Float32Array(stripTotal * 4 * 3),
    uvs: new Float32Array(stripTotal * 4 * 2),
    indices: new Uint32Array(stripTotal * 6),
    vertCursor: 0,
    posCursor: 0,
    uvCursor: 0,
    idxCursor: 0,
  };

  // ── emissão (ordem dos planos → anéis → segmentos) ──
  const ringEmitted = new Set<string>();
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s];
    const own = prepped[seg.entry];
    const ringKey = `${seg.entry}:${seg.ring}`;
    const p = partner[s];
    const uA = seg.cum[seg.i];
    const uB = seg.cum[seg.i + 1];
    if (!p) {
      // fronteira exterior (ou furo/fronteira lógica): parede completa
      emitWallSegment(
        target,
        seg.a,
        seg.b,
        uA,
        uB,
        own.topY,
        own.baseY,
        own.baseY,
        seg.materialRight,
      );
      ringEmitted.add(ringKey);
    } else {
      // fronteira interna: só a parte EXPOSTA do material deste lado
      const other = prepped[p.entry];
      for (const [t0, t1] of exposedSpans(
        own.baseY,
        own.topY,
        other.baseY,
        other.topY,
      )) {
        emitWallSegment(
          target,
          seg.a,
          seg.b,
          uA,
          uB,
          t1,
          t0,
          own.baseY,
          seg.materialRight,
        );
        ringEmitted.add(ringKey);
      }
    }
  }

  return {
    positions: target.positions,
    indices: target.indices,
    uvs: target.uvs,
    normals: target.normals,
    ringCount: ringEmitted.size,
  };
}

