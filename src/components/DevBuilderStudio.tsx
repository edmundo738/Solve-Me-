import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Eraser,
  Hammer,
  Layers,
  Play,
  RotateCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DevTileBuilderEngine,
  type DevBuilderSnapshot,
} from '../level-builder/dev/DevTileBuilderEngine';
import type { TileCategory, TileDefinition } from '../level-builder/schema/TileDefinition';
import { STARTER_TILES } from '../level-builder/tiles/StarterTileCatalog';
import { SHAPE_SPECS, type ShapeForm } from '../game/types';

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

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'Tudo (28)' },
  { id: 'terrain', label: 'Terreno' },
  { id: 'transition', label: 'Transições' },
  { id: 'road', label: 'Estradas' },
  { id: 'floating', label: 'Ilhas/Pontes' },
  { id: 'gameplay', label: 'Gameplay' },
];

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

  const keysRef = useRef<Set<string>>(new Set());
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

  const filteredTiles = useMemo<TileDefinition[]>(
    () => STARTER_TILES.filter((t) => matchesCategoryFilter(t.category, catFilter)),
    [catFilter]
  );

  const syncKeys = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const keys = keysRef.current;
    let mx = 0;
    let my = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my -= 1;
    engine.setInput({ moveX: mx, moveY: my });
  }, []);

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
        if (engineRef.current) {
          setSnap((curr) => {
            if (curr.mode === 'build') engine.rotateSelection();
            else engine.spawnPlayerInWorld();
            return curr;
          });
        }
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
      if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 5) {
        p.moved = true;
      }
      p.lastX = e.clientX;
      p.lastY = e.clientY;

      if (snap.mode === 'play') {
        engine.setInput({ cameraYawDelta: -dx * 0.0065, cameraPitchDelta: dy * 0.0045 });
      } else if (p.button === 1 || p.button === 2 || e.altKey || p.moved) {
        if (p.button === 1 || e.shiftKey) {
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
    a.download = `solve-me-fase-dev.json`;
    a.click();
    URL.revokeObjectURL(url);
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
  };

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#F6E6CC] select-none">
      {/* WebGPU 3D Viewport */}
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

      {/* Top Studio Bar */}
      <header className="pointer-events-auto absolute left-3 right-3 top-3 z-30 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#2A2018]/20 bg-[#F7EFE2]/95 px-3 py-2 shadow-lg backdrop-blur">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExitToGame}
            className="flex items-center gap-1.5 rounded-xl border border-[#2A2018]/20 bg-white px-2.5 py-1.5 text-xs font-bold text-[#221A14] hover:bg-[#EFE2CE]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar ao Jogo
          </button>
          <div className="hidden sm:block">
            <h1 className="font-display text-sm font-bold text-[#221A14]">
              Laboratório Dev · Sistemas 1–2
            </h1>
            <p className="text-[10px] text-[#7A6858]">
              {snap.tileCount} peças · {snap.occupiedCells} células · {snap.decorCount} decorações ·{' '}
              {snap.fps} FPS
            </p>
          </div>
        </div>

        {/* Mode Toggle: Build vs Playtest */}
        <div className="flex items-center gap-1 rounded-xl bg-[#E7DAC6] p-1">
          <button
            type="button"
            onClick={() => engineRef.current?.setMode('build')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              snap.mode === 'build'
                ? 'bg-[#221A14] text-[#FDF6EC] shadow-sm'
                : 'text-[#5C4B3D] hover:text-[#221A14]'
            }`}
          >
            <Hammer className="h-3.5 w-3.5" />
            Construir
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.setMode('play')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              snap.mode === 'play'
                ? 'bg-[#C84B31] text-white shadow-sm'
                : 'text-[#5C4B3D] hover:text-[#221A14]'
            }`}
          >
            <Play className="h-3.5 w-3.5" />
            Jogar / Sentir (Tab)
          </button>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => engineRef.current?.loadDemoShowcase()}
            className="rounded-xl border border-[#2A2018]/20 bg-[#2F7A6D] px-2.5 py-1.5 text-xs font-bold text-white hover:opacity-90"
          >
            Demo S1–S2
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.setupRoadLab()}
            className="rounded-xl border border-[#2A2018]/20 bg-[#22322f] px-2.5 py-1.5 text-xs font-bold text-[#7fd6c3] hover:opacity-90"
            title="Laboratório de estradas: rede limpa, Orientação Automática, Caminho de Terra selecionado"
          >
            🧪 Lab Estradas
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.setupTerrainLab()}
            className="rounded-xl border border-[#2A2018]/20 bg-[#2b2620] px-2.5 py-1.5 text-xs font-bold text-[#e2b464] hover:opacity-90"
            title="Laboratório de terreno: fronteiras cruas de relva/terra/pedra que a adaptação resolve na hora"
          >
            🧪 Lab Terreno
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.setupBridgeLab()}
            className="rounded-xl border border-[#2A2018]/20 bg-[#2b2620] px-2.5 py-1.5 text-xs font-bold text-[#e2b464] hover:opacity-90"
            title="Laboratório de pontes: topos de estrada/caminho separados por vazio enchem-se de tabuleiros sozinhos"
          >
            🧪 Lab Pontes
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.runWfcGeneration()}
            className="rounded-xl border border-[#2A2018]/20 bg-[#2b2620] px-2.5 py-1.5 text-xs font-bold text-[#e2b464] hover:opacity-90"
            title="Wave Function Collapse: gera um mundo novo de 12×12 só com módulos compatíveis (a seed aparece na mensagem)"
          >
            🎲 WFC
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.loadWindIslandMap()}
            className="rounded-xl border border-[#2A2018]/20 bg-[#2b2620] px-2.5 py-1.5 text-xs font-bold text-[#7fd4a8] hover:opacity-90"
            title="Mapa de teste Sonic × Mario: pradaria de relva, circuito de caminho, subida de plataformas até ao encaixe no cume — só peças do catálogo"
          >
            🗺️ Ilha do Vento
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.clearAllTiles()}
            className="flex items-center gap-1 rounded-xl border border-[#2A2018]/20 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#221A14] hover:bg-[#EFE2CE]"
            title="Limpar mapa"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpar
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.undo()}
            disabled={!snap.undoAvailable}
            className="flex items-center gap-1 rounded-xl border border-[#2A2018]/20 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#221A14] hover:bg-[#EFE2CE] disabled:opacity-40"
            title="Desfazer a última alteração (Ctrl+Z)"
          >
            ↩ Desfazer
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.redo()}
            disabled={!snap.redoAvailable}
            className="flex items-center gap-1 rounded-xl border border-[#2A2018]/20 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#221A14] hover:bg-[#EFE2CE] disabled:opacity-40"
            title="Refazer (Ctrl+Shift+Z ou Ctrl+Y)"
          >
            ↪ Refazer
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.toggleLockAtHover()}
            className="rounded-xl border border-[#2A2018]/20 bg-[#2b2620] px-2.5 py-1.5 text-xs font-bold text-[#e2b464] hover:opacity-90"
            title="Bloqueia/desbloqueia a peça sob o cursor (L): peças 🔒 não são apagadas, adaptadas nem limpas"
          >
            🔒
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center gap-1 rounded-xl border border-[#2A2018]/20 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#221A14] hover:bg-[#EFE2CE]"
          >
            <Download className="h-3.5 w-3.5" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 rounded-xl border border-[#2A2018]/20 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#221A14] hover:bg-[#EFE2CE]"
          >
            <Upload className="h-3.5 w-3.5" />
            Importar
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>
      </header>

      {/* Build Mode Left Catalog Panel */}
      {snap.mode === 'build' && (
        <aside className="pointer-events-auto absolute bottom-3 left-3 top-[74px] z-20 flex w-[285px] max-w-[84vw] flex-col overflow-hidden rounded-2xl border border-[#2A2018]/20 bg-[#F7EFE2]/95 shadow-xl backdrop-blur">
          {/* Quick Tool Controls */}
          <div className="space-y-2 border-b border-[#2A2018]/12 p-2.5">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => engineRef.current?.setTool('place')}
                className={`flex flex-1 items-center justify-center gap-1 rounded-lg border py-1.5 text-xs font-bold ${
                  snap.tool === 'place'
                    ? 'border-[#1E1610] bg-[#221A14] text-[#FDF6EC]'
                    : 'border-[#2A2018]/20 bg-white text-[#221A14]'
                }`}
              >
                <Hammer className="h-3.5 w-3.5" />
                Colocar
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.setTool('erase')}
                className={`flex flex-1 items-center justify-center gap-1 rounded-lg border py-1.5 text-xs font-bold ${
                  snap.tool === 'erase'
                    ? 'border-[#1E1610] bg-[#C84B31] text-white'
                    : 'border-[#2A2018]/20 bg-white text-[#221A14]'
                }`}
              >
                <Eraser className="h-3.5 w-3.5" />
                Apagar (X)
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => engineRef.current?.rotateSelection()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#2A2018]/20 bg-white py-1.5 text-xs font-bold text-[#221A14] hover:bg-[#EFE2CE]"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Girar (R): {snap.rotation}°
              </button>

              <div className="flex items-center gap-1 rounded-lg border border-[#2A2018]/20 bg-white px-2 py-1 text-xs font-bold text-[#221A14]">
                <Layers className="h-3.5 w-3.5 text-[#8B7765]" />
                <button
                  type="button"
                  onClick={() => engineRef.current?.setActiveLayerY(snap.activeLayerY - 1)}
                  className="rounded px-1.5 hover:bg-[#EFE2CE]"
                >
                  −
                </button>
                <span className="font-mono-tabular">Y:{snap.activeLayerY}</span>
                <button
                  type="button"
                  onClick={() => engineRef.current?.setActiveLayerY(snap.activeLayerY + 1)}
                  className="rounded px-1.5 hover:bg-[#EFE2CE]"
                >
                  +
                </button>
              </div>
            </div>

            {/* Validation & Decoration Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#3D3127]">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={snap.strictConnectors}
                  onChange={(e) => engineRef.current?.setStrictConnectors(e.target.checked)}
                  className="accent-[#2F7A6D]"
                />
                Validar Conectores (S1)
              </label>

              <div
                className="flex cursor-pointer items-center gap-1.5"
                title="Automática: tipo e rotação adaptados pela topologia · Manual: tu escolhes"
              >
                <span className="text-[#a3947c]">Orientação:</span>
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="radio"
                    name="orientacao"
                    checked={snap.orientationMode === 'auto'}
                    onChange={() => engineRef.current?.setOrientationMode('auto')}
                    className="accent-[#2F7A6D]"
                  />
                  Automática
                </label>
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="radio"
                    name="orientacao"
                    checked={snap.orientationMode === 'manual'}
                    onChange={() => engineRef.current?.setOrientationMode('manual')}
                    className="accent-[#E2B464]"
                  />
                  Manual
                </label>
              </div>

              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={snap.decorEnabled}
                  onChange={(e) => engineRef.current?.setDecorOptions(e.target.checked)}
                  className="accent-[#75AB54]"
                />
                <Sparkles className="h-3 w-3 text-[#75AB54]" />
                Flora
              </label>
            </div>
          </div>

          {/* Category Tabs */}
          <div className="flex flex-wrap gap-1 border-b border-[#2A2018]/12 bg-[#EFE4D2] p-1.5">
            {CATEGORY_TABS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCatFilter(c.id)}
                className={`rounded-md px-2 py-1 text-[10px] font-bold transition-colors ${
                  catFilter === c.id
                    ? 'bg-[#C84B31] text-white'
                    : 'bg-white/70 text-[#5C4B3D] hover:bg-white'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* 28 Tiles List */}
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {filteredTiles.map((tile) => {
              const selected = snap.selectedTileId === tile.id && snap.tool === 'place';
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => engineRef.current?.setSelectedTile(tile.id)}
                  className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? 'border-[#C84B31] bg-[#C84B31]/12 text-[#221A14]'
                      : 'border-[#2A2018]/12 bg-white text-[#3D3127] hover:bg-[#EFE2CE]'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate text-xs font-bold">{tile.name}</div>
                    <div className="truncate text-[10px] text-[#7A6858]">
                      {tile.surfaceProfiles[0]?.label ?? tile.category} · {tile.connectors.length} conectores
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md bg-[#EFE4D2] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[#6B5A4B]">
                    {tile.footprint.x}×{tile.footprint.y}×{tile.footprint.z}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* Build Mode Hover Status Pill */}
      {snap.mode === 'build' && snap.hover.cell && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-2xl border border-[#2A2018]/20 bg-[#221A14]/90 px-3.5 py-2 text-center text-xs text-[#FDF6EC] shadow-lg backdrop-blur">
          <div className="font-mono-tabular text-[11px] font-bold">
            Célula ({snap.hover.cell.x}, {snap.hover.cell.y}, {snap.hover.cell.z})
            {snap.hover.occupyingTileName
              ? ` · ${snap.hover.locked ? '🔒 ' : ''}Ocupada por ${snap.hover.occupyingTileName}`
              : ''}
          </div>
          {snap.tool === 'place' && (
            <div
              className={`mt-0.5 text-[11px] font-semibold ${
                snap.hover.canPlace ? 'text-[#6FE3A4]' : 'text-[#FF988E]'
              }`}
            >
              {snap.hover.canPlace
                ? `Compatível (${snap.hover.checkedFaces} faces verificadas)`
                : snap.hover.reasons[0] ?? 'Incompatível'}
            </div>
          )}
          {snap.lastMessage && (
            <div className="mt-0.5 text-[10px] text-[#D8CBB8]">{snap.lastMessage}</div>
          )}
        </div>
      )}

      {/* Mensagem de estado sem hover (desfazer, bloqueio, limpar…) */}
      {snap.mode === 'build' && snap.lastMessage && !snap.hover.cell && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-2xl border border-[#2A2018]/20 bg-[#221A14]/90 px-3.5 py-2 text-center text-xs text-[#FDF6EC] shadow-lg backdrop-blur">
          {snap.lastMessage}
        </div>
      )}

      {/* Playtest Mode HUD (Sistema 3: Sentir Física Híbrida + Benchmark) */}
      {snap.mode === 'play' && (
        <>
          {/* System 3 Physics Backend Switcher & Benchmark Trigger */}
          <div className="pointer-events-auto absolute right-3 top-[74px] z-30 flex w-[280px] max-w-[90vw] flex-col gap-2 rounded-2xl border border-[#2A2018]/20 bg-[#F7EFE2]/95 p-2.5 shadow-lg">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#221A14]">
              <span>Física S3 · Fixed 120Hz</span>
              <span className="font-mono-tabular text-[10px] text-[#7A6858]">
                {snap.playState.lastSubsteps} substeps
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => void engineRef.current?.switchPhysicsBackend('analytical_tiles')}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition-colors ${
                  snap.playState.physicsBackend === 'analytical_tiles'
                    ? 'bg-[#221A14] text-[#FDF6EC]'
                    : 'border border-[#2A2018]/20 bg-white text-[#3D3127] hover:bg-[#EFE2CE]'
                }`}
              >
                Analítico
              </button>
              <button
                type="button"
                disabled={snap.playState.rapierLoading}
                onClick={() => void engineRef.current?.switchPhysicsBackend('rapier_3d')}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition-colors ${
                  snap.playState.physicsBackend === 'rapier_3d'
                    ? 'bg-[#C84B31] text-white'
                    : 'border border-[#2A2018]/20 bg-white text-[#3D3127] hover:bg-[#EFE2CE]'
                }`}
              >
                {snap.playState.rapierLoading ? 'A carregar...' : 'Rapier 3D'}
              </button>
            </div>
            <button
              type="button"
              disabled={snap.benchmarkRunning}
              onClick={() => void engineRef.current?.runSystem3Benchmark()}
              className="rounded-lg border border-[#2A2018]/20 bg-[#2F7A6D] px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-95 disabled:opacity-60"
            >
              {snap.benchmarkRunning
                ? 'A comparar Analítico vs Rapier...'
                : 'Comparar Analítico vs Rapier 3D'}
            </button>

            {snap.benchmarkReport && (
              <div className="space-y-1.5 rounded-xl border border-[#2A2018]/15 bg-white p-2 text-[10px] text-[#221A14]">
                <div className="flex items-center justify-between font-bold">
                  <span>Protótipo Comparativo S3</span>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.clearBenchmarkReport()}
                    className="rounded px-1 text-[#7A6858] hover:bg-[#EFE2CE]"
                  >
                    Fechar
                  </button>
                </div>
                {snap.benchmarkReport.scenarios.map((sc) => (
                  <div key={sc.name} className="rounded-lg bg-[#F7EFE2] p-1.5">
                    <div className="font-bold">{sc.name}</div>
                    <div className="font-mono-tabular text-[9px] text-[#5C4B3D]">
                      Analítico: {sc.analytical.elapsedComputeMs}ms · pico {sc.analytical.peakPlanarSpeed}m/s · solo{' '}
                      {Math.round(sc.analytical.groundedRatio * 100)}%
                    </div>
                    <div className="font-mono-tabular text-[9px] text-[#8B3E2F]">
                      Rapier 3D: {sc.rapier.elapsedComputeMs}ms · pico {sc.rapier.peakPlanarSpeed}m/s · solo{' '}
                      {Math.round(sc.rapier.groundedRatio * 100)}%
                    </div>
                  </div>
                ))}
                <p className="text-[9px] leading-snug text-[#5C4B3D]">
                  {snap.benchmarkReport.decisionSummary}
                </p>
              </div>
            )}
          </div>

          <div className="pointer-events-auto absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-2">
            {/* Live Surface & Physics Readout */}
            <div className="rounded-2xl border border-[#2A2018]/20 bg-[#221A14]/90 px-4 py-2 text-center text-[#FDF6EC] shadow-lg">
              <div className="flex flex-wrap items-center justify-center gap-3 font-mono-tabular text-xs font-bold">
                <span>Superfície: {snap.playState.surfaceName}</span>
                <span>·</span>
                <span>Vel: {snap.playState.speed.toFixed(1)} m/s</span>
                <span>·</span>
                <span>Rot: {snap.playState.angularSpeed.toFixed(1)} rad/s</span>
                <span>·</span>
                <span>Y: {snap.playState.y.toFixed(2)} m</span>
                <span>·</span>
                <span>Inclinação: {snap.playState.slopeDegrees}°</span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#D8CBB8]">
                WASD mover · Espaço pular/planar · Shift ação · R respawn · Tab editar mapa
              </div>
            </div>

            {/* 1-4 Shape Switcher */}
            <div className="flex items-center gap-1.5 rounded-2xl border border-[#2A2018]/20 bg-[#F7EFE2]/95 p-1.5 shadow-lg">
              {(['sphere', 'cube', 'triangle', 'star'] as ShapeForm[]).map((form, idx) => {
                const active = snap.playState.shape === form;
                return (
                  <button
                    key={form}
                    type="button"
                    onClick={() => engineRef.current?.setShape(form)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                      active
                        ? 'bg-[#221A14] text-[#FDF6EC] shadow-sm'
                        : 'bg-white text-[#3D3127] hover:bg-[#EFE2CE]'
                    }`}
                  >
                    {idx + 1}. {SHAPE_SPECS[form].name}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </main>
  );
};
