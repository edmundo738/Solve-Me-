import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Download,
  Eraser,
  FolderOpen,
  Hammer,
  Layers,
  Lock,
  Move,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Redo2,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  DevTileBuilderEngine,
  type DevBuilderSnapshot,
} from '../level-builder/dev/DevTileBuilderEngine';
import type { TileCategory, TileDefinition } from '../level-builder/schema/TileDefinition';
import { STARTER_TILES } from '../level-builder/tiles/StarterTileCatalog';
import { SHAPE_SPECS, type ShapeForm } from '../game/types';
import { TouchControls } from './TouchControls';

interface DevBuilderStudioProps {
  onExitToGame: () => void;
}

type CategoryFilter =
  | 'all'
  | 'terrain'
  | 'transition'
  | 'road'
  | 'floating'
  | 'gameplay';

const CATEGORY_OPTIONS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'terrain', label: 'Terreno' },
  { id: 'transition', label: 'Transições' },
  { id: 'road', label: 'Estradas' },
  { id: 'floating', label: 'Ilhas' },
  { id: 'gameplay', label: 'Gameplay' },
];

const CATEGORY_SWATCH: Record<TileCategory, string> = {
  terrain_grass: '#75AB54',
  terrain_dirt: '#9A5F3D',
  terrain_rock: '#8F8070',
  transition: '#C48A5A',
  road: '#555A62',
  ramp: '#B87A4A',
  floating_platform: '#4E6BBF',
  bridge: '#A67244',
  gameplay: '#E5A93C',
  decoration: '#86C466',
};

function matchesCategoryFilter(cat: TileCategory, filter: CategoryFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'terrain') {
    return cat === 'terrain_grass' || cat === 'terrain_dirt' || cat === 'terrain_rock';
  }
  if (filter === 'transition') return cat === 'transition';
  if (filter === 'road') return cat === 'road' || cat === 'ramp';
  if (filter === 'floating') return cat === 'floating_platform' || cat === 'bridge';
  return cat === 'gameplay';
}

const INITIAL_SNAP: DevBuilderSnapshot = {
  mode: 'build',
  tool: 'place',
  selectedTileId: 'grass_flat_1x1',
  rotation: 0,
  undoAvailable: false,
  redoAvailable: false,
  activeLayerY: 0,
  strictConnectors: true,
  autoRotate: true,
  orientationMode: 'auto',
  decorEnabled: true,
  decorDensity: 0.7,
  decorSeed: 2026,
  decorCount: 0,
  tileCount: 0,
  occupiedCells: 0,
  fps: 60,
  hover: {
    cell: null,
    canPlace: false,
    reasons: [],
    checkedFaces: 0,
    occupyingTileName: null,
    locked: false,
  },
  playState: {
    shape: 'sphere',
    speed: 0,
    angularSpeed: 0,
    y: 0.5,
    grounded: false,
    isWallWalking: false,
    isGliding: false,
    surfaceName: 'Relva',
    slopeDegrees: 0,
    physicsBackend: 'analytical_tiles',
    lastSubsteps: 1,
    rapierLoading: false,
  },
  benchmarkReport: null,
  benchmarkRunning: false,
  lastMessage: null,
};

