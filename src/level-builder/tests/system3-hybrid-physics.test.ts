import { describe, expect, it } from 'vitest';
import { SHAPE_SPECS } from '../../game/types';
import { SHAPE_BASELINE_METRICS } from '../audit/baseline';
import { gridToWorldAnchor } from '../core/Grid3D';
import { createDemoShowcaseLevelAsset } from '../dev/DemoShowcaseBuilder';
import { AnalyticalTilePhysicsBackend } from '../physics/AnalyticalTilePhysics';
import { FixedTimestepClock } from '../physics/FixedTimestepClock';
import {
  LegacyAabbBackend,
  PhysicsWorldFacade,
  createInitialPhysicsPlayerState,
} from '../physics/PhysicsWorldFacade';
import { runRapierComparativeBenchmark } from '../physics/RapierPrototypeBackend';
import { createEmptyLevelAsset } from '../schema/LevelAsset';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';

describe('Sistema 3 — Física Híbrida (PhysicsWorldFacade, Fixed Timestep e Rapier 3D)', () => {
  const registry = createStarterTileRegistry();

  it('FixedTimestepClock limita frame spikes e produz exatamente N passos determinísticos', () => {
    const clock = new FixedTimestepClock({ fixedDt: 1 / 120, maxFrameDt: 0.05, maxSubsteps: 8 });
    let count = 0;
    // Spike de 0.5s deve ser limitado a maxFrameDt = 0.05s -> 6 substeps de 1/120s
    const res = clock.advance(0.5, () => {
      count++;
    });
    expect(res.clampedFrameDt).toBeCloseTo(0.05, 5);
    expect(count).toBe(6);
    expect(res.stepsExecuted).toBe(6);
  });

  it('Independência de FPS: 30 FPS, 60 FPS, 144 FPS e frames irregulares produzem trajetória idêntica', () => {
    const trackAsset = createEmptyLevelAsset('fps_track', 'Pista FPS');
    for (let z = 0; z < 16; z += 2) {
      trackAsset.instances.push({
        instanceId: `road_${z}`,
        tileId: 'road_straight_2x1x2',
        anchorCell: { x: 2, y: 0, z },
        rotation: 0,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      });
    }
    const spawn = { x: 6, y: 0.25, z: 1.5 };

    const simulateAtFramerate = (frameDts: number[]) => {
      const backend = new AnalyticalTilePhysicsBackend(registry);
      backend.syncFromLevelAsset(trackAsset);
      const facade = new PhysicsWorldFacade(
        backend,
        createInitialPhysicsPlayerState(spawn, 'sphere'),
        { fixedDt: 1 / 120, maxFrameDt: 0.05, maxSubsteps: 12 }
      );

      let elapsed = 0;
      for (let i = 0; i < frameDts.length; i++) {
        const dt = frameDts[i];
        const tStart = elapsed;
        elapsed += dt;
        // Salto iniciado em t=0 e mantido até t=0.5s (fronteira exata em 30, 60, 144 FPS e jitter 0.125s)
        facade.stepFrame(dt, {
          moveWorldX: 0,
          moveWorldZ: 1,
          jumpPressed: i === 0,
          jumpHeld: tStart < 0.5 - 1e-6,
          actionPressed: false,
        });
      }
      const out = {
        pos: { ...facade.state.pos },
        vel: { ...facade.state.vel },
        rollAngle: facade.state.rollAngle,
        steps: facade.totalSteps,
      };
      facade.dispose();
      return out;
    };

    const frames30 = Array.from({ length: 45 }, () => 1 / 30);
    const frames60 = Array.from({ length: 90 }, () => 1 / 60);
    const frames144 = Array.from({ length: 216 }, () => 1 / 144);
    const jitterPattern = [0.008, 0.022, 0.011, 0.031, 0.006, 0.017, 0.019, 0.011];
    const framesJitter = Array.from(
      { length: 12 * jitterPattern.length },
      (_, i) => jitterPattern[i % jitterPattern.length]
    );

    const r30 = simulateAtFramerate(frames30);
    const r60 = simulateAtFramerate(frames60);
    const r144 = simulateAtFramerate(frames144);
    const rJit = simulateAtFramerate(framesJitter);

    expect(r30.steps).toBe(180);
    expect(r60.steps).toBe(180);
    expect(r144.steps).toBe(180);
    expect(rJit.steps).toBe(180);

    for (const other of [r30, r144, rJit]) {
      expect(other.pos.x).toBeCloseTo(r60.pos.x, 4);
      expect(other.pos.y).toBeCloseTo(r60.pos.y, 4);
      expect(other.pos.z).toBeCloseTo(r60.pos.z, 4);
      expect(other.vel.x).toBeCloseTo(r60.vel.x, 4);
      expect(other.vel.y).toBeCloseTo(r60.vel.y, 4);
      expect(other.vel.z).toBeCloseTo(r60.vel.z, 4);
      expect(other.rollAngle).toBeCloseTo(r60.rollAngle, 4);
    }
  });

  it('Travessia contínua em rampa e curva de estrada em velocidade sem travão de costura', () => {
    const asset = createEmptyLevelAsset('road_test', 'Pista Contínua');
    asset.instances.push(
      {
        instanceId: 'r1',
        tileId: 'road_straight_2x1x2',
        anchorCell: { x: 2, y: 0, z: 2 },
        rotation: 0,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      },
      {
        instanceId: 'r2',
        tileId: 'road_ramp_up_2x1x2',
        anchorCell: { x: 2, y: 0, z: 4 },
        rotation: 0,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      },
      {
        instanceId: 'r3',
        tileId: 'road_curve_90_2x1x2',
        anchorCell: { x: 2, y: 1, z: 6 },
        rotation: 0,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      }
    );

    const backend = new AnalyticalTilePhysicsBackend(registry);
    backend.syncFromLevelAsset(asset);
    const anchor1 = gridToWorldAnchor({ x: 2, y: 0, z: 2 }, asset.gridSettings);
    const facade = new PhysicsWorldFacade(
      backend,
      createInitialPhysicsPlayerState({ x: anchor1.x + 1.0, y: 0.25, z: anchor1.z }, 'sphere')
    );

    let groundedSteps = 0;
    let maxDyPerStep = 0;
    let prevY = facade.state.pos.y;
    const steps = 66; // 0.55s: percorre reta -> sobe toda a rampa -> entra na curva 90° em alta velocidade

    for (let i = 0; i < steps; i++) {
      const inCurve = facade.state.pos.z > 12.0;
      facade.stepFrame(1 / 120, {
        moveWorldX: inCurve ? 0.85 : 0,
        moveWorldZ: inCurve ? 0.55 : 1,
        jumpPressed: false,
        jumpHeld: false,
        actionPressed: false,
      });
      if (facade.state.grounded) groundedSteps++;
      maxDyPerStep = Math.max(maxDyPerStep, Math.abs(facade.state.pos.y - prevY));
      prevY = facade.state.pos.y;
    }

    // Subiu a rampa smoothly (0.25m -> 1.25m), manteve contacto sem soltar na costura e atingiu alta velocidade
    expect(groundedSteps / steps).toBeGreaterThan(0.95);
    expect(facade.state.pos.y).toBeGreaterThan(1.15);
    expect(maxDyPerStep).toBeLessThan(0.085);
    expect(Math.hypot(facade.state.vel.x, facade.state.vel.z)).toBeGreaterThan(13);
    facade.dispose();
  });

  it('Física completa da Esfera: projeção em declive, resistência ao rolamento por SurfaceProfile e rotação real v/R', () => {
    // 1. Declive (grass_slope_full_1x1 sem input -> acelera descendo + rotação angular = |v|/R)
    const slopeAsset = createEmptyLevelAsset('slope', 'Declive');
    slopeAsset.instances.push({
      instanceId: 's1',
      tileId: 'grass_slope_full_1x1',
      anchorCell: { x: 2, y: 0, z: 2 },
      rotation: 0, // sobe de -Z (0.5m) para +Z (1.5m), logo desce rumo a -Z
      variantId: 'base',
      locked: false,
      origin: 'manual',
    });

    const slopeBackend = new AnalyticalTilePhysicsBackend(registry);
    slopeBackend.syncFromLevelAsset(slopeAsset);
    const aSlope = gridToWorldAnchor({ x: 2, y: 0, z: 2 }, slopeAsset.gridSettings);
    const slopeFacade = new PhysicsWorldFacade(
      slopeBackend,
      createInitialPhysicsPlayerState({ x: aSlope.x, y: 1.05, z: aSlope.z }, 'sphere')
    );

    // Assenta e rola no declive por 0.35s (ainda dentro do tile de 2m)
    for (let i = 0; i < 42; i++) {
      slopeFacade.stepFrame(1 / 120, {
        moveWorldX: 0,
        moveWorldZ: 0,
        jumpPressed: false,
        jumpHeld: false,
        actionPressed: false,
      });
    }

    const downVelZ = slopeFacade.state.vel.z;
    const speed = Math.hypot(slopeFacade.state.vel.x, slopeFacade.state.vel.z);
    expect(downVelZ).toBeLessThan(-1.5); // rolando rampa abaixo em -Z
    expect(slopeFacade.state.angularSpeed).toBeCloseTo(speed / SHAPE_SPECS.sphere.radius, 3);
    expect(slopeFacade.state.rollAngle).toBeGreaterThan(0.2);
    slopeFacade.dispose();

    // 2. Comparação de resistência ao rolamento: Estrada (C_rr=0.012) conserva mais momento que Terra (C_rr=0.07)
    const testCoasting = (tileId: 'road_straight_2x1x2' | 'dirt_flat_1x1') => {
      const asset = createEmptyLevelAsset('coast', tileId);
      for (let z = 0; z < 8; z += tileId === 'road_straight_2x1x2' ? 2 : 1) {
        asset.instances.push({
          instanceId: `t_${z}`,
          tileId,
          anchorCell: { x: 2, y: 0, z },
          rotation: 0,
          variantId: 'base',
          locked: false,
          origin: 'manual',
        });
      }
      const b = new AnalyticalTilePhysicsBackend(registry);
      b.syncFromLevelAsset(asset);
      const st = createInitialPhysicsPlayerState({ x: 5, y: 0.6, z: 1 }, 'sphere');
      st.vel.z = 12;
      st.grounded = true;
      const f = new PhysicsWorldFacade(b, st);
      for (let i = 0; i < 90; i++) {
        f.stepFrame(1 / 120, {
          moveWorldX: 0,
          moveWorldZ: 0,
          jumpPressed: false,
          jumpHeld: false,
          actionPressed: false,
        });
      }
      const endVelZ = f.state.vel.z;
      f.dispose();
      return endVelZ;
    };

    const roadResidualVel = testCoasting('road_straight_2x1x2');
    const dirtResidualVel = testCoasting('dirt_flat_1x1');
    expect(roadResidualVel).toBeGreaterThan(dirtResidualVel + 0.5);
  });

  it('Aterragem em ilha flutuante, bloqueio de teto sob ponte e bloqueio/escalada em penhasco', () => {
    const demo = createDemoShowcaseLevelAsset(registry);
    const backend = new AnalyticalTilePhysicsBackend(registry);
    backend.syncFromLevelAsset(demo);

    // 1. Aterragem em Ilha Flutuante Pequena (Zona D: x=10..11 => world x=21..23, z=3..4 => world z=7..9, topo y=1.5)
    const islandFacade = new PhysicsWorldFacade(
      backend,
      createInitialPhysicsPlayerState({ x: 22, y: 4.0, z: 8 }, 'star')
    );
    for (let i = 0; i < 120; i++) {
      islandFacade.stepFrame(1 / 120, {
        moveWorldX: 0,
        moveWorldZ: 0,
        jumpPressed: false,
        jumpHeld: false,
        actionPressed: false,
      });
    }
    expect(islandFacade.state.grounded).toBe(true);
    expect(islandFacade.state.pos.y).toBeCloseTo(1.5, 1);

    // 2. Teto sob ponte suspensa (x=12..13 => world x=25..27, z=3 => world z=7, box bottom ~1.22)
    // Começa com a cabeça abaixo de 1.22m (pos.y = -0.35 => head = 1.09m) e salta para cima
    const underBridgeFacade = new PhysicsWorldFacade(
      backend,
      createInitialPhysicsPlayerState({ x: 26, y: -0.35, z: 7 }, 'sphere')
    );
    underBridgeFacade.state.vel.y = 14;
    for (let i = 0; i < 30; i++) {
      underBridgeFacade.stepFrame(1 / 120, {
        moveWorldX: 0,
        moveWorldZ: 0,
        jumpPressed: false,
        jumpHeld: true,
        actionPressed: false,
      });
    }
    // Bloqueada pelo teto inferior da ponte (minY - height = 1.22 - 1.44 = -0.22m), nunca sobe acima do tabuleiro
    expect(underBridgeFacade.state.pos.y).toBeLessThan(0.0);

    // 3. Penhasco escalável (Zona B: rock_cliff_wall_1x1 @ x=8, y=0, z=4 -> world x=17, z=9)
    // Esfera é bloqueada; Triângulo ativa isWallWalking e sobe!
    const cliffAsset = createEmptyLevelAsset('cliff', 'Penhasco');
    cliffAsset.instances.push(
      {
        instanceId: 'g1',
        tileId: 'grass_flat_1x1',
        anchorCell: { x: 2, y: 0, z: 2 },
        rotation: 0,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      },
      {
        instanceId: 'c1',
        tileId: 'rock_cliff_wall_1x2x1',
        anchorCell: { x: 2, y: 0, z: 3 },
        rotation: 180,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      }
    );
    const cliffBackend = new AnalyticalTilePhysicsBackend(registry);
    cliffBackend.syncFromLevelAsset(cliffAsset);

    const sphereCliff = new PhysicsWorldFacade(
      cliffBackend,
      createInitialPhysicsPlayerState({ x: 5, y: 0.5, z: 5 }, 'sphere')
    );
    for (let i = 0; i < 120; i++) {
      sphereCliff.stepFrame(1 / 120, {
        moveWorldX: 0,
        moveWorldZ: 1,
        jumpPressed: false,
        jumpHeld: false,
        actionPressed: false,
      });
    }
    expect(sphereCliff.state.pos.z).toBeLessThan(6.5);
    expect(sphereCliff.state.isWallWalking).toBe(false);

    const triCliff = new PhysicsWorldFacade(
      cliffBackend,
      createInitialPhysicsPlayerState({ x: 5, y: 0.5, z: 5 }, 'triangle')
    );
    let sawWallWalk = false;
    let maxYReached = triCliff.state.pos.y;
    for (let i = 0; i < 90; i++) {
      triCliff.stepFrame(1 / 120, {
        moveWorldX: 0,
        moveWorldZ: 1,
        jumpPressed: false,
        jumpHeld: false,
        actionPressed: false,
      });
      if (triCliff.state.isWallWalking) sawWallWalk = true;
      if (triCliff.state.pos.y > maxYReached) maxYReached = triCliff.state.pos.y;
    }
    expect(sawWallWalk).toBe(true);
    expect(maxYReached).toBeGreaterThan(1.8);
    cliffFacadeDispose(cliffBackend);
    backend.dispose();
  });

  it('LegacyAabbBackend preserva métricas exatas de room0–room3 (paridade de salto)', () => {
    const legacy = new LegacyAabbBackend([], 500);
    const facade = new PhysicsWorldFacade(
      legacy,
      createInitialPhysicsPlayerState({ x: 0, y: 0, z: 0 }, 'sphere'),
      { fixedDt: 1 / 120 }
    );
    facade.state.grounded = true;

    let maxH = 0;
    for (let i = 0; i < 150; i++) {
      facade.stepFrame(1 / 120, {
        moveWorldX: 0,
        moveWorldZ: 0,
        jumpPressed: i === 0,
        jumpHeld: true,
        actionPressed: false,
      });
      if (facade.state.pos.y > maxH) maxH = facade.state.pos.y;
    }

    // Esfera teórica: 3.22m (permite pequena diferença da integração discreta Euler semi-implícita)
    expect(maxH).toBeGreaterThan(SHAPE_BASELINE_METRICS.sphere.theoreticalMaxJumpHeightMeters - 0.15);
    expect(maxH).toBeLessThan(SHAPE_BASELINE_METRICS.sphere.theoreticalMaxJumpHeightMeters + 0.15);
    facade.dispose();
  });

  it('Protótipo Comparativo Rapier 3D executa com sucesso sob PhysicsWorldFacade e gera decisão objetiva', async () => {
    const demo = createDemoShowcaseLevelAsset(registry);
    const report = await runRapierComparativeBenchmark(demo, registry);

    expect(report.scenarios.length).toBe(3);
    for (const sc of report.scenarios) {
      expect(Number.isFinite(sc.analytical.finalPos.y)).toBe(true);
      expect(Number.isFinite(sc.rapier.finalPos.y)).toBe(true);
      expect(sc.analytical.peakPlanarSpeed).toBeGreaterThanOrEqual(0);
      expect(sc.rapier.peakPlanarSpeed).toBeGreaterThanOrEqual(0);
    }
    expect(report.decisionSummary).toContain('AnalyticalTilePhysics');
    expect(report.decisionSummary).toContain('Rapier 3D');
  });
});

function cliffFacadeDispose(b: AnalyticalTilePhysicsBackend): void {
  b.dispose();
}
