import * as THREE from 'three/webgpu';
import { FacialController } from '../../game/facialController';
import {
  createAnimeToonMaterial,
  createProceduralTextures,
  type ProceduralTextureSet,
} from '../../game/materials';
import { createClayPlayerRig, type ClayPlayerRig } from '../../game/models';
import {
  applyDirectionalShadowConfig,
  computeAdaptiveVerticalFov,
  computeSafeAnisotropy,
  createCompatibleRenderer,
  detectSoftwareGl,
} from '../../game/rendererConfig';
import { SHAPE_SPECS, type InputState, type ShapeForm } from '../../game/types';
import {
  DEFAULT_GRID_SETTINGS,
  GridOccupancyMap,
  gridToWorldAnchor,
  isCellInBounds,
  quarterTurnToRadians,
  rotateXZ,
  worldToGridCell,
} from '../core/Grid3D';
import { TileRegistry } from '../core/TileRegistry';
import { generateTileDecorations } from '../decoration/DecorationPlacer';
import {
  createTileMaterialLibrary,
  type TileMaterialLibrary,
} from '../materials/TileMaterialLibrary';
import { AnalyticalTilePhysicsBackend } from '../physics/AnalyticalTilePhysics';
import {
  PhysicsWorldFacade,
  createInitialPhysicsPlayerState,
  type PhysicsBackendId,
} from '../physics/PhysicsWorldFacade';
import {
  RapierPrototypeBackend,
  runRapierComparativeBenchmark,
  type RapierComparativeReport,
} from '../physics/RapierPrototypeBackend';
import {
  createEmptyLevelAsset,
  parseLevelAsset,
  serializeLevelAsset,
  type LevelAsset,
  type TileInstance,
} from '../schema/LevelAsset';
import type { GridOffset, QuarterTurn } from '../schema/TileConnector';
import type { TileDefinition } from '../schema/TileDefinition';
import {
  buildTileGeometryFromDefinition,
  createStarterTileRegistry,
} from '../tiles/StarterTileCatalog';
import type { BuiltTileGeometry } from '../transitions/TransitionBuilder';
import {
  createDemoShowcaseLevelAsset,
  loadDevLevelFromLocalStorage,
  saveDevLevelToLocalStorage,
  validateTilePlacementInWorld,
} from './DemoShowcaseBuilder';
import { solveAutoRotation } from '../adaptation/AutoRotationSolver';
import { planRoadAdaptation, isRoadManaged, isBridgeTile, type RoadKind } from '../roads/RoadGraph';
import { solveWfcRegion } from '../wfc/WfcSolver';
import { createWindIslandLevelAsset } from './WindIslandMapBuilder';
import {
  canEraseInstance,
  HistoryStack,
  isCellLocked,
  partitionLockedForClear,
  reconcileInstances,
  type RebuildDrop,
} from './designerAuthority';
import {
  isTerrainManaged,
  planTerrainAdaptation,
  precheckTerrainCandidate,
  type TerrainAdaptationPlan,
} from '../terrain/TerrainAdaptation';

export type BuilderTool = 'place' | 'erase';
export type BuilderMode = 'build' | 'play';

export interface DevBuilderHoverInfo {
  cell: GridOffset | null;
  canPlace: boolean;
  reasons: string[];
  checkedFaces: number;
  occupyingTileName: string | null;
  /** MISSÃO AUTORIDADE — a peça sob o cursor está `locked`? */
  locked: boolean;
}

export interface DevBuilderSnapshot {
  mode: BuilderMode;
  tool: BuilderTool;
  selectedTileId: string;
  rotation: QuarterTurn;
  activeLayerY: number;
  strictConnectors: boolean;
  autoRotate: boolean;
  orientationMode: 'auto' | 'manual';
  decorEnabled: boolean;
  decorDensity: number;
  decorSeed: number;
  decorCount: number;
  tileCount: number;
  occupiedCells: number;
  fps: number;
  hover: DevBuilderHoverInfo;
  playState: {
    shape: ShapeForm;
    speed: number;
    angularSpeed: number;
    y: number;
    grounded: boolean;
    isWallWalking: boolean;
    isGliding: boolean;
    surfaceName: string;
    slopeDegrees: number;
    physicsBackend: PhysicsBackendId;
    lastSubsteps: number;
    rapierLoading: boolean;
  };
  benchmarkReport: RapierComparativeReport | null;
  benchmarkRunning: boolean;
  /** MISSÃO AUTORIDADE — estados do histórico para a UI (Ctrl+Z / Ctrl+Shift+Z). */
  undoAvailable: boolean;
  redoAvailable: boolean;
  lastMessage: string | null;
}

interface BuiltTileRenderEntry {
  instance: TileInstance;
  def: TileDefinition;
  built: BuiltTileGeometry;
  mesh: THREE.Mesh;
}

const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _hitPt = new THREE.Vector3();
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/** MISSÃO WFC — contador para semear runs distintos (seed visível na UI). */
let wfcRunCounter = 0;

export class DevTileBuilderEngine {
  private container: HTMLElement;
  private onSnapshot: (snap: DevBuilderSnapshot) => void;
  private renderer!: THREE.WebGPURenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private textures!: ProceduralTextureSet;
  private tileMaterials!: TileMaterialLibrary;
  private registry: TileRegistry = createStarterTileRegistry();

  private geometryCache = new Map<string, BuiltTileGeometry>();
  private occupancy: GridOccupancyMap;
  private asset: LevelAsset;
  private tileEntries = new Map<string, BuiltTileRenderEntry>();

  private worldGroup = new THREE.Group();
  private tilesGroup = new THREE.Group();
  private decorGroup = new THREE.Group();
  private gridHelper!: THREE.GridHelper;
  private ghostGroup = new THREE.Group();
  private ghostMesh: THREE.Mesh | null = null;
  private ghostBox!: THREE.LineSegments;
  private ghostValidMat!: THREE.MeshBasicNodeMaterial;
  private ghostInvalidMat!: THREE.MeshBasicNodeMaterial;

  // Decor shared resources
  private decorTuftGeom!: THREE.ConeGeometry;
  private decorPebbleGeom!: THREE.DodecahedronGeometry;
  private decorCrystalGeom!: THREE.OctahedronGeometry;
  private decorTuftMat!: THREE.MeshToonNodeMaterial;
  private decorPebbleMat!: THREE.MeshToonNodeMaterial;
  private decorCrystalMat!: THREE.MeshToonNodeMaterial;

  // Player playtest rig & PhysicsWorldFacade (Sistema 3)
  private playerRig!: ClayPlayerRig;
  private contactShadow!: THREE.Mesh;
  private facialController = new FacialController();
  private analyticalBackend!: AnalyticalTilePhysicsBackend;
  private physicsFacade!: PhysicsWorldFacade;
  private activePhysicsBackend: PhysicsBackendId = 'analytical_tiles';
  private rapierLoading = false;
  private lastSubsteps = 1;
  private benchmarkReport: RapierComparativeReport | null = null;
  private benchmarkRunning = false;
  private facingYaw = 0;
  private shape: ShapeForm = 'sphere';
  private squashY = 1;
  private squashVel = 0;
  private morphAnim = 1;
  private playCamYaw = 0.25;
  private playCamPitch = 0.42;
  private playCamDist = 13.5;

  // Build state & camera
  private mode: BuilderMode = 'build';
  private tool: BuilderTool = 'place';
  private selectedTileId = 'grass_flat_1x1';
  private rotation: QuarterTurn = 0;
  private activeLayerY = 0;
  private strictConnectors = true;
  private autoRotate = true; // MISSION 01: auto-snap de rotação quando a peça não encaixa
  // MISSÃO ESTRADAS — modo de orientação e indicadores do Lab topológico.
  private orientationMode: 'auto' | 'manual' = 'auto';
  private roadOriginId: string | null = null;
  private roadIndicatorGroup: THREE.Group | null = null;
  private roadLabelSprites: THREE.Sprite[] = [];
  private terrainIndicatorGroup: THREE.Group | null = null;
  private terrainLabelSprites: THREE.Sprite[] = [];
  private decorEnabled = true;
  private decorDensity = 0.7;
  private decorSeed = 2026;
  private decorCount = 0;
  private lastMessage: string | null = null;

  private buildTarget = new THREE.Vector3(11, 0.5, 11);
  private buildYaw = 0.62;
  private buildPitch = 0.68;
  private buildDist = 26;

  /** MISSÃO AUTORIDADE — histórico de desfazer/refazer + relatório da última reconstrução. */
  private history = new HistoryStack(50);
  private lastRebuildDrops: RebuildDrop[] = [];

  private hoverInfo: DevBuilderHoverInfo = {
    cell: null,
    canPlace: false,
    reasons: [],
    checkedFaces: 0,
    occupyingTileName: null,
    locked: false,
  };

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

  private ready = false;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private animId = 0;
  private lastTs = 0;
  private fpsEma = 60;
  private emitTimer = 0;
  private elapsed = 0;

