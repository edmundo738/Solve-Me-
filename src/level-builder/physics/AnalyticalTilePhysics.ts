import { SHAPE_SPECS } from '../../game/types';
import { ENGINE_BASE_GRAVITY } from '../audit/baseline';
import {
  DEFAULT_GRID_SETTINGS,
  gridToWorldAnchor,
  rotateXZ,
  type GridSettings,
} from '../core/Grid3D';
import { TileRegistry } from '../core/TileRegistry';
import { buildRotatedTileView, type RotatedTileView } from '../core/TileRotation';
import type { LevelAsset, TileInstance } from '../schema/LevelAsset';
import { DEFAULT_SURFACE_PROFILES, type SurfaceProfile, type Vec3Data } from '../schema/SurfaceProfile';
import type { QuarterTurn } from '../schema/TileConnector';
import type { TileDefinition } from '../schema/TileDefinition';
import {
  buildTileGeometryFromDefinition,
  createStarterTileRegistry,
} from '../tiles/StarterTileCatalog';
import type { BuiltTileGeometry } from '../transitions/TransitionBuilder';
import type {
  PhysicsBackend,
  PhysicsBackendId,
  PhysicsPlayerState,
  PhysicsStepInput,
} from './PhysicsWorldFacade';

export interface AnalyticalTileEntry {
  instance: TileInstance;
  def: TileDefinition;
  built: BuiltTileGeometry;
  anchorWorld: Vec3Data;
  colliderBoxes: RotatedTileView['colliderBoxes'];
  /** Raio XZ aproximado para filtro rápido antes de samplear superfície. */
  boundMinX: number;
  boundMaxX: number;
  boundMinZ: number;
  boundMaxZ: number;
}

export interface AnalyticalSurfaceHit {
  height: number;
  normal: Vec3Data;
  profile: SurfaceProfile;
  entry: AnalyticalTileEntry;
}

/**
 * Backend de Física Analítica Contínua (Sistema 3):
 * - Fonte única de superfície via `BuiltTileGeometry.evaluateSurface(localX, localZ)`
 * - Projecção gravitacional em rampas e curvas inclinadas (`banking`)
 * - Física completa da Esfera: momento angular (I = 2/5 mR² -> fator 5/7 em declive),
 *   atrito estático vs dinâmico (`SurfaceProfile`), resistência ao rolamento e rotação real (v/R)
 * - Bloqueio em penhascos (`wall_climb` + escalada do Triângulo) e aterragem/teto em ilhas flutuantes.
 */
export class AnalyticalTilePhysicsBackend implements PhysicsBackend {
  public readonly id: PhysicsBackendId = 'analytical_tiles';
  private readonly registry: TileRegistry;
  private gridSettings: GridSettings = DEFAULT_GRID_SETTINGS;
  private readonly geometryCache = new Map<string, BuiltTileGeometry>();
  private entries: AnalyticalTileEntry[] = [];
  private readonly ownGeometryCache: boolean;

  constructor(
    registry: TileRegistry = createStarterTileRegistry(),
    sharedGeometryCache?: Map<string, BuiltTileGeometry>
  ) {
    this.registry = registry;
    if (sharedGeometryCache) {
      this.geometryCache = sharedGeometryCache;
      this.ownGeometryCache = false;
    } else {
      this.ownGeometryCache = true;
    }
  }

  public syncFromLevelAsset(asset: LevelAsset): void {
    this.gridSettings = asset.gridSettings;
    const next: AnalyticalTileEntry[] = [];
    for (const inst of asset.instances) {
      const def = this.registry.get(inst.tileId);
      if (!def) continue;
      next.push(this.buildEntry(inst, def));
    }
    this.entries = next;
  }

  public setEntries(entries: AnalyticalTileEntry[], gridSettings: GridSettings): void {
    this.entries = entries;
    this.gridSettings = gridSettings;
  }

  public getEntries(): readonly AnalyticalTileEntry[] {
    return this.entries;
  }

  public getGridSettings(): GridSettings {
    return this.gridSettings;
  }

