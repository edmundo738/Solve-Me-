import React, { useRef, useState } from 'react';
import { ArrowUp, Copy, Sparkles } from 'lucide-react';
import type { ShapeForm } from '../game/types';
import { SHAPE_SPECS } from '../game/types';

interface TouchControlsProps {
  currentShape: ShapeForm;
  hasCopyTarget: boolean;
  copyTargetLabel?: string;
  onMove: (x: number, y: number) => void;
  onJumpStart: () => void;
  onJumpEnd: () => void;
  onAction: () => void;
  onCopy: () => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  currentShape,
  hasCopyTarget,
  copyTargetLabel,
  onMove,
  onJumpStart,
  onJumpEnd,
  onAction,
  onCopy,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxRadius = Math.max(28, rect.width * 0.36);
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnob({ x: dx, y: dy, active: true });
    onMove(dx / maxRadius, -dy / maxRadius);
  };

  const resetStick = () => {
    activePointerId.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onMove(0, 0);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerId.current = e.pointerId;
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    resetStick();
  };

  const spec = SHAPE_SPECS[currentShape];
  const actionShort =
    currentShape === 'cube'
      ? 'Pisar'
      : currentShape === 'star'
        ? 'Pulso'
        : currentShape === 'triangle'
          ? 'Impulso'
          : 'Arranque';

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between"
      style={{
        paddingLeft: 'max(12px, env(safe-area-inset-left))',
        paddingRight: 'max(12px, env(safe-area-inset-right))',
        paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
      }}
    >
      {/* Left Thumb Zone: Proportional Analog Virtual Joystick */}
      <div
        ref={padRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-label="Controle direcional"
        style={{
          width: 'clamp(88px, 22vw, 118px)',
          height: 'clamp(88px, 22vw, 118px)',
        }}
        className="pointer-events-auto relative flex touch-none items-center justify-center rounded-full border border-white/20 bg-[#1B1510]/55 shadow-lg backdrop-blur-sm"
      >
        <div className="pointer-events-none absolute inset-2.5 rounded-full border border-dashed border-white/20" />
        <div
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
            backgroundColor: spec.colorHex,
            width: 'clamp(38px, 9.5vw, 48px)',
            height: 'clamp(38px, 9.5vw, 48px)',
          }}
          className={`pointer-events-none rounded-full border-2 border-[#1B1510] shadow-md transition-transform ${
            knob.active ? 'duration-0 scale-105' : 'duration-150'
          }`}
        />
      </div>

      {/* Right Thumb Zone: Compact Proportional Action Cluster */}
      <div className="pointer-events-auto flex items-end gap-2 sm:gap-2.5">
        {hasCopyTarget && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onCopy();
            }}
            title={copyTargetLabel || 'Copiar Molde (E)'}
            style={{
              minWidth: 'clamp(46px, 12vw, 54px)',
              minHeight: 'clamp(46px, 12vw, 54px)',
            }}
            className="flex flex-col items-center justify-center rounded-2xl border border-[#1E1610] bg-[#E5A93C] px-2.5 py-1.5 text-[11px] font-bold text-[#1E1610] shadow-md transition-transform active:scale-95"
          >
            <Copy className="h-4 w-4" />
            <span className="mt-0.5 leading-none whitespace-nowrap">Copiar</span>
          </button>
        )}

        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onAction();
          }}
          style={{
            minWidth: 'clamp(50px, 13vw, 58px)',
            minHeight: 'clamp(50px, 13vw, 58px)',
          }}
          className="flex flex-col items-center justify-center rounded-2xl border border-white/20 bg-[#1B1510]/65 px-2.5 py-1.5 text-[11px] font-semibold text-[#FDF6EC] shadow-md backdrop-blur-sm transition-transform active:scale-95"
        >
          <Sparkles className="h-4 w-4" style={{ color: spec.colorHex }} />
          <span className="mt-0.5 leading-none whitespace-nowrap">{actionShort}</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onJumpStart();
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            onJumpEnd();
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            onJumpEnd();
          }}
          style={{
            width: 'clamp(56px, 15vw, 66px)',
            height: 'clamp(56px, 15vw, 66px)',
          }}
          className="flex flex-col items-center justify-center rounded-full border-2 border-[#1B1510] bg-[#C84B31] text-white shadow-lg transition-transform active:scale-95"
        >
          <ArrowUp className="h-5 w-5 stroke-[2.5]" />
          <span className="text-[10px] font-bold leading-none">Pular</span>
        </button>
      </div>
    </div>
  );
};
