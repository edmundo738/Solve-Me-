/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { TouchControls } from './components/TouchControls';
import { soundEngine } from './game/audio';
import { GameEngine } from './game/GameEngine';
import type { GameHudState, RoomId, ShapeForm } from './game/types';

const INITIAL_HUD: GameHudState = {
  roomId: 'room1_1km2',
  roomTitle: 'Sala 01 · Câmara de 1 km²',
  shape: 'sphere',
  unlockedShapes: ['sphere', 'cube', 'triangle', 'star'],
  perspective: 'adventure3d',
  mood: 'happy',
  hearts: 3,
  maxHearts: 3,
  puzzlesSolved: 0,
  puzzlesTotal: 2,
  sparksCollected: 0,
  sparksTotal: 8,
  playerPos: { x: 0, y: 0.6, z: 22 },
  speedMetersPerSec: 0,
  isWallWalking: false,
  isGliding: false,
  contextPrompt: null,
  nearbyCopyTarget: null,
  portalUnlocked: false,
  roomCompletedBanner: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<GameHudState>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const keysRef = useRef<Set<string>>(new Set());
  const touchMoveRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragOrbitRef = useRef<{ active: boolean; lastX: number; pointerId: number | null }>({
    active: false,
    lastX: 0,
    pointerId: null,
  });

  const syncMovementInput = useCallback(() => {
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

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new GameEngine(el, (nextHud) => {
      setHud(nextHud);
    });
    engineRef.current = engine;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const code = e.code;
      keysRef.current.add(code);

      if (code === 'Space') {
        e.preventDefault();
        engine.setInput({ jumpPressed: true, jumpHeld: true });
      } else if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyF') {
        engine.setInput({ actionPressed: true });
      } else if (code === 'KeyE') {
        engine.setInput({ copyPressed: true });
      } else if (code === 'KeyV') {
        engine.cyclePerspective();
      } else if (code === 'KeyR') {
        engine.resetToSpawn();
      } else if (code === 'Digit1') {
        engine.setShape('sphere');
      } else if (code === 'Digit2') {
        engine.setShape('cube');
      } else if (code === 'Digit3') {
        engine.setShape('triangle');
      } else if (code === 'Digit4') {
        engine.setShape('star');
      } else if (code === 'KeyQ') {
        engine.setInput({ cameraYawDelta: -0.35 });
      } else if (code === 'KeyZ' || code === 'KeyC') {
        engine.setInput({ cameraYawDelta: 0.35 });
      }
      syncMovementInput();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      if (e.code === 'Space') {
        engine.setInput({ jumpHeld: false });
      }
      syncMovementInput();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      engine.dispose();
      engineRef.current = null;
    };
  }, [syncMovementInput]);

  // Center-screen drag / swipe to orbit camera smoothly on both Android & PC
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragOrbitRef.current = { active: true, lastX: e.clientX, pointerId: e.pointerId };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOrbitRef.current.active || dragOrbitRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragOrbitRef.current.lastX;
    dragOrbitRef.current.lastX = e.clientX;
    engineRef.current?.setInput({ cameraYawDelta: -dx * 0.0065 });
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragOrbitRef.current.pointerId === e.pointerId) {
      dragOrbitRef.current.active = false;
      dragOrbitRef.current.pointerId = null;
    }
  };

  const handleTouchMove = useCallback(
    (x: number, y: number) => {
      touchMoveRef.current = { x, y };
      syncMovementInput();
    },
    [syncMovementInput]
  );

  const handleSelectShape = (s: ShapeForm) => {
    engineRef.current?.setShape(s);
  };

  const handleToggleMute = () => {
    const next = !muted;
    soundEngine.muted = next;
    setMuted(next);
  };

  const handleSwitchRoom = (room: RoomId) => {
    engineRef.current?.loadRoom(room);
  };

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#F6E6CC]">
      {/* Dedicated WebGPU / WebGL Canvas Container */}
      <div
        ref={mountRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        className="h-full w-full touch-none"
      />

      {/* Semantic HUD Overlay */}
      <GameHud
        hud={hud}
        muted={muted}
        showGuide={showGuide}
        onSelectShape={handleSelectShape}
        onCyclePerspective={() => engineRef.current?.cyclePerspective()}
        onToggleMute={handleToggleMute}
        onReset={() => engineRef.current?.resetToSpawn()}
        onToggleGuide={() => setShowGuide((prev) => !prev)}
        onSwitchRoom={handleSwitchRoom}
      />

      {/* Mobile & Touch Controls (always reachable on Android/tablet and usable for testing on PC) */}
      <TouchControls
        currentShape={hud.shape}
        hasCopyTarget={Boolean(hud.nearbyCopyTarget)}
        copyTargetLabel={hud.nearbyCopyTarget?.label}
        onMove={handleTouchMove}
        onJumpStart={() => engineRef.current?.setInput({ jumpPressed: true, jumpHeld: true })}
        onJumpEnd={() => engineRef.current?.setInput({ jumpHeld: false })}
        onAction={() => engineRef.current?.setInput({ actionPressed: true })}
        onCopy={() => engineRef.current?.setInput({ copyPressed: true })}
      />
    </main>
  );
}
