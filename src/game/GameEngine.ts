import * as THREE from 'three/webgpu';
import { soundEngine } from './audio';
import { FacialController } from './facialController';
import { ROOMS } from './levels';
import {
  addAnimeOutline,
  createAnimeToonMaterial,
  createProceduralTextures,
  type ProceduralTextureSet,
} from './materials';
import {
  createClayPlayerRig,
  createEnemyMesh,
  createExitPortal,
  createMorphTotem,
  createPressurePlate,
  createResonanceCrystal,
  createSparkOrb,
  createSpikeCluster,
  type ClayPlayerRig,
  type EnemyVisual,
} from './models';
import {
  SHAPE_SPECS,
  type BoxCollider,
  type CameraPerspective,
  type EnemyDef,
  type FacialMood,
  type GameHudState,
  type InputState,
  type MorphTotemDef,
  type PuzzleElementDef,
  type RoomDefinition,
  type RoomId,
  type ShapeForm,
} from './types';

interface RuntimeEnemy {
  def: EnemyDef;
  visual: EnemyVisual;
  x: number;
  y: number;
  z: number;
  dir: number;
  phase: number;
}

interface RuntimeTotem {
  def: MorphTotemDef;
  group: THREE.Group;
  emblem: THREE.Object3D | null;
}

interface RuntimePuzzle {
  def: PuzzleElementDef;
  solved: boolean;
  group: THREE.Group;
  pad?: THREE.Mesh;
  core?: THREE.Mesh;
  ring?: THREE.Mesh;
}

interface RuntimeBlock {
  col: BoxCollider;
  mesh: THREE.Mesh;
  baseY: number;
}

interface RuntimeSpark {
  id: string;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  mesh: THREE.Group;
}

interface PulseWave {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

const _camTarget = new THREE.Vector3();
const _camDesiredPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

export class GameEngine {
  private container: HTMLElement;
  private renderer!: THREE.WebGPURenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private keyLight!: THREE.DirectionalLight;
  private textures!: ProceduralTextureSet;
  private playerRig!: ClayPlayerRig;
  private contactShadow!: THREE.Mesh;
  private roomGroup!: THREE.Group;
  private pulseWaves: PulseWave[] = [];

  private isSoftwareGl = false;
  private disposed = false;
  private animFrameId = 0;
  private lastTimestamp = 0;
  private elapsed = 0;

  private onHudUpdate: (state: GameHudState) => void;
  private hudEmitTimer = 0;

  // Room & World Runtime
  private currentRoom: RoomDefinition = ROOMS.room1_1km2;
  private runtimeBlocks: RuntimeBlock[] = [];
  private runtimeEnemies: RuntimeEnemy[] = [];
  private runtimeTotems: RuntimeTotem[] = [];
  private runtimePuzzles: RuntimePuzzle[] = [];
  private runtimeSparks: RuntimeSpark[] = [];
  private portalObj: { group: THREE.Group; disc: THREE.Mesh; halo: THREE.Mesh } | null = null;
  private portalUnlocked = false;
  private roomCompletedBanner = false;
  private portalCooldown = 0;

  // Player Physics & Clay State
  private pos = new THREE.Vector3(0, 0.6, 22);
  private vel = new THREE.Vector3(0, 0, 0);
  private facingYaw = Math.PI;
  private currentShape: ShapeForm = 'sphere';
  private unlockedShapes: Set<ShapeForm> = new Set(['sphere', 'cube', 'triangle', 'star']);
  private morphAnim = 1;
  private squashY = 1;
  private squashVel = 0;
  private grounded = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private airJumpsLeft = 0;
  private isWallWalking = false;
  private wallNormal = new THREE.Vector3();
  private isGliding = false;
  private isStomping = false;
  private hearts = 3;
  private maxHearts = 3;
  private hurtCooldown = 0;
  private facialController = new FacialController();
  private mood: FacialMood = 'calm';
  private happyBurstTimer = 0;
  private idleTimer = 0;
  private exertion = 0;
  private tiredTimer = 0;
  private isPushingBlock = false;
  private rollAngle = 0;
  private turnGlance = 0;
  private jumpStartTimer = 0;
  private landTimer = 0;

  // Camera Perspective
  private perspective: CameraPerspective = 'adventure3d';
  private cameraYaw = 0;
  private currentFov = 54;

  // Live Input
  private input: InputState = {
    moveX: 0,
    moveY: 0,
    jumpPressed: false,
    jumpHeld: false,
    actionPressed: false,
    copyPressed: false,
    cameraYawDelta: 0,
  };

  constructor(container: HTMLElement, onHudUpdate: (state: GameHudState) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    void this.initAsync();
  }

  private detectSoftwareGl(): boolean {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  }

