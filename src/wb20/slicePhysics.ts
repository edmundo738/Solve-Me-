/**
 * VERTICAL SLICE — física do personagem (módulo PURO, sem three.js).
 *
 * Plataforma2.5D sobre a geometria REAL do wb20: cada sólido é o
 * footprint DCEL (anel exterior − furos) com a sua faixa vertical
 * (baseY..topY). Regras:
 *
 *  · chão    — sob os pés, o MAIOR topY de um sólido que contém (x,z)
 *              e não está acima dos pés por mais de stepUp (degraus andam);
 *  · parede  — mover para (nx,nz) é bloqueado se um sólido contém o ponto
 *              e a sua faixa vertical colide com o corpo (topY > pés+STEP_UP
 *              && baseY < cabeça) — deslizar por eixos separados;
 *  · gravidade/jump — vy -= g·dt; jump dar vy=JUMP_V quando grounded;
 *  · queda   — sem chão → cai; y < KILL_Y → respawn (honesto: buraco =
 *              morte, não teletransporte mágico no sítio);
 *  · aterrissagem — nunca atravessa o piso: aterrissa em topY ≤ y anterior.
 *
 * Determinístico: mesmo estado+input+dt → mesmo resultado (testável).
 */

export interface SliceSolid {
  regionId: string;
  outer: Array<{ x: number; z: number }>;
  holes: Array<Array<{ x: number; z: number }>>;
  baseY: number;
  topY: number;
  walkable: boolean;
}

export interface CharState {
  x: number;
  y: number;
  z: number;
  vy: number;
  grounded: boolean;
  /** Distância total percorrida (métrica de "percorre o cenário"). */
  traveled: number;
  respawns: number;
}

export interface CharInput {
  /** -1..1 nos eixos X e Z (mundo). */
  mx: number;
  mz: number;
  jump: boolean;
}

export interface PhysicsParams {
  gravity: number;
  jumpVelocity: number;
  moveSpeed: number;
  /** Degrau máximo que se sobe a andar (sem salto). */
  stepUp: number;
  bodyHeight: number;
  killY: number;
  spawn: { x: number; y: number; z: number };
}

export const DEFAULT_PARAMS: PhysicsParams = {
  gravity: 22,
  jumpVelocity: 7.5, // altura ≈ v²/2g ≈1.28 m
  moveSpeed: 4.5,
  stepUp: 0.6,
  bodyHeight: 0.9,
  killY: -8,
  spawn: { x: 0, y: 1.2, z: 0 },
};

/** Ponto dentro do anel (odd-even) — furos tratados como buracos. */
function pointInRing(ring: Array<{ x: number; z: number }>, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function contains(s: SliceSolid, x: number, z: number): boolean {
  if (!pointInRing(s.outer, x, z)) return false;
  for (const h of s.holes) {
    if (pointInRing(h, x, z)) return false;
  }
  return true;
}

/** O sólido "pega" o corpo (feet..head) em (x,z)? */
function bodyHits(s: SliceSolid, feetY: number, bodyHeight: number): boolean {
  return s.topY > feetY + 1e-6 && s.baseY < feetY + bodyHeight;
}

/** Chão sob (x,z): maior topY ≤ feetY + stepUp de sólido que contém o ponto. */
export function groundUnder(
  solids: readonly SliceSolid[],
  x: number,
  z: number,
  feetY: number,
  stepUp: number,
): number | null {
  let best: number | null = null;
  for (const s of solids) {
    if (!s.walkable || !contains(s, x, z)) continue;
    if (s.topY > feetY + stepUp + 1e-6) continue;
    if (best === null || s.topY > best) best = s.topY;
  }
  return best;
}

/** Movimento bloqueado em (nx,nz)? (parede: sólido contra o corpo) */
function blocked(
  solids: readonly SliceSolid[],
  nx: number,
  nz: number,
  feetY: number,
  bodyHeight: number,
  stepUp: number,
): boolean {
  for (const s of solids) {
    if (!contains(s, nx, nz)) continue;
    // degrau dentro do stepUp NÃO bloqueia (é subida a andar)
    if (s.topY <= feetY + stepUp + 1e-6) continue;
    // sólido que colide verticalmente com o corpo = parede
    if (s.baseY < feetY + bodyHeight) return true;
  }
  return false;
}

/**
 * Um passo de física (dt em segundos). Imutável: devolve novo estado.
 * Ordem: jump → horizontal (com deslizo) → gravidade/atrerrissagem.
 */
export function stepPhysics(
  solids: readonly SliceSolid[],
  state: CharState,
  input: CharInput,
  dt: number,
  params: PhysicsParams = DEFAULT_PARAMS,
): CharState {
  let { x, y, z, vy, grounded, traveled, respawns } = state;

  /* horizontal — tenta diagonal, depois eixos (deslizar em paredes) */
  const mx = Math.max(-1, Math.min(1, input.mx));
  const mz = Math.max(-1, Math.min(1, input.mz));
  const len = Math.hypot(mx, mz);
  if (len > 1e-4) {
    const dx = (mx / len) * params.moveSpeed * dt;
    const dz = (mz / len) * params.moveSpeed * dt;
    const tryMove = (tx: number, tz: number): boolean => {
      if (blocked(solids, tx, tz, y, params.bodyHeight, params.stepUp)) return false;
      traveled += Math.hypot(tx - x, tz - z);
      x = tx;
      z = tz;
      return true;
    };
    if (!tryMove(x + dx, z + dz)) {
      if (!tryMove(x + dx, z)) tryMove(x, z + dz);
    }
  }

  /* chão / gravidade */
  if (grounded) {
    const g = groundUnder(solids, x, z, y, params.stepUp);
    if (g === null) {
      grounded = false; // saiu da plataforma
    } else {
      y = g; // acompanha degraus (subida a andar)
      vy = 0;
    }
  }
  if (!grounded) {
    const prevY = y;
    vy -= params.gravity * dt;
    y += vy * dt;
    if (vy <= 0) {
      // aterrissagem: maior topY ≤ y anterior (nunca atravessa o piso)
      let land: number | null = null;
      for (const s of solids) {
        if (!s.walkable || !contains(s, x, z)) continue;
        if (s.topY <= prevY + 1e-6 && y <= s.topY) {
          if (land === null || s.topY > land) land = s.topY;
        }
      }
      if (land !== null) {
        y = land;
        vy = 0;
        grounded = true;
      }
    }
  }

  /* jump — DEPOIS da integração: o tick do salto dá a velocidade cheia
     (sem desconto da gravidade nesse mesmo tick) */
  if (input.jump && grounded) {
    vy = params.jumpVelocity;
    grounded = false;
  }

  /* buraco → respawn (honesto) */
  if (y < params.killY) {
    x = params.spawn.x;
    y = params.spawn.y;
    z = params.spawn.z;
    vy = 0;
    grounded = false;
    respawns += 1;
  }

  return { x, y, z, vy, grounded, traveled, respawns };
}

/** Estado inicial no spawn (em repouso sobre o chão, se houver). */
export function initialCharState(solids: readonly SliceSolid[], spawn: { x: number; y: number; z: number }): CharState {
  const g = groundUnder(solids, spawn.x, spawn.z, spawn.y, 0.6);
  return {
    x: spawn.x,
    y: g !== null ? g : spawn.y,
    z: spawn.z,
    vy: 0,
    grounded: g !== null,
    traveled: 0,
    respawns: 0,
  };
}
