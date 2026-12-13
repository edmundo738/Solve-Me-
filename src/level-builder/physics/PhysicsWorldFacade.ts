import { SHAPE_SPECS, type BoxCollider, type ShapeForm } from '../../game/types';
import { ENGINE_BASE_GRAVITY } from '../audit/baseline';
import type { SurfaceProfile, Vec3Data } from '../schema/SurfaceProfile';
import {
  FixedTimestepClock,
  type FixedStepAdvanceResult,
  type FixedTimestepConfig,
} from './FixedTimestepClock';

export type PhysicsBackendId = 'legacy_aabb' | 'analytical_tiles' | 'rapier_3d';

export interface PhysicsStepInput {
  /** Direção de movimento no plano XZ já projetada no espaço do mundo (-1..1). */
  moveWorldX: number;
  moveWorldZ: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  actionPressed: boolean;
  crouchHeld?: boolean;
  /** Desativado apenas no modo noclip do menu dev. */
  noclip?: boolean;
  speedMult?: number;
  jumpMult?: number;
  gravityMult?: number;
}

export interface PhysicsPlayerState {
  pos: Vec3Data;
  vel: Vec3Data;
  facingYaw: number;
  /** Ângulo acumulado de rolamento da Esfera em radianos (ligado à velocidade real). */
  rollAngle: number;
  /** Velocidade angular atual de rolamento (rad/s). */
  angularSpeed: number;
  shape: ShapeForm;
  grounded: boolean;
  isWallWalking: boolean;
  wallNormal: Vec3Data;
  isGliding: boolean;
  isStomping: boolean;
  isPushingBlock: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  airJumpsLeft: number;
  jumpCutUsed: boolean;
  /** Informações da superfície ativa sob os pés. */
  surfaceLabel: string;
  surfaceMaterialId: string | null;
  slopeDegrees: number;
  surfaceNormal: Vec3Data;
  groundHeight: number;
  lastLandingSpeedY: number;
  justLanded: boolean;
  justJumped: boolean;
}

export function createInitialPhysicsPlayerState(
  spawn: Vec3Data = { x: 0, y: 1, z: 0 },
  shape: ShapeForm = 'sphere'
): PhysicsPlayerState {
  return {
    pos: { ...spawn },
    vel: { x: 0, y: 0, z: 0 },
    facingYaw: 0,
    rollAngle: 0,
    angularSpeed: 0,
    shape,
    grounded: false,
    isWallWalking: false,
    wallNormal: { x: 0, y: 0, z: 1 },
    isGliding: false,
    isStomping: false,
    isPushingBlock: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    airJumpsLeft: shape === 'star' ? 1 : 0,
    jumpCutUsed: true,
    surfaceLabel: 'Nenhum',
    surfaceMaterialId: null,
    slopeDegrees: 0,
    surfaceNormal: { x: 0, y: 1, z: 0 },
    groundHeight: spawn.y,
    lastLandingSpeedY: 0,
    justLanded: false,
    justJumped: false,
  };
}

export interface PhysicsBackend {
  readonly id: PhysicsBackendId;
  stepFixed(state: PhysicsPlayerState, input: PhysicsStepInput, fixedDt: number): void;
  dispose?(): void;
}

/**
 * Adaptador fiel ao comportamento AABB legado das salas room0_vazio–room3_secret.
 * Garante 100% de preservação das salas existentes sob o mesmo FixedTimestepClock.
 */
export class LegacyAabbBackend implements PhysicsBackend {
  public readonly id: PhysicsBackendId = 'legacy_aabb';
  private colliders: BoxCollider[] = [];
  private worldHalfExtent = 500;

  constructor(colliders: BoxCollider[] = [], worldHalfExtent = 500) {
    this.colliders = colliders;
    this.worldHalfExtent = worldHalfExtent;
  }

  public setColliders(colliders: BoxCollider[], worldHalfExtent = 500): void {
    this.colliders = colliders;
    this.worldHalfExtent = worldHalfExtent;
  }

