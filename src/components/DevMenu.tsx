import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { GameEngine } from '../game/GameEngine';
import type { EnemyKind, RoomId, ShapeForm } from '../game/types';
import { MOOD_LABELS, SHAPE_SPECS } from '../game/types';
import { clearDebugLog, getDebugLog, subscribeDebug, type DebugEntry } from '../game/debugEvents';

/** Structural mirror of GameEngine.getDebugInfo(). */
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

const ROOMS_LIST: { id: RoomId; label: string }[] = [
  { id: 'room0_vazio', label: '00 · Vazia' },
  { id: 'room1_1km2', label: '01 · 1 km²' },
  { id: 'room2_ascent', label: '02 · Torre' },
  { id: 'room3_secret', label: '03 · Secreta' },
];

const TABS = ['Player', 'Mapa', 'Ações', 'Debug', 'Log'] as const;
type Tab = (typeof TABS)[number];

const btn =
  'rounded-lg border border-[#2A2018]/20 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#221A14] transition-colors hover:bg-[#EFE2CE] active:scale-95';
const btnActive =
  'rounded-lg border border-[#1E1610] bg-[#C84B31] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors active:scale-95';
const sectionTitle = 'text-[10px] font-bold uppercase tracking-wide text-[#8B7765]';

function DevSlider(props: {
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
    <label className="block text-[11px] text-[#3D3127]">
      <span className="mb-0.5 flex items-center justify-between font-semibold">
        <span>{label}</span>
        <span className="font-mono-tabular text-[#B84A2E]">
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

function Toggle(props: { label: string; active: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const { label, active, onChange, hint } = props;
  return (
    <button
      type="button"
      onClick={() => onChange(!active)}
      title={hint}
      className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
        active
          ? 'border-[#1E1610] bg-[#221A14] text-[#FDF6EC]'
          : 'border-[#2A2018]/20 bg-white text-[#3D3127] hover:bg-[#EFE2CE]'
      }`}
    >
      <span>{label}</span>
      <span className={`h-2.5 w-2.5 rounded-full ${active ? 'bg-[#47B881]' : 'bg-[#C9BCA9]'}`} />
    </button>
  );
}

export const DevMenu: React.FC<DevMenuProps> = ({ open, engine, onToggle, onOpenDevBuilder }) => {
  const [tab, setTab] = useState<Tab>('Player');
  const [info, setInfo] = useState<DebugInfo | null>(null);
  const [pois, setPois] = useState<Poi[]>([]);
  const [log, setLog] = useState<DebugEntry[]>(() => getDebugLog());

  // Live tuning values (pushed to the engine on change)
  const [speed, setSpeed] = useState(1);
  const [jump, setJump] = useState(1);
  const [gravity, setGravity] = useState(1);
  const [timeScale, setTimeScale] = useState(1);
  const [fov, setFov] = useState(54);
  const [camDist, setCamDist] = useState(13.5);

  // Debug toggles
  const [colliders, setColliders] = useState(false);
  const [sensors, setSensors] = useState(false);
  const [fog, setFog] = useState(true);
  const [shadows, setShadows] = useState(true);
  const [frozen, setFrozen] = useState(false);

  // Manual teleport coordinates
  const [tx, setTx] = useState('0');
  const [ty, setTy] = useState('1');
  const [tz, setTz] = useState('0');

  // Poll engine state while the menu is open
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      if (engine) setInfo(engine.getDebugInfo());
    }, 250);
    return () => window.clearInterval(id);
  }, [open, engine]);

  // Refresh teleport POIs whenever the room changes
  useEffect(() => {
    if (engine && open) setPois(engine.getRoomPois());
  }, [engine, open, info?.roomId]);

  // Live gameplay event log
  useEffect(() => {
    const unsub = subscribeDebug((entry) => setLog((prev) => [...prev.slice(-149), entry]));
    return unsub;
  }, []);

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggle}
        title="Menu de desenvolvedor (tecla `)"
        className="fixed right-0 top-1/2 z-50 -translate-y-1/2 rounded-l-xl border border-r-0 border-[#2A2018]/30 bg-[#221A14] px-2 py-3 text-[11px] font-bold tracking-widest text-[#FDF6EC] shadow-md hover:bg-[#3B2F26]"
        style={{ writingMode: 'vertical-rl' }}
      >
        DEV
      </button>
    );
  }

  const renderTab = () => {
    switch (tab) {
      case 'Player':
        return (
          <div className="space-y-2.5 p-2.5">
            <p className={sectionTitle}>Forma (1-4)</p>
            <div className="grid grid-cols-2 gap-1.5">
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

            <p className={sectionTitle}>Vidas</p>
            <div className="flex gap-1.5">
              {[0, 1, 2, 3].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => engine?.setHearts(h)}
                  className={`${btn} flex-1 ${info?.hearts === h ? '!bg-[#221A14] !text-[#FDF6EC]' : ''}`}
                >
                  {h}
                </button>
              ))}
            </div>

            <Toggle
              label="God mode (invencível)"
              active={!!info?.godMode}
              onChange={(v) => engine?.setGodMode(v)}
              hint="Ignora dano de espinhos e inimigos"
            />
            <Toggle
              label="Noclip / voar"
              active={!!info?.noclip}
              onChange={(v) => engine?.setNoclip(v)}
              hint="Espaço sobe · Ctrl desce · atravessa paredes"
            />
            <p className="rounded-lg bg-[#EFE4D2] px-2 py-1 text-[10px] leading-snug text-[#6B5A4B]">
              Noclip: segurar <b>Espaço</b> para subir, <b>Ctrl</b> para descer.
            </p>

            <DevSlider label="Velocidade" value={speed} min={0.25} max={3} step={0.05} onChange={(v) => { setSpeed(v); engine?.setSpeedMult(v); }} />
            <DevSlider label="Pulo" value={jump} min={0.25} max={3} step={0.05} onChange={(v) => { setJump(v); engine?.setJumpMult(v); }} />
            <DevSlider label="Gravidade" value={gravity} min={0} max={2} step={0.05} onChange={(v) => { setGravity(v); engine?.setGravityMult(v); }} />
            <DevSlider label="Escala de tempo" value={timeScale} min={0.1} max={3} step={0.05} onChange={(v) => { setTimeScale(v); engine?.setTimeScale(v); }} />
          </div>
        );

      case 'Mapa':
        return (
          <div className="space-y-2.5 p-2.5">
            <p className={sectionTitle}>Salas</p>
            <div className="grid grid-cols-3 gap-1.5">
              {ROOMS_LIST.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => engine?.loadRoom(r.id)}
                  className={`${btn} ${info?.roomId === r.id ? '!bg-[#221A14] !text-[#FDF6EC]' : ''}`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {onOpenDevBuilder && (
              <button
                type="button"
                onClick={onOpenDevBuilder}
                className="w-full rounded-xl border border-[#1E1610] bg-[#2F7A6D] px-3 py-2 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-95 active:scale-95"
              >
                Construtor Dev · Laboratório S1–S2
              </button>
            )}

            <p className={sectionTitle}>Pontos de interesse (teleport)</p>
            <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
              {pois.map((p, i) => (
                <button
                  key={`${p.label}_${i}`}
                  type="button"
                  onClick={() => engine?.teleport(p.x, p.y + 0.6, p.z)}
                  className={`${btn} flex w-full items-center justify-between gap-2`}
                >
                  <span className="truncate">{p.label}</span>
                  <span className="shrink-0 font-mono-tabular text-[9px] text-[#8B7765]">
                    {Math.round(p.x)},{Math.round(p.z)}
                  </span>
                </button>
              ))}
            </div>

            <p className={sectionTitle}>Teleport manual (X, Y, Z)</p>
            <div className="flex gap-1.5">
              <input
                value={tx}
                onChange={(e) => setTx(e.target.value)}
                placeholder="X"
                className="w-full rounded-lg border border-[#2A2018]/20 bg-white px-2 py-1.5 font-mono-tabular text-[11px]"
              />
              <input
                value={ty}
                onChange={(e) => setTy(e.target.value)}
                placeholder="Y"
                className="w-full rounded-lg border border-[#2A2018]/20 bg-white px-2 py-1.5 font-mono-tabular text-[11px]"
              />
              <input
                value={tz}
                onChange={(e) => setTz(e.target.value)}
                placeholder="Z"
                className="w-full rounded-lg border border-[#2A2018]/20 bg-white px-2 py-1.5 font-mono-tabular text-[11px]"
              />
            </div>
            <button
              type="button"
              onClick={() => engine?.teleport(Number(tx) || 0, Number(ty) || 0, Number(tz) || 0)}
              className={`${btn} w-full`}
            >
              Ir para coordenadas
            </button>

            <p className={sectionTitle}>Perspetiva de câmara</p>
            <div className="grid grid-cols-3 gap-1.5">
              <button type="button" onClick={() => engine?.setPerspective('adventure3d')} className={btn}>3D Livre</button>
              <button type="button" onClick={() => engine?.setPerspective('side25d')} className={btn}>2.5D</button>
              <button type="button" onClick={() => engine?.setPerspective('isometric')} className={btn}>Isométrica</button>
            </div>
          </div>
        );

      case 'Ações':
        return (
          <div className="space-y-2.5 p-2.5">
            <p className={sectionTitle}>Progresso</p>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => engine?.solveAllPuzzles()} className={btn}>Resolver enigmas</button>
              <button type="button" onClick={() => engine?.openPortalInstant()} className={btn}>Abrir portal</button>
              <button type="button" onClick={() => engine?.openSecretDoorInstant()} className={btn}>Abrir porta secreta</button>
              <button type="button" onClick={() => engine?.collectAllSparks()} className={btn}>Todas as faíscas</button>
            </div>

            <p className={sectionTitle}>Personagem</p>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => engine?.setHearts(3)} className={btn}>Vidas cheias</button>
              <button type="button" onClick={() => engine?.killPlayer()} className={btn}>Matar → respawn</button>
            </div>

            <p className={sectionTitle}>Inimigos & coletáveis</p>
            <Toggle
              label="Congelar inimigos"
              active={frozen}
              onChange={(v) => { setFrozen(v); engine?.setEnemiesFrozen(v); }}
              hint="Para patrulhas e colisões"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => engine?.clearEnemies()} className={btn}>Limpar inimigos</button>
              <button type="button" onClick={() => engine?.spawnSparkAtPlayer()} className={btn}>Criar faísca aqui</button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => engine?.spawnEnemyAt('cube_sentinel' satisfies EnemyKind)} className={btn}>Sentinel</button>
              <button type="button" onClick={() => engine?.spawnEnemyAt('pyramid_hopper' satisfies EnemyKind)} className={btn}>Pirâmide</button>
              <button type="button" onClick={() => engine?.spawnEnemyAt('rolling_orb' satisfies EnemyKind)} className={btn}>Orbe</button>
              <button type="button" onClick={() => engine?.spawnEnemyAt('spiky_crawler' satisfies EnemyKind)} className={btn}>Espinhos</button>
            </div>
          </div>
        );

      case 'Debug':
        return (
          <div className="space-y-2 p-2.5">
            <p className={sectionTitle}>Visualização</p>
            <Toggle
              label="Caixas de colisão"
              active={colliders}
              onChange={(v) => { setColliders(v); engine?.setDebugCollidersVisible(v); }}
              hint="Blocos (amarelo), espinhos (vermelho) e colisor do jogador"
            />
            <Toggle
              label="Sensores & raios"
              active={sensors}
              onChange={(v) => { setSensors(v); engine?.setDebugSensorsVisible(v); }}
              hint="Gatilho do buraco, portal, totems, hitboxes e raios de deteção dos inimigos, faíscas"
            />
            <Toggle label="Névoa" active={fog} onChange={(v) => { setFog(v); engine?.setFogEnabled(v); }} />
            <Toggle label="Sombras" active={shadows} onChange={(v) => { setShadows(v); engine?.setShadowsEnabled(v); }} />

            <p className={sectionTitle}>Câmara</p>
            <DevSlider
              label="FOV"
              value={fov}
              min={30}
              max={90}
              step={1}
              onChange={(v) => { setFov(v); engine?.setFovOverride(v); }}
              format={(v) => `${Math.round(v)}°`}
            />
            <button
              type="button"
              onClick={() => { setFov(54); engine?.setFovOverride(null); }}
              className={`${btn} w-full`}
            >
              FOV automático (54°)
            </button>
            <DevSlider
              label="Distância da câmara"
              value={camDist}
              min={6}
              max={40}
              step={0.5}
              onChange={(v) => { setCamDist(v); engine?.setCamDistOverride(v); }}
              format={(v) => `${v.toFixed(1)} m`}
            />
            <button
              type="button"
              onClick={() => { setCamDist(13.5); engine?.setCamDistOverride(null); }}
              className={`${btn} w-full`}
            >
              Distância automática (13,5 m)
            </button>

            <p className={sectionTitle}>Tempo real</p>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 rounded-lg bg-[#EFE4D2] px-2 py-1.5 font-mono-tabular text-[10px] text-[#3D3127]">
              <span>FPS: <b>{info?.fps ?? '–'}</b></span>
              <span>Draw calls: <b>{info?.drawCalls ?? '–'}</b></span>
              <span>Vel: <b>{info ? Math.hypot(info.vx, info.vz).toFixed(1) : '–'} m/s</b></span>
              <span>Chão: <b>{info ? (info.grounded ? 'sim' : 'não') : '–'}</b></span>
              <span>Inimigos: <b>{info?.enemies ?? '–'}</b></span>
              <span>Faíscas: <b>{info?.sparks ?? '–'}</b></span>
              <span>Enigmas: <b>{info?.puzzles ?? '–'}</b></span>
              <span>Portal: <b>{info ? (info.portalUnlocked ? 'aberto' : 'fechado') : '–'}</b></span>
            </div>
          </div>
        );

      case 'Log':
        return (
          <div className="flex h-full min-h-0 flex-col p-2.5">
            <div className="mb-1.5 flex items-center justify-between">
              <p className={sectionTitle}>Eventos de jogo</p>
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
            <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
              {log.length === 0 && (
                <p className="text-[11px] text-[#8B7765]">Sem eventos ainda… joga um pouco!</p>
              )}
              {log.map((e, i) => (
                <p
                  key={`${e.t}_${i}`}
                  className="rounded bg-[#EFE4D2] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[#3D3127]"
                >
                  <span className="text-[#8B7765]">
                    {new Date(e.t).toLocaleTimeString('pt-PT', { hour12: false })}
                  </span>{' '}
                  {e.msg}
                </p>
              ))}
            </div>
          </div>
        );
    }
  };

  return (
    <div className="fixed right-2 top-[60px] bottom-4 z-50 flex w-[330px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-[#2A2018]/25 bg-[#F7EFE2] shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#2A2018]/15 bg-[#221A14] px-3 py-2">
        <span className="font-display text-sm font-bold tracking-wide text-[#FDF6EC]">
          DEV MENU
        </span>
        <div className="flex items-center gap-2">
          <span className="font-mono-tabular text-[10px] text-[#C9BCA9]">
            {info ? `${info.fps} FPS · ${info.drawCalls} dc` : '…'}
          </span>
          <button
            type="button"
            onClick={onToggle}
            aria-label="Fechar menu de desenvolvedor"
            className="rounded-lg bg-[#3B2F26] p-1 text-[#FDF6EC] transition-colors hover:bg-[#4A3B2F]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Live state strip */}
      <div className="flex items-center gap-2 overflow-hidden border-b border-[#2A2018]/12 bg-[#EFE4D2] px-3 py-1.5 font-mono-tabular text-[10px] text-[#3D3127]">
        <span className="whitespace-nowrap">
          {info ? `${info.x.toFixed(1)}, ${info.y.toFixed(1)}, ${info.z.toFixed(1)}` : '…'}
        </span>
        <span aria-hidden="true">·</span>
        <span className="whitespace-nowrap font-semibold text-[#B84A2E]">
          {info ? SHAPE_SPECS[info.shape].name : ''}
        </span>
        <span aria-hidden="true">·</span>
        <span className="truncate">{info ? MOOD_LABELS[info.mood] : ''}</span>
        <span aria-hidden="true">·</span>
        <span className="whitespace-nowrap">❤ {info ? `${info.hearts}/3` : ''}</span>
        {info?.noclip && <span className="ml-auto font-semibold text-[#4E6BBF]">NOCLIP</span>}
        {info?.godMode && <span className="ml-auto font-semibold text-[#2F7A6D]">GOD</span>}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-[#2A2018]/12 bg-[#F7EFE2] px-2 py-1.5">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 rounded-md px-1 py-1 text-[11px] font-bold transition-colors ${
              tab === t
                ? 'bg-[#C84B31] text-white'
                : 'text-[#5C4B3D] hover:bg-[#E7DAC6]'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-y-auto">{renderTab()}</div>

      {/* Footer hint */}
      <div className="border-t border-[#2A2018]/12 bg-[#EFE4D2] px-3 py-1.5 text-[9px] leading-snug text-[#6B5A4B]">
        <b>`</b> abre/fecha · <b>Esc</b> fecha · <b>Ctrl</b> desce no noclip · URL:{' '}
        <span className="font-mono-tabular">?debug=1&amp;room=room3_secret</span>
      </div>
    </div>
  );
};