  constructor(container: HTMLElement, onSnapshot: (snap: DevBuilderSnapshot) => void) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    const saved = loadDevLevelFromLocalStorage();
    this.asset = saved && saved.instances.length > 0 ? saved : createDemoShowcaseLevelAsset(this.registry);
    this.occupancy = new GridOccupancyMap(this.asset.gridSettings.dimensions);
    this.analyticalBackend = new AnalyticalTilePhysicsBackend(this.registry, this.geometryCache);
    this.physicsFacade = new PhysicsWorldFacade(
      this.analyticalBackend,
      createInitialPhysicsPlayerState({ x: 5, y: 1.5, z: 5 }, 'sphere'),
      { fixedDt: 1 / 120, maxFrameDt: 0.05, maxSubsteps: 8 }
    );
    void this.initAsync();
  }

  public getRegistry(): TileRegistry {
    return this.registry;
  }

  public getAsset(): LevelAsset {
    return this.asset;
  }

  private async initAsync(): Promise<void> {
    const isSoftwareGl = detectSoftwareGl();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf6e6cc);
    this.scene.fog = new THREE.Fog(0xf6e6cc, 120, 420);

    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(computeAdaptiveVerticalFov(54, w / h), w / h, 0.15, 750);

    const initResult = await createCompatibleRenderer({
      antialias: !isSoftwareGl,
      isSoftwareGl,
      width: w,
      height: h,
    });
    if (this.disposed) {
      initResult.renderer.dispose();
      return;
    }

    this.renderer = initResult.renderer;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    const maxAniso = computeSafeAnisotropy(this.renderer, isSoftwareGl, initResult.isAndroid);
    this.textures = createProceduralTextures(maxAniso);
    this.tileMaterials = createTileMaterialLibrary(maxAniso);

    // Illumination matching Solve-Me world
    const hemi = new THREE.HemisphereLight(0xd6edfa, 0xd47e4e, 1.35);
    hemi.position.set(0, 80, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1cc, 1.7);
    sun.position.set(34, 48, 26);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 160;
    const d = 44;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    applyDirectionalShadowConfig(sun, initResult.shadowConfig);
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0xffcb8c, 0.5);
    rim.position.set(-25, 20, -32);
    this.scene.add(rim);

    // Base ground reference plane far below y = 0 so floating islands read clearly
    const basePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshBasicNodeMaterial({ color: 0xe8d5b7 })
    );
    basePlane.rotation.x = -Math.PI / 2;
    basePlane.position.y = -0.02;
    this.scene.add(basePlane);

    // 32x32 grid (2m per cell = 64m x 64m)
    this.gridHelper = new THREE.GridHelper(64, 32, 0x8b5a3c, 0xc9b394);
    this.gridHelper.position.set(32, 0.01, 32);
    this.scene.add(this.gridHelper);

    this.worldGroup.add(this.tilesGroup, this.decorGroup);
    this.scene.add(this.worldGroup);

    // Ghost setup
    this.ghostValidMat = new THREE.MeshBasicNodeMaterial({
      color: 0x2ea06c,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.ghostInvalidMat = new THREE.MeshBasicNodeMaterial({
      color: 0xd94436,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.ghostBox = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(2, 1, 2)),
      new THREE.LineBasicMaterial({ color: 0x2ea06c })
    );
    this.ghostGroup.add(this.ghostBox);
    this.ghostGroup.visible = false;
    this.scene.add(this.ghostGroup);

    // Decoration shared assets
    this.decorTuftGeom = new THREE.ConeGeometry(0.11, 0.34, 5);
    this.decorTuftGeom.translate(0, 0.17, 0);
    this.decorPebbleGeom = new THREE.DodecahedronGeometry(0.14, 0);
    this.decorPebbleGeom.scale(1.2, 0.7, 1.0);
    this.decorPebbleGeom.translate(0, 0.07, 0);
    this.decorCrystalGeom = new THREE.OctahedronGeometry(0.16, 0);
    this.decorCrystalGeom.scale(0.8, 1.4, 0.8);
    this.decorCrystalGeom.translate(0, 0.18, 0);

    this.decorTuftMat = createAnimeToonMaterial({
      color: 0x80bd5a,
      gradientMap: this.textures.toonGradientTex,
      rimColor: 0xd9f2b4,
      rimStrength: 0.18,
    });
    this.decorPebbleMat = createAnimeToonMaterial({
      color: 0x918272,
      gradientMap: this.textures.toonGradientTex,
      rimColor: 0xffe4c4,
      rimStrength: 0.14,
    });
    this.decorCrystalMat = createAnimeToonMaterial({
      color: 0x4e6bbf,
      gradientMap: this.textures.toonGradientTex,
      rimColor: 0xbcd0ff,
      rimStrength: 0.35,
      emissive: 0x3b59b6,
      emissiveIntensity: 0.25,
    });

    // Player rig for playtest mode
    this.playerRig = createClayPlayerRig(this.textures);
    this.playerRig.root.visible = false;
    this.scene.add(this.playerRig.root);

    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 2.1),
      new THREE.MeshBasicNodeMaterial({
        map: this.textures.contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      })
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.visible = false;
    this.scene.add(this.contactShadow);

    this.rebuildWorldFromAsset();
    this.rebuildGhostGeometry();

    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(this.container);
    }
    this.ready = true;
    this.lastTs = performance.now();
    this.emitSnapshot(true);

    const loop = (now: number) => {
      if (this.disposed) return;
      const rawDt = (now - this.lastTs) / 1000;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      this.lastTs = now;
      if (rawDt > 0.0001) this.fpsEma += (1 / rawDt - this.fpsEma) * 0.08;
      this.tick(dt);
      this.renderer.render(this.scene, this.camera);
      this.animId = requestAnimationFrame(loop);
    };
    this.animId = requestAnimationFrame(loop);
  }

  private getOrBuildTileGeometry(def: TileDefinition): BuiltTileGeometry {
    let cached = this.geometryCache.get(def.id);
    if (!cached) {
      cached = buildTileGeometryFromDefinition(def);
      this.geometryCache.set(def.id, cached);
    }
    return cached;
  }

  private rebuildWorldFromAsset(): void {
    for (const entry of this.tileEntries.values()) {
      this.tilesGroup.remove(entry.mesh);
    }
    this.tileEntries.clear();
    this.occupancy.clear();

    // MISSÃO AUTORIDADE — reconcileInstances devolve o relatório de descartes
    // (id desconhecido / sobreposição) em vez de os engolir silenciosamente.
    const { valid: validInstances, drops } = reconcileInstances(
      this.asset.instances,
      this.registry,
      this.occupancy,
    );
    this.lastRebuildDrops = drops;
    for (const inst of validInstances) {
      const def = this.registry.get(inst.tileId)!;
      const built = this.getOrBuildTileGeometry(def);
      const mats = this.tileMaterials.getMaterialsForSlots(built.materialSlots);
      const mesh = new THREE.Mesh(built.geometry, mats);
      const anchorPos = gridToWorldAnchor(inst.anchorCell, this.asset.gridSettings);
      mesh.position.set(anchorPos.x, anchorPos.y, anchorPos.z);
      mesh.rotation.y = quarterTurnToRadians(inst.rotation);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.tilesGroup.add(mesh);

      this.tileEntries.set(inst.instanceId, { instance: inst, def, built, mesh });
    }
    this.asset.instances = validInstances;
    this.syncPhysicsWorldFromAsset();
    this.rebuildDecorations();
  }

  private syncPhysicsWorldFromAsset(): void {
    this.analyticalBackend.syncFromLevelAsset(this.asset);
    if (this.activePhysicsBackend === 'rapier_3d') {
      void this.switchPhysicsBackend('rapier_3d');
    }
  }

  private rebuildDecorations(): void {
    while (this.decorGroup.children.length > 0) {
      this.decorGroup.remove(this.decorGroup.children[0]);
    }
    this.decorCount = 0;
    if (!this.decorEnabled) return;

    const tufts: THREE.Matrix4[] = [];
    const pebbles: THREE.Matrix4[] = [];
    const crystals: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    for (const entry of this.tileEntries.values()) {
      const worldCenter = gridToWorldAnchor(entry.instance.anchorCell, this.asset.gridSettings);
      const surf = entry.built.evaluateSurface(0, 0);
      const placements = generateTileDecorations({
        seed: this.decorSeed,
        cell: entry.instance.anchorCell,
        tileId: entry.def.id,
        worldCenter,
        surfaceHeight: surf?.heightMeters ?? 0.5,
        density: this.decorDensity,
      });

      for (const dec of placements) {
        // Avalia altura exata no local da decoração para pousar perfeitamente na malha
        const dx = dec.position.x - worldCenter.x;
        const dz = dec.position.z - worldCenter.z;
        const invRot = ((360 - entry.instance.rotation) % 360) as QuarterTurn;
        const local = rotateXZ(dx, dz, invRot);
        const exactSurf = entry.built.evaluateSurface(local.x, local.z);
        const py = worldCenter.y + (exactSurf?.heightMeters ?? surf?.heightMeters ?? 0.5);

        p.set(dec.position.x, py, dec.position.z);
        q.setFromAxisAngle(yAxis, dec.rotationYRad);
        s.setScalar(dec.scale);
        m.compose(p, q, s);

        if (dec.kind === 'grass_tuft') tufts.push(m.clone());
        else if (dec.kind === 'pebble') pebbles.push(m.clone());
        else crystals.push(m.clone());
      }
    }

    const addInstanced = (geom: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[]) => {
      if (mats.length === 0) return;
      const im = new THREE.InstancedMesh(geom, mat, mats.length);
      for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, mats[i]);
      im.instanceMatrix.needsUpdate = true;
      this.decorGroup.add(im);
      this.decorCount += mats.length;
    };

    addInstanced(this.decorTuftGeom, this.decorTuftMat, tufts);
    addInstanced(this.decorPebbleGeom, this.decorPebbleMat, pebbles);
    addInstanced(this.decorCrystalGeom, this.decorCrystalMat, crystals);
  }

  private rebuildGhostGeometry(): void {
    if (!this.ready) return;
    if (this.ghostMesh) {
      this.ghostGroup.remove(this.ghostMesh);
      this.ghostMesh = null;
    }
    const def = this.registry.get(this.selectedTileId);
    if (!def) return;
    const built = this.getOrBuildTileGeometry(def);
    this.ghostMesh = new THREE.Mesh(built.geometry, this.ghostValidMat);
    this.ghostMesh.rotation.y = quarterTurnToRadians(this.rotation);
    this.ghostGroup.add(this.ghostMesh);

    const fp = def.footprint;
    const cs = this.asset.gridSettings.cellSize;
    const w = fp.x * cs.x;
    const h = fp.y * cs.y;
    const d = fp.z * cs.z;
    const boxGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
    this.ghostBox.geometry.dispose();
    this.ghostBox.geometry = boxGeom;

    // Centraliza caixa da footprint após rotação
    const centerLocal = rotateXZ((fp.x - 1) * cs.x * 0.5, (fp.z - 1) * cs.z * 0.5, this.rotation);
    this.ghostBox.position.set(centerLocal.x, h * 0.5, centerLocal.z);
    this.ghostBox.rotation.y = quarterTurnToRadians(this.rotation);
  }

  // ─── PUBLIC STUDIO CONTROLS ────────────────────────────────────────────────

  public setMode(nextMode: BuilderMode): void {
    if (this.mode === nextMode) return;
    this.mode = nextMode;
    if (nextMode === 'play') {
      this.gridHelper.visible = false;
      this.ghostGroup.visible = false;
      this.spawnPlayerInWorld();
      this.playerRig.root.visible = true;
      this.contactShadow.visible = true;
      this.lastMessage = 'Modo Jogar: WASD mover · Espaço pular/planar · 1–4 trocar forma · Tab voltar';
    } else {
      this.gridHelper.visible = true;
      this.playerRig.root.visible = false;
      this.contactShadow.visible = false;
      this.lastMessage = 'Modo Construir: Clique esquerdo coloca · R gira · X apaga';
    }
    this.emitSnapshot(true);
  }

  public setTool(tool: BuilderTool): void {
    this.tool = tool;
    this.emitSnapshot(true);
  }

  public setSelectedTile(tileId: string): void {
    if (!this.registry.get(tileId)) return;
    this.selectedTileId = tileId;
    this.tool = 'place';
    this.rebuildGhostGeometry();
    if (this.hoverInfo.cell) this.evaluateHoverAtCell(this.hoverInfo.cell);
    this.emitSnapshot(true);
  }

  public rotateSelection(): void {
    this.rotation = ((this.rotation + 90) % 360) as QuarterTurn;
    this.rebuildGhostGeometry();
    if (this.hoverInfo.cell) this.evaluateHoverAtCell(this.hoverInfo.cell);
    this.emitSnapshot(true);
  }

  public setActiveLayerY(layerY: number): void {
    const clamped = Math.max(0, Math.min(this.asset.gridSettings.dimensions.y - 2, layerY));
    this.activeLayerY = clamped;
    this.gridHelper.position.y = clamped * this.asset.gridSettings.cellSize.y + 0.01;
    this.emitSnapshot(true);
  }

  public setStrictConnectors(strict: boolean): void {
    this.strictConnectors = strict;
    if (this.hoverInfo.cell) this.evaluateHoverAtCell(this.hoverInfo.cell);
    this.emitSnapshot(true);
  }

  //── MISSÃO ESTRADAS — modo de orientação + adaptação topológica da rede ──

  public setOrientationMode(mode: 'auto' | 'manual'): void {
    if (this.orientationMode === mode) return;
    this.orientationMode = mode;
    this.autoRotate = mode === 'auto';
    if (mode === 'auto') {
      const r = this.adaptRoadNetwork();
      const touched = r.updated + r.added + r.removed;
      if (touched > 0) {
        saveDevLevelToLocalStorage(this.asset);
        this.syncPhysicsWorldFromAsset();
        this.rebuildDecorations();
        this.lastMessage = `Orientação Automática · ${touched} peça(s) adaptada(s)${r.added > 0 ? ` · ${r.added} ponte(s)` : ''}`;
      } else {
        this.lastMessage = 'Orientação Automática — a adaptação topológica está ativa';
      }
    } else {
      this.lastMessage = 'Orientação Manual — tu controlas o tipo e a rotação';
    }
    if (this.hoverInfo.cell) this.evaluateHoverAtCell(this.hoverInfo.cell);
    this.emitSnapshot(true);
  }

  /** Laboratório de estradas: rede limpa, modo Automático, caminho selecionado. */
  public setupRoadLab(): void {
    this.clearAllTiles();
    this.orientationMode = 'auto';
    this.autoRotate = true;
    this.tool = 'place';
    this.setSelectedTile('dirt_path_1x1');
    this.lastMessage =
      '🧪 Lab Estradas · Orientação Automática — desenha com "Caminho de Terra" ou Estradas: linhas, L, U, T e cruz resolvem sozinhas';
    this.emitSnapshot(true);
  }

  /** MISSÃO PONTES — dois topos separados por vazio que se enchem sozinhos. */
  public setupBridgeLab(): void {
    this.clearAllTiles();
    this.orientationMode = 'auto';
    this.autoRotate = true;
    this.tool = 'place';
    this.setSelectedTile('road_straight_2x1x2');
    const add = (x: number, z: number, tileId: string, rotation: QuarterTurn): void => {
      this.asset.instances.push({
        instanceId: `bp_${tileId}_${x}_${z}`,
        tileId,
        anchorCell: { x, y: 0, z },
        rotation,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      });
    };
    // Estrada E-W (rot90): topos em x=0..1 e x=4..5 → vão de 2 células (x=2,3).
    add(0, 1, 'road_straight_2x1x2', 90);
    add(4, 1, 'road_straight_2x1x2', 90);
    // Caminho N-S: topos em z=5 e z=8 → vão de 2 células (z=6,7).
    add(0, 5, 'dirt_path_1x1', 0);
    add(0, 8, 'dirt_path_1x1', 0);
    this.rebuildWorldFromAsset();
    const res = this.adaptRoadNetwork();
    saveDevLevelToLocalStorage(this.asset);
    this.syncPhysicsWorldFromAsset();
    this.rebuildDecorations();
    this.lastMessage = `🧪 Lab Pontes · ${res.added} tabuleiro(s) sobre o vazio — apaga um topo e as pontes sem âncora caem sozinhas`;
    this.emitSnapshot(true);
  }

  /**
   * MISSÃO WFC — Wave Function Collapse real sobre o catálogo (12×12 centrado
   * na origem). Só coloca módulos que passam na validação de pares REAL do
   * motor; limpa o mapa primeiro (cada clique é um mundo novo).
   */
  public runWfcGeneration(): { ok: boolean; added: number; seed: number; backtracks: number; reason?: string } {
    wfcRunCounter += 1;
    const seed = (Date.now() + wfcRunCounter * 7919) & 0x7fffffff;
    this.orientationMode = 'auto';
    this.autoRotate = true;
    this.clearAllTiles();
    const res = solveWfcRegion({
      registry: this.registry,
      minX: -6,
      maxX: 5,
      minZ: -6,
      maxZ: 5,
      seed,
    });
    if (!res.ok) {
      this.lastMessage = `· ⚠ WFC falhou: ${res.stats.reason} (seed ${seed})`;
      this.emitSnapshot(true);
      return { ok: false, added: 0, seed, backtracks: res.stats.backtracks, reason: res.stats.reason };
    }
    let added = 0;
    for (const p of res.placements) {
      const inst: TileInstance = {
        instanceId: p.instanceId,
        tileId: p.tileId,
        anchorCell: { ...p.anchor },
        rotation: p.rotation,
        variantId: 'base',
        locked: false,
        origin: 'wfc',
      };
      if (this.instantiateTileInstance(inst)) added += 1;
    }
    // Conflitos = colisões com peças 🔒 que o clear preservou (autoridade do designer).
    const conflicts = res.placements.length - added;
    // adaptação honesta (deve ser quase neutra: o WFC já garante os pares)
    this.adaptRoadNetwork();
    this.adaptTerrainNetwork();
    saveDevLevelToLocalStorage(this.asset);
    this.syncPhysicsWorldFromAsset();
    this.rebuildDecorations();
    this.lastMessage = `🎲 WFC · ${added} peças · seed ${seed} · ${res.stats.backtracks} retrocesso(s)${
      conflicts > 0 ? ` · ⚠ ${conflicts} conflito(s) com 🔒` : ''
    }`;
    this.emitSnapshot(true);
    return { ok: true, added, seed, backtracks: res.stats.backtracks };
  }

  /**
   * MAPA ILHA DO VENTO — teste "Sonic × Mario": pradaria de relva, circuito
   * de caminho, subida de plataformas até ao encaixe no cume. Construído só
   * com peças do catálogo e validado com o validador real (nasce estável).
   */
  public loadWindIslandMap(): { ok: boolean; added: number } {
    this.orientationMode = 'auto';
    this.autoRotate = true;
    this.clearAllTiles();
    const asset = createWindIslandLevelAsset(this.registry);
    let added = 0;
    for (const inst of asset.instances) {
      if (this.instantiateTileInstance({ ...inst })) added += 1;
    }
    this.adaptRoadNetwork(); // nasce no ponto fixo → não deve alterar nada
    this.adaptTerrainNetwork();
    saveDevLevelToLocalStorage(this.asset);
    this.syncPhysicsWorldFromAsset();
    this.rebuildDecorations();
    this.lastMessage = `🗺️ Ilha do Vento · ${added} peças · relva → circuito → escada → cume (encaixe)`;
    this.emitSnapshot(true);
    return { ok: true, added };
  }

  private isAutoAdapt(): boolean {
    return this.orientationMode === 'auto';
  }

  /**
   * Recalcula TODA a rede gerida (colocação/remoção/movimento) e aplica apenas
   * as peças cujo tipo ou rotação mudou. Determinístico e idempotente.
   * Retorna quantas peças foram atualizadas.
   */
  private adaptRoadNetwork(): { updated: number; added: number; removed: number } {
    if (this.orientationMode !== 'auto') return { updated: 0, added: 0, removed: 0 };
    const plan = planRoadAdaptation(this.asset.instances, this.registry);
    // MISSÃO PONTES — primeiro as remoções (pontes sem âncora), depois os
    // tabuleiros novos sobre o vazio, por fim as trocas de peça/rotação.
    let removed = 0;
    for (const id of plan.removals) if (this.removeTileInstance(id)) removed++;
    let added = 0;
    for (const a of plan.additions) {
      const inst: TileInstance = {
        instanceId: a.instanceId,
        tileId: a.tileId,
        anchorCell: { ...a.anchor },
        rotation: a.rotation,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      };
      if (this.instantiateTileInstance(inst)) added++;
    }
    const updated = this.applyTileChanges(plan.changes);
    this.updateRoadIndicators(plan.nodes);
    if (removed > 0 || added > 0 || updated > 0) {
      saveDevLevelToLocalStorage(this.asset);
      this.syncPhysicsWorldFromAsset();
      this.rebuildDecorations();
    }
    return { updated, added, removed };
  }

  /** Cria instância + malha + ocupação (caminho partilhado com a colocação). */
  private instantiateTileInstance(inst: TileInstance): boolean {
    const def = this.registry.get(inst.tileId);
    if (!def) return false;
    if (!this.occupancy.reserve(inst.instanceId, inst.anchorCell, def.footprint, inst.rotation)) {
      return false;
    }
    this.asset.instances.push(inst);
    const built = this.getOrBuildTileGeometry(def);
    const mats = this.tileMaterials.getMaterialsForSlots(built.materialSlots);
    const mesh = new THREE.Mesh(built.geometry, mats);
    const anchorPos = gridToWorldAnchor(inst.anchorCell, this.asset.gridSettings);
    mesh.position.set(anchorPos.x, anchorPos.y, anchorPos.z);
    mesh.rotation.y = quarterTurnToRadians(inst.rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.tilesGroup.add(mesh);
    this.tileEntries.set(inst.instanceId, { instance: inst, def, built, mesh });
    return true;
  }

  /** Remove instância + malha + ocupação (a geometria é partilhada — não se dispose). */
  private removeTileInstance(instanceId: string): boolean {
    const entry = this.tileEntries.get(instanceId);
    if (!entry) return false;
    // MISSÃO AUTORIDADE — a adaptação nunca remove peças bloqueadas.
    if (!canEraseInstance(this.asset.instances.find((t) => t.instanceId === instanceId)).ok) {
      return false;
    }
    this.tilesGroup.remove(entry.mesh);
    this.tileEntries.delete(instanceId);
    this.occupancy.release(instanceId);
    this.asset.instances = this.asset.instances.filter((t) => t.instanceId !== instanceId);
    return true;
  }

  /** MISSÃO TERRA — recalcula faces incompatíveis do terreno e converte o que dá. */
  private adaptTerrainNetwork(): { updated: number; unresolved: number } {
    if (this.orientationMode !== 'auto') return { updated: 0, unresolved: 0 };
    const plan = planTerrainAdaptation(this.asset.instances, this.registry);
    const updated = this.applyTileChanges(plan.changes);
    this.updateTerrainIndicators(plan);
    if (updated > 0) {
      saveDevLevelToLocalStorage(this.asset);
      this.syncPhysicsWorldFromAsset();
      this.rebuildDecorations();
    }
    return { updated, unresolved: plan.unresolved.length };
  }

  /**
   * Aplica trocas de peça (tileId + rotação) com swap de ocupação e rollback
   * local por mudança. Só reconstrói as malhas afetadas.
   */
  private applyTileChanges(
    changes: readonly { instanceId: string; tileId: string; rotation: QuarterTurn }[],
  ): number {
    let updated = 0;
    for (const ch of changes) {
      const entry = this.tileEntries.get(ch.instanceId);
      const inst = entry?.instance;
      if (!entry || !inst) continue;
      const newDef = this.registry.get(ch.tileId);
      if (!newDef) continue;
      // Swap de ocupação com rollback local se a nova rotação não couber.
      this.occupancy.release(inst.instanceId);
      const ok = this.occupancy.reserve(inst.instanceId, inst.anchorCell, newDef.footprint, ch.rotation);
      if (!ok) {
        this.occupancy.reserve(inst.instanceId, inst.anchorCell, entry.def.footprint, inst.rotation);
        continue;
      }
      const oldMesh = entry.mesh;
      const meshPos = oldMesh.position.clone();
      inst.tileId = ch.tileId;
      inst.rotation = ch.rotation;
      const built = this.getOrBuildTileGeometry(newDef);
      const mats = this.tileMaterials.getMaterialsForSlots(built.materialSlots);
      const mesh = new THREE.Mesh(built.geometry, mats);
      mesh.position.copy(meshPos);
      mesh.rotation.y = quarterTurnToRadians(ch.rotation);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.tilesGroup.remove(oldMesh);
      this.tilesGroup.add(mesh);
      this.tileEntries.set(ch.instanceId, { instance: inst, def: newDef, built, mesh });
      updated++;
    }
    return updated;
  }

  private clearRoadIndicators(): void {
    for (const sprite of this.roadLabelSprites) {
      sprite.parent?.remove(sprite);
      const mat = sprite.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
    this.roadLabelSprites = [];
  }

  /** Indicadores do Lab: etiqueta topológica (I/F/R/C/T/X) + bandeira de origem. */
  private updateRoadIndicators(
    nodes: {
      instanceId: string;
      tileId?: string;
      kind: RoadKind;
      anchor: { x: number; y: number; z: number };
    }[],
  ): void {
    if (!this.roadIndicatorGroup) {
      this.roadIndicatorGroup = new THREE.Group();
      this.roadIndicatorGroup.name = 'road_indicators';
      this.scene.add(this.roadIndicatorGroup);
    }
    this.clearRoadIndicators();
    const LABEL: Record<RoadKind, { text: string; color: string }> = {
      isolated: { text: 'I', color: '#94a3b8' },
      end: { text: 'F', color: '#fbbf24' },
      straight: { text: 'R', color: '#34d399' },
      curve: { text: 'C', color: '#60a5fa' },
      t: { text: 'T', color: '#c084fc' },
      cross: { text: 'X', color: '#f87171' },
    };
    for (const node of nodes) {
      // MISSÃO PONTES — tabuleiros recebem a letra própria P (ciano).
      const meta = node.tileId && isBridgeTile(node.tileId)
        ? { text: 'P', color: '#22d3ee' }
        : LABEL[node.kind];
      const sprite = makeLabelSprite(meta.text, meta.color);
      const world = gridToWorldAnchor(node.anchor, this.asset.gridSettings);
      sprite.position.set(world.x, world.y + 1.8, world.z);
      sprite.scale.set(0.9, 0.9, 1);
      this.roadIndicatorGroup.add(sprite);
      this.roadLabelSprites.push(sprite);
    }
    let origin =
      (this.roadOriginId ? nodes.find((n) => n.instanceId === this.roadOriginId) : undefined) ??
      nodes[0];
    if (origin) {
      this.roadOriginId = origin.instanceId;
      const world = gridToWorldAnchor(origin.anchor, this.asset.gridSettings);
      const flag = makeLabelSprite('★', '#f6c453');
      flag.position.set(world.x, world.y + 2.7, world.z);
      flag.scale.set(1.1, 1.1, 1);
      this.roadIndicatorGroup.add(flag);
      this.roadLabelSprites.push(flag);
    } else {
      this.roadOriginId = null;
    }
  }

  /** Gate do modo Automático para peças de terreno (pré-check puro, barato). */
  private terrainGate(cell: GridOffset): { active: boolean; ok: boolean; reason: string } {
    if (!this.isAutoAdapt()) return { active: false, ok: true, reason: '' };
    if (isRoadManaged(this.selectedTileId)) return { active: false, ok: true, reason: '' };
    if (!isTerrainManaged(this.selectedTileId, this.registry)) return { active: false, ok: true, reason: '' };
    const pre = precheckTerrainCandidate(
      this.asset.instances,
      { tileId: this.selectedTileId, anchor: cell, rotation: this.rotation },
      this.registry
    );
    return {
      active: true,
      ok: pre.ok,
      reason: pre.ok ? '' : pre.reason || 'Sem peça de adaptação para esta fronteira',
    };
  }

  /**\U0001F9EA Laboratório de terreno: fronteiras cruas que a adaptação conserta na hora. */
  public setupTerrainLab(): void {
    this.clearAllTiles();
    this.orientationMode = 'auto';
    this.autoRotate = true;
    this.tool = 'place';
    this.setSelectedTile('grass_flat_1x1');
    const add = (x: number, z: number, tileId: string, rotation: QuarterTurn = 0): void => {
      this.asset.instances.push({
        instanceId: `lab_${x}_${z}`,
        tileId,
        anchorCell: { x, y: 0, z },
        rotation,
        variantId: 'base',
        locked: false,
        origin: 'manual',
      });
    };
    // Remendo A: campo de relva 5×5 com bloco de terra 2×2 no meio (fronteira crua).
    for (let x = 4; x <= 8; x++) {
      for (let z = 4; z <= 8; z++) {
        const isDirt = x >= 5 && x <= 6 && z >= 5 && z <= 6;
        add(x, z, isDirt ? 'dirt_flat_1x1' : 'grass_flat_1x1');
      }
    }
    // Remendo B: terra junto a laje 0,75m e a relva (duas fronteiras distintas).
    add(4, 10, 'dirt_flat_1x1');
    add(5, 10, 'dirt_flat_1x1');
    add(6, 10, 'rock_ledge_1x1');
    add(4, 11, 'grass_flat_1x1');
    add(5, 11, 'grass_flat_1x1');
    // Remendo C: par de declives (cordilheira) — lados livres, válidos já à entrada.
    add(10, 4, 'grass_slope_half_1x1', 0);
    add(10, 5, 'grass_slope_half_1x1', 180);
    this.rebuildWorldFromAsset();
    const res = this.adaptTerrainNetwork();
    saveDevLevelToLocalStorage(this.asset);
    this.syncPhysicsWorldFromAsset();
    this.rebuildDecorations();
    this.lastMessage = `🧪 Lab Terreno · ${res.updated} célula(s) adaptada(s)${res.unresolved > 0 ? ` · ⚠ ${res.unresolved} sem peça` : ''} — desenha relva/terra/pedra e as fronteiras resolvem-se sozinhas`;
    this.emitSnapshot(true);
  }

  private clearTerrainIndicators(): void {
    for (const sprite of this.terrainLabelSprites) {
      sprite.parent?.remove(sprite);
      const mat = sprite.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
    this.terrainLabelSprites = [];
  }

  /** Indicadores do Lab Terreno: S declive · T transição · E borda · C canto · L laje · K penhasco · W água · ⚠ conflito sem peça. */
  private updateTerrainIndicators(plan: TerrainAdaptationPlan): void {
    if (!this.terrainIndicatorGroup) {
      this.terrainIndicatorGroup = new THREE.Group();
      this.terrainIndicatorGroup.name = 'terrain_indicators';
      this.scene.add(this.terrainIndicatorGroup);
    }
    this.clearTerrainIndicators();
    const LETTER: Array<[RegExp, string, string]> = [
      [/slope/, 'S', '#f59e0b'],
      [/corner/, 'C', '#a78bfa'],
      [/ledge/, 'L', '#94a3b8'],
      [/edge/, 'E', '#4ade80'],
      [/cliff/, 'K', '#cbd5e1'],
      [/water_shore/, 'W', '#22d3ee'],
    ];
    const unresolvedIds = new Set(plan.unresolved.map((u) => u.instanceId));
    for (const inst of this.asset.instances) {
      if (!isTerrainManaged(inst.tileId, this.registry)) continue;
      const def = this.registry.get(inst.tileId);
      if (!def) continue;
      let letter: string | null = null;
      let color = '#38bdf8';
      if (def.category === 'transition') {
        letter = 'T';
      } else {
        for (const [re, l, c] of LETTER) {
          if (re.test(inst.tileId)) {
            letter = l;
            color = c;
            break;
          }
        }
      }
      const world = gridToWorldAnchor(inst.anchorCell, this.asset.gridSettings);
      if (letter) {
        const sprite = makeLabelSprite(letter, color);
        sprite.position.set(world.x, world.y + 1.6, world.z);
        sprite.scale.set(0.8, 0.8, 1);
        this.terrainIndicatorGroup.add(sprite);
        this.terrainLabelSprites.push(sprite);
      }
      if (unresolvedIds.has(inst.instanceId)) {
        const warn = makeLabelSprite('⚠', '#ef4444');
        warn.position.set(world.x, world.y + 2.5, world.z);
        warn.scale.set(1, 1, 1);
        this.terrainIndicatorGroup.add(warn);
        this.terrainLabelSprites.push(warn);
      }
    }
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    if (this.hoverInfo.cell) this.evaluateHoverAtCell(this.hoverInfo.cell);
    this.emitSnapshot(true);
  }

  public setDecorOptions(enabled: boolean, density?: number, seed?: number): void {
    this.decorEnabled = enabled;
    if (density !== undefined) this.decorDensity = density;
    if (seed !== undefined) this.decorSeed = seed;
    this.rebuildDecorations();
    this.emitSnapshot(true);
  }

  public loadDemoShowcase(): void {
    this.asset = createDemoShowcaseLevelAsset(this.registry);
    this.rebuildWorldFromAsset();
    saveDevLevelToLocalStorage(this.asset);
    if (this.mode === 'play') this.spawnPlayerInWorld();
    this.lastMessage = `Demo carregada (${this.asset.instances.length} peças, costuras S1–S2 validadas)`;
    this.emitSnapshot(true);
  }

  public clearAllTiles(): void {
    // MISSÃO AUTORIDADE — limpar preserva as peças bloqueadas (e as células lockedCells).
    if (this.asset.instances.length > 0) this.pushUndo();
    const { keep } = partitionLockedForClear(this.asset.instances);
    const lockedCells = [...this.asset.blueprint.lockedCells];
    this.asset = createEmptyLevelAsset(`dev_${Date.now()}`, 'Fase Dev Limpa');
    this.asset.blueprint.lockedCells = lockedCells;
    this.asset.instances = keep;
    this.rebuildWorldFromAsset();
    this.roadOriginId = null;
    this.clearRoadIndicators();
    this.clearTerrainIndicators();
    saveDevLevelToLocalStorage(this.asset);
    this.lastMessage =
      keep.length > 0
        ? `Grelha limpa · 🔒 ${keep.length} peça(s) bloqueada(s) mantida(s) — desfazer (Ctrl+Z) traz o resto`
        : 'Grelha limpa. Escolhe uma peça e clica para construir!';
    this.emitSnapshot(true);
  }

  // ─── MISSÃO AUTORIDADE — desfazer/refazer + bloqueio de peças ──────────────

  private pushUndo(): void {
    this.history.push(serializeLevelAsset(this.asset));
  }

  public undo(): void {
    if (!this.ready) return;
    const prev = this.history.undo(serializeLevelAsset(this.asset));
    if (prev === null) {
      this.lastMessage = 'Nada a desfazer';
      this.emitSnapshot(true);
      return;
    }
    this.restoreAsset(prev, '↩ Desfeito');
  }

  public redo(): void {
    if (!this.ready) return;
    const next = this.history.redo(serializeLevelAsset(this.asset));
    if (next === null) {
      this.lastMessage = 'Nada a refazer';
      this.emitSnapshot(true);
      return;
    }
    this.restoreAsset(next, '↪ Refeito');
  }

  private restoreAsset(json: string, label: string): void {
    try {
      this.asset = parseLevelAsset(json);
      this.rebuildWorldFromAsset();
      this.roadOriginId = null;
      this.clearRoadIndicators();
      this.clearTerrainIndicators();
      saveDevLevelToLocalStorage(this.asset);
      if (this.mode === 'play') this.spawnPlayerInWorld();
      this.lastMessage = label;
    } catch {
      this.lastMessage = '⚠ Falha ao restaurar estado anterior';
    }
    this.emitSnapshot(true);
  }

  /** Bloqueia/desbloqueia a peça sob o cursor (tecla L / botão 🔒). */
  public toggleLockAtHover(): void {
    if (!this.ready || this.mode !== 'build') return;
    const cell = this.hoverInfo.cell;
    if (!cell) {
      this.lastMessage = 'Sem célula sob o cursor para bloquear';
      this.emitSnapshot(true);
      return;
    }
    const occId = this.occupancy.getOccupantAt(cell);
    if (!occId) {
      this.lastMessage = 'Sem peça para bloquear nesta célula';
      this.emitSnapshot(true);
      return;
    }
    const inst = this.asset.instances.find((t) => t.instanceId === occId);
    if (!inst) return;
    const name = this.tileEntries.get(occId)?.def.name ?? occId;
    inst.locked = !inst.locked;
    saveDevLevelToLocalStorage(this.asset);
    this.lastMessage = inst.locked
      ? `🔒 ${name} bloqueada — não apaga (X), não adapta nem limpa; L desbloqueia`
      : `🔓 ${name} desbloqueada`;
    this.evaluateHoverAtCell(cell);
    this.emitSnapshot(true);
  }

  public exportJson(): string {
    return serializeLevelAsset(this.asset);
  }

  public importJson(rawJson: string): { ok: boolean; error?: string } {
    try {
      const parsed = parseLevelAsset(rawJson);
      const total = parsed.instances.length;
      this.pushUndo();
      this.asset = parsed;
      this.rebuildWorldFromAsset();
      saveDevLevelToLocalStorage(this.asset);
      if (this.mode === 'play') this.spawnPlayerInWorld();
      // MISSÃO AUTORIDADE — nunca descartar em silêncio: relatar o que não sobreviveu.
      const drops = this.lastRebuildDrops;
      this.lastMessage =
        drops.length > 0
          ? `JSON importado (${total - drops.length}/${total} peças) · ⚠ ${drops.length} descartada(s): ${drops
              .slice(0, 3)
              .map((d) => `${d.tileId}@(${d.cell.x},${d.cell.y},${d.cell.z})`)
              .join(', ')}${drops.length > 3 ? '…' : ''}`
          : `JSON importado com sucesso (${total} peças)`;
      this.emitSnapshot(true);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'JSON inválido';
      this.lastMessage = `Erro ao importar JSON: ${msg}`;
      this.emitSnapshot(true);
      return { ok: false, error: msg };
    }
  }

  public setShape(shape: ShapeForm): void {
    this.shape = shape;
    this.morphAnim = 0;
    this.physicsFacade.setShape(shape);
    this.emitSnapshot(true);
  }

  public async switchPhysicsBackend(next: 'analytical_tiles' | 'rapier_3d'): Promise<void> {
    if (next === 'analytical_tiles') {
      this.analyticalBackend = new AnalyticalTilePhysicsBackend(this.registry, this.geometryCache);
      this.analyticalBackend.syncFromLevelAsset(this.asset);
      this.physicsFacade.setBackend(this.analyticalBackend);
      this.activePhysicsBackend = 'analytical_tiles';
      this.rapierLoading = false;
      this.lastMessage = 'Física ativa: Analítica Contínua (Sistema 3 · Fixed 120Hz)';
      this.emitSnapshot(true);
      return;
    }

    this.rapierLoading = true;
    this.emitSnapshot(true);
    try {
      const rapierBackend = await RapierPrototypeBackend.createFromLevelAsset(
        this.asset,
        this.registry,
        this.physicsFacade.state.pos
      );
      if (this.disposed) {
        rapierBackend.dispose();
        return;
      }
      rapierBackend.syncPlayerFromState(this.physicsFacade.state);
      this.physicsFacade.setBackend(rapierBackend);
      this.activePhysicsBackend = 'rapier_3d';
      this.lastMessage = 'Física ativa: Protótipo Rapier 3D (Fixed 120Hz sob PhysicsWorldFacade)';
    } catch (err) {
      this.lastMessage = `Rapier 3D indisponível: ${err instanceof Error ? err.message : 'erro'}`;
    } finally {
      this.rapierLoading = false;
      this.emitSnapshot(true);
    }
  }

  public async runSystem3Benchmark(): Promise<void> {
    if (this.benchmarkRunning) return;
    this.benchmarkRunning = true;
    this.lastMessage = 'A executar benchmark comparativo Analítico vs Rapier 3D...';
    this.emitSnapshot(true);
    try {
      const report = await runRapierComparativeBenchmark(this.asset, this.registry);
      if (!this.disposed) {
        this.benchmarkReport = report;
        this.lastMessage = 'Benchmark Sistema 3 concluído (Analítico vs Rapier 3D)';
      }
    } catch (err) {
      this.lastMessage = `Erro no benchmark: ${err instanceof Error ? err.message : 'desconhecido'}`;
    } finally {
      this.benchmarkRunning = false;
      this.emitSnapshot(true);
    }
  }

  public clearBenchmarkReport(): void {
    this.benchmarkReport = null;
    this.emitSnapshot(true);
  }

  public setInput(partial: Partial<InputState>): void {
    Object.assign(this.input, partial);
    if (partial.cameraYawDelta) {
      if (this.mode === 'play') this.playCamYaw += partial.cameraYawDelta;
      else this.buildYaw += partial.cameraYawDelta;
      this.input.cameraYawDelta = 0;
    }
    if (partial.cameraPitchDelta) {
      if (this.mode === 'play') {
        this.playCamPitch = Math.max(0.14, Math.min(1.15, this.playCamPitch + partial.cameraPitchDelta));
      } else {
        this.buildPitch = Math.max(0.2, Math.min(1.42, this.buildPitch + partial.cameraPitchDelta));
      }
      this.input.cameraPitchDelta = 0;
    }
  }

  public orbitBuildCamera(dx: number, dy: number): void {
    this.buildYaw -= dx * 0.0065;
    this.buildPitch = Math.max(0.2, Math.min(1.42, this.buildPitch + dy * 0.005));
  }

  public panBuildCamera(dx: number, dy: number): void {
    const scale = this.buildDist * 0.0018;
    const rightX = Math.cos(this.buildYaw);
    const rightZ = -Math.sin(this.buildYaw);
    const fwdX = Math.sin(this.buildYaw);
    const fwdZ = Math.cos(this.buildYaw);
    this.buildTarget.x -= (rightX * dx - fwdX * dy) * scale;
    this.buildTarget.z -= (rightZ * dx - fwdZ * dy) * scale;
  }

  public zoomCamera(deltaY: number): void {
    if (this.mode === 'play') {
      this.playCamDist = Math.max(6, Math.min(28, this.playCamDist + deltaY * 0.012));
    } else {
      this.buildDist = Math.max(8, Math.min(60, this.buildDist + deltaY * 0.02));
    }
  }

  public updatePointerHover(clientX: number, clientY: number): void {
    if (!this.ready || this.mode !== 'build') return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, this.camera);

    const planeY = this.activeLayerY * this.asset.gridSettings.cellSize.y;
    _plane.set(new THREE.Vector3(0, 1, 0), -planeY);
    if (!_raycaster.ray.intersectPlane(_plane, _hitPt)) {
      this.ghostGroup.visible = false;
      this.hoverInfo = {
        cell: null,
        canPlace: false,
        reasons: [],
        checkedFaces: 0,
        occupyingTileName: null,
        locked: false,
      };
      return;
    }

    const cell = worldToGridCell({ x: _hitPt.x, y: planeY, z: _hitPt.z }, this.asset.gridSettings);
    cell.y = this.activeLayerY;

    if (!isCellInBounds(cell, this.asset.gridSettings.dimensions)) {
      this.ghostGroup.visible = false;
      this.hoverInfo = {
        cell: null,
        canPlace: false,
        reasons: ['Fora dos limites da grelha'],
        checkedFaces: 0,
        occupyingTileName: null,
        locked: false,
      };
      return;
    }

    this.evaluateHoverAtCell(cell);
  }

  private evaluateHoverAtCell(cell: GridOffset): void {
    const occId = this.occupancy.getOccupantAt(cell);
    const occName = occId ? this.tileEntries.get(occId)?.def.name ?? occId : null;
    const occLocked = occId
      ? this.asset.instances.find((t) => t.instanceId === occId)?.locked === true
      : false;

    if (this.tool === 'erase') {
      this.ghostGroup.visible = false;
      this.hoverInfo = {
        cell,
        canPlace: Boolean(occId) && !occLocked,
        reasons: !occId
          ? ['Célula vazia']
          : occLocked
            ? [`🔒 ${occName} bloqueada — L para desbloquear`]
            : [`Clique para remover ${occName}`],
        checkedFaces: 0,
        occupyingTileName: occName,
        locked: occLocked,
      };
      this.emitSnapshot(false);
      return;
    }

    let check = validateTilePlacementInWorld(
      { tileId: this.selectedTileId, anchor: cell, rotation: this.rotation },
      this.asset.instances,
      this.registry,
      this.occupancy
    );
    // MISSION 01 — preview: se a rotação atual não encaixa, mostra a que encaixa
    // (sem alterar o estado do utilizador; só a colocação confirma).
    let previewRotation = this.rotation;
    const currentOk = this.strictConnectors ? check.canPlace : check.occupancyOk;
    if (!currentOk && this.autoRotate && !(this.isAutoAdapt() && (isRoadManaged(this.selectedTileId) || isTerrainManaged(this.selectedTileId, this.registry)))) {
      const solved = solveAutoRotation({
        tileId: this.selectedTileId,
        anchor: cell,
        currentRotation: this.rotation,
        existing: this.asset.instances,
        registry: this.registry,
        occupancy: this.occupancy,
        requireConnectors: this.strictConnectors,
      });
      const solvedOk = this.strictConnectors ? solved.check.canPlace : solved.check.occupancyOk;
      if (solvedOk && solved.rotation !== this.rotation) {
        previewRotation = solved.rotation;
        check = solved.check;
      }
    }

    // Modo Automático: tipo/rotação são decisão da adaptação topológica
    // (estradas → adaptRoadNetwork; terreno → precheckTerrainCandidate).
    const managedAuto = this.isAutoAdapt() && isRoadManaged(this.selectedTileId);
    const terrainGate = this.terrainGate(cell);
    const allowed = managedAuto
      ? check.occupancyOk
      : terrainGate.active
        ? terrainGate.ok
        : this.strictConnectors
          ? check.canPlace
          : check.occupancyOk;
    // MISSÃO AUTORIDADE — células bloqueadas (lockedCells) não aceitam construção.
    const cellLocked = isCellLocked(this.asset.blueprint.lockedCells, cell);
    const effAllowed = allowed && !cellLocked;
    const anchorPos = gridToWorldAnchor(cell, this.asset.gridSettings);
    this.ghostGroup.position.set(anchorPos.x, anchorPos.y, anchorPos.z);
    this.ghostGroup.visible = true;
    if (this.ghostMesh) {
      this.ghostMesh.material = effAllowed ? this.ghostValidMat : this.ghostInvalidMat;
      this.ghostMesh.rotation.y = quarterTurnToRadians(previewRotation);
    }
    // A caixa da footprint é filho do ghostGroup com offset LOCAL centralizado
    // para a rotação; se só rodarmos sem recalcular o offset (como no
    // rebuildGhostGeometry), ela fica deslocada e parecer cortar o vizinho.
    const selDef = this.registry.get(this.selectedTileId);
    if (selDef) {
      const fp = selDef.footprint;
      const cs = this.asset.gridSettings.cellSize;
      const centerLocal = rotateXZ(
        (fp.x - 1) * cs.x * 0.5,
        (fp.z - 1) * cs.z * 0.5,
        previewRotation
      );
      this.ghostBox.position.set(centerLocal.x, fp.y * cs.y * 0.5, centerLocal.z);
    }
    this.ghostBox.rotation.y = quarterTurnToRadians(previewRotation);
    (this.ghostBox.material as THREE.LineBasicMaterial).color.setHex(effAllowed ? 0x2ea06c : 0xd94436);

    this.hoverInfo = {
      cell,
      canPlace: effAllowed,
      reasons: cellLocked
        ? ['🔒 Célula bloqueada (lockedCells)']
        : terrainGate.active && !terrainGate.ok
          ? [terrainGate.reason]
          : check.reasons,
      checkedFaces: check.checkedFaces,
      occupyingTileName: occName,
      locked: occLocked,
    };
    this.emitSnapshot(false);
  }

  public handlePrimaryActionAtPointer(clientX: number, clientY: number, forceErase = false): void {
    if (!this.ready || this.mode !== 'build') return;
    this.updatePointerHover(clientX, clientY);
    const cell = this.hoverInfo.cell;
    if (!cell) return;

    if (forceErase || this.tool === 'erase') {
      const occId = this.occupancy.getOccupantAt(cell);
      if (!occId) return;
      const gate = canEraseInstance(this.asset.instances.find((t) => t.instanceId === occId));
      if (!gate.ok) {
        this.lastMessage = gate.reason ?? '🔒 Peça bloqueada';
        this.emitSnapshot(true);
        return;
      }
      this.pushUndo();
      const entry = this.tileEntries.get(occId);
      if (entry) {
        this.tilesGroup.remove(entry.mesh);
        this.tileEntries.delete(occId);
      }
      this.occupancy.release(occId);
      this.asset.instances = this.asset.instances.filter((t) => t.instanceId !== occId);
      // MISSÃO ESTRADAS/PONTES — remover recalcula a rede DEPOIS de a peça
      // sair da lista (pontes sem âncora caem; vazio entre topos refill).
      if (this.isAutoAdapt()) {
        this.adaptRoadNetwork();
        this.adaptTerrainNetwork();
      }
      this.syncPhysicsWorldFromAsset();
      this.rebuildDecorations();
      saveDevLevelToLocalStorage(this.asset);
      this.lastMessage = `Removida ${entry?.def.name ?? occId}`;
      this.evaluateHoverAtCell(cell);
      this.emitSnapshot(true);
      return;
    }

    // MISSÃO AUTORIDADE — lockedCells: o designer proibiu construção aqui.
    if (isCellLocked(this.asset.blueprint.lockedCells, cell)) {
      this.lastMessage = '🔒 Célula bloqueada (lockedCells) — não se constrói aqui';
      this.emitSnapshot(true);
      return;
    }

    const def = this.registry.get(this.selectedTileId);
    if (!def) return;
    let check = validateTilePlacementInWorld(
      { tileId: def.id, anchor: cell, rotation: this.rotation },
      this.asset.instances,
      this.registry,
      this.occupancy
    );
    // MISSION 01 — se a rotação atual bloqueia, procura automaticamente a que encaixa.
    let autoApplied = false;
    const currentOk = this.strictConnectors ? check.canPlace : check.occupancyOk;
    if (!currentOk && this.autoRotate && !(this.isAutoAdapt() && (isRoadManaged(this.selectedTileId) || isTerrainManaged(this.selectedTileId, this.registry)))) {
      const solved = solveAutoRotation({
        tileId: def.id,
        anchor: cell,
        currentRotation: this.rotation,
        existing: this.asset.instances,
        registry: this.registry,
        occupancy: this.occupancy,
        requireConnectors: this.strictConnectors,
      });
      const solvedOk = this.strictConnectors ? solved.check.canPlace : solved.check.occupancyOk;
      if (solvedOk && solved.rotation !== this.rotation) {
        this.rotation = solved.rotation;
        check = solved.check;
        autoApplied = true;
        this.rebuildGhostGeometry();
      }
    }

    // Modo Automático: tipo/rotação são decisão da adaptação topológica
    // (estradas → adaptRoadNetwork; terreno → precheckTerrainCandidate).
    const managedAuto = this.isAutoAdapt() && isRoadManaged(this.selectedTileId);
    const terrainGate = this.terrainGate(cell);
    const allowed = managedAuto
      ? check.occupancyOk
      : terrainGate.active
        ? terrainGate.ok
        : this.strictConnectors
          ? check.canPlace
          : check.occupancyOk;
    if (!allowed) {
      this.lastMessage = `Bloqueado: ${terrainGate.active && !terrainGate.ok ? terrainGate.reason : check.reasons[0] ?? 'Incompatível'}`;
      this.emitSnapshot(true);
      return;
    }

    this.pushUndo();
    const instanceId = `tile_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    this.occupancy.reserve(instanceId, cell, def.footprint, this.rotation);
    const inst: TileInstance = {
      instanceId,
      tileId: def.id,
      anchorCell: { ...cell },
      rotation: this.rotation,
      variantId: 'base',
      locked: false,
      origin: 'manual',
    };
    this.asset.instances.push(inst);

    const built = this.getOrBuildTileGeometry(def);
    const mats = this.tileMaterials.getMaterialsForSlots(built.materialSlots);
    const mesh = new THREE.Mesh(built.geometry, mats);
    const anchorPos = gridToWorldAnchor(cell, this.asset.gridSettings);
    mesh.position.set(anchorPos.x, anchorPos.y, anchorPos.z);
    mesh.rotation.y = quarterTurnToRadians(this.rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.tilesGroup.add(mesh);
    this.tileEntries.set(instanceId, { instance: inst, def, built, mesh });

    // MISSÃO ESTRADAS/TERRA — a colocação dispara a adaptação da família certa.
    const roadRes = this.isAutoAdapt() && isRoadManaged(def.id)
      ? this.adaptRoadNetwork()
      : { updated: 0, added: 0, removed: 0 };
    let terrainUpdated = 0;
    let terrainUnresolved = 0;
    if (this.isAutoAdapt() && !isRoadManaged(def.id) && isTerrainManaged(def.id, this.registry)) {
      const tr = this.adaptTerrainNetwork();
      terrainUpdated = tr.updated;
      terrainUnresolved = tr.unresolved;
    }

    this.syncPhysicsWorldFromAsset();
    this.rebuildDecorations();
    saveDevLevelToLocalStorage(this.asset);
    this.lastMessage = `Colocada ${def.name} em (${cell.x},${cell.y},${cell.z}) · ${this.rotation}°${autoApplied ? ' · auto-rotação' : ''}${roadRes.updated > 0 ? ` · rede: ${roadRes.updated} peça(s)` : ''}${roadRes.added > 0 ? ` · 🌉 ${roadRes.added} ponte(s)` : ''}${roadRes.removed > 0 ? ` · −${roadRes.removed} ponte(s)` : ''}${terrainUpdated > 0 ? ` · terreno: ${terrainUpdated} célula(s)` : ''}${terrainUnresolved > 0 ? ` · ⚠ ${terrainUnresolved} conflito(s) sem peça` : ''}`;
    this.evaluateHoverAtCell(cell);
    this.emitSnapshot(true);
  }

  // ─── PLAYTEST TRAVERSAL (SISTEMA 3: PHYSICS WORLD FACADE + FIXED TIMESTEP) ──

  public spawnPlayerInWorld(): void {
    const checkpoint =
      Array.from(this.tileEntries.values()).find((e) => e.def.id === 'gameplay_checkpoint_pad_1x1') ??
      Array.from(this.tileEntries.values()).find((e) => e.def.collision.walkable);

    let spawnPos = { x: 5, y: 2, z: 5 };
    if (checkpoint) {
      const anchor = gridToWorldAnchor(checkpoint.instance.anchorCell, this.asset.gridSettings);
      const surf = checkpoint.built.evaluateSurface(0, 0);
      spawnPos = {
        x: anchor.x,
        y: anchor.y + (surf?.heightMeters ?? 0.5) + 0.3,
        z: anchor.z,
      };
    }
    this.physicsFacade.resetState(spawnPos, this.shape);
    if (this.activePhysicsBackend === 'rapier_3d') {
      void this.switchPhysicsBackend('rapier_3d');
    }
  }

  private tick(dt: number): void {
    this.elapsed += dt;

    if (this.mode === 'build') {
      const panSpeed = 18 * dt;
      if (Math.abs(this.input.moveX) > 0.05 || Math.abs(this.input.moveY) > 0.05) {
        const rightX = Math.cos(this.buildYaw);
        const rightZ = -Math.sin(this.buildYaw);
        const fwdX = -Math.sin(this.buildYaw);
        const fwdZ = -Math.cos(this.buildYaw);
        this.buildTarget.x += (rightX * this.input.moveX + fwdX * this.input.moveY) * panSpeed;
        this.buildTarget.z += (rightZ * this.input.moveX + fwdZ * this.input.moveY) * panSpeed;
      }

      const cosP = Math.cos(this.buildPitch);
      const sinP = Math.sin(this.buildPitch);
      this.camera.position.set(
        this.buildTarget.x + Math.sin(this.buildYaw) * cosP * this.buildDist,
        this.buildTarget.y + sinP * this.buildDist,
        this.buildTarget.z + Math.cos(this.buildYaw) * cosP * this.buildDist
      );
      this.camera.lookAt(this.buildTarget);
    } else {
      this.updatePlayPhysics(dt);
    }

    this.emitTimer += dt;
    if (this.emitTimer >= 0.08) {
      this.emitTimer = 0;
      this.emitSnapshot(false);
    }
  }

  private updatePlayPhysics(dt: number): void {
    const fwdX = -Math.sin(this.playCamYaw);
    const fwdZ = -Math.cos(this.playCamYaw);
    const rightX = Math.cos(this.playCamYaw);
    const rightZ = -Math.sin(this.playCamYaw);

    let ix = rightX * this.input.moveX + fwdX * this.input.moveY;
    let iz = rightZ * this.input.moveX + fwdZ * this.input.moveY;
    const ilen = Math.hypot(ix, iz);
    if (ilen > 1) {
      ix /= ilen;
      iz /= ilen;
    }

    const stepResult = this.physicsFacade.stepFrame(dt, {
      moveWorldX: ix,
      moveWorldZ: iz,
      jumpPressed: this.input.jumpPressed,
      jumpHeld: this.input.jumpHeld,
      actionPressed: this.input.actionPressed,
      crouchHeld: this.input.crouchHeld,
    });
    this.input.jumpPressed = false;
    this.input.actionPressed = false;
    this.lastSubsteps = stepResult.stepsExecuted;

    const pState = this.physicsFacade.state;
    if (pState.pos.y < -10) {
      this.spawnPlayerInWorld();
    }

    if (pState.justJumped) this.squashY = 1.24;
    if (pState.justLanded) this.squashY = this.shape === 'cube' ? 0.62 : 0.74;

    const springF = (1 - this.squashY) * 140 - this.squashVel * 14;
    this.squashVel += springF * dt;
    this.squashY += this.squashVel * dt;
    this.morphAnim = Math.min(1, this.morphAnim + dt * 6);
    this.facingYaw = pState.facingYaw;

    const horizSpeed = Math.hypot(pState.vel.x, pState.vel.z);
    this.playerRig.setActiveForm(this.shape, this.morphAnim);
    this.playerRig.root.position.set(pState.pos.x, pState.pos.y, pState.pos.z);
    this.playerRig.root.rotation.y = this.facingYaw;
    const invSq = 1 / Math.sqrt(Math.max(0.5, this.squashY));
    this.playerRig.bodyHolder.scale.set(invSq, this.squashY, invSq);
    this.playerRig.sphereRollPivot.rotation.x = this.shape === 'sphere' ? pState.rollAngle : 0;
    this.playerRig.glideRing.visible = pState.isGliding;

    this.playerRig.updateExpression(
      this.facialController.update(
        {
          dt,
          time: this.elapsed,
          hearts: 3,
          maxHearts: 3,
          grounded: pState.grounded,
          velY: pState.vel.y,
          horizSpeed,
          isPushingBlock: pState.isPushingBlock,
          isWallWalking: pState.isWallWalking,
          isStomping: pState.isStomping,
          isGliding: pState.isGliding,
          hurtCooldown: 0,
          happyBurstTimer: 0,
          jumpStartTimer: !pState.grounded && pState.vel.y > 5 ? 0.1 : 0,
          landTimer: pState.justLanded ? 0.1 : 0,
          idleTimer: 0,
          tiredTimer: 0,
          exertion: 0,
          threatKind: null,
          nearCliffEdge: false,
          gazeTargetX: 0,
          gazeTargetY: 0,
        },
        this.squashY
      )
    );

    const floorHit = this.analyticalBackend.sampleWalkableSurface(
      pState.pos.x,
      pState.pos.y + 0.25,
      pState.pos.z,
      4.0
    );
    const shadowY = floorHit ? floorHit.height + 0.03 : pState.pos.y - 1.5;
    this.contactShadow.position.set(pState.pos.x, shadowY, pState.pos.z);
    this.contactShadow.visible = Boolean(floorHit);

    const cosP = Math.cos(this.playCamPitch);
    const sinP = Math.sin(this.playCamPitch);
    this.camera.position.set(
      pState.pos.x + Math.sin(this.playCamYaw) * cosP * this.playCamDist,
      pState.pos.y + 1.1 + sinP * this.playCamDist,
      pState.pos.z + Math.cos(this.playCamYaw) * cosP * this.playCamDist
    );
    this.camera.lookAt(pState.pos.x, pState.pos.y + 1.0, pState.pos.z);
  }

  private emitSnapshot(force: boolean): void {
    if (!force && !this.ready) return;
    const pState = this.physicsFacade.state;
    this.onSnapshot({
      mode: this.mode,
      tool: this.tool,
      selectedTileId: this.selectedTileId,
      rotation: this.rotation,
      activeLayerY: this.activeLayerY,
      strictConnectors: this.strictConnectors,
      autoRotate: this.autoRotate,
      orientationMode: this.orientationMode,
      decorEnabled: this.decorEnabled,
      decorDensity: this.decorDensity,
      decorSeed: this.decorSeed,
      decorCount: this.decorCount,
      tileCount: this.asset.instances.length,
      occupiedCells: this.occupancy.occupiedCellCount,
      fps: Math.round(this.fpsEma),
      hover: this.hoverInfo,
      playState: {
        shape: this.shape,
        speed: Math.hypot(pState.vel.x, pState.vel.z),
        angularSpeed: pState.angularSpeed,
        y: pState.pos.y,
        grounded: pState.grounded,
        isWallWalking: pState.isWallWalking,
        isGliding: pState.isGliding,
        surfaceName: pState.surfaceLabel,
        slopeDegrees: pState.slopeDegrees,
        physicsBackend: this.activePhysicsBackend,
        lastSubsteps: this.lastSubsteps,
        rapierLoading: this.rapierLoading,
      },
      benchmarkReport: this.benchmarkReport,
      benchmarkRunning: this.benchmarkRunning,
      undoAvailable: this.history.canUndo,
      redoAvailable: this.history.canRedo,
      lastMessage: this.lastMessage,
    });
  }

  private handleResize = (): void => {
    if (!this.renderer || !this.camera || this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = computeAdaptiveVerticalFov(54, aspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animId);
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.physicsFacade?.dispose();
    for (const g of this.geometryCache.values()) {
      g.geometry.dispose();
    }
    this.geometryCache.clear();
    this.ghostBox?.geometry.dispose();
    this.ghostValidMat?.dispose();
    this.ghostInvalidMat?.dispose();
    this.decorTuftGeom?.dispose();
    this.decorPebbleGeom?.dispose();
    this.decorCrystalGeom?.dispose();
    this.decorTuftMat?.dispose();
    this.decorPebbleMat?.dispose();
    this.decorCrystalMat?.dispose();
    this.playerRig?.dispose();
    this.tileMaterials?.dispose();
    this.textures?.dispose();
    if (this.renderer) {
      this.renderer.domElement?.remove();
      this.renderer.dispose();
    }
  }
}


/** Etiqueta de topo desenhada em canvas (indicadores do Lab de estradas). */
function makeLabelSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.font = 'bold 84px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(10, 10, 14, 0.85)';
    ctx.lineWidth = 8;
    ctx.strokeText(text, 64, 68);
    ctx.fillText(text, 64, 68);
  }
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
  return new THREE.Sprite(material);
}