  public stepFixed(state: PhysicsPlayerState, input: PhysicsStepInput, dt: number): void {
    const spec = SHAPE_SPECS[state.shape];
    const speedMult = input.speedMult ?? 1;
    const jumpMult = input.jumpMult ?? 1;
    const gravityMult = input.gravityMult ?? 1;

    state.justLanded = false;
    state.justJumped = false;

    if (input.jumpPressed) {
      state.jumpBufferTimer = 0.14;
    } else if (state.jumpBufferTimer > 0) {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    const rawMag = Math.hypot(input.moveWorldX, input.moveWorldZ);
    const mag = Math.min(1, rawMag);
    const mx = rawMag > 1 ? input.moveWorldX / rawMag : input.moveWorldX;
    const mz = rawMag > 1 ? input.moveWorldZ / rawMag : input.moveWorldZ;

    const accel = state.grounded ? 17 : 9.5;
    const targetVx = mx * spec.speed * speedMult;
    const targetVz = mz * spec.speed * speedMult;
    const dampFactor = 1 - Math.exp(-accel * dt);
    state.vel.x += (targetVx - state.vel.x) * dampFactor;
    state.vel.z += (targetVz - state.vel.z) * dampFactor;

    const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
    if (horizSpeed > 0.6) {
      const targetYaw = Math.atan2(state.vel.x, state.vel.z);
      let diff = targetYaw - state.facingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      state.facingYaw += diff * Math.min(1, dt * 12);
    }

    if (state.grounded) {
      state.coyoteTimer = 0.12;
      state.airJumpsLeft = state.shape === 'star' ? 1 : 0;
      state.isGliding = false;
      state.isStomping = false;
      state.jumpCutUsed = true;
    } else if (state.coyoteTimer > 0) {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (state.jumpBufferTimer > 0) {
      if (state.isWallWalking) {
        state.vel.y = spec.jumpForce * 0.96 * jumpMult;
        state.vel.x += state.wallNormal.x * 10.5;
        state.vel.z += state.wallNormal.z * 10.5;
        state.isWallWalking = false;
        state.jumpBufferTimer = 0;
        state.justJumped = true;
      } else if (state.coyoteTimer > 0) {
        state.vel.y = spec.jumpForce * jumpMult;
        state.jumpCutUsed = false;
        state.grounded = false;
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        state.justJumped = true;
      } else if (state.airJumpsLeft > 0) {
        state.vel.y = spec.jumpForce * 0.9 * jumpMult;
        state.jumpCutUsed = false;
        state.airJumpsLeft -= 1;
        state.jumpBufferTimer = 0;
        state.justJumped = true;
      }
    }

    if (input.actionPressed && !state.grounded && state.shape === 'cube') {
      state.isStomping = true;
      state.vel.y = -24;
    }

    if (!input.noclip && !state.isWallWalking && !input.jumpHeld && state.vel.y > 0 && !state.jumpCutUsed) {
      state.vel.y *= 0.45;
      state.jumpCutUsed = true;
    }

    if (input.noclip) {
      const fly = (input.jumpHeld ? 1 : 0) - (input.crouchHeld ? 1 : 0);
      const flyDamp = 1 - Math.exp(-9 * dt);
      state.vel.y += (fly * 16 - state.vel.y) * flyDamp;
      state.pos.x += state.vel.x * dt;
      state.pos.y += state.vel.y * dt;
      state.pos.z += state.vel.z * dt;
      state.grounded = false;
      state.isWallWalking = false;
      state.isGliding = false;
      return;
    }

    if (state.isWallWalking) {
      const climbInput = Math.max(0, mag) + (input.jumpHeld ? 0.85 : 0);
      state.vel.y = climbInput > 0.15 ? 7.8 : -1.2;
    } else {
      const gravity = -ENGINE_BASE_GRAVITY * spec.gravityScale * gravityMult;
      state.vel.y += gravity * dt;
      if (state.shape === 'star' && !state.grounded && state.vel.y < -1.5 && input.jumpHeld) {
        state.vel.y = Math.max(state.vel.y, -3.4);
        state.isGliding = true;
      } else {
        state.isGliding = false;
      }
    }

    const wasGrounded = state.grounded;
    const preLandingVelY = state.vel.y;
    this.resolveAabbCollisions(state, dt, spec.radius, spec.halfHeight * 2, mag > 0.15);

    if (!wasGrounded && state.grounded && preLandingVelY < -2.2) {
      state.justLanded = true;
      state.lastLandingSpeedY = preLandingVelY;
      state.isStomping = false;
    }

    const bound = this.worldHalfExtent - 4;
    state.pos.x = Math.max(-bound, Math.min(bound, state.pos.x));
    state.pos.z = Math.max(-bound, Math.min(bound, state.pos.z));

    const finalHoriz = Math.hypot(state.vel.x, state.vel.z);
    state.angularSpeed = state.shape === 'sphere' ? finalHoriz / Math.max(0.1, spec.radius) : 0;
    state.rollAngle += state.angularSpeed * dt;
    state.surfaceNormal = { x: 0, y: 1, z: 0 };
    state.slopeDegrees = 0;
    state.surfaceLabel = state.grounded ? 'Piso Legado AABB' : 'No Ar';
    state.surfaceMaterialId = state.grounded ? 'legacy_aabb' : null;
  }

  private resolveAabbCollisions(
    state: PhysicsPlayerState,
    dt: number,
    radius: number,
    height: number,
    pushingMove: boolean
  ): void {
    const prevGrounded = state.grounded;
    state.grounded = false;
    state.isWallWalking = false;
    state.isPushingBlock = false;
    const pushSpeed = state.shape === 'cube' ? 4.6 : 2.1;

    // X
    state.pos.x += state.vel.x * dt;
    for (const b of this.colliders) {
      if (b.active === false) continue;
      if (overlapsBox(state.pos.x, state.pos.y, state.pos.z, radius, height, b)) {
        const halfW = b.w / 2 + radius;
        const dx = state.pos.x - b.x;
        const signX = dx >= 0 ? 1 : -1;
        if (b.kind === 'pushable' && pushingMove && prevGrounded) {
          b.x -= signX * pushSpeed * dt;
          state.isPushingBlock = true;
        }
        state.pos.x = b.x + signX * halfW;
        state.vel.x = 0;
        if (state.shape === 'triangle' && b.kind === 'wall_climb' && pushingMove) {
          state.isWallWalking = true;
          state.wallNormal = { x: signX, y: 0, z: 0 };
        }
      }
    }

    // Z
    state.pos.z += state.vel.z * dt;
    for (const b of this.colliders) {
      if (b.active === false) continue;
      if (overlapsBox(state.pos.x, state.pos.y, state.pos.z, radius, height, b)) {
        const halfD = b.d / 2 + radius;
        const dz = state.pos.z - b.z;
        const signZ = dz >= 0 ? 1 : -1;
        if (b.kind === 'pushable' && pushingMove && prevGrounded) {
          b.z -= signZ * pushSpeed * dt;
          state.isPushingBlock = true;
        }
        state.pos.z = b.z + signZ * halfD;
        state.vel.z = 0;
        if (state.shape === 'triangle' && b.kind === 'wall_climb' && pushingMove) {
          state.isWallWalking = true;
          state.wallNormal = { x: 0, y: 0, z: signZ };
        }
      }
    }

    // Y
    state.pos.y += state.vel.y * dt;
    if (state.pos.y <= 0) {
      state.pos.y = 0;
      if (state.vel.y < 0) state.vel.y = 0;
      state.grounded = true;
      state.groundHeight = 0;
    }

    for (const b of this.colliders) {
      if (b.active === false) continue;
      if (overlapsBox(state.pos.x, state.pos.y, state.pos.z, radius * 0.92, height, b)) {
        const top = b.y + b.h / 2;
        const bottom = b.y - b.h / 2;
        const prevBottom = state.pos.y - state.vel.y * dt;
        if (state.vel.y <= 0 && prevBottom >= top - 0.55) {
          state.pos.y = top;
          state.vel.y = 0;
          state.grounded = true;
          state.groundHeight = top;
        } else if (state.vel.y > 0 && state.pos.y + height - state.vel.y * dt <= bottom + 0.55) {
          state.pos.y = bottom - height;
          state.vel.y = 0;
        }
      }
    }
  }
}

function overlapsBox(
  px: number,
  py: number,
  pz: number,
  r: number,
  h: number,
  b: BoxCollider
): boolean {
  const minX = b.x - b.w / 2 - r;
  const maxX = b.x + b.w / 2 + r;
  const minZ = b.z - b.d / 2 - r;
  const maxZ = b.z + b.d / 2 + r;
  const minY = b.y - b.h / 2;
  const maxY = b.y + b.h / 2;
  return px > minX && px < maxX && pz > minZ && pz < maxZ && py + h > minY && py < maxY;
}

/**
 * Autoridade Física Única (`PhysicsWorldFacade`):
 * Todos os backends (legado AABB, superfície analítica, protótipo Rapier 3D)
 * avançam exclusivamente sob o mesmo relógio Fixed Timestep + acumulador.
 */
export class PhysicsWorldFacade {
  private readonly clock: FixedTimestepClock;
  private backend: PhysicsBackend;
  public readonly state: PhysicsPlayerState;
  private pendingJumpPressed = false;
  private pendingActionPressed = false;

  constructor(
    backend: PhysicsBackend,
    initialState: PhysicsPlayerState = createInitialPhysicsPlayerState(),
    clockConfig?: Partial<FixedTimestepConfig>
  ) {
    this.backend = backend;
    this.state = initialState;
    this.clock = new FixedTimestepClock(clockConfig);
  }

  public get backendId(): PhysicsBackendId {
    return this.backend.id;
  }

  public setBackend(nextBackend: PhysicsBackend): void {
    if (this.backend !== nextBackend) {
      this.backend.dispose?.();
      this.backend = nextBackend;
    }
  }

  public resetState(spawn: Vec3Data, shape: ShapeForm = this.state.shape): void {
    const fresh = createInitialPhysicsPlayerState(spawn, shape);
    Object.assign(this.state, fresh);
    this.pendingJumpPressed = false;
    this.pendingActionPressed = false;
    this.clock.reset();
  }

  public setShape(shape: ShapeForm): void {
    if (this.state.shape === shape) return;
    this.state.shape = shape;
    if (this.state.grounded) {
      this.state.airJumpsLeft = shape === 'star' ? 1 : 0;
    }
  }

  /**
   * Avança a simulação usando Fixed Timestep com retenção segura de impulsos discretos
   * (jumpPressed, actionPressed) caso o frame a alta taxa (>120Hz) não execute substeps,
   * garantindo consumo único exato no próximo substep fixo.
   */
  public stepFrame(frameDtSec: number, input: PhysicsStepInput): FixedStepAdvanceResult {
    if (input.jumpPressed) this.pendingJumpPressed = true;
    if (input.actionPressed) this.pendingActionPressed = true;
    let accumJustLanded = false;
    let accumJustJumped = false;
    let minLandingVelY = 0;

    const result = this.clock.advance(frameDtSec, (fixedDt) => {
      const stepInput: PhysicsStepInput = {
        ...input,
        jumpPressed: this.pendingJumpPressed,
        actionPressed: this.pendingActionPressed,
      };
      this.pendingJumpPressed = false;
      this.pendingActionPressed = false;
      this.backend.stepFixed(this.state, stepInput, fixedDt);

      if (this.state.justLanded) {
        accumJustLanded = true;
        minLandingVelY = Math.min(minLandingVelY, this.state.lastLandingSpeedY);
      }
      if (this.state.justJumped) {
        accumJustJumped = true;
      }
    });

    this.state.justLanded = accumJustLanded;
    this.state.justJumped = accumJustJumped;
    if (accumJustLanded) {
      this.state.lastLandingSpeedY = minLandingVelY;
    }
    return result;
  }

  public get totalSteps(): number {
    return this.clock.stepCount;
  }

  public get simulatedTimeSec(): number {
    return this.clock.simulatedTimeSec;
  }

  public dispose(): void {
    this.backend.dispose?.();
  }
}

export interface SurfaceQueryResult {
  height: number;
  normal: Vec3Data;
  profile?: SurfaceProfile;
  tileId: string;
  instanceId: string;
  rotation: number;
}