  private async initAsync(): Promise<void> {
    this.isSoftwareGl = this.detectSoftwareGl();

    this.scene = new THREE.Scene();
    // Sunlit Angolan Savanna / Namibe sky
    const skyColor = 0xf6e6cc;
    this.scene.background = new THREE.Color(skyColor);
    this.scene.fog = new THREE.Fog(skyColor, 140, 560);

    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(54, w / h, 0.15, 950);

    this.renderer = new THREE.WebGPURenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;

    if (this.disposed) {
      this.renderer.dispose();
      return;
    }

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    await this.renderer.init();
    if (this.disposed) {
      this.renderer.dispose();
      return;
    }

    const maxAniso = this.isSoftwareGl ? 1 : 8;
    this.textures = createProceduralTextures(maxAniso);

    this.setupGlobalLighting();
    this.setupPlayer();

    this.roomGroup = new THREE.Group();
    this.scene.add(this.roomGroup);
    this.loadRoom('room1_1km2');

    window.addEventListener('resize', this.handleResize);
    this.lastTimestamp = performance.now();
    this.emitHud();

    const loop = (now: number) => {
      if (this.disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;
      this.update(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.animFrameId = window.setTimeout(() => requestAnimationFrame(loop), 32);
      } else {
        this.animFrameId = requestAnimationFrame(loop);
      }
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  private setupGlobalLighting(): void {
    // Global Illumination rig: warm golden sun + coastal sky/red-earth hemisphere bounce + warm backlight
    const hemi = new THREE.HemisphereLight(0xd6edfa, 0xd47e4e, 1.35);
    hemi.position.set(0, 80, 0);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xfff1cc, 1.7);
    this.keyLight.position.set(28, 44, 24);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 140;
    const d = 36;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const rimLight = new THREE.DirectionalLight(0xffcb8c, 0.52);
    rimLight.position.set(-25, 18, -32);
    this.scene.add(rimLight);
  }

  private setupPlayer(): void {
    this.playerRig = createClayPlayerRig(this.textures);
    this.scene.add(this.playerRig.root);

    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 2.1),
      new THREE.MeshBasicNodeMaterial({
        map: this.textures.contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.52,
      })
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.03;
    this.scene.add(this.contactShadow);
  }

  public loadRoom(roomId: RoomId): void {
    const def = ROOMS[roomId];
    this.currentRoom = def;

    while (this.roomGroup.children.length > 0) {
      this.roomGroup.remove(this.roomGroup.children[0]);
    }
    this.runtimeBlocks = [];
    this.runtimeEnemies = [];
    this.runtimeTotems = [];
    this.runtimePuzzles = [];
    this.runtimeSparks = [];
    this.portalObj = null;
    this.portalUnlocked = false;
    this.roomCompletedBanner = false;
    this.portalCooldown = 1.2;

    // 1 km² (1000m x 1000m) Sunlit Sandstone Floor
    const floorSize = def.worldHalfExtent * 2;
    const floorGeo = new THREE.PlaneGeometry(floorSize, floorSize);
    const floorMat = createAnimeToonMaterial({
      color: 0xffffff,
      gradientMap: this.textures.toonGradientTex,
      map: this.textures.floorGridTex,
      rimColor: 0xffe4b5,
      rimStrength: 0.06,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    this.roomGroup.add(floorMesh);

    // Distant Perimeter Horizon Wall Markers at ±500m (marking the 1 km² boundary)
    const borderMat = createAnimeToonMaterial({
      color: 0xb85a3a,
      gradientMap: this.textures.toonGradientTex,
      rimColor: 0xffd2a6,
      rimStrength: 0.14,
    });
    const edgeDist = def.worldHalfExtent - 2;
    const wallPositions: Array<[number, number, number, number]> = [
      [0, -edgeDist, floorSize, 4],
      [0, edgeDist, floorSize, 4],
      [-edgeDist, 0, 4, floorSize],
      [edgeDist, 0, 4, floorSize],
    ];
    wallPositions.forEach(([wx, wz, ww, wd]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 8, wd), borderMat);
      m.position.set(wx, 4, wz);
      this.roomGroup.add(m);
    });

    // Build Level Blocks
    def.blocks.forEach((b) => {
      const col: BoxCollider = { ...b, active: b.active ?? true };
      const isClimb = col.kind === 'wall_climb';
      const isHidden = col.kind === 'bridge_hidden';
      const isLift = col.kind === 'bridge_lift';

      const mat = createAnimeToonMaterial({
        color: isClimb ? 0xffffff : col.color ?? 0xe2cfb2,
        gradientMap: this.textures.toonGradientTex,
        map: isClimb ? this.textures.climbStripeTex : undefined,
        rimColor: isHidden ? 0xb8ccff : 0xffe8c2,
        rimStrength: isHidden ? 0.35 : 0.16,
        transparent: isHidden,
        opacity: isHidden ? (col.active ? 0.94 : 0.18) : 1.0,
      });

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(col.w, col.h, col.d), mat);
      const startY = isLift && !col.active ? col.y - 3.6 : col.y;
      mesh.position.set(col.x, startY, col.z);
      mesh.castShadow = col.kind !== 'floor';
      mesh.receiveShadow = true;

      if (col.kind !== 'monolith') {
        addAnimeOutline(mesh, 1.018, 0x261d17);
      } else {
        // Add Samakaka cap ring to distant monolith landmarks
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(col.w * 1.08, 1.8, col.d * 1.08),
          createAnimeToonMaterial({
            color: 0xffffff,
            gradientMap: this.textures.toonGradientTex,
            map: this.textures.samakakaTrimTex,
            rimStrength: 0.15,
          })
        );
        cap.position.y = col.h * 0.42;
        mesh.add(cap);
      }

      this.roomGroup.add(mesh);
      this.runtimeBlocks.push({
        col: { ...col, y: startY },
        mesh,
        baseY: col.y,
      });
    });

    // Build Spikes
    def.spikes.forEach((sp) => {
      const cluster = createSpikeCluster(sp.w, sp.d, sp.countX, sp.countZ, this.textures);
      cluster.position.set(sp.x, sp.y, sp.z);
      this.roomGroup.add(cluster);
    });

    // Build Enemies
    def.enemies.forEach((en, idx) => {
      const visual = createEnemyMesh(en.kind, this.textures);
      visual.group.position.set(en.startX, en.startY, en.startZ);
      this.roomGroup.add(visual.group);
      this.runtimeEnemies.push({
        def: en,
        visual,
        x: en.startX,
        y: en.startY,
        z: en.startZ,
        dir: 1,
        phase: idx * 1.7,
      });
    });

    // Build Morph Totems
    def.totems.forEach((tot) => {
      const grp = createMorphTotem(tot.shape, this.textures);
      grp.position.set(tot.x, tot.y, tot.z);
      this.roomGroup.add(grp);
      this.runtimeTotems.push({
        def: tot,
        group: grp,
        emblem: grp.getObjectByName('emblem') ?? null,
      });
    });

    // Build Puzzle Mechanisms
    def.puzzles.forEach((puz) => {
      if (puz.kind === 'pressure_plate') {
        const { group, pad } = createPressurePlate(this.textures);
        group.position.set(puz.x, puz.y, puz.z);
        this.roomGroup.add(group);
        this.runtimePuzzles.push({ def: puz, solved: false, group, pad });
      } else {
        const { group, core, ring } = createResonanceCrystal(this.textures);
        group.position.set(puz.x, puz.y, puz.z);
        this.roomGroup.add(group);
        this.runtimePuzzles.push({ def: puz, solved: false, group, core, ring });
      }
    });

    // Build Collectible Sparks
    def.sparks.forEach((sp) => {
      const mesh = createSparkOrb(this.textures);
      mesh.position.set(sp.x, sp.y, sp.z);
      this.roomGroup.add(mesh);
      this.runtimeSparks.push({ ...sp, collected: false, mesh });
    });

    // Build Exit Portal (Ponto B)
    this.portalObj = createExitPortal(this.textures);
    this.portalObj.group.position.set(def.portal.x, def.portal.y, def.portal.z);
    this.roomGroup.add(this.portalObj.group);

