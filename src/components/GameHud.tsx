import React from 'react';
import {
  Bug,
  Circle,
  Compass,
  Eye,
  HelpCircle,
  RotateCcw,
  Square,
  Star,
  Triangle,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CameraPerspective, GameHudState, RoomId, ShapeForm } from '../game/types';
import { MOOD_LABELS, SHAPE_SPECS } from '../game/types';

interface GameHudProps {
  hud: GameHudState;
  muted: boolean;
  showGuide: boolean;
  onSelectShape: (s: ShapeForm) => void;
  onCyclePerspective: () => void;
  onToggleMute: () => void;
  onReset: () => void;
  onToggleGuide: () => void;
  onSwitchRoom: (room: RoomId) => void;
  devOpen: boolean;
  onToggleDev: () => void;
}

const PERSPECTIVE_LABELS: Record<CameraPerspective, string> = {
  adventure3d: '3D Livre',
  side25d: '2.5D Lateral',
  isometric: 'Isométrica',
};

const SHAPE_ICONS: Record<ShapeForm, React.ReactNode> = {
  sphere: <Circle className="h-4 w-4" />,
  cube: <Square className="h-4 w-4" />,
  triangle: <Triangle className="h-4 w-4" />,
  star: <Star className="h-4 w-4" />,
};

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  muted,
  showGuide,
  onSelectShape,
  onCyclePerspective,
  onToggleMute,
  onReset,
  onToggleGuide,
  onSwitchRoom,
  devOpen,
  onToggleDev,
}) => {
  const activeSpec = SHAPE_SPECS[hud.shape];

  return (
    <>
      {/* Slim Top Bar (≤ 10% viewport height, clean unboxed metadata with · separators) */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-3 pt-2.5 sm:px-5 sm:pt-3">
        <div className="pointer-events-auto flex min-h-[40px] items-center gap-2.5 rounded-xl border border-[#2A2018]/20 bg-[#F7EFE2]/92 px-3 py-1.5 text-xs text-[#221A14] shadow-sm">
          <span className="font-display text-sm font-bold tracking-tight text-[#B84A2E] whitespace-nowrap">
            Moldes
          </span>
          <span className="text-[#8B7765]" aria-hidden="true">·</span>
          <span className="hidden sm:inline font-medium text-[#3B2F26] whitespace-nowrap">
            {hud.roomTitle}
          </span>
          <span className="hidden sm:inline text-[#8B7765]" aria-hidden="true">·</span>
          <span className="font-mono-tabular font-semibold whitespace-nowrap">
            Enigmas {hud.puzzlesSolved}/{hud.puzzlesTotal}
          </span>
          <span className="text-[#8B7765]" aria-hidden="true">·</span>
          <span className="font-mono-tabular font-semibold text-[#B46918] whitespace-nowrap">
            Faíscas {hud.sparksCollected}/{hud.sparksTotal}
          </span>
          <span className="text-[#8B7765]" aria-hidden="true">·</span>
          <span className="font-mono-tabular font-semibold text-[#C84B31] whitespace-nowrap">
            Vidas {hud.hearts}/{hud.maxHearts}
          </span>
          {hud.roomId === 'room3_secret' && (
            <>
              <span className="text-[#8B7765]" aria-hidden="true">·</span>
              <span
                className={`font-semibold whitespace-nowrap ${
                  hud.secretDoorOpen ? 'text-[#2F7A6D]' : 'text-[#8B4A2E]'
                }`}
              >
                Porta {hud.secretDoorOpen ? 'Aberta' : 'Selada'}
              </span>
            </>
          )}
          <span className="text-[#8B7765]" aria-hidden="true">·</span>
          <span className="font-semibold text-[#3B2F26] whitespace-nowrap">
            {MOOD_LABELS[hud.mood]}
          </span>
        </div>

        {/* Right Functional Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCyclePerspective}
            title="Trocar Perspectiva (V)"
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#2A2018]/20 bg-[#F7EFE2]/92 px-2.5 py-1.5 text-xs font-semibold text-[#221A14] shadow-sm transition-colors hover:bg-[#EFE2CE] whitespace-nowrap"
          >
            <Eye className="h-3.5 w-3.5 text-[#C84B31]" />
            <span>{PERSPECTIVE_LABELS[hud.perspective]}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Ativar som' : 'Silenciar som'}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#2A2018]/20 bg-[#F7EFE2]/92 text-[#221A14] shadow-sm transition-colors hover:bg-[#EFE2CE]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onReset}
            aria-label="Voltar ao Ponto A"
            title="Reiniciar no Ponto A (R)"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#2A2018]/20 bg-[#F7EFE2]/92 text-[#221A14] shadow-sm transition-colors hover:bg-[#EFE2CE]"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleGuide}
            aria-label="Ajuda e controles"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#2A2018]/20 bg-[#F7EFE2]/92 text-[#221A14] shadow-sm transition-colors hover:bg-[#EFE2CE]"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleDev}
            aria-label={devOpen ? 'Fechar menu de desenvolvedor' : 'Menu de desenvolvedor'}
            title="Menu de desenvolvedor (tecla `)"
            className={`flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border shadow-sm transition-colors ${
              devOpen
                ? 'border-[#1E1610] bg-[#C84B31] text-white'
                : 'border-[#2A2018]/20 bg-[#F7EFE2]/92 text-[#221A14] hover:bg-[#EFE2CE]'
            }`}
          >
            <Bug className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Bottom Center Dock: Shape Morph Selector + Live 1 km² Telemetry */}
      <div className="pointer-events-none fixed inset-x-0 bottom-3 z-20 hidden lg:flex flex-col items-center gap-1.5">
        {hud.contextPrompt && (
          <div className="rounded-xl border border-[#2A2018]/25 bg-[#241B15]/90 px-3.5 py-1.5 text-xs font-medium text-[#FDF6EC] shadow-md">
            {hud.contextPrompt}
          </div>
        )}

        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-[#2A2018]/20 bg-[#F7EFE2]/94 p-1.5 shadow-md">
          {(['sphere', 'cube', 'triangle', 'star'] as ShapeForm[]).map((shapeKey, index) => {
            const spec = SHAPE_SPECS[shapeKey];
            const active = hud.shape === shapeKey;
            return (
              <button
                key={shapeKey}
                type="button"
                onClick={() => onSelectShape(shapeKey)}
                className={`flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  active
                    ? 'bg-[#221A14] text-[#FDF6EC] shadow-sm'
                    : 'text-[#4A3B2F] hover:bg-[#E7DAC6]'
                }`}
              >
                <span style={{ color: active ? spec.colorHex : '#5C4B3D' }}>
                  {SHAPE_ICONS[shapeKey]}
                </span>
                <span>{spec.name}</span>
                <span className="font-mono-tabular text-[10px] opacity-60">{index + 1}</span>
              </button>
            );
          })}

          <div className="h-6 w-px bg-[#2A2018]/15" />

          <div className="flex items-center gap-2 px-2 text-[11px] text-[#5C4B3D] font-mono-tabular whitespace-nowrap">
            <Compass className="h-3.5 w-3.5 text-[#C84B31]" />
            <span>
              {Math.round(hud.playerPos.x)}m, {Math.round(hud.playerPos.z)}m
            </span>
            <span aria-hidden="true">·</span>
            <span>{hud.speedMetersPerSec.toFixed(1)} m/s</span>
            {hud.isWallWalking && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#2F7A6D]">Escalando</span>
              </>
            )}
            {hud.isGliding && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#4E6BBF]">Planando</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Mobile & Tablet Compact Shape Switcher (Centered below slim header so thumbs don't collide) */}
      <div className="pointer-events-none fixed inset-x-0 top-14 z-20 flex flex-col items-center gap-1.5 px-3 lg:hidden">
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-[#2A2018]/20 bg-[#F7EFE2]/92 p-1 shadow-sm">
          {(['sphere', 'cube', 'triangle', 'star'] as ShapeForm[]).map((shapeKey) => {
            const spec = SHAPE_SPECS[shapeKey];
            const active = hud.shape === shapeKey;
            return (
              <button
                key={shapeKey}
                type="button"
                onClick={() => onSelectShape(shapeKey)}
                className={`flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                  active ? 'bg-[#221A14] text-[#FDF6EC]' : 'text-[#4A3B2F]'
                }`}
              >
                <span style={{ color: active ? spec.colorHex : '#5C4B3D' }}>
                  {SHAPE_ICONS[shapeKey]}
                </span>
                <span>{spec.name}</span>
              </button>
            );
          })}
        </div>

        {hud.contextPrompt && (
          <div className="rounded-lg bg-[#241B15]/90 px-3 py-1 text-[11px] font-medium text-[#FDF6EC] shadow-sm text-center">
            {hud.contextPrompt}
          </div>
        )}
      </div>

      {/* Room Transition Banner */}
      {hud.roomCompletedBanner && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center">
          <div className="rounded-2xl border-2 border-[#241B15] bg-[#F7EFE2] px-7 py-5 text-center shadow-xl">
            <p className="font-display text-2xl font-bold text-[#221A14]">
              Portal Atravessado
            </p>
            <p className="mt-1 text-sm text-[#5C4B3D]">
              Avançando para a próxima sala...
            </p>
          </div>
        </div>
      )}

      {/* Quick Guide & Room Selector Drawer */}
      {showGuide && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4"
          onClick={onToggleGuide}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[#2A2018]/20 bg-[#F7EFE2] p-5 text-[#221A14] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2A2018]/12 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold">
                  Guia da Câmara de Testes (1 km²)
                </h2>
                <p className="text-xs text-[#6B5A4B]">
                  {activeSpec.name} · {activeSpec.abilityName} — {activeSpec.hint}
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleGuide}
                className="rounded-lg bg-[#221A14] px-3 py-1.5 text-xs font-semibold text-[#FDF6EC]"
              >
                Fechar
              </button>
            </div>

            <div className="mt-4 grid gap-3 text-xs text-[#3D3127] sm:grid-cols-2">
              <div className="rounded-xl border border-[#2A2018]/12 bg-[#EFE4D2] p-3">
                <p className="font-bold text-[#B84A2E]">PC / Teclado</p>
                <p className="mt-1.5 leading-relaxed">
                  WASD ou Setas: Mover · Espaço: Pular / Planar · Shift ou F: Ação da Forma · E: Copiar Molde próximo · V: Trocar Perspectiva · Q/Z ou arrastar (horizontal e vertical): Órbita da câmera · 1-4: Trocar forma
                </p>
              </div>
              <div className="rounded-xl border border-[#2A2018]/12 bg-[#EFE4D2] p-3">
                <p className="font-bold text-[#2F7A6D]">Celular Android / Toque</p>
                <p className="mt-1.5 leading-relaxed">
                  Analógico esquerdo: Mover e escalar · Arrastar centro da tela: Girar câmera · Botões direitos: Pular, Ação da Forma e Copiar Totem/Inimigo.
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#2A2018]/12 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSwitchRoom('room0_vazio');
                    onToggleGuide();
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    hud.roomId === 'room0_vazio'
                      ? 'bg-[#C84B31] text-white'
                      : 'border border-[#2A2018]/20 bg-white text-[#221A14]'
                  }`}
                >
                  Sala 00 · Vazia
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSwitchRoom('room1_1km2');
                    onToggleGuide();
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    hud.roomId === 'room1_1km2'
                      ? 'bg-[#C84B31] text-white'
                      : 'border border-[#2A2018]/20 bg-white text-[#221A14]'
                  }`}
                >
                  Sala 01 · 1 km²
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSwitchRoom('room2_ascent');
                    onToggleGuide();
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    hud.roomId === 'room2_ascent'
                      ? 'bg-[#C84B31] text-white'
                      : 'border border-[#2A2018]/20 bg-white text-[#221A14]'
                  }`}
                >
                  Sala 02 · Torre
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSwitchRoom('room3_secret');
                    onToggleGuide();
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    hud.roomId === 'room3_secret'
                      ? 'bg-[#C84B31] text-white'
                      : 'border border-[#2A2018]/20 bg-white text-[#221A14]'
                  }`}
                >
                  Sala 03 · Secreta
                </button>
              </div>
              <span className="text-[11px] text-[#6B5A4B]">
                WebGPU / Anime Toon · Estilo Solar Angola
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
