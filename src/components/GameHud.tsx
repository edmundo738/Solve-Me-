import React from 'react';
import {
  Circle,
  Compass,
  Eye,
  Gamepad2,
  Hammer,
  Heart,
  Map as MapIcon,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Star,
  Triangle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CameraPerspective, GameHudState, RoomId, ShapeForm } from '../game/types';
import { MOOD_LABELS, SHAPE_SPECS } from '../game/types';

interface GameHudProps {
  hud: GameHudState;
  muted: boolean;
  showGuide: boolean;
  touchEnabled: boolean;
  onSelectShape: (s: ShapeForm) => void;
  onCyclePerspective: () => void;
  onToggleMute: () => void;
  onReset: () => void;
  onToggleGuide: () => void;
  onSwitchRoom: (room: RoomId) => void;
  onToggleTouchControls: () => void;
  devOpen: boolean;
  onToggleDev: () => void;
  onOpenBuilder?: () => void;
}

const PERSPECTIVE_LABELS: Record<CameraPerspective, { full: string; short: string }> = {
  adventure3d: { full: '3D Livre', short: '3D' },
  side25d: { full: '2.5D Lateral', short: '2.5D' },
  isometric: { full: 'Isométrica', short: 'Iso' },
};

const SHAPE_ICONS: Record<ShapeForm, React.ReactNode> = {
  sphere: <Circle className="h-3.5 w-3.5" />,
  cube: <Square className="h-3.5 w-3.5" />,
  triangle: <Triangle className="h-3.5 w-3.5" />,
  star: <Star className="h-3.5 w-3.5" />,
};