    // Reset Player at Ponto A
    this.pos.set(def.spawn.x, def.spawn.y + 0.5, def.spawn.z);
    this.vel.set(0, 0, 0);
    this.hearts = this.maxHearts;
    this.facingYaw = Math.PI;
    this.cameraYaw = 0;
    this.isWallWalking = false;
    this.isGliding = false;
    this.isStomping = false;
    this.facialController.reset();
    this.mood = 'calm';

    // Snap camera immediately on room load
    this.updateCamera(1);
    this.emitHud();
  }

  public setInput(partial: Partial<InputState>): void {
    if (partial.moveX !== undefined) this.input.moveX = partial.moveX;
    if (partial.moveY !== undefined) this.input.moveY = partial.moveY;
    if (partial.jumpPressed) this.input.jumpPressed = true;
    if (partial.jumpHeld !== undefined) this.input.jumpHeld = partial.jumpHeld;
    if (partial.actionPressed) this.input.actionPressed = true;
    if (partial.copyPressed) this.input.copyPressed = true;
    if (partial.cameraYawDelta !== undefined) this.cameraYaw += partial.cameraYawDelta;
  }

  public setShape(shape: ShapeForm, playFx = true): void {
    if (this.currentShape === shape) return;
    this.currentShape = shape;
    this.unlockedShapes.add(shape);
    this.morphAnim = 0.0;
    this.squashY = 0.58;
    this.squashVel = 5.5;
    this.isWallWalking = false;
    this.isGliding = false;
    if (playFx) {
      soundEngine.playMorph(shape);
      this.spawnPulseRing(SHAPE_SPECS[shape].colorNum, 2.6);
    }
    this.emitHud();
  }

  public cyclePerspective(): CameraPerspective {
    const order: CameraPerspective[] = ['adventure3d', 'side25d', 'isometric'];
    const idx = order.indexOf(this.perspective);
    this.perspective = order[(idx + 1) % order.length];
    soundEngine.playPickup();
    this.emitHud();
    return this.perspective;
  }

  public setPerspective(p: CameraPerspective): void {
    this.perspective = p;
    this.emitHud();
  }

  public resetToSpawn(): void {
    const sp = this.currentRoom.spawn;
    this.pos.set(sp.x, sp.y + 0.6, sp.z);
    this.vel.set(0, 0, 0);
    this.hearts = this.maxHearts;
    this.isWallWalking = false;
    this.isGliding = false;
    this.facialController.reset();
    this.mood = 'calm';
    this.emitHud();
  }

  private spawnPulseRing(hexColor: number, maxRadius = 4.8): void {
    const geo = new THREE.RingGeometry(0.45, 0.72, 32);
    const mat = new THREE.MeshBasicNodeMaterial({
      color: hexColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(this.pos.x, this.pos.y + 0.45, this.pos.z);
    mesh.userData.maxRadius = maxRadius;
    this.scene.add(mesh);
    this.pulseWaves.push({ mesh, age: 0, maxAge: 0.48 });
  }

  private update(dt: number): void {
    this.elapsed += dt;
    if (this.portalCooldown > 0) this.portalCooldown -= dt;
    if (this.hurtCooldown > 0) this.hurtCooldown -= dt;
    if (this.happyBurstTimer > 0) this.happyBurstTimer -= dt;
    if (this.jumpStartTimer > 0) this.jumpStartTimer -= dt;
    if (this.landTimer > 0) this.landTimer -= dt;

    // Morph spring
    if (this.morphAnim < 1) {
      this.morphAnim = Math.min(1, this.morphAnim + dt * 5.2);
    }

    // Clay squash & stretch spring
    const springForce = (1 - this.squashY) * 95 - this.squashVel * 14;
    this.squashVel += springForce * dt;
    this.squashY = THREE.MathUtils.clamp(this.squashY + this.squashVel * dt, 0.48, 1.48);

    const spec = SHAPE_SPECS[this.currentShape];

    // Buffer jump input
    if (this.input.jumpPressed) {
      this.jumpBufferTimer = 0.14;
      this.input.jumpPressed = false;
    } else if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer -= dt;
    }

    // Copy power input
    let copyUsed = false;
    if (this.input.copyPressed) {
      this.input.copyPressed = false;
      copyUsed = this.tryCopyNearby();
    }

    // Shape Action input
    if (this.input.actionPressed && !copyUsed) {
      this.input.actionPressed = false;
      this.triggerShapeAction();
    }

    // Movement vector relative to perspective camera
    let moveWorldX = 0;
    let moveWorldZ = 0;
    const rawLen = Math.hypot(this.input.moveX, this.input.moveY);
    const mag = Math.min(1, rawLen);

    if (mag > 0.05) {
      const nx = this.input.moveX / rawLen;
      const ny = this.input.moveY / rawLen;

      if (this.perspective === 'side25d') {
        // Crisp 2.5D side-scroller alignment (left/right along X, slight depth step along Z)
        moveWorldX = nx * mag;
        moveWorldZ = -ny * mag * 0.55;
      } else {
        this.camera.getWorldDirection(_fwd);
        _fwd.y = 0;
        if (_fwd.lengthSq() < 0.0001) _fwd.set(0, 0, -1);
        _fwd.normalize();
        _right.set(-_fwd.z, 0, _fwd.x);
        moveWorldX = (_right.x * nx + _fwd.x * ny) * mag;
        moveWorldZ = (_right.z * nx + _fwd.z * ny) * mag;
      }
    }

    // Horizontal acceleration
    const accel = this.grounded ? 14 : 8.5;
    const targetVx = moveWorldX * spec.speed;
    const targetVz = moveWorldZ * spec.speed;
    this.vel.x = THREE.MathUtils.damp(this.vel.x, targetVx, accel, dt);
    this.vel.z = THREE.MathUtils.damp(this.vel.z, targetVz, accel, dt);

    // Facing rotation & natural eye glance into turns
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    let glanceTarget = 0;
    if (horizSpeed > 0.6) {
      const targetYaw = Math.atan2(this.vel.x, this.vel.z);
      let diff = targetYaw - this.facingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.facingYaw += diff * Math.min(1, dt * 12);
      glanceTarget = THREE.MathUtils.clamp(diff * 1.4, -1, 1);
    } else if (this.idleTimer > 1.0 && this.idleTimer <= 4.2) {
      // Subtle curious glance while standing idle
      glanceTarget = Math.sin(this.elapsed * 0.9) * 0.45;
    }
    this.turnGlance = THREE.MathUtils.damp(this.turnGlance, glanceTarget, 10, dt);

    // Coyote time & air jumps
    if (this.grounded) {
      this.coyoteTimer = 0.12;
      this.airJumpsLeft = this.currentShape === 'star' ? 1 : 0;
      this.isGliding = false;
      this.isStomping = false;
    } else if (this.coyoteTimer > 0) {
      this.coyoteTimer -= dt;
    }

    // Jump execution (ground / wall-jump / star double-jump)
    if (this.jumpBufferTimer > 0) {
      if (this.isWallWalking) {
        this.vel.y = spec.jumpForce * 0.96;
        this.vel.x += this.wallNormal.x * 10.5;
        this.vel.z += this.wallNormal.z * 10.5;
        this.isWallWalking = false;
        this.squashY = 1.32;
        this.jumpStartTimer = 0.14;
        this.landTimer = 0;
        this.jumpBufferTimer = 0;
        soundEngine.playJump(this.currentShape);
      } else if (this.coyoteTimer > 0) {
        this.vel.y = spec.jumpForce;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.squashY = 1.34;
        this.jumpStartTimer = 0.14;
        this.landTimer = 0;
        this.jumpBufferTimer = 0;
        soundEngine.playJump(this.currentShape);
      } else if (this.airJumpsLeft > 0) {
        this.vel.y = spec.jumpForce * 0.9;
        this.airJumpsLeft -= 1;
        this.squashY = 1.28;
        this.jumpStartTimer = 0.14;
        this.landTimer = 0;
        this.jumpBufferTimer = 0;
        this.spawnPulseRing(SHAPE_SPECS.star.colorNum, 2.2);
        soundEngine.playJump('star');
      }
    }

    // Gravity & Star Glide
    if (this.isWallWalking) {
      // Triangle climbs smoothly upward when pushing forward/holding jump
      const climbInput = Math.max(0, mag) + (this.input.jumpHeld ? 0.85 : 0);
      this.vel.y = climbInput > 0.15 ? 7.8 : -1.2;
    } else {
      const gravity = -34 * spec.gravityScale;
      this.vel.y += gravity * dt;
      if (this.currentShape === 'star' && !this.grounded && this.vel.y < -1.5 && this.input.jumpHeld) {
        this.vel.y = Math.max(this.vel.y, -3.4);
        this.isGliding = true;
      } else {
        this.isGliding = false;
      }
    }

    // Integrate & Resolve Collisions against 1 km² floor + room blocks
    const wasGrounded = this.grounded;
    const preLandingVelY = this.vel.y;
    this.resolveCollisions(dt, spec.radius, spec.halfHeight * 2, mag > 0.15);

    if (!wasGrounded && this.grounded && preLandingVelY < -2.2) {
      const heavy = this.isStomping || this.currentShape === 'cube' || preLandingVelY < -11;
      this.squashY = heavy ? 0.56 : 0.68;
      this.landTimer = heavy ? 0.11 : 0.085; // 4-6 frames of crisp landing impact
      soundEngine.playLand(heavy);
      if (this.isStomping) {
        this.spawnPulseRing(SHAPE_SPECS.cube.colorNum, 3.6);
      }
      this.isStomping = false;
    }

    // World 1 km² bounds clamp (±495m)
    const bound = this.currentRoom.worldHalfExtent - 4;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -bound, bound);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -bound, bound);

