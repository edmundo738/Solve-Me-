/**
 * WB20 — Testes da ligação híbrida (Q-002) e dos cenários (WB20-02).
 *
 * WB20-03: as expectativas foram corrigidas — intenção `unknown` NÃO
 * autoriza (era o erro que este ficheiro encobria) — e acrescentaram-se
 * testes adversariais que tentam ENGANAR o sistema.
 */
import { describe, expect, it } from 'vitest';
import {
  confirmConnectionProposal,
  evaluateConnection,
} from './connection';
import {
  scenarioConflict,
  scenarioLinkAmbiguous,
  scenarioLinkCompatible,
  scenarioLinkImpossible,
  scenarioNormal,
  scenarioProblemGeometry,
  scenarioRelations,
} from './scenarios';
import { WorldKernel } from './WorldKernel';

const QUAD = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

describe('Q-002 · Ligação híbrida entre plataformas próximas', () => {
  it('claramente compatível + intenção requested → executa automaticamente e cria ponte partilhando arestas', () => {
    const k = new WorldKernel({ seed: 1 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    const before = k.validateTopology().regionCount;

    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('auto_executed');
    expect(dec.executedReport?.ok).toBe(true);
    expect(k.validateTopology().regionCount).toBe(before + 1);
    expect(k.validateTopology().valid).toBe(true);
    // a ponte liga topologicamente as duas plataformas (via aresta)
    const rel = k.relations(a.affected[0]);
    expect(rel.edgeShared.length).toBeGreaterThanOrEqual(1);
    expect(dec.reasons.join(' ')).toContain('DCEL');
    expect(dec.metrics.gapMeters).toBeLessThanOrEqual(1.5);
    expect(dec.rulesPassed).toContain('space_available');
  });

  it('ambígua (Δh acima do automático) + requested → PROPOSTA sem nenhuma mutação; confirmação explícita é a única via', () => {
    const k = new WorldKernel({ seed: 2 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', baseY: 0.7, topY: 1.7 });
    const snap = k.snapshotState();
    const count = k.validateTopology().regionCount;

    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('propose');
    expect(dec.proposal).toBeTruthy();
    expect(dec.executedReport).toBeUndefined();
    // proposta NUNCA é efetiva sozinha:
    expect(k.snapshotState()).toBe(snap);
    expect(k.validateTopology().regionCount).toBe(count);
    expect(dec.reasons.join(' ')).toContain('Δh');

    // confirmação explícita do designer é a única via
    const exec = confirmConnectionProposal(k, dec);
    expect(exec.ok).toBe(true);
    expect(k.validateTopology().regionCount).toBe(count + 1);
    expect(k.validateTopology().valid).toBe(true);
  });

  it('distância impossível → mantém separadas com razão', () => {
    const k = new WorldKernel({ seed: 3 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(12, 0, 16, 4), material: 'dirt', topY: 1 });
    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesFailed).toContain('distance');
    expect(dec.metrics.gapMeters).toBeGreaterThan(4);
  });

  it('obstáculo no vão (mesma altura) → ESPAÇO OCUPADO por sensor independente; nada executa', () => {
    const k = new WorldKernel({ seed: 4 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    k.createRegion({ ring: QUAD(4.3, 0, 4.7, 4), material: 'stone', topY: 1 });
    const count = k.validateTopology().regionCount;

    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesFailed).toContain('space_available');
    expect(dec.reasons.join(' ')).toContain('Espaço ocupado');
    expect(k.validateTopology().regionCount).toBe(count);
    expect(k.validateTopology().valid).toBe(true);
  });

  it('obstáculo AÉREO (espaço livre na altura) → espaço passa; o DCEL é o veto final', () => {
    const k = new WorldKernel({ seed: 4 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    k.createRegion({ ring: QUAD(4.3, 0, 4.7, 4), material: 'stone', baseY: 5, topY: 6 });
    const count = k.validateTopology().regionCount;

    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesPassed).toContain('space_available'); // pegada livre em altura
    expect(dec.rulesFailed).toContain('dcel_rejects_bridge'); // topologia2D recusa
    expect(dec.reasons.join(' ')).toContain('recusou');
    expect(k.validateTopology().regionCount).toBe(count);
  });

  it('intenção do designer proibida vence qualquer métrica favorável', () => {
    const k = new WorldKernel({ seed: 5 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'forbidden');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesFailed).toContain('designer_intent');
    expect(dec.metrics.gapMeters).toBeLessThanOrEqual(1.5); // métrica perfeita, proibida
  });

  it('locked impede execução automática', () => {
    const k = new WorldKernel({ seed: 6 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1, locked: true });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesFailed).toContain('locked');
  });
});

/* ─────────── WB20-03 · adversarial: tentar ENGANAR o sistema ─────────── */

describe('WB20-03 · Q-002 adversarial (interpretações erradas têm de falhar)', () => {
  it('TRUQUE: intenção desconhecida com distância perfeita → SEPARADAS (desconhecer não autoriza)', () => {
    const k = new WorldKernel({ seed: 11 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    const count = k.validateTopology().regionCount;

    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'unknown');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesFailed).toContain('intent_known');
    expect(dec.reasons.join(' ')).toContain('desconhecida');
    expect(dec.metrics.gapMeters).toBeLessThanOrEqual(1.5); // perfeita E mesmo assim separadas
    expect(k.validateTopology().regionCount).toBe(count);
    expect(dec.executedReport).toBeUndefined();
    expect(dec.proposal).toBeUndefined();
  });

  it('TRUQUE: proposta antiga depois de alterar uma plataforma → confirmação reavalia e RECUSA', () => {
    const k = new WorldKernel({ seed: 12 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', baseY: 0.7, topY: 1.7 });
    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('propose');
    expect(dec.proposal?.worldVersion).toBe(k.worldVersion);

    // o designer (ou outro fluxo) move a aresta próxima de B (5 → 7):
    // a plataforma continua "plausível" (gap3 ≤4) mas a GEOMETRIA da
    // proposta antiga já não corresente ao estado atual.
    const verts = k.topology.getRegionOuterVertices(b.affected[0]);
    const near = verts.filter((v) => Math.abs(v.x - 5) < 0.01);
    expect(near.length).toBe(2);
    for (const v of near) {
      const mv = k.topology.moveVertex(v.id, { x: 7, z: v.z });
      expect(mv.ok).toBe(true);
    }

    const count = k.validateTopology().regionCount;
    const exec = confirmConnectionProposal(k, dec);
    expect(exec.ok).toBe(false);
    expect(exec.reason).toBe('PROPOSAL_STALE');
    expect(exec.explain).toContain('proposta'); // diz O QUÊ ficou obsoleto
    expect(k.validateTopology().regionCount).toBe(count); // nada criado
  });

  it('TRUQUE: confirmação com decisão que NÃO é proposta → recusada', () => {
    const k = new WorldKernel({ seed: 13 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    const auto = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(auto.outcome).toBe('auto_executed');
    const res = confirmConnectionProposal(k, auto); // sem proposta classificada
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('NO_PROPOSAL');
  });

  it('TRUQUE: materiais incompatíveis com métrica perfeita (pedra ↔ água) → mantidas separadas', () => {
    const k = new WorldKernel({ seed: 14 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'stone', topY: 1 });
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'water', topY: 1 });
    const count = k.validateTopology().regionCount;
    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesFailed).toContain('water');
    expect(dec.metrics.gapMeters).toBeLessThanOrEqual(1.5);
    expect(k.validateTopology().regionCount).toBe(count);
  });

  it('TRUQUE: região protegida (protectedVoid) não recebe ligação', () => {
    const k = new WorldKernel({ seed: 15 });
    // Round 3: vazio PROTEGIDO é um vazio de verdade — sem material fictício
    const a = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      topY: 1,
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    expect(a.ok).toBe(true);
    const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1 });
    const dec = evaluateConnection(k, a.affected[0], b.affected[0], 'requested');
    expect(dec.outcome).toBe('keep_separate');
    expect(dec.rulesFailed).toContain('protected_void');
    // e o vazio continua vazio após a tentativa
    expect(k.getLogical(a.affected[0])?.material).toBeUndefined();
    expect(k.getLogical(a.affected[0])?.occupancy.kind).toBe('void');
  });
});

describe('WB20-02 · Cenários reproduzíveis', () => {
  const all = [
    scenarioNormal,
    scenarioConflict,
    scenarioProblemGeometry,
    scenarioLinkCompatible,
    scenarioLinkAmbiguous,
    scenarioLinkImpossible,
    scenarioRelations,
  ];

  it('todos os cenários correm, terminam com invariantes válidos e trazem logs', () => {
    for (const fn of all) {
      const run = fn();
      expect(run.entries.length).toBeGreaterThanOrEqual(3);
      expect(run.kernel.validateTopology().valid).toBe(true);
      expect(run.summary.length).toBeGreaterThan(10);
      expect(run.stats.regionCount).toBeGreaterThanOrEqual(1);
      for (const e of run.entries) {
        expect(e.explain.length).toBeGreaterThan(5);
      }
    }
  });

  it('caso normal: propagação localizada e região distante intacta no log', () => {
    const run = scenarioNormal();
    const assign = run.entries.find((e) => e.label.includes('propagação'));
    expect(assign?.ok).toBe(true);
    expect(assign?.affected.length).toBe(2); // A editada + B vizinha
    expect(assign?.stoppedAt.length).toBeGreaterThanOrEqual(1); // C parou aqui
    expect(run.entries.some((e) => e.label.includes('distante'))).toBe(true);
  });

  it('caso de conflito: rejeição reportada, nada preenchido à força', () => {
    const run = scenarioConflict();
    expect(run.entries.some((e) => e.ok === false)).toBe(true);
    expect(run.entries.some((e) => e.reason === 'NO_COHERENT_ALTERNATIVE')).toBe(true);
    expect(run.summary).toContain('CONFLITO REPORTADO');
  });

  it('geometria problemática: rejeições + snapshot preservado', () => {
    const run = scenarioProblemGeometry();
    const verify = run.entries[run.entries.length - 1];
    expect(verify.ok).toBe(true);
    expect(run.kernel.validateTopology().regionCount).toBe(1);
  });

  it('três ligações: auto_executed / propose / keep_separate com evidências', () => {
    const ok = scenarioLinkCompatible();
    const maybe = scenarioLinkAmbiguous();
    const no = scenarioLinkImpossible();

    expect(ok.decisions[0].outcome).toBe('auto_executed');
    expect(ok.stats.regionCount).toBe(4); // A,B,C + ponte (B recriado)

    expect(maybe.decisions[0].outcome).toBe('propose');
    expect(maybe.entries.some((e) => e.label.includes('NÃO executada'))).toBe(true);

    expect(no.decisions[0].outcome).toBe('keep_separate');
    expect(no.decisions[0].rulesFailed).toContain('space_available');
    expect(no.entries.some((e) => e.reason === 'SPACE_OCCUPIED')).toBe(true);
  });

  it('cenário de relações: aresta, vértice e proximidade demonstrados no sensor', () => {
    const run = scenarioRelations();
    const sensor = run.entries.find((e) => e.label.includes('Sensor de relações'));
    expect(sensor?.ok).toBe(true);
    expect(run.summary).toContain('proximidade');
    const rel = run.kernel.relations(
      run.kernel.topology.getAllRegions().find((r) => r.id === 'reg_00001')?.id ?? '',
    );
    expect(rel.edgeShared.length).toBeGreaterThanOrEqual(1);
    expect(rel.vertexOnly.length).toBeGreaterThanOrEqual(1);
    expect(rel.nearbyDisconnected.length).toBeGreaterThanOrEqual(1);
  });

  it('determinismo: executar um cenário duas vezes → mesmos logs (exceto custo) e mesmo estado', () => {
    const a = scenarioLinkCompatible();
    const b = scenarioLinkCompatible();
    const strip = (run: typeof a): string =>
      JSON.stringify(
        run.entries.map(({ costMs: _c, ...rest }) => rest),
      );
    expect(strip(a)).toBe(strip(b));
    expect(a.kernel.snapshotState()).toBe(b.kernel.snapshotState());
    expect(JSON.stringify(a.decisions.map((d) => ({ ...d, executedReport: d.executedReport ? { ...d.executedReport, costMs: 0 } : undefined })))).toBe(
      JSON.stringify(b.decisions.map((d) => ({ ...d, executedReport: d.executedReport ? { ...d.executedReport, costMs: 0 } : undefined }))),
    );
  });
});