const ROOM_OPTIONS: Array<{ id: RoomId; label: string }> = [
  { id: 'room0_vazio', label: 'Sala 00 · Vazia' },
  { id: 'room1_1km2', label: 'Sala 01 · 1 km²' },
  { id: 'room2_ascent', label: 'Sala 02 · Torre' },
  { id: 'room3_secret', label: 'Sala 03 · Secreta' },
];

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  muted,
  showGuide,
  touchEnabled,
  onSelectShape,
  onCyclePerspective,
  onToggleMute,
  onReset,
  onToggleGuide,
  onSwitchRoom,
  onToggleTouchControls,
  devOpen,
  onToggleDev,
  onOpenBuilder,
}) => {
  const activeSpec = SHAPE_SPECS[hud.shape];
  const persp = PERSPECTIVE_LABELS[hud.perspective];

  return (
    <>
      {/* Slim Game Top Corners — zero full-width webpage bar, respects safe areas */}
      <header
        className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-2"
        style={{
          paddingTop: 'max(8px, env(safe-area-inset-top))',
          paddingLeft: 'max(10px, env(safe-area-inset-left))',
          paddingRight: 'max(10px, env(safe-area-inset-right))',
        }}
      >
        {/* Top-Left: Diegetic Status Cluster */}
        <div className="pointer-events-auto flex min-h-[38px] max-w-[60vw] items-center gap-2 rounded-xl border border-white/12 bg-[#1B1510]/80 px-2.5 py-1 text-[11px] text-[#FDF6EC] shadow-md backdrop-blur-md sm:max-w-none sm:gap-2.5 sm:px-3 sm:text-xs">
          <div className="flex items-center gap-0.5 text-[#E86F52]" aria-label={`Vidas ${hud.hearts} de ${hud.maxHearts}`}>
            {Array.from({ length: hud.maxHearts }).map((_, idx) => (
              <Heart
                key={idx}
                className={`h-3.5 w-3.5 ${
                  idx < hud.hearts ? 'fill-[#E86F52] text-[#E86F52]' : 'text-white/25'
                }`}
              />
            ))}
          </div>
          <span className="text-white/30" aria-hidden="true">·</span>
          <span className="font-mono-tabular font-semibold whitespace-nowrap">
            {hud.puzzlesSolved}/{hud.puzzlesTotal}
            <span className="hidden sm:inline font-normal text-[#D8CBB8]"> enigmas</span>
          </span>
          <span className="text-white/30" aria-hidden="true">·</span>
          <span className="font-mono-tabular font-semibold text-[#F4B956] whitespace-nowrap">
            {hud.sparksCollected}/{hud.sparksTotal}
            <span className="hidden sm:inline font-normal text-[#D8CBB8]"> faíscas</span>
          </span>
          <span className="hidden md:inline text-white/30" aria-hidden="true">·</span>
          <span className="hidden md:inline truncate max-w-[160px] text-[#E5D7C3]">
            {hud.roomTitle}
          </span>
          <span className="hidden lg:inline text-white/30" aria-hidden="true">·</span>
          <span className="hidden lg:inline text-[#D8CBB8] whitespace-nowrap">
            {MOOD_LABELS[hud.mood]}
          </span>
          {hud.roomId === 'room3_secret' && (
            <>
              <span className="text-white/30" aria-hidden="true">·</span>
              <span
                className={`font-semibold whitespace-nowrap ${
                  hud.secretDoorOpen ? 'text-[#6FE3A4]' : 'text-[#F4B956]'
                }`}
              >
                {hud.secretDoorOpen ? 'Porta aberta' : 'Porta selada'}
              </span>
            </>
          )}
        </div>

        {/* Top-Right: Compact Game Utility Controls */}
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/12 bg-[#1B1510]/80 p-1 text-[#FDF6EC] shadow-md backdrop-blur-md">
          <button
            type="button"
            onClick={onCyclePerspective}
            title="Trocar perspetiva (V)"
            className="flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors hover:bg-white/12 whitespace-nowrap"
          >
            <Eye className="h-3.5 w-3.5 text-[#F4B956]" />
            <span className="hidden sm:inline">{persp.full}</span>
            <span className="sm:hidden">{persp.short}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Ativar som' : 'Silenciar som'}
            title={muted ? 'Ativar som' : 'Silenciar som'}
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg transition-colors hover:bg-white/12"
          >
            {muted ? <VolumeX className="h-4 w-4 text-white/60" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onReset}
            aria-label="Voltar ao início da sala"
            title="Reiniciar posição (R)"
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg transition-colors hover:bg-white/12"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleGuide}
            aria-label="Salas e controlos"
            title="Salas e controlos"
            className={`flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg transition-colors ${
              showGuide ? 'bg-[#C84B31] text-white' : 'hover:bg-white/12'
            }`}
          >
            <MapIcon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleDev}
            aria-label={devOpen ? 'Fechar inspetor' : 'Abrir inspetor'}
            title="Inspetor do jogo (tecla `)"
            className={`flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg transition-colors ${
              devOpen ? 'bg-[#C84B31] text-white' : 'hover:bg-white/12'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Contextual Prompt (slim non-blocking whisper above bottom dock or below top bar) */}
      {hud.contextPrompt && (
        <div
          className="pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3"
          style={{
            bottom: touchEnabled ? 'calc(max(12px, env(safe-area-inset-bottom)) + 116px)' : '72px',
          }}
        >
          <div className="rounded-lg border border-white/15 bg-[#1B1510]/85 px-3 py-1 text-center text-[11px] font-medium text-[#FDF6EC] shadow-md backdrop-blur-sm sm:text-xs">
            {hud.contextPrompt}
          </div>
        </div>
      )}

      {/* Shape Hotbar: Bottom-center on desktop, compact top-left strip below header on narrow/touch screens */}
      <div
        className="pointer-events-none fixed inset-x-0 z-20 hidden md:flex justify-center"
        style={{ bottom: touchEnabled ? 'calc(max(12px, env(safe-area-inset-bottom)) + 12px)' : 'max(14px, env(safe-area-inset-bottom))' }}
      >
        <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-white/12 bg-[#1B1510]/82 p-1 text-[#FDF6EC] shadow-lg backdrop-blur-md">
          {(['sphere', 'cube', 'triangle', 'star'] as ShapeForm[]).map((shapeKey, index) => {
            const spec = SHAPE_SPECS[shapeKey];
            const active = hud.shape === shapeKey;
            return (
              <button
                key={shapeKey}
                type="button"
                onClick={() => onSelectShape(shapeKey)}
                className={`flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active ? 'bg-white/18 text-white' : 'text-[#D8CBB8] hover:bg-white/10'
                }`}
              >
                <span style={{ color: spec.colorHex }}>{SHAPE_ICONS[shapeKey]}</span>
                <span>{spec.name}</span>
                <span className="font-mono-tabular text-[10px] opacity-55">{index + 1}</span>
              </button>
            );
          })}

          <div className="mx-1 h-5 w-px bg-white/15" />

          <div className="flex items-center gap-1.5 pr-2 font-mono-tabular text-[11px] text-[#D8CBB8] whitespace-nowrap">
            <Compass className="h-3.5 w-3.5 text-[#F4B956]" />
            <span>
              {Math.round(hud.playerPos.x)}, {Math.round(hud.playerPos.z)}
            </span>
            <span className="text-white/30" aria-hidden="true">·</span>
            <span>{hud.speedMetersPerSec.toFixed(1)} m/s</span>
            {hud.isWallWalking && <span className="font-semibold text-[#6FE3A4]">· Escalando</span>}
            {hud.isGliding && <span className="font-semibold text-[#8BB2FF]">· Planando</span>}
          </div>
        </div>
      </div>

      {/* Narrow / Mobile Shape Switcher: Slim centered strip right below top corners */}
      <div
        className="pointer-events-none fixed inset-x-0 z-20 flex justify-center px-2 md:hidden"
        style={{ top: 'calc(max(8px, env(safe-area-inset-top)) + 44px)' }}
      >
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/12 bg-[#1B1510]/80 p-1 shadow-md backdrop-blur-md">
          {(['sphere', 'cube', 'triangle', 'star'] as ShapeForm[]).map((shapeKey) => {
            const spec = SHAPE_SPECS[shapeKey];
            const active = hud.shape === shapeKey;
            return (
              <button
                key={shapeKey}
                type="button"
                onClick={() => onSelectShape(shapeKey)}
                className={`flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  active ? 'bg-white/20 text-white' : 'text-[#D8CBB8]'
                }`}
              >
                <span style={{ color: spec.colorHex }}>{SHAPE_ICONS[shapeKey]}</span>
                <span>{spec.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Room Transition Banner */}
      {hud.roomCompletedBanner && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center p-4">
          <div className="rounded-2xl border border-white/20 bg-[#1B1510]/90 px-6 py-4 text-center text-[#FDF6EC] shadow-2xl backdrop-blur-md">
            <p className="font-display text-xl font-bold sm:text-2xl">Portal Atravessado</p>
            <p className="mt-1 text-xs text-[#D8CBB8] sm:text-sm">Avançando para a próxima sala...</p>
          </div>
        </div>
      )}

      {/* Docked Corner Panel: Rooms, Shape Hint & Quick Options (Never covers the center viewport!) */}
      {showGuide && (
        <aside
          className="fixed z-40 flex max-h-[75dvh] w-[min(320px,calc(100vw-20px))] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#1B1510]/94 text-[#FDF6EC] shadow-2xl backdrop-blur-md"
          style={{
            top: 'calc(max(8px, env(safe-area-inset-top)) + 44px)',
            right: 'max(10px, env(safe-area-inset-right))',
          }}
        >
          <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="font-display text-sm font-bold truncate">{hud.roomTitle}</div>
              <div className="text-[11px] text-[#D8CBB8] truncate">
                {activeSpec.name} · {activeSpec.abilityName}
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleGuide}
              aria-label="Fechar painel"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#D8CBB8] hover:bg-white/12 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="studio-scroll space-y-3 overflow-y-auto p-3.5 text-xs">
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-[#A99B89]">Selecionar Sala</div>
              <div className="grid grid-cols-2 gap-1.5">
                {ROOM_OPTIONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      onSwitchRoom(r.id);
                      onToggleGuide();
                    }}
                    className={`min-h-[36px] rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                      hud.roomId === r.id
                        ? 'bg-[#C84B31] text-white'
                        : 'bg-white/8 text-[#EFE2CE] hover:bg-white/15'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-white/6 p-2.5 text-[11px] leading-relaxed text-[#D8CBB8]">
              <div className="font-semibold text-[#FDF6EC]">{activeSpec.hint}</div>
              <div className="mt-1.5">
                Teclado: WASD mover · Espaço pular/planar · Shift/F ação · E copiar · V perspetiva · 1-4 formas
              </div>
              <div className="mt-1">
                Toque: Analógico esquerdo · Arrastar ecrã para rodar câmara · Botões direitos para pular/ação
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={onToggleTouchControls}
                className="flex min-h-[36px] items-center justify-between rounded-lg bg-white/8 px-3 py-1.5 text-[11px] font-semibold text-[#EFE2CE] hover:bg-white/15"
              >
                <span className="flex items-center gap-2">
                  <Gamepad2 className="h-3.5 w-3.5 text-[#F4B956]" />
                  Controlos táteis no ecrã
                </span>
                <span className={touchEnabled ? 'text-[#6FE3A4]' : 'text-white/50'}>
                  {touchEnabled ? 'Ativos' : 'Ocultos'}
                </span>
              </button>

              {onOpenBuilder && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleGuide();
                    onOpenBuilder();
                  }}
                  className="flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-[#2F7A6D] px-3 py-1.5 text-xs font-bold text-white hover:opacity-95"
                >
                  <Hammer className="h-3.5 w-3.5" />
                  Abrir Construtor de Mundo
                </button>
              )}
            </div>
          </div>
        </aside>
      )}
    </>
  );
};