  private getOrBuildGeometry(def: TileDefinition): BuiltTileGeometry {
    let built = this.geometryCache.get(def.id);
    if (!built) {
      built = buildTileGeometryFromDefinition(def);
      this.geometryCache.set(def.id, built);
    }
    return built;
  }

  private buildEntry(inst: TileInstance, def: TileDefinition): AnalyticalTileEntry {
    const built = this.getOrBuildGeometry(def);
    const anchorWorld = gridToWorldAnchor(inst.anchorCell, this.gridSettings);
    const view = buildRotatedTileView(def, inst.rotation);
    const cs = this.gridSettings.cellSize;

    // Calcula envelope XZ conservador considerando a footprint rotacionada
    const corners = [
      rotateXZ(-cs.x * 0.55, -cs.z * 0.55, inst.rotation),
      rotateXZ((def.footprint.x - 0.45) * cs.x, -cs.z * 0.55, inst.rotation),
      rotateXZ(-cs.x * 0.55, (def.footprint.z - 0.45) * cs.z, inst.rotation),
      rotateXZ((def.footprint.x - 0.45) * cs.x, (def.footprint.z - 0.45) * cs.z, inst.rotation),
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const c of corners) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.z < minZ) minZ = c.z;
      if (c.z > maxZ) maxZ = c.z;
    }

    return {
      instance: inst,
      def,
      built,
      anchorWorld,
      colliderBoxes: view.colliderBoxes,
      boundMinX: anchorWorld.x + minX - 0.35,
      boundMaxX: anchorWorld.x + maxX + 0.35,
      boundMinZ: anchorWorld.z + minZ - 0.35,
      boundMaxZ: anchorWorld.z + maxZ + 0.35,
    };
  }

  /**
   * Amostra todas as superfícies caminháveis em (wx, wz) abaixo de `wy + stepUpAllowance`,
   * suavizando costuras exatas entre dois tiles adjacentes com mesma elevação.
   */
  public sampleWalkableSurface(
    wx: number,
    wy: number,
    wz: number,
    stepUpAllowance = 0.72
  ): AnalyticalSurfaceHit | null {
    const candidates: AnalyticalSurfaceHit[] = [];

    for (const entry of this.entries) {
      if (!entry.def.collision.walkable) continue;
      if (wx < entry.boundMinX || wx > entry.boundMaxX || wz < entry.boundMinZ || wz > entry.boundMaxZ) {
        continue;
      }

      const dx = wx - entry.anchorWorld.x;
      const dz = wz - entry.anchorWorld.z;
      const invRot = ((360 - entry.instance.rotation) % 360) as QuarterTurn;
      const local = rotateXZ(dx, dz, invRot);
      const surf = entry.built.evaluateSurface(local.x, local.z);
      if (!surf) continue;

      const worldY = entry.anchorWorld.y + surf.heightMeters;
      if (worldY <= wy + stepUpAllowance) {
        const worldNormXZ = rotateXZ(surf.normal.x, surf.normal.z, entry.instance.rotation);
        const normalLen = Math.hypot(worldNormXZ.x, surf.normal.y, worldNormXZ.z) || 1;
        candidates.push({
          height: worldY,
          normal: {
            x: worldNormXZ.x / normalLen,
            y: surf.normal.y / normalLen,
            z: worldNormXZ.z / normalLen,
          },
          profile: entry.def.surfaceProfiles[0] ?? DEFAULT_SURFACE_PROFILES.grass,
          entry,
        });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.height - a.height);
    const primary = candidates[0];

    // Se houver outro candidato na costura exata (< 0.04m de diferença), mistura normal para transição suave
    if (candidates.length > 1 && Math.abs(candidates[1].height - primary.height) < 0.04) {
      const s = candidates[1];
      const nx = primary.normal.x + s.normal.x;
      const ny = primary.normal.y + s.normal.y;
      const nz = primary.normal.z + s.normal.z;
      const len = Math.hypot(nx, ny, nz) || 1;
      return {
        height: (primary.height + s.height) * 0.5,
        normal: { x: nx / len, y: ny / len, z: nz / len },
        profile: primary.profile,
        entry: primary.entry,
      };
    }

    return primary;
  }

  public stepFixed(state: PhysicsPlayerState, input: PhysicsStepInput, dt: number): void {
    const spec = SHAPE_SPECS[state.shape];
    const radius = spec.radius;
    const height = spec.halfHeight * 2;
    const speedMult = input.speedMult ?? 1;
    const jumpMult = input.jumpMult ?? 1;
    const gravityMult = input.gravityMult ?? 1;

    state.justLanded = false;
    state.justJumped = false;

    // 1. Buffer de salto
    if (input.jumpPressed) {
      state.jumpBufferTimer = 0.14;
    } else if (state.jumpBufferTimer > 0) {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    // 2. Direção normalizada de movimento
    const rawMag = Math.hypot(input.moveWorldX, input.moveWorldZ);
    const mag = Math.min(1, rawMag);
    const ix = rawMag > 1e-4 ? (input.moveWorldX / rawMag) * mag : 0;
    const iz = rawMag > 1e-4 ? (input.moveWorldZ / rawMag) * mag : 0;

    // Amostra superfície sob os pés antes de integrar
    const preHit = this.sampleWalkableSurface(
      state.pos.x,
      state.pos.y,
      state.pos.z,
      state.grounded ? 0.72 : 0.45
    );
    const activeProfile = preHit?.profile ?? DEFAULT_SURFACE_PROFILES.grass;

    // 3. Coyote time & saltos no ar
    if (state.grounded) {
      state.coyoteTimer = 0.12;
      state.airJumpsLeft = state.shape === 'star' ? 1 : 0;
      state.isGliding = false;
      state.isStomping = false;
      state.jumpCutUsed = true;
    } else if (state.coyoteTimer > 0) {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    // 4. Salto (chão / coyote / wall-jump / pulo duplo da Estrela)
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

    // Ação de forma: Cubo (pisada forte), Esfera (impulso de rolamento)
    if (input.actionPressed) {
      if (state.shape === 'cube' && !state.grounded) {
        state.isStomping = true;
        state.vel.y = -24;
      } else if (state.shape === 'sphere' && state.grounded) {
        state.vel.x += Math.sin(state.facingYaw) * 8.5;
        state.vel.z += Math.cos(state.facingYaw) * 8.5;
      }
    }

    // Corte variável de salto
    if (!input.noclip && !state.isWallWalking && !input.jumpHeld && state.vel.y > 0 && !state.jumpCutUsed) {
      state.vel.y *= 0.45;
      state.jumpCutUsed = true;
    }

    // 5. Faixa de energia / propulsor (`conveyorVelocity`)
    if (preHit && state.grounded && activeProfile.conveyorVelocity) {
      const conv = activeProfile.conveyorVelocity;
      const worldConv = rotateXZ(conv.x, conv.z, preHit.entry.instance.rotation);
      const boostDirX = worldConv.x;
      const boostDirZ = worldConv.z;
      const boostMag = Math.hypot(boostDirX, boostDirZ);
      if (boostMag > 0.01) {
        // Segue tangente para a frente do tile propulsor (conveyor z=-6 significa avanço ao longo de -Z rotacionado ou +Z)
        state.vel.x += boostDirX * 3.2 * dt;
        state.vel.z += boostDirZ * 3.2 * dt;
      }
    }

    // 6. Aceleração horizontal, atrito estático/dinâmico e física de rampa da Esfera
    const gScalar = ENGINE_BASE_GRAVITY * spec.gravityScale * activeProfile.gravityMultiplier * gravityMult;
    const targetSpeed = spec.speed * activeProfile.speedMultiplier * speedMult;

    if (state.grounded && preHit) {
      const nx = preHit.normal.x;
      const ny = preHit.normal.y;
      const nz = preHit.normal.z;

      // Aceleração gravitacional projetada no plano tangente da rampa: g_tan = (g*ny*nx, ..., g*ny*nz)
      // Para uma esfera maciça rolando sem deslizar, a fração efetiva é 5/7 * g * sin(θ)
      const slopeFactor = state.shape === 'sphere' ? 5 / 7 : 0.35;
      const slopeAccelX = gScalar * ny * nx * slopeFactor;
      const slopeAccelZ = gScalar * ny * nz * slopeFactor;
      const slopeAccelMag = Math.hypot(slopeAccelX, slopeAccelZ);

      const currentPlanarSpeed = Math.hypot(state.vel.x, state.vel.z);

      if (mag > 0.05) {
        // Tração influenciada pelo atrito dinâmico e adesão (curvas inclinadas dão mais aderência!)
        const tractionBase = state.shape === 'sphere' ? 11.5 : 17.0;
        const traction =
          tractionBase *
          (0.45 + 0.65 * activeProfile.dynamicFriction) *
          Math.min(1.45, activeProfile.adhesion);

        const desiredVx = ix * targetSpeed;
        const desiredVz = iz * targetSpeed;
        const blend = 1 - Math.exp(-traction * dt);
        state.vel.x += (desiredVx - state.vel.x) * blend;
        state.vel.z += (desiredVz - state.vel.z) * blend;

        // Em declives, a gravidade também ajuda ou trava a Esfera
        if (state.shape === 'sphere' && ny < 0.998) {
          state.vel.x += slopeAccelX * dt;
          state.vel.z += slopeAccelZ * dt;
        }
      } else {
        // Sem input: para Esfera usa resistência ao rolamento; para outras formas usa atrito estático de deslizamento
        const holdThreshold =
          state.shape === 'sphere'
            ? Math.max(0.06, activeProfile.rollingResistance) * gScalar * ny * slopeFactor
            : activeProfile.staticFriction * gScalar * ny * slopeFactor;
        if (currentPlanarSpeed < 0.2 && slopeAccelMag <= holdThreshold) {
          state.vel.x = 0;
          state.vel.z = 0;
        } else {
          // Rola por momento + projeção gravitacional do declive
          if (state.shape === 'sphere' && ny < 0.998) {
            state.vel.x += slopeAccelX * dt;
            state.vel.z += slopeAccelZ * dt;
          }
          const updatedPlanarSpeed = Math.hypot(state.vel.x, state.vel.z);
          const rollingDecel =
            state.shape === 'sphere'
              ? (activeProfile.rollingResistance * gScalar * ny + 0.35 * updatedPlanarSpeed) * dt
              : (activeProfile.rollingResistance * gScalar * ny + 9.5 * activeProfile.dynamicFriction) * dt;
          if (updatedPlanarSpeed > rollingDecel) {
            const scale = (updatedPlanarSpeed - rollingDecel) / updatedPlanarSpeed;
            state.vel.x *= scale;
            state.vel.z *= scale;
          } else {
            state.vel.x = 0;
            state.vel.z = 0;
          }
        }
      }
    } else {
      // Controle no ar
      const airBlend = 1 - Math.exp(-9.5 * dt);
      if (mag > 0.05) {
        state.vel.x += (ix * targetSpeed - state.vel.x) * airBlend;
        state.vel.z += (iz * targetSpeed - state.vel.z) * airBlend;
      }
    }

    // Limita velocidade máxima física para evitar túneis em impulsos extremos
    const maxHoriz = Math.max(targetSpeed * 1.85, 28);
    const hSpeedNow = Math.hypot(state.vel.x, state.vel.z);
    if (hSpeedNow > maxHoriz) {
      state.vel.x = (state.vel.x / hSpeedNow) * maxHoriz;
      state.vel.z = (state.vel.z / hSpeedNow) * maxHoriz;
    }

    // Orientação visual suave
    if (hSpeedNow > 0.35) {
      const targetYaw = Math.atan2(state.vel.x, state.vel.z);
      let diff = targetYaw - state.facingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      state.facingYaw += diff * Math.min(1, dt * 12);
    }

    // 7. Modo noclip (dev)
    if (input.noclip) {
      const fly = (input.jumpHeld ? 1 : 0) - (input.crouchHeld ? 1 : 0);
      const flyBlend = 1 - Math.exp(-9 * dt);
      state.vel.y += (fly * 16 - state.vel.y) * flyBlend;
      state.pos.x += state.vel.x * dt;
      state.pos.y += state.vel.y * dt;
      state.pos.z += state.vel.z * dt;
      state.grounded = false;
      state.isWallWalking = false;
      state.isGliding = false;
      return;
    }

    // 8. Gravidade vertical, escalada e planar da Estrela
    const wasGrounded = state.grounded;
    const preLandingVelY = state.vel.y;

    if (state.isWallWalking) {
      const climbInput = Math.max(0, mag) + (input.jumpHeld ? 0.85 : 0);
      state.vel.y = climbInput > 0.15 ? 7.8 : -1.2;
    } else {
      state.vel.y -= gScalar * dt;
      if (state.shape === 'star' && !state.grounded && state.vel.y < -1.5 && input.jumpHeld) {
        state.vel.y = Math.max(state.vel.y, -3.2);
        state.isGliding = true;
      } else {
        state.isGliding = false;
      }
    }

    // 9. Integração separada XZ com resolução de obstáculos (penhascos, blocos altos e bordas de ilhas)
    const prevY = state.pos.y;
    state.pos.x += state.vel.x * dt;
    state.pos.z += state.vel.z * dt;
    this.resolveHorizontalObstacles(state, radius, height, mag > 0.12);

    // 10. Integração Y e resolução teto/chão contínuo analítico
    state.pos.y += state.vel.y * dt;
    this.resolveCeilingBoxes(state, prevY, radius * 0.88, height);

    // Se estava apoiado e está a descer uma rampa suave, acompanha a superfície contínua sem soltar no ar!
    const snapAllowance = wasGrounded && state.vel.y <= 0.65 ? 0.55 : 0.22;
    const postHit = this.sampleWalkableSurface(state.pos.x, state.pos.y, state.pos.z, snapAllowance);

    if (postHit) {
      const distAboveFloor = state.pos.y - postHit.height;
      if (distAboveFloor <= snapAllowance && state.vel.y <= 0.65) {
        state.pos.y = postHit.height;

        // Ao acompanhar uma rampa para baixo mantendo velocidade, ajusta vel.y para tangente do declive
        if (postHit.normal.y < 0.999) {
          const tangentVy =
            -(postHit.normal.x * state.vel.x + postHit.normal.z * state.vel.z) /
            Math.max(0.2, postHit.normal.y);
          state.vel.y = Math.min(0, tangentVy);
        } else {
          state.vel.y = 0;
        }

        state.grounded = true;
        state.groundHeight = postHit.height;
        state.airJumpsLeft = state.shape === 'star' ? 1 : 0;
        state.surfaceNormal = { ...postHit.normal };
        state.slopeDegrees = Math.round(
          (Math.acos(Math.min(1, Math.max(-1, postHit.normal.y))) * 180) / Math.PI
        );
        state.surfaceLabel = postHit.profile.label;
        state.surfaceMaterialId = postHit.profile.materialId;

        if (!wasGrounded && preLandingVelY < -2.2) {
          state.justLanded = true;
          state.lastLandingSpeedY = preLandingVelY;
          state.isStomping = false;
        }
      } else {
        state.grounded = false;
        state.surfaceNormal = { x: 0, y: 1, z: 0 };
        state.slopeDegrees = 0;
        state.surfaceLabel = 'No Ar';
        state.surfaceMaterialId = null;
      }
    } else {
      state.grounded = false;
      state.surfaceNormal = { x: 0, y: 1, z: 0 };
      state.slopeDegrees = 0;
      state.surfaceLabel = 'No Ar';
      state.surfaceMaterialId = null;
    }

    // 11. Rotação angular real da Esfera sincronizada com a velocidade linear (ω = |v| / R)
    const finalPlanarSpeed = Math.hypot(state.vel.x, state.vel.z);
    if (state.shape === 'sphere') {
      state.angularSpeed = finalPlanarSpeed / Math.max(0.1, radius);
      state.rollAngle += state.angularSpeed * dt;
    } else {
      state.angularSpeed = 0;
    }
  }

  private resolveHorizontalObstacles(
    state: PhysicsPlayerState,
    radius: number,
    height: number,
    pushingMove: boolean
  ): void {
    state.isWallWalking = false;

    for (const entry of this.entries) {
      for (const box of entry.colliderBoxes) {
        const bx = entry.anchorWorld.x + box.center.x;
        const by = entry.anchorWorld.y + box.center.y;
        const bz = entry.anchorWorld.z + box.center.z;
        const minY = by - box.size.y * 0.5;
        const maxY = by + box.size.y * 0.5;

        // Superfícies cujo topo está ao nível dos pés ou abaixo pertencem ao resolvedor de chão/rampa (evita travão em costuras!)
        if (box.kind !== 'wall_climb' && maxY <= state.pos.y + 0.55) {
          continue;
        }
        // Quando está debaixo de uma plataforma/ponte a subir em direção ao teto, deixa o resolvedor de teto atuar
        if (
          box.kind !== 'wall_climb' &&
          state.vel.y > 0 &&
          state.pos.y < minY &&
          state.pos.y + height - minY < 0.45
        ) {
          continue;
        }
        // Em paredes escaláveis, se o jogador já subiu ao topo, deixa avançar sobre o cume
        if (box.kind === 'wall_climb' && state.pos.y >= maxY - 0.35) {
          continue;
        }
        if (state.pos.y + height <= minY + 0.05 || state.pos.y >= maxY - 0.05) {
          continue;
        }

        const hx = box.size.x * 0.5 + radius;
        const hz = box.size.z * 0.5 + radius;
        const dx = state.pos.x - bx;
        const dz = state.pos.z - bz;

        if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
          const ox = hx - Math.abs(dx);
          const oz = hz - Math.abs(dz);
          if (ox < oz) {
            const nx = dx >= 0 ? 1 : -1;
            state.pos.x += nx * ox;
            state.vel.x = 0;
            if (box.kind === 'wall_climb' && state.shape === 'triangle' && pushingMove) {
              state.isWallWalking = true;
              state.wallNormal = { x: nx, y: 0, z: 0 };
            }
          } else {
            const nz = dz >= 0 ? 1 : -1;
            state.pos.z += nz * oz;
            state.vel.z = 0;
            if (box.kind === 'wall_climb' && state.shape === 'triangle' && pushingMove) {
              state.isWallWalking = true;
              state.wallNormal = { x: 0, y: 0, z: nz };
            }
          }
        }
      }
    }
  }

  private resolveCeilingBoxes(
    state: PhysicsPlayerState,
    prevY: number,
    radius: number,
    height: number
  ): void {
    if (state.vel.y <= 0) return;

    for (const entry of this.entries) {
      for (const box of entry.colliderBoxes) {
        const bx = entry.anchorWorld.x + box.center.x;
        const by = entry.anchorWorld.y + box.center.y;
        const bz = entry.anchorWorld.z + box.center.z;
        const minY = by - box.size.y * 0.5;
        const maxY = by + box.size.y * 0.5;

        const hx = box.size.x * 0.5 + radius;
        const hz = box.size.z * 0.5 + radius;
        if (Math.abs(state.pos.x - bx) >= hx || Math.abs(state.pos.z - bz) >= hz) {
          continue;
        }

        const prevHead = prevY + height;
        const currHead = state.pos.y + height;
        if (prevHead <= minY + 0.35 && currHead > minY && state.pos.y < maxY) {
          state.pos.y = minY - height;
          state.vel.y = 0;
        }
      }
    }
  }

  public dispose(): void {
    if (this.ownGeometryCache) {
      for (const g of this.geometryCache.values()) {
        g.geometry.dispose();
      }
      this.geometryCache.clear();
    }
  }
}
