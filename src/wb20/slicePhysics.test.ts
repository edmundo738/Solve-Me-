/**
 * VERTICAL SLICE — testes da física do personagem (pura, sem browser).
 * Cada regra do controller tem o seu vermelho potencial aqui.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  groundUnder,
  initialCharState,
  stepPhysics,
  type CharState,
  type SliceSolid,
} from './slicePhysics';

const QUAD = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 },
];

/** Chão grande top0 (y=0) numa volta testada. */
const FLOOR: SliceSolid = {
  regionId: 'floor',
  outer: QUAD(-20, -20, 20, 20),
  holes: [],
  baseY: 0,
  topY: 0,
  walkable: true,
};

const PARAMS = {
  ...DEFAULT_PARAMS,
  spawn: { x: 0, y: 2, z: 0 },
};

function run(
  solids: SliceSolid[],
  start: Partial<CharState>,
  inputs: Array<{ mx?: number; mz?: number; jump?: boolean }>,
  dt = 1 / 60,
): CharState {
  let s: CharState = {
    ...initialCharState(solids, PARAMS.spawn),
    ...start,
  };
  for (const input of inputs) {
    s = stepPhysics(
      solids,
      s,
      { mx: input.mx ?? 0, mz: input.mz ?? 0, jump: input.jump ?? false },
      dt,
      PARAMS,
    );
  }
  return s;
}

describe('slicePhysics — gravidade e atrissagem', () => {
  it('cai e aterrissa EXATAMENTE no topY do chão (nunca atravessa)', () => {
    const s = run([FLOOR], { y: 3, vy: 0, grounded: false }, new Array(240).fill({}));
    expect(s.grounded).toBe(true);
    expect(s.y).toBeCloseTo(0, 6);
    expect(s.vy).toBe(0);
  });

  it('queda rápida (v de12 m/s) não tunela através do piso', () => {
    const s = run([FLOOR], { y: 6, vy: -12, grounded: false }, new Array(60).fill({}));
    expect(s.grounded).toBe(true);
    expect(s.y).toBeGreaterThanOrEqual(0 - 1e-9);
    expect(s.y).toBeCloseTo(0, 6);
  });

  it('groundUnder devolve o MAIOR topY compatível (degrau)', () => {
    const step: SliceSolid = {
      regionId: 'step',
      outer: QUAD(2, -2, 6, 2),
      holes: [],
      baseY: 0,
      topY: 0.55,
      walkable: true,
    };
    expect(groundUnder([FLOOR, step], 0, 0, 0, 0.6)).toBe(0);
    expect(groundUnder([FLOOR, step], 4, 0, 0, 0.6)).toBe(0.55);
    // degrau acima do stepUp não conta como chão a andar
    expect(groundUnder([FLOOR, step], 4, 0, 0, 0.3)).toBe(0);
  });
});

describe('slicePhysics — movimento, paredes e degraus', () => {
  it('anda sobre o chão a velocidade de cruzeiro', () => {
    const s = run([FLOOR], { grounded: true, y: 0 }, new Array(60).fill({ mx: 1 }));
    expect(s.x).toBeCloseTo(DEFAULT_PARAMS.moveSpeed * 1, 1); //1 s
    expect(s.grounded).toBe(true);
    expect(s.traveled).toBeGreaterThan(3.5);
  });

  it('parede alta bloqueia (topY > pés+stepUp) e DESLIZA ao longo dela', () => {
    const wall: SliceSolid = {
      regionId: 'wall',
      outer: QUAD(3, -10, 4, 10),
      holes: [],
      baseY: 0,
      topY: 3,
      walkable: true,
    };
    // empurra para +x contra a parede e +z ao mesmo tempo → desliza em z
    const s = run([FLOOR, wall], { grounded: true, y: 0 }, new Array(90).fill({ mx: 1, mz: 1 }));
    expect(s.x).toBeLessThan(3); // nunca entrou na parede
    expect(Math.abs(s.z)).toBeGreaterThan(1); // mas deslizou em z
    expect(s.grounded).toBe(true);
  });

  it('degrau dentro do stepUp é SUBIDO a andar (sem salto)', () => {
    const step: SliceSolid = {
      regionId: 'step',
      outer: QUAD(2, -4, 8, 4),
      holes: [],
      baseY: 0,
      topY: 0.55,
      walkable: true,
    };
    //60 ticks ≈ x4.5 — o personagem fica EM CIMA do degrau (120 ticks passaria para lá)
    const s = run([FLOOR, step], { grounded: true, y: 0 }, new Array(60).fill({ mx: 1 }));
    expect(s.x).toBeGreaterThan(3);
    expect(s.x).toBeLessThan(8);
    expect(s.y).toBeCloseTo(0.55, 6); // subiu o degrau
    expect(s.grounded).toBe(true);
  });

  it('furo no chão (hole) = cai — colisões respeitam os vazios', () => {
    const withHole: SliceSolid = {
      regionId: 'holed',
      outer: QUAD(-20, -20, 20, 20),
      holes: [QUAD(-1, -1, 1, 1)],
      baseY: 0,
      topY: 0,
      walkable: true,
    };
    const s = run([withHole], { grounded: true, y: 0 }, new Array(240).fill({ mx: 1, mz: 1 }));
    // atravessou para o furo e caiu (respawn ou em queda)
    expect(s.respawns + (s.grounded ? 0 : 1)).toBeGreaterThan(0);
  });
});

describe('slicePhysics — salto, respawn e determinismo', () => {
  it('salto atinge≈1.2 m e volta a aterrissar', () => {
    let s = run([FLOOR], { grounded: true, y: 0 }, [{ jump: true }]);
    expect(s.grounded).toBe(false);
    expect(s.vy).toBeCloseTo(DEFAULT_PARAMS.jumpVelocity, 6);
    let peak = s.y;
    for (let i = 0; i < 180; i++) {
      s = stepPhysics([FLOOR], s, { mx: 0, mz: 0, jump: false }, 1 / 60, PARAMS);
      peak = Math.max(peak, s.y);
    }
    expect(peak).toBeGreaterThan(1.1);
    expect(peak).toBeLessThan(1.45);
    expect(s.grounded).toBe(true);
    expect(s.y).toBeCloseTo(0, 6);
  });

  it('cair abaixo do killY dá RESPAWN no spawn (contador honesto)', () => {
    // Sem chão: cai, morre UMA vez e volta ao spawn — o loop continua
    // (morrer repetidamente num vazio é honesto, não é teleport mágico).
    let s: CharState = {
      ...initialCharState([], PARAMS.spawn),
      y: -2,
      vy: -5,
      grounded: false,
    };
    let steps = 0;
    while (s.respawns === 0 && steps < 200) {
      s = stepPhysics([], s, { mx: 0, mz: 0, jump: false }, 1 / 60, PARAMS);
      steps++;
    }
    expect(s.respawns).toBe(1);
    expect(steps).toBeLessThan(200); // aconteceu mesmo
    expect(s.y).toBe(PARAMS.spawn.y); // repost no spawn
    expect(s.x).toBe(PARAMS.spawn.x);
    expect(s.z).toBe(PARAMS.spawn.z);
  });

  it('determinismo: mesma sequência → mesmo estado final byte-a-byte', () => {
    const seq = [{ mx: 1 }, { mx: 1, jump: true }, { mz: -1 }, { mx: -1, mz: 1 }];
    const a = run([FLOOR], { grounded: true, y: 0 }, seq);
    const b = run([FLOOR], { grounded: true, y: 0 }, seq);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
