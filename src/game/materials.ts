import * as THREE from 'three/webgpu';
import {
  color as tslColor,
  float,
  normalWorld,
  positionWorld,
  cameraPosition,
  step,
  Fn,
} from 'three/tsl';

export interface ProceduralTextureSet {
  floorGridTex: THREE.CanvasTexture;
  clayBumpTex: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  climbStripeTex: THREE.CanvasTexture;
  toonGradientTex: THREE.DataTexture;
  samakakaTrimTex: THREE.CanvasTexture;
  crawlerShellTex: THREE.CanvasTexture;
  crawlerHeadTex: THREE.CanvasTexture;
  hazardStripeTex: THREE.CanvasTexture;
  spikeStoneTex: THREE.CanvasTexture;
  spikeRoughTex: THREE.CanvasTexture;
  spikeBumpTex: THREE.CanvasTexture;
  glintStarTex: THREE.CanvasTexture;
  spikeEnvEquirect: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Creates a crisp 3-band Anime / Cel-Shading gradient ramp (NearestFilter)
 * for MeshToonNodeMaterial.
 */
function createAnimeToonGradient(): THREE.DataTexture {
  const data = new Uint8Array([
    105, 105, 105, 255, // Deep warm shadow band
    190, 190, 190, 255, // Mid cel-tone band
    255, 255, 255, 255, // Lit highlight band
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

/**
 * Helper to build a WebGPU/TSL Anime Toon Material with subtle Fresnel rim lighting
 * for crisp cel-shaded silhouettes.
 */
export function createAnimeToonMaterial(opts: {
  color: number;
  gradientMap: THREE.DataTexture;
  map?: THREE.Texture;
  rimColor?: number;
  rimStrength?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
}): THREE.MeshToonNodeMaterial {
  const mat = new THREE.MeshToonNodeMaterial({
    color: opts.color,
    gradientMap: opts.gradientMap,
    map: opts.map ?? null,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    side: opts.side ?? THREE.FrontSide,
  });

  const rimHex = opts.rimColor ?? 0xffe4b5;
  const rimAmt = opts.rimStrength ?? 0.24;
  const baseEmissive = opts.emissive ?? 0x000000;
  const baseEmissiveStrength = opts.emissiveIntensity ?? 0.0;

  // TSL Anime Fresnel Rim + optional base emissive
  mat.emissiveNode = Fn(() => {
    const viewDir = cameraPosition.sub(positionWorld).normalize();
    const nDotV = normalWorld.dot(viewDir).saturate();
    // Clamp base away from 0 to avoid undefined pow(0.0, y) / NaN on mobile GLSL ES 3.00 GPUs
    const fresnel = float(1.0).sub(nDotV).max(1e-4).pow(3.2);
    const rim = step(0.32, fresnel).mul(rimAmt);
    const rimContrib = tslColor(rimHex).mul(rim);
    const baseContrib = tslColor(baseEmissive).mul(baseEmissiveStrength);
    return rimContrib.add(baseContrib);
  })();

  return mat;
}

/**
 * Inverted-hull dark ink outline mesh helper for authentic anime/cel style.
 */
export function addAnimeOutline(
  mesh: THREE.Mesh,
  thickness = 1.055,
  inkColor = 0x221b17
): THREE.Mesh {
  const outlineMat = new THREE.MeshBasicNodeMaterial({
    color: inkColor,
    side: THREE.BackSide,
  });
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return outline;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const toonGradientTex = createAnimeToonGradient();

  // 1. 1 km² Sunlit Angolan Sandstone & Terracotta Courtyard Tile (10m x 10m repeating tile)
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = 512;
  floorCanvas.height = 512;
  const fCtx = floorCanvas.getContext('2d')!;
  fCtx.fillStyle = '#EEDEC5';
  fCtx.fillRect(0, 0, 512, 512);

  // Subtle sun-baked clay grain
  for (let i = 0; i < 1600; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 512;
    fCtx.fillStyle = i % 2 === 0 ? 'rgba(182, 114, 72, 0.11)' : 'rgba(255, 249, 238, 0.22)';
    fCtx.fillRect(x, y, 3, 2);
  }

  // 1m sub-grid lines
  fCtx.strokeStyle = 'rgba(138, 96, 66, 0.18)';
  fCtx.lineWidth = 1.5;
  const step = 512 / 10;
  for (let i = 1; i < 10; i++) {
    const p = Math.round(i * step) + 0.5;
    fCtx.beginPath();
    fCtx.moveTo(p, 0);
    fCtx.lineTo(p, 512);
    fCtx.stroke();
    fCtx.beginPath();
    fCtx.moveTo(0, p);
    fCtx.lineTo(512, p);
    fCtx.stroke();
  }

  // 10m major Samakaka-inspired geometric corner diamond motifs + warm ochre border
  fCtx.strokeStyle = 'rgba(166, 78, 46, 0.38)';
  fCtx.lineWidth = 5;
  fCtx.strokeRect(0, 0, 512, 512);

  // Small geometric diamond at center of each 10m tile
  fCtx.strokeStyle = 'rgba(198, 128, 42, 0.34)';
  fCtx.lineWidth = 3;
  fCtx.beginPath();
  fCtx.moveTo(256, 224);
  fCtx.lineTo(288, 256);
  fCtx.lineTo(256, 288);
  fCtx.lineTo(224, 256);
  fCtx.closePath();
  fCtx.stroke();

  const floorGridTex = new THREE.CanvasTexture(floorCanvas);
  floorGridTex.colorSpace = THREE.SRGBColorSpace;
  floorGridTex.wrapS = THREE.RepeatWrapping;
  floorGridTex.wrapT = THREE.RepeatWrapping;
  floorGridTex.repeat.set(100, 100); // 100 x 10m = 1000m (1 km²)
  floorGridTex.anisotropy = maxAnisotropy;

  // 2. Tactile Clay Surface Texture
  const clayCanvas = document.createElement('canvas');
  clayCanvas.width = 256;
  clayCanvas.height = 256;
  const cCtx = clayCanvas.getContext('2d')!;
  cCtx.fillStyle = '#808080';
  cCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const wave = Math.sin(y * 0.18) * 14 + 128;
    cCtx.fillStyle = `rgb(${wave},${wave},${wave})`;
    cCtx.fillRect(0, y, 256, 2);
  }
  const clayBumpTex = new THREE.CanvasTexture(clayCanvas);
  clayBumpTex.wrapS = THREE.RepeatWrapping;
  clayBumpTex.wrapT = THREE.RepeatWrapping;

  // 3. Soft Ground Contact Shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(64, 64, 10, 64, 64, 60);
  grad.addColorStop(0, 'rgba(38, 24, 16, 0.56)');
  grad.addColorStop(0.55, 'rgba(38, 24, 16, 0.24)');
  grad.addColorStop(1, 'rgba(38, 24, 16, 0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowTex = new THREE.CanvasTexture(shadowCanvas);

  // 4. Angolan Samakaka Wall-Climb Chevron Texture (Teal, Terracotta & Ivory)
  const climbCanvas = document.createElement('canvas');
  climbCanvas.width = 256;
  climbCanvas.height = 256;
  const clCtx = climbCanvas.getContext('2d')!;
  clCtx.fillStyle = '#2F7A6D';
  clCtx.fillRect(0, 0, 256, 256);

  // Crisp Samakaka triangle & chevron bands
  for (let y = -32; y < 288; y += 64) {
    clCtx.strokeStyle = '#F3E7D3';
    clCtx.lineWidth = 10;
    clCtx.beginPath();
    clCtx.moveTo(0, y + 32);
    clCtx.lineTo(128, y);
    clCtx.lineTo(256, y + 32);
    clCtx.stroke();

    clCtx.strokeStyle = '#D98A2B';
    clCtx.lineWidth = 6;
    clCtx.beginPath();
    clCtx.moveTo(0, y + 48);
    clCtx.lineTo(128, y + 16);
    clCtx.lineTo(256, y + 48);
    clCtx.stroke();

    // Small diamond accent
    clCtx.fillStyle = '#C84B31';
    clCtx.beginPath();
    clCtx.moveTo(128, y + 26);
    clCtx.lineTo(142, y + 40);
    clCtx.lineTo(128, y + 54);
    clCtx.lineTo(114, y + 40);
    clCtx.closePath();
    clCtx.fill();
  }
  const climbStripeTex = new THREE.CanvasTexture(climbCanvas);
  climbStripeTex.colorSpace = THREE.SRGBColorSpace;
  climbStripeTex.wrapS = THREE.RepeatWrapping;
  climbStripeTex.wrapT = THREE.RepeatWrapping;
  climbStripeTex.repeat.set(1, 2);
  climbStripeTex.anisotropy = maxAnisotropy;

  // 5. Samakaka Architectural Border Trim Texture (Black/Terracotta/Ochre/Ivory)
  const trimCanvas = document.createElement('canvas');
  trimCanvas.width = 256;
  trimCanvas.height = 128;
  const tCtx = trimCanvas.getContext('2d')!;
  tCtx.fillStyle = '#241E1A';
  tCtx.fillRect(0, 0, 256, 128);
  tCtx.fillStyle = '#C84B31';
  tCtx.fillRect(0, 16, 256, 22);
  tCtx.fillStyle = '#E5A93C';
  tCtx.fillRect(0, 90, 256, 22);
  // Repeating ivory triangles
  tCtx.fillStyle = '#F5EBDC';
  for (let x = 0; x < 256; x += 32) {
    tCtx.beginPath();
    tCtx.moveTo(x, 84);
    tCtx.lineTo(x + 16, 44);
    tCtx.lineTo(x + 32, 84);
    tCtx.closePath();
    tCtx.fill();
  }
  const samakakaTrimTex = new THREE.CanvasTexture(trimCanvas);
  samakakaTrimTex.colorSpace = THREE.SRGBColorSpace;
  samakakaTrimTex.wrapS = THREE.RepeatWrapping;
  samakakaTrimTex.wrapT = THREE.ClampToEdgeWrapping;
  samakakaTrimTex.repeat.set(2, 1);
  samakakaTrimTex.anisotropy = maxAnisotropy;

  // 6. Inimigo Espinhos (Spiky Caterpillar) — Dorsal Carapace & Ventral Belly Texture
  // UV: y=0 is top pole (+Y), y=245..295 is geometric Samakaka rim, y=295..512 is ribbed ochre belly
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 512;
  shCanvas.height = 512;
  const shCtx = shCanvas.getContext('2d')!;

  const shGrad = shCtx.createLinearGradient(0, 0, 0, 260);
  shGrad.addColorStop(0, '#9E5A3E');
  shGrad.addColorStop(0.55, '#824630');
  shGrad.addColorStop(1, '#683524');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 512, 260);

  // Subtle metallic bronze armor speckles
  for (let i = 0; i < 420; i++) {
    const px = (i * 97) % 512;
    const py = (i * 53) % 240;
    shCtx.fillStyle = i % 2 === 0 ? 'rgba(240, 194, 130, 0.1)' : 'rgba(42, 22, 14, 0.14)';
    shCtx.fillRect(px, py, 3, 2);
  }

  // Turquoise-teal Afro-geometric tribal motifs along the upper shell band (y=170..242)
  for (let x = 0; x < 512; x += 32) {
    shCtx.strokeStyle = '#3FC5BA';
    shCtx.lineWidth = 4.5;
    shCtx.lineCap = 'round';
    shCtx.beginPath();
    shCtx.moveTo(x + 6, 232);
    shCtx.lineTo(x + 16, 186);
    shCtx.lineTo(x + 26, 232);
    shCtx.stroke();

    shCtx.fillStyle = '#EAB85E';
    shCtx.beginPath();
    shCtx.arc(x + 16, 174, 3.5, 0, Math.PI * 2);
    shCtx.fill();

    // Inner diagonal turquoise slashes
    shCtx.strokeStyle = '#35ADA4';
    shCtx.lineWidth = 3;
    shCtx.beginPath();
    shCtx.moveTo(x + 2, 198);
    shCtx.lineTo(x + 9, 212);
    shCtx.moveTo(x + 30, 198);
    shCtx.lineTo(x + 23, 212);
    shCtx.stroke();
  }

  // Central dorsal turquoise ridge stripes (u=0.25 -> x=128 front, u=0.75 -> x=384 back)
  for (const cx of [128, 384]) {
    shCtx.fillStyle = '#251610';
    shCtx.fillRect(cx - 12, 0, 24, 248);
    shCtx.fillStyle = '#40C9BE';
    shCtx.fillRect(cx - 7, 0, 14, 244);
    shCtx.fillStyle = '#EAB85E';
    for (let y = 18; y < 230; y += 34) {
      shCtx.fillRect(cx - 11, y, 4, 8);
      shCtx.fillRect(cx + 7, y, 4, 8);
    }
  }

  // Samakaka ochre-gold diamond & triangle lower carapace rim (y=244..294)
  shCtx.fillStyle = '#532A1C';
  shCtx.fillRect(0, 244, 512, 52);
  shCtx.fillStyle = '#24150F';
  shCtx.fillRect(0, 242, 512, 5);
  shCtx.fillRect(0, 292, 512, 6);

  for (let x = 0; x < 512; x += 32) {
    shCtx.fillStyle = '#E8B55B';
    shCtx.beginPath();
    shCtx.moveTo(x, 290);
    shCtx.lineTo(x + 16, 250);
    shCtx.lineTo(x + 32, 290);
    shCtx.closePath();
    shCtx.fill();

    shCtx.fillStyle = '#2D1912';
    shCtx.beginPath();
    shCtx.moveTo(x + 8, 288);
    shCtx.lineTo(x + 16, 268);
    shCtx.lineTo(x + 24, 288);
    shCtx.closePath();
    shCtx.fill();
  }

  // Warm sandy ochre-tan ribbed underbelly (y=298..512)
  const belGrad = shCtx.createLinearGradient(0, 298, 0, 512);
  belGrad.addColorStop(0, '#C79B62');
  belGrad.addColorStop(0.5, '#B5884F');
  belGrad.addColorStop(1, '#8D6438');
  shCtx.fillStyle = belGrad;
  shCtx.fillRect(0, 298, 512, 214);

  shCtx.strokeStyle = 'rgba(72, 46, 26, 0.55)';
  shCtx.lineWidth = 4;
  for (let x = 16; x < 512; x += 32) {
    shCtx.beginPath();
    shCtx.moveTo(x, 300);
    shCtx.lineTo(x, 510);
    shCtx.stroke();
  }

  const crawlerShellTex = new THREE.CanvasTexture(shCanvas);
  crawlerShellTex.colorSpace = THREE.SRGBColorSpace;
  crawlerShellTex.wrapS = THREE.RepeatWrapping;
  crawlerShellTex.wrapT = THREE.ClampToEdgeWrapping;
  crawlerShellTex.anisotropy = maxAnisotropy;

  // 7. Inimigo Espinhos — Sculpted Head Dome Texture (+Z center is x=128)
  const hdCanvas = document.createElement('canvas');
  hdCanvas.width = 512;
  hdCanvas.height = 512;
  const hdCtx = hdCanvas.getContext('2d')!;

  const hdGrad = hdCtx.createLinearGradient(0, 0, 0, 512);
  hdGrad.addColorStop(0, '#A15D40');
  hdGrad.addColorStop(0.5, '#7F442F');
  hdGrad.addColorStop(0.8, '#5B2F21');
  hdGrad.addColorStop(1, '#3D2118');
  hdCtx.fillStyle = hdGrad;
  hdCtx.fillRect(0, 0, 512, 512);

  // Subtle bronze brow & temple decorative ochre geometry behind the eyes
  for (const side of [-1, 1]) {
    const tx = 128 + side * 78;
    hdCtx.strokeStyle = '#E2AF57';
    hdCtx.lineWidth = 4.5;
    hdCtx.beginPath();
    hdCtx.arc(tx, 175, 22, 0.2, Math.PI * 1.15);
    hdCtx.stroke();
    hdCtx.fillStyle = '#3FC5BA';
    hdCtx.beginPath();
    hdCtx.arc(tx + side * 12, 156, 4.5, 0, Math.PI * 2);
    hdCtx.fill();
  }

  // Central crown stripe (x=128, y=0..185) + ochre ladder ticks
  hdCtx.fillStyle = '#24150F';
  hdCtx.fillRect(114, 0, 28, 195);
  hdCtx.fillStyle = '#40C9BE';
  hdCtx.fillRect(120, 0, 16, 190);
  hdCtx.fillStyle = '#EAB85E';
  for (let y = 20; y < 175; y += 26) {
    hdCtx.fillRect(115, y, 5, 7);
    hdCtx.fillRect(136, y, 5, 7);
  }

  // Forehead Turquoise & Gold V-Chevron Crest centered at x=128 (+Z front!)
  hdCtx.fillStyle = '#24150F';
  hdCtx.beginPath();
  hdCtx.moveTo(64, 158);
  hdCtx.lineTo(128, 224);
  hdCtx.lineTo(192, 158);
  hdCtx.lineTo(174, 134);
  hdCtx.lineTo(128, 182);
  hdCtx.lineTo(82, 134);
  hdCtx.closePath();
  hdCtx.fill();

  hdCtx.fillStyle = '#40C9BE';
  hdCtx.beginPath();
  hdCtx.moveTo(72, 158);
  hdCtx.lineTo(128, 214);
  hdCtx.lineTo(184, 158);
  hdCtx.lineTo(172, 142);
  hdCtx.lineTo(128, 188);
  hdCtx.lineTo(84, 142);
  hdCtx.closePath();
  hdCtx.fill();

  hdCtx.strokeStyle = '#E8B55B';
  hdCtx.lineWidth = 4;
  hdCtx.beginPath();
  hdCtx.moveTo(72, 158);
  hdCtx.lineTo(128, 214);
  hdCtx.lineTo(184, 158);
  hdCtx.stroke();

  // Tiny gold dots along forehead V-chevron
  hdCtx.fillStyle = '#FCE18D';
  for (const [dx, dy] of [
    [0, 198],
    [-22, 178],
    [22, 178],
    [-40, 162],
    [40, 162],
  ]) {
    hdCtx.beginPath();
    hdCtx.arc(128 + dx, dy, 3.2, 0, Math.PI * 2);
    hdCtx.fill();
  }

  // Rear head rim band
  hdCtx.fillStyle = '#24150F';
  hdCtx.fillRect(0, 340, 512, 8);

  const crawlerHeadTex = new THREE.CanvasTexture(hdCanvas);
  crawlerHeadTex.colorSpace = THREE.SRGBColorSpace;
  crawlerHeadTex.wrapS = THREE.RepeatWrapping;
  crawlerHeadTex.wrapT = THREE.ClampToEdgeWrapping;
  crawlerHeadTex.anisotropy = maxAnisotropy;

  // 8. Hazard stripes (yellow/black warning) — spike platform sides
  const hazCanvas = document.createElement('canvas');
  hazCanvas.width = 512;
  hazCanvas.height = 512;
  const hCtx = hazCanvas.getContext('2d')!;
  hCtx.fillStyle = '#17130E';
  hCtx.fillRect(0, 0, 512, 512);
  hCtx.save();
  hCtx.translate(256, 256);
  hCtx.rotate(Math.PI / 4);
  hCtx.fillStyle = '#F5C518';
  for (let x = -512; x < 512; x += 128) {
    hCtx.fillRect(x, -512, 64, 1024);
  }
  hCtx.restore();
  for (let i = 0; i < 900; i++) {
    const x = (i * 97) % 512;
    const y = (i * 61) % 512;
    hCtx.fillStyle = i % 3 === 0 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.10)';
    hCtx.fillRect(x, y, 3, 2);
  }
  const hazardStripeTex = new THREE.CanvasTexture(hazCanvas);
  hazardStripeTex.colorSpace = THREE.SRGBColorSpace;
  hazardStripeTex.wrapS = THREE.RepeatWrapping;
  hazardStripeTex.wrapT = THREE.RepeatWrapping;
  hazardStripeTex.anisotropy = maxAnisotropy;

  // 9. Warm light-grey speckled stone — spike platform top cap
  const stCanvas = document.createElement('canvas');
  stCanvas.width = 512;
  stCanvas.height = 512;
  const stCtx = stCanvas.getContext('2d')!;
  stCtx.fillStyle = '#C9C0B2';
  stCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const x = (i * 131) % 512;
    const y = (i * 79) % 512;
    stCtx.fillStyle = i % 2 === 0 ? 'rgba(146,137,124,0.35)' : 'rgba(238,232,220,0.35)';
    stCtx.fillRect(x, y, 3, 3);
  }
  stCtx.strokeStyle = 'rgba(110,101,90,0.4)';
  stCtx.lineWidth = 2;
  for (let c = 0; c < 5; c++) {
    stCtx.beginPath();
    let cx = (c * 173) % 512;
    let cy = (c * 211) % 512;
    stCtx.moveTo(cx, cy);
    for (let k = 0; k < 6; k++) {
      cx += ((c * 37 + k * 53) % 90) - 45;
      cy += ((c * 61 + k * 29) % 90) - 45;
      stCtx.lineTo(cx, cy);
    }
    stCtx.stroke();
  }
  const sGrad = stCtx.createRadialGradient(256, 256, 160, 256, 256, 362);
  sGrad.addColorStop(0, 'rgba(84,76,66,0)');
  sGrad.addColorStop(1, 'rgba(84,76,66,0.4)');
  stCtx.fillStyle = sGrad;
  stCtx.fillRect(0, 0, 512, 512);
  const spikeStoneTex = new THREE.CanvasTexture(stCanvas);
  spikeStoneTex.colorSpace = THREE.SRGBColorSpace;
  spikeStoneTex.anisotropy = maxAnisotropy;

  // 10. Polished-forged streaks with HIGH contrast (roughness map — LINEAR)
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 128;
  rCanvas.height = 128;
  const rCtx = rCanvas.getContext('2d')!;
  rCtx.fillStyle = 'rgb(96,96,96)';
  rCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 300; i++) {
    const x = (i * 41) % 128;
    const g = i % 3 === 0 ? 30 + ((i * 53) % 50) : 140 + ((i * 97) % 90);
    rCtx.fillStyle = `rgba(${g},${g},${g},0.55)`;
    rCtx.fillRect(x, 0, 1 + (i % 2), 128);
  }
  const spikeRoughTex = new THREE.CanvasTexture(rCanvas);
  spikeRoughTex.wrapS = THREE.RepeatWrapping;
  spikeRoughTex.wrapT = THREE.RepeatWrapping;

