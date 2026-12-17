/**
 * WB20-03 · Robustez comportamental — testes que validam as correções
 * pedidas pelo proprietário (e tentam apanhar interpretações erradas).
 *
 * 1. Propagação por dependências indiretas (cadeia A–B–C–D).
 * 2. Sincronização material ↔ geometria visual ↔ colisão.
 * 3. Contexto de vazio NÃO desativa regras de compatibilidade.
 * 5. Separação explícita validação topológica × semântica.
 */
import { describe, expect, it } from 'vitest';
import { strataForMaterial } from './platformPlan';
import { WorldKernel } from './WorldKernel';

const QUAD = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

/* ───────────1 · propagação por dependências indiretas ─────────── */

describe('WB20-03.1 · Propagação por dependências indiretas (cadeia A–B–C–D)', () => {
  it('remover A numa cadeia A–B–C–D: B muda de estado (twin partilhado), C é a fronteira de paragem, D fica intacto', () => {
    const k = new WorldKernel({ seed: 301 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'dirt' });
    const c = k.createRegion({ ring: QUAD(8, 0, 12, 4), material: 'stone' });
    const d = k.createRegion({ ring: QUAD(12, 0, 16, 4), material: 'grass' });
    const snapCD = k.snapshotState([c.affected[0], d.affected[0]]);

    const rep = k.removeRegion(a.affected[0]);

    expect(rep.ok).toBe(true);
    // dependência indireta real: B perdeu o twin partilhado com A
    expect(rep.affected).toContain(a.affected[0]);
    expect(rep.affected).toContain(b.affected[0]);
    // consequência avaliada até C e PAROU (fronteira inalterada)
    expect(rep.propagationStoppedAt).toContain(c.affected[0]);
    expect(rep.affected).not.toContain(c.affected[0]);
    expect(rep.affected).not.toContain(d.affected[0]);
    expect(rep.preserved).toContain(d.affected[0]);
    // C e D byte-idênticos (o vazio não foi reenchido)
    expect(k.snapshotState([c.affected[0], d.affected[0]])).toBe(snapCD);
    expect(rep.explain).toContain('NÃO preenchido');
    expect(k.validate().valid).toBe(true);
  });

  it('criação com vértice no interior de aresta partilhada (T-junction): dono da aresta é afetado indiretamente', () => {
    const k = new WorldKernel({ seed: 302 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'dirt' });
    // N toca A por baixo com um vértice EXATAMENTE na aresta inferior de A
    const n = k.createRegion({
      ring: [
        { x: 0, z: -4 },
        { x: 4, z: -4 },
        { x: 4, z: 0 },
        { x: 2, z: 0 }, // vértice no interior da aresta (0,0)-(4,0) de A
        { x: 0, z: 0 },
      ],
      material: 'sand',
    });
    expect(n.ok).toBe(true);

    // A teve a aresta dividida → anel mudou → afetada (não "preservada")
    expect(n.affected).toContain(a.affected[0]);
    expect(n.affected).toContain(n.affected[0]);
    // B não partilha essa aresta → avaliado como fronteira, não afetado
    expect(n.propagationStoppedAt).toContain(b.affected[0]);
    expect(n.affected).not.toContain(b.affected[0]);
    expect(k.validate().valid).toBe(true);
  });

  it('criação simples adjacente mantém a rotina honesta: quem só ganhou fronteira é afetado, quem não mudou fica preservado', () => {
    const k = new WorldKernel({ seed: 303 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const far = k.createRegion({ ring: QUAD(50, 0, 54, 4), material: 'stone' });
    const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'dirt' });
    expect(b.affected).toContain(a.affected[0]); // ganhou fronteira com B
    expect(b.preserved).toContain(far.affected[0]); // distante, intocado
    expect(b.affected).not.toContain(far.affected[0]);
  });
});

/* ───────────2 · sincronização dos três estratos ─────────── */

describe('WB20-03.2 · Material altera lógico, visual e colisão de forma coordenada', () => {
  it('assignMaterial sincroniza os três estratos (relva → água)', () => {
    const k = new WorldKernel({ seed: 311 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const id = a.affected[0];

    expect(k.getCollision(id)?.walkableTop).toBe(true);
    expect(k.getVisual(id)?.strata).toEqual(strataForMaterial('grass'));

    const rep = k.assignMaterial(id, 'water');
    expect(rep.ok).toBe(true);
    expect(k.getLogical(id)?.material).toBe('water');
    expect(k.getVisual(id)?.strata).toEqual(strataForMaterial('water'));
    expect(k.getCollision(id)?.walkableTop).toBe(false); // água não é caminhável
    expect(k.validate().valid).toBe(true);
    expect(k.validateSemantics().valid).toBe(true);
  });

  it('ADVERSARIAL: dessincronização silenciosa é Apanhada pela validação semântica (topologia continua válida — separação explícita)', () => {
    const k = new WorldKernel({ seed: 312 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const id = a.affected[0];

    // "trapaça": alguém mexe na colisão sem tocar no lógico
    const collision = k.getCollision(id)!;
    collision.walkableTop = false;

    const semantics = k.validateSemantics();
    expect(semantics.valid).toBe(false);
    expect(semantics.problems.join(' ')).toContain('walkableTop');

    // topologia ISENTA: os dois domínios são relatórios distintos
    expect(k.validateTopology().valid).toBe(true);
    // e o combinador exige AMBOS
    expect(k.validate().valid).toBe(false);
    expect(k.validate().semantics.valid).toBe(false);
  });

  it('ADVERSARIAL: estrato visual dessincronizado também é apanhado', () => {
    const k = new WorldKernel({ seed: 313 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
    const visual = k.getVisual(a.affected[0])!;
    visual.strata = strataForMaterial('stone'); // visual diz pedra, lógico diz relva

    const semantics = k.validateSemantics();
    expect(semantics.valid).toBe(false);
    expect(semantics.problems.join(' ')).toContain('strata');
    expect(k.validateTopology().valid).toBe(true);
  });
});

/* ───────────3 · voidContext não desativa regras ─────────── */

describe('WB20-03.3 · Contexto de vazio não contorna a compatibilidade de materiais', () => {
  it('em contexto de vazio, candidato incompatível com a fronteira é VIOLADO (não contornado)', () => {
    const k = new WorldKernel({ seed: 321 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'water' }); // fronteira relva|água

    const r = k.proposeFill(a.affected[0], { voidContext: true });
    const fillGrass = r.alternatives.find((x) => x.id === 'fill_grass');
    const fillStone = r.alternatives.find((x) => x.id === 'fill_stone');
    const fillSand = r.alternatives.find((x) => x.id === 'fill_sand');
    expect(fillGrass?.violatedRules).toContain('material_transition');
    expect(fillStone?.violatedRules).toContain('material_transition');
    // sanfoira continua compatível com água E com relva — coerente é possível
    expect(fillSand?.violatedRules).not.toContain('material_transition');
    // e o "manter aberto" continua presente: nada é preenchido à força
    expect(r.alternatives.some((x) => x.id === 'keep_open')).toBe(true);
  });

  it('vazio protegido continua reportado como decisão (a regra de vazio própria mantém-se)', () => {
    const k = new WorldKernel({ seed: 322 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const r = k.proposeFill(a.affected[0], { voidContext: true });
    expect(r.entropy.note).toContain('grandezas distintas');
    expect(r.alternatives.length).toBeGreaterThanOrEqual(3);
    const sum = r.alternatives.reduce((s, x) => s + x.probability, 0);
    expect(sum).toBeCloseTo(1, 9);
  });
});
