import * as THREE from 'three/webgpu';
import { soundEngine } from './audio';
import { logDebug } from './debugEvents';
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
  createShapeSocket,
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
  type EnemyKind,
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
  state: 'patrol' | 'chase' | 'return';
  alertTimer: number;
  stunTimer: number;
  homeX: number;
  homeZ: number;
  vx: number;
  vz: number;
}

/** Per-kind perception & chase tuning for the enemy state machine. */
const ENEMY_AI: Record<EnemyKind, { detect: number; lose: number; chaseSpeed: number }> = {
  cube_sentinel: { detect: 9, lose: 14, chaseSpeed: 4.2 },
  pyramid_hopper: { detect: 11, lose: 16, chaseSpeed: 5.2 },
  rolling_orb: { detect: 12, lose: 18, chaseSpeed: 6.6 },
};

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
  silhouette?: THREE.Mesh;
  emblem?: THREE.Object3D;
  rejectCd?: number;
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
const _leadGoal = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

export class GameEngine {
  private container: HTMLElement;
  private renderer!: THREE.WebGPURenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private keyLight!: THREE.DirectionalLight;
  private textures!: ProceduralTextureSet;
  private spikeGlints: THREE.Mesh[] = [];
  private spikeEnvTex: THREE.Texture | null = null;
  private spikeEnvRT: { texture: THREE.Texture; dispose(): void } | null = null;
  private spikeGlintTime = 0;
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
  private currentRoom: RoomDefinition = ROOMS.room0_vazio;
  private runtimeBlocks: RuntimeBlock[] = [];
  private runtimeEnemies: RuntimeEnemy[] = [];
  private runtimeTotems: RuntimeTotem[] = [];
  private runtimePuzzles: RuntimePuzzle[] = [];
  private runtimeSparks: RuntimeSpark[] = [];
  private portalObj: { group: THREE.Group; disc: THREE.Mesh; halo: THREE.Mesh } | null = null;
  private portalUnlocked = false;
  private roomCompletedBanner = false;
  private portalCooldown = 0;
  private secretDoorOpen = false;

  // ── Developer / debug state (driven by the DEV menu) ──
  private pendingRoom: RoomId | null = null;
  private godMode = false;
  private noclip = false;
  private timeScale = 1;
  private speedMult = 1;
  private jumpMult = 1;
  private gravityMult = 1;
  private enemiesFrozen = false;
  private debugCollidersVisible = false;
  private debugSensorsVisible = false;
  private debugColliderGroup = new THREE.Group();
  private debugSensorGroup = new THREE.Group();
  private debugColliderWires: THREE.Object3D[] = [];
  private debugSensorWires: THREE.Object3D[] = [];
  private playerWire: THREE.LineSegments | null = null;
  private fogPreset: THREE.Fog | null = null;
  private fovOverride: number | null = null;
  private camDistOverride: number | null = null;
  private fpsEma = 60;
  private shakeAmp = 0;
  private insertAnim: {
    puz: RuntimePuzzle;
    t: number;
    phase: 'detect' | 'align' | 'hover' | 'insert' | 'seated' | 'activated' | 'out';
    startPos: THREE.Vector3;
  } | null = null;
  private insertPush = 0;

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
  private jumpCutUsed = true;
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
  private cameraPitch = 0.374; // orbit elevation (rad): slightly above, looking down
  private camManualTimer = 0; // seconds until the auto-follow may take over
  private camArm = 14.5; // smoothed collision-arm length
  private camLead = new THREE.Vector3(); // smoothed look-ahead lead
  private camLook = new THREE.Vector3(0, 1.1, 0); // smoothed lookAt target
  private camLogT = 0; // telemetry cadence
  private currentFov = 54;

  // Live Input
  private input: InputState = {
    moveX: 0,
    moveY: 0,
    jumpPressed: false,
    jumpHeld: false,
    actionPressed: false,
    copyPressed: false,
    crouchHeld: false,
    cameraYawDelta: 0,
    cameraPitchDelta: 0,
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
    this.fogPreset = new THREE.Fog(skyColor, 140, 560);
    this.scene.fog = this.fogPreset;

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

    // Warm PMREM environment so the chrome spike needles reflect the anime sky
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.spikeEnvRT = pmrem.fromEquirectangular(this.textures.spikeEnvEquirect);
      this.spikeEnvTex = this.spikeEnvRT.texture;
      pmrem.dispose();
    } catch {
      this.spikeEnvTex = null;
      logDebug('PMREM indisponível — espinhos cromados em modo sem reflexo');
    }

    this.setupGlobalLighting();
    this.setupPlayer();

    this.roomGroup = new THREE.Group();
    this.scene.add(this.roomGroup);

