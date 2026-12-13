export interface FixedTimestepConfig {
  /** Passo fixo da simulação em segundos (padrão: 1/120 s para estabilidade em rampas e curvas). */
  fixedDt: number;
  /** Limite máximo de delta por frame para evitar espiral da morte (padrão: 0.05 s). */
  maxFrameDt: number;
  /** Número máximo de substeps executados num único frame. */
  maxSubsteps: number;
}

export const DEFAULT_FIXED_TIMESTEP: FixedTimestepConfig = {
  fixedDt: 1 / 120,
  maxFrameDt: 0.05,
  maxSubsteps: 8,
};

export interface FixedStepAdvanceResult {
  stepsExecuted: number;
  fixedDt: number;
  /** Fração remanescente no acumulador [0, 1) para interpolação visual opcional. */
  alpha: number;
  clampedFrameDt: number;
  droppedTimeSec: number;
}

/**
 * Relógio único determinístico com acumulador e limite de substeps.
 * Garante que a simulação física produza a mesma trajetória em 30 FPS, 60 FPS ou 144 FPS.
 */
export class FixedTimestepClock {
  private accumulator = 0;
  private totalSteps = 0;
  private totalSimulatedTime = 0;
  public readonly config: FixedTimestepConfig;

  constructor(config: Partial<FixedTimestepConfig> = {}) {
    this.config = {
      fixedDt: config.fixedDt ?? DEFAULT_FIXED_TIMESTEP.fixedDt,
      maxFrameDt: config.maxFrameDt ?? DEFAULT_FIXED_TIMESTEP.maxFrameDt,
      maxSubsteps: config.maxSubsteps ?? DEFAULT_FIXED_TIMESTEP.maxSubsteps,
    };
  }

  public advance(rawFrameDtSec: number, stepCallback: (fixedDt: number) => void): FixedStepAdvanceResult {
    const safeDt = Number.isFinite(rawFrameDtSec) && rawFrameDtSec > 0 ? rawFrameDtSec : 0;
    const clamped = Math.min(this.config.maxFrameDt, safeDt);
    this.accumulator += clamped;

    let steps = 0;
    while (this.accumulator + 1e-9 >= this.config.fixedDt && steps < this.config.maxSubsteps) {
      stepCallback(this.config.fixedDt);
      this.accumulator -= this.config.fixedDt;
      if (this.accumulator < 0) this.accumulator = 0;
      steps++;
      this.totalSteps++;
      this.totalSimulatedTime += this.config.fixedDt;
    }

    let dropped = 0;
    if (steps >= this.config.maxSubsteps && this.accumulator > this.config.fixedDt) {
      dropped = this.accumulator - this.config.fixedDt;
      this.accumulator = this.config.fixedDt;
    }

    return {
      stepsExecuted: steps,
      fixedDt: this.config.fixedDt,
      alpha: this.accumulator / this.config.fixedDt,
      clampedFrameDt: clamped,
      droppedTimeSec: dropped,
    };
  }

  public reset(): void {
    this.accumulator = 0;
  }

  public get stepCount(): number {
    return this.totalSteps;
  }

  public get simulatedTimeSec(): number {
    return this.totalSimulatedTime;
  }
}
