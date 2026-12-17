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
import { selectAlternative } from './coAuthor';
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
