import * as THREE from 'three/webgpu';
import { soundEngine } from './audio';
import type { FacialMood } from './types';

export interface FacialContext {
  dt: number;
  time: number;
  hearts: number;
  maxHearts: number;
  grounded: boolean;
  velY: number;
  horizSpeed: number;
  isPushingBlock: boolean;
  isWallWalking: boolean;
  isStomping: boolean;
  isGliding: boolean;
  hurtCooldown: number;
  happyBurstTimer: number;
  jumpStartTimer: number;
  landTimer: number;
  idleTimer: number;
  tiredTimer: number;
  exertion: number;
  threatKind: 'scared' | 'angry' | null;
  nearCliffEdge: boolean;
  gazeTargetX: number;
  gazeTargetY: number;
}

export interface FacialRenderState {
  mood: FacialMood;
  pupilX: number;
  pupilY: number;
  blinkFactor: number;
  browAngle: number;
  browLift: number;
  smearX: number;
  smearY: number;
  gloomLevel: number;
  flushLevel: number;
  breath: number;
  recoilZ: number;
  headPitch: number;
  headRoll: number;
  irisTremor: number;
  squashY: number;
  time: number;
}

interface MoodTarget {
  priority: 1 | 2 | 3 | 4;
  minHold: number;
  browAngle: number;
  browLift: number;
  gloomTarget: number;
  flushTarget: number;
  recoilZ: number;
  headPitch: number;
}

const MOOD_PRESETS: Record<FacialMood, Omit<MoodTarget, 'priority' | 'minHold'>> = {
  calm: { browAngle: -0.07, browLift: 6, gloomTarget: 0, flushTarget: 0, recoilZ: 0, headPitch: 0 },
  relief: { browAngle: 0.16, browLift: 2, gloomTarget: 0.08, flushTarget: 0, recoilZ: -0.015, headPitch: -0.04 },
  happy: { browAngle: 0.14, browLift: -6, gloomTarget: 0, flushTarget: 0.16, recoilZ: 0.02, headPitch: -0.06 },
  focused: { browAngle: -0.3, browLift: 16, gloomTarget: 0, flushTarget: 0.06, recoilZ: 0.03, headPitch: 0.09 },
  jump_start: { browAngle: -0.44, browLift: 26, gloomTarget: 0, flushTarget: 0.14, recoilZ: 0.04, headPitch: 0.14 },
  jump_apex: { browAngle: -0.22, browLift: 13, gloomTarget: 0, flushTarget: 0.04, recoilZ: 0.01, headPitch: 0.04 },
  land: { browAngle: -0.42, browLift: 20, gloomTarget: 0, flushTarget: 0.12, recoilZ: 0.02, headPitch: 0.16 },
  surprised: { browAngle: 0.26, browLift: -16, gloomTarget: 0.28, flushTarget: 0, recoilZ: -0.065, headPitch: -0.15 },
  scared: { browAngle: 0.42, browLift: -12, gloomTarget: 0.85, flushTarget: 0, recoilZ: -0.055, headPitch: -0.12 },
  angry: { browAngle: -0.48, browLift: 24, gloomTarget: 0, flushTarget: 0.72, recoilZ: 0.035, headPitch: 0.11 },
  effort: { browAngle: -0.4, browLift: 20, gloomTarget: 0, flushTarget: 0.64, recoilZ: 0.045, headPitch: 0.14 },
  tired: { browAngle: 0.28, browLift: 6, gloomTarget: 0.22, flushTarget: 0.15, recoilZ: -0.01, headPitch: 0.08 },
  bored: { browAngle: 0.02, browLift: 12, gloomTarget: 0, flushTarget: 0, recoilZ: 0, headPitch: 0.02 },
  dizzy: { browAngle: 0.25, browLift: -4, gloomTarget: 0.35, flushTarget: 0.2, recoilZ: -0.05, headPitch: -0.08 },
};

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/**
 * ControladorFacial — Reactive 3-Pillar Anime Facial System:
 * 1) Priority Layering (1: Impact -> 2: Action -> 3: Hazard/Cliff -> 4: Base Stamina/Idle)
 * 2) Hysteresis & Slow Recovery ('relief' bridge state, anti-flicker min-hold)
 * 3) Multi-Speed Independent Layers (Fast pupils ~0.08s, EaseOutBack brows ~0.11s,
 *    1-frame Smear / Blink-Swap face snap, 0.25s Gloom/Flush skin tint + head recoil)
 */
export class FacialController {
  private activeMood: FacialMood = 'calm';
  private activePriority: 1 | 2 | 3 | 4 = 4;
  private holdTimer = 0;
  private reliefTimer = 0;

