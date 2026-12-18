/**
 * Round 4.7 — o painel de Testes do editor só pode mostrar VERDE quando
 * verde é verdade: `runAllChecks()` é a MESMA função que corre no browser.
 */
import { describe, expect, it } from 'vitest';
import { runAllChecks } from './liveChecks';

describe('liveChecks — verificações vivas do Editor & Tester', () => {
  const results = runAllChecks();

  it('todas as verificações passam (12 fluxos)', () => {
    expect(results.length).toBeGreaterThanOrEqual(10);
    for (const r of results) {
      expect(r.ok, `${r.id}: ${r.detail}`).toBe(true);
    }
  });

  it('cada resultado carrega detalhe honesto (nunca vazio)', () => {
    for (const r of results) {
      expect(r.detail.length, r.id).toBeGreaterThan(3);
      expect(r.label.length, r.id).toBeGreaterThan(5);
    }
  });

  it('ids únicos e determinísticos entre execuções', () => {
    const ids = results.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const again = runAllChecks().map((r) => `${r.id}:${r.ok}`);
    expect(again).toEqual(results.map((r) => `${r.id}:${r.ok}`));
  });
});
