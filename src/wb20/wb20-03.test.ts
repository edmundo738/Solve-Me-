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

    // "trapaça": alguém mexe na colisão INTERNA (superfície pública
    // documentada) sem tocar no lógico — os getters oficiais devolvem
    // cópias e não servem para isto (Round 3)
    const collision = k.collisions.get(id)!;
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
    const visual = k.visuals.get(a.affected[0])!;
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

/* ───────────4 · Auditoria round 2: void protegido REAL + cadeia com adaptações ─────────── */

describe('WB20-03.4 · Auditoria round 2 — void protegido e cadeia com adaptações reais', () => {
  it('ADVERSARIAL · void protegido: preenchimento nunca vence — keep_open ganha mesmo sem voidContext', () => {
    const k = new WorldKernel();
    // Round 3: vazio PROTEGIDO de verdade — ocupação void, SEM material
    // fictício; a proteção está no ESTADO (fillPolicy), não no contexto
    const r = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    expect(r.ok).toBe(true);
    expect(k.getLogical(r.affected[0])?.material).toBeUndefined();
    expect(k.getLogical(r.affected[0])?.occupancy.kind).toBe('void');

    // chamada normal (SEM voidContext): ainda assim keep_open é a melhor
    const fill = k.proposeFill(r.affected[0]);
    const fillGrass = fill.alternatives.find((a) => a.id === 'fill_grass');
    expect(fillGrass?.violatedRules).toContain('protected_void_stays_open');
    expect(fill.alternatives[0].id).toBe('keep_open');
    expect(fill.coherent).toBe(true);
    expect(fill.explain).toContain('Manter aberto');

    // ADVERSARIAL: tentativa de forçar candidatos só de preenchimento
    // (sem keep_open) — nenhum preenchimento pode ser coerente num void protegido
    const forced = k.proposeFill(r.affected[0], {
      input: {
        candidates: [
          { id: 'fill_grass', label: 'Preencher de relva', material: 'grass' },
          { id: 'fill_stone', label: 'Preencher de pedra', material: 'stone' },
        ],
      },
    });
    expect(forced.coherent).toBe(false);
    expect(forced.reason).toBe('NO_COHERENT_ALTERNATIVE');
    expect(forced.explain).toContain('CONFLITO');
    // nada foi modificado: o void continua void
    expect(k.evaluateBoundaries(r.affected[0]).every((x) => x.ok)).toBe(true);
  });

  it('ADVERSARIAL · cadeia de dependências: A→B→C adapta materiais de verdade e para em D', () => {
    const build = () => {
      const k = new WorldKernel({ seed: 7 });
      const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
      const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'grass' });
      const c = k.createRegion({ ring: QUAD(8, 0, 12, 4), material: 'grass' });
      const d = k.createRegion({ ring: QUAD(12, 0, 16, 4), material: 'grass' });
      expect(a.ok && b.ok && c.ok && d.ok).toBe(true);
      // cadeia por aresta: A|B|C|D
      return {
        k,
        ids: [a.affected[0], b.affected[0], c.affected[0], d.affected[0]] as const,
      };
    };

    const { k, ids } = build();
    const [idA, idB, idC, idD] = ids;
    const rep = k.assignMaterial(idA, 'water');
    expect(rep.ok).toBe(true);

    // ADAPTAÇÕES REAIS — não é marcação: B e C mudaram de composição
    expect([...(rep.adapted ?? [])].sort()).toEqual([idB, idC].sort());
    expect(k.getLogical(idB)?.material).toBe('sand'); // vizinhança com água
    expect(k.getLogical(idC)?.material).toBe('dirt'); // vizinhança com sand
    // a cadeia PÁROU em D: avaliada, mantida (estabilidade de empate)
    expect(rep.affected).toContain(idD);
    expect(rep.propagationStoppedAt).toContain(idD);
    expect(k.getLogical(idD)?.material).toBe('grass');
    // o seed é edição explícita e mantém-se
    expect(k.getLogical(idA)?.material).toBe('water');
    expect(k.validate().valid).toBe(true);
    expect(k.validateSemantics().valid).toBe(true);
    expect(rep.explain).toContain('parou');

    // determinismo: mesmo estado inicial + mesma operação → mesmas adaptações
    const second = build();
    const rep2 = second.k.assignMaterial(idA, 'water');
    expect([...(rep2.adapted ?? [])].sort()).toEqual([...(rep.adapted ?? [])].sort());
    expect(second.k.getLogical(idB)?.material).toBe('sand');
    expect(second.k.getLogical(idC)?.material).toBe('dirt');
    expect(second.k.getLogical(idD)?.material).toBe('grass');
  });

  it('ADVERSARIAL · observação4a: região criada direto no DCEL sem material lógico é detetada', () => {
    const k = new WorldKernel();
    const ok = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    expect(ok.ok).toBe(true);
    // bypass deliberado do kernel — direto no backend público
    const direct = k.topology.createRegion({
      layer: 0,
      elevation: { baseY: 0, topY: 1 },
      semanticFamily: 'stone',
      outerRing: QUAD(6, 0, 10, 4),
      origin: 'manual',
      seed: 1,
    });
    expect(direct.ok).toBe(true);
    const sem = k.validateSemantics();
    expect(sem.valid).toBe(false);
    expect(sem.problems.join(' ')).toContain('sem material lógico');
    // separação explícita: a topologia pode estar válida com o problema presente
    expect(k.validateTopology().valid).toBe(true);
  });
});
