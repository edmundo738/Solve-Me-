import * as THREE from 'three/webgpu';
import type { EnemyKind, ShapeForm } from './types';
import { SHAPE_SPECS } from './types';
import { AnimeFacePainter } from './faceRenderer';
import type { FacialRenderState } from './facialController';
import {
  addAnimeOutline,
  createAnimeToonMaterial,
  type ProceduralTextureSet,
} from './materials';

export interface ClayPlayerRig {
  root: THREE.Group;
  bodyHolder: THREE.Group;
  sphereRollPivot: THREE.Group;
  forms: Record<ShapeForm, THREE.Group>;
  faceGroup: THREE.Group;
  sphereFacePatch: THREE.Mesh;
  flatFacePatch: THREE.Mesh;
  glideRing: THREE.Mesh;
  updateExpression: (state: FacialRenderState) => void;
  setActiveForm: (form: ShapeForm, morphProgress: number) => void;
  dispose: () => void;
}

function makeToonClay(
  color: number,
  textures: ProceduralTextureSet,
  rimColor = 0xffe4b5,
  rimStrength = 0.28
): THREE.MeshToonNodeMaterial {
  return createAnimeToonMaterial({
    color,
    gradientMap: textures.toonGradientTex,
    rimColor,
    rimStrength,
  });
}

function createRoundedSquareShape(size: number, radius: number): THREE.Shape {
  const s = new THREE.Shape();
  const h = size / 2;
  const r = Math.min(radius, h * 0.45);
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r);
  s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r);
  s.quadraticCurveTo(-h, -h, -h + r, -h);
  return s;
}

function createTriangleShape(width: number, height: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, height * 0.58);
  s.lineTo(-width * 0.52, -height * 0.42);
  s.lineTo(width * 0.52, -height * 0.42);
  s.closePath();
  return s;
}

function createStarShape(outerR: number, innerR: number, points = 5): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

