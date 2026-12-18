/**
 * WB20 — Primeira demonstração executável (MANDATO §11, itens1–10).
 *
 * Estes testes SÃO o instrumento de observação desta etapa: cada item da
 * demonstração é verificado com asserções reais sobre o kernel integrado.
 * Screenshots da aplicação ficam para o próximo checkpoint (rotulados
 * como "sem validação visual" até lá).
 */
import { describe, expect, it } from 'vitest';
import { proposeAlternatives, selectAlternative } from './coAuthor';
import type { Vec2XZ } from './contracts';
import { WorldKernel } from './WorldKernel';

/* ───────────────────────── utilitários de fixture ───────────────────────── */

/** Anel simples (estrela em torno do centro) — winding normalizado pelo DCEL. */
function ring(cx: number, cz: number, n: number, r: number): Vec2XZ[] {
  const pts: Vec2XZ[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.35; // rotação fixa determinística
    const rr = r * (1 + ((i * 37) % 10) / 100); // irregularidade leve, sempre simples
    pts.push({ x: cx + Math.cos(a) * rr, z: cz + Math.sin(a) * rr });
  }
  return pts;
}

const QUAD_A: Vec2XZ[] = [
  { x: 0, z: 0 },
  { x: 4, z: 0 },
  { x: 4, z: 4 },
  { x: 0, z: 4 },
];
const QUAD_B: Vec2XZ[] = [
  { x: 4, z: 0 },
  { x: 8, z: 0 },
  { x: 8, z: 4 },
  { x: 4, z: 4 },
];
const QUAD_E: Vec2XZ[] = [
  { x: 8, z: 0 },
  { x: 12, z: 0 },
  { x: 12, z: 4 },
  { x: 8, z: 4 },
];

/* ───────────────────────── D1 · geometrias diferentes ───────────────────────── */

describe('D1 · Criação de regiões com geometrias diferentes', () => {
  it('cria triângulo, quadrilátero e pentágono irregular com materiais e invariantes válidos', () => {
    const k = new WorldKernel({ seed: 7 });
    const t = k.createRegion({ ring: ring(0, 0, 3, 2.5), material: 'grass' });
    const q = k.createRegion({ ring: ring(20, 0, 4, 3), material: 'dirt' });
    const p = k.createRegion({ ring: ring(40, 0, 5, 3.5), material: 'stone' });

    expect(t.ok && q.ok && p.ok).toBe(true);
    expect(k.validate().valid).toBe(true);
    expect(k.validate().regionCount).toBe(3);
    expect(k.getLogical(t.affected[0])?.material).toBe('grass');
    expect(k.getLogical(p.affected[0])?.semanticFamily).toBe('stone');
    expect(t.explain).toContain('preservadas');
  });

  it('rejeita criação inválida sem alterar o estado', () => {
    const k = new WorldKernel();
    k.createRegion({ ring: QUAD_A, material: 'grass' });
    const snap = k.snapshotState();
    // auto-interseção (borboleta)
    const bad = k.createRegion({
      ring: [
        { x: 20, z: 0 },
        { x: 24, z: 4 },
        { x: 20, z: 4 },
        { x: 24, z: 0 },
      ],
      material: 'grass',
    });
    expect(bad.ok).toBe(false);
    expect(bad.reason).toBeTruthy();
    expect(k.snapshotState()).toBe(snap);
    expect(k.validate().regionCount).toBe(1);
  });
});

/* ───────────────────────── D2 · seleção ───────────────────────── */