    // Update Puzzles, Bridges, Totems, Enemies, Sparks, Portal
    this.updatePuzzlesAndBridges(dt);
    this.updateTotems(dt);
    this.updateEnemies(dt);
    this.checkSpikes();
    this.updateSparks(dt);
    this.updatePortal(dt);
    this.updatePulseWaves(dt);

    // Track idle boredom & physical exertion fatigue
    if (horizSpeed < 0.35 && this.grounded && !this.isPushingBlock && !this.isWallWalking) {
      this.idleTimer += dt;
    } else {
      this.idleTimer = 0;
    }

    if (this.isPushingBlock || this.isWallWalking || this.isStomping) {
      this.exertion = Math.min(1.2, this.exertion + dt * 0.45);
    } else if (horizSpeed > 8 && !this.grounded) {
      this.exertion = Math.min(1.2, this.exertion + dt * 0.25);
    } else {
      this.exertion = Math.max(0, this.exertion - dt * 0.22);
    }

    if (this.exertion >= 1.0) {
      this.tiredTimer = 2.8;
      this.exertion = 0.25;
    } else if (this.tiredTimer > 0) {
      this.tiredTimer -= dt;
    }

    const threat = this.getProximityThreat();
    const nearCliffEdge = this.checkNearCliffEdge();
    const gaze = this.computeDynamicGaze(nearCliffEdge);

    // Update 3-Pillar Reactive Anime Facial Controller
    const faceState = this.facialController.update(
      {
        dt,
        time: this.elapsed,
        hearts: this.hearts,
        maxHearts: this.maxHearts,
        grounded: this.grounded,
        velY: this.vel.y,
        horizSpeed,
        isPushingBlock: this.isPushingBlock,
        isWallWalking: this.isWallWalking,
        isStomping: this.isStomping,
        isGliding: this.isGliding,
        hurtCooldown: this.hurtCooldown,
        happyBurstTimer: this.happyBurstTimer,
        jumpStartTimer: this.jumpStartTimer,
        landTimer: this.landTimer,
        idleTimer: this.idleTimer,
        tiredTimer: this.tiredTimer,
        exertion: this.exertion,
        threatKind: threat,
        nearCliffEdge,
        gazeTargetX: gaze.x,
        gazeTargetY: gaze.y,
      },
      this.squashY
    );
    this.mood = faceState.mood;

    // Apply Visual Transforms to Clay Hero Rig
    this.playerRig.root.position.copy(this.pos);
    this.playerRig.root.rotation.y = this.facingYaw;

    const xzScale = 1 / Math.sqrt(Math.max(0.4, this.squashY));
    this.playerRig.bodyHolder.scale.set(xzScale, this.squashY, xzScale);

    // True center-pivot rolling for Sphere (face stays glued on the ball and rolls with it)
    if (this.currentShape === 'sphere') {
      if (horizSpeed > 0.35) {
        this.rollAngle += (horizSpeed / 0.68) * dt;
      } else {
        const restAngle = Math.round(this.rollAngle / (Math.PI * 2)) * (Math.PI * 2);
        this.rollAngle = THREE.MathUtils.damp(this.rollAngle, restAngle, 6.5, dt);
      }
      this.playerRig.sphereRollPivot.rotation.x = this.rollAngle;
    } else {
      this.rollAngle = 0;
      this.playerRig.sphereRollPivot.rotation.x = 0;
    }

