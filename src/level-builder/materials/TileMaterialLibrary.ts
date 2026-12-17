import * as THREE from 'three/webgpu';
import { createAnimeToonMaterial } from '../../game/materials';

export type TileMaterialSlot =
  | 'grass'
  | 'dirt'
  | 'rock'
  | 'cliff'
  | 'road'
  | 'road_curb'
  | 'water'
  | 'bridge_wood'
  | 'energy'
  | 'blend_terrain';

export interface TileMaterialLibrary {
  materials: Record<TileMaterialSlot, THREE.MeshToonNodeMaterial>;
  slotOrder: readonly TileMaterialSlot[];
  getSlotMaterial: (slot: TileMaterialSlot) => THREE.MeshToonNodeMaterial;
  getMaterialsForSlots: (slots: TileMaterialSlot[]) => THREE.MeshToonNodeMaterial[];
  dispose: () => void;
}

const SLOT_ORDER: readonly TileMaterialSlot[] = [
  'grass',
  'dirt',
  'rock',
  'cliff',
  'road',
  'road_curb',
  'water',
  'bridge_wood',
  'energy',
  'blend_terrain',
] as const;

function makeToonGradient(): THREE.DataTexture {
  const data = new Uint8Array([
    108, 108, 108, 255,
    194, 194, 194, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createCanvasTex(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  maxAnisotropy: number,
  repeat = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Biblioteca partilhada de materiais Anime/Toon WebGPU com estética Solve-Me
 * (terracota, ocre, marfim, relva estilizada, rocha esculpida, estrada de velocidade).
 * Cria exatamente um material por slot para evitar duplicação por instância.
 */
export function createTileMaterialLibrary(maxAnisotropy = 4): TileMaterialLibrary {
  const gradientMap = makeToonGradient();
  const textures: THREE.Texture[] = [gradientMap];

  const grassTex = createCanvasTex(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#75AB54';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 480; i++) {
        const x = (i * 73) % s;
        const y = (i * 139) % s;
        ctx.fillStyle = i % 3 === 0 ? '#88BE63' : i % 3 === 1 ? '#629845' : '#96BF64';
        ctx.fillRect(x, y, 4, 8);
      }
    },
    maxAnisotropy
  );
  textures.push(grassTex);

  const dirtTex = createCanvasTex(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#9A5F3D';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 520; i++) {
        const x = (i * 97) % s;
        const y = (i * 53) % s;
        ctx.fillStyle = i % 2 === 0 ? '#834D30' : '#B2744E';
        ctx.fillRect(x, y, 5, 4);
      }
    },
    maxAnisotropy
  );
  textures.push(dirtTex);

  const rockTex = createCanvasTex(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#8F8070';
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 32) {
        ctx.fillStyle = y % 64 === 0 ? 'rgba(65, 55, 46, 0.16)' : 'rgba(235, 224, 206, 0.12)';
        ctx.fillRect(0, y, s, 14);
      }
      for (let i = 0; i < 360; i++) {
        const x = (i * 113) % s;
        const y = (i * 67) % s;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(54,46,39,0.22)' : 'rgba(222,210,194,0.18)';
        ctx.fillRect(x, y, 4, 3);
      }
    },
    maxAnisotropy
  );
  textures.push(rockTex);

  const roadTex = createCanvasTex(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#363844';
      ctx.fillRect(0, 0, s, s);
      // Bordas laterais em ocre quente Solve-Me
      ctx.fillStyle = '#E5A93C';
      ctx.fillRect(8, 0, 14, s);
      ctx.fillRect(s - 22, 0, 14, s);
      // Linha central tracejada em marfim
      ctx.fillStyle = '#F5EBDC';
      for (let y = 12; y < s; y += 48) {
        ctx.fillRect(s / 2 - 5, y, 10, 26);
      }
    },
    maxAnisotropy
  );
  textures.push(roadTex);

  const woodTex = createCanvasTex(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#A8693D';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#6B3E21';
      for (let y = 0; y < s; y += 32) {
        ctx.fillRect(0, y, s, 3);
      }
      ctx.fillStyle = '#E5A93C';
      ctx.fillRect(10, 0, 6, s);
      ctx.fillRect(s - 16, 0, 6, s);
    },
    maxAnisotropy
  );
  textures.push(woodTex);

  const energyTex = createCanvasTex(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#2B2420';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#F5C518';
      for (let y = 0; y < s; y += 64) {
        ctx.beginPath();
        ctx.moveTo(24, y + 48);
        ctx.lineTo(s / 2, y + 12);
        ctx.lineTo(s - 24, y + 48);
        ctx.lineTo(s - 24, y + 60);
        ctx.lineTo(s / 2, y + 26);
        ctx.lineTo(24, y + 60);
        ctx.closePath();
        ctx.fill();
      }
    },
    maxAnisotropy
  );
  textures.push(energyTex);

  const blendMat = createAnimeToonMaterial({
    color: 0xffffff,
    gradientMap,
    rimColor: 0xffe4b5,
    rimStrength: 0.18,
  });
  blendMat.vertexColors = true;

  const materials: Record<TileMaterialSlot, THREE.MeshToonNodeMaterial> = {
    grass: createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap,
      map: grassTex,
      rimColor: 0xd9f2b4,
      rimStrength: 0.2,
    }),
    dirt: createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap,
      map: dirtTex,
      rimColor: 0xffd7b0,
      rimStrength: 0.16,
    }),
    rock: createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap,
      map: rockTex,
      rimColor: 0xffe4c4,
      rimStrength: 0.18,
    }),
    cliff: createAnimeToonMaterial({
      color: 0x7a6c5d,
      gradientMap,
      map: rockTex,
      rimColor: 0xf0d9bc,
      rimStrength: 0.22,
    }),
    road: createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap,
      map: roadTex,
      rimColor: 0xffe6b3,
      rimStrength: 0.2,
    }),
    road_curb: createAnimeToonMaterial({
      color: 0xc84b31,
      gradientMap,
      rimColor: 0xffd3b6,
      rimStrength: 0.24,
    }),
    water: createAnimeToonMaterial({
      color: 0x3b9b8e,
      gradientMap,
      rimColor: 0xbef6ee,
      rimStrength: 0.34,
      transparent: true,
      opacity: 0.86,
    }),
    bridge_wood: createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap,
      map: woodTex,
      rimColor: 0xffe1ba,
      rimStrength: 0.2,
    }),
    energy: createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap,
      map: energyTex,
      rimColor: 0xfff3b0,
      rimStrength: 0.4,
      emissive: 0xf5c518,
      emissiveIntensity: 0.32,
    }),
    blend_terrain: blendMat,
  };

  return {
    materials,
    slotOrder: SLOT_ORDER,
    getSlotMaterial: (slot) => materials[slot],
    getMaterialsForSlots: (slots) => slots.map((s) => materials[s]),
    dispose: () => {
      for (const slot of SLOT_ORDER) {
        materials[slot].dispose();
      }
      for (const tex of textures) {
        tex.dispose();
      }
    },
  };
}