  // 10b. Hammered-forge micro dents + scratches (bump map — LINEAR)
  const bmCanvas = document.createElement('canvas');
  bmCanvas.width = 256;
  bmCanvas.height = 256;
  const bmCtx = bmCanvas.getContext('2d')!;
  bmCtx.fillStyle = 'rgb(128,128,128)';
  bmCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 320; i++) {
    const x = (i * 73) % 256;
    const y = (i * 149) % 256;
    const r = 3 + (i % 7);
    const dent = bmCtx.createRadialGradient(x, y, 0, x, y, r);
    dent.addColorStop(0, i % 2 === 0 ? 'rgba(96,96,96,0.55)' : 'rgba(168,168,168,0.55)');
    dent.addColorStop(1, 'rgba(128,128,128,0)');
    bmCtx.fillStyle = dent;
    bmCtx.beginPath();
    bmCtx.arc(x, y, r, 0, Math.PI * 2);
    bmCtx.fill();
  }
  bmCtx.strokeStyle = 'rgba(104,104,104,0.4)';
  bmCtx.lineWidth = 1;
  for (let i = 0; i < 60; i++) {
    const x = (i * 37) % 256;
    bmCtx.beginPath();
    bmCtx.moveTo(x, (i * 61) % 128);
    bmCtx.lineTo(x + 2, ((i * 61) % 128) + 60 + (i % 50));
    bmCtx.stroke();
  }
  const spikeBumpTex = new THREE.CanvasTexture(bmCanvas);
  spikeBumpTex.wrapS = THREE.RepeatWrapping;
  spikeBumpTex.wrapT = THREE.RepeatWrapping;

  // 11. Anime 4-point star glint (additive billboard on spike tips)
  const glCanvas = document.createElement('canvas');
  glCanvas.width = 128;
  glCanvas.height = 128;
  const gCtx = glCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 128, 128);
  const arm = (len: number, wide: number) => {
    const grad = gCtx.createLinearGradient(64, 64, 64, 64 - len);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    gCtx.fillStyle = grad;
    gCtx.beginPath();
    gCtx.moveTo(64 - wide, 64);
    gCtx.lineTo(64, 64 - len);
    gCtx.lineTo(64 + wide, 64);
    gCtx.closePath();
    gCtx.fill();
  };
  for (let r = 0; r < 4; r++) {
    gCtx.save();
    gCtx.translate(64, 64);
    gCtx.rotate((r * Math.PI) / 2);
    gCtx.translate(-64, -64);
    arm(60, 7);
    gCtx.restore();
  }
  const glow = gCtx.createRadialGradient(64, 64, 2, 64, 64, 30);
  glow.addColorStop(0, 'rgba(255,255,255,0.95)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  gCtx.fillStyle = glow;
  gCtx.beginPath();
  gCtx.arc(64, 64, 30, 0, Math.PI * 2);
  gCtx.fill();
  const glintStarTex = new THREE.CanvasTexture(glCanvas);
  glintStarTex.colorSpace = THREE.SRGBColorSpace;

  // 12. High-contrast studio environment for chrome (PMREM'd by the engine).
  // Chrome only reads as metal when reflections have CONTRAST: bright zenith,
  // hard horizon, dark umber ground, hot sun and vertical softbox streaks.
  const envCanvas = document.createElement('canvas');
  envCanvas.width = 512;
  envCanvas.height = 256;
  const eCtx = envCanvas.getContext('2d')!;
  const skyGrad = eCtx.createLinearGradient(0, 0, 0, 256);
  skyGrad.addColorStop(0, '#FFFFFF');
  skyGrad.addColorStop(0.38, '#FFEFD6');
  skyGrad.addColorStop(0.49, '#F2DCB8');
  skyGrad.addColorStop(0.5, '#8A7050');
  skyGrad.addColorStop(0.72, '#5C4630');
  skyGrad.addColorStop(1, '#3A2C1E');
  eCtx.fillStyle = skyGrad;
  eCtx.fillRect(0, 0, 512, 256);
  for (const [sx, sw] of [
    [64, 46],
    [236, 60],
    [418, 40],
  ]) {
    const box = eCtx.createLinearGradient(sx, 0, sx + sw, 0);
    box.addColorStop(0, 'rgba(255,255,255,0)');
    box.addColorStop(0.5, 'rgba(255,255,255,0.98)');
    box.addColorStop(1, 'rgba(255,255,255,0)');
    eCtx.fillStyle = box;
    eCtx.fillRect(sx, 18, sw, 118);
  }
  const sunGrad = eCtx.createRadialGradient(150, 46, 3, 150, 46, 58);
    sunGrad.addColorStop(0, '#FFFFFF');
    sunGrad.addColorStop(0.3, '#FFF6DE');
    sunGrad.addColorStop(1, 'rgba(255,246,222,0)');
    eCtx.fillStyle = sunGrad;
    eCtx.fillRect(0, 0, 512, 256);
  const spikeEnvEquirect = new THREE.CanvasTexture(envCanvas);
  spikeEnvEquirect.colorSpace = THREE.SRGBColorSpace;
  spikeEnvEquirect.mapping = THREE.EquirectangularReflectionMapping;
  spikeEnvEquirect.anisotropy = maxAnisotropy;

  return {
    floorGridTex,
    clayBumpTex,
    contactShadowTex,
    climbStripeTex,
    toonGradientTex,
    samakakaTrimTex,
    crawlerShellTex,
    crawlerHeadTex,
    hazardStripeTex,
    spikeStoneTex,
    spikeRoughTex,
    spikeBumpTex,
    glintStarTex,
    spikeEnvEquirect,
    dispose: () => {
      floorGridTex.dispose();
      clayBumpTex.dispose();
      contactShadowTex.dispose();
      climbStripeTex.dispose();
      toonGradientTex.dispose();
      samakakaTrimTex.dispose();
      crawlerShellTex.dispose();
      crawlerHeadTex.dispose();
      hazardStripeTex.dispose();
      spikeStoneTex.dispose();
      spikeRoughTex.dispose();
      spikeBumpTex.dispose();
      glintStarTex.dispose();
      spikeEnvEquirect.dispose();
    },
  };
}
