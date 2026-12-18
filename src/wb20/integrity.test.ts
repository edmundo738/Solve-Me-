/**
 * WB20 — ROUND 3: integridade das decisões, ocupação e composição.
 *
 * Tabela adversarial exigida pelo proprietário — cada caso tenta
 * CONTORNAR as regras que governam o mundo:
 *  1. atribuir material já existente → NO_OP, sem cascata;
 *  2. alterar diretamente região bloqueada → recusar + preservar;
 *  3. alterar diretamente vazio protegido → recusar preenchimento;
 *  4. alterar A criando fronteira impossível com B bloqueada → recusar
 *     a OPERAÇÃO INTEIRA, sem estado parcial;
 *  5. forçar candidatos que violam obrigações → nenhum selecionável;
 *  6. criar região material incompatível com vizinha → detetar, nunca
 *     declarar o mundo válido;
 *  7. consultar região inexistente → NOT_FOUND, sem exceção;
 *  8. mutar objeto devolvido por getVisual() → não altera o kernel.
 * Mais: ocupação formal (vazio sem material fictício) e validadores
 * separados (topologia válida ≠ mundo coerente).
 */
import { describe, expect, it } from 'vitest';
import { WorldKernel } from './WorldKernel';
import { proposeAlternatives, selectAlternative } from './coAuthor';
import { strataForMaterial } from './platformPlan';

const QUAD = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

describe('R3.1 · Atribuir o material já existente é NO_OP — nenhuma cascata', () => {
  it('grass→grass: operação sem efeito, versão intacta, vizinhas intocadas', () => {
    const k = new WorldKernel({ seed: 501 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'dirt' });
    const snap = k.snapshotState();
    const version = k.worldVersion;

    const rep = k.assignMaterial(a.affected[0], 'grass');
    expect(rep.ok).toBe(true);
    expect(rep.reason).toBe('NO_OP');
    expect(rep.affected).toEqual([]);
    expect(rep.adapted ?? []).toEqual([]);
    expect(rep.propagationStoppedAt).toEqual([]);
    expect(rep.explain).toContain('sem efeito');
    // nada de mutação: nem versão, nem snapshot, nem proveniência
    expect(k.worldVersion).toBe(version);
    expect(k.snapshotState()).toBe(snap);
    expect(rep.provenance).toBeUndefined();
    // vizinha nem entrou na conversa
    expect(k.getLogical(b.affected[0])?.material).toBe('dirt');
  });
});