export function createClayPlayerRig(textures: ProceduralTextureSet): ClayPlayerRig {
  const root = new THREE.Group();
  const bodyHolder = new THREE.Group();
  root.add(bodyHolder);

  // 1. SPHERE FORM (Terracotta-Coral clay sphere + woven ochre belt + clay crest)
  // sphereRollPivot sits at the geometric CENTER of the ball (y = 0.70) so rolling rotates around the center, not the floor!
  const sphereGroup = new THREE.Group();
  const sphereRollPivot = new THREE.Group();
  sphereRollPivot.position.set(0, 0.7, 0);
  sphereGroup.add(sphereRollPivot);

  const sphereMat = makeToonClay(SHAPE_SPECS.sphere.colorNum, textures, 0xffd7b8, 0.3);
  const sphereBeltMat = makeToonClay(0xf3c27a, textures, 0xfff1cc, 0.2);
  const sphereCore = new THREE.Mesh(new THREE.SphereGeometry(0.68, 28, 22), sphereMat);
  sphereCore.castShadow = true;
  sphereCore.receiveShadow = true;
  addAnimeOutline(sphereCore, 1.055, 0x261a14);

  const sphereBelt = new THREE.Mesh(new THREE.TorusGeometry(0.535, 0.042, 10, 28), sphereBeltMat);
  sphereBelt.rotation.x = Math.PI / 2;
  sphereBelt.position.y = 0.42;
  addAnimeOutline(sphereBelt, 1.075, 0x261a14);

  const sphereCrest = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), sphereBeltMat);
  sphereCrest.scale.set(1.2, 0.65, 1.2);
  sphereCrest.position.y = 0.66;
  addAnimeOutline(sphereCrest, 1.11, 0x261a14);
  sphereRollPivot.add(sphereCore, sphereBelt, sphereCrest);

  // 2. CUBE FORM (Sun-Ochre beveled clay block + bronze-terracotta trim + base rim)
  const cubeGroup = new THREE.Group();
  const cubeMat = makeToonClay(SHAPE_SPECS.cube.colorNum, textures, 0xfff0b8, 0.28);
  const cubeTrimMat = makeToonClay(0xa8482c, textures, 0xffcda8, 0.22);
  const cubeGeo = new THREE.ExtrudeGeometry(createRoundedSquareShape(1.16, 0.14), {
    depth: 1.0,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.14,
    bevelSegments: 3,
  });
  cubeGeo.center();
  const cubeBody = new THREE.Mesh(cubeGeo, cubeMat);
  cubeBody.position.y = 0.72;
  cubeBody.castShadow = true;
  cubeBody.receiveShadow = true;
  addAnimeOutline(cubeBody, 1.055, 0x261a14);

  const cubeCap = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.92), cubeTrimMat);
  cubeCap.position.y = 1.42;
  cubeCap.castShadow = true;
  addAnimeOutline(cubeCap, 1.06, 0x261a14);

  const cubeBaseRim = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.14, 1.18), cubeTrimMat);
  cubeBaseRim.position.y = 0.1;
  addAnimeOutline(cubeBaseRim, 1.05, 0x261a14);
  cubeGroup.add(cubeBody, cubeCap, cubeBaseRim);

  // 3. TRIANGLE FORM (Savanna-Teal beveled prism + ivory/gold climbing fin + skids)
  const triGroup = new THREE.Group();
  const triMat = makeToonClay(SHAPE_SPECS.triangle.colorNum, textures, 0xc7f5e8, 0.28);
  const triTrimMat = makeToonClay(0xf0c96d, textures, 0xfff3cc, 0.22);
  const triGeo = new THREE.ExtrudeGeometry(createTriangleShape(1.56, 1.50), {
    depth: 0.92,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.11,
    bevelSegments: 3,
  });
  triGeo.center();
  const triBody = new THREE.Mesh(triGeo, triMat);
  triBody.position.y = 0.78;
  triBody.castShadow = true;
  triBody.receiveShadow = true;
  addAnimeOutline(triBody, 1.045, 0x1a2421);

  const triFin = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.5, 4), triTrimMat);
  triFin.position.set(0, 1.5, -0.1);
  triFin.rotation.y = Math.PI / 4;
  addAnimeOutline(triFin, 1.08, 0x1a2421);

  const triGripL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.96), triTrimMat);
  triGripL.position.set(-0.56, 0.16, 0);
  addAnimeOutline(triGripL, 1.06, 0x1a2421);
  const triGripR = triGripL.clone();
  triGripR.position.x = 0.56;
  triGroup.add(triBody, triFin, triGripL, triGripR);

  // 4. STAR FORM (Royal Indigo 5-point cel-shaded star + golden solar crest + glide ring)
  const starGroup = new THREE.Group();
  const starMat = makeToonClay(SHAPE_SPECS.star.colorNum, textures, 0xb8ccff, 0.34);
  const starAccentMat = createAnimeToonMaterial({
    color: 0xf4c542,
    gradientMap: textures.toonGradientTex,
    rimColor: 0xfff8d6,
    rimStrength: 0.3,
    emissive: 0xd99b26,
    emissiveIntensity: 0.25,
  });
  const starGeo = new THREE.ExtrudeGeometry(createStarShape(0.84, 0.44, 5), {
    depth: 0.52,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.09,
    bevelSegments: 2,
  });
  starGeo.center();
  const starBody = new THREE.Mesh(starGeo, starMat);
  starBody.position.y = 0.84;
  starBody.castShadow = true;
  starBody.receiveShadow = true;
  addAnimeOutline(starBody, 1.05, 0x191d2e);

  const starCrest = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), starAccentMat);
  starCrest.position.set(0, 1.66, 0);
  addAnimeOutline(starCrest, 1.1, 0x191d2e);

  const glideRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.05, 8, 32),
    new THREE.MeshBasicNodeMaterial({
      color: 0xf4c542,
      transparent: true,
      opacity: 0.0,
    })
  );
  glideRing.rotation.x = Math.PI / 2;
  glideRing.position.y = 0.72;
  starGroup.add(starBody, starCrest);

  bodyHolder.add(sphereGroup, cubeGroup, triGroup, starGroup, glideRing);

  // ANIME EXPRESSIVE FACE RIG (Clean curved/flat vector AnimeFacePainter + floating sweat/anger FX)
  const facePainter = new AnimeFacePainter();
  const faceMat = new THREE.MeshBasicNodeMaterial({
    map: facePainter.texture,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  // Curved spherical face patch wrapped directly around sphereRollPivot (rotates seamlessly with the ball!)
  const sphereFacePatch = new THREE.Mesh(
    new THREE.SphereGeometry(0.698, 28, 18, Math.PI / 2 - 0.78, 1.56, Math.PI / 2 - 0.48, 0.96),
    faceMat
  );
  sphereFacePatch.renderOrder = 8;
  sphereRollPivot.add(sphereFacePatch);

  // Flat face patch for Cube, Triangle, and Star faces
  const flatFacePatch = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.725), faceMat);
  flatFacePatch.renderOrder = 8;
  bodyHolder.add(flatFacePatch);

  // Floating Anime FX Icons (Sweat Drop & Anger Vein Mark)
  const faceGroup = new THREE.Group();
  bodyHolder.add(faceGroup);

  const sparkleMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
  const fxGroup = new THREE.Group();
  faceGroup.add(fxGroup);

  const sweatDrop = new THREE.Group();
  sweatDrop.position.set(0.46, 0.36, 0.04);
  const dropMat = new THREE.MeshBasicNodeMaterial({ color: 0x5cc8ff });
  const dropBulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), dropMat);
  addAnimeOutline(dropBulb, 1.2, 0x1a2638);
  const dropTip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.11, 8), dropMat);
  dropTip.position.y = 0.07;
  const dropShine = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), sparkleMat);
  dropShine.position.set(-0.018, 0.01, 0.05);
  sweatDrop.add(dropBulb, dropTip, dropShine);
  sweatDrop.visible = false;

  const angerMark = new THREE.Group();
  angerMark.position.set(-0.42, 0.4, 0.06);
  const angerMat = new THREE.MeshBasicNodeMaterial({ color: 0xe63946 });
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(
      new THREE.TorusGeometry(0.052, 0.015, 6, 10, Math.PI * 0.65),
      angerMat
    );
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    seg.position.set(Math.cos(angle) * 0.072, Math.sin(angle) * 0.072, 0);
    seg.rotation.z = angle + Math.PI * 0.68;
    angerMark.add(seg);
  }
  angerMark.visible = false;

  fxGroup.add(sweatDrop, angerMark);

  const forms: Record<ShapeForm, THREE.Group> = {
    sphere: sphereGroup,
    cube: cubeGroup,
    triangle: triGroup,
    star: starGroup,
  };

  const formMats: Record<ShapeForm, { mat: THREE.MeshToonNodeMaterial; base: THREE.Color }> = {
    sphere: { mat: sphereMat, base: new THREE.Color(SHAPE_SPECS.sphere.colorNum) },
    cube: { mat: cubeMat, base: new THREE.Color(SHAPE_SPECS.cube.colorNum) },
    triangle: { mat: triMat, base: new THREE.Color(SHAPE_SPECS.triangle.colorNum) },
    star: { mat: starMat, base: new THREE.Color(SHAPE_SPECS.star.colorNum) },
  };
  const gloomTintColor = new THREE.Color(0x889cd9);
  const flushTintColor = new THREE.Color(0xf46049);
  const workingColor = new THREE.Color();
  let currentActiveForm: ShapeForm = 'sphere';

  const setActiveForm = (active: ShapeForm, morphScale: number) => {
    currentActiveForm = active;
    (Object.keys(forms) as ShapeForm[]).forEach((key) => {
      const grp = forms[key];
      const isMatch = key === active;
      grp.visible = isMatch;
      if (isMatch) {
        const s = 0.72 + morphScale * 0.28;
        grp.scale.set(s, 2 - s, s);
      }
    });

    if (active === 'sphere') {
      sphereFacePatch.visible = true;
      flatFacePatch.visible = false;
      if (faceGroup.parent !== sphereRollPivot) {
        sphereRollPivot.add(faceGroup);
      }
      faceGroup.position.set(0, 0.04, 0.56);
    } else {
      sphereFacePatch.visible = false;
      flatFacePatch.visible = true;
      if (faceGroup.parent !== bodyHolder) {
        bodyHolder.add(faceGroup);
      }

      if (active === 'cube') {
        flatFacePatch.position.set(0, 0.72, 0.686);
        flatFacePatch.scale.set(1.06, 1.06, 1);
        faceGroup.position.set(0, 0.78, 0.704);
      } else if (active === 'triangle') {
        flatFacePatch.position.set(0, 0.48, 0.614);
        flatFacePatch.scale.set(0.76, 0.76, 1);
        faceGroup.position.set(0, 0.58, 0.632);
      } else {
        flatFacePatch.position.set(0, 0.82, 0.398);
        flatFacePatch.scale.set(0.86, 0.86, 1);
        faceGroup.position.set(0, 0.88, 0.415);
      }
    }
  };

  const updateExpression = (state: FacialRenderState) => {
    facePainter.draw(state);

    // 1. Synchronize Head Bob / Recoil on bodyHolder
    bodyHolder.position.z = state.recoilZ;
    bodyHolder.rotation.x = state.headPitch;
    bodyHolder.rotation.z = state.headRoll;

    // 2. Smooth Clay Skin Color Tint (pale blue-indigo gloom in fear / crimson flush in effort & anger)
    const activeEntry = formMats[currentActiveForm];
    workingColor.copy(activeEntry.base);
    if (state.gloomLevel > 0.01) {
      workingColor.lerp(gloomTintColor, Math.min(0.32, state.gloomLevel * 0.32));
    }
    if (state.flushLevel > 0.01) {
      workingColor.lerp(flushTintColor, Math.min(0.28, state.flushLevel * 0.28));
    }
    activeEntry.mat.color.copy(workingColor);

    // 3. Anime 3D VFX Accents (Sweat Drop & Anger Vein Mark)
    const { mood, time } = state;
    sweatDrop.visible = mood === 'scared' || mood === 'effort' || mood === 'tired' || mood === 'relief';
    if (sweatDrop.visible) {
      if (mood === 'tired' || mood === 'relief') {
        sweatDrop.position.y = 0.34 - ((time * 0.25) % 0.14);
      } else if (mood === 'effort') {
        sweatDrop.position.y = 0.36 + Math.sin(time * 8) * 0.03;
      } else {
        sweatDrop.position.y = 0.34 - Math.sin(time * 5) * 0.04;
      }
    }

    angerMark.visible = mood === 'angry';
    if (angerMark.visible) {
      const pulse = 1 + Math.sin(time * 12) * 0.16;
      angerMark.scale.setScalar(pulse);
    }
  };

  setActiveForm('sphere', 1);

  return {
    root,
    bodyHolder,
    sphereRollPivot,
    forms,
    faceGroup,
    sphereFacePatch,
    flatFacePatch,
    glideRing,
    updateExpression,
    setActiveForm,
    dispose: () => facePainter.dispose(),
  };
}

