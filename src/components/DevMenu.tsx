import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Hammer, Minimize2, Maximize2, X } from 'lucide-react';
import type { GameEngine } from '../game/GameEngine';
import type { EnemyKind, RoomId, ShapeForm } from '../game/types';
import { MOOD_LABELS, SHAPE_SPECS } from '../game/types';
import { clearDebugLog, getDebugLog, subscribeDebug, type DebugEntry } from '../game/debugEvents';

interface DebugInfo {
  fps: number;
  drawCalls: number;
  roomId: RoomId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  shape: ShapeForm;
  mood: keyof typeof MOOD_LABELS;
  hearts: number;
  timeScale: number;
  enemies: number;
  sparks: string;
  puzzles: string;
  godMode: boolean;
  noclip: boolean;
  portalUnlocked: boolean;
  secretDoorOpen: boolean;
}

interface Poi {
  label: string;
  x: number;
  y: number;
  z: number;
}

interface DevMenuProps {
  open: boolean;
  engine: GameEngine | null;
  onToggle: () => void;
  onOpenDevBuilder?: () => void;
}

type SectionId = 'player' | 'world' | 'debug' | 'log';

const ROOMS_LIST: { id: RoomId; label: string }[] = [
  { id: 'room0_vazio', label: '00 · Vazia' },
  { id: 'room1_1km2', label: '01 · 1 km²' },
  { id: 'room2_ascent', label: '02 · Torre' },
  { id: 'room3_secret', label: '03 · Secreta' },
];

const btn =
  'min-h-[32px] rounded-lg border border-white/12 bg-white/8 px-2 py-1 text-[11px] font-semibold text-[#EFE2CE] transition-colors hover:bg-white/16 active:scale-95';
const btnActive =
  'min-h-[32px] rounded-lg border border-[#C84B31] bg-[#C84B31] px-2 py-1 text-[11px] font-semibold text-white transition-colors active:scale-95';

function InspectorSlider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const { label, value, min, max, step, onChange, format } = props;
  return (
    <label className="block text-[11px] text-[#E5D7C3]">
      <span className="mb-0.5 flex items-center justify-between font-medium">
        <span>{label}</span>
        <span className="font-mono-tabular text-[#F4B956]">
          {(format ?? ((v: number) => `${v.toFixed(2)}×`))(value)}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#C84B31]"
      />
    </label>
  );
}

