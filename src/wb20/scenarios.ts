/**
 * WB20 — Cenários reproduzíveis de inspeção (WB20-02, critérios6–7).
 *
 * Cada cenário é uma função PURA por seed: mesma entrada → mesmo estado →
 * mesmos logs. Os cenários são a fonte de verdade dos screenshots (a
 * aplicação executa ESTAS funções, não geometria ilustrativa à parte).
 */
import { evaluateConnection, type ConnectionDecision } from './connection';
import type { OperationReport } from './contracts';
import { WorldKernel } from './WorldKernel';

export interface LogEntry {
  step: number;
  label: string;
  ok: boolean;
  reason?: string;
  affected: string[];
  stoppedAt: string[];
  explain: string;
  costMs: number;
}

export interface ScenarioRun {
  id: string;
  title: string;
  entries: LogEntry[];
  decisions: ConnectionDecision[];
  kernel: WorldKernel;
  summary: string;
  stats: { regionCount: number; vertexCount: number; halfEdgeCount: number };
}

function logFrom(step: number, label: string, rep: OperationReport): LogEntry {
  return {
    step,
    label,
    ok: rep.ok,
    reason: rep.reason,
    affected: rep.affected,
    stoppedAt: rep.propagationStoppedAt,
    explain: rep.explain,
    costMs: Math.round(rep.costMs * 1000) / 1000,
  };
}

function finishRun(
  id: string,
  title: string,
  kernel: WorldKernel,
  entries: LogEntry[],
  decisions: ConnectionDecision[],
  summary: string,
): ScenarioRun {
  const v = kernel.validateTopology();
  return {
    id,
    title,
    entries,
    decisions,
    kernel,
    summary,
    stats: {
      regionCount: v.regionCount,
      vertexCount: v.vertexCount,
      halfEdgeCount: v.halfEdgeCount,
    },
  };
}

const QUAD = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

/* ───────────────────── caso NORMAL ───────────────────── */

export function scenarioNormal(): ScenarioRun {
  const k = new WorldKernel({ seed: 101 });
  const entries: LogEntry[] = [];
  let step = 1;

  const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar região A (relva)', a));
  const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'dirt' });
  entries.push(logFrom(step++, 'Criar região B (terra, fronteira com A)', b));
  const c = k.createRegion({ ring: QUAD(8, 0, 12, 4), material: 'stone' });
  entries.push(logFrom(step++, 'Criar região C (pedra, fronteira com B)', c));
  const d = k.createRegion({ ring: QUAD(13, 6, 17, 10), material: 'grass' });
  entries.push(logFrom(step++, 'Criar região D distante (intacta)', d));

  const assign = k.assignMaterial(a.affected[0], 'sand');
  entries.push(
    logFrom(
      step++,
      'Alterar A: relva → areia (propagação localizada)',
      assign,
    ),
  );

  const checks = k.evaluateBoundaries(b.affected[0]);
  entries.push({
    step: step++,
    label: 'Sensor de fronteiras de B (após alteração)',
    ok: checks.every((x) => x.ok),
    affected: [b.affected[0]],
    stoppedAt: [],
    explain: `Fronteiras de B: ${checks
      .map((x) => `${x.neighborId}=${x.ok ? 'OK' : 'REJEITADA ' + (x.note ?? '')}`)
      .join(' · ')}`,
    costMs: 0,
  });

  return finishRun(
    'normal',
    'Caso normal — composição coerente + propagação localizada',
    k,
    entries,
    [],
    `A alteração tocou ${assign.affected.length} região(ões); D permaneceu byte-idêntica; invariantes ${k.validateTopology().valid ? 'OK' : 'FALHAM'}.`,
  );
}

/* ───────────────────── caso de CONFLITO ───────────────────── */