describe('D2 · Seleção de faces, arestas e vértices', () => {
  function twoLinked() {
    const k = new WorldKernel();
    const a = k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });
    return { k, aId: a.affected[0], bId: b.affected[0] };
  }

  it('seleciona face top e face lateral de uma região', () => {
    const { k, aId } = twoLinked();
    expect(k.select(aId, { kind: 'face', face: 'top' }).ok).toBe(true);
    expect(k.select(aId, { kind: 'face', face: 'side' }).ok).toBe(true);
  });

  it('seleciona aresta própria e rejeita aresta de outra região com razão', () => {
    const { k, aId, bId } = twoLinked();
    const edgeA = k.topology.getRegionOuterEdges(aId)[0];
    const edgeB = k.topology.getRegionOuterEdges(bId)[0];
    expect(k.select(aId, { kind: 'edge', edgeId: edgeA.id }).ok).toBe(true);
    const foreign = k.select(aId, { kind: 'edge', edgeId: edgeB.id });
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.reason).toContain(bId);
  });

  it('seleciona vértice próprio e rejeita vértice alheio', () => {
    const { k, aId, bId } = twoLinked();
    const vA = k.topology.getRegionOuterVertices(aId)[0].id;
    const vB = k.topology
      .getRegionOuterVertices(bId)
      .find((v) => !k.topology.getRegionOuterVertices(aId).some((x) => x.id === v.id));
    expect(k.select(aId, { kind: 'vertex', vertexId: vA }).ok).toBe(true);
    const foreign = k.select(aId, { kind: 'vertex', vertexId: vB!.id });
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.reason).toContain('não pertence');
  });
});

/* ───────────────────────── D3 · relações ───────────────────────── */

describe('D3 · Relações espaciais: aresta × vértice × proximidade são disjointas', () => {
  it('distinge partilha de aresta, partilha só de vértice e proximidade sem ligação', () => {
    const k = new WorldKernel();
    const a = k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });
    const c = k.createRegion({
      ring: [
        { x: 0, z: 0 },
        { x: -4, z: 0 },
        { x: -4, z: -4 },
        { x: 0, z: -4 },
      ],
      material: 'stone',
    });
    const d = k.createRegion({
      ring: [
        { x: 8.05, z: 0 },
        { x: 12.05, z: 0 },
        { x: 12.05, z: 4 },
        { x: 8.05, z: 4 },
      ],
      material: 'sand',
    });
    expect(a.ok && b.ok && c.ok && d.ok).toBe(true);

    const relA = k.relations(a.affected[0]);
    expect(relA.edgeShared).toContain(b.affected[0]);
    expect(relA.vertexOnly).toContain(c.affected[0]);
    expect(relA.vertexOnly).not.toContain(b.affected[0]);

    const relB = k.relations(b.affected[0]);
    expect(relB.edgeShared).toContain(a.affected[0]);
    // proximidade (0,05 m) NUNCA aparece como ligação:
    expect(relB.nearbyDisconnected.map((n) => n.regionId)).toContain(d.affected[0]);
    expect(relB.edgeShared).not.toContain(d.affected[0]);
    expect(relB.vertexOnly).not.toContain(d.affected[0]);
    const near = relB.nearbyDisconnected.find((n) => n.regionId === d.affected[0]);
    expect(near!.distanceMeters).toBeLessThan(0.2);
  });
});

/* ───────────────────────── D4 · composição com materiais ───────────────────────── */

describe('D4 · Composição com materiais e regras de fronteira', () => {
  it('trocar pedra→água dispara adaptação local em B (dirt→sand) e o sensor explica violações reais', () => {
    const k = new WorldKernel();
    const a = k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });
    const e = k.createRegion({ ring: QUAD_E, material: 'stone' });
    expect(a.ok && b.ok && e.ok).toBe(true);

    // fronteiras iniciais coerentes
    expect(k.evaluateBoundaries(a.affected[0]).every((x) => x.ok)).toBe(true);

    // trocar pedra → água: a fronteira terra|água fica inválida e a cascata
    // ADAPTA B (dirt→sand) — mudança real, não só marcação (WB20-03)
    const rep = k.assignMaterial(e.affected[0], 'water');
    expect(rep.ok).toBe(true);
    expect(rep.adapted).toContain(b.affected[0]);
    expect(k.getLogical(b.affected[0])?.material).toBe('sand');
    // fronteira reparada: sand|water é transição natural
    expect(k.evaluateBoundaries(b.affected[0]).every((x) => x.ok)).toBe(true);
    // A foi avaliada mas manteve-se (empate estável) — sem cascata infinita
    expect(k.getLogical(a.affected[0])?.material).toBe('grass');

    // o sensor continua a explicar violações REAIS: par criado diretamente
    // (criação de região não dispara cascata) mantém relva|água ilegal
    const rect = (x0: number, z0: number, x1: number, z1: number): Vec2XZ[] => [
      { x: x0, z: z0 },
      { x: x1, z: z0 },
      { x: x1, z: z1 },
      { x: x0, z: z1 },
    ];
    const f = k.createRegion({ ring: rect(0, 10, 4, 14), material: 'grass' });
    const g = k.createRegion({ ring: rect(4, 10, 8, 14), material: 'water' });
    expect(f.ok && g.ok).toBe(true);
    const bad = k
      .evaluateBoundaries(f.affected[0])
      .find((x) => x.neighborId === g.affected[0]);
    expect(bad?.ok).toBe(false);
    expect(bad?.note).toContain('water');
    // Round 3 (linha de auditoria6): o par criado diretamente é DETETADO —
    // topologia válida, mas o MUNDO não é declarado válido
    expect(k.validateTopology().valid).toBe(true);
    expect(k.validateBoundaries().valid).toBe(false);
    expect(k.validateBoundaries().problems.join(' ')).toContain('transição inválida');
    expect(k.validate().valid).toBe(false);
    expect(g.explain).toContain('ATENÇÃO'); // aviso na criação que introduz o par
  });
});