  // 1-2 frame transition bridge (Blink-Swap or Directional Smear)
  private bridgeTimer = 0;
  private bridgeMode: 'none' | 'blink' | 'smear_v' | 'smear_h' = 'none';

  // Irregular blinking (Camada de Vida)
  private blinkWaitTimer = 2.4;
  private blinkProgress = -1;
  private queuedDoubleBlink = false;

  // Locomotion: eyes gently CLOSED while walking / running
  private locoClose = 0;

  // Multi-speed animated channels
  private pupilX = 0;
  private pupilY = 0;
  private browStartAngle = -0.07;
  private browStartLift = 6;
  private browTargetAngle = -0.07;
  private browTargetLift = 6;
  private browCurrAngle = -0.07;
  private browCurrLift = 6;
  private browTween = 1;

  private gloomLevel = 0;
  private flushLevel = 0;
  private recoilZ = 0;
  private headPitch = 0;
  private headRoll = 0;
  private audioCooldown = 0;

  public reset(): void {
    this.activeMood = 'calm';
    this.activePriority = 4;
    this.holdTimer = 0;
    this.reliefTimer = 0;
    this.bridgeTimer = 0;
    this.bridgeMode = 'none';
    this.blinkWaitTimer = 1.8 + Math.random() * 1.8;
    this.blinkProgress = -1;
    this.queuedDoubleBlink = false;
    this.locoClose = 0;
    this.pupilX = 0;
    this.pupilY = 0;
    this.browCurrAngle = MOOD_PRESETS.calm.browAngle;
    this.browCurrLift = MOOD_PRESETS.calm.browLift;
    this.browStartAngle = this.browCurrAngle;
    this.browStartLift = this.browCurrLift;
    this.browTargetAngle = this.browCurrAngle;
    this.browTargetLift = this.browCurrLift;
    this.browTween = 1;
    this.gloomLevel = 0;
    this.flushLevel = 0;
    this.recoilZ = 0;
    this.headPitch = 0;
    this.headRoll = 0;
  }

  private evaluatePriorityMood(ctx: FacialContext): {
    mood: FacialMood;
    priority: 1 | 2 | 3 | 4;
    minHold: number;
  } {
    // Priority 1 (Máxima) — Impacto / Choque
    if (ctx.hurtCooldown > 0.35) {
      return { mood: 'dizzy', priority: 1, minHold: 0.42 };
    }
    if (ctx.landTimer > 0) {
      return { mood: 'land', priority: 1, minHold: 0.08 };
    }
    if (!ctx.grounded && ctx.velY < -12.5) {
      return { mood: 'surprised', priority: 1, minHold: 0.25 };
    }

    // Priority 2 (Alta) — Ação Ativa
    if (ctx.happyBurstTimer > 0) {
      return { mood: 'happy', priority: 2, minHold: 0.32 };
    }
    if (ctx.isPushingBlock || ctx.isWallWalking || ctx.isStomping) {
      return { mood: 'effort', priority: 2, minHold: 0.32 };
    }
    if (!ctx.grounded && (ctx.jumpStartTimer > 0 || ctx.velY > 7.2)) {
      return { mood: 'jump_start', priority: 2, minHold: 0.1 };
    }
    if (!ctx.grounded) {
      return { mood: 'jump_apex', priority: 2, minHold: 0.05 };
    }

    // Priority 3 (Média) — Contexto / Ambiente (Inimigo perto, espinhos, beira de precipício)
    if (ctx.threatKind === 'scared' || ctx.nearCliffEdge) {
      return { mood: 'scared', priority: 3, minHold: 0.4 };
    }
    if (ctx.threatKind === 'angry') {
      return { mood: 'angry', priority: 3, minHold: 0.38 };
    }

    // Priority 4 (Base) — Estado Físico & Alívio
    if (ctx.tiredTimer > 0 && ctx.horizSpeed < 3.0) {
      return { mood: 'tired', priority: 4, minHold: 0.3 };
    }
    if (this.reliefTimer > 0) {
      return { mood: 'relief', priority: 4, minHold: 0.2 };
    }
    if (ctx.idleTimer > 4.2) {
      return { mood: 'bored', priority: 4, minHold: 0.2 };
    }
    if (ctx.horizSpeed > 1.2) {
      return { mood: 'focused', priority: 4, minHold: 0.08 };
    }
    return { mood: 'calm', priority: 4, minHold: 0.08 };
  }