export interface CrawlerLegRig {
  pivot: THREE.Group;
  side: -1 | 1;
  phaseOffset: number;
}

export interface CrawlerSegmentRig {
  group: THREE.Group;
  baseY: number;
  baseZ: number;
  phaseOffset: number;
}

export interface EnemyVisual {
  group: THREE.Group;
  eyeL: THREE.Mesh;
  eyeR: THREE.Mesh;
  body: THREE.Object3D;
  alertMark: THREE.Group;
  crawlerSegments?: CrawlerSegmentRig[];
  crawlerLegs?: CrawlerLegRig[];
}

export function createEnemyMesh(kind: EnemyKind, textures: ProceduralTextureSet): EnemyVisual {
  const group = new THREE.Group();

  // Anime alert "!" mark above head (visible during chase)
  const alertMark = new THREE.Group();
  const alertMat = createAnimeToonMaterial({
    color: 0xe63946,
    gradientMap: textures.toonGradientTex,
    rimColor: 0xffd2cc,
    rimStrength: 0.3,
  });
  const alertStem = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), alertMat);
  alertStem.position.y = 0.12;
  addAnimeOutline(alertStem, 1.12, 0x1c1410);
  const alertDot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.17, 0.17), alertMat);
  alertDot.position.y = -0.26;
  addAnimeOutline(alertDot, 1.14, 0x1c1410);
  alertMark.add(alertStem, alertDot);
  alertMark.position.y = 2.15;
  alertMark.visible = false;
  group.add(alertMark);

  if (kind === 'spiky_crawler') {
    // Inimigo Espinhos — Faithful 3D segmented armored caterpillar automaton with cyan crystal spikes,
    // Afro-geometric terracotta/turquoise/gold carapace, glowing golden almond eyes, twin ivory fangs & mechanical legs
    const shellMat = createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap: textures.toonGradientTex,
      map: textures.crawlerShellTex,
      rimColor: 0xffd7a8,
      rimStrength: 0.22,
    });
    const headMat = createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap: textures.toonGradientTex,
      map: textures.crawlerHeadTex,
      rimColor: 0xffd7a8,
      rimStrength: 0.24,
    });
    const jointDarkMat = createAnimeToonMaterial({
      color: 0x3b2821,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xc29264,
      rimStrength: 0.16,
    });
    const bronzePlateMat = createAnimeToonMaterial({
      color: 0x5c3728,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xe3b178,
      rimStrength: 0.18,
    });
    const metalLegMat = createAnimeToonMaterial({
      color: 0x453d44,
      gradientMap: textures.toonGradientTex,
      rimColor: 0x9fa8ba,
      rimStrength: 0.22,
    });
    const goldJointMat = createAnimeToonMaterial({
      color: 0xe09f3e,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xfff0b8,
      rimStrength: 0.28,
    });
    const eyeGlowMat = createAnimeToonMaterial({
      color: 0xffcf40,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xffffd6,
      rimStrength: 0.45,
      emissive: 0xffa600,
      emissiveIntensity: 0.65,
    });
    const eyeCoreMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff49c });
    const fangMat = createAnimeToonMaterial({
      color: 0xe8d5a7,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xfff8e6,
      rimStrength: 0.22,
    });
    const crystalMat = createAnimeToonMaterial({
      color: 0x56dcff,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xdcfbff,
      rimStrength: 0.5,
      emissive: 0x24b4e6,
      emissiveIntensity: 0.58,
    });
    const crystalCoreMat = new THREE.MeshBasicNodeMaterial({ color: 0xc7f9ff });

    const createCrystalSpike = (radius: number, height: number): THREE.Group => {
      const spikeGrp = new THREE.Group();
      const socket = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 1.15, radius * 1.32, radius * 0.45, 10),
        jointDarkMat
      );
      socket.position.y = radius * 0.15;
      addAnimeOutline(socket, 1.08, 0x1a120e);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 6), crystalMat);
      cone.position.y = height * 0.5 + radius * 0.12;
      cone.castShadow = true;
      addAnimeOutline(cone, 1.09, 0x143342);

      const innerCore = new THREE.Mesh(
        new THREE.ConeGeometry(radius * 0.42, height * 0.62, 5),
        crystalCoreMat
      );
      innerCore.position.y = height * 0.38 + radius * 0.12;

      spikeGrp.add(socket, cone, innerCore);
      return spikeGrp;
    };

    const createMechanicalLeg = (side: -1 | 1, scale: number): THREE.Group => {
      const legPivot = new THREE.Group();

      // Shoulder collar
      const shoulder = new THREE.Mesh(
        new THREE.SphereGeometry(0.085 * scale, 10, 8),
        bronzePlateMat
      );
      addAnimeOutline(shoulder, 1.12, 0x1a120e);

      // Upper femur angling outward & slightly upward
      const femur = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052 * scale, 0.062 * scale, 0.24 * scale, 8),
        metalLegMat
      );
      femur.position.set(side * 0.11 * scale, -0.05 * scale, 0);
      femur.rotation.z = side * 0.85;
      addAnimeOutline(femur, 1.1, 0x1a120e);

      // Golden knee joint ball
      const knee = new THREE.Mesh(
        new THREE.SphereGeometry(0.068 * scale, 10, 8),
        goldJointMat
      );
      knee.position.set(side * 0.21 * scale, -0.11 * scale, 0);
      addAnimeOutline(knee, 1.12, 0x1a120e);

      // Lower shin angling down to the ground
      const shin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055 * scale, 0.044 * scale, 0.26 * scale, 8),
        metalLegMat
      );
      shin.position.set(side * 0.24 * scale, -0.24 * scale, 0.02 * scale);
      shin.rotation.z = -side * 0.2;
      addAnimeOutline(shin, 1.1, 0x1a120e);

      // Pointed conical claw foot
      const claw = new THREE.Mesh(
        new THREE.ConeGeometry(0.072 * scale, 0.16 * scale, 8),
        bronzePlateMat
      );
      claw.position.set(side * 0.27 * scale, -0.37 * scale, 0.06 * scale);
      claw.rotation.x = Math.PI * 0.38;
      claw.rotation.z = -side * 0.25;
      claw.castShadow = true;
      addAnimeOutline(claw, 1.12, 0x1a120e);

      legPivot.add(shoulder, femur, knee, shin, claw);
      return legPivot;
    };

    const bodyRoot = new THREE.Group();
    const crawlerSegments: CrawlerSegmentRig[] = [];
    const crawlerLegs: CrawlerLegRig[] = [];

    // 1. SCULPTED HEAD (Front at +Z = +1.04)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.5, 1.04);

    const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.41, 22, 18), headMat);
    headSphere.scale.set(1.06, 0.94, 1.08);
    headSphere.castShadow = true;
    headSphere.receiveShadow = true;
    addAnimeOutline(headSphere, 1.05, 0x1f130e);
    headGroup.add(headSphere);

    // Glowing Golden-Amber Almond Eyes
    const eyeGeo = new THREE.SphereGeometry(0.155, 14, 12);
    const eyeL = new THREE.Mesh(eyeGeo, eyeGlowMat);
    eyeL.scale.set(0.84, 1.02, 0.56);
    eyeL.position.set(-0.22, -0.02, 0.34);
    eyeL.rotation.set(-0.08, -0.52, -0.32);
    addAnimeOutline(eyeL, 1.13, 0x24120c);

    const eyeGlowCoreL = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), eyeCoreMat);
    eyeGlowCoreL.position.set(0, 0, 0.1);
    eyeL.add(eyeGlowCoreL);

    const eyeR = new THREE.Mesh(eyeGeo, eyeGlowMat);
    eyeR.scale.set(0.84, 1.02, 0.56);
    eyeR.position.set(0.22, -0.02, 0.34);
    eyeR.rotation.set(-0.08, 0.52, 0.32);
    addAnimeOutline(eyeR, 1.13, 0x24120c);

    const eyeGlowCoreR = eyeGlowCoreL.clone();
    eyeR.add(eyeGlowCoreR);
    headGroup.add(eyeL, eyeR);

    // Dark Mechanical Cheek Hinge Rivet Discs
    for (const side of [-1, 1] as const) {
      const cheekPlate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.115, 0.06, 14),
        metalLegMat
      );
      cheekPlate.rotation.z = Math.PI / 2;
      cheekPlate.position.set(side * 0.4, -0.06, -0.03);
      addAnimeOutline(cheekPlate, 1.1, 0x1a120e);

      const cheekRivet = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.075, 10),
        goldJointMat
      );
      cheekRivet.rotation.z = Math.PI / 2;
      cheekRivet.position.copy(cheekPlate.position);
      headGroup.add(cheekPlate, cheekRivet);
    }

    // Twin small Cyan Crystal Crown Hornlets behind the head crest
    for (const side of [-1, 1] as const) {
      const hornlet = createCrystalSpike(0.065, 0.22);
      hornlet.position.set(side * 0.21, 0.31, -0.14);
      hornlet.rotation.set(-0.28, 0, -side * 0.42);
      headGroup.add(hornlet);
    }

    // Dark Lower Jaw Plate & Twin Curved Ivory Mandible Fangs
    const lowerJaw = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), jointDarkMat);
    lowerJaw.scale.set(1.05, 0.65, 0.88);
    lowerJaw.position.set(0, -0.22, 0.24);
    addAnimeOutline(lowerJaw, 1.07, 0x1a120e);
    headGroup.add(lowerJaw);

    for (const side of [-1, 1] as const) {
      const fangPivot = new THREE.Group();
      fangPivot.position.set(side * 0.155, -0.21, 0.36);

      const fangBase = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.12, 8), fangMat);
      fangBase.rotation.x = Math.PI * 0.42;
      fangBase.rotation.z = side * 0.22;
      addAnimeOutline(fangBase, 1.11, 0x241812);

      const fangTip = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.16, 8), fangMat);
      fangTip.position.set(-side * 0.04, -0.06, 0.09);
      fangTip.rotation.x = Math.PI * 0.62;
      fangTip.rotation.z = -side * 0.38;
      addAnimeOutline(fangTip, 1.11, 0x241812);

      fangPivot.add(fangBase, fangTip);
      headGroup.add(fangPivot);
    }

    bodyRoot.add(headGroup);
    crawlerSegments.push({ group: headGroup, baseY: 0.5, baseZ: 1.04, phaseOffset: 0 });

    // 2. FIVE ARTICULATED ARMORED SEGMENTS (arching caterpillar posture + cyan crystal spikes + mechanical legs)
    const segSpecs = [
      { z: 0.48, y: 0.57, r: 0.44, topSpike: [0.125, 0.44], sideSpike: [0.10, 0.33], legScale: 0.98, hasLegs: true },
      { z: -0.06, y: 0.70, r: 0.51, topSpike: [0.145, 0.56], sideSpike: [0.115, 0.40], legScale: 1.18, hasLegs: true },
      { z: -0.58, y: 0.55, r: 0.42, topSpike: [0.115, 0.42], sideSpike: [0.095, 0.32], legScale: 0.92, hasLegs: true },
      { z: -1.00, y: 0.43, r: 0.34, topSpike: [0.095, 0.34], sideSpike: [0.08, 0.26], legScale: 0.78, hasLegs: true },
      { z: -1.34, y: 0.35, r: 0.26, topSpike: [0.08, 0.27], sideSpike: [0.068, 0.21], legScale: 0.68, hasLegs: false },
    ];

    segSpecs.forEach((seg, idx) => {
      const segGroup = new THREE.Group();
      segGroup.position.set(0, seg.y, seg.z);

      // Inter-segment dark bronze accordion ring at front junction
      const neckRing = new THREE.Mesh(
        new THREE.TorusGeometry(seg.r * 0.74, seg.r * 0.16, 8, 18),
        jointDarkMat
      );
      neckRing.position.z = seg.r * 0.56;
      segGroup.add(neckRing);

      // Armored terracotta-copper + turquoise + ochre carapace dome sphere
      const segDome = new THREE.Mesh(new THREE.SphereGeometry(seg.r, 22, 18), shellMat);
      segDome.scale.set(1.04, 0.96, 1.05);
      segDome.castShadow = true;
      segDome.receiveShadow = true;
      addAnimeOutline(segDome, 1.048, 0x1f130e);
      segGroup.add(segDome);

      // Dorsal center glowing cyan crystal spike
      const dorsalSpike = createCrystalSpike(seg.topSpike[0], seg.topSpike[1]);
      dorsalSpike.position.set(0, seg.r * 0.88, 0);
      dorsalSpike.rotation.x = -0.08;
      segGroup.add(dorsalSpike);

      // Lateral shoulder glowing cyan crystal spikes (left & right)
      for (const side of [-1, 1] as const) {
        const latSpike = createCrystalSpike(seg.sideSpike[0], seg.sideSpike[1]);
        latSpike.position.set(side * seg.r * 0.74, seg.r * 0.46, 0.02);
        latSpike.rotation.z = -side * 0.92;
        latSpike.rotation.x = -0.08;
        segGroup.add(latSpike);
      }

      // Articulated pairs of dark metallic legs with gold knees
      if (seg.hasLegs) {
        for (const side of [-1, 1] as const) {
          const legPivot = createMechanicalLeg(side, seg.legScale);
          legPivot.position.set(side * seg.r * 0.76, -seg.r * 0.34, 0);
          segGroup.add(legPivot);
          crawlerLegs.push({
            pivot: legPivot,
            side,
            phaseOffset: idx * 1.15 + (side === 1 ? Math.PI : 0),
          });
        }
      }

      // Curved pointed bronze tail horn on final segment
      if (idx === segSpecs.length - 1) {
        const tailHorn = new THREE.Mesh(
          new THREE.ConeGeometry(0.16, 0.38, 10),
          bronzePlateMat
        );
        tailHorn.position.set(0, 0.08, -0.28);
        tailHorn.rotation.x = -Math.PI * 0.64;
        tailHorn.castShadow = true;
        addAnimeOutline(tailHorn, 1.09, 0x1a120e);

        const tailRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.14, 0.032, 6, 14),
          jointDarkMat
        );
        tailRing.position.set(0, 0.02, -0.18);
        tailRing.rotation.x = Math.PI * 0.14;
        segGroup.add(tailHorn, tailRing);
      }

      bodyRoot.add(segGroup);
      crawlerSegments.push({
        group: segGroup,
        baseY: seg.y,
        baseZ: seg.z,
        phaseOffset: (idx + 1) * 0.85,
      });
    });

    group.add(bodyRoot);
    return {
      group,
      eyeL,
      eyeR,
      body: bodyRoot,
      alertMark,
      crawlerSegments,
      crawlerLegs,
    };
  }

  if (kind === 'cube_sentinel') {
    const stoneMat = createAnimeToonMaterial({
      color: 0x352e2a,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xffb366,
      rimStrength: 0.24,
    });
    const bronzeMat = createAnimeToonMaterial({
      color: 0xc98c38,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xfff0c2,
      rimStrength: 0.2,
    });
    const visorMat = new THREE.MeshBasicNodeMaterial({ color: 0x161210 });
    const eyeMat = new THREE.MeshBasicNodeMaterial({ color: 0xffb703 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), stoneMat);
    body.position.y = 0.82;
    body.castShadow = true;
    body.receiveShadow = true;
    addAnimeOutline(body, 1.055, 0x161210);

    const rimTop = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.15, 1.62), bronzeMat);
    rimTop.position.y = 1.56;
    addAnimeOutline(rimTop, 1.045, 0x161210);

    const rimBot = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.16, 1.62), bronzeMat);
    rimBot.position.y = 0.14;
    addAnimeOutline(rimBot, 1.045, 0x161210);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.36, 0.12), visorMat);
    visor.position.set(0, 0.92, 0.74);

    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08), eyeMat);
    eyeL.position.set(-0.32, 0.92, 0.79);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.32;

    group.add(body, rimTop, rimBot, visor, eyeL, eyeR);
    return { group, eyeL, eyeR, body, alertMark };
  }

  if (kind === 'pyramid_hopper') {
    const crimMat = createAnimeToonMaterial({
      color: 0xb83b2b,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xffd2b3,
      rimStrength: 0.28,
    });
    const collarMat = createAnimeToonMaterial({
      color: 0x2b211c,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xd99b26,
      rimStrength: 0.15,
    });
    const scleraMat = new THREE.MeshBasicNodeMaterial({ color: 0xfffaf0 });
    const pupilMat = new THREE.MeshBasicNodeMaterial({ color: 0x181412 });

    const body = new THREE.Mesh(new THREE.ConeGeometry(0.92, 1.55, 4), crimMat);
    body.position.y = 0.88;
    body.rotation.y = Math.PI / 4;
    body.castShadow = true;
    body.receiveShadow = true;
    addAnimeOutline(body, 1.07, 0x1c1410);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.18, 4), collarMat);
    collar.position.y = 0.1;
    collar.rotation.y = Math.PI / 4;
    addAnimeOutline(collar, 1.06, 0x1c1410);

    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), scleraMat);
    eyeL.position.set(-0.21, 0.78, 0.52);
    addAnimeOutline(eyeL, 1.15, 0x1c1410);
    const pupL = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), pupilMat);
    pupL.position.set(0, 0, 0.1);
    eyeL.add(pupL);

    const eyeR = eyeL.clone();
    eyeR.position.x = 0.21;

    group.add(body, collar, eyeL, eyeR);
    return { group, eyeL, eyeR, body, alertMark };
  }

  // rolling_orb
  const orbMat = createAnimeToonMaterial({
    color: 0x454a54,
    gradientMap: textures.toonGradientTex,
    rimColor: 0xffcc99,
    rimStrength: 0.25,
  });
  const bandMat = createAnimeToonMaterial({
    color: 0xd97f2b,
    gradientMap: textures.toonGradientTex,
    rimColor: 0xfff2c7,
    rimStrength: 0.2,
  });
  const eyeMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff2d6 });

  const body = new THREE.Group();
  body.position.y = 0.78;
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.76, 22, 18), orbMat);
  sphere.castShadow = true;
  addAnimeOutline(sphere, 1.06, 0x1a1614);

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.06, 8, 24), bandMat);
  addAnimeOutline(band, 1.08, 0x1a1614);
  body.add(sphere, band);

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), eyeMat);
  eyeL.position.set(-0.22, 0.12, 0.68);
  addAnimeOutline(eyeL, 1.15, 0x1a1614);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.22;
  body.add(eyeL, eyeR);

  group.add(body);
  return { group, eyeL, eyeR, body, alertMark };
}

