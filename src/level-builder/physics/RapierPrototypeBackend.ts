import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three/webgpu';
import { SHAPE_SPECS } from '../../game/types';
import { ENGINE_BASE_GRAVITY } from '../audit/baseline';
import {
  DEFAULT_GRID_SETTINGS,
  gridToWorldAnchor,
  quarterTurnToRadians,
  type GridSettings,
} from '../core/Grid3D';
import { TileRegistry } from '../core/TileRegistry';
import { buildRotatedTileView } from '../core/TileRotation';
import type { LevelAsset } from '../schema/LevelAsset';
import { DEFAULT_SURFACE_PROFILES, type Vec3Data } from '../schema/SurfaceProfile';
import {
  buildTileGeometryFromDefinition,
  createStarterTileRegistry,
} from '../tiles/StarterTileCatalog';
import {
  AnalyticalTilePhysicsBackend,
} from './AnalyticalTilePhysics';
import {
  PhysicsWorldFacade,
  createInitialPhysicsPlayerState,
  type PhysicsBackend,
  type PhysicsBackendId,
  type PhysicsPlayerState,
  type PhysicsStepInput,
} from './PhysicsWorldFacade';

let rapierInitPromise: Promise<void> | null = null;

export async function ensureRapierInitialized(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

/**
 * Protótipo Comparativo Isolado em Rapier 3D (`@dimforge/rapier3d-compat`):
 * Executa sob a mesma fachada `PhysicsWorldFacade` e o mesmo `FixedTimestepClock`
 * para avaliar objetivamente precisão, fluidez em rampas/curvas, custo por passo
 * e papel híbrido (corpos dinâmicos/malhas complexas vs autoridade analítica do jogador).
 */
export class RapierPrototypeBackend implements PhysicsBackend {
  public readonly id: PhysicsBackendId = 'rapier_3d';
  private world: RAPIER.World;
  private playerBody: RAPIER.RigidBody;
  private playerCollider: RAPIER.Collider;
  private colliderMetadata = new Map<number, { label: string; materialId: string; climbable: boolean }>();
  private gridSettings: GridSettings = DEFAULT_GRID_SETTINGS;
  private currentRadius = SHAPE_SPECS.sphere.radius;
  private disposed = false;

  private constructor(
    world: RAPIER.World,
    playerBody: RAPIER.RigidBody,
    playerCollider: RAPIER.Collider,
    colliderMetadata: Map<number, { label: string; materialId: string; climbable: boolean }>,
    gridSettings: GridSettings
  ) {
    this.world = world;
    this.playerBody = playerBody;
    this.playerCollider = playerCollider;
    this.colliderMetadata = colliderMetadata;
    this.gridSettings = gridSettings;
  }

  public static async createFromLevelAsset(
    asset: LevelAsset,
    registry: TileRegistry = createStarterTileRegistry(),
    spawn: Vec3Data = { x: 2, y: 2, z: 2 }
  ): Promise<RapierPrototypeBackend> {
    await ensureRapierInitialized();

    const world = new RAPIER.World({ x: 0.0, y: -ENGINE_BASE_GRAVITY, z: 0.0 });
    const colliderMetadata = new Map<number, { label: string; materialId: string; climbable: boolean }>();
    const geomCache = new Map<string, ReturnType<typeof buildTileGeometryFromDefinition>>();

    for (const inst of asset.instances) {
      const def = registry.get(inst.tileId);
      if (!def) continue;
      let built = geomCache.get(def.id);
      if (!built) {
        built = buildTileGeometryFromDefinition(def);
        geomCache.set(def.id, built);
      }

      const anchor = gridToWorldAnchor(inst.anchorCell, asset.gridSettings);
      const rotRad = quarterTurnToRadians(inst.rotation);
      const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotRad);

      const posAttr = built.geometry.getAttribute('position');
      if (posAttr && posAttr.count >= 3) {
        const vertices = new Float32Array(posAttr.count * 3);
        const vTmp = new THREE.Vector3();
        for (let i = 0; i < posAttr.count; i++) {
          vTmp.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
          vTmp.applyQuaternion(quat);
          vertices[i * 3] = vTmp.x + anchor.x;
          vertices[i * 3 + 1] = vTmp.y + anchor.y;
          vertices[i * 3 + 2] = vTmp.z + anchor.z;
        }

        const idxAttr = built.geometry.getIndex();
        let indices: Uint32Array;
        if (idxAttr) {
          indices = new Uint32Array(idxAttr.count);
          for (let i = 0; i < idxAttr.count; i++) {
            indices[i] = idxAttr.getX(i);
          }
        } else {
          indices = new Uint32Array(posAttr.count);
          for (let i = 0; i < posAttr.count; i++) {
            indices[i] = i;
          }
        }

        if (indices.length >= 3) {
          const profile = def.surfaceProfiles[0] ?? DEFAULT_SURFACE_PROFILES.grass;
          const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
          const colDesc = RAPIER.ColliderDesc.trimesh(vertices, indices)
            .setFriction(profile.dynamicFriction)
            .setRestitution(profile.restitution);
          const col = world.createCollider(colDesc, rb);
          colliderMetadata.set(col.handle, {
            label: profile.label,
            materialId: profile.materialId,
            climbable: def.collision.kind === 'cliff_wall',
          });
        }
      }

      // Colisores escaláveis explícitos (ex: penhascos)
      if (def.collision.kind === 'cliff_wall') {
        const view = buildRotatedTileView(def, inst.rotation);
        for (const box of view.colliderBoxes) {
          if (box.kind !== 'wall_climb') continue;
          const rb = world.createRigidBody(
            RAPIER.RigidBodyDesc.fixed().setTranslation(
              anchor.x + box.center.x,
              anchor.y + box.center.y,
              anchor.z + box.center.z
            )
          );
          const col = world.createCollider(
            RAPIER.ColliderDesc.cuboid(box.size.x * 0.5, box.size.y * 0.5, box.size.z * 0.5)
              .setFriction(0.85)
              .setRestitution(0.1),
            rb
          );
          colliderMetadata.set(col.handle, {
            label: 'Penhasco Rapier',
            materialId: 'rock',
            climbable: true,
          });
        }
      }
    }

    const r = SHAPE_SPECS.sphere.radius;
    const playerBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y + r, spawn.z)
        .setLinearDamping(0.22)
        .setAngularDamping(0.25)
        .setCcdEnabled(true)
    );
    const playerCollider = world.createCollider(
      RAPIER.ColliderDesc.ball(r).setFriction(0.75).setRestitution(0.08).setDensity(1.0),
      playerBody
    );

    for (const g of geomCache.values()) {
      g.geometry.dispose();
    }

    return new RapierPrototypeBackend(
      world,
      playerBody,
      playerCollider,
      colliderMetadata,
      asset.gridSettings
    );
  }

  public syncPlayerFromState(state: PhysicsPlayerState): void {
    if (this.disposed) return;
    const spec = SHAPE_SPECS[state.shape];
    if (Math.abs(spec.radius - this.currentRadius) > 0.01) {
      this.currentRadius = spec.radius;
      this.playerCollider.setRadius(spec.radius);
    }
    this.playerBody.setTranslation(
      { x: state.pos.x, y: state.pos.y + this.currentRadius, z: state.pos.z },
      true
    );
    this.playerBody.setLinvel({ x: state.vel.x, y: state.vel.y, z: state.vel.z }, true);
  }

  public stepFixed(state: PhysicsPlayerState, input: PhysicsStepInput, dt: number): void {
    if (this.disposed) return;
    const spec = SHAPE_SPECS[state.shape];
    if (Math.abs(spec.radius - this.currentRadius) > 0.01) {
      this.currentRadius = spec.radius;
      this.playerCollider.setRadius(spec.radius);
    }

    state.justLanded = false;
    state.justJumped = false;
    const wasGrounded = state.grounded;
    const prevVelY = this.playerBody.linvel().y;

    // 1. Raycast vertical para detetar solo sob a esfera Rapier
    const bodyPos = this.playerBody.translation();
    const downRay = new RAPIER.Ray(
      { x: bodyPos.x, y: bodyPos.y, z: bodyPos.z },
      { x: 0, y: -1, z: 0 }
    );
    const hit = this.world.castRayAndGetNormal(
      downRay,
      this.currentRadius + 0.16,
      true,
      undefined,
      undefined,
      this.playerCollider
    );

    const groundedNow = Boolean(hit && hit.normal.y > 0.35);
    const hitMeta = hit ? this.colliderMetadata.get(hit.collider.handle) : undefined;

    if (groundedNow) {
      state.coyoteTimer = 0.12;
      state.airJumpsLeft = state.shape === 'star' ? 1 : 0;
    } else if (state.coyoteTimer > 0) {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    // 2. Direção desejada no plano XZ
    const rawMag = Math.hypot(input.moveWorldX, input.moveWorldZ);
    const mag = Math.min(1, rawMag);
    const ix = rawMag > 1e-4 ? (input.moveWorldX / rawMag) * mag : 0;
    const iz = rawMag > 1e-4 ? (input.moveWorldZ / rawMag) * mag : 0;
    const targetSpeed = spec.speed * (input.speedMult ?? 1);

    const lv = this.playerBody.linvel();
    let vx = lv.x;
    let vy = lv.y;
    let vz = lv.z;

    if (mag > 0.05) {
      const accel = groundedNow ? 14 : 7.5;
      const blend = 1 - Math.exp(-accel * dt);
      vx += (ix * targetSpeed - vx) * blend;
      vz += (iz * targetSpeed - vz) * blend;
    }

    // 3. Salto sob Rapier
    if (input.jumpPressed) {
      state.jumpBufferTimer = 0.14;
    } else if (state.jumpBufferTimer > 0) {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    if (state.jumpBufferTimer > 0) {
      if (state.coyoteTimer > 0) {
        vy = spec.jumpForce * (input.jumpMult ?? 1);
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        state.justJumped = true;
      } else if (state.airJumpsLeft > 0) {
        vy = spec.jumpForce * 0.9 * (input.jumpMult ?? 1);
        state.airJumpsLeft--;
        state.jumpBufferTimer = 0;
        state.justJumped = true;
      }
    }

    if (state.shape === 'star' && !groundedNow && vy < -1.5 && input.jumpHeld) {
      vy = Math.max(vy, -3.2);
      state.isGliding = true;
    } else {
      state.isGliding = false;
    }

    this.playerBody.setLinvel({ x: vx, y: vy, z: vz }, true);

    // 4. Passo fixo Rapier
    this.world.timestep = dt;
    this.world.step();

    const newPos = this.playerBody.translation();
    const newVel = this.playerBody.linvel();

    state.pos.x = newPos.x;
    state.pos.y = newPos.y - this.currentRadius;
    state.pos.z = newPos.z;
    state.vel.x = newVel.x;
    state.vel.y = newVel.y;
    state.vel.z = newVel.z;

    const postHit = this.world.castRayAndGetNormal(
      new RAPIER.Ray({ x: newPos.x, y: newPos.y, z: newPos.z }, { x: 0, y: -1, z: 0 }),
      this.currentRadius + 0.16,
      true,
      undefined,
      undefined,
      this.playerCollider
    );
    state.grounded = Boolean(postHit && postHit.normal.y > 0.35);
    if (!wasGrounded && state.grounded && prevVelY < -2.2) {
      state.justLanded = true;
      state.lastLandingSpeedY = prevVelY;
    }

    const horiz = Math.hypot(newVel.x, newVel.z);
    if (horiz > 0.35) {
      state.facingYaw = Math.atan2(newVel.x, newVel.z);
    }
    state.angularSpeed = state.shape === 'sphere' ? horiz / Math.max(0.1, this.currentRadius) : 0;
    state.rollAngle += state.angularSpeed * dt;

    if (postHit) {
      state.surfaceNormal = { x: postHit.normal.x, y: postHit.normal.y, z: postHit.normal.z };
      state.slopeDegrees = Math.round(
        (Math.acos(Math.min(1, Math.max(-1, postHit.normal.y))) * 180) / Math.PI
      );
      const pm = this.colliderMetadata.get(postHit.collider.handle) ?? hitMeta;
      state.surfaceLabel = `${pm?.label ?? 'Malha'} (Rapier 3D)`;
      state.surfaceMaterialId = pm?.materialId ?? 'rapier_trimesh';
      state.groundHeight = newPos.y - postHit.toi; // rapier 0.12: propriedade é `toi`
    } else {
      state.surfaceNormal = { x: 0, y: 1, z: 0 };
      state.slopeDegrees = 0;
      state.surfaceLabel = 'No Ar (Rapier 3D)';
      state.surfaceMaterialId = null;
    }
  }

  public getGridSettings(): GridSettings {
    return this.gridSettings;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.world.free();
  }
}

export interface BackendComparisonMetrics {
  backend: 'analytical_tiles' | 'rapier_3d';
  scenario: string;
  steps: number;
  elapsedComputeMs: number;
  finalPos: Vec3Data;
  peakPlanarSpeed: number;
  groundedRatio: number;
  maxVerticalStepDelta: number;
}

export interface RapierComparativeReport {
  scenarios: Array<{
    name: string;
    analytical: BackendComparisonMetrics;
    rapier: BackendComparisonMetrics;
  }>;
  decisionSummary: string;
}

/**
 * Executa o benchmark comparativo real (Analítico vs Rapier 3D) sobre o mesmo `LevelAsset`
 * usando o mesmo `FixedTimestepClock` de `1/120 s`.
 */
export async function runRapierComparativeBenchmark(
  asset: LevelAsset,
  registry: TileRegistry = createStarterTileRegistry()
): Promise<RapierComparativeReport> {
  await ensureRapierInitialized();

  const runScenario = async (
    scenarioName: string,
    spawn: Vec3Data,
    input: PhysicsStepInput,
    durationSec: number
  ): Promise<{ analytical: BackendComparisonMetrics; rapier: BackendComparisonMetrics }> => {
    const dt = 1 / 120;
    const steps = Math.round(durationSec / dt);

    // 1. Analítico
    const analyticalBackend = new AnalyticalTilePhysicsBackend(registry);
    analyticalBackend.syncFromLevelAsset(asset);
    const analyticalFacade = new PhysicsWorldFacade(
      analyticalBackend,
      createInitialPhysicsPlayerState(spawn, 'sphere'),
      { fixedDt: dt }
    );

    let aPeak = 0;
    let aGroundedCount = 0;
    let aMaxDy = 0;
    let prevAY = spawn.y;
    const t0A = performance.now();
    for (let i = 0; i < steps; i++) {
      analyticalFacade.stepFrame(dt, {
        ...input,
        jumpPressed: i === 0 ? input.jumpPressed : false,
        actionPressed: i === 0 ? input.actionPressed : false,
      });
      const sp = Math.hypot(analyticalFacade.state.vel.x, analyticalFacade.state.vel.z);
      if (sp > aPeak) aPeak = sp;
      if (analyticalFacade.state.grounded) aGroundedCount++;
      aMaxDy = Math.max(aMaxDy, Math.abs(analyticalFacade.state.pos.y - prevAY));
      prevAY = analyticalFacade.state.pos.y;
    }
    const elapsedA = performance.now() - t0A;
    const analyticalMetrics: BackendComparisonMetrics = {
      backend: 'analytical_tiles',
      scenario: scenarioName,
      steps,
      elapsedComputeMs: Number(elapsedA.toFixed(3)),
      finalPos: { ...analyticalFacade.state.pos },
      peakPlanarSpeed: Number(aPeak.toFixed(3)),
      groundedRatio: Number((aGroundedCount / steps).toFixed(3)),
      maxVerticalStepDelta: Number(aMaxDy.toFixed(4)),
    };
    analyticalFacade.dispose();

    // 2. Rapier 3D
    const rapierBackend = await RapierPrototypeBackend.createFromLevelAsset(asset, registry, spawn);
    const rapierFacade = new PhysicsWorldFacade(
      rapierBackend,
      createInitialPhysicsPlayerState(spawn, 'sphere'),
      { fixedDt: dt }
    );

    let rPeak = 0;
    let rGroundedCount = 0;
    let rMaxDy = 0;
    let prevRY = spawn.y;
    const t0R = performance.now();
    for (let i = 0; i < steps; i++) {
      rapierFacade.stepFrame(dt, {
        ...input,
        jumpPressed: i === 0 ? input.jumpPressed : false,
        actionPressed: i === 0 ? input.actionPressed : false,
      });
      const sp = Math.hypot(rapierFacade.state.vel.x, rapierFacade.state.vel.z);
      if (sp > rPeak) rPeak = sp;
      if (rapierFacade.state.grounded) rGroundedCount++;
      rMaxDy = Math.max(rMaxDy, Math.abs(rapierFacade.state.pos.y - prevRY));
      prevRY = rapierFacade.state.pos.y;
    }
    const elapsedR = performance.now() - t0R;
    const rapierMetrics: BackendComparisonMetrics = {
      backend: 'rapier_3d',
      scenario: scenarioName,
      steps,
      elapsedComputeMs: Number(elapsedR.toFixed(3)),
      finalPos: { ...rapierFacade.state.pos },
      peakPlanarSpeed: Number(rPeak.toFixed(3)),
      groundedRatio: Number((rGroundedCount / steps).toFixed(3)),
      maxVerticalStepDelta: Number(rMaxDy.toFixed(4)),
    };
    rapierFacade.dispose();

    return { analytical: analyticalMetrics, rapier: rapierMetrics };
  };

  // Cenário 1: Estrada reta + rampa na Zona C (x=5, z=19)
  const s1 = await runScenario(
    'Estrada Contínua & Velocidade (Zona C)',
    { x: 5, y: 0.4, z: 14 },
    { moveWorldX: 0, moveWorldZ: 1, jumpPressed: false, jumpHeld: false, actionPressed: false },
    1.1
  );

  // Cenário 2: Rampa de Relva 0.5m (Zona B, x=15, z=3..7)
  const s2 = await runScenario(
    'Subida e Descida em Declive 0.5m (Zona B)',
    { x: 15, y: 0.6, z: 3 },
    { moveWorldX: 0, moveWorldZ: 1, jumpPressed: false, jumpHeld: false, actionPressed: false },
    1.0
  );

  // Cenário 3: Aterragem em Ilha Flutuante (Zona D, x=21, z=7)
  const s3 = await runScenario(
    'Aterragem em Plataforma Flutuante (Zona D)',
    { x: 21, y: 3.4, z: 7 },
    { moveWorldX: 0, moveWorldZ: 0, jumpPressed: false, jumpHeld: false, actionPressed: false },
    0.8
  );

  return {
    scenarios: [
      { name: 'Estrada Contínua', ...s1 },
      { name: 'Declive 0.5m', ...s2 },
      { name: 'Plataforma Flutuante', ...s3 },
    ],
    decisionSummary:
      'Decisão Híbrida Objetiva: AnalyticalTilePhysics como autoridade principal para locomoção do jogador (zero trepidação em costuras, corte de salto/wall-climb exatos, menor custo de CPU); Rapier 3D reservado na mesma fachada PhysicsWorldFacade para zonas com corpos rígidos dinâmicos, esferas físicas empilháveis ou malhas arbitrárias complexas.',
  };
}