  public update(ctx: FacialContext, squashY: number): FacialRenderState {
    const dt = ctx.dt;
    if (this.holdTimer > 0) this.holdTimer = Math.max(0, this.holdTimer - dt);
    if (this.reliefTimer > 0) this.reliefTimer = Math.max(0, this.reliefTimer - dt);
    if (this.bridgeTimer > 0) this.bridgeTimer = Math.max(0, this.bridgeTimer - dt);
    if (this.audioCooldown > 0) this.audioCooldown = Math.max(0, this.audioCooldown - dt);

    const desired = this.evaluatePriorityMood(ctx);

    // Hysteresis guard: strong reactive states stay locked for minHold unless overridden by higher priority!
    const canOverride =
      desired.mood !== this.activeMood &&
      (desired.priority < this.activePriority || this.holdTimer <= 0);

    if (canOverride) {
      const prev = this.activeMood;

      // Leaving a high-stress / exertion mood down to base passes slowly through 'relief'
      const wasHighStress =
        prev === 'scared' || prev === 'angry' || prev === 'effort' || prev === 'dizzy' || prev === 'surprised';
      if (wasHighStress && desired.priority === 4 && desired.mood !== 'tired' && desired.mood !== 'relief') {
        this.reliefTimer = 0.44;
        this.applyMoodTransition(prev, 'relief', 4, 0.24);
      } else {
        this.applyMoodTransition(prev, desired.mood, desired.priority, desired.minHold);
      }
    }

    // 1. Irregular natural blinking (never fixed intervals; occasional double-blink)
    let blinkFactor = 0;
    if (this.blinkProgress >= 0) {
      this.blinkProgress += dt * 7.8;
      if (this.blinkProgress >= 1) {
        if (this.queuedDoubleBlink) {
          this.queuedDoubleBlink = false;
          this.blinkProgress = 0;
        } else {
          this.blinkProgress = -1;
          this.blinkWaitTimer = 1.6 + Math.random() * 3.2;
        }
      } else {
        blinkFactor = Math.sin(this.blinkProgress * Math.PI);
      }
    } else {
      this.blinkWaitTimer -= dt;
      if (this.blinkWaitTimer <= 0) {
        this.blinkProgress = 0;
        this.queuedDoubleBlink = Math.random() < 0.22;
      }
    }

    // 1-frame Blink-Swap or Directional Smear during transition bridge
    let smearX = 1;
    let smearY = 1;
    if (this.bridgeTimer > 0) {
      const p = this.bridgeTimer / 0.042;
      if (this.bridgeMode === 'blink') {
        blinkFactor = Math.max(blinkFactor, 0.92);
        smearY = 0.94;
      } else if (this.bridgeMode === 'smear_v') {
        smearX = 0.91;
        smearY = 1 + 0.14 * p;
      } else if (this.bridgeMode === 'smear_h') {
        smearX = 1 + 0.12 * p;
        smearY = 0.88;
      }
    }

    // Locomotion: the clay strides with its eyes gently CLOSED (walk & run).
    // Reopens smoothly when it stops. Dedicated moods keep their own art
    // (effort grit, dizzy spirals, land squeeze, jump focus).
    const locoMood =
      this.activeMood === 'effort' ||
      this.activeMood === 'dizzy' ||
      this.activeMood === 'land' ||
      this.activeMood === 'jump_start';
    const locoTarget = ctx.grounded && ctx.horizSpeed > 0.8 && !locoMood ? 1 : 0;
    this.locoClose += (locoTarget - this.locoClose) * (1 - Math.exp(-11 * dt));
    if (this.locoClose > 0.001) blinkFactor = Math.max(blinkFactor, this.locoClose);

    // 2. Fast Smooth Pupils (~0.08s lerp) — eyes move BEFORE body finishes rotating
    const pupilTargetX = THREE.MathUtils.clamp(ctx.gazeTargetX, -1, 1);
    const pupilTargetY = THREE.MathUtils.clamp(ctx.gazeTargetY, -1, 1);
    this.pupilX = THREE.MathUtils.damp(this.pupilX, pupilTargetX, 34, dt);
    this.pupilY = THREE.MathUtils.damp(this.pupilY, pupilTargetY, 34, dt);

    // 3. Elastic Ease-Out-Back Brows (~0.11s)
    if (this.browTween < 1) {
      this.browTween = Math.min(1, this.browTween + dt / 0.11);
      const e = easeOutBack(this.browTween);
      this.browCurrAngle = THREE.MathUtils.lerp(this.browStartAngle, this.browTargetAngle, e);
      this.browCurrLift = THREE.MathUtils.lerp(this.browStartLift, this.browTargetLift, e);
    }

    // 4. Smooth Skin Color / Gloom / Flush Gradient (~0.25s) + Low HP tension
    const preset = MOOD_PRESETS[this.activeMood];
    const lowHpBoost = ctx.hearts <= 1 ? 0.22 : 0;
    const goalGloom = Math.min(1, preset.gloomTarget + (this.activeMood !== 'happy' ? lowHpBoost : 0));
    const goalFlush = preset.flushTarget;

    this.gloomLevel = THREE.MathUtils.damp(this.gloomLevel, goalGloom, 10, dt);
    this.flushLevel = THREE.MathUtils.damp(this.flushLevel, goalFlush, 11, dt);

    // 5. Synchronized Head Bob / Recoil
    const speedPitch = ctx.horizSpeed > 1.5 && ctx.grounded ? Math.sin(ctx.time * 12) * 0.025 : 0;
    const targetPitch = preset.headPitch + speedPitch;
    const targetRoll =
      this.activeMood === 'dizzy'
        ? Math.sin(ctx.time * 10) * 0.16
        : this.activeMood === 'scared'
          ? Math.sin(ctx.time * 24) * 0.035
          : 0;

    this.recoilZ = THREE.MathUtils.damp(this.recoilZ, preset.recoilZ, 22, dt);
    this.headPitch = THREE.MathUtils.damp(this.headPitch, targetPitch, 20, dt);
    this.headRoll = THREE.MathUtils.damp(this.headRoll, targetRoll, 20, dt);

    // 6. Breathing cycle (faster when tired, hurt, or in relief)
    const breathSpeed =
      this.activeMood === 'tired' || this.activeMood === 'relief' || ctx.hearts <= 1
        ? 4.6
        : 2.1;
    const breathAmp =
      this.activeMood === 'tired' || ctx.hearts <= 1
        ? 1.0
        : this.activeMood === 'relief'
          ? 0.8
          : this.activeMood === 'calm' || this.activeMood === 'bored'
            ? 0.45
            : 0.2;
    const breath = (Math.sin(ctx.time * breathSpeed) * 0.5 + 0.5) * breathAmp;

    const irisTremor =
      this.activeMood === 'scared'
        ? 1.0
        : this.activeMood === 'tired' || ctx.hearts <= 1
          ? 0.45
          : 0;

    return {
      mood: this.activeMood,
      pupilX: this.pupilX,
      pupilY: this.pupilY,
      blinkFactor,
      browAngle: this.browCurrAngle,
      browLift: this.browCurrLift,
      smearX,
      smearY,
      gloomLevel: this.gloomLevel,
      flushLevel: this.flushLevel,
      breath,
      recoilZ: this.recoilZ,
      headPitch: this.headPitch,
      headRoll: this.headRoll,
      irisTremor,
      squashY,
      time: ctx.time,
    };
  }