describe('R3.2 · Autoridade: região bloqueada recusa alteração direta', () => {
  it('assign em locked → REGION_LOCKED, estado byte-idêntico', () => {
    const k = new WorldKernel({ seed: 502 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', locked: true });
    const snap = k.snapshotState();
    const version = k.worldVersion;

    const rep = k.assignMaterial(a.affected[0], 'water');
    expect(rep.ok).toBe(false);
    expect(rep.reason).toBe('REGION_LOCKED');
    expect(rep.explain).toContain('locked');
    expect(rep.affected).toEqual([]);
    expect(k.getLogical(a.affected[0])?.material).toBe('grass');
    expect(k.snapshotState()).toBe(snap);
    expect(k.worldVersion).toBe(version);
    expect(rep.provenance).toBeUndefined();
  });

  it('remover locked → recusado; remover vazio protegido → VOID_PROTECTED', () => {
    const k = new WorldKernel({ seed: 503 });
    const lockedRegion = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      locked: true,
    });
    const rmLocked = k.removeRegion(lockedRegion.affected[0]);
    expect(rmLocked.ok).toBe(false);
    expect(rmLocked.reason).toBe('LOCKED_PROTECTED');

    const voidRegion = k.createRegion({
      ring: QUAD(6, 0, 10, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    const rmVoid = k.removeRegion(voidRegion.affected[0]);
    expect(rmVoid.ok).toBe(false);
    expect(rmVoid.reason).toBe('VOID_PROTECTED');
    expect(rmVoid.explain).toContain('intenção do designer');
    // o vazio continua no mundo
    expect(k.topology.getRegion(voidRegion.affected[0])).toBeTruthy();
    expect(k.getLogical(voidRegion.affected[0])?.occupancy.kind).toBe('void');
  });
});

describe('R3.3 · Vazio protegido recusa preenchimento direto', () => {
  it('assign material num vazio/forbidden → VOID_PROTECTED, continua vazio', () => {
    const k = new WorldKernel({ seed: 504 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    const snap = k.snapshotState();
    const version = k.worldVersion;

    const rep = k.assignMaterial(v.affected[0], 'sand');
    expect(rep.ok).toBe(false);
    expect(rep.reason).toBe('VOID_PROTECTED');
    expect(rep.explain).toContain('proposeFill'); // diz o caminho legítimo
    const log = k.getLogical(v.affected[0])!;
    expect(log.material).toBeUndefined();
    expect(log.occupancy.kind).toBe('void');
    expect(k.snapshotState()).toBe(snap);
    expect(k.worldVersion).toBe(version);
  });

  it('forma legada protectedVoid:true (sem material) também é recusada', () => {
    const k = new WorldKernel({ seed: 505 });
    const v = k.createRegion({ ring: QUAD(0, 0, 4, 4), protectedVoid: true });
    expect(v.ok).toBe(true);
    const rep = k.assignMaterial(v.affected[0], 'grass');
    expect(rep.ok).toBe(false);
    expect(rep.reason).toBe('VOID_PROTECTED');
    expect(k.getLogical(v.affected[0])?.material).toBeUndefined();
  });
});

describe('R3.4 · Transação: conflito com vizinha bloqueada → NADA muda', () => {
  it('A→água com B locked (terra) → BOUNDARY_CONFLICT, rollback total', () => {
    const k = new WorldKernel({ seed: 506 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const b = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'dirt', locked: true });
    expect(k.evaluateBoundaries(a.affected[0]).every((x) => x.ok)).toBe(true);
    const snap = k.snapshotState();
    const version = k.worldVersion;

    const rep = k.assignMaterial(a.affected[0], 'water');
    expect(rep.ok).toBe(false);
    expect(rep.reason).toBe('BOUNDARY_CONFLICT');
    expect(rep.affected).toEqual([]); // sem estado parcial reportado
    expect(rep.adapted ?? []).toEqual([]);
    expect(rep.explain).toContain('NENHUMA alteração aplicada');
    expect(rep.explain).toContain('locked'); // explica O QUÊ bloqueou a cascata
    // rollback byte-a-byte: seed e vizinha como antes
    expect(k.getLogical(a.affected[0])?.material).toBe('grass');
    expect(k.getLogical(b.affected[0])?.material).toBe('dirt');
    expect(k.snapshotState()).toBe(snap);
    expect(k.worldVersion).toBe(version);
    expect(rep.provenance).toBeUndefined();
    // nenhuma fronteira inválida introduzida
    expect(k.validateBoundaries().valid).toBe(true);
  });
});

describe('R3.5 · Restrições obrigatórias antes das probabilidades', () => {
  it('candidatos que violam obrigações ficam inelegíveis e nunca são selecionados', () => {
    const k = new WorldKernel({ seed: 507 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    const r = k.proposeFill(v.affected[0]); // keep_open +3 preenchimentos
    const fills = r.alternatives.filter((alt) => alt.id.startsWith('fill_'));
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) {
      expect(fill.eligible).toBe(false);
      expect(fill.hardViolations).toContain('protected_void_stays_open');
      expect(fill.probability).toBe(0);
      expect(fill.violatedRules).toContain('protected_void_stays_open'); // visível
    }
    const keep = r.alternatives.find((alt) => alt.id === 'keep_open');
    expect(keep?.eligible).toBe(true);
    // qualquer seed escolhe sempre keep_open
    for (const seed of [1, 7, 99, 12345]) {
      expect(selectAlternative(r.alternatives, seed).id).toBe('keep_open');
    }

    // lista FORÇADA com um elegível e um eliminado → só o elegível sai
    const mixed = k.proposeFill(v.affected[0], {
      input: {
        candidates: [
          { id: 'fill_grass', label: 'Preencher de relva', material: 'grass' },
          { id: 'keep_open', label: 'Manter aberto' },
        ],
      },
    });
    expect(mixed.alternatives.find((alt) => alt.id === 'fill_grass')?.eligible).toBe(false);
    for (const seed of [2, 44, 777]) {
      expect(selectAlternative(mixed.alternatives, seed).id).toBe('keep_open');
    }
  });
});

describe('R3.6 · Criação incompatível é detetada — mundo não declarado válido', () => {
  it('relva+água adjacentes: criação aceite, fronteira reportada, reparo por adaptação', () => {
    const k = new WorldKernel({ seed: 508 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const g = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'water' });
    expect(a.ok && g.ok).toBe(true);
    // criação NÃO é recusada em silêncio nem escondida: aviso no relatório
    expect(g.explain).toContain('ATENÇÃO');
    expect(g.explain).toContain('INVÁLIDO');
    // separação explícita: topologia ok, fronteiras não, mundo não
    expect(k.validateTopology().valid).toBe(true);
    const boundaries = k.validateBoundaries();
    expect(boundaries.valid).toBe(false);
    expect(boundaries.problems.join(' ')).toContain('grass ↔ water');
    expect(k.validate().valid).toBe(false);
    expect(k.validate().boundaries.valid).toBe(false);

    // e uma operação legítima repara: água → areia (areia|relva é válida)
    const fix = k.assignMaterial(g.affected[0], 'sand');
    expect(fix.ok).toBe(true);
    expect(k.validateBoundaries().valid).toBe(true);
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.7 · Consultas a região inexistente → NOT_FOUND sem exceção', () => {
  it('todas as rotas de consulta/mutação devolvem resultado, nunca lançam', () => {
    const k = new WorldKernel({ seed: 509 });
    k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const missing = 'reg_99999';

    expect(k.assignMaterial(missing, 'grass').reason).toBe('NOT_FOUND');
    expect(k.removeRegion(missing).reason).toBe('NOT_FOUND');
    const fill = k.proposeFill(missing);
    expect(fill.coherent).toBe(false);
    expect(fill.reason).toBe('NOT_FOUND');
    expect(fill.alternatives).toEqual([]);
    expect(fill.explain).toContain('não encontrada');
    const sel = k.select(missing, { kind: 'face', face: 'top' });
    expect(sel.ok).toBe(false);
    expect(() => k.relations(missing)).not.toThrow();
    expect(k.evaluateBoundaries(missing)).toEqual([]);
    expect(k.getLogical(missing)).toBeUndefined();
    expect(k.getVisual(missing)).toBeUndefined();
    expect(k.getCollision(missing)).toBeUndefined();
    // nada mudou no mundo
    expect(k.validateTopology().regionCount).toBe(1);
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.8 · getVisual/getCollision/getLogical devolvem cópias', () => {
  it('mutar o objeto devolvido NUNCA altera o estado interno', () => {
    const k = new WorldKernel({ seed: 510 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });

    const v1 = k.getVisual(a.affected[0])!;
    const c1 = k.getCollision(a.affected[0])!;
    const l1 = k.getLogical(a.affected[0])!;
    v1.overhangMeters = 9.9;
    v1.strata[0].thicknessMeters = 99;
    c1.walkableTop = false;
    l1.material = 'water';
    l1.authority.locked = true;

    // estado interno intacto
    const v2 = k.getVisual(a.affected[0])!;
    expect(v2.overhangMeters).toBe(0.35);
    expect(v2.strata).toEqual(strataForMaterial('grass'));
    expect(k.getCollision(a.affected[0])?.walkableTop).toBe(true);
    expect(k.getLogical(a.affected[0])?.material).toBe('grass');
    expect(k.getLogical(a.affected[0])?.authority.locked).toBe(false);
    expect(k.validateOccupancy().valid).toBe(true);
    expect(k.validateAuthority().valid).toBe(true);
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.9 · Ocupação formal: vazio sem material fictício', () => {
  it('região void: sem material, estratos coerentes, validadores verdes', () => {
    const k = new WorldKernel({ seed: 511 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    expect(v.ok).toBe(true);
    const log = k.getLogical(v.affected[0])!;
    expect(log.material).toBeUndefined(); // NUNCA material fictício
    expect(log.occupancy).toEqual({
      kind: 'void',
      intent: 'intentional',
      fillPolicy: 'forbidden',
    });
    expect(log.authority).toEqual({ locked: false, autoAdapt: true, owner: 'designer' });
    expect(log.protectedVoid).toBe(true); // espelho de leitura
    expect(k.getVisual(v.affected[0])?.strata).toEqual([]);
    expect(k.getCollision(v.affected[0])?.walkableTop).toBe(false);
    expect(k.validateOccupancy().valid).toBe(true);
    expect(k.validateAuthority().valid).toBe(true);
    expect(k.validateWorld().valid).toBe(true);
    // proposta de preenchimento: keep_open vence (proibição = obrigação)
    const p = k.proposeFill(v.affected[0]);
    expect(p.alternatives[0].id).toBe('keep_open');
    expect(p.coherent).toBe(true);
  });

  it('specs ambíguos são rejeitados (SPEC_INVALID) antes de tocar no DCEL', () => {
    const k = new WorldKernel({ seed: 512 });
    const legacy = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      protectedVoid: true,
    });
    expect(legacy.ok).toBe(false);
    expect(legacy.reason).toBe('SPEC_INVALID');
    expect(legacy.explain).toContain('material');

    const mixed = k.createRegion({
      ring: QUAD(6, 0, 10, 4),
      occupancy: { kind: 'void', intent: 'reserved', fillPolicy: 'allowed' },
      material: 'grass',
    });
    expect(mixed.ok).toBe(false);
    expect(mixed.reason).toBe('SPEC_INVALID');

    const empty = k.createRegion({ ring: QUAD(12, 0, 16, 4) });
    expect(empty.ok).toBe(false);
    expect(empty.reason).toBe('SPEC_INVALID');

    // nada foi criado
    expect(k.validateTopology().regionCount).toBe(0);
    expect(k.validate().valid).toBe(true); // mundo vazio é trivialmente válido
  });
});

describe('R3.10 · Validadores separados: topologia válida ≠ mundo coerente', () => {
  it('região criada direto no DCEL: topologia ok; ocupação e autoridade falham', () => {
    const k = new WorldKernel({ seed: 513 });
    k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const direct = k.topology.createRegion({
      layer: 0,
      elevation: { baseY: 0, topY: 1 },
      semanticFamily: 'stone',
      outerRing: QUAD(6, 0, 10, 4),
      origin: 'manual',
      seed: 1,
    });
    expect(direct.ok).toBe(true);

    expect(k.validateTopology().valid).toBe(true);
    const occupancy = k.validateOccupancy();
    expect(occupancy.valid).toBe(false);
    expect(occupancy.problems.join(' ')).toContain('sem material lógico');
    const authority = k.validateAuthority();
    expect(authority.valid).toBe(false);
    expect(authority.problems.join(' ')).toContain('autoridade');

    const world = k.validateWorld();
    expect(world.valid).toBe(false);
    expect(world.occupancy.valid).toBe(false);
    expect(world.authority.valid).toBe(false);
    expect(world.boundaries.valid).toBe(true); // domínios são distintos
    expect(world.semantics.valid).toBe(false); // alias legado = ocupação
    // "topologia válida" continua a ser reportada como tal — sem fundir
    expect(world.regionCount).toBe(2);
  });

  it('mundo saudável passa nos quatro domínios', () => {
    const k = new WorldKernel({ seed: 514 });
    k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'dirt' });
    expect(k.validateTopology().valid).toBe(true);
    expect(k.validateOccupancy().valid).toBe(true);
    expect(k.validateBoundaries().valid).toBe(true);
    expect(k.validateAuthority().valid).toBe(true);
    expect(k.validateWorld().valid).toBe(true);
  });
});

/* ─────────────── ROUND 3.1 — integridade final (auditoria) ─────────────── */

describe('R3.11 · Vazio forbidden com protectedVoid:false → SPEC_INVALID', () => {
  it('contradição rejeitada ANTES do DCEL (nunca criação aceita + mundo inválido)', () => {
    const k = new WorldKernel({ seed: 515 });
    const bad = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
      protectedVoid: false, // espelho contraditório — proibido
    });
    expect(bad.ok).toBe(false);
    expect(bad.reason).toBe('SPEC_INVALID');
    expect(bad.explain).toContain('contradiz');
    expect(k.validateTopology().regionCount).toBe(0); // DCEL intocado
    expect(k.validate().valid).toBe(true); // mundo vazio, nada pendente

    // a forma coerente continua a funcionar (espelho DERIVADO do occupancy)
    const good = k.createRegion({
      ring: QUAD(6, 0, 10, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    expect(good.ok).toBe(true);
    expect(k.getLogical(good.affected[0])?.protectedVoid).toBe(true);
    expect(k.validateAuthority().valid).toBe(true);
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.12 · Lista de candidatos vazia → NO_CANDIDATES sem exceção', () => {
  it('proposeFill([]) e proposeAlternatives([]) devolvem resposta explícita', () => {
    const k = new WorldKernel({ seed: 516 });
    const a = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const version = k.worldVersion;

    const r = k.proposeFill(a.affected[0], { input: { candidates: [] } });
    expect(r.reason).toBe('NO_CANDIDATES');
    expect(r.coherent).toBe(false);
    expect(r.alternatives).toEqual([]);
    expect(r.proposal).toBeUndefined(); // sem proposta a guardar
    expect(r.explain).toContain('NO_CANDIDATES');
    expect(Number.isFinite(r.entropy.shannonUncertainty)).toBe(true);
    expect(Number.isFinite(r.entropy.structuralCoherence)).toBe(true);
    expect(k.worldVersion).toBe(version); // sem alterações ao mundo

    // caminho direto do módulo também não lança
    const direct = proposeAlternatives({
      candidates: [],
      context: { neighborMaterials: [], allCandidateMaterials: [] },
      temperature: 1,
      seed: 1,
    });
    expect(direct.coherent).toBe(false);
    expect(direct.alternatives).toEqual([]);
    expect(direct.explain).toContain('NO_CANDIDATES');
    expect(() => selectAlternative(direct.alternatives, 1)).toThrow();
  });
});

describe('R3.13 · Ciclo proposal-only completo: proposta → escolha → reavaliação → commit', () => {
  it('direto continua recusado; confirmFillProposal efetiva fill_sand com reavaliação', () => {
    const k = new WorldKernel({ seed: 517 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'reserved', fillPolicy: 'proposal-only' },
    });
    k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'grass' });

    // atribuição direta continua recusada — o ciclo é fechado
    const direct = k.assignMaterial(v.affected[0], 'sand');
    expect(direct.ok).toBe(false);
    expect(direct.reason).toBe('VOID_PROPOSAL_ONLY');

    const p = k.proposeFill(v.affected[0]);
    expect(p.proposal).toBeDefined();
    expect(p.proposal?.regionId).toBe(v.affected[0]);
    expect(p.proposal?.worldVersion).toBe(k.worldVersion);
    expect(p.proposal?.alternatives.length).toBeGreaterThan(1);
    const alt = p.alternatives.find((x) => x.id === 'fill_sand');
    expect(alt?.eligible).toBe(true);
    // a PROPOSTA não mutou nada
    expect(k.getLogical(v.affected[0])?.occupancy.kind).toBe('void');
    const versionBefore = k.worldVersion;

    const conf = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'fill_sand',
    });
    expect(conf.ok).toBe(true);
    expect(conf.intent).toBe('confirm_fill');
    expect(conf.provenance).toEqual({ before: versionBefore, after: k.worldVersion });
    expect(k.worldVersion).toBe(versionBefore + 1);
    const log = k.getLogical(v.affected[0])!;
    expect(log.occupancy).toEqual({ kind: 'solid', material: 'sand' });
    expect(log.material).toBe('sand');
    expect(k.getVisual(v.affected[0])?.strata).toEqual(strataForMaterial('sand'));
    expect(k.getCollision(v.affected[0])?.walkableTop).toBe(true);
    expect(k.validate().valid).toBe(true);
    expect(conf.explain).toContain('reavaliada');

    // proposta desconhecida → NO_PROPOSAL (nunca exceção)
    const nope = k.confirmFillProposal({
      proposalId: 'fill_prop_999',
      alternativeId: 'fill_sand',
    });
    expect(nope.ok).toBe(false);
    expect(nope.reason).toBe('NO_PROPOSAL');
  });
});

describe('R3.14 · Mundo mudou depois da proposta → PROPOSAL_STALE, sem mutação', () => {
  it('reavaliação deteta candidato ilegível e nada é efetivado', () => {
    const k = new WorldKernel({ seed: 518 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'reserved', fillPolicy: 'proposal-only' },
    });
    const a = k.createRegion({ ring: QUAD(4, 0, 8, 4), material: 'grass' });

    const p = k.proposeFill(v.affected[0]);
    expect(p.alternatives.find((x) => x.id === 'fill_grass')?.eligible).toBe(true);

    // o mundo muda: a vizinha passa a água (relva|água = ilegal para fill_grass)
    const change = k.assignMaterial(a.affected[0], 'water');
    expect(change.ok).toBe(true);
    const snapAfterChange = k.snapshotState();
    const versionAfterChange = k.worldVersion;

    const conf = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'fill_grass',
    });
    expect(conf.ok).toBe(false);
    expect(conf.reason).toBe('PROPOSAL_STALE');
    expect(conf.explain).toContain('obsoleta');
    expect(conf.explain).toContain('fill_grass');
    expect(conf.provenance).toBeUndefined(); // não houve mutação
    expect(k.worldVersion).toBe(versionAfterChange);
    expect(k.snapshotState()).toBe(snapAfterChange);
    expect(k.getLogical(v.affected[0])?.occupancy.kind).toBe('void'); // continua proposta
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.15 · Vazio forbidden: recusa absoluta mesmo com proposta', () => {
  it('confirmar qualquer alternativa de vazio protegido → VOID_PROTECTED, sem mutação', () => {
    const k = new WorldKernel({ seed: 519 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'intentional', fillPolicy: 'forbidden' },
    });
    const p = k.proposeFill(v.affected[0]);
    expect(p.proposal).toBeDefined();
    const snap = k.snapshotState();
    const version = k.worldVersion;

    const fill = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'fill_sand',
    });
    expect(fill.ok).toBe(false);
    expect(fill.reason).toBe('VOID_PROTECTED');
    expect(fill.explain).toContain('Recusa absoluta');

    // ABSOLUTA: nem "manter aberto" passa — nenhuma operação de confirmação
    const keep = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'keep_open',
    });
    expect(keep.ok).toBe(false);
    expect(keep.reason).toBe('VOID_PROTECTED');

    expect(k.snapshotState()).toBe(snap);
    expect(k.worldVersion).toBe(version);
    expect(k.getLogical(v.affected[0])?.occupancy.kind).toBe('void');
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.16 · PlatformPlan completo (preparação Round 4)', () => {
  it('plano carrega furos, área LÍQUIDA, elevação e camada — determinístico', () => {
    const k = new WorldKernel({ seed: 520 });
    // donut (anéis na convenção do backend: exterior CW, furo CCW)
    const donut = k.createRegion({
      ring: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
        { x: 10, z: 10 },
        { x: 10, z: 0 },
      ],
      holes: [
        [
          { x: 3, z: 3 },
          { x: 7, z: 3 },
          { x: 7, z: 7 },
          { x: 3, z: 7 },
        ],
      ],
      material: 'grass',
      baseY: 0.5,
      topY: 2,
    });
    expect(donut.ok).toBe(true);

    const plan = k.planPlatform(donut.affected[0]);
    expect('ok' in plan).toBe(false);
    if (!('ok' in plan)) {
      expect(plan.outerRing).toHaveLength(4);
      expect(plan.holes).toHaveLength(1);
      expect(plan.holes[0]).toHaveLength(4);
      expect(plan.elevation).toEqual({ baseY: 0.5, topY: 2 });
      expect(plan.layer).toBe(0);
      // ÁREA LÍQUIDA:100 −16 =84 (furos não contam para a superfície)
      expect(plan.areaSqMeters).toBeCloseTo(84, 3);
      expect(plan.vertexCount).toBe(4);
      expect(plan.overhangMeters).toBeGreaterThan(0);
      expect(plan.strata.length).toBeGreaterThanOrEqual(2);
      // determinismo: mesmo plano byte-a-byte
      const again = k.planPlatform(donut.affected[0]);
      expect(JSON.stringify(again)).toBe(JSON.stringify(plan));
    }
    // sem furos: área = exterior (compat D5)
    const solid = k.createRegion({ ring: QUAD(20, 0, 24, 4), material: 'dirt' });
    const solidPlan = k.planPlatform(solid.affected[0]);
    if (!('ok' in solidPlan)) {
      expect(solidPlan.holes).toEqual([]);
      expect(solidPlan.areaSqMeters).toBeCloseTo(16, 3);
      expect(solidPlan.material).toBe('dirt');
    }
  });
});

/* ─────────────── ROUND 3.2 — ciclo de vida + coerência (auditoria) ─────────────── */

describe('R3.17 · Reutilização de proposta (Round 3.2)', () => {
  it('confirmar e reutilizar o mesmo id com outra alternativa → PROPOSAL_ALREADY_CONSUMED', () => {
    const k = new WorldKernel({ seed: 521 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'reserved', fillPolicy: 'proposal-only' },
    });
    const p = k.proposeFill(v.affected[0]);
    expect(p.proposal).toBeDefined();

    const first = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'fill_sand',
    });
    expect(first.ok).toBe(true);
    const snap = k.snapshotState();
    const version = k.worldVersion;

    const again = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'fill_stone',
    });
    expect(again.ok).toBe(false);
    expect(again.reason).toBe('PROPOSAL_ALREADY_CONSUMED');
    expect(k.snapshotState()).toBe(snap);
    expect(k.worldVersion).toBe(version);
    expect(k.getLogical(v.affected[0])?.material).toBe('sand'); // segue sand
    expect(k.validate().valid).toBe(true);
  });

  it('adulteração externa do array de candidatos não afeta o snapshot guardado', () => {
    const k = new WorldKernel({ seed: 522 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'reserved', fillPolicy: 'proposal-only' },
    });
    const evil: Array<{ id: string; label: string; material?: 'grass' | 'dirt' | 'sand' | 'stone' }> = [
      { id: 'keep_open', label: 'Manter aberto' },
      { id: 'fill_sand', label: 'Preencher com areia', material: 'sand' },
    ];
    const p = k.proposeFill(v.affected[0], { input: { candidates: evil } });
    expect(p.proposal).toBeDefined();

    // adversário mexe no array original DEPOIS da proposta criada
    evil.push({ id: 'evil', label: 'maldoso', material: 'stone' });
    evil[1].label = 'HACKED';

    // o snapshot guardado está congelado e intacto
    const stored = p.proposal!.alternatives;
    expect(stored).toHaveLength(2);
    expect(stored.find((a) => a.id === 'fill_sand')?.label).toBe('Preencher com areia');
    expect(Object.isFrozen(stored)).toBe(true);
    expect(Object.isFrozen(stored[0])).toBe(true);

    // e a confirmação usa o snapshot: fill_sand continua válido
    const conf = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'fill_sand',
    });
    expect(conf.ok).toBe(true);
    expect(k.getLogical(v.affected[0])?.material).toBe('sand');
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.18 · PlatformPlan usa o material da ocupação ATUAL (Round 3.2)', () => {
  it('relva → areia: plano e estratos acompanham a ocupação, não semanticFamily', () => {
    const k = new WorldKernel({ seed: 523 });
    const r = k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass' });
    const before = k.planPlatform(r.affected[0]);
    expect('ok' in before).toBe(false);
    if (!('ok' in before)) {
      expect(before.material).toBe('grass');
      expect(before.strata).toEqual(strataForMaterial('grass'));
    }

    const change = k.assignMaterial(r.affected[0], 'sand');
    expect(change.ok).toBe(true);

    // semanticFamily pode ficar 'grass' (espelho antigo) — o plano NÃO
    // depende dele: material e estratos vêm da ocupação lógica atual.
    const plan = k.planPlatform(r.affected[0]);
    expect('ok' in plan).toBe(false);
    if (!('ok' in plan)) {
      expect(plan.material).toBe('sand');
      expect(plan.strata).toEqual(strataForMaterial('sand'));
    }
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.19 · Vazio proposal-only → confirmação → plano terrestre (Round 3.2)', () => {
  it('sem ocupação sólida não há plano; após confirmar fill_sand o plano usa areia', () => {
    const k = new WorldKernel({ seed: 524 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'reserved', fillPolicy: 'proposal-only' },
    });

    const none = k.planPlatform(v.affected[0]);
    expect(none).toEqual({ ok: false, reason: 'REGION_NOT_SOLID' });
    expect(k.planPlatform('nao-existe')).toEqual({ ok: false, reason: 'REGION_NOT_FOUND' });

    const p = k.proposeFill(v.affected[0]);
    expect(p.proposal).toBeDefined();
    const conf = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'fill_sand',
    });
    expect(conf.ok).toBe(true);

    const plan = k.planPlatform(v.affected[0]);
    expect('ok' in plan).toBe(false);
    if (!('ok' in plan)) {
      expect(plan.material).toBe('sand');
      expect(plan.strata).toEqual(strataForMaterial('sand'));
      expect(plan.elevation.topY).toBeGreaterThan(plan.elevation.baseY);
    }
    expect(k.validate().valid).toBe(true);
  });
});

