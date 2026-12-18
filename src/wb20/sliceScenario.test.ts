/**
 * VERTICAL SLICE — testes do cenário: os9 critérios do roteiro (§2) e a
 * simulação de travessia (§3: "tem de funcionar, não apenas aparecer bonito").
 * API real: SliceScenario { kernel, spawn, ids, solids, checks, allOk }.
 */
import { describe, expect, it } from 'vitest';
import { buildSliceScenario, simulateTraverse } from './sliceScenario';

const R = buildSliceScenario();

function check(id: string) {
  const c = R.checks.find((x) => x.id === id);
  if (!c) throw new Error(`checks sem item '${id}' — checklist incompleta`);
  return c;
}

function centroid(ring: Array<{ x: number; z: number }>) {
  let x = 0, z = 0;
  for (const p of ring) { x += p.x; z += p.z; }
  return { x: x / ring.length, z: z / ring.length };
}

describe('sliceScenario — checklist de capacidades (roteiro §2)', () => {
  it('construção — ≥8 regiões com alturas diferentes (span vertical ≥2 m)', () => {
    const c = check('construcao');
    expect(c.ok, c.detail).toBe(true);
    expect(R.kernel.topology.getAllRegions().length).toBeGreaterThanOrEqual(8);
    const tops = R.kernel.topology.getAllRegions().map((r) => r.elevation.topY);
    expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThanOrEqual(2);
  });

  it('geração — contornos novos do kernel (principal ≥6 v · secundária ≥5 v)', () => {
    const c = check('geracao');
    expect(c.ok, c.detail).toBe(true);
  });

  it('conexão — ponte MONTADA na estrutura principal (não é decoração)', () => {
    const c = check('conexao');
    expect(c.ok, c.detail).toBe(true);
    expect(R.ids.bridge).not.toBeNull();
    // a secundária é membro da estrutura da principal
    const mainStruct = R.kernel.structureOf(R.ids.main);
    expect(mainStruct.regionIds).toContain(R.ids.s1);
    expect(mainStruct.valid).toBe(true);
  });

  it('independência — vazio protegido no meio da passagem + repulsão registada', () => {
    const c = check('independencia');
    expect(c.ok, c.detail).toBe(true);
    const vazio = R.kernel.topology.getRegion(R.ids.voidId);
    expect(vazio?.protectedVoid).toBe(true); // autoridade do designer
  });

  it('adaptação — reconstrução executou≥1 e manteve≥1 (só o dependente)', () => {
    const c = check('adaptacao');
    expect(c.ok, c.detail).toBe(true);
  });

  it('topologia — DCEL válida após geração, ponte, vazio e laje', () => {
    const c = check('topologia');
    expect(c.ok, c.detail).toBe(true);
  });

  it('geometria — planos completos e paredes finitas para TODAS as regiões', () => {
    const c = check('geometria');
    expect(c.ok, c.detail).toBe(true);
  });

  it('edição — assignMaterial ida-e-volta mantém o mundo válido (reteste)', () => {
    const c = check('edicao');
    expect(c.ok, c.detail).toBe(true);
  });

  it('jogabilidade — simulateTraverse: percurso completo, sem respawn', () => {
    const c = check('jogabilidade');
    expect(c.ok, c.detail).toBe(true);
    // reexecuta a travessia de forma independente, com as waypoints reais
    const waypoints: Array<{ x: number; z: number }> = [];
    if (R.ids.bridge) {
      waypoints.push(centroid(R.kernel.topology.getRegionOuterRingXZ(R.ids.bridge)));
    }
    waypoints.push(centroid(R.kernel.topology.getRegionOuterRingXZ(R.ids.s1)));
    const t = simulateTraverse(R.solids, R.spawn, waypoints);
    expect(t.ok, t.detail).toBe(true);
    expect(t.end.respawns).toBe(0);
    expect(t.end.traveled).toBeGreaterThan(6);
  });
});

describe('sliceScenario — integração total', () => {
  it('allOk: os9 checks passam no cenário construído', () => {
    expect(R.checks).toHaveLength(9);
    expect(R.allOk).toBe(true);
  });

  it('determinismo: construir duas vezes dá o mesmo cenário e os mesmos checks', () => {
    const R2 = buildSliceScenario();
    expect(R2.allOk).toBe(true);
    expect(JSON.stringify(R2.checks)).toBe(JSON.stringify(R.checks));
    expect(JSON.stringify(R2.solids)).toBe(JSON.stringify(R.solids));
    expect(JSON.stringify(R2.spawn)).toBe(JSON.stringify(R.spawn));
  });

  it('geometria variada: geradas + quads + escadaria + pad + LAJE SUSPENSA', () => {
    expect(R.ids.stairs).toHaveLength(3);
    const laje = R.solids.find((s) => s.regionId === R.ids.suspended);
    expect(laje, 'laje suspensa ausente dos sólidos').toBeDefined();
    expect(laje!.topY).toBeGreaterThan(2); // fora do nível do chão
    // laje E pad coexistem (elevação e descida)
    const pad = R.solids.find((s) => s.regionId === R.ids.pad);
    expect(pad).toBeDefined();
    expect(pad!.topY).toBeLessThan(laje!.topY);
  });

  it('spawn está sobre a plataforma principal (pés no chão, não no vazio)', () => {
    const main = R.solids.find((s) => s.regionId === R.ids.main);
    expect(main).toBeDefined();
    // spawn com folga de queda logo acima do chão da principal (a física assenta-o)
    expect(R.spawn.y).toBeGreaterThan(main!.topY);
    expect(R.spawn.y).toBeLessThanOrEqual(main!.topY + 0.5);
  });
});