/* ───────────────────────── D5 · plataforma voadora ───────────────────────── */

describe('D5 · Adaptação de plataforma voadora triangular', () => {
  it('deriva planos determinísticos da região (triângulo→triangle, quad→quad) com variação', () => {
    const k = new WorldKernel({ seed: 11 });
    const t = k.createRegion({ ring: ring(0, 0, 3, 3), material: 'grass' });
    const q = k.createRegion({ ring: ring(20, 0, 4, 4), material: 'stone' });

    const planT1 = k.planPlatform(t.affected[0]);
    const planT2 = k.planPlatform(t.affected[0]);
    const planQ = k.planPlatform(q.affected[0]);

    expect('ok' in planT1).toBe(false);
    if (!('ok' in planT1)) {
      expect(planT1.shapeKind).toBe('triangle');
      expect(planT1.vertexCount).toBe(3);
      expect(planT1.areaSqMeters).toBeGreaterThan(1);
      expect(planT1.strata.length).toBeGreaterThanOrEqual(2); // camadas naturais
      expect(planT1.strata[0].material).toBe('grass');
      expect(JSON.stringify(planT1)).toBe(JSON.stringify(planT2)); // determinístico
    }
    if (!('ok' in planQ)) {
      expect(planQ.shapeKind).toBe('quad');
      // variação: planos diferentes para regiões diferentes
      expect(JSON.stringify(planQ)).not.toBe(JSON.stringify(planT1));
    }
    const missing = k.planPlatform('nao-existe');
    expect('ok' in missing && missing.ok === false).toBe(true);
  });
});

/* ───────────────────────── D6 · três camadas separadas ───────────────────────── */

describe('D6 · Separação entre geometria visual, ocupação lógica e colisão', () => {
  it('overhang visual não cria relação topológica nem altera lógica/colisão', () => {
    const k = new WorldKernel();
    const a = k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });
    const relBefore = k.relations(a.affected[0]);
    const logicalBefore = JSON.stringify(k.getLogical(a.affected[0]));
    const collisionBefore = JSON.stringify(k.getCollision(a.affected[0]));

    // a geometria visual passa a exceder a fronteira em0,8 m
    // (Round 3: via mapa interno público — getVisual devolve cópias)
    const visual = k.visuals.get(a.affected[0])!;
    visual.overhangMeters = 0.8;

    const relAfter = k.relations(a.affected[0]);
    expect(relAfter).toEqual(relBefore); // sem novas ligações
    expect(JSON.stringify(k.getLogical(a.affected[0]))).toBe(logicalBefore);
    expect(JSON.stringify(k.getCollision(a.affected[0]))).toBe(collisionBefore);
    expect(k.getVisual(a.affected[0])!.overhangMeters).toBe(0.8);
  });
});

/* ───────────────────────── D7 · remoção intencional ───────────────────────── */

