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

  const maxRadius = 42;

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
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
    // Screen Y up => positive forward movement (+1)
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
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-4 pb-4 sm:px-6 sm:pb-6">
      {/* Left Thumb Zone: Analog Virtual Joystick */}
      <div
        ref={padRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-label="Controle direcional"
        className="pointer-events-auto relative flex h-28 w-28 touch-none items-center justify-center rounded-full border-2 border-[#2A2018]/25 bg-[#F6EDE0]/80 shadow-md sm:h-32 sm:w-32"
      >
        {/* Crosshair markings */}
        <div className="pointer-events-none absolute inset-3 rounded-full border border-dashed border-[#2A2018]/20" />
        <div
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
            backgroundColor: spec.colorHex,
          }}
          className={`pointer-events-none h-12 w-12 rounded-full border-2 border-[#1F1712] shadow-sm transition-transform ${
            knob.active ? 'duration-0 scale-105' : 'duration-150'
          }`}
        />
      </div>

      {/* Right Thumb Zone: Copy, Action & Jump Cluster */}
      <div className="pointer-events-auto flex items-end gap-2.5 sm:gap-3">
        {/* Copy Form Button (highlights strongly when near a Totem or Enemy) */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onCopy();
          }}
          title={copyTargetLabel || 'Copiar Molde (E)'}
          className={`flex min-h-[52px] min-w-[52px] flex-col items-center justify-center rounded-2xl border-2 px-3 py-2 text-xs font-semibold transition-transform active:scale-95 ${
            hasCopyTarget
              ? 'border-[#1E1610] bg-[#E5A93C] text-[#1E1610] shadow-md'
              : 'border-[#2A2018]/25 bg-[#F6EDE0]/88 text-[#3D3127]'
          }`}
        >
          <Copy className="h-4 w-4" />
          <span className="mt-0.5 whitespace-nowrap">Copiar</span>
        </button>

        {/* Shape Special Action Button */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onAction();
          }}
          className="flex min-h-[56px] min-w-[58px] flex-col items-center justify-center rounded-2xl border-2 border-[#2A2018]/30 bg-[#F6EDE0]/92 px-3 py-2 text-xs font-semibold text-[#221A14] shadow-sm transition-transform active:scale-95"
        >
          <Sparkles className="h-4 w-4" style={{ color: spec.colorHex }} />
          <span className="mt-0.5 whitespace-nowrap">{actionShort}</span>
        </button>

        {/* Primary Jump Button */}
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
          className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 border-[#1E1610] bg-[#C84B31] text-white shadow-md transition-transform active:scale-95 sm:h-[68px] sm:w-[68px]"
        >
          <ArrowUp className="h-6 w-6 stroke-[2.5]" />
          <span className="text-[11px] font-bold leading-none">Pular</span>
        </button>
      </div>
    </div>
  );
};