/**
 * Spike hazard — approved concept art: warm light-grey stone slab (or
 * full-height column) with yellow/black hazard-stripe sides, rows of
 * razor-sharp PBR chrome needles (PMREM env reflections + forged streak
 * roughness) and twinkling anime star glints billboarded on the tips.
 *
 * Coordinate contract: cluster origin sits at `SpikeHazard.y` = spike base.
 *  - platH >= 0.5 → column body hangs from y-platH up to y (platform top).
 *  - platH <  0.5 → floor plate: body from y-0.06 to y+0.10 (top above the
 *    floor to avoid z-fighting; needles emerge right from the ground).
 */
export function createSpikeCluster(
  w: number,
  d: number,
  countX: number,
  countZ: number,
  textures: ProceduralTextureSet,
  envMap?: THREE.Texture | null,
  platH = 0.16
): THREE.Group {
  const grp = new THREE.Group();
  const isColumn = platH >= 0.5;
  const bodyTop = isColumn ? 0 : 0.1;
  const bodyBottom = isColumn ? -platH : -0.06;
  const bodyH = bodyTop - bodyBottom;

  // Hazard-stripe body (SINGLE material — WebGPU material arrays freeze the renderer)
  const bodyMat = createAnimeToonMaterial({
    color: 0xffffff,
    gradientMap: textures.toonGradientTex,
    map: textures.hazardStripeTex,
    rimColor: 0xffe8b0,
    rimStrength: 0.14,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, bodyH, d), bodyMat);
  body.position.y = bodyBottom + bodyH / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  addAnimeOutline(body, 1.015, 0x261d17);
  grp.add(body);

  // Stone top cap — overhangs the body 3cm so faces never go coplanar
  const capMat = createAnimeToonMaterial({
    color: 0xffffff,
    gradientMap: textures.toonGradientTex,
    map: textures.spikeStoneTex,
    rimColor: 0xfff4dd,
    rimStrength: 0.2,
  });
  const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.09, d + 0.06), capMat);
  cap.position.y = bodyTop - 0.03; // spans bodyTop-0.075 … bodyTop+0.015
  cap.castShadow = true;
  cap.receiveShadow = true;
  grp.add(cap);

  // Razor needle: flared base → long concave taper → mirror tip
  const profile = [
    new THREE.Vector2(0.0001, 0),
    new THREE.Vector2(0.13, 0),
    new THREE.Vector2(0.117, 0.05),
    new THREE.Vector2(0.087, 0.27),
    new THREE.Vector2(0.055, 0.56),
    new THREE.Vector2(0.03, 0.83),
    new THREE.Vector2(0.013, 0.96),
    new THREE.Vector2(0.0001, 1.0),
  ];
  const needleGeo = new THREE.LatheGeometry(profile, 14);
  // Forged gradient: darker seated base → bright cool tip (vertex colors)
  {
    const p = needleGeo.attributes.position;
    const cols = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const t = Math.min(1, Math.max(0, p.getY(i)));
      const shade = 0.72 + 0.36 * t;
      cols[i * 3] = shade;
      cols[i * 3 + 1] = shade;
      cols[i * 3 + 2] = shade * 1.06;
    }
    needleGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xb9c4d2, // cool steel — dark enough that reflections carry the metal read
    vertexColors: true,
    metalness: 1.0,
    roughness: 0.13,
    roughnessMap: textures.spikeRoughTex,
    bumpMap: textures.spikeBumpTex,
    bumpScale: 0.35,
    envMap: envMap ?? null,
    envMapIntensity: 1.7,
  });

  const stepX = w / Math.max(1, countX);
  const stepZ = d / Math.max(1, countZ);
  const tipKeys = new Set(
    [
      [0, 0],
      [countX - 1, 0],
      [0, countZ - 1],
      [countX - 1, countZ - 1],
      [Math.floor((countX - 1) / 2), Math.floor((countZ - 1) / 2)],
    ].map(([gx, gz]) => `${Math.max(0, Math.min(gx, countX - 1))},${Math.max(0, Math.min(gz, countZ - 1))}`)
  );

  for (let ix = 0; ix < countX; ix++) {
    for (let iz = 0; iz < countZ; iz++) {
      const px = -w / 2 + stepX * (ix + 0.5);
      const pz = -d / 2 + stepZ * (iz + 0.5);
      const h = 0.96 + ((ix * 7 + iz * 13) % 5) * 0.045;
      const needle = new THREE.Mesh(needleGeo, chromeMat);
      needle.position.set(px, bodyTop, pz);
      needle.scale.y = h;
      needle.castShadow = true;
      grp.add(needle);

      if (tipKeys.has(`${ix},${iz}`)) {
        const glint = new THREE.Mesh(
          new THREE.PlaneGeometry(0.5, 0.5),
          new THREE.MeshBasicNodeMaterial({
            map: textures.glintStarTex,
            color: 0xffffff,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        glint.position.set(px, bodyTop + h + 0.12, pz);
        glint.renderOrder = 5;
        glint.userData.glint = true;
        grp.add(glint);
      }
    }
  }
  return grp;
}

export function createMorphTotem(shape: ShapeForm, textures: ProceduralTextureSet): THREE.Group {
  const grp = new THREE.Group();
  const spec = SHAPE_SPECS[shape];

  const plinthMat = createAnimeToonMaterial({
    color: 0xd8c9b0,
    gradientMap: textures.toonGradientTex,
    map: textures.samakakaTrimTex,
    rimColor: 0xfff0d4,
    rimStrength: 0.16,
  });
  const ringMat = createAnimeToonMaterial({
    color: spec.colorNum,
    gradientMap: textures.toonGradientTex,
    emissive: spec.colorNum,
    emissiveIntensity: 0.25,
  });

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.1, 0.58, 8), plinthMat);
  plinth.position.y = 0.29;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  addAnimeOutline(plinth, 1.045, 0x241c17);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.06, 10, 28), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.6;
  addAnimeOutline(ring, 1.08, 0x241c17);

  const emblemHolder = new THREE.Group();
  emblemHolder.name = 'emblem';
  emblemHolder.position.y = 1.62;

  const emblemMat = makeToonClay(spec.colorNum, textures, 0xfff1cc, 0.3);
  let emblemMesh: THREE.Mesh;
  if (shape === 'sphere') {
    emblemMesh = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 16), emblemMat);
  } else if (shape === 'cube') {
    emblemMesh = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.74, 0.74), emblemMat);
  } else if (shape === 'triangle') {
    emblemMesh = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.92, 4), emblemMat);
  } else {
    const sg = new THREE.ExtrudeGeometry(createStarShape(0.54, 0.26, 5), {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    sg.center();
    emblemMesh = new THREE.Mesh(sg, emblemMat);
  }
  emblemMesh.castShadow = true;
  addAnimeOutline(emblemMesh, 1.07, 0x1d1613);

  const eyeMat = new THREE.MeshBasicNodeMaterial({ color: 0xfffdf8 });
  const pupMat = new THREE.MeshBasicNodeMaterial({ color: 0x1a1512 });
  const eL = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), eyeMat);
  eL.position.set(-0.14, 0.05, 0.36);
  const pL = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), pupMat);
  pL.position.z = 0.06;
  eL.add(pL);
  const eR = eL.clone();
  eR.position.x = 0.14;
  emblemHolder.add(emblemMesh, eL, eR);

  grp.add(plinth, ring, emblemHolder);
  return grp;
}