describe('D7 · Remoção intencional de uma região', () => {
  it('remove sem auto-fill, preserva vizinhos e invariantes; locked é rejeitado com razão', () => {
    const k = new WorldKernel();
    const a = k.createRegion({ ring: QUAD_A, material: 'grass', locked: true });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });

    const rep = k.removeRegion(b.affected[0]);
    expect(rep.ok).toBe(true);
    expect(k.validate().valid).toBe(true);
    expect(k.validate().regionCount).toBe(1);
    expect(k.topology.getRegion(a.affected[0])).toBeTruthy();
    // vazio aberto: nada foi reenchido
    expect(k.topology.queryRegionAtPoint(6, 2, 0)).toBeNull();
    expect(rep.explain).toContain('NÃO preenchido');

    // locked: rejeitado + estado preservado byte-a-byte
    const snap = k.snapshotState();
    const lockedTry = k.removeRegion(a.affected[0]);
    expect(lockedTry.ok).toBe(false);
    expect(lockedTry.reason).toBe('LOCKED_PROTECTED');
    expect(k.snapshotState()).toBe(snap);
  });
});

/* ───────────────────────── D8 · adaptação localizada ───────────────────────── */

describe('D8 · Adaptação localizada sem reconstrução desnecessária', () => {
  it('propaga apenas até onde as consequências chegam e preserva o resto byte-a-byte', () => {
    const k = new WorldKernel();
    const a = k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });
    const e = k.createRegion({ ring: QUAD_E, material: 'stone' });
    const f = k.createRegion({
      ring: [
        { x: 50, z: 50 },
        { x: 54, z: 50 },
        { x: 54, z: 54 },
        { x: 50, z: 54 },
      ],
      material: 'grass',
    });
    expect(a.ok && b.ok && e.ok && f.ok).toBe(true);

    const untouchedBefore = k.snapshotState([e.affected[0], f.affected[0]]);
    const rep = k.assignMaterial(a.affected[0], 'sand');

    expect(rep.ok).toBe(true);
    // afetadas: A (editada) e B (fronteira A|B mudou)
    expect(rep.affected).toContain(a.affected[0]);
    expect(rep.affected).toContain(b.affected[0]);
    // E é fronteira B|E avaliada mas INALTERADA → propagação parou aqui
    expect(rep.propagationStoppedAt).toContain(e.affected[0]);
    expect(rep.affected).not.toContain(e.affected[0]);
    expect(rep.affected).not.toContain(f.affected[0]);
    // distante intacto
    expect(k.snapshotState([e.affected[0], f.affected[0]])).toBe(untouchedBefore);
    expect(rep.explain).toContain('parou');
    expect(k.validate().valid).toBe(true);
  });
});

/* ───────────────────────── D9 · regras + probabilidades ───────────────────────── */