describe('R3.20 · Imutabilidade PROFUNDA das alternativas (Round 3.2.1)', () => {
  it('arrays internos congelados: adulteração não muda o snapshot nem a decisão', () => {
    const k = new WorldKernel({ seed: 525 });
    const v = k.createRegion({
      ring: QUAD(0, 0, 4, 4),
      occupancy: { kind: 'void', intent: 'reserved', fillPolicy: 'proposal-only' },
    });
    const p = k.proposeFill(v.affected[0]);
    expect(p.proposal).toBeDefined();
    const alt = p.proposal!.alternatives.find((a) => a.id === 'fill_sand');
    expect(alt).toBeDefined();

    // a decisão DEVOLVIDA é o mesmo snapshot congelado da proposta
    const returned = p.alternatives.find((a) => a.id === 'fill_sand');
    expect(returned).toBe(alt);

    // profundidade: objeto exterior + os3 arrays internos, todos congelados
    expect(Object.isFrozen(alt)).toBe(true);
    expect(Object.isFrozen(p.proposal!.alternatives)).toBe(true);
    expect(Object.isFrozen(alt!.hardViolations)).toBe(true);
    expect(Object.isFrozen(alt!.satisfiedRules)).toBe(true);
    expect(Object.isFrozen(alt!.violatedRules)).toBe(true);

    const hvBefore = [...alt!.hardViolations];
    const srBefore = [...alt!.satisfiedRules];
    const vrBefore = [...alt!.violatedRules];

    // tentativa de adulteração dos arrays internos (strict mode lança;
    // capturamos para provar que em qualquer caso nada muda)
    try {
      (alt!.hardViolations as unknown as string[]).push('FORJADO');
    } catch {
      /* congelado */
    }
    try {
      (alt!.satisfiedRules as unknown as string[]).splice(0, 1, 'FORJADO');
    } catch {
      /* congelado */
    }
    try {
      (p.proposal!.alternatives as unknown[]).length = 0;
    } catch {
      /* congelado */
    }

    expect(alt!.hardViolations).toEqual(hvBefore);
    expect(alt!.satisfiedRules).toEqual(srBefore);
    expect(alt!.violatedRules).toEqual(vrBefore);
    expect(p.proposal!.alternatives.find((a) => a.id === 'fill_sand')).toBe(alt);
    expect(p.proposal!.alternatives.length).toBeGreaterThan(1);

    // e a proposta continua a FUNCIONAR após a adulteração falhada
    const conf = k.confirmFillProposal({
      proposalId: p.proposal!.id,
      alternativeId: 'fill_sand',
    });
    expect(conf.ok).toBe(true);
    expect(k.getLogical(v.affected[0])?.material).toBe('sand');
    expect(k.validate().valid).toBe(true);
  });
});