function InspectorToggle(props: {
  label: string;
  active: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  const { label, active, onChange, hint } = props;
  return (
    <button
      type="button"
      onClick={() => onChange(!active)}
      title={hint}
      className={`flex min-h-[34px] w-full items-center justify-between rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
        active
          ? 'border-[#6FE3A4]/40 bg-[#2F7A6D]/35 text-white'
          : 'border-white/10 bg-white/6 text-[#D8CBB8] hover:bg-white/12'
      }`}
    >
      <span>{label}</span>
      <span className="font-mono-tabular text-[10px]">{active ? 'Ativo' : 'Off'}</span>
    </button>
  );
}

function AccordionSection(props: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="border-b border-white/10 last:border-b-0">
      <button
        type="button"
        onClick={props.onToggle}
        className="flex min-h-[38px] w-full items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#FDF6EC] transition-colors hover:bg-white/6"
      >
        <span>{props.title}</span>
        {props.open ? (
          <ChevronDown className="h-3.5 w-3.5 text-[#A99B89]" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-[#A99B89]" />
        )}
      </button>
      {props.open && <div className="space-y-2.5 px-3 pb-3">{props.children}</div>}
    </section>
  );
}

export const DevMenu: React.FC<DevMenuProps> = ({ open, engine, onToggle, onOpenDevBuilder }) => {
  const [minimized, setMinimized] = useState(false);
  const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>({
    player: true,
    world: false,
    debug: false,
    log: false,
  });

  const [info, setInfo] = useState<DebugInfo | null>(null);
  const [pois, setPois] = useState<Poi[]>([]);
  const [log, setLog] = useState<DebugEntry[]>(() => getDebugLog());

  const [speed, setSpeed] = useState(1);
  const [jump, setJump] = useState(1);
  const [gravity, setGravity] = useState(1);
  const [timeScale, setTimeScale] = useState(1);
  const [fov, setFov] = useState(54);
  const [camDist, setCamDist] = useState(13.5);

  const [colliders, setColliders] = useState(false);
  const [sensors, setSensors] = useState(false);
  const [fog, setFog] = useState(true);
  const [shadows, setShadows] = useState(true);
  const [frozen, setFrozen] = useState(false);

  const [tx, setTx] = useState('0');
  const [ty, setTy] = useState('1');
  const [tz, setTz] = useState('0');

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      if (engine) setInfo(engine.getDebugInfo());
    }, 250);
    return () => window.clearInterval(id);
  }, [open, engine]);

  useEffect(() => {
    if (engine && open) setPois(engine.getRoomPois());
  }, [engine, open, info?.roomId]);

  useEffect(() => {
    const unsub = subscribeDebug((entry) => setLog((prev) => [...prev.slice(-149), entry]));
    return unsub;
  }, []);

  if (!open) return null;

  const toggleSection = (id: SectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <aside
      aria-label="Inspetor de jogo"
      className="fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#1B1510]/92 text-[#FDF6EC] shadow-2xl backdrop-blur-md"
      style={{
        top: 'calc(max(8px, env(safe-area-inset-top)) + 46px)',
        right: 'max(10px, env(safe-area-inset-right))',
        width: 'clamp(260px, 26vw, 316px)',
        maxWidth: 'calc(100vw - 20px)',
        maxHeight: minimized ? '44px' : 'min(76dvh, calc(100dvh - 140px))',
      }}
    >
      {/* Compact Dock Header */}
      <div className="flex min-h-[42px] shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-display text-xs font-bold text-[#FDF6EC] whitespace-nowrap">
            Inspetor
          </span>
          <span className="font-mono-tabular text-[11px] text-[#A99B89] whitespace-nowrap">
            {info ? `${info.fps} FPS · ${info.drawCalls} dc` : '…'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            aria-label={minimized ? 'Expandir inspetor' : 'Recolher inspetor'}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#D8CBB8] hover:bg-white/12 hover:text-white"
          >
            {minimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onToggle}
            aria-label="Fechar inspetor"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#D8CBB8] hover:bg-white/12 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* 1-Row Quick Action Strip */}
          <div className="grid shrink-0 grid-cols-4 gap-1 border-b border-white/10 bg-white/4 p-2">
            <button
              type="button"
              onClick={() => engine?.setGodMode(!info?.godMode)}
              className={info?.godMode ? btnActive : btn}
              title="Invencibilidade"
            >
              God
            </button>
            <button
              type="button"
              onClick={() => engine?.setNoclip(!info?.noclip)}
              className={info?.noclip ? btnActive : btn}
              title="Voar e atravessar paredes (Espaço sobe, Ctrl desce)"
            >
              Noclip
            </button>
            <button
              type="button"
              onClick={() => engine?.solveAllPuzzles()}
              className={btn}
              title="Resolver enigmas da sala"
            >
              Resolver
            </button>
            {onOpenDevBuilder && (
              <button
                type="button"
                onClick={onOpenDevBuilder}
                className="flex min-h-[32px] items-center justify-center gap-1 rounded-lg bg-[#2F7A6D] px-2 py-1 text-[11px] font-bold text-white hover:opacity-95"
                title="Abrir Construtor de Mundo 3D"
              >
                <Hammer className="h-3 w-3" />
                <span>Editor</span>
              </button>
            )}
          </div>

          {/* Live Readout Strip */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5 font-mono-tabular text-[10px] text-[#D8CBB8]">
            <span>
              {info ? `${info.x.toFixed(1)}, ${info.y.toFixed(1)}, ${info.z.toFixed(1)}` : '…'}
            </span>
            <span>
              {info ? `${SHAPE_SPECS[info.shape].name} · ${MOOD_LABELS[info.mood]}` : ''}
            </span>
          </div>

          {/* Collapsible Accordion Sections (No browser tabs) */}
          <div className="studio-scroll min-h-0 flex-1 overflow-y-auto">
            <AccordionSection
              title="Personagem e Física"
              open={openSections.player}
              onToggle={() => toggleSection('player')}
            >
              <div className="grid grid-cols-4 gap-1">
                {(['sphere', 'cube', 'triangle', 'star'] as ShapeForm[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => engine?.setShape(s)}
                    className={info?.shape === s ? btnActive : btn}
                  >
                    {SHAPE_SPECS[s].name}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <span className="mr-1 text-[11px] text-[#A99B89]">Vidas:</span>
                {[0, 1, 2, 3].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => engine?.setHearts(h)}
                    className={`flex-1 ${info?.hearts === h ? btnActive : btn}`}
                  >
                    {h}
                  </button>
                ))}
              </div>

              <InspectorSlider
                label="Velocidade"
                value={speed}
                min={0.25}
                max={3}
                step={0.05}
                onChange={(v) => {
                  setSpeed(v);
                  engine?.setSpeedMult(v);
                }}
              />
              <InspectorSlider
                label="Pulo"
                value={jump}
                min={0.25}
                max={3}
                step={0.05}
                onChange={(v) => {
                  setJump(v);
                  engine?.setJumpMult(v);
                }}
              />
              <InspectorSlider
                label="Gravidade"
                value={gravity}
                min={0}
                max={2}
                step={0.05}
                onChange={(v) => {
                  setGravity(v);
                  engine?.setGravityMult(v);
                }}
              />
              <InspectorSlider
                label="Escala de tempo"
                value={timeScale}
                min={0.1}
                max={3}
                step={0.05}
                onChange={(v) => {
                  setTimeScale(v);
                  engine?.setTimeScale(v);
                }}
              />
            </AccordionSection>

            <AccordionSection
              title="Salas, Teleporte e Câmara"
              open={openSections.world}
              onToggle={() => toggleSection('world')}
            >
              <div className="grid grid-cols-2 gap-1.5">
                {ROOMS_LIST.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => engine?.loadRoom(r.id)}
                    className={info?.roomId === r.id ? btnActive : btn}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <div className="max-h-32 space-y-1 overflow-y-auto studio-scroll pr-1">
                {pois.map((p, i) => (
                  <button
                    key={`${p.label}_${i}`}
                    type="button"
                    onClick={() => engine?.teleport(p.x, p.y + 0.6, p.z)}
                    className={`${btn} flex w-full items-center justify-between gap-2`}
                  >
                    <span className="truncate">{p.label}</span>
                    <span className="shrink-0 font-mono-tabular text-[10px] text-[#A99B89]">
                      {Math.round(p.x)}, {Math.round(p.z)}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex gap-1">
                <input
                  value={tx}
                  onChange={(e) => setTx(e.target.value)}
                  placeholder="X"
                  className="w-full rounded-lg border border-white/15 bg-white/8 px-2 py-1 font-mono-tabular text-[11px] text-white"
                />
                <input
                  value={ty}
                  onChange={(e) => setTy(e.target.value)}
                  placeholder="Y"
                  className="w-full rounded-lg border border-white/15 bg-white/8 px-2 py-1 font-mono-tabular text-[11px] text-white"
                />
                <input
                  value={tz}
                  onChange={(e) => setTz(e.target.value)}
                  placeholder="Z"
                  className="w-full rounded-lg border border-white/15 bg-white/8 px-2 py-1 font-mono-tabular text-[11px] text-white"
                />
                <button
                  type="button"
                  onClick={() => engine?.teleport(Number(tx) || 0, Number(ty) || 0, Number(tz) || 0)}
                  className={btnActive}
                >
                  Ir
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1">
                <button type="button" onClick={() => engine?.setPerspective('adventure3d')} className={btn}>
                  3D
                </button>
                <button type="button" onClick={() => engine?.setPerspective('side25d')} className={btn}>
                  2.5D
                </button>
                <button type="button" onClick={() => engine?.setPerspective('isometric')} className={btn}>
                  Iso
                </button>
              </div>
            </AccordionSection>

            <AccordionSection
              title="Inimigos e Depuração 3D"
              open={openSections.debug}
              onToggle={() => toggleSection('debug')}
            >
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => engine?.openPortalInstant()} className={btn}>
                  Abrir portal
                </button>
                <button type="button" onClick={() => engine?.openSecretDoorInstant()} className={btn}>
                  Porta secreta
                </button>
                <button type="button" onClick={() => engine?.collectAllSparks()} className={btn}>
                  Todas faíscas
                </button>
                <button type="button" onClick={() => engine?.spawnSparkAtPlayer()} className={btn}>
                  Criar faísca
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => engine?.spawnEnemyAt('cube_sentinel' satisfies EnemyKind)} className={btn}>
                  + Sentinel
                </button>
                <button type="button" onClick={() => engine?.spawnEnemyAt('pyramid_hopper' satisfies EnemyKind)} className={btn}>
                  + Pirâmide
                </button>
                <button type="button" onClick={() => engine?.spawnEnemyAt('rolling_orb' satisfies EnemyKind)} className={btn}>
                  + Orbe
                </button>
                <button type="button" onClick={() => engine?.clearEnemies()} className={btn}>
                  Limpar inimigos
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <InspectorToggle
                  label="Congelar IA"
                  active={frozen}
                  onChange={(v) => {
                    setFrozen(v);
                    engine?.setEnemiesFrozen(v);
                  }}
                />
                <InspectorToggle
                  label="Colisões"
                  active={colliders}
                  onChange={(v) => {
                    setColliders(v);
                    engine?.setDebugCollidersVisible(v);
                  }}
                />
                <InspectorToggle
                  label="Sensores"
                  active={sensors}
                  onChange={(v) => {
                    setSensors(v);
                    engine?.setDebugSensorsVisible(v);
                  }}
                />
                <InspectorToggle
                  label="Névoa"
                  active={fog}
                  onChange={(v) => {
                    setFog(v);
                    engine?.setFogEnabled(v);
                  }}
                />
                <InspectorToggle
                  label="Sombras"
                  active={shadows}
                  onChange={(v) => {
                    setShadows(v);
                    engine?.setShadowsEnabled(v);
                  }}
                />
                <button type="button" onClick={() => engine?.killPlayer()} className={btn}>
                  Respawn
                </button>
              </div>

              <InspectorSlider
                label="FOV"
                value={fov}
                min={30}
                max={90}
                step={1}
                onChange={(v) => {
                  setFov(v);
                  engine?.setFovOverride(v);
                }}
                format={(v) => `${Math.round(v)}°`}
              />
              <InspectorSlider
                label="Distância"
                value={camDist}
                min={6}
                max={40}
                step={0.5}
                onChange={(v) => {
                  setCamDist(v);
                  engine?.setCamDistOverride(v);
                }}
                format={(v) => `${v.toFixed(1)} m`}
              />
              <button
                type="button"
                onClick={() => {
                  setFov(54);
                  setCamDist(13.5);
                  engine?.setFovOverride(null);
                  engine?.setCamDistOverride(null);
                }}
                className={`${btn} w-full`}
              >
                Repor câmara automática
              </button>
            </AccordionSection>

            <AccordionSection
              title={`Registo (${log.length})`}
              open={openSections.log}
              onToggle={() => toggleSection('log')}
            >
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    clearDebugLog();
                    setLog([]);
                  }}
                  className={btn}
                >
                  Limpar
                </button>
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto studio-scroll pr-1">
                {log.length === 0 && (
                  <p className="text-[11px] text-[#A99B89]">Sem eventos registados.</p>
                )}
                {log.map((e, i) => (
                  <p
                    key={`${e.t}_${i}`}
                    className="rounded bg-white/6 px-2 py-1 font-mono-tabular text-[10px] text-[#E5D7C3]"
                  >
                    <span className="text-[#A99B89]">
                      {new Date(e.t).toLocaleTimeString('pt-PT', { hour12: false })}
                    </span>{' '}
                    {e.msg}
                  </p>
                ))}
              </div>
            </AccordionSection>
          </div>
        </>
      )}
    </aside>
  );
};
