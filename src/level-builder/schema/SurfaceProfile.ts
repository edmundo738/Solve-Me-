export interface Vec3Data {
  x: number;
  y: number;
  z: number;
}

export interface SurfaceProfile {
  materialId: string;
  label: string;
  staticFriction: number;
  dynamicFriction: number;
  rollingResistance: number;
  restitution: number;
  speedMultiplier: number;
  adhesion: number;
  gravityMultiplier: number;
  conveyorVelocity?: Vec3Data;
  canRoll: boolean;
  canClimb: boolean;
  canWalk: boolean;
  canLand: boolean;
}

export const DEFAULT_SURFACE_PROFILES: Record<string, SurfaceProfile> = {
  grass: {
    materialId: 'grass',
    label: 'Relva Natural',
    staticFriction: 0.78,
    dynamicFriction: 0.65,
    rollingResistance: 0.045,
    restitution: 0.08,
    speedMultiplier: 1.0,
    adhesion: 0.85,
    gravityMultiplier: 1.0,
    canRoll: true,
    canClimb: false,
    canWalk: true,
    canLand: true,
  },
  dirt: {
    materialId: 'dirt',
    label: 'Terra Compacta',
    staticFriction: 0.68,
    dynamicFriction: 0.54,
    rollingResistance: 0.07,
    restitution: 0.05,
    speedMultiplier: 0.94,
    adhesion: 0.75,
    gravityMultiplier: 1.0,
    canRoll: true,
    canClimb: false,
    canWalk: true,
    canLand: true,
  },
  rock: {
    materialId: 'rock',
    label: 'Rocha e Penhasco',
    staticFriction: 0.88,
    dynamicFriction: 0.74,
    rollingResistance: 0.025,
    restitution: 0.18,
    speedMultiplier: 1.02,
    adhesion: 0.9,
    gravityMultiplier: 1.0,
    canRoll: true,
    canClimb: true,
    canWalk: true,
    canLand: true,
  },
  road: {
    materialId: 'road',
    label: 'Estrada Pavimentada',
    staticFriction: 0.84,
    dynamicFriction: 0.72,
    rollingResistance: 0.012,
    restitution: 0.12,
    speedMultiplier: 1.24,
    adhesion: 0.96,
    gravityMultiplier: 1.0,
    canRoll: true,
    canClimb: false,
    canWalk: true,
    canLand: true,
  },
  road_banked: {
    materialId: 'road_banked',
    label: 'Curva Inclinada',
    staticFriction: 0.92,
    dynamicFriction: 0.8,
    rollingResistance: 0.01,
    restitution: 0.1,
    speedMultiplier: 1.32,
    adhesion: 1.15,
    gravityMultiplier: 1.0,
    canRoll: true,
    canClimb: false,
    canWalk: true,
    canLand: true,
  },
  bridge_wood: {
    materialId: 'bridge_wood',
    label: 'Ponte Suspensa',
    staticFriction: 0.76,
    dynamicFriction: 0.62,
    rollingResistance: 0.03,
    restitution: 0.14,
    speedMultiplier: 1.04,
    adhesion: 0.85,
    gravityMultiplier: 1.0,
    canRoll: true,
    canClimb: false,
    canWalk: true,
    canLand: true,
  },
  energy_boost: {
    materialId: 'energy_boost',
    label: 'Faixa de Impulso',
    staticFriction: 0.9,
    dynamicFriction: 0.75,
    rollingResistance: 0.005,
    restitution: 0.25,
    speedMultiplier: 1.55,
    adhesion: 1.1,
    gravityMultiplier: 1.0,
    conveyorVelocity: { x: 0, y: 0, z: 6 },
    canRoll: true,
    canClimb: false,
    canWalk: true,
    canLand: true,
  },
};

export function validateSurfaceProfile(profile: SurfaceProfile): string[] {
  const errors: string[] = [];
  if (!profile.materialId.trim()) errors.push('SurfaceProfile sem materialId');
  if (profile.staticFriction < 0 || profile.dynamicFriction < 0) {
    errors.push(`Atrito negativo em ${profile.materialId}`);
  }
  if (profile.rollingResistance < 0) {
    errors.push(`Resistência ao rolamento negativa em ${profile.materialId}`);
  }
  if (profile.restitution < 0 || profile.restitution > 1.5) {
    errors.push(`Restituição fora do intervalo [0, 1.5] em ${profile.materialId}`);
  }
  if (profile.speedMultiplier <= 0) {
    errors.push(`Multiplicador de velocidade inválido em ${profile.materialId}`);
  }
  return errors;
}
