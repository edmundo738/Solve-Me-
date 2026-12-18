/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Wb20Viewer } from './wb20/Wb20Viewer';
import { Wb20MeshPreview } from './wb20/Wb20MeshPreview';
import { Wb20TestPortal } from './wb20/Wb20TestPortal';
import { Wb20EditorTester } from './wb20/Wb20EditorTester';
import Wb20Slice from './wb20/Wb20Slice';
import { DevBuilderStudio } from './components/DevBuilderStudio';
import { DevMenu } from './components/DevMenu';
import { GameHud } from './components/GameHud';
import { TouchControls } from './components/TouchControls';
import { soundEngine } from './game/audio';
import { subscribeDebug } from './game/debugEvents';
import { GameEngine } from './game/GameEngine';
import { ROOMS } from './game/levels';
import type { GameHudState, RoomId, ShapeForm } from './game/types';

const INITIAL_HUD: GameHudState = {
  roomId: 'room1_1km2',
  roomTitle: 'Sala 01 · Câmara de 1 km²',
  shape: 'sphere',
  unlockedShapes: ['sphere', 'cube', 'triangle', 'star'],
  perspective: 'adventure3d',
  mood: 'calm',
  hearts: 3,
  maxHearts: 3,
  puzzlesSolved: 0,
  puzzlesTotal: 4,
  sparksCollected: 0,
  sparksTotal: 8,
  playerPos: { x: 0, y: 0.6, z: 22 },
  speedMetersPerSec: 0,
  isWallWalking: false,
  isGliding: false,
  contextPrompt: null,
  nearbyCopyTarget: null,
  portalUnlocked: false,
  secretDoorOpen: false,
  roomCompletedBanner: false,
};

/**
 * Gate WB20 (Q-001 — standalone): o visualizador de topologia roda NA
 * aplicação real, sob os contratos da arquitura principal, sem tocar no
 * editor. `/?wb20=1[&scenario=…]` → instrumento; resto → jogo inalterado.
 */
/**
 * Gate WB20 (Q-001) + Round 4.7 — roteamento do preview:
 *   `/` (raiz sem parâmetros) → PÁGINA DE TESTES (portal);
 *   `/?wb20=test`            → mesmo portal;
 *   `/?wb20=editor`          → EDITOR & TESTER3D;
 *   `/?wb20=game`            → jogo (Moldes) inalterado;
 *   `/?wb20=1[&mesh=…]`      → instrumentos existentes (viewer/malha);
 *   outros parâmetros (?room, ?debug, ?editor=1, …) → jogo como antes.
 */