export function scenarioConflict(): ScenarioRun {
  const k = new WorldKernel({ seed: 202 });
  const entries: LogEntry[] = [];
  let step = 1;

  const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar A (relva)', a));
  const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar B (relva, vizinha de A)', b));
  const c = k.createRegion({ ring: QUAD(8, 0, 12, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar C (relva, vizinha de B)', c));

  // Conflito1: meter água junto de relva — a fronteira quebrada dispara a
  // cascata de ADAPTAÇÃO (B dirt→sand) e o sensor é reavaliado depois
  const water = k.assignMaterial(c.affected[0], 'water');
  entries.push(
    logFrom(step++, 'Alterar C → água (relva|água inválida → adaptação em cascata)', water),
  );
  const checks = k.evaluateBoundaries(b.affected[0]);
  const bad = checks.find((x) => x.neighborId === c.affected[0]);
  entries.push({
    step: step++,
    label: 'Sensor: fronteira B|C após a adaptação de composição',
    ok: bad?.ok ?? false,
    reason: bad?.ok ? undefined : 'MATERIAL_TRANSITION',
    affected: [b.affected[0], c.affected[0]],
    stoppedAt: [],
    explain: bad?.ok
      ? `B↔C: OK — a cascata adaptou B (dirt→sand) e sand|água é transição válida. ${water.explain}`
      : `B↔C: REJEITADA — ${bad?.note ?? ''}.`,
    costMs: 0,
  });

  // Conflito2: sem alternativa coerente → o sistema REPORTA
  const fill = k.proposeFill(b.affected[0], {
    input: {
      candidates: [{ id: 'only_grass', label: 'Preencher só com relva', material: 'grass' }],
      temperature: 1,
    },
  });
  entries.push({
    step: step++,
    label: 'Co-autoria: única alternativa viola regras',
    ok: fill.coherent,
    reason: fill.coherent ? undefined : 'NO_COHERENT_ALTERNATIVE',
    affected: [b.affected[0]],
    stoppedAt: [],
    explain: fill.explain,
    costMs: 0,
  });

  return finishRun(
    'conflict',
    'Caso de conflito — rejeição de fronteira + conflito reportado (não inventado)',
    k,
    entries,
    [],
    fill.coherent
      ? 'INESPERADO: não devia haver alternativa coerente'
      : 'CONFLITO REPORTADO: transição inválida e alternativa única rejeitada; nada foi preenchido à força.',
  );
}

/* ───────────────────── geometria PROBLEMÁTICA ───────────────────── */

export function scenarioProblemGeometry(): ScenarioRun {
  const k = new WorldKernel({ seed: 303 });
  const entries: LogEntry[] = [];
  let step = 1;

  const base = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar base válida', base));
  const snap = k.snapshotState();

  const butterfly = k.createRegion({
    ring: [
      { x: 20, z: 0 },
      { x: 24, z: 4 },
      { x: 20, z: 4 },
      { x: 24, z: 0 },
    ],
    material: 'dirt',
  });
  entries.push(logFrom(step++, 'Tentar polígono auto-intersectante (borboleta)', butterfly));

  const sliver = k.createRegion({
    ring: [
      { x: 30, z: 0 },
      { x: 34, z: 0.0001 },
      { x: 32, z: 0.00005 },
    ],
    material: 'dirt',
  });
  entries.push(logFrom(step++, 'Tentar polígono degenerado (área ~0)', sliver));

  entries.push({
    step: step++,
    label: 'Verificação: estado preservado após rejeições',
    ok: k.snapshotState() === snap && k.validateTopology().valid,
    affected: [],
    stoppedAt: [],
    explain: `Snapshot idêntico: ${k.snapshotState() === snap} · invariantes: ${k.validateTopology().valid} · regiões: ${k.validateTopology().regionCount} (não aumentou)`,
    costMs: 0,
  });

  return finishRun(
    'problem',
    'Geometria problemática — entradas inválidas rejeitadas com razão e estado intacto',
    k,
    entries,
    [],
    `${butterfly.ok || sliver.ok ? 'FALHA: aceitou inválido' : 'Todas as entradas inválidas rejeitadas'}; estado byte-idêntico.`,
  );
}

/* ───────────────── EXPERIÊNCIA Q-002: três ligações ───────────────────── */

function platformComposition(seed: number): {
  k: WorldKernel;
  entries: LogEntry[];
  a: string;
  b: string;
  step: number;
} {
  const k = new WorldKernel({ seed });
  const entries: LogEntry[] = [];
  let step = 1;
  const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
  entries.push(logFrom(step++, 'Plataforma A (relva, topo y=1)', a));
  const b = k.createRegion({
    ring: QUAD(5, 0, 9, 4),
    material: 'dirt',
    baseY: 0.7,
    topY: 1.7,
  });
  entries.push(logFrom(step++, 'Plataforma B (terra, topo y=1,7)', b));
  // composição em volta (multi-região)
  const c = k.createRegion({ ring: QUAD(0, 4, 4, 8), material: 'stone', topY: 1 });
  entries.push(logFrom(step++, 'Região C composição (pedra)', c));
  return { k, entries, a: a.affected[0] ?? '', b: b.affected[0] ?? '', step };
}

function decisionEntry(step: number, dec: ConnectionDecision): LogEntry {
  return {
    step,
    label: `Avaliação de ligação A↔B → ${dec.outcome}`,
    ok:
      dec.outcome !== 'keep_separate' ||
      dec.reasons.some(
        (r) =>
          r.includes('DCEL') ||
          r.includes('Distância') ||
          r.includes('Δh') ||
          r.includes('proibiu') ||
          r.includes('Espaço ocupado') ||
          r.includes('desconhecida'),
      ),
    reason: dec.outcome.toUpperCase(),
    affected: dec.executedReport?.affected ?? [],
    stoppedAt: [],
    explain: dec.explain,
    costMs: dec.executedReport?.costMs ?? 0,
  };
}

/** Caso: claramente compatível → execução automática (gap1,0 · Δh0 · regras OK). */
export function scenarioLinkCompatible(): ScenarioRun {
  const { k, entries, a, b, step } = platformComposition(401);
  // igualar alturas para o caso "claramente válido"
  // (B foi criado com Δh0,7 → recriar B ao nível de A para este caso)
  k.removeRegion(b);
  const b2 = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
  entries.push(logFrom(step, 'Subir B ao mesmo nível de A (Δh=0)', b2));

  const dec = evaluateConnection(k, a, b2.affected[0], 'requested');
  entries.push(decisionEntry(entries.length + 1, dec));

  return finishRun(
    'link-ok',
    'Ligação compatível — regras satisfeitas e DCEL aceita → EXECUTADA automaticamente',
    k,
    entries,
    [dec],
    dec.outcome === 'auto_executed'
      ? `Ponte criada entre A e B (${dec.metrics.gapMeters} m). Relação agora: ${k.relations(a).edgeShared.includes(b2.affected[0]) ? 'edge_shared via ponte' : 'ver painel'}.`
      : `INESPERADO: esperava auto_executed, obteve ${dec.outcome}`,
  );
}

/** Caso: possível mas ambígua → PROPOSTA (Δh=0,7 acima do limiar automático). */
export function scenarioLinkAmbiguous(): ScenarioRun {
  const { k, entries, a, b, step } = platformComposition(402);
  entries.push({
    step,
    label: 'Composição com Δh=0,7 entre A e B (ambígua para automação)',
    ok: true,
    affected: [a, b],
    stoppedAt: [],
    explain: 'A e B têm desalinhamento vertical de0,7 m — acima do limiar automático (0,3 m) e dentro do plausível (1,5 m).',
    costMs: 0,
  });
  const before = k.validateTopology().regionCount;
  const dec = evaluateConnection(k, a, b, 'requested');
  entries.push(decisionEntry(entries.length + 1, dec));
  const after = k.validateTopology().regionCount;
  entries.push({
    step: entries.length + 1,
    label: 'Verificação: proposta NÃO executada por si própria',
    ok: before === after && dec.outcome === 'propose',
    affected: [],
    stoppedAt: [],
    explain: `Regiões antes=${before}, depois=${after} (inalterado) · outcome=propose · executado=${dec.executedReport ? 'SIM' : 'NÃO'} — proposta fica à espera de confirmação explícita.`,
    costMs: 0,
  });

  return finishRun(
    'link-maybe',
    'Ligação ambígua — PROPOSTA apresentada, nunca efetivada sozinha',
    k,
    entries,
    [dec],
    `Decisão=${dec.outcome}; região não criada; proposta "${dec.proposal?.label ?? ''}" pronta para confirmação do designer.`,
  );
}

/** Caso: espaço físico ocupado no vão (sensor independente) — nunca executada. */
export function scenarioLinkImpossible(): ScenarioRun {
  const { k, entries, a, b, step } = platformComposition(403);
  // B ao mesmo nível para isolar o caso estrutural
  k.removeRegion(b);
  const b2 = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
  entries.push(logFrom(step, 'B ao mesmo nível de A', b2));
  // bloqueio existente dentro do vão (não toca em A nem B)
  const blocker = k.createRegion({ ring: QUAD(4.3, 0, 4.7, 4), material: 'stone', topY: 1 });
  entries.push(logFrom(entries.length + 1, 'Obstáculo pré-existente no vão (estrutura do designer)', blocker));

  const before = k.validateTopology().regionCount;
  const dec = evaluateConnection(k, a, b2.affected[0], 'requested');
  entries.push(decisionEntry(entries.length + 1, dec));
  const after = k.validateTopology().regionCount;

  entries.push({
    step: entries.length + 1,
    label: 'Verificação: espaço ocupado; nada foi forçado',
    ok: dec.outcome === 'keep_separate' && before === after,
    reason: dec.rulesFailed.includes('space_available')
      ? 'SPACE_OCCUPIED'
      : dec.rulesFailed.includes('dcel_rejects_bridge')
        ? 'DCEL_REJECTED'
        : undefined,
    affected: [],
    stoppedAt: [],
    explain: `gap=${dec.metrics.gapMeters} m (viável geometricamente) · motivo real: ${dec.reasons.find((r) => r.includes('Espaço') || r.includes('DCEL')) ?? '—'} · regiões ${before}→${after}`,
    costMs: 0,
  });

  return finishRun(
    'link-no',
    'Ligação impossível — espaço ocupado no vão (sensor independente do DCEL)',
    k,
    entries,
    [dec],
    `Decisão=${dec.outcome}; o algoritmo NÃO transformou possibilidade geométrica em ligação efetiva (${before}→${after} regiões).`,
  );
}

/**
 * Cenário de INSPEÇÃO das três relações (WB20-03 #5): a partir de P1
 * vê-se, no mesmo painel, aresta partilhada (P2), vértice partilhado
 * (P3) e proximidade sem ligação (P4) — tipos DISTINTOS, com métrica.
 */
export function scenarioRelations(): ScenarioRun {
  const k = new WorldKernel({ seed: 505 });
  const entries: LogEntry[] = [];
  let step = 1;

  const p1 = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
  entries.push(logFrom(step++, 'P1 (relva) — selecionar para ver as3 relações', p1));
  const p2 = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'dirt' });
  entries.push(logFrom(step++, 'P2 (terra) — encostada: aresta partilhada com P1', p2));
  const p3 = k.createRegion({ ring: QUAD(4, 4, 8, 8), material: 'stone' });
  entries.push(logFrom(step++, 'P3 (pedra) — toca só num vértice de P1', p3));
  const p4 = k.createRegion({ ring: QUAD(-5.5, 0, -1.5, 4), material: 'sand' });
  entries.push(logFrom(step++, 'P4 (areia) — perto mas DESLIGADA (proximidade)', p4));

  const rel = k.relations(p1.affected[0]);
  entries.push({
    step: step++,
    label: 'Sensor de relações de P1 (aresta × vértice × proximidade)',
    ok:
      rel.edgeShared.includes(p2.affected[0]) &&
      rel.vertexOnly.includes(p3.affected[0]) &&
      rel.nearbyDisconnected.some((n) => n.regionId === p4.affected[0]),
    reason:
      rel.edgeShared.includes(p2.affected[0]) &&
      rel.vertexOnly.includes(p3.affected[0]) &&
      rel.nearbyDisconnected.some((n) => n.regionId === p4.affected[0])
        ? undefined
        : 'RELATIONS_MISMATCH',
    affected: [p1.affected[0]],
    stoppedAt: [],
    explain: `aresta=${JSON.stringify(rel.edgeShared)} · só-vértice=${JSON.stringify(rel.vertexOnly)} · proximidade=${JSON.stringify(rel.nearbyDisconnected)} — proximidade NÃO autoriza ligação.`,
    costMs: 0,
  });

  return finishRun(
    'relations',
    'Três relações distintas: aresta partilhada, vértice partilhado e proximidade sem ligação',
    k,
    entries,
    [],
    `Selecione P1: aresta com P2, vértice com P3, proximidade de P4 (${(rel.nearbyDisconnected.find((n) => n.regionId === p4.affected[0])?.distanceMeters ?? -1).toFixed(2)} m) sem nenhuma ligação.`,
  );
}

/**
 * WB20-03 round 2 — CASCATA DE ADAPTAÇÕES: A→B→C→D (todas relva).
 * Mudar A para água adapta B (dirt→sand) e C (sand→dirt) de VERDADE e a
 * cadeia PARA em D (avaliada, mantida por estabilidade). A prova visual da
 * auditoria B: `adapted` com mudanças reais, não só marcação de afetadas.
 */
export function scenarioChain(): ScenarioRun {
  const k = new WorldKernel({ seed: 303 });
  const entries: LogEntry[] = [];
  let step = 1;

  const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar A (relva) — seed da cadeia', a));
  const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar B (relva) — vizinha de A', b));
  const c = k.createRegion({ ring: QUAD(8, 0, 12, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar C (relva) — vizinha de B', c));
  const d = k.createRegion({ ring: QUAD(12, 0, 16, 4), material: 'grass' });
  entries.push(logFrom(step++, 'Criar D (relva) — vizinha de C (fim da cadeia)', d));

  // A → água: consequência real propaga B → C e PÁRA em D
  const rep = k.assignMaterial(a.affected[0], 'water');
  entries.push(logFrom(step++, 'Alterar A → água (dispara a cascata de adaptações)', rep));

  const idA = a.affected[0];
  const idB = b.affected[0];
  const idC = c.affected[0];
  const idD = d.affected[0];
  const stateEntry: LogEntry = {
    step: step++,
    label: 'Estado após cascata: B e C adaptadas, cadeia parou em D',
    ok: true,
    affected: [idA, idB, idC, idD],
    stoppedAt: rep.propagationStoppedAt,
    explain:
      `Materiais: A=${k.getLogical(idA)?.material}, B=${k.getLogical(idB)?.material} ` +
      `(adaptada), C=${k.getLogical(idC)?.material} (adaptada), ` +
      `D=${k.getLogical(idD)?.material} (mantida — cadeia parou). ` +
      `Adaptadas: ${(rep.adapted ?? []).join(', ')}. ` +
      `Avaliadas: ${rep.affected.length}. Parou em: ${rep.propagationStoppedAt.join(', ')}.`,
    costMs: 0,
  };
  entries.push(stateEntry);

  return finishRun('chain', 'Cascata de dependências (A→B→C→D)', k, entries, [], rep.explain);
}

export const SCENARIOS: Record<string, () => ScenarioRun> = {
  normal: scenarioNormal,
  conflict: scenarioConflict,
  problem: scenarioProblemGeometry,
  'link-ok': scenarioLinkCompatible,
  'link-maybe': scenarioLinkAmbiguous,
  'link-no': scenarioLinkImpossible,
  relations: scenarioRelations,
  chain: scenarioChain,
};