  private applyMoodTransition(
    prev: FacialMood,
    next: FacialMood,
    priority: 1 | 2 | 3 | 4,
    minHold: number
  ): void {
    this.activeMood = next;
    this.activePriority = priority;
    this.holdTimer = minHold;

    // Kick off Ease-Out-Back brow spring
    const targetPreset = MOOD_PRESETS[next];
    this.browStartAngle = this.browCurrAngle;
    this.browStartLift = this.browCurrLift;
    this.browTargetAngle = targetPreset.browAngle;
    this.browTargetLift = targetPreset.browLift;
    this.browTween = 0;

    // Select 1-frame bridge (zero-latency jump/land keep pure directional smear; state swaps use blink-swap)
    if (next === 'jump_start' || next === 'surprised') {
      this.bridgeMode = 'smear_v';
      this.bridgeTimer = 0.042;
    } else if (next === 'land' || next === 'effort') {
      this.bridgeMode = 'smear_h';
      this.bridgeTimer = 0.04;
    } else if (
      prev !== next &&
      next !== 'jump_apex' &&
      !(prev === 'calm' && next === 'focused') &&
      !(prev === 'focused' && next === 'calm')
    ) {
      this.bridgeMode = 'blink';
      this.bridgeTimer = 0.038;
    }

    // Subtle non-spammy audio cues
    if (this.audioCooldown <= 0) {
      if ((next === 'scared' || next === 'surprised') && prev !== 'scared' && prev !== 'surprised') {
        soundEngine.playExpressionCue('gasp');
        this.audioCooldown = 0.75;
      } else if (next === 'effort' && prev !== 'effort') {
        soundEngine.playExpressionCue('strain');
        this.audioCooldown = 0.7;
      } else if (next === 'relief') {
        soundEngine.playExpressionCue('sigh');
        this.audioCooldown = 0.9;
      }
    }
  }
}