export default function App() {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const wb20 = params.get('wb20');
    if (wb20 === null) {
      // Raiz LIMPA = página de testes (pedido do proprietário). Parâmetros
      // de jogo continuam a abrir o jogo — nada é prender.
      return [...params.keys()].length === 0 ? <Wb20TestPortal /> : <GameApp />;
    }
    if (wb20 === 'test') return <Wb20TestPortal />;
    if (wb20 === 'editor') return <Wb20EditorTester />;
    if (wb20 === 'slice') return <Wb20Slice />;
    if (wb20 === 'game') return <GameApp />;
    if (wb20 === '1') {
      const mesh = params.get('mesh');
      // Round 4.2: preview3D das paredes (malha real dos construtores);
      // sem `mesh` → visualizador de topologia como até agora.
      return mesh ? <Wb20MeshPreview initialShape={mesh} /> : <Wb20Viewer />;
    }
  }
  return <GameApp />;
}
function GameApp() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<GameHudState>(INITIAL_HUD);
  const [telemetry, setTelemetry] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showDev, setShowDev] = useState(false);
  const [touchOverride, setTouchOverride] = useState<'auto' | 'on' | 'off'>('auto');
  const [isTouchViewport, setIsTouchViewport] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      window.innerWidth < 1024
    );
  });
  const [devBuilderOpen, setDevBuilderOpen] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('devbuilder') === '1' || params.get('editor') === '1';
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

  const showTouchControls =
    touchOverride === 'on' ? true : touchOverride === 'off' ? false : isTouchViewport;

  useEffect(() => {
    return subscribeDebug((entry) => {
      if (entry.msg.startsWith('📷')) setTelemetry(entry.msg);
    });
  }, []);

  const keysRef = useRef<Set<string>>(new Set());
  const touchMoveRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragOrbitRef = useRef<{ active: boolean; lastX: number; lastY: number; pointerId: number | null }>({
    active: false,
    lastX: 0,
    lastY: 0,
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
    if (devBuilderOpen) return;
    const el = mountRef.current;
    if (!el) return;

    const engine = new GameEngine(el, (nextHud) => {
      setHud(nextHud);
    });
    engineRef.current = engine;

    // Dev conveniences: ?room=room3_secret&debug=1
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam && roomParam in ROOMS) engine.loadRoom(roomParam as RoomId);
    if (params.get('debug') === '1') setShowDev(true);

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
      } else if (code === 'Backquote') {
        e.preventDefault();
        setShowDev((v) => !v);
      } else if (code === 'Escape') {
        setShowDev(false);
        setShowGuide(false);
      } else if (code === 'ControlLeft' || code === 'ControlRight') {
        engine.setInput({ crouchHeld: true });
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
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
        engine.setInput({ crouchHeld: false });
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
  }, [devBuilderOpen, syncMovementInput]);

  // Center-screen drag / swipe to orbit camera smoothly on both Android & PC
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragOrbitRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, pointerId: e.pointerId };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOrbitRef.current.active || dragOrbitRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragOrbitRef.current.lastX;
    const dy = e.clientY - dragOrbitRef.current.lastY;
    dragOrbitRef.current.lastX = e.clientX;
    dragOrbitRef.current.lastY = e.clientY;
    engineRef.current?.setInput({ cameraYawDelta: -dx * 0.0065, cameraPitchDelta: -dy * 0.0045 });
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

  if (devBuilderOpen) {
    return (
      <DevBuilderStudio
        onExitToGame={() => {
          setDevBuilderOpen(false);
        }}
      />
    );
  }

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

      {/* Camera telemetry (only shown while DEV mode is active) */}
      {showDev && telemetry && (
        <div className="pointer-events-none absolute left-1/2 top-[46px] z-30 -translate-x-1/2 rounded bg-black/65 px-2 py-1 font-mono text-[10px] leading-tight text-white">
          {telemetry}
        </div>
      )}

      {/* Cinematic vignette — pure CSS, zero GPU post-processing cost */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(0,0,0,0) 56%, rgba(12,7,4,0.20) 100%)',
        }}
      />

      {/* Semantic HUD Overlay */}
      <GameHud
        hud={hud}
        muted={muted}
        showGuide={showGuide}
        touchEnabled={showTouchControls}
        onSelectShape={handleSelectShape}
        onCyclePerspective={() => engineRef.current?.cyclePerspective()}
        onToggleMute={handleToggleMute}
        onReset={() => engineRef.current?.resetToSpawn()}
        onToggleGuide={() => setShowGuide((prev) => !prev)}
        onSwitchRoom={handleSwitchRoom}
        onToggleTouchControls={() => setTouchOverride(showTouchControls ? 'off' : 'on')}
        devOpen={showDev}
        onToggleDev={() => setShowDev((prev) => !prev)}
        onOpenBuilder={() => {
          setShowDev(false);
          setDevBuilderOpen(true);
        }}
      />

      {/* Developer inspector drawer */}
      <DevMenu
        open={showDev}
        engine={engineRef.current}
        onToggle={() => setShowDev((prev) => !prev)}
        onOpenDevBuilder={() => {
          setShowDev(false);
          setDevBuilderOpen(true);
        }}
      />

      {/* Mobile & Touch Controls (auto on touch/mobile screens, toggleable on desktop) */}
      {showTouchControls && (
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
      )}
    </main>
  );
}