describe('D9 · Regras e probabilidades para alternativas coerentes', () => {
  it('propõe alternativas com probabilidades somadas a1 e determinísticas por seed', () => {
    const k = new WorldKernel({ seed: 7 });
    k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });

    const r1 = k.proposeFill(b.affected[0], { voidContext: true });
    const r2 = k.proposeFill(b.affected[0], { voidContext: true });

    expect(r1.alternatives.length).toBeGreaterThanOrEqual(3);
    const sum = r1.alternatives.reduce((s, x) => s + x.probability, 0);
    expect(sum).toBeCloseTo(1, 9);
    expect(r1.coherent).toBe(true);
    expect(JSON.stringify(r1.alternatives)).toBe(JSON.stringify(r2.alternatives));
    // entropia multi-greza presente e separada
    expect(r1.entropy.shannonUncertainty).toBeGreaterThanOrEqual(0);
    expect(r1.entropy.structuralCoherence).toBeGreaterThan(0);
    expect(r1.entropy.note).toContain('grandezas distintas');
  });

  it('temperatura baixa reduz a incerteza de Shannon (σ é ferramenta, não decoração)', () => {
    const k = new WorldKernel({ seed: 7 });
    k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });

    // Round 3: sem voidContext todos os candidatos são elegíveis — a
    // temperatura molda a distribuição de SELEÇÃO (com um único elegível
    // a incerteza seria0 em qualquer temperatura, por definição).
    const cold = k.proposeFill(b.affected[0], { input: { temperature: 0.1 } });
    const hot = k.proposeFill(b.affected[0], { input: { temperature: 5 } });
    expect(cold.entropy.shannonUncertainty).toBeLessThan(
      hot.entropy.shannonUncertainty,
    );
  });

  it('restrição obrigatória violada → CONFLITO (reporta) e candidato fica inelegível', () => {
    const result = proposeAlternatives({
      candidates: [{ id: 'only_water', label: 'Só água', material: 'water' }],
      context: {
        neighborMaterials: ['grass', 'grass'],
        allCandidateMaterials: ['water'],
      },
      temperature: 1,
      seed: 3,
    });
    expect(result.coherent).toBe(false);
    expect(result.explain).toContain('CONFLITO');
    expect(result.alternatives[0].eligible).toBe(false);
    expect(result.alternatives[0].hardViolations).toContain('material_transition');
    expect(result.alternatives[0].probability).toBe(0);
    expect(result.entropy.structuralCoherence).toBeLessThan(1);
    // e a seleção recusa-se a escolher um candidato eliminado
    expect(() => selectAlternative(result.alternatives, 1)).toThrow(
      'nenhuma alternativa elegível',
    );
  });

  it('preferência violada (repetição) NÃO bloqueia: candidato elegível, risco reportado na entropia', () => {
    const result = proposeAlternatives({
      candidates: [{ id: 'only_grass', label: 'Só relva', material: 'grass' }],
      context: {
        neighborMaterials: ['grass', 'grass'],
        allCandidateMaterials: ['grass'],
      },
      temperature: 1,
      seed: 3,
    });
    // Round 3: evitar_repetição é PREFERÊNCIA (soft) — sem restrição
    // obrigatória violada há candidato elegível e o sistema escolhe,
    // continuando a reportar o risco à parte (entropia ≠ coerência).
    expect(result.coherent).toBe(true);
    expect(result.alternatives[0].eligible).toBe(true);
    expect(result.alternatives[0].violatedRules).toContain('avoid_repetition');
    expect(result.alternatives[0].hardViolations).toHaveLength(0);
    expect(result.entropy.repetitionRisk).toBe(1);
    expect(result.entropy.structuralCoherence).toBeLessThan(1);
  });

  it('seleção aleatória é reprodutível pela mesma seed', () => {
    const k = new WorldKernel({ seed: 7 });
    k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });
    const r = k.proposeFill(b.affected[0], { voidContext: true });
    const s1 = selectAlternative(r.alternatives, 99);
    const s2 = selectAlternative(r.alternatives, 99);
    expect(s1.id).toBe(s2.id);
  });
});

/* ───────────────────────── D10 · sensores ───────────────────────── */

describe('D10 · Sensores: toda operação explica-se com dados observáveis', () => {
  it('explainLast devolve afetados, preservados, custo, motivo e explicação', () => {
    const k = new WorldKernel();
    k.createRegion({ ring: QUAD_A, material: 'grass' });
    const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });
    k.createRegion({
      ring: [
        { x: 50, z: 50 },
        { x: 54, z: 50 },
        { x: 54, z: 54 },
        { x: 50, z: 54 },
      ],
      material: 'grass',
    });
    k.assignMaterial(b.affected[0], 'sand');

    const rep = k.explainLast()!;
    expect(rep.opId).toMatch(/^wb20-op-/);
    expect(rep.intent).toBe('assign_material');
    expect(rep.ok).toBe(true);
    expect(rep.affected.length).toBeGreaterThan(0);
    expect(rep.preserved.length).toBeGreaterThan(0);
    expect(rep.costMs).toBeGreaterThanOrEqual(0);
    expect(rep.explain.length).toBeGreaterThan(30);
  });
});

/* ───────────────────────── determinismo global ───────────────────────── */

describe('Determinismo', () => {
  it('mesma sequência de operações em dois kernels → mesmo snapshot byte-a-byte', () => {
    const run = (): string => {
      const k = new WorldKernel({ seed: 7 });
      const a = k.createRegion({ ring: QUAD_A, material: 'grass' });
      const b = k.createRegion({ ring: QUAD_B, material: 'dirt' });
      k.assignMaterial(a.affected[0], 'sand');
      k.proposeFill(b.affected[0], { voidContext: true });
      k.removeRegion(b.affected[0]);
      return k.snapshotState();
    };
    expect(run()).toBe(run());
  });
});
