export type ShapeForm = 'sphere' | 'cube' | 'triangle' | 'star';

export type FacialMood =
  | 'calm'
  | 'relief'
  | 'happy'
  | 'focused'
  | 'jump_start'
  | 'jump_apex'
  | 'land'
  | 'surprised'
  | 'scared'
  | 'angry'
  | 'effort'
  | 'tired'
  | 'bored'
  | 'dizzy';

export const MOOD_LABELS: Record<FacialMood, string> = {
  calm: 'Descontraído',
  relief: 'Alívio',
  happy: 'Alegre',
  focused: 'Determinado',
  jump_start: 'Impulso',
  jump_apex: 'No Ar',
  land: 'Aterragem',
  surprised: 'Surpresa',
  scared: 'Medo',
  angry: 'Irritado',
  effort: 'Esforço',
  tired: 'Cansado',
  bored: 'Entediado',
  dizzy: 'Tonto',
};

export type CameraPerspective = 'adventure3d' | 'side25d' | 'isometric';

export type RoomId = 'room1_1km2' | 'room2_ascent';

export interface ShapeSpec {
  id: ShapeForm;
  name: string;
  abilityName: string;
  hint: string;
  colorHex: string;
  colorNum: number;
  speed: number;
  jumpForce: number;
  gravityScale: number;
  mass: number;
  radius: number;
  halfHeight: number;
}

export const SHAPE_SPECS: Record<ShapeForm, ShapeSpec> = {
  sphere: {
    id: 'sphere',
    name: 'Esfera',
    abilityName: 'Rolamento Rápido',
    hint: 'Veloz, ágil nos saltos e passa por túneis circulares.',
    colorHex: '#E06D53',
    colorNum: 0xe06d53,
    speed: 14.5,
    jumpForce: 14.8,
    gravityScale: 1.0,
    mass: 1.0,
    radius: 0.72,
    halfHeight: 0.72,
  },
  cube: {
    id: 'cube',
    name: 'Cubo',
    abilityName: 'Impacto Pesado',
    hint: 'Firme e pesado. Use Ação para pisar forte em placas de peso.',
    colorHex: '#E5A93C',
    colorNum: 0xe5a93c,
    speed: 9.8,
    jumpForce: 12.2,
    gravityScale: 1.25,
    mass: 2.5,
    radius: 0.72,
    halfHeight: 0.72,
  },
  triangle: {
    id: 'triangle',
    name: 'Triângulo',
    abilityName: 'Andar na Parede',
    hint: 'Encoste em paredes verticais para escalar e saltar entre muros.',
    colorHex: '#3D9984',
    colorNum: 0x3d9984,
    speed: 12.0,
    jumpForce: 14.2,
    gravityScale: 0.95,
    mass: 0.95,
    radius: 0.68,
    halfHeight: 0.78,
  },
  star: {
    id: 'star',
    name: 'Estrela',
    abilityName: 'Planar & Ressonância',
    hint: 'Pulo duplo, planar no ar e emitir pulso de energia em cristais.',
    colorHex: '#4E6BBF',
    colorNum: 0x4e6bbf,
    speed: 11.4,
    jumpForce: 13.6,
    gravityScale: 0.78,
    mass: 0.85,
    radius: 0.72,
    halfHeight: 0.72,
  },
};

export interface BoxCollider {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  kind:
    | 'floor'
    | 'block'
    | 'pushable'
    | 'wall_climb'
    | 'bridge_hidden'
    | 'bridge_lift'
    | 'monolith'
    | 'arch_top';
  color?: number;
  puzzleId?: string;
  active?: boolean;
}

export interface SpikeHazard {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  countX: number;
  countZ: number;
}

export type EnemyKind = 'cube_sentinel' | 'pyramid_hopper' | 'rolling_orb';

export interface EnemyDef {
  id: string;
  kind: EnemyKind;
  copyShape: ShapeForm;
  startX: number;
  startY: number;
  startZ: number;
  patrolAxis: 'x' | 'z';
  patrolRange: number;
  speed: number;
}

export interface MorphTotemDef {
  id: string;
  shape: ShapeForm;
  x: number;
  y: number;
  z: number;
  label: string;
}

export interface PuzzleElementDef {
  id: string;
  kind: 'pressure_plate' | 'resonance_crystal';
  x: number;
  y: number;
  z: number;
  requiredShape: ShapeForm;
  targetBridgeId: string;
  label: string;
}

export interface CollectibleSparkDef {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface RoomDefinition {
  id: RoomId;
  title: string;
  subtitle: string;
  worldHalfExtent: number; // 500 => 1000m x 1000m (1 km²)
  spawn: { x: number; y: number; z: number };
  portal: { x: number; y: number; z: number; nextRoom: RoomId };
  blocks: BoxCollider[];
  spikes: SpikeHazard[];
  enemies: EnemyDef[];
  totems: MorphTotemDef[];
  puzzles: PuzzleElementDef[];
  sparks: CollectibleSparkDef[];
}

export interface GameHudState {
  roomId: RoomId;
  roomTitle: string;
  shape: ShapeForm;
  unlockedShapes: ShapeForm[];
  perspective: CameraPerspective;
  mood: FacialMood;
  hearts: number;
  maxHearts: number;
  puzzlesSolved: number;
  puzzlesTotal: number;
  sparksCollected: number;
  sparksTotal: number;
  playerPos: { x: number; y: number; z: number };
  speedMetersPerSec: number;
  isWallWalking: boolean;
  isGliding: boolean;
  contextPrompt: string | null;
  nearbyCopyTarget: { shape: ShapeForm; label: string } | null;
  portalUnlocked: boolean;
  roomCompletedBanner: boolean;
}

export interface InputState {
  moveX: number;
  moveY: number; // forward/back on ground (-1..1)
  jumpPressed: boolean;
  jumpHeld: boolean;
  actionPressed: boolean;
  copyPressed: boolean;
  cameraYawDelta: number;
}