    // Star Glide Ring visibility
    const ringMat = this.playerRig.glideRing.material as THREE.MeshBasicNodeMaterial;
    ringMat.opacity = THREE.MathUtils.damp(ringMat.opacity, this.isGliding ? 0.88 : 0.0, 12, dt);
    this.playerRig.glideRing.rotation.z = this.elapsed * 3.2;

    this.playerRig.setActiveForm(this.currentShape, this.morphAnim);
    this.playerRig.updateExpression(faceState);

    // Contact shadow grounding (tracks floor or top of block beneath player)
    const shadowY = this.findGroundBelow(this.pos.x, this.pos.y + 0.1, this.pos.z);
    this.contactShadow.position.set(this.pos.x, shadowY + 0.03, this.pos.z);
    const heightAboveGround = Math.max(0, this.pos.y - shadowY);
    const shadowScale = Math.max(0.45, 1.0 - heightAboveGround * 0.06);
    this.contactShadow.scale.setScalar(shadowScale);
    (this.contactShadow.material as THREE.MeshBasicNodeMaterial).opacity = Math.max(
      0.12,
      0.52 - heightAboveGround * 0.04
    );

    // Keep Directional Sun Shadow Frustum centered around player across the 1 km² room
    this.keyLight.position.set(this.pos.x + 26, this.pos.y + 42, this.pos.z + 22);
    this.keyLight.target.position.copy(this.pos);