export function createPressurePlate(textures: ProceduralTextureSet): {
  group: THREE.Group;
  pad: THREE.Mesh;
} {
  const group = new THREE.Group();
  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.2, 3.2),
    createAnimeToonMaterial({
      color: 0x4f433b,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xd9c2a3,
      rimStrength: 0.14,
    })
  );
  rim.position.y = 0.1;
  rim.receiveShadow = true;
  addAnimeOutline(rim, 1.03, 0x1c1613);

  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(2.5, 0.3, 2.5),
    createAnimeToonMaterial({
      color: 0xe5a93c,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xfff0bd,
      rimStrength: 0.25,
      emissive: 0x80550a,
      emissiveIntensity: 0.18,
    })
  );
  pad.position.y = 0.24;
  pad.castShadow = true;
  pad.receiveShadow = true;
  addAnimeOutline(pad, 1.04, 0x1c1613);
  group.add(rim, pad);
  return { group, pad };
}

export function createResonanceCrystal(textures: ProceduralTextureSet): {
  group: THREE.Group;
  core: THREE.Mesh;
  ring: THREE.Mesh;
} {
  const group = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.85, 1.05, 0.6, 6),
    createAnimeToonMaterial({
      color: 0x705d4e,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xe8d4b4,
      rimStrength: 0.16,
    })
  );
  base.position.y = 0.3;
  base.castShadow = true;
  base.receiveShadow = true;
  addAnimeOutline(base, 1.045, 0x1e1714);

  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.58, 0),
    createAnimeToonMaterial({
      color: 0x4e6bbf,
      gradientMap: textures.toonGradientTex,
      rimColor: 0xc2d4ff,
      rimStrength: 0.35,
      emissive: 0x3b58b8,
      emissiveIntensity: 0.35,
    })
  );
  core.position.y = 1.5;
  core.castShadow = true;
  addAnimeOutline(core, 1.07, 0x191d2e);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.85, 0.055, 8, 24),
    createAnimeToonMaterial({
      color: 0xf4c542,
      gradientMap: textures.toonGradientTex,
      emissive: 0xd49b24,
      emissiveIntensity: 0.3,
    })
  );
  ring.position.y = 1.5;
  addAnimeOutline(ring, 1.07, 0x241c14);

  group.add(base, core, ring);
  return { group, core, ring };
}