    // Dev-debug visualization layers (wireframes toggled from the DEV menu)
    this.scene.add(this.debugColliderGroup, this.debugSensorGroup);
    this.playerWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0xffe066 })
    );
    this.playerWire.visible = false;
    this.debugColliderGroup.add(this.playerWire);

    this.loadRoom(this.pendingRoom ?? 'room0_vazio');
    this.pendingRoom = null;

    window.addEventListener('resize', this.handleResize);
    this.lastTimestamp = performance.now();
    this.emitHud();

    const loop = (now: number) => {
      if (this.disposed) return;
      const rawDt = (now - this.lastTimestamp) / 1000;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      this.lastTimestamp = now;
      if (rawDt > 0.0001) this.fpsEma += (1 / rawDt - this.fpsEma) * 0.06;
      this.update(dt * this.timeScale);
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
    // Guard: may be called before async init finishes (e.g. ?room= URL param)
    if (!this.roomGroup) {
      this.pendingRoom = roomId;
      return;
    }
    const def = ROOMS[roomId];
    this.currentRoom = def;
    logDebug(`Sala carregada · ${def.title}`);

    while (this.roomGroup.children.length > 0) {
      this.roomGroup.remove(this.roomGroup.children[0]);
    }
    this.runtimeBlocks = [];
    for (const g of this.spikeGlints) (g.material as THREE.Material).dispose();
    this.spikeGlints = [];
    this.runtimeEnemies = [];
    this.runtimeTotems = [];
    this.runtimePuzzles = [];
    this.runtimeSparks = [];
    this.portalObj = null;
    this.portalUnlocked = false;
    this.roomCompletedBanner = false;
    this.portalCooldown = 1.2;
    this.secretDoorOpen = false;
    this.insertAnim = null;
    this.insertPush = 0;

    // 1 km² (1000m x 1000m) Sunlit Sandstone Floor
    const floorSize = def.worldHalfExtent * 2;
    // Keep the 10m tile grid correct regardless of room size (1000m → 160m rooms)
    this.textures.floorGridTex.repeat.set(floorSize / 10, floorSize / 10);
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

      if (col.kind === 'monolith' || col.kind === 'secret_door') {
        // Samakaka cap ring: distant monolith landmarks & the heavy secret door slab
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

        if (col.kind === 'secret_door') {
          // Two heavy bronze bands across the sliding stone slab
          const bandMat = createAnimeToonMaterial({
            color: 0xffffff,
            gradientMap: this.textures.toonGradientTex,
            map: this.textures.samakakaTrimTex,
            rimColor: 0xe5a93c,
            rimStrength: 0.22,
          });
          const bandGeo = new THREE.BoxGeometry(col.w * 1.04, 0.55, col.d * 1.1);
          const bandA = new THREE.Mesh(bandGeo, bandMat);
          bandA.position.y = -col.h * 0.3;
          addAnimeOutline(bandA, 1.03, 0x241c14);
          const bandB = bandA.clone();
          bandB.position.y = col.h * 0.3;
          mesh.add(bandA, bandB);
        }
      } else {
        addAnimeOutline(mesh, 1.018, 0x261d17);
      }

      this.roomGroup.add(mesh);
      this.runtimeBlocks.push({
        col: { ...col, y: startY },
        mesh,
        baseY: col.y,
      });
    });

    // Build Spikes — PBR chrome needles + hazard-stripe platform (concept art approved)
    def.spikes.forEach((sp) => {
      const platH = sp.platH ?? 0.16;
      const cluster = createSpikeCluster(
        sp.w,
        sp.d,
        sp.countX,
        sp.countZ,
        this.textures,
        this.spikeEnvTex,
        platH
      );
      cluster.position.set(sp.x, sp.y, sp.z);
      cluster.traverse((o) => {
        if (o.userData.glint) this.spikeGlints.push(o as THREE.Mesh);
      });
      this.roomGroup.add(cluster);

      // Solid column body (transparent proxy) so the stone can't be walked through
      if (platH >= 0.5) {
        const proxy = new THREE.Mesh(
          new THREE.BoxGeometry(sp.w, platH, sp.d),
          createAnimeToonMaterial({
            color: 0xffffff,
            gradientMap: this.textures.toonGradientTex,
            transparent: true,
            opacity: 0,
          })
        );
        (proxy.material as THREE.Material).depthWrite = false;
        proxy.position.set(sp.x, sp.y - platH / 2, sp.z);
        this.roomGroup.add(proxy);
        this.runtimeBlocks.push({
          col: {
            id: `${sp.id}_col`,
            kind: 'block',
            x: sp.x,
            y: sp.y - platH / 2,
            z: sp.z,
            w: sp.w,
            h: platH,
            d: sp.d,
            color: 0xcfc6b8,
            active: true,
          },
          mesh: proxy,
          baseY: sp.y - platH / 2,
        });
      }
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
        state: 'patrol',
        alertTimer: 0,
        stunTimer: 0,
        homeX: en.startX,
        homeZ: en.startZ,
        vx: 0,
        vz: 0,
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
        this.runtimePuzzles.push({ def: puz, solved: false, group, pad, rejectCd: 0 });
      } else if (puz.kind === 'shape_socket') {
        // ── Buraco-chave: a REAL hole through a wall; the matching shape
        // physically inserts into the cavity like a key (cinematic in update)
        const { group, silhouette, emblem } = createShapeSocket(
          puz.requiredShape,
          this.textures
        );
        group.position.set(puz.x, puz.y, puz.z);
        this.roomGroup.add(group);
        this.runtimePuzzles.push({
          def: puz,
          solved: false,
          group,
          silhouette,
          emblem,
          rejectCd: 0,
        });

        // Orient the wall so the hole faces the player's approach
        const ry = puz.ry ?? 0;
        group.rotation.y = ry;

        // The wall slab itself is solid: wrong shapes bump into it.
        // AABB collider (±90° walls swap their footprint).
        const turned = Math.abs(Math.sin(ry)) > 0.5;
        const col: BoxCollider = {
          id: `sock_${puz.id}`,
          x: puz.x,
          y: puz.y,
          z: puz.z,
          w: turned ? 0.6 : 3.4,
          h: 3.4,
          d: turned ? 3.4 : 0.6,
          kind: 'block',
          active: true,
        };
        // Invisible proxy carries the debug wireframe (world-aligned AABB)
        const proxy = new THREE.Mesh(
          new THREE.BoxGeometry(col.w, col.h, col.d),
          createAnimeToonMaterial({
            color: 0x8a7a66,
            gradientMap: this.textures.toonGradientTex,
            transparent: true,
            opacity: 0,
          })
        );
        (proxy.material as THREE.Material).depthWrite = false;
        proxy.position.set(puz.x, puz.y, puz.z);
        this.roomGroup.add(proxy);
        this.runtimeBlocks.push({ col, mesh: proxy, baseY: col.y });
      } else {
        const { group, core, ring } = createResonanceCrystal(this.textures);
        group.position.set(puz.x, puz.y, puz.z);
        this.roomGroup.add(group);
        this.runtimePuzzles.push({ def: puz, solved: false, group, core, ring, rejectCd: 0 });
      }
    });

    // Build Collectible Sparks
    def.sparks.forEach((sp) => {
      const mesh = createSparkOrb(this.textures);
      mesh.position.set(sp.x, sp.y, sp.z);
      this.roomGroup.add(mesh);
      this.runtimeSparks.push({ ...sp, collected: false, mesh });
    });

    // Build Exit Portal (Ponto B) — optional: empty test rooms have none
    if (def.portal) {
      this.portalObj = createExitPortal(this.textures);
      this.portalObj.group.position.set(def.portal.x, def.portal.y, def.portal.z);
      this.roomGroup.add(this.portalObj.group);
    } else {
      this.portalObj = null;
    }

    // Rooms with neither puzzles nor a secret door start with an open portal
    if (def.puzzles.length === 0 && !def.secretDoor) {
      this.setPortalUnlockedVisual();
    }

    // Reset Player at Ponto A
    this.pos.set(def.spawn.x, def.spawn.y + 0.5, def.spawn.z);
    this.vel.set(0, 0, 0);
    this.hearts = this.maxHearts;
    this.facingYaw = Math.PI;
    this.cameraYaw = 0;
    this.cameraPitch = 0.374;
    this.camManualTimer = 0;
    this.camArm = 14.5;
    this.camLead.set(0, 0, 0);
    this.camLook.set(0, 1.1, 0);
    this.isWallWalking = false;
    this.isGliding = false;
    this.isStomping = false;
    this.facialController.reset();
    this.mood = 'calm';

    // Snap camera immediately on room load
    this.updateCamera(1);
    this.rebuildDebugVisuals();
    this.emitHud();
  }

  public setInput(partial: Partial<InputState>): void {
    if (partial.moveX !== undefined) this.input.moveX = partial.moveX;
    if (partial.moveY !== undefined) this.input.moveY = partial.moveY;
    if (partial.jumpPressed) this.input.jumpPressed = true;
    if (partial.jumpHeld !== undefined) this.input.jumpHeld = partial.jumpHeld;
    if (partial.actionPressed) this.input.actionPressed = true;
    if (partial.copyPressed) this.input.copyPressed = true;
    if (partial.crouchHeld !== undefined) this.input.crouchHeld = partial.crouchHeld;
    if (partial.cameraYawDelta !== undefined) {
      this.cameraYaw += partial.cameraYawDelta;
      this.camManualTimer = 3; // manual control pauses the auto-follow
    }
    if (partial.cameraPitchDelta !== undefined) {
      this.cameraPitch = THREE.MathUtils.clamp(
        this.cameraPitch + partial.cameraPitchDelta,
        0.12,
        1.05
      );
      this.camManualTimer = 3;
    }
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
      logDebug(`Molde → ${SHAPE_SPECS[shape].name}`);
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
    logDebug('Reinício no Ponto A');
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

  private addShake(amp: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
  }

  /**
   * 🔑 Socket-fitting state machine (shape sorter) — "a bola flutua, entra e
   * encaixa":
   *   DETECTED  → recognition beat: rim shimmer + soft chime
   *   ALIGNING  → magnetic lift: floats off the ground onto the hole's axis
   *   FLOATING  → hovers at hole height, drifting toward the opening
   *   INSERTING → glides straight THROUGH the opening into the cavity
   *   SEATED    → heavy impact: snap + ting + thud + rings + shake
   *   ACTIVATED → mechanism engages once (bridge/portal), rim locks gold,
   *               emblem drops into the hole
   *   out       → floats back out along the axis and gently descends
   * Invalid shapes never enter this sequence (front-face gate in update).
   */
  private driveInsertAnim(dt: number, spec: (typeof SHAPE_SPECS)[ShapeForm]): void {
    const a = this.insertAnim;
    if (!a) return;
    a.t += dt;
    const puz = a.puz;

    const ry = puz.def.ry ?? 0;
    const fx = Math.sin(ry);
    const fz = Math.cos(ry);
    // Enter from whichever side the player stands on (both faces work)
    const side0 = (a.startPos.x - puz.def.x) * fx + (a.startPos.z - puz.def.z) * fz;
    const dir = side0 >= 0 ? 1 : -1;
    const holeYaw = Math.atan2(-fx * dir, -fz * dir); // facing INTO the wall
    const axisX = puz.def.x + fx * 1.6 * dir; // axis point on the player's side
    const axisZ = puz.def.z + fz * 1.6 * dir;
    const groundY = this.findGroundBelow(axisX, puz.def.y + 0.8, axisZ);
    const floorY = Number.isFinite(groundY) ? groundY : a.startPos.y;
    const hoverY = puz.def.y - spec.halfHeight; // body centred on the opening
    const hoverX = puz.def.x + fx * 1.25 * dir;
    const hoverZ = puz.def.z + fz * 1.25 * dir;
    const seatX = puz.def.x - fx * 0.06 * dir; // snug inside the tunnel
    const seatZ = puz.def.z - fz * 0.06 * dir;
    const seatY = hoverY; // insertion is a pure glide along the axis
    const sil = puz.silhouette;

    if (a.phase === 'detect') {
      // 🔍 Recognition: the rim shimmers while the shape is identified
      const p = THREE.MathUtils.clamp(a.t / 0.2, 0, 1);
      if (sil) sil.scale.setScalar(1 + Math.sin(p * Math.PI) * 0.1);
      this.squashY = 1.0;
      if (p >= 1) {
        if (sil) sil.scale.setScalar(1);
        a.phase = 'align';
        a.t = 0;
        soundEngine.playPickup(); // magnetic lift cue
        this.spawnPulseRing(
          SHAPE_SPECS[puz.def.requiredShape].colorNum,
          1.4,
          new THREE.Vector3(puz.def.x, puz.def.y, puz.def.z)
        );
      }
    } else if (a.phase === 'align') {
      // 🧲 Magnetic lift: FLOAT off the ground up to the hole's axis
      const p = THREE.MathUtils.clamp(a.t / 0.42, 0, 1);
      const e = p * p * (3 - 2 * p);
      this.pos.x = THREE.MathUtils.lerp(a.startPos.x, axisX, e);
      this.pos.y = THREE.MathUtils.lerp(a.startPos.y, hoverY, e) + Math.sin(p * Math.PI) * 0.15;
      this.pos.z = THREE.MathUtils.lerp(a.startPos.z, axisZ, e);
      const targetYaw = Math.atan2(puz.def.x - this.pos.x, puz.def.z - this.pos.z);
      const dy =
        (((targetYaw - this.facingYaw + Math.PI) % (Math.PI * 2)) + Math.PI * 2) %
          (Math.PI * 2) -
        Math.PI;
      this.facingYaw += dy * (1 - Math.exp(-12 * dt));
      this.squashY = THREE.MathUtils.lerp(1.0, 1.06, e);
      if (p >= 1) {
        a.phase = 'hover';
        a.t = 0;
      }
    } else if (a.phase === 'hover') {
      // ⭐ FLOAT at hole height, drifting in — alignment beat
      const p = THREE.MathUtils.clamp(a.t / 0.28, 0, 1);
      const e = p * p * (3 - 2 * p);
      this.pos.x = THREE.MathUtils.lerp(axisX, hoverX, e);
      this.pos.z = THREE.MathUtils.lerp(axisZ, hoverZ, e);
      this.pos.y = hoverY + Math.sin(a.t * 11) * 0.045; // gentle hover bob
      this.facingYaw = holeYaw;
      this.squashY = THREE.MathUtils.lerp(1.06, 1.0, e);
      if (sil) sil.scale.setScalar(1 + Math.sin(a.t * 18) * 0.05);
      if (p >= 1) {
        if (sil) sil.scale.setScalar(1);
        a.phase = 'insert';
        a.t = 0;
        soundEngine.playInsertSlide(); // material slide into the opening
      }
    } else if (a.phase === 'insert') {
      // 🔑 INSERTING: glide straight through the opening into the cavity —
      // no teleport: continuous motion along the hole's axis, snug squash
      const p = THREE.MathUtils.clamp(a.t / 0.45, 0, 1);
      const e = p * p * (3 - 2 * p);
      this.pos.x = seatX;
      this.pos.y = seatY;
      this.pos.z = THREE.MathUtils.lerp(hoverZ, seatZ, e);
      this.facingYaw = holeYaw;
      this.squashY = THREE.MathUtils.lerp(1.0, 0.85, e); // compresses into the fit
      if (p >= 1) {
        a.phase = 'seated';
        a.t = 0;
        // 💥 SEATED: heavy impact — snap + metallic ting + thud + rings + shake
        soundEngine.playSnap();
        soundEngine.playLockTing();
        soundEngine.playLand(true);
        this.spawnPulseRing(
          SHAPE_SPECS[puz.def.requiredShape].colorNum,
          3.6,
          new THREE.Vector3(puz.def.x, puz.def.y, puz.def.z)
        );
        this.spawnPulseRing(0xd9c6a8, 1.8, new THREE.Vector3(puz.def.x, puz.def.y, puz.def.z));
        this.addShake(0.2);
        this.happyBurstTimer = 1.8;
        logDebug(`💥 Sentado no encaixe — ${SHAPE_SPECS[puz.def.requiredShape].name}`);
      }
    } else if (a.phase === 'seated') {
      // Impact compress → settle in the resting position
      const p = THREE.MathUtils.clamp(a.t / 0.24, 0, 1);
      this.squashY = 0.85 - Math.sin(Math.min(1, a.t / 0.16) * Math.PI) * 0.17;
      this.facingYaw = holeYaw;
      if (p >= 1) {
        a.phase = 'activated';
        a.t = 0;
        this.solvePuzzle(puz); // 🔓 mechanism engages exactly once
        this.addShake(0.14);
        logDebug(`🔐 Mecanismo ativado por ${SHAPE_SPECS[puz.def.requiredShape].name}`);
      }
    } else if (a.phase === 'activated') {
      // ⚙️ The mechanism responds (bridge/portal) while the shape rests
      this.squashY = 0.86 + Math.sin(a.t * 8) * 0.03; // breathing
      this.facingYaw = holeYaw + 0.3 * Math.min(1, a.t * 3);
      if (a.t >= 0.55) {
        a.phase = 'out';
        a.t = 0;
      }
    } else {
      // 🕊 FLOAT OUT: glide back along the axis, then gently descend
      const p = THREE.MathUtils.clamp(a.t / 0.55, 0, 1);
      if (p < 0.55) {
        const q = p / 0.55;
        const e = q * q * (3 - 2 * q);
        this.pos.x = THREE.MathUtils.lerp(seatX, axisX, e);
        this.pos.y = hoverY;
        this.pos.z = THREE.MathUtils.lerp(seatZ, axisZ, e);
        this.facingYaw = holeYaw + THREE.MathUtils.lerp(0.3, 0, e);
        this.squashY = THREE.MathUtils.lerp(0.86, 1.05, e);
      } else {
        const q = (p - 0.55) / 0.45;
        const e = q * q * (3 - 2 * q);
        this.pos.x = axisX;
        this.pos.y = THREE.MathUtils.lerp(hoverY, floorY, e);
        this.pos.z = axisZ;
        this.squashY = THREE.MathUtils.lerp(1.05, 1.0, e);
      }
      if (p >= 1) {
        this.insertAnim = null;
        this.vel.set(0, 0, 0);
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpCutUsed = true;
        return;
      }
    }

    // ── Drive the clay rig & reactive face during the cinematic
    this.playerRig.root.position.copy(this.pos);
    this.playerRig.root.rotation.y = this.facingYaw;
    const xzScale = 1 / Math.sqrt(Math.max(0.4, this.squashY));
    this.playerRig.bodyHolder.scale.set(xzScale, this.squashY, xzScale);
    const glideMat = this.playerRig.glideRing.material as THREE.MeshBasicNodeMaterial;
    glideMat.opacity = THREE.MathUtils.damp(glideMat.opacity, 0, 12, dt);
    this.playerRig.setActiveForm(this.currentShape, 1);

    const exertion =
      a.phase === 'insert' || a.phase === 'seated'
        ? 1.0
        : a.phase === 'align' || a.phase === 'hover'
          ? 0.4
          : a.phase === 'detect'
            ? 0.15
            : 0.1;
    const faceState = this.facialController.update(
      {
        dt,
        time: this.elapsed,
        hearts: this.hearts,
        maxHearts: this.maxHearts,
        grounded: false,
        velY: 0,
        horizSpeed: 0,
        isPushingBlock: false,
        isWallWalking: false,
        isStomping: false,
        isGliding: false,
        hurtCooldown: 0,
        happyBurstTimer: this.happyBurstTimer,
        jumpStartTimer: 0,
        landTimer: 0,
        idleTimer: 0,
        tiredTimer: 0,
        exertion, // effort while inserting, focused while floating
        threatKind: null,
        nearCliffEdge: false,
        gazeTargetX: 0,
        gazeTargetY: a.phase === 'align' || a.phase === 'hover' || a.phase === 'insert' ? 0 : -0.1,
      },
      this.squashY
    );
    this.mood = faceState.mood;
    this.playerRig.updateExpression(faceState);

    // Contact shadow fades while floating, follows on the ground
    const shadowY = this.findGroundBelow(this.pos.x, this.pos.y + 0.1, this.pos.z);
    this.contactShadow.position.set(this.pos.x, shadowY + 0.03, this.pos.z);
    const shadowMat = this.contactShadow.material as THREE.MeshBasicNodeMaterial;
    const airborne = a.phase === 'align' || a.phase === 'hover' || a.phase === 'insert' || a.phase === 'seated' || a.phase === 'activated';
    shadowMat.opacity = THREE.MathUtils.damp(shadowMat.opacity, airborne ? 0.18 : 0.55, 8, dt);
  }

  private spawnPulseRing(hexColor: number, maxRadius = 4.8, origin?: THREE.Vector3): void {
    const geo = new THREE.RingGeometry(0.45, 0.72, 32);
    const mat = new THREE.MeshBasicNodeMaterial({
      color: hexColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    if (origin) mesh.position.copy(origin);
    else mesh.position.set(this.pos.x, this.pos.y + 0.45, this.pos.z);
    mesh.userData.maxRadius = maxRadius;
    this.scene.add(mesh);
    this.pulseWaves.push({ mesh, age: 0, maxAge: 0.48 });
  }

  private update(dt: number): void {
    this.elapsed += dt;

    // ── Self-heal: a single NaN anywhere would blank the whole render
    // (NaN camera matrix → only the clear colour survives). Reset safely.
    if (!Number.isFinite(this.pos.x) || !Number.isFinite(this.pos.y) || !Number.isFinite(this.pos.z)) {
      const sp = this.currentRoom.spawn;
      this.pos.set(sp.x, sp.y + 0.5, sp.z);
      this.vel.set(0, 0, 0);
      logDebug('⚠️ pos NaN → respawn no Ponto A');
    }
    if (!Number.isFinite(this.vel.x) || !Number.isFinite(this.vel.y) || !Number.isFinite(this.vel.z)) {
      this.vel.set(0, 0, 0);
      logDebug('⚠️ vel NaN → zerada');
    }
    if (!Number.isFinite(this.cameraYaw) || !Number.isFinite(this.cameraPitch) || !Number.isFinite(this.camArm)) {
      this.cameraYaw = 0;
      this.cameraPitch = 0.374;
      this.camArm = 14.5;
      logDebug('⚠️ câmara NaN → reset');
    }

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

    // 🔑 Key-insertion cinematic (shape sorter): the matching shape slides
    // into the hole, locks the mechanism, then ejects back out.
    if (this.insertAnim) {
      this.driveInsertAnim(dt, spec);
      this.updatePulseWaves(dt); // rings spawned by the cinematic must animate & dispose
      this.updateCamera(dt);
      // Cinematic push-in toward the hole during the insertion
      this.insertPush = THREE.MathUtils.damp(
        this.insertPush,
        this.insertAnim.phase === 'out' ? 0 : 6.5,
        5,
        dt
      );
      if (this.insertPush > 0.05) {
        this.camera.fov = this.currentFov - this.insertPush;
        this.camera.updateProjectionMatrix();
      }
      this.hudEmitTimer += dt;
      if (this.hudEmitTimer >= 0.08) {
        this.hudEmitTimer = 0;
        this.emitHud();
      }
      return;
    }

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
    const accel = this.grounded ? 17 : 9.5;
    const targetVx = moveWorldX * spec.speed * this.speedMult;
    const targetVz = moveWorldZ * spec.speed * this.speedMult;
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
      this.jumpCutUsed = true;
    } else if (this.coyoteTimer > 0) {
      this.coyoteTimer -= dt;
    }

    // Jump execution (ground / wall-jump / star double-jump)
    if (this.jumpBufferTimer > 0) {
      if (this.isWallWalking) {
        this.vel.y = spec.jumpForce * 0.96 * this.jumpMult;
        this.vel.x += this.wallNormal.x * 10.5;
        this.vel.z += this.wallNormal.z * 10.5;
        this.isWallWalking = false;
        this.squashY = 1.32;
        this.jumpStartTimer = 0.14;
        this.landTimer = 0;
        this.jumpBufferTimer = 0;
        soundEngine.playJump(this.currentShape);
      } else if (this.coyoteTimer > 0) {
        this.vel.y = spec.jumpForce * this.jumpMult;
        this.jumpCutUsed = false;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.squashY = 1.34;
        this.jumpStartTimer = 0.14;
        this.landTimer = 0;
        this.jumpBufferTimer = 0;
        soundEngine.playJump(this.currentShape);
      } else if (this.airJumpsLeft > 0) {
        this.vel.y = spec.jumpForce * 0.9 * this.jumpMult;
        this.jumpCutUsed = false;
        this.airJumpsLeft -= 1;
        this.squashY = 1.28;
        this.jumpStartTimer = 0.14;
        this.landTimer = 0;
        this.jumpBufferTimer = 0;
        this.spawnPulseRing(SHAPE_SPECS.star.colorNum, 2.2);
        soundEngine.playJump('star');
      }
    }

    // Variable jump height: releasing jump early cuts the rise short
    if (
      !this.noclip &&
      !this.isWallWalking &&
      !this.input.jumpHeld &&
      this.vel.y > 0 &&
      !this.jumpCutUsed
    ) {
      this.vel.y *= 0.45;
      this.jumpCutUsed = true;
    }

    if (this.noclip) {
      // Dev fly mode: hold Space to rise, Ctrl to sink, pass through all geometry
      const fly = (this.input.jumpHeld ? 1 : 0) - (this.input.crouchHeld ? 1 : 0);
      this.vel.y = THREE.MathUtils.damp(this.vel.y, fly * 16, 9, dt);
      this.pos.x += this.vel.x * dt;
      this.pos.y += this.vel.y * dt;
      this.pos.z += this.vel.z * dt;
      this.grounded = false;
      this.isWallWalking = false;
      this.isGliding = false;
    } else {
      // Gravity & Star Glide
      if (this.isWallWalking) {
        // Triangle climbs smoothly upward when pushing forward/holding jump
        const climbInput = Math.max(0, mag) + (this.input.jumpHeld ? 0.85 : 0);
        this.vel.y = climbInput > 0.15 ? 7.8 : -1.2;
      } else {
        const gravity = -34 * spec.gravityScale * this.gravityMult;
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
        this.addShake(heavy ? 0.15 : 0.05);
        if (this.isStomping) {
          this.spawnPulseRing(SHAPE_SPECS.cube.colorNum, 3.6);
        } else {
          // Soft dust puff on landing
          this.spawnPulseRing(0xd9c6a8, heavy ? 2.1 : 1.3);
        }
        this.isStomping = false;
      }
    }

    // World 1 km² bounds clamp (±495m)
    const bound = this.currentRoom.worldHalfExtent - 4;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -bound, bound);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -bound, bound);

    // Update Puzzles, Bridges, Totems, Enemies, Sparks, Portal
    this.updatePuzzlesAndBridges(dt);
    this.updateSecretDoor(dt);
    this.updateTotems(dt);
    if (!this.enemiesFrozen) this.updateEnemies(dt);
    this.checkSpikes();
    this.updateSparks(dt);
    this.updatePortal(dt);
    this.updatePulseWaves(dt);
    this.updateSpikeGlints(dt);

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

    // Dev: player collider wireframe follows the body
    if (this.playerWire && this.debugCollidersVisible) {
      const wh = spec.halfHeight * 2;
      this.playerWire.scale.set(spec.radius * 2, wh, spec.radius * 2);
      this.playerWire.position.set(this.pos.x, this.pos.y + wh / 2, this.pos.z);
    }

    // Keep Directional Sun Shadow Frustum centered around player across the 1 km² room
    this.keyLight.position.set(this.pos.x + 26, this.pos.y + 42, this.pos.z + 22);
    this.keyLight.target.position.copy(this.pos);

    // Diagnostics: camera/player state once per second (shown on-screen)
    this.camLogT += dt;
    if (this.camLogT >= 1) {
      this.camLogT = 0;
      const c = this.camera.position;
      logDebug(
        `📷 cam(${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)}) · look(${this.camLook.x.toFixed(1)},${this.camLook.y.toFixed(1)},${this.camLook.z.toFixed(1)}) · pos(${this.pos.x.toFixed(1)},${this.pos.y.toFixed(1)},${this.pos.z.toFixed(1)}) · vy ${this.vel.y.toFixed(1)} · filhos ${this.roomGroup.children.length} · fps ${this.fpsEma.toFixed(0)}`
      );
    }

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
    // Snapshot last frame's grounded state: this.grounded is reset below, but the
    // pushable-block branches need to know the player was standing on something.
    const prevGrounded = this.grounded;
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

        if (b.col.kind === 'pushable' && pushingMove && prevGrounded) {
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

        if (b.col.kind === 'pushable' && pushingMove && prevGrounded) {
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
        this.vel.y = 11.5 * this.jumpMult;
        this.grounded = false;
        soundEngine.playJump('triangle');
      }
    }
  }

  private solvePuzzle(puz: RuntimePuzzle): void {
    if (puz.solved) return; // trigger exactly once
    puz.solved = true;
    this.happyBurstTimer = 1.6;
    soundEngine.playPuzzleSolve();
    logDebug(`Enigma resolvido · ${puz.def.label}`);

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
    if (puz.def.kind === 'shape_socket' && puz.silhouette) {
      // Mechanism engaged: the hole's rim locks gold
      (puz.silhouette.material as THREE.MeshToonNodeMaterial).color.setHex(0xf4c542);
    }

    if (this.runtimePuzzles.every((p) => p.solved)) {
      this.setPortalUnlockedVisual();
    }
    this.emitHud();
  }

  /** Turns the exit portal cyan/gold and marks it usable. */
  private setPortalUnlockedVisual(): void {
    this.portalUnlocked = true;
    if (this.portalObj) {
      (this.portalObj.disc.material as THREE.MeshBasicNodeMaterial).color.setHex(0x38d399);
      (this.portalObj.halo.material as THREE.MeshToonNodeMaterial).color.setHex(0xf4c542);
    }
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
      } else if (puz.def.kind === 'shape_socket') {
        // ── Encaixe perfeito: ONLY the matching shape completes the socket
        if (puz.emblem) {
          if (puz.solved) {
            // The mini-shape drops into the hole and locks there
            puz.emblem.position.y = THREE.MathUtils.damp(puz.emblem.position.y, 0.02, 7, dt);
            puz.emblem.position.z = THREE.MathUtils.damp(puz.emblem.position.z, 0.08, 7, dt);
            puz.emblem.rotation.y += dt * 0.7;
          } else {
            puz.emblem.rotation.y += dt * 1.6;
            puz.emblem.position.y = 2.15 + Math.sin(this.elapsed * 2.6 + puz.def.x) * 0.12;
          }
        }

        if (!puz.solved) {
          if ((puz.rejectCd ?? 0) > 0) puz.rejectCd = (puz.rejectCd ?? 0) - dt;
          // Only the FRONT face of the wall counts: face up to the hole first
          const ry = puz.def.ry ?? 0;
          const fx = Math.sin(ry);
          const fz = Math.cos(ry);
          const dx = this.pos.x - puz.def.x;
          const dz = this.pos.z - puz.def.z;
          const side = dx * fx + dz * fz; // signed distance to the wall face
          const lat = Math.sqrt(Math.max(0, dx * dx + dz * dz - side * side));
          // BOTH faces work: approach from either side of the wall
          const onFace =
            Math.abs(side) > 0.7 &&
            Math.abs(side) < 3.2 &&
            lat < 1.7 &&
            Math.abs(this.pos.y + 0.7 - puz.def.y) < 2.0;
          if (onFace) {
            if (this.currentShape === puz.def.requiredShape) {
              // 🔑 Exact match → start the key-insertion cinematic
              if (!this.insertAnim) {
                this.insertAnim = { puz, t: 0, phase: 'detect', startPos: this.pos.clone() };
                this.input.jumpPressed = false;
                this.input.actionPressed = false;
                this.input.copyPressed = false;
                this.vel.set(0, 0, 0);
                this.grounded = false;
                soundEngine.playDetectChime(); // 🔍 recognition shimmer
                logDebug(
                  `🔍 Forma reconhecida — ${SHAPE_SPECS[puz.def.requiredShape].name} alinha com o buraco`
                );
              }
            } else if ((puz.rejectCd ?? 0) <= 0) {
              // ✗ Wrong shape: thunk + red flash + gentle push-back (no completion)
              puz.rejectCd = 0.7;
              soundEngine.playReject();
              this.spawnPulseRing(0xe63946, 1.5, new THREE.Vector3(puz.def.x, puz.def.y, puz.def.z));
              const rx = this.pos.x - puz.def.x;
              const rz = this.pos.z - puz.def.z;
              const rl = Math.max(0.01, Math.hypot(rx, rz));
              this.vel.x = (rx / rl) * 5.5;
              this.vel.z = (rz / rl) * 5.5;
              logDebug(`✗ Encaixe recusado — este buraco só aceita ${SHAPE_SPECS[puz.def.requiredShape].name}`);
            }
          }
        }
      }
    }
  }

  /**
   * Secret heavy door: walking into the square hole in the wall triggers the
   * slab to grind slowly upward (damped so it feels heavy), unlocking the
   * portal behind it when the room has no regular puzzles.
   */
  private updateSecretDoor(dt: number): void {
    const def = this.currentRoom.secretDoor;
    if (!def) return;

    const door = this.runtimeBlocks.find((b) => b.col.id === def.doorBlockId);
    if (!door) return;

    // 1. Entering the square hole fires the trigger
    if (!this.secretDoorOpen) {
      const spec = SHAPE_SPECS[this.currentShape];
      const t = def.trigger;
      const bodyHeight = spec.halfHeight * 2;
      const inX = Math.abs(this.pos.x - t.x) < t.w / 2 + spec.radius * 0.5;
      const inZ = Math.abs(this.pos.z - t.z) < t.d / 2 + spec.radius * 0.5;
      const inY = this.pos.y < t.y + t.h / 2 && this.pos.y + bodyHeight > t.y - t.h / 2;
      if (inX && inZ && inY) {
        this.secretDoorOpen = true;
        soundEngine.playHeavyDoor();
        this.addShake(0.1);
        this.happyBurstTimer = 1.2;
        logDebug('Porta secreta abriu');
        // No puzzles in this room → the portal behind the door unlocks with it
        if (this.runtimePuzzles.length === 0) {
          this.setPortalUnlockedVisual();
        }
        this.emitHud();
      }
    }

    // 2. Slow heavy grind upward (lambda 1.5 ≈ 2s to fully open)
    if (this.secretDoorOpen) {
      const lift = 8.2;
      const goalY = door.baseY + lift;
      if (door.col.y < goalY - 0.01) {
        door.col.y = THREE.MathUtils.damp(door.col.y, goalY, 1.5, dt);
        door.mesh.position.y = door.col.y;
        // Subtle stone rumble while sliding
        door.mesh.position.x = door.col.x + Math.sin(this.elapsed * 47) * 0.014;
      } else if (door.mesh.position.x !== door.col.x) {
        door.mesh.position.x = door.col.x;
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
      // ── Stun (stomped): wobble in place, no movement, no damage
      if (en.stunTimer > 0) {
        en.stunTimer -= dt;
        const wob = Math.sin(this.elapsed * 22) * 0.28 * Math.min(1, en.stunTimer);
        en.visual.body.rotation.z = wob;
        en.visual.group.position.set(en.x, en.y, en.z);
        if (en.visual.alertMark) en.visual.alertMark.visible = false;
        if (en.stunTimer <= 0) en.visual.body.rotation.z = 0;
        continue;
      }

      const dx = this.pos.x - en.x;
      const dz = this.pos.z - en.z;
      const dist = Math.hypot(dx, dz);
      const ai = ENEMY_AI[en.def.kind];
      const verticalOk = Math.abs(this.pos.y - en.y) < 4;

      // ── State machine: patrol → chase → return
      if (en.state === 'patrol') {
        if (verticalOk && dist < ai.detect) {
          en.state = 'chase';
          en.alertTimer = 1.1;
          soundEngine.playAlert();
          logDebug(`👾 ${en.def.kind} entrou em perseguição`);
        }
      } else if (en.state === 'chase') {
        if (!verticalOk || dist > ai.lose) {
          en.state = 'return';
          logDebug(`👾 ${en.def.kind} perdeu o alvo`);
        }
      } else if (en.state === 'return') {
        const hx = en.homeX - en.x;
        const hz = en.homeZ - en.z;
        if (Math.hypot(hx, hz) < 0.6) {
          en.state = 'patrol';
          en.vx = 0;
          en.vz = 0;
        }
      }

      if (en.alertTimer > 0) en.alertTimer -= dt;

      // ── Movement per state
      let mvx = 0;
      let mvz = 0;
      if (en.state === 'patrol') {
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
          mvx = en.dir * en.def.speed;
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
          mvz = en.dir * en.def.speed;
          en.visual.group.rotation.y = en.dir > 0 ? 0 : Math.PI;
        }
      } else if (en.state === 'chase' && dist > 0.001) {
        const nx = dx / dist;
        const nz = dz / dist;
        if (en.def.kind === 'rolling_orb') {
          // Drifting chase: velocity lerps toward the player (can't turn on a dime)
          en.vx = THREE.MathUtils.damp(en.vx, nx * ai.chaseSpeed, 3.2, dt);
          en.vz = THREE.MathUtils.damp(en.vz, nz * ai.chaseSpeed, 3.2, dt);
        } else if (en.def.kind === 'pyramid_hopper') {
          // Burst hops: lunges in quick succession with brief pauses
          const burst = Math.sin(this.elapsed * 4.2 + en.phase) > 0.15 ? 1 : 0.1;
          en.vx = nx * ai.chaseSpeed * burst;
          en.vz = nz * ai.chaseSpeed * burst;
        } else {
          // cube_sentinel: heavy steady march
          en.vx = nx * ai.chaseSpeed;
          en.vz = nz * ai.chaseSpeed;
        }
        en.x += en.vx * dt;
        en.z += en.vz * dt;
        mvx = en.vx;
        mvz = en.vz;
        en.visual.group.rotation.y = Math.atan2(en.vx, en.vz);
      } else if (en.state === 'return') {
        const hx = en.homeX - en.x;
        const hz = en.homeZ - en.z;
        const hl = Math.max(0.01, Math.hypot(hx, hz));
        const spd = en.def.speed * 0.85;
        en.x += (hx / hl) * spd * dt;
        en.z += (hz / hl) * spd * dt;
        mvx = (hx / hl) * spd;
        mvz = (hz / hl) * spd;
        en.visual.group.rotation.y = Math.atan2(mvx, mvz);
      }

      // ── Anime alert mark "!" (pops in, visible while chasing)
      if (en.visual.alertMark) {
        const show = en.state === 'chase';
        en.visual.alertMark.visible = show;
        if (show) {
          const pop = en.alertTimer > 0.8 ? 1 + (en.alertTimer - 0.8) * 2.2 : 1;
          en.visual.alertMark.scale.setScalar(pop);
          en.visual.alertMark.position.y = 2.15 + Math.sin(this.elapsed * 9) * 0.06;
        }
      }

      // ── Kind-specific animation
      if (en.def.kind === 'pyramid_hopper') {
        const hop = Math.abs(Math.sin(this.elapsed * 3.8 + en.phase));
        en.y = en.def.startY + hop * 1.6;
        const sc = 1 + hop * 0.14;
        en.visual.body.scale.set(1 / Math.sqrt(sc), sc, 1 / Math.sqrt(sc));
      } else if (en.def.kind === 'rolling_orb') {
        const rollSpeed = Math.hypot(mvx, mvz) || en.def.speed;
        en.visual.body.rotation.x += rollSpeed * dt * 1.2;
      }

      en.visual.group.position.set(en.x, en.y, en.z);

      // Player collision (stunned enemies are harmless)
      const distHoriz = Math.hypot(this.pos.x - en.x, this.pos.z - en.z);
      const distVert = Math.abs(this.pos.y - en.y);
      if (distHoriz < 1.35 && distVert < 1.45) {
        if (this.vel.y < -3 && this.pos.y > en.y + 0.75) {
          // Stomp: bounce off the head and stun the enemy
          this.vel.y = 12.5;
          this.squashY = 1.3;
          en.stunTimer = 1.5;
          soundEngine.playLand(true);
          this.spawnPulseRing(0xf4c542, 2.6, new THREE.Vector3(en.x, en.y + 0.9, en.z));
          this.addShake(0.12);
          logDebug('👾 Inimigo atordoado (pisão)');
        } else if (this.hurtCooldown <= 0) {
          this.damagePlayer(this.pos.x - en.x, this.pos.z - en.z);
        }
      }
    }
  }

  /** Twinkling anime star glints billboarded on the chrome spike tips. */
  private updateSpikeGlints(dt: number): void {
    if (this.spikeGlints.length === 0) return;
    this.spikeGlintTime += dt;
    for (let i = 0; i < this.spikeGlints.length; i++) {
      const g = this.spikeGlints[i];
      g.quaternion.copy(this.camera.quaternion);
      const tw = Math.sin(this.spikeGlintTime * 2.1 + i * 1.618);
      const k = Math.max(0, tw);
      const pulse = k * k;
      (g.material as THREE.MeshBasicMaterial).opacity = 0.08 + 0.92 * pulse;
      g.scale.setScalar(0.55 + 0.45 * pulse);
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
    if (this.godMode) return;
    this.hurtCooldown = 1.05;
    this.hearts -= 1;
    soundEngine.playHurt();
    this.squashY = 0.54;
    this.addShake(0.22);
    logDebug(
      this.hearts <= 0 ? 'Jogador derrotado → respawn' : `Dano! Vidas ${this.hearts}/${this.maxHearts}`
    );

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
        logDebug(`Faísca recolhida · ${sp.id}`);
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
      if (!p) return;
      const d = Math.hypot(this.pos.x - p.x, this.pos.z - p.z);
      if (d < 2.2 && Math.abs(this.pos.y - p.y) < 2.5) {
        this.portalCooldown = 3; // suppress duplicate triggers before the room switch
        soundEngine.playPortal();
        this.roomCompletedBanner = true;
        this.emitHud();
        const next = p.nextRoom;
        logDebug(`Portal atravessado → ${next}`);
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

  /**
   * Ray vs the world's AABB colliders (slab method, margin-expanded).
   * Returns the nearest hit distance in [0, maxT], or maxT when unobstructed.
   */
  private rayWorld(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxT: number
  ): number {
    let best = maxT;
    const margin = 0.3;
    for (const b of this.runtimeBlocks) {
      const c = b.col;
      const minX = c.x - c.w / 2 - margin;
      const maxX = c.x + c.w / 2 + margin;
      const minY = c.y - c.h / 2 - margin;
      const maxY = c.y + c.h / 2 + margin;
      const minZ = c.z - c.d / 2 - margin;
      const maxZ = c.z + c.d / 2 + margin;

      let t0 = 0;
      let t1 = best;
      let ok = true;

      if (Math.abs(dx) < 1e-8) {
        if (ox < minX || ox > maxX) ok = false;
      } else {
        let a = (minX - ox) / dx;
        let bq = (maxX - ox) / dx;
        if (a > bq) {
          const s = a;
          a = bq;
          bq = s;
        }
        t0 = Math.max(t0, a);
        t1 = Math.min(t1, bq);
        if (t0 > t1) ok = false;
      }
      if (ok) {
        if (Math.abs(dy) < 1e-8) {
          if (oy < minY || oy > maxY) ok = false;
        } else {
          let a = (minY - oy) / dy;
          let bq = (maxY - oy) / dy;
          if (a > bq) {
            const s = a;
            a = bq;
            bq = s;
          }
          t0 = Math.max(t0, a);
          t1 = Math.min(t1, bq);
          if (t0 > t1) ok = false;
        }
      }
      if (ok) {
        if (Math.abs(dz) < 1e-8) {
          if (oz < minZ || oz > maxZ) ok = false;
        } else {
          let a = (minZ - oz) / dz;
          let bq = (maxZ - oz) / dz;
          if (a > bq) {
            const s = a;
            a = bq;
            bq = s;
          }
          t0 = Math.max(t0, a);
          t1 = Math.min(t1, bq);
          if (t0 > t1) ok = false;
        }
      }
      if (ok && t0 < best) best = t0;
    }
    return best;
  }

  /**
   * Cinematic adaptive camera — Mario 64 × GTA V × 3D platformers:
   *  · Spherical orbit (yaw + pitch) with a smooth independent look target
   *  · Auto-follow: eases to sit BEHIND the player while running forward
   *    (only when running away from the camera — never fights S/strafe)
   *  · Look-ahead lead: the aim point glides toward the movement direction
   *  · Adaptive pitch: looks further down while falling hard
   *  · Speed-based distance + FOV kick (existing feel)
   *  · Spring-arm collision: ray from the head to the desired position
   *    against world AABBs — fast pull-in, slow push-out (GTA V style),
   *    never clipping through walls
   *  · Ground clamp: never dips below the terrain
   *  · Manual Q/Z/C + drag (yaw AND pitch) pause the auto-follow for 3 s
   */
  private updateCamera(dt: number): void {
    const headX = this.pos.x;
    const headY = this.pos.y + 1.15;
    const headZ = this.pos.z;
    const speed = Math.hypot(this.vel.x, this.vel.z);

    // ── Auto-follow yaw (Mario 64 lag-behind), gated to forward running
    if (this.camManualTimer > 0) this.camManualTimer -= dt;
    if (this.perspective === 'adventure3d' && this.camManualTimer <= 0 && this.grounded && speed > 1.6) {
      // Camera forward (into the screen) = −offset direction
      const fwdDot = -(this.vel.x * Math.sin(this.cameraYaw) + this.vel.z * Math.cos(this.cameraYaw));
      if (fwdDot > 0) {
        const behindYaw = Math.atan2(-this.vel.x, -this.vel.z);
        let dyaw = (((behindYaw - this.cameraYaw + Math.PI) % (Math.PI * 2)) + Math.PI * 2) %
          (Math.PI * 2) -
          Math.PI;
        this.cameraYaw += dyaw * (1 - Math.exp(-1.35 * dt)); // lazy swing — slower than the player
      }
    }

    // ── Adaptive pitch: look further down while falling hard
    let pitchDyn = 0;
    if (this.vel.y < -6) pitchDyn = Math.min(0.16, (-this.vel.y - 6) * 0.014);
    const pitch = THREE.MathUtils.clamp(this.cameraPitch + pitchDyn, 0.1, 1.12);

    // ── Look target: head + smoothed look-ahead lead, then smoothed again
    _camTarget.set(headX, headY, headZ);
    if (this.perspective === 'adventure3d') {
      const leadLen = Math.min(1.8, speed * 0.19);
      const k = speed > 0.01 ? leadLen / speed : 0;
      _leadGoal.set(this.vel.x * k, 0, this.vel.z * k);
      this.camLead.x = THREE.MathUtils.damp(this.camLead.x, _leadGoal.x, 4.5, dt);
      this.camLead.y = 0;
      this.camLead.z = THREE.MathUtils.damp(this.camLead.z, _leadGoal.z, 4.5, dt);
      _camTarget.x += this.camLead.x;
      _camTarget.z += this.camLead.z;
    }
    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _camTarget.x, 9, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _camTarget.y, 9, dt);
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _camTarget.z, 9, dt);

    // ── Desired orbit position per perspective
    let targetFov = 54;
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
      // Distance grows slightly with speed (GTA V feel), override kept for dev
      const dist = (this.camDistOverride ?? 14.5) * (1 + Math.min(0.14, speed * 0.011));
      const cosP = Math.cos(pitch);
      _camDesiredPos.set(
        headX + Math.sin(this.cameraYaw) * cosP * dist,
        headY + Math.sin(pitch) * dist,
        headZ + Math.cos(this.cameraYaw) * cosP * dist
      );
    }

    // ── Sanitize: non-finite targets would blank the frame — safe fallback
    if (!Number.isFinite(_camDesiredPos.x + _camDesiredPos.y + _camDesiredPos.z)) {
      _camDesiredPos.set(
        headX + Math.sin(this.cameraYaw) * 13.5,
        headY + 5.3,
        headZ + Math.cos(this.cameraYaw) * 13.5
      );
    }
    if (!Number.isFinite(this.camLook.x + this.camLook.y + this.camLook.z)) {
      this.camLook.set(headX, headY, headZ);
    }
    if (!Number.isFinite(this.camArm)) this.camArm = 14.5;
    if (!Number.isFinite(this.camLead.x) || !Number.isFinite(this.camLead.z)) this.camLead.set(0, 0, 0);

    // ── Spring-arm collision: head → desired, pull in front of world AABBs
    let armX = _camDesiredPos.x - headX;
    let armY = _camDesiredPos.y - headY;
    let armZ = _camDesiredPos.z - headZ;
    let armLen = Math.hypot(armX, armY, armZ);
    if (armLen > 0.001) {
      armX /= armLen;
      armY /= armLen;
      armZ /= armLen;
      const hitT = this.rayWorld(headX, headY, headZ, armX, armY, armZ, armLen);
      const armTarget = hitT < armLen ? Math.max(hitT - 0.35, 0.05) : armLen;
      // Fast pull-in, slow push-out — the classic GTA V arm behaviour
      const lambda = armTarget < this.camArm ? 14 : 4.5;
      this.camArm = THREE.MathUtils.damp(this.camArm, armTarget, lambda, dt);
      _camDesiredPos.set(
        headX + armX * this.camArm,
        headY + armY * this.camArm,
        headZ + armZ * this.camArm
      );
    }

    // ── Ground clamp: never sink below the terrain
    const groundAtCam = this.findGroundBelow(_camDesiredPos.x, _camDesiredPos.y + 2.5, _camDesiredPos.z);
    if (Number.isFinite(groundAtCam)) {
      _camDesiredPos.y = Math.max(_camDesiredPos.y, groundAtCam + 0.55);
    }

    // ── Game feel: speed-based FOV kick (sense of velocity)
    targetFov += Math.min(6, speed * 0.42);
    if (this.vel.y < -8) targetFov += Math.min(4, (-this.vel.y - 8) * 0.3); // fall kick
    if (this.fovOverride !== null) targetFov = this.fovOverride;

    if (dt >= 1) {
      // Teleport / room load: snap everything
      this.camera.position.copy(_camDesiredPos);
      this.currentFov = targetFov;
      this.camLook.copy(_camTarget);
      this.camArm = armLen;
      this.camLead.set(0, 0, 0);
    } else {
      // Smooth position — horizontal LAGS behind the character (trailing:
      // the camera is slower than the player, ~2 m at 10 m/s), vertical
      // stays a touch tighter so jumps and falls stay readable
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesiredPos.x, 5.0, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesiredPos.z, 5.0, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesiredPos.y, 8.0, dt);
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 7.0, dt);
    }

    // ── Safety clamp: if damping swept the camera past geometry (corner
    // cutting on fast yaw turns), pull it back in front of the first wall
    {
      const sx = this.camera.position.x - headX;
      const sy = this.camera.position.y - headY;
      const sz = this.camera.position.z - headZ;
      const sl = Math.hypot(sx, sy, sz);
      if (sl > 0.001) {
        const hitT = this.rayWorld(headX, headY, headZ, sx / sl, sy / sl, sz / sl, sl);
        if (hitT < sl) {
          const armSafe = Math.max(hitT - 0.35, 0.05);
          this.camera.position.set(
            headX + (sx / sl) * armSafe,
            headY + (sy / sl) * armSafe,
            headZ + (sz / sl) * armSafe
          );
        }
      }
    }

    // Game feel: decaying camera shake
    if (this.shakeAmp > 0.002) {
      const st = this.elapsed * 31;
      this.camera.position.x += Math.sin(st) * this.shakeAmp;
      this.camera.position.y += Math.cos(st * 1.37) * this.shakeAmp * 0.7;
      this.camera.position.z += Math.sin(st * 0.73) * this.shakeAmp * 0.5;
      this.shakeAmp = THREE.MathUtils.damp(this.shakeAmp, 0, 7, dt);
    }

    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
    if (!Number.isFinite(this.camera.position.x + this.camera.position.y + this.camera.position.z)) {
      this.camera.position.copy(_camDesiredPos);
    }
    this.camera.lookAt(this.camLook);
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
        if (puz.def.kind === 'shape_socket') {
          const name = SHAPE_SPECS[puz.def.requiredShape].name;
          return this.currentShape === puz.def.requiredShape
            ? { prompt: `Encaixe perfeito! Entra no buraco com o ${name} para encaixar.`, copyTarget: null }
            : { prompt: `Este buraco só aceita o ${name} — muda de forma (teclas 1-4).`, copyTarget: null };
        }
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

    // Check Secret Door (square hole carved into the wall)
    const sd = this.currentRoom.secretDoor;
    if (sd) {
      const d = Math.hypot(this.pos.x - sd.trigger.x, this.pos.z - sd.trigger.z);
      if (!this.secretDoorOpen && d < 7.5) {
        return {
          prompt: 'Um quadrado aberto na parede… entre no buraco para acionar a porta secreta.',
          copyTarget: null,
        };
      }
      if (this.secretDoorOpen && d < 14) {
        return {
          prompt: 'Porta secreta aberta! Atravesse a passagem — a recompensa está do outro lado.',
          copyTarget: null,
        };
      }
    }

    // Check Portal (empty test rooms have none)
    if (this.currentRoom.portal) {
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
    }

    return { prompt: null, copyTarget: null };
  }

  // ═══════════════════════════════════════════════════════════════════
  // Developer menu API — everything the DEV panel can drive
  // ═══════════════════════════════════════════════════════════════════

  public setGodMode(v: boolean): void {
    this.godMode = v;
    logDebug(`God mode ${v ? 'ON' : 'OFF'}`);
  }

  public setNoclip(v: boolean): void {
    this.noclip = v;
    if (v) this.vel.y = 0;
    logDebug(`Noclip (voar) ${v ? 'ON' : 'OFF'}`);
  }

  public setTimeScale(v: number): void {
    this.timeScale = THREE.MathUtils.clamp(v, 0.1, 3);
  }

  public setSpeedMult(v: number): void {
    this.speedMult = THREE.MathUtils.clamp(v, 0.25, 3);
  }

  public setJumpMult(v: number): void {
    this.jumpMult = THREE.MathUtils.clamp(v, 0.25, 3);
  }

  public setGravityMult(v: number): void {
    this.gravityMult = THREE.MathUtils.clamp(v, 0, 2);
  }

  public setEnemiesFrozen(v: boolean): void {
    this.enemiesFrozen = v;
    logDebug(`Inimigos ${v ? 'congelados' : 'ativos'}`);
  }

  public setDebugCollidersVisible(v: boolean): void {
    this.debugCollidersVisible = v;
    for (const w of this.debugColliderWires) w.visible = v;
    if (this.playerWire) this.playerWire.visible = v;
  }

  public setDebugSensorsVisible(v: boolean): void {
    this.debugSensorsVisible = v;
    for (const w of this.debugSensorWires) w.visible = v;
  }

  public setFogEnabled(v: boolean): void {
    this.scene.fog = v ? this.fogPreset : null;
  }

  public setShadowsEnabled(v: boolean): void {
    this.renderer.shadowMap.enabled = v;
    this.keyLight.castShadow = v;
  }

  public setFovOverride(v: number | null): void {
    this.fovOverride = v;
  }

  public setCamDistOverride(v: number | null): void {
    this.camDistOverride = v;
  }

  public teleport(x: number, y: number, z: number): void {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    logDebug(`Teleport → ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`);
    this.emitHud();
  }

  public getRoomPois(): Array<{ label: string; x: number; y: number; z: number }> {
    const def = this.currentRoom;
    const pois: Array<{ label: string; x: number; y: number; z: number }> = [
      { label: '📍 Ponto A (spawn)', x: def.spawn.x, y: def.spawn.y, z: def.spawn.z },
    ];
    if (def.portal) {
      pois.push({ label: '🚪 Portal (Ponto B)', x: def.portal.x, y: def.portal.y, z: def.portal.z });
    }
    for (const t of def.totems) pois.push({ label: `🗿 ${t.label}`, x: t.x, y: t.y, z: t.z });
    for (const p of def.puzzles) pois.push({ label: `🧩 ${p.label}`, x: p.x, y: p.y, z: p.z });
    if (def.secretDoor) {
      pois.push({ label: '🕳️ Buraco quadrado', x: def.secretDoor.trigger.x, y: def.secretDoor.trigger.y, z: def.secretDoor.trigger.z });
      const door = def.blocks.find((b) => b.id === def.secretDoor!.doorBlockId);
      if (door) pois.push({ label: '🚪 Porta secreta', x: door.x, y: door.y, z: door.z });
    }
    for (const e of def.enemies) pois.push({ label: `👾 ${e.id}`, x: e.startX, y: e.startY, z: e.startZ });
    for (const s of def.sparks) pois.push({ label: `✨ ${s.id}`, x: s.x, y: s.y, z: s.z });
    return pois;
  }

  public solveAllPuzzles(): void {
    let n = 0;
    for (const p of this.runtimePuzzles) {
      if (!p.solved) {
        this.solvePuzzle(p);
        n++;
      }
    }
    if (n === 0) logDebug('Sem enigmas por resolver nesta sala');
    this.emitHud();
  }

  public openSecretDoorInstant(): void {
    const def = this.currentRoom.secretDoor;
    if (!def) {
      logDebug('Sem porta secreta nesta sala');
      return;
    }
    const door = this.runtimeBlocks.find((b) => b.col.id === def.doorBlockId);
    this.secretDoorOpen = true;
    if (door) {
      door.col.y = door.baseY + 8.2;
      door.mesh.position.set(door.col.x, door.col.y, door.col.z);
    }
    if (this.runtimePuzzles.length === 0) this.setPortalUnlockedVisual();
    logDebug('Porta secreta aberta (dev)');
    this.emitHud();
  }

  public openPortalInstant(): void {
    this.setPortalUnlockedVisual();
    logDebug('Portal desbloqueado (dev)');
    this.emitHud();
  }

  public collectAllSparks(): void {
    let n = 0;
    for (const s of this.runtimeSparks) {
      if (!s.collected) {
        s.collected = true;
        s.mesh.visible = false;
        n++;
      }
    }
    logDebug(`${n} faíscas recolhidas (dev)`);
    this.emitHud();
  }

  public setHearts(n: number): void {
    this.hearts = THREE.MathUtils.clamp(Math.round(n), 0, this.maxHearts);
    this.emitHud();
  }

  public killPlayer(): void {
    this.godMode = false;
    this.hurtCooldown = 0;
    this.hearts = 1;
    this.damagePlayer(0.001, 0);
  }

  public clearEnemies(): void {
    for (const en of this.runtimeEnemies) en.visual.group.removeFromParent();
    this.runtimeEnemies = [];
    logDebug('Inimigos removidos (dev)');
    this.rebuildDebugVisuals();
    this.emitHud();
  }

  public spawnEnemyAt(kind: EnemyKind): void {
    if (!this.textures || !this.roomGroup) return;
    const copyShape: ShapeForm =
      kind === 'cube_sentinel' ? 'cube' : kind === 'pyramid_hopper' ? 'triangle' : 'sphere';
    const groundY = this.findGroundBelow(this.pos.x, this.pos.y + 0.2, this.pos.z);
    const visual = createEnemyMesh(kind, this.textures);
    visual.group.position.set(this.pos.x, groundY, this.pos.z);
    this.roomGroup.add(visual.group);
    this.runtimeEnemies.push({
      def: {
        id: `dbg_en_${Math.random().toString(36).slice(2, 7)}`,
        kind,
        copyShape,
        startX: this.pos.x,
        startY: groundY,
        startZ: this.pos.z,
        patrolAxis: 'x',
        patrolRange: 3,
        speed: 3,
      },
      visual,
      x: this.pos.x,
      y: groundY,
      z: this.pos.z,
      dir: 1,
      phase: Math.random() * 3,
      state: 'patrol',
      alertTimer: 0,
      stunTimer: 0,
      homeX: this.pos.x,
      homeZ: this.pos.z,
      vx: 0,
      vz: 0,
    });
    logDebug(`Inimigo criado (dev): ${kind}`);
    this.rebuildDebugVisuals();
    this.emitHud();
  }

  public spawnSparkAtPlayer(): void {
    if (!this.textures || !this.roomGroup) return;
    const y = this.pos.y + 1.1;
    const mesh = createSparkOrb(this.textures);
    mesh.position.set(this.pos.x, y, this.pos.z);
    this.roomGroup.add(mesh);
    this.runtimeSparks.push({
      id: `dbg_sp_${Math.random().toString(36).slice(2, 7)}`,
      x: this.pos.x,
      y,
      z: this.pos.z,
      collected: false,
      mesh,
    });
    logDebug('Faísca criada (dev)');
    this.rebuildDebugVisuals();
    this.emitHud();
  }

  public getDebugInfo() {
    let drawCalls = 0;
    try {
      drawCalls = this.renderer.info.render.calls;
    } catch {
      drawCalls = 0;
    }
    const solved = this.runtimePuzzles.filter((p) => p.solved).length;
    const got = this.runtimeSparks.filter((s) => s.collected).length;
    return {
      fps: Math.round(this.fpsEma),
      drawCalls,
      roomId: this.currentRoom.id,
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      vx: this.vel.x,
      vy: this.vel.y,
      vz: this.vel.z,
      grounded: this.grounded,
      shape: this.currentShape,
      mood: this.mood,
      hearts: this.hearts,
      timeScale: this.timeScale,
      enemies: this.runtimeEnemies.length,
      sparks: `${got}/${this.runtimeSparks.length}`,
      puzzles: `${solved}/${this.runtimePuzzles.length}`,
      godMode: this.godMode,
      noclip: this.noclip,
      portalUnlocked: this.portalUnlocked,
      secretDoorOpen: this.secretDoorOpen,
    };
  }

  private makeBoxWire(w: number, h: number, d: number, color: number): THREE.LineSegments {
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
    const mat = new THREE.LineBasicMaterial({ color });
    return new THREE.LineSegments(geo, mat);
  }

  private makeRingWire(radius: number, color: number): THREE.Line {
    const pts: THREE.Vector3[] = [];
    const seg = 48;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    return new THREE.Line(geo, new THREE.LineBasicMaterial({ color }));
  }

  /** Rebuilds wireframe debug overlays for the current room. */
  private rebuildDebugVisuals(): void {
    for (const obj of [...this.debugColliderWires, ...this.debugSensorWires]) {
      obj.removeFromParent();
      obj.traverse((child) => {
        const anyChild = child as unknown as {
          geometry?: THREE.BufferGeometry;
          material?: THREE.Material | THREE.Material[];
        };
        if (anyChild.geometry) anyChild.geometry.dispose();
        const mat = anyChild.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
    }
    this.debugColliderWires = [];
    this.debugSensorWires = [];
    if (!this.roomGroup) return;

    // ── Colliders: block volumes (parented to meshes so movers follow) + spike zones
    for (const b of this.runtimeBlocks) {
      const color = b.col.kind === 'secret_door' ? 0xff8c42 : 0xffd23f;
      const wire = this.makeBoxWire(b.col.w, b.col.h, b.col.d, color);
      wire.visible = this.debugCollidersVisible;
      b.mesh.add(wire);
      this.debugColliderWires.push(wire);
    }
    for (const sp of this.currentRoom.spikes) {
      const wire = this.makeBoxWire(sp.w + 0.9, 1.2, sp.d + 0.9, 0xff4d4d);
      wire.position.set(sp.x, sp.y + 0.5, sp.z);
      wire.visible = this.debugCollidersVisible;
      this.debugColliderGroup.add(wire);
      this.debugColliderWires.push(wire);
    }

    // ── Sensors: triggers, interaction radii, enemy & spark hitboxes
    const sd = this.currentRoom.secretDoor;
    if (sd) {
      const t = sd.trigger;
      const wire = this.makeBoxWire(t.w, t.h, t.d, 0x4dd2ff);
      wire.position.set(t.x, t.y, t.z);
      wire.visible = this.debugSensorsVisible;
      this.debugSensorGroup.add(wire);
      this.debugSensorWires.push(wire);
    }
    if (this.currentRoom.portal) {
      const portalRing = this.makeRingWire(2.2, 0xff66cc);
      portalRing.position.set(this.currentRoom.portal.x, this.currentRoom.portal.y + 0.06, this.currentRoom.portal.z);
      portalRing.visible = this.debugSensorsVisible;
      this.debugSensorGroup.add(portalRing);
      this.debugSensorWires.push(portalRing);
    }

    for (const t of this.currentRoom.totems) {
      const ring = this.makeRingWire(4.4, 0x66ccff);
      ring.position.set(t.x, t.y + 0.08, t.z);
      ring.visible = this.debugSensorsVisible;
      this.debugSensorGroup.add(ring);
      this.debugSensorWires.push(ring);
    }
    for (const en of this.runtimeEnemies) {
      const wire = this.makeBoxWire(2.7, 2.9, 2.7, 0xff5555);
      wire.visible = this.debugSensorsVisible;
      en.visual.group.add(wire);
      this.debugSensorWires.push(wire);

      // Live aggro/detection radius (follows the enemy)
      const detectRing = this.makeRingWire(ENEMY_AI[en.def.kind].detect, 0xffa94d);
      detectRing.position.set(0, 0.1 - en.y, 0);
      detectRing.visible = this.debugSensorsVisible;
      en.visual.group.add(detectRing);
      this.debugSensorWires.push(detectRing);
    }
    for (const s of this.runtimeSparks) {
      const wire = this.makeBoxWire(2.7, 3.0, 2.7, 0xffd23f);
      wire.position.set(0, -0.7, 0);
      wire.visible = this.debugSensorsVisible;
      s.mesh.add(wire);
      this.debugSensorWires.push(wire);
    }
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
      secretDoorOpen: this.secretDoorOpen,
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
    this.debugColliderGroup.removeFromParent();
    this.debugSensorGroup.removeFromParent();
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