    this.updateCamera(dt);

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.08) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  }

  private getProximityThreat(): 'scared' | 'angry' | null {
    for (const sp of this.currentRoom.spikes) {
      const dist = Math.hypot(this.pos.x - sp.x, this.pos.z - sp.z);
      if (dist < 4.2 && Math.abs(this.pos.y - sp.y) < 2.4) {
        return 'scared';
      }
    }
    for (const en of this.runtimeEnemies) {
      const dist = Math.hypot(this.pos.x - en.x, this.pos.z - en.z);
      if (dist < 6.4 && Math.abs(this.pos.y - en.y) < 3.0) {
        // Strong Cube form feels angry/dominant near enemies; agile forms feel scared!
        return this.currentShape === 'cube' ? 'angry' : 'scared';
      }
    }
    return null;
  }

  private checkNearCliffEdge(): boolean {
    if (!this.grounded || this.pos.y < 1.35 || this.isWallWalking) return false;
    const probeDist = 1.05;
    const fx = Math.sin(this.facingYaw) * probeDist;
    const fz = Math.cos(this.facingYaw) * probeDist;
    const dropAhead = this.findGroundBelow(this.pos.x + fx, this.pos.y + 0.1, this.pos.z + fz);
    return this.pos.y - dropAhead > 1.45;
  }

  private computeDynamicGaze(nearCliffEdge: boolean): { x: number; y: number } {
    // Pupils look toward nearest enemy, spike, collectible spark, or totem BEFORE head turns
    let targetX: number | null = null;
    let targetY: number | null = null;
    let targetZ: number | null = null;
    let bestScore = 8.5;

    for (const en of this.runtimeEnemies) {
      const d = Math.hypot(en.x - this.pos.x, en.z - this.pos.z);
      if (d < bestScore && Math.abs(en.y - this.pos.y) < 3.5) {
        bestScore = d;
        targetX = en.x;
        targetY = en.y + 0.8;
        targetZ = en.z;
      }
    }

    if (targetX === null) {
      for (const sp of this.runtimeSparks) {
        if (sp.collected) continue;
        const d = Math.hypot(sp.x - this.pos.x, sp.z - this.pos.z);
        if (d < 6.5 && Math.abs(sp.y - (this.pos.y + 0.7)) < 3.0 && d < bestScore) {
          bestScore = d;
          targetX = sp.x;
          targetY = sp.y;
          targetZ = sp.z;
        }
      }
    }

    if (targetX === null) {
      for (const tot of this.runtimeTotems) {
        const d = Math.hypot(tot.def.x - this.pos.x, tot.def.z - this.pos.z);
        if (d < 6.5 && Math.abs(tot.def.y - this.pos.y) < 3.0 && d < bestScore) {
          bestScore = d;
          targetX = tot.def.x;
          targetY = tot.def.y + 1.5;
          targetZ = tot.def.z;
        }
      }
    }

    if (targetX !== null && targetY !== null && targetZ !== null) {
      const dx = targetX - this.pos.x;
      const dz = targetZ - this.pos.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      // Project target vector onto character local right & forward axes
      const rightX = Math.cos(this.facingYaw);
      const rightZ = -Math.sin(this.facingYaw);
      const fwdX = Math.sin(this.facingYaw);
      const fwdZ = Math.cos(this.facingYaw);
      const localRight = (dx * rightX + dz * rightZ) / len;
      const localFwd = (dx * fwdX + dz * fwdZ) / len;
      if (localFwd > -0.35) {
        return {
          x: THREE.MathUtils.clamp(localRight * 1.25 + this.turnGlance * 0.3, -1, 1),
          y: THREE.MathUtils.clamp((targetY - (this.pos.y + 0.7)) * 0.35 + this.vel.y * 0.04, -1, 1),
        };
      }
    }

    if (nearCliffEdge) {
      return { x: this.turnGlance, y: -0.75 };
    }

    return {
      x: this.turnGlance,
      y: THREE.MathUtils.clamp(this.vel.y * 0.08, -1, 1),
    };
  }

  private resolveCollisions(dt: number, radius: number, height: number, pushingMove: boolean): void {
    this.grounded = false;
    this.isWallWalking = false;
    this.isPushingBlock = false;

    const pushSpeed = this.currentShape === 'cube' ? 4.6 : 2.1;

    // Move X
    this.pos.x += this.vel.x * dt;
    for (const b of this.runtimeBlocks) {
      if (!b.col.active) continue;
      if (this.overlapsBox(this.pos.x, this.pos.y, this.pos.z, radius, height, b.col)) {
        const halfW = b.col.w / 2 + radius;
        const dx = this.pos.x - b.col.x;
        const signX = dx >= 0 ? 1 : -1;

        if (b.col.kind === 'pushable' && pushingMove && this.grounded) {
          b.col.x -= signX * pushSpeed * dt;
          b.mesh.position.x = b.col.x;
          this.isPushingBlock = true;
        }

        this.pos.x = b.col.x + signX * halfW;
        this.vel.x = 0;

        if (this.currentShape === 'triangle' && b.col.kind === 'wall_climb' && pushingMove) {
          this.isWallWalking = true;
          this.wallNormal.set(signX, 0, 0);
        }
      }
    }

    // Move Z
    this.pos.z += this.vel.z * dt;
    for (const b of this.runtimeBlocks) {
      if (!b.col.active) continue;
      if (this.overlapsBox(this.pos.x, this.pos.y, this.pos.z, radius, height, b.col)) {
        const halfD = b.col.d / 2 + radius;
        const dz = this.pos.z - b.col.z;
        const signZ = dz >= 0 ? 1 : -1;

        if (b.col.kind === 'pushable' && pushingMove && this.grounded) {
          b.col.z -= signZ * pushSpeed * dt;
          b.mesh.position.z = b.col.z;
          this.isPushingBlock = true;
        }

        this.pos.z = b.col.z + signZ * halfD;
        this.vel.z = 0;

        if (this.currentShape === 'triangle' && b.col.kind === 'wall_climb' && pushingMove) {
          this.isWallWalking = true;
          this.wallNormal.set(0, 0, signZ);
        }
      }
    }

    // Move Y
    this.pos.y += this.vel.y * dt;

    // 1 km² Floor plane at y = 0
    if (this.pos.y <= 0) {
      this.pos.y = 0;
      if (this.vel.y < 0) this.vel.y = 0;
      this.grounded = true;
    }

    for (const b of this.runtimeBlocks) {
      if (!b.col.active) continue;
      if (this.overlapsBox(this.pos.x, this.pos.y, this.pos.z, radius * 0.92, height, b.col)) {
        const top = b.col.y + b.col.h / 2;
        const bottom = b.col.y - b.col.h / 2;
        const prevBottom = this.pos.y - this.vel.y * dt;
        if (this.vel.y <= 0 && prevBottom >= top - 0.55) {
          this.pos.y = top;
          this.vel.y = 0;
          this.grounded = true;
        } else if (this.vel.y > 0 && this.pos.y + height - this.vel.y * dt <= bottom + 0.55) {
          this.pos.y = bottom - height;
          this.vel.y = 0;
        }
      }
    }
  }

  private overlapsBox(
    px: number,
    py: number,
    pz: number,
    r: number,
    h: number,
    b: BoxCollider
  ): boolean {
    const minX = b.x - b.w / 2 - r;
    const maxX = b.x + b.w / 2 + r;
    const minZ = b.z - b.d / 2 - r;
    const maxZ = b.z + b.d / 2 + r;
    const minY = b.y - b.h / 2;
    const maxY = b.y + b.h / 2;
    return px > minX && px < maxX && pz > minZ && pz < maxZ && py + h > minY && py < maxY;
  }

  private findGroundBelow(x: number, y: number, z: number): number {
    let highest = 0;
    for (const b of this.runtimeBlocks) {
      if (!b.col.active) continue;
      const top = b.col.y + b.col.h / 2;
      if (
        top <= y + 0.3 &&
        x >= b.col.x - b.col.w / 2 &&
        x <= b.col.x + b.col.w / 2 &&
        z >= b.col.z - b.col.d / 2 &&
        z <= b.col.z + b.col.d / 2
      ) {
        if (top > highest) highest = top;
      }
    }
    return highest;
  }

  private triggerShapeAction(): void {
    if (this.currentShape === 'cube') {
      if (!this.grounded) {
        this.vel.y = -28;
        this.isStomping = true;
      } else {
        this.squashY = 0.62;
        this.isStomping = true;
        soundEngine.playLand(true);
        this.spawnPulseRing(SHAPE_SPECS.cube.colorNum, 3.2);
      }
      // Check pressure plates nearby
      for (const puz of this.runtimePuzzles) {
        if (puz.solved || puz.def.kind !== 'pressure_plate') continue;
        const dist = Math.hypot(this.pos.x - puz.def.x, this.pos.z - puz.def.z);
        if (dist < 2.6 && Math.abs(this.pos.y - puz.def.y) < 2.2) {
          this.solvePuzzle(puz);
        }
      }
    } else if (this.currentShape === 'star') {
      soundEngine.playPulse();
      this.spawnPulseRing(SHAPE_SPECS.star.colorNum, 5.5);
      for (const puz of this.runtimePuzzles) {
        if (puz.solved || puz.def.kind !== 'resonance_crystal') continue;
        const dist = Math.hypot(this.pos.x - puz.def.x, this.pos.z - puz.def.z);
        if (dist < 6.0) {
          this.solvePuzzle(puz);
        }
      }
    } else if (this.currentShape === 'sphere') {
      // Elastic burst roll dash
      this.vel.x += Math.sin(this.facingYaw) * 10;
      this.vel.z += Math.cos(this.facingYaw) * 10;
      this.squashY = 0.78;
      soundEngine.playJump('sphere');
    } else if (this.currentShape === 'triangle') {
      // Quick upward hop
      if (this.grounded || this.isWallWalking) {
        this.vel.y = 11.5;
        this.grounded = false;
        soundEngine.playJump('triangle');
      }
    }
  }

  private solvePuzzle(puz: RuntimePuzzle): void {
    puz.solved = true;
    this.happyBurstTimer = 1.6;
    soundEngine.playPuzzleSolve();

    const target = this.runtimeBlocks.find((b) => b.col.id === puz.def.targetBridgeId);
    if (target) {
      target.col.active = true;
      const mat = target.mesh.material as THREE.MeshToonNodeMaterial;
      mat.opacity = 0.96;
      mat.transparent = false;
    }

    if (puz.pad) {
      puz.pad.position.y = 0.12;
      (puz.pad.material as THREE.MeshToonNodeMaterial).color.setHex(0x47b881);
    }
    if (puz.core) {
      (puz.core.material as THREE.MeshToonNodeMaterial).color.setHex(0xf4c542);
    }

    if (this.runtimePuzzles.every((p) => p.solved)) {
      this.portalUnlocked = true;
      if (this.portalObj) {
        (this.portalObj.disc.material as THREE.MeshBasicNodeMaterial).color.setHex(0x38d399);
        (this.portalObj.halo.material as THREE.MeshToonNodeMaterial).color.setHex(0xf4c542);
      }
    }
    this.emitHud();
  }

  private tryCopyNearby(): boolean {
    let bestShape: ShapeForm | null = null;
    let bestDist = 4.4;

    for (const t of this.runtimeTotems) {
      const d = Math.hypot(this.pos.x - t.def.x, this.pos.z - t.def.z);
      if (d < bestDist && Math.abs(this.pos.y - t.def.y) < 3.0) {
        bestDist = d;
        bestShape = t.def.shape;
      }
    }
    for (const en of this.runtimeEnemies) {
      const d = Math.hypot(this.pos.x - en.x, this.pos.z - en.z);
      if (d < bestDist && Math.abs(this.pos.y - en.y) < 3.0) {
        bestDist = d;
        bestShape = en.def.copyShape;
      }
    }

    if (bestShape) {
      this.happyBurstTimer = 1.1;
      this.setShape(bestShape, true);
      return true;
    }
    return false;
  }

  private updatePuzzlesAndBridges(dt: number): void {
    // Smoothly raise lifting bridges when active
    for (const b of this.runtimeBlocks) {
      if (b.col.kind === 'bridge_lift') {
        const goalY = b.col.active ? b.baseY : b.baseY - 3.6;
        b.col.y = THREE.MathUtils.damp(b.col.y, goalY, 6, dt);
        b.mesh.position.y = b.col.y;
      }
    }

    // Cube standing directly on pressure plate also triggers after brief heavy press
    for (const puz of this.runtimePuzzles) {
      if (puz.def.kind === 'resonance_crystal' && puz.core && puz.ring) {
        puz.core.rotation.y += dt * (puz.solved ? 2.4 : 0.9);
        puz.ring.rotation.x += dt * 1.1;
        puz.ring.rotation.y += dt * 0.7;
      } else if (!puz.solved && puz.def.kind === 'pressure_plate') {
        const dist = Math.hypot(this.pos.x - puz.def.x, this.pos.z - puz.def.z);
        if (
          this.currentShape === 'cube' &&
          this.grounded &&
          dist < 1.8 &&
          Math.abs(this.pos.y - puz.def.y) < 0.8 &&
          this.isStomping
        ) {
          this.solvePuzzle(puz);
        }
      }
    }
  }

  private updateTotems(dt: number): void {
    for (const t of this.runtimeTotems) {
      if (t.emblem) {
        t.emblem.rotation.y += dt * 1.25;
        t.emblem.position.y = 1.62 + Math.sin(this.elapsed * 2.4 + t.def.x) * 0.14;
      }
    }
  }

  private updateEnemies(dt: number): void {
    for (const en of this.runtimeEnemies) {
      const span = en.def.patrolRange;
      if (en.def.patrolAxis === 'x') {
        en.x += en.dir * en.def.speed * dt;
        if (en.x > en.def.startX + span) {
          en.x = en.def.startX + span;
          en.dir = -1;
        } else if (en.x < en.def.startX - span) {
          en.x = en.def.startX - span;
          en.dir = 1;
        }
        en.visual.group.rotation.y = en.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        en.z += en.dir * en.def.speed * dt;
        if (en.z > en.def.startZ + span) {
          en.z = en.def.startZ + span;
          en.dir = -1;
        } else if (en.z < en.def.startZ - span) {
          en.z = en.def.startZ - span;
          en.dir = 1;
        }
        en.visual.group.rotation.y = en.dir > 0 ? 0 : Math.PI;
      }

      if (en.def.kind === 'pyramid_hopper') {
        const hop = Math.abs(Math.sin(this.elapsed * 3.8 + en.phase));
        en.y = en.def.startY + hop * 1.6;
        const sc = 1 + hop * 0.14;
        en.visual.body.scale.set(1 / Math.sqrt(sc), sc, 1 / Math.sqrt(sc));
      } else if (en.def.kind === 'rolling_orb') {
        en.visual.body.rotation.x += en.def.speed * dt * 1.2;
      }

      en.visual.group.position.set(en.x, en.y, en.z);

      // Player collision with enemy
      const distHoriz = Math.hypot(this.pos.x - en.x, this.pos.z - en.z);
      const distVert = Math.abs(this.pos.y - en.y);
      if (distHoriz < 1.35 && distVert < 1.45) {
        if (this.vel.y < -3 && this.pos.y > en.y + 0.75) {
          // Bounce off enemy head!
          this.vel.y = 12.5;
          this.squashY = 1.3;
          soundEngine.playJump(this.currentShape);
        } else if (this.hurtCooldown <= 0) {
          this.damagePlayer(this.pos.x - en.x, this.pos.z - en.z);
        }
      }
    }
  }

  private checkSpikes(): void {
    if (this.hurtCooldown > 0) return;
    for (const sp of this.currentRoom.spikes) {
      const halfW = sp.w / 2 + 0.45;
      const halfD = sp.d / 2 + 0.45;
      if (
        Math.abs(this.pos.x - sp.x) < halfW &&
        Math.abs(this.pos.z - sp.z) < halfD &&
        this.pos.y >= sp.y - 0.2 &&
        this.pos.y < sp.y + 0.9
      ) {
        this.damagePlayer(this.pos.x - sp.x, this.pos.z - sp.z);
        break;
      }
    }
  }

  private damagePlayer(pushX: number, pushZ: number): void {
    this.hurtCooldown = 1.05;
    this.hearts -= 1;
    soundEngine.playHurt();
    this.squashY = 0.54;

    const len = Math.max(0.01, Math.hypot(pushX, pushZ));
    this.vel.set((pushX / len) * 9, 9.5, (pushZ / len) * 9);

    if (this.hearts <= 0) {
      this.resetToSpawn();
    } else {
      this.emitHud();
    }
  }

  private updateSparks(dt: number): void {
    for (const sp of this.runtimeSparks) {
      if (sp.collected) continue;
      sp.mesh.rotation.y += dt * 2.1;
      sp.mesh.position.y = sp.y + Math.sin(this.elapsed * 3 + sp.x) * 0.16;

      const d = Math.hypot(this.pos.x - sp.x, this.pos.z - sp.z);
      if (d < 1.35 && Math.abs(this.pos.y + 0.7 - sp.y) < 1.5) {
        sp.collected = true;
        sp.mesh.visible = false;
        this.happyBurstTimer = 1.0;
        soundEngine.playPickup();
        this.spawnPulseRing(0xf4a236, 2.0);
        this.emitHud();
      }
    }
  }

  private updatePortal(dt: number): void {
    if (!this.portalObj) return;
    if (this.portalUnlocked) {
      this.portalObj.disc.rotation.z += dt * 1.8;
      this.portalObj.halo.rotation.z -= dt * 1.2;
    }

    if (this.portalUnlocked && this.portalCooldown <= 0) {
      const p = this.currentRoom.portal;
      const d = Math.hypot(this.pos.x - p.x, this.pos.z - p.z);
      if (d < 2.2 && Math.abs(this.pos.y - p.y) < 2.5) {
        soundEngine.playPortal();
        this.roomCompletedBanner = true;
        this.emitHud();
        const next = p.nextRoom;
        window.setTimeout(() => {
          if (!this.disposed) this.loadRoom(next);
        }, 1250);
      }
    }
  }

  private updatePulseWaves(dt: number): void {
    for (let i = this.pulseWaves.length - 1; i >= 0; i--) {
      const pw = this.pulseWaves[i];
      pw.age += dt;
      const t = pw.age / pw.maxAge;
      if (t >= 1) {
        this.scene.remove(pw.mesh);
        pw.mesh.geometry.dispose();
        (pw.mesh.material as THREE.Material).dispose();
        this.pulseWaves.splice(i, 1);
      } else {
        const maxR = (pw.mesh.userData.maxRadius as number) || 4;
        const s = 0.5 + t * maxR;
        pw.mesh.scale.setScalar(s);
        (pw.mesh.material as THREE.MeshBasicNodeMaterial).opacity = (1 - t) * 0.85;
      }
    }
  }

  private updateCamera(dt: number): void {
    let targetFov = 54;
    const lookAtY = this.pos.y + 1.1;
    _camTarget.set(this.pos.x, lookAtY, this.pos.z);

    if (this.perspective === 'side25d') {
      targetFov = 36;
      _camDesiredPos.set(this.pos.x, this.pos.y + 3.2, this.pos.z + 24);
    } else if (this.perspective === 'isometric') {
      targetFov = 40;
      const dist = 26;
      const angle = this.cameraYaw + Math.PI / 4;
      _camDesiredPos.set(
        this.pos.x + Math.sin(angle) * dist,
        this.pos.y + 18,
        this.pos.z + Math.cos(angle) * dist
      );
    } else {
      targetFov = 54;
      const dist = 13.5;
      _camDesiredPos.set(
        this.pos.x + Math.sin(this.cameraYaw) * dist,
        this.pos.y + 6.4,
        this.pos.z + Math.cos(this.cameraYaw) * dist
      );
    }

    if (dt >= 1) {
      this.camera.position.copy(_camDesiredPos);
      this.currentFov = targetFov;
    } else {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesiredPos.x, 7.5, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesiredPos.y, 7.5, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesiredPos.z, 7.5, dt);
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 7.0, dt);
    }

    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(_camTarget);
  }

  private findContextHint(): {
    prompt: string | null;
    copyTarget: { shape: ShapeForm; label: string } | null;
  } {
    // Check nearby Copyable Totem or Enemy
    let bestCopy: { shape: ShapeForm; label: string } | null = null;
    let bestDist = 4.4;
    for (const t of this.runtimeTotems) {
      const d = Math.hypot(this.pos.x - t.def.x, this.pos.z - t.def.z);
      if (d < bestDist && Math.abs(this.pos.y - t.def.y) < 3.0) {
        bestDist = d;
        bestCopy = { shape: t.def.shape, label: t.def.label };
      }
    }
    for (const en of this.runtimeEnemies) {
      const d = Math.hypot(this.pos.x - en.x, this.pos.z - en.z);
      if (d < bestDist && Math.abs(this.pos.y - en.y) < 3.0) {
        bestDist = d;
        bestCopy = {
          shape: en.def.copyShape,
          label: `Copiar ${SHAPE_SPECS[en.def.copyShape].name}`,
        };
      }
    }
    if (bestCopy) {
      return { prompt: `Toque em Copiar (E) → ${bestCopy.label}`, copyTarget: bestCopy };
    }

    // Check nearby Puzzle
    for (const puz of this.runtimePuzzles) {
      if (puz.solved) continue;
      const d = Math.hypot(this.pos.x - puz.def.x, this.pos.z - puz.def.z);
      if (d < 5.5) {
        if (puz.def.kind === 'pressure_plate') {
          return {
            prompt:
              this.currentShape === 'cube'
                ? 'Aperte Ação (Shift/F) para Pisar na Placa de Peso!'
                : 'Enigma: Mude para Cubo e use Ação para afundar a placa.',
            copyTarget: null,
          };
        }
        return {
          prompt:
            this.currentShape === 'star'
              ? 'Aperte Ação (Shift/F) para emitir Pulso de Ressonância!'
              : 'Enigma: Mude para Estrela e emita um Pulso no Cristal.',
          copyTarget: null,
        };
      }
    }

    // Check Portal
    const pd = Math.hypot(
      this.pos.x - this.currentRoom.portal.x,
      this.pos.z - this.currentRoom.portal.z
    );
    if (pd < 6.0) {
      return {
        prompt: this.portalUnlocked
          ? 'Portal Aberto! Entre no arco para ir à próxima sala.'
          : 'Resolva os enigmas da sala para abrir o Portal (Ponto B).',
        copyTarget: null,
      };
    }

    return { prompt: null, copyTarget: null };
  }

  private emitHud(): void {
    const solved = this.runtimePuzzles.filter((p) => p.solved).length;
    const collected = this.runtimeSparks.filter((s) => s.collected).length;
    const { prompt, copyTarget } = this.findContextHint();
    this.onHudUpdate({
      roomId: this.currentRoom.id,
      roomTitle: this.currentRoom.title,
      shape: this.currentShape,
      unlockedShapes: Array.from(this.unlockedShapes),
      perspective: this.perspective,
      mood: this.mood,
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      puzzlesSolved: solved,
      puzzlesTotal: this.runtimePuzzles.length,
      sparksCollected: collected,
      sparksTotal: this.runtimeSparks.length,
      playerPos: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      speedMetersPerSec: Math.hypot(this.vel.x, this.vel.z),
      isWallWalking: this.isWallWalking,
      isGliding: this.isGliding,
      contextPrompt: prompt,
      nearbyCopyTarget: copyTarget,
      portalUnlocked: this.portalUnlocked,
      roomCompletedBanner: this.roomCompletedBanner,
    });
  }

  private handleResize = (): void => {
    if (!this.renderer || this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  public dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.animFrameId);
    cancelAnimationFrame(this.animFrameId);
    window.removeEventListener('resize', this.handleResize);
    if (this.playerRig) this.playerRig.dispose();
    if (this.textures) this.textures.dispose();
    if (this.renderer) {
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
      this.renderer.dispose();
    }
  }
}