export const DevBuilderStudio: React.FC<DevBuilderStudioProps> = ({ onExitToGame }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DevTileBuilderEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [snap, setSnap] = useState<DevBuilderSnapshot>(INITIAL_SNAP);
  const [catFilter, setCatFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [presetsMenuOpen, setPresetsMenuOpen] = useState(false);
  const [rulesMenuOpen, setRulesMenuOpen] = useState(false);
  const [physicsDrawerOpen, setPhysicsDrawerOpen] = useState(false);
  const [touchPanMode, setTouchPanMode] = useState(false);
  const [isTouchViewport, setIsTouchViewport] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      window.innerWidth < 1024
    );
  });

  const keysRef = useRef<Set<string>>(new Set());
  const touchMoveRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pointerStateRef = useRef<{
    down: boolean;
    button: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({
    down: false,
    button: 0,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  useEffect(() => {
    const update = () => {
      setIsTouchViewport(
        window.matchMedia?.('(pointer: coarse)').matches ||
          'ontouchstart' in window ||
          window.innerWidth < 1024
      );
    };
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const filteredTiles = useMemo<TileDefinition[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return STARTER_TILES.filter((t) => {
      if (!matchesCategoryFilter(t.category, catFilter)) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        (t.surfaceProfiles[0]?.label.toLowerCase().includes(q) ?? false)
      );
    });
  }, [catFilter, searchQuery]);

  const selectedTileDef = useMemo(
    () => STARTER_TILES.find((t) => t.id === snap.selectedTileId) ?? STARTER_TILES[0],
    [snap.selectedTileId]
  );

  const syncKeys = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const keys = keysRef.current;
    let kx = 0;
    let ky = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) kx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) kx += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) ky += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) ky -= 1;

    const tx = touchMoveRef.current.x;
    const ty = touchMoveRef.current.y;
    const moveX = Math.abs(tx) > 0.05 ? tx : kx;
    const moveY = Math.abs(ty) > 0.05 ? ty : ky;
    engine.setInput({ moveX, moveY });
  }, []);

  const handleTouchMove = useCallback(
    (x: number, y: number) => {
      touchMoveRef.current = { x, y };
      syncKeys();
    },
    [syncKeys]
  );

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new DevTileBuilderEngine(el, setSnap);
    engineRef.current = engine;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.repeat) return;
      keysRef.current.add(e.code);

      if (e.code === 'Tab') {
        e.preventDefault();
        setSnap((curr) => {
          const next = curr.mode === 'build' ? 'play' : 'build';
          engine.setMode(next);
          return curr;
        });
      } else if (e.code === 'KeyR') {
        setSnap((curr) => {
          if (curr.mode === 'build') engine.rotateSelection();
          else engine.spawnPlayerInWorld();
          return curr;
        });
      } else if (e.code === 'KeyX') {
        engine.setTool('erase');
      } else if (e.code === 'KeyB') {
        engine.setTool('place');
      } else if (e.code === 'BracketUp' || e.code === 'Equal') {
        setSnap((curr) => {
          engine.setActiveLayerY(curr.activeLayerY + 1);
          return curr;
        });
      } else if (e.code === 'Minus') {
        setSnap((curr) => {
          engine.setActiveLayerY(curr.activeLayerY - 1);
          return curr;
        });
      } else if (e.code === 'Space') {
        e.preventDefault();
        engine.setInput({ jumpPressed: true, jumpHeld: true });
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyF') {
        engine.setInput({ actionPressed: true });
      } else if (e.code === 'Digit1') {
        engine.setShape('sphere');
      } else if (e.code === 'Digit2') {
        engine.setShape('cube');
      } else if (e.code === 'Digit3') {
        engine.setShape('triangle');
      } else if (e.code === 'Digit4') {
        engine.setShape('star');
      } else if (e.code === 'KeyL') {
        // MISSÃO AUTORIDADE — bloqueia/desbloqueia a peça sob o cursor
        engine.toggleLockAtHover();
      } else if (e.code === 'Escape') {
        setPresetsMenuOpen(false);
        setRulesMenuOpen(false);
        setPhysicsDrawerOpen(false);
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) engine.redo();
        else engine.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        engine.redo();
      }
      syncKeys();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      if (e.code === 'Space') engine.setInput({ jumpHeld: false });
      syncKeys();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      engine.dispose();
      engineRef.current = null;
    };
  }, [syncKeys]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setPresetsMenuOpen(false);
    setRulesMenuOpen(false);
    pointerStateRef.current = {
      down: true,
      button: e.button,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const engine = engineRef.current;
    if (!engine) return;
    const p = pointerStateRef.current;
    if (p.down) {
      const dx = e.clientX - p.lastX;
      const dy = e.clientY - p.lastY;
      if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 6) {
        p.moved = true;
      }
      p.lastX = e.clientX;
      p.lastY = e.clientY;

      if (snap.mode === 'play') {
        engine.setInput({ cameraYawDelta: -dx * 0.0065, cameraPitchDelta: dy * 0.0045 });
      } else if (p.button === 1 || p.button === 2 || e.altKey || p.moved) {
        if (p.button === 1 || e.shiftKey || touchPanMode) {
          engine.panBuildCamera(dx, dy);
        } else {
          engine.orbitBuildCamera(dx, dy);
        }
      }
    } else if (snap.mode === 'build') {
      engine.updatePointerHover(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const engine = engineRef.current;
    const p = pointerStateRef.current;
    if (engine && p.down && !p.moved && snap.mode === 'build') {
      if (p.button === 0) engine.handlePrimaryActionAtPointer(e.clientX, e.clientY, false);
      else if (p.button === 2) engine.handlePrimaryActionAtPointer(e.clientX, e.clientY, true);
    }
    p.down = false;
  };

  const handleExportJson = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const json = engine.exportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'solve-me-fase-dev.json';
    a.click();
    URL.revokeObjectURL(url);
    setPresetsMenuOpen(false);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !engineRef.current) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        engineRef.current?.importJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
    setPresetsMenuOpen(false);
  };

  return (
    <main className="relative h-[100dvh] w-[100dvw] overflow-hidden bg-[#F6E6CC] select-none">
      {/* Fullscreen 3D Viewport */}
      <div
        ref={mountRef}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={(e) => engineRef.current?.zoomCamera(e.deltaY)}
        className="h-full w-full touch-none"
      />

      {/* Slim Single-Row Top Studio Bar — never wraps on desktop or mobile */}
      <header
        className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2"
        style={{
          paddingTop: 'max(8px, env(safe-area-inset-top))',
          paddingLeft: 'max(10px, env(safe-area-inset-left))',
          paddingRight: 'max(10px, env(safe-area-inset-right))',
        }}
      >
        {/* Left: Exit + Live World Counts */}
        <div className="pointer-events-auto flex min-h-[40px] items-center gap-2 rounded-xl border border-white/12 bg-[#1B1510]/85 px-2 py-1 text-[#FDF6EC] shadow-md backdrop-blur-md">
          <button
            type="button"
            onClick={onExitToGame}
            className="flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-[#EFE2CE] transition-colors hover:bg-white/12 hover:text-white whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Voltar ao Jogo</span>
            <span className="sm:hidden">Sair</span>
          </button>
          <span className="hidden md:inline text-white/25" aria-hidden="true">·</span>
          <span className="hidden md:inline font-mono-tabular text-[11px] text-[#D8CBB8] whitespace-nowrap pr-1">
            {snap.tileCount} peças · {snap.fps} FPS
          </span>
        </div>

        {/* Center: Clean Mode Switch */}
        <div className="pointer-events-auto flex min-h-[40px] items-center gap-1 rounded-xl border border-white/12 bg-[#1B1510]/85 p-1 shadow-md backdrop-blur-md">
          <button
            type="button"
            onClick={() => engineRef.current?.setMode('build')}
            className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
              snap.mode === 'build'
                ? 'bg-white/20 text-white'
                : 'text-[#D8CBB8] hover:text-white'
            }`}
          >
            <Hammer className="h-3.5 w-3.5" />
            <span>Construir</span>
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.setMode('play')}
            className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
              snap.mode === 'play'
                ? 'bg-[#C84B31] text-white'
                : 'text-[#D8CBB8] hover:text-white'
            }`}
          >
            <Play className="h-3.5 w-3.5" />
            <span>Testar</span>
          </button>
        </div>

        {/* Right: Undo/Redo + Presets & File Drawer Toggle */}
        <div className="pointer-events-auto flex min-h-[40px] items-center gap-1 rounded-xl border border-white/12 bg-[#1B1510]/85 p-1 text-[#FDF6EC] shadow-md backdrop-blur-md">
          {snap.mode === 'build' && (
            <>
              <button
                type="button"
                onClick={() => engineRef.current?.undo()}
                disabled={!snap.undoAvailable}
                aria-label="Desfazer (Ctrl+Z)"
                title="Desfazer (Ctrl+Z)"
                className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg transition-colors hover:bg-white/12 disabled:opacity-35"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.redo()}
                disabled={!snap.redoAvailable}
                aria-label="Refazer (Ctrl+Y)"
                title="Refazer (Ctrl+Y)"
                className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg transition-colors hover:bg-white/12 disabled:opacity-35"
              >
                <Redo2 className="h-4 w-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setPresetsMenuOpen((v) => !v);
              setRulesMenuOpen(false);
            }}
            className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              presetsMenuOpen ? 'bg-[#C84B31] text-white' : 'hover:bg-white/12'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#F4B956]" />
            <span className="hidden sm:inline">Cenários</span>
            <ChevronDown className="h-3 w-3 opacity-70" />
          </button>

          {snap.mode === 'play' && (
            <button
              type="button"
              onClick={() => setPhysicsDrawerOpen((v) => !v)}
              className={`flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                physicsDrawerOpen ? 'bg-[#2F7A6D] text-white' : 'hover:bg-white/12'
              }`}
              title="Motor de física e comparativo"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#6FE3A4]" />
              <span className="hidden sm:inline">
                {snap.playState.physicsBackend === 'rapier_3d' ? 'Rapier 3D' : 'Analítico'}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* Corner Popover: Scenarios, Generators & File I/O */}
      {presetsMenuOpen && (
        <aside
          className="fixed z-40 flex max-h-[75dvh] w-[min(290px,calc(100vw-20px))] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#1B1510]/94 text-[#FDF6EC] shadow-2xl backdrop-blur-md"
          style={{
            top: 'calc(max(8px, env(safe-area-inset-top)) + 48px)',
            right: 'max(10px, env(safe-area-inset-right))',
          }}
        >
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
            <span className="font-display text-xs font-bold">Cenários e Ficheiros</span>
            <button
              type="button"
              onClick={() => setPresetsMenuOpen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#D8CBB8] hover:bg-white/12"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="studio-scroll space-y-2.5 overflow-y-auto p-3 text-xs">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.loadDemoShowcase();
                  setPresetsMenuOpen(false);
                }}
                className="min-h-[34px] rounded-lg bg-[#2F7A6D] px-2.5 py-1.5 text-left text-[11px] font-bold text-white hover:opacity-95"
              >
                Demo S1–S2
              </button>
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.loadWindIslandMap();
                  setPresetsMenuOpen(false);
                }}
                className="min-h-[34px] rounded-lg bg-white/10 px-2.5 py-1.5 text-left text-[11px] font-bold text-[#9CE3BD] hover:bg-white/16"
              >
                Ilha do Vento
              </button>
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.setupRoadLab();
                  setPresetsMenuOpen(false);
                }}
                className="min-h-[34px] rounded-lg bg-white/8 px-2.5 py-1.5 text-left text-[11px] font-semibold text-[#EFE2CE] hover:bg-white/16"
              >
                Lab Estradas
              </button>
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.setupTerrainLab();
                  setPresetsMenuOpen(false);
                }}
                className="min-h-[34px] rounded-lg bg-white/8 px-2.5 py-1.5 text-left text-[11px] font-semibold text-[#EFE2CE] hover:bg-white/16"
              >
                Lab Terreno
              </button>
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.setupBridgeLab();
                  setPresetsMenuOpen(false);
                }}
                className="min-h-[34px] rounded-lg bg-white/8 px-2.5 py-1.5 text-left text-[11px] font-semibold text-[#EFE2CE] hover:bg-white/16"
              >
                Lab Pontes
              </button>
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.runWfcGeneration();
                  setPresetsMenuOpen(false);
                }}
                className="min-h-[34px] rounded-lg bg-white/8 px-2.5 py-1.5 text-left text-[11px] font-semibold text-[#F4B956] hover:bg-white/16"
              >
                Gerar WFC
              </button>
            </div>

            <div className="border-t border-white/10 pt-2.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={handleExportJson}
                className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg bg-white/8 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-white/16"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg bg-white/8 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-white/16"
              >
                <Upload className="h-3.5 w-3.5" />
                Importar
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                engineRef.current?.clearAllTiles();
                setPresetsMenuOpen(false);
              }}
              className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#C84B31]/50 bg-[#C84B31]/18 px-2.5 py-1.5 text-[11px] font-bold text-[#FF9D8A] hover:bg-[#C84B31]/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Limpar Mapa
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </aside>
      )}

      {/* BUILD MODE WORKSPACE */}
      {snap.mode === 'build' && (
        <>
          {/* Desktop: Collapsible Docked Left Piece Rail (leaves >= 80% canvas open, collapses to 42px) */}
          <aside
            className="pointer-events-auto fixed hidden md:flex flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#1B1510]/88 text-[#FDF6EC] shadow-xl backdrop-blur-md transition-[width] duration-150 z-20"
            style={{
              top: 'calc(max(8px, env(safe-area-inset-top)) + 50px)',
              left: 'max(10px, env(safe-area-inset-left))',
              bottom: 'max(12px, env(safe-area-inset-bottom))',
              width: paletteOpen ? '252px' : '44px',
            }}
          >
            <div className="flex min-h-[40px] items-center justify-between border-b border-white/10 px-2">
              {paletteOpen && (
                <span className="pl-1 font-display text-xs font-bold tracking-tight">
                  Peças ({filteredTiles.length})
                </span>
              )}
              <button
                type="button"
                onClick={() => setPaletteOpen((v) => !v)}
                aria-label={paletteOpen ? 'Recolher catálogo' : 'Expandir catálogo'}
                title={paletteOpen ? 'Recolher catálogo' : 'Expandir catálogo'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#D8CBB8] hover:bg-white/12 hover:text-white"
              >
                {paletteOpen ? (
                  <PanelLeftClose className="h-4 w-4" />
                ) : (
                  <PanelLeftOpen className="h-4 w-4" />
                )}
              </button>
            </div>

            {paletteOpen ? (
              <>
                <div className="space-y-1.5 border-b border-white/10 p-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A99B89]" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Procurar peça..."
                      className="w-full rounded-lg border border-white/12 bg-white/8 py-1.5 pl-8 pr-7 text-[11px] text-white placeholder:text-[#A99B89] focus:border-[#F4B956] focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#A99B89] hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {/* Clean compact category selector */}
                  <div className="grid grid-cols-3 gap-1">
                    {CATEGORY_OPTIONS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCatFilter(c.id)}
                        className={`min-h-[28px] rounded-md px-1.5 text-[10px] font-semibold transition-colors truncate ${
                          catFilter === c.id
                            ? 'bg-[#C84B31] text-white'
                            : 'bg-white/6 text-[#D8CBB8] hover:bg-white/12'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="studio-scroll min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
                  {filteredTiles.map((tile) => {
                    const selected = snap.selectedTileId === tile.id && snap.tool === 'place';
                    const swatch = CATEGORY_SWATCH[tile.category] ?? '#A99B89';
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        onClick={() => engineRef.current?.setSelectedTile(tile.id)}
                        className={`flex w-full items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-colors ${
                          selected
                            ? 'border-[#F4B956] bg-white/16 text-white'
                            : 'border-transparent bg-white/5 text-[#EFE2CE] hover:bg-white/10'
                        }`}
                      >
                        <span
                          className="h-6 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: swatch }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[11px] font-semibold">{tile.name}</div>
                          <div className="truncate text-[10px] text-[#A99B89]">
                            {tile.surfaceProfiles[0]?.label ?? tile.category} ·{' '}
                            <span className="font-mono-tabular">
                              {tile.footprint.x}×{tile.footprint.y}×{tile.footprint.z}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center gap-2 py-2.5">
                <span
                  className="h-5 w-5 rounded-md border border-white/25"
                  style={{ backgroundColor: CATEGORY_SWATCH[selectedTileDef.category] }}
                  title={selectedTileDef.name}
                />
              </div>
            )}
          </aside>

          {/* Mobile / Narrow (< md): Sleek Collapsible Bottom Piece Strip */}
          <div
            className="pointer-events-auto fixed inset-x-2 z-20 flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#1B1510]/90 text-[#FDF6EC] shadow-xl backdrop-blur-md md:hidden"
            style={{ bottom: 'max(8px, env(safe-area-inset-bottom))' }}
          >
            {/* Compact Toolbar Row */}
            <div className="flex items-center justify-between gap-1 px-2 py-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => engineRef.current?.setTool('place')}
                  className={`flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${
                    snap.tool === 'place' ? 'bg-[#C84B31] text-white' : 'bg-white/8 text-[#D8CBB8]'
                  }`}
                >
                  <Hammer className="h-3.5 w-3.5" />
                  <span>Pôr</span>
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.setTool('erase')}
                  className={`flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${
                    snap.tool === 'erase' ? 'bg-[#C84B31] text-white' : 'bg-white/8 text-[#D8CBB8]'
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span>Apagar</span>
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.rotateSelection()}
                  className="flex min-h-[34px] items-center gap-1 rounded-lg bg-white/8 px-2 py-1 font-mono-tabular text-[11px] font-semibold"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>{snap.rotation}°</span>
                </button>
                <div className="flex min-h-[34px] items-center rounded-lg bg-white/8 px-1 font-mono-tabular text-[11px]">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.setActiveLayerY(snap.activeLayerY - 1)}
                    className="px-1.5 py-1 font-bold"
                  >
                    −
                  </button>
                  <span>Y{snap.activeLayerY}</span>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.setActiveLayerY(snap.activeLayerY + 1)}
                    className="px-1.5 py-1 font-bold"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTouchPanMode((v) => !v)}
                  title={touchPanMode ? 'Arrastar move câmara' : 'Arrastar roda câmara'}
                  className={`flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg ${
                    touchPanMode ? 'bg-[#2F7A6D] text-white' : 'bg-white/8 text-[#D8CBB8]'
                  }`}
                >
                  <Move className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPaletteOpen((v) => !v)}
                  className="flex min-h-[34px] items-center gap-1 rounded-lg bg-white/12 px-2 py-1 text-[11px] font-semibold"
                >
                  <span className="max-w-[78px] truncate">{selectedTileDef.name}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${paletteOpen ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>
            </div>

            {/* Expandable Horizontal Scroll Shelf */}
            {paletteOpen && (
              <div className="border-t border-white/10 p-2 space-y-1.5">
                <div className="studio-scroll flex gap-1 overflow-x-auto pb-0.5">
                  {CATEGORY_OPTIONS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCatFilter(c.id)}
                      className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold ${
                        catFilter === c.id ? 'bg-[#C84B31] text-white' : 'bg-white/8 text-[#D8CBB8]'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <div className="studio-scroll flex gap-1.5 overflow-x-auto pb-0.5">
                  {filteredTiles.map((tile) => {
                    const selected = snap.selectedTileId === tile.id && snap.tool === 'place';
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        onClick={() => engineRef.current?.setSelectedTile(tile.id)}
                        className={`flex w-[124px] shrink-0 flex-col rounded-xl border px-2 py-1.5 text-left ${
                          selected
                            ? 'border-[#F4B956] bg-white/18 text-white'
                            : 'border-white/10 bg-white/6 text-[#EFE2CE]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: CATEGORY_SWATCH[tile.category] }}
                          />
                          <span className="truncate text-[11px] font-semibold">{tile.name}</span>
                        </div>
                        <span className="mt-0.5 font-mono-tabular text-[9px] text-[#A99B89]">
                          {tile.footprint.x}×{tile.footprint.y}×{tile.footprint.z}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Desktop Bottom-Center Floating Gizmo Dock + Contextual Rules Popover */}
          <div
            className="pointer-events-none fixed inset-x-0 z-20 hidden md:flex flex-col items-center gap-1.5"
            style={{ bottom: 'max(12px, env(safe-area-inset-bottom))' }}
          >
            {/* Slim Hover / Status Line */}
            {(snap.hover.cell || snap.lastMessage) && (
              <div className="rounded-lg border border-white/12 bg-[#1B1510]/86 px-3 py-1 text-[11px] text-[#FDF6EC] shadow-md backdrop-blur-sm">
                {snap.hover.cell ? (
                  <span className="font-mono-tabular">
                    ({snap.hover.cell.x}, {snap.hover.cell.y}, {snap.hover.cell.z})
                    {snap.hover.occupyingTileName ? ` · ${snap.hover.occupyingTileName}` : ''}
                    {snap.hover.locked ? ' · Bloqueada' : ''}
                    {snap.tool === 'place' && (
                      <span
                        className={`ml-2 font-sans font-semibold ${
                          snap.hover.canPlace ? 'text-[#6FE3A4]' : 'text-[#FF988E]'
                        }`}
                      >
                        {snap.hover.canPlace
                          ? 'Pronto a encaixar'
                          : snap.hover.reasons[0] ?? 'Incompatível'}
                      </span>
                    )}
                  </span>
                ) : (
                  <span>{snap.lastMessage}</span>
                )}
              </div>
            )}

            {/* Rules Popover (anchored cleanly above bottom dock) */}
            {rulesMenuOpen && (
              <div className="pointer-events-auto mb-1 w-[260px] space-y-2 rounded-2xl border border-white/15 bg-[#1B1510]/94 p-3 text-xs text-[#FDF6EC] shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between font-bold">
                  <span>Regras de Construção</span>
                  <button
                    type="button"
                    onClick={() => setRulesMenuOpen(false)}
                    className="rounded p-1 text-[#D8CBB8] hover:bg-white/12"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <label className="flex cursor-pointer items-center justify-between rounded-lg bg-white/6 px-2.5 py-2 text-[11px]">
                  <span>Validar Conectores (S1)</span>
                  <input
                    type="checkbox"
                    checked={snap.strictConnectors}
                    onChange={(e) => engineRef.current?.setStrictConnectors(e.target.checked)}
                    className="accent-[#2F7A6D]"
                  />
                </label>
                <div className="flex items-center justify-between rounded-lg bg-white/6 px-2.5 py-2 text-[11px]">
                  <span>Orientação</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => engineRef.current?.setOrientationMode('auto')}
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        snap.orientationMode === 'auto' ? 'bg-[#2F7A6D] text-white' : 'bg-white/10'
                      }`}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.setOrientationMode('manual')}
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        snap.orientationMode === 'manual' ? 'bg-[#E5A93C] text-[#1B1510]' : 'bg-white/10'
                      }`}
                    >
                      Manual
                    </button>
                  </div>
                </div>
                <label className="flex cursor-pointer items-center justify-between rounded-lg bg-white/6 px-2.5 py-2 text-[11px]">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#75AB54]" />
                    Flora Automática
                  </span>
                  <input
                    type="checkbox"
                    checked={snap.decorEnabled}
                    onChange={(e) => engineRef.current?.setDecorOptions(e.target.checked)}
                    className="accent-[#75AB54]"
                  />
                </label>
              </div>
            )}

            {/* Tool Action Bar */}
            <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-white/12 bg-[#1B1510]/86 p-1 text-[#FDF6EC] shadow-xl backdrop-blur-md">
              <button
                type="button"
                onClick={() => engineRef.current?.setTool('place')}
                className={`flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                  snap.tool === 'place' ? 'bg-white/20 text-white' : 'text-[#D8CBB8] hover:bg-white/10'
                }`}
              >
                <Hammer className="h-3.5 w-3.5" />
                <span>Colocar</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.setTool('erase')}
                className={`flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                  snap.tool === 'erase' ? 'bg-[#C84B31] text-white' : 'text-[#D8CBB8] hover:bg-white/10'
                }`}
              >
                <Eraser className="h-3.5 w-3.5" />
                <span>Apagar</span>
              </button>

              <div className="mx-1 h-5 w-px bg-white/15" />

              <button
                type="button"
                onClick={() => engineRef.current?.rotateSelection()}
                title="Rodar seleção (R)"
                className="flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 py-1 font-mono-tabular text-xs font-semibold text-[#EFE2CE] hover:bg-white/10 whitespace-nowrap"
              >
                <RotateCw className="h-3.5 w-3.5 text-[#F4B956]" />
                <span>{snap.rotation}°</span>
              </button>

              <div className="flex min-h-[36px] items-center gap-1 rounded-xl bg-white/6 px-2 font-mono-tabular text-xs">
                <Layers className="h-3.5 w-3.5 text-[#A99B89]" />
                <button
                  type="button"
                  onClick={() => engineRef.current?.setActiveLayerY(snap.activeLayerY - 1)}
                  className="rounded px-1.5 py-0.5 hover:bg-white/12"
                >
                  −
                </button>
                <span>Y:{snap.activeLayerY}</span>
                <button
                  type="button"
                  onClick={() => engineRef.current?.setActiveLayerY(snap.activeLayerY + 1)}
                  className="rounded px-1.5 py-0.5 hover:bg-white/12"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                onClick={() => engineRef.current?.toggleLockAtHover()}
                title="Travar/destravar peça sob o cursor (L)"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[#F4B956] hover:bg-white/10"
              >
                <Lock className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setRulesMenuOpen((v) => !v)}
                title="Regras de encaixe e flora"
                className={`flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  rulesMenuOpen ? 'bg-[#2F7A6D] text-white' : 'text-[#D8CBB8] hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Regras</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* PLAYTEST MODE WORKSPACE */}
      {snap.mode === 'play' && (
        <>
          {/* Expandable Physics Inspector Drawer (collapsed by default so playtest stays clear) */}
          {physicsDrawerOpen && (
            <aside
              className="fixed z-40 flex max-h-[70dvh] w-[min(300px,calc(100vw-20px))] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#1B1510]/94 text-[#FDF6EC] shadow-2xl backdrop-blur-md"
              style={{
                top: 'calc(max(8px, env(safe-area-inset-top)) + 48px)',
                right: 'max(10px, env(safe-area-inset-right))',
              }}
            >
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                <div>
                  <div className="font-display text-xs font-bold">Física Híbrida · 120Hz</div>
                  <div className="font-mono-tabular text-[10px] text-[#A99B89]">
                    {snap.playState.lastSubsteps} substeps
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPhysicsDrawerOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#D8CBB8] hover:bg-white/12"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="studio-scroll space-y-2.5 overflow-y-auto p-3 text-xs">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void engineRef.current?.switchPhysicsBackend('analytical_tiles')}
                    className={`min-h-[34px] rounded-lg px-2 py-1 text-[11px] font-bold ${
                      snap.playState.physicsBackend === 'analytical_tiles'
                        ? 'bg-white/20 text-white'
                        : 'bg-white/8 text-[#D8CBB8] hover:bg-white/14'
                    }`}
                  >
                    Analítico
                  </button>
                  <button
                    type="button"
                    disabled={snap.playState.rapierLoading}
                    onClick={() => void engineRef.current?.switchPhysicsBackend('rapier_3d')}
                    className={`min-h-[34px] rounded-lg px-2 py-1 text-[11px] font-bold ${
                      snap.playState.physicsBackend === 'rapier_3d'
                        ? 'bg-[#C84B31] text-white'
                        : 'bg-white/8 text-[#D8CBB8] hover:bg-white/14'
                    }`}
                  >
                    {snap.playState.rapierLoading ? 'A carregar...' : 'Rapier 3D'}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={snap.benchmarkRunning}
                  onClick={() => void engineRef.current?.runSystem3Benchmark()}
                  className="min-h-[34px] w-full rounded-lg bg-[#2F7A6D] px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-95 disabled:opacity-60"
                >
                  {snap.benchmarkRunning ? 'A comparar...' : 'Comparar Analítico vs Rapier 3D'}
                </button>

                {snap.benchmarkReport && (
                  <div className="space-y-1.5 rounded-xl bg-white/6 p-2 text-[10px]">
                    <div className="flex items-center justify-between font-bold">
                      <span>Resultado Comparativo</span>
                      <button
                        type="button"
                        onClick={() => engineRef.current?.clearBenchmarkReport()}
                        className="text-[#A99B89] hover:text-white"
                      >
                        Limpar
                      </button>
                    </div>
                    {snap.benchmarkReport.scenarios.map((sc) => (
                      <div key={sc.name} className="rounded-lg bg-black/25 p-1.5">
                        <div className="font-semibold">{sc.name}</div>
                        <div className="font-mono-tabular text-[9px] text-[#A9E3C6]">
                          Analítico: {sc.analytical.elapsedComputeMs}ms · pico{' '}
                          {sc.analytical.peakPlanarSpeed}m/s
                        </div>
                        <div className="font-mono-tabular text-[9px] text-[#FFB2A1]">
                          Rapier 3D: {sc.rapier.elapsedComputeMs}ms · pico{' '}
                          {sc.rapier.peakPlanarSpeed}m/s
                        </div>
                      </div>
                    ))}
                    <p className="text-[10px] leading-snug text-[#D8CBB8]">
                      {snap.benchmarkReport.decisionSummary}
                    </p>
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* Desktop Playtest Hotbar */}
          <div
            className="pointer-events-none fixed inset-x-0 z-20 hidden md:flex flex-col items-center gap-1.5"
            style={{ bottom: 'max(12px, env(safe-area-inset-bottom))' }}
          >
            <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-white/12 bg-[#1B1510]/84 p-1 text-[#FDF6EC] shadow-lg backdrop-blur-md">
              {(['sphere', 'cube', 'triangle', 'star'] as ShapeForm[]).map((form, idx) => {
                const active = snap.playState.shape === form;
                return (
                  <button
                    key={form}
                    type="button"
                    onClick={() => engineRef.current?.setShape(form)}
                    className={`min-h-[34px] rounded-xl px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active ? 'bg-white/20 text-white' : 'text-[#D8CBB8] hover:bg-white/10'
                    }`}
                  >
                    {idx + 1}. {SHAPE_SPECS[form].name}
                  </button>
                );
              })}

              <div className="mx-1 h-5 w-px bg-white/15" />

              <div className="flex items-center gap-2 pr-2 font-mono-tabular text-[11px] text-[#D8CBB8] whitespace-nowrap">
                <span>{snap.playState.surfaceName}</span>
                <span className="text-white/30" aria-hidden="true">·</span>
                <span>{snap.playState.speed.toFixed(1)} m/s</span>
                <span className="text-white/30" aria-hidden="true">·</span>
                <span>{snap.playState.slopeDegrees}°</span>
              </div>
            </div>
          </div>

          {/* Mobile/Touch Playtest Controls + Shape Bar */}
          {isTouchViewport && (
            <>
              <div
                className="pointer-events-none fixed inset-x-0 z-20 flex justify-center px-2 md:hidden"
                style={{ top: 'calc(max(8px, env(safe-area-inset-top)) + 46px)' }}
              >
                <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/12 bg-[#1B1510]/82 p-1 shadow-md backdrop-blur-md">
                  {(['sphere', 'cube', 'triangle', 'star'] as ShapeForm[]).map((form) => {
                    const active = snap.playState.shape === form;
                    return (
                      <button
                        key={form}
                        type="button"
                        onClick={() => engineRef.current?.setShape(form)}
                        className={`min-h-[32px] rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
                          active ? 'bg-white/20 text-white' : 'text-[#D8CBB8]'
                        }`}
                      >
                        {SHAPE_SPECS[form].name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <TouchControls
                currentShape={snap.playState.shape}
                hasCopyTarget={false}
                onMove={handleTouchMove}
                onJumpStart={() => engineRef.current?.setInput({ jumpPressed: true, jumpHeld: true })}
                onJumpEnd={() => engineRef.current?.setInput({ jumpHeld: false })}
                onAction={() => engineRef.current?.setInput({ actionPressed: true })}
                onCopy={() => undefined}
              />
            </>
          )}
        </>
      )}
    </main>
  );
};