/** Cut-out silhouette path for a shape socket (the "hole" of the sorter). */
function buildShapePath(shape: ShapeForm, size: number): THREE.Shape {
  if (shape === 'sphere') {
    const s = new THREE.Shape();
    s.absarc(0, 0, size / 2, 0, Math.PI * 2, false);
    return s;
  }
  if (shape === 'cube') return createRoundedSquareShape(size, size * 0.1);
  if (shape === 'triangle') return createTriangleShape(size, size * 1.05);
  return createStarShape(size / 2, size * 0.26, 5);
}

/**
 * Shape-sorter WALL HOLE ("quebra-cabeça de encaixe"): a REAL cut-out hole
 * through a stone wall — a REAL shaped tunnel (0.6 deep) with a dark back
 * wall, so you see into the cavity. Encaixe perfeito:
 * the opening = the shape's visual size + 0.5 clearance, so the matching
 * shape fits through snugly. The matching shape physically inserts into the
 * hole like a key (insertion cinematic in GameEngine); wrong shapes bump
 * into the wall and get rejected.
 */
export function createShapeSocket(
  shape: ShapeForm,
  textures: ProceduralTextureSet
): { group: THREE.Group; wallMesh: THREE.Mesh; silhouette: THREE.Mesh; emblem: THREE.Group } {
  const spec = SHAPE_SPECS[shape];
  const group = new THREE.Group();

  // Encaixe perfeito: opening = visual size + 0.5 of clearance
  const VISUAL_SIZE: Record<ShapeForm, number> = {
    sphere: 1.36,
    cube: 1.16,
    triangle: 1.42,
    star: 1.68,
  };
  const size = VISUAL_SIZE[shape] + 0.5;

  const stoneMat = createAnimeToonMaterial({
    color: 0xcbb89a,
    gradientMap: textures.toonGradientTex,
    rimColor: 0xfff0d4,
    rimStrength: 0.18,
  });
  const trimMat = createAnimeToonMaterial({
    color: 0xffffff,
    gradientMap: textures.toonGradientTex,
    map: textures.samakakaTrimTex,
    rimColor: 0xe5a93c,
    rimStrength: 0.2,
  });
  const glowMat = createAnimeToonMaterial({
    color: spec.colorNum,
    gradientMap: textures.toonGradientTex,
    emissive: spec.colorNum,
    emissiveIntensity: 0.5,
    rimColor: 0xffffff,
    rimStrength: 0.35,
  });

  // ── The real hole: a wall slab with the shape CUT OUT of it
  const W = 3.4;
  const H = 3.4;
  const r = 0.2;
  const outer = new THREE.Shape();
  outer.moveTo(-W / 2 + r, -H / 2);
  outer.lineTo(W / 2 - r, -H / 2);
  outer.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + r);
  outer.lineTo(W / 2, H / 2 - r);
  outer.quadraticCurveTo(W / 2, H / 2, W / 2 - r, H / 2);
  outer.lineTo(-W / 2 + r, H / 2);
  outer.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - r);
  outer.lineTo(-W / 2, -H / 2 + r);
  outer.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + r, -H / 2);
  outer.holes.push(buildShapePath(shape, size));
  const wallGeo = new THREE.ExtrudeGeometry(outer, { depth: 0.6, bevelEnabled: false });
  wallGeo.translate(0, 0, -0.3);
  const wallMesh = new THREE.Mesh(wallGeo, stoneMat);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;

  // Dark back wall of the cavity — closes the shaped tunnel (depth = 0.6)
  const backCap = new THREE.Mesh(
    new THREE.ShapeGeometry(buildShapePath(shape, size)),
    new THREE.MeshBasicNodeMaterial({ color: 0x14100c, side: THREE.DoubleSide })
  );
  backCap.position.z = -0.295;

  // Glowing rim framing the opening (locks gold when the key turns)
  const rimShape = buildShapePath(shape, size + 0.26);
  rimShape.holes.push(buildShapePath(shape, size));
  const silhouette = new THREE.Mesh(new THREE.ShapeGeometry(rimShape), glowMat);
  silhouette.position.z = 0.31;

  // Samakaka trim cap
  const cap = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.36, 0.62), trimMat);
  cap.position.y = 1.86;
  addAnimeOutline(cap, 1.04, 0x261d17);

  // Floating mini-shape emblem: shows WHICH form fits this hole
  const emblem = new THREE.Group();
  const emblemMat = makeToonClay(spec.colorNum, textures, 0xfff1cc, 0.32);
  let emblemMesh: THREE.Mesh;
  if (shape === 'sphere') {
    emblemMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), emblemMat);
  } else if (shape === 'cube') {
    emblemMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), emblemMat);
  } else if (shape === 'triangle') {
    emblemMesh = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.56, 4), emblemMat);
    emblemMesh.rotation.y = Math.PI / 4;
  } else {
    const sg = new THREE.ExtrudeGeometry(createStarShape(0.34, 0.17, 5), {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    sg.center();
    emblemMesh = new THREE.Mesh(sg, emblemMat);
  }
  emblemMesh.castShadow = true;
  addAnimeOutline(emblemMesh, 1.09, 0x1d1613);
  emblem.add(emblemMesh);
  emblem.position.set(0, 2.15, 0.55);

  group.add(wallMesh, backCap, silhouette, cap, emblem);
  return { group, wallMesh, silhouette, emblem };
}

export function createExitPortal(textures: ProceduralTextureSet): {
  group: THREE.Group;
  disc: THREE.Mesh;
  halo: THREE.Mesh;
} {
  const group = new THREE.Group();
  const stoneMat = createAnimeToonMaterial({
    color: 0xd9c6a8,
    gradientMap: textures.toonGradientTex,
    rimColor: 0xfff2d6,
    rimStrength: 0.18,
  });
  const trimMat = createAnimeToonMaterial({
    color: 0x3b2c24,
    gradientMap: textures.toonGradientTex,
    map: textures.samakakaTrimTex,
    rimColor: 0xe5a93c,
    rimStrength: 0.2,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.4, 3.0), stoneMat);
  base.position.y = 0.2;
  base.receiveShadow = true;
  addAnimeOutline(base, 1.025, 0x211915);

  const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.85, 4.4, 1.2), stoneMat);
  pillarL.position.set(-1.95, 2.4, 0);
  pillarL.castShadow = true;
  addAnimeOutline(pillarL, 1.04, 0x211915);
  const pillarR = pillarL.clone();
  pillarR.position.x = 1.95;

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.9, 1.4), trimMat);
  lintel.position.set(0, 4.85, 0);
  lintel.castShadow = true;
  addAnimeOutline(lintel, 1.035, 0x211915);

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1.45, 32),
    new THREE.MeshBasicNodeMaterial({
      color: 0x7b8594,
      side: THREE.DoubleSide,
    })
  );
  disc.position.set(0, 2.45, 0);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.52, 0.085, 10, 32),
    createAnimeToonMaterial({
      color: 0x8fa3b0,
      gradientMap: textures.toonGradientTex,
      emissive: 0x32404d,
      emissiveIntensity: 0.3,
    })
  );
  halo.position.set(0, 2.45, 0);
  addAnimeOutline(halo, 1.06, 0x1d1613);

  group.add(base, pillarL, pillarR, lintel, disc, halo);
  return { group, disc, halo };
}

export function createSparkOrb(textures: ProceduralTextureSet): THREE.Group {
  const grp = new THREE.Group();
  const mat = createAnimeToonMaterial({
    color: 0xf4a236,
    gradientMap: textures.toonGradientTex,
    rimColor: 0xfff5d6,
    rimStrength: 0.35,
    emissive: 0xd97316,
    emissiveIntensity: 0.4,
  });
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), mat);
  gem.castShadow = true;
  addAnimeOutline(gem, 1.1, 0x261a10);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.54, 0.04, 6, 20),
    new THREE.MeshBasicNodeMaterial({ color: 0xfff0b8 })
  );
  ring.rotation.x = Math.PI / 3;
  grp.add(gem, ring);
  return grp;
}
