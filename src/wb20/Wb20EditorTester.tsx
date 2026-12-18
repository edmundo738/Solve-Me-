/**
 * WB20 — EDITOR & TESTER (Round 4.7).
 *
 * Ambiente3D de validação e interação sobre o WorldKernel REAL:
 *
 *  · COLOCAR  — clique no chão cria uma forma GERADA (Round4.4) naquele
 *               ponto, com material e intenção escolhidos; a adaptação
 *               de proximidade (4.5) tenta ligar automaticamente.
 *  · EDITAR   — material (assignMaterial), intenção de ligação
 *               (setConnectionIntent), bloqueio (locked).
 *  · REMOVER  — removeRegion e as propostas pendentes são limpas.
 *  · PROPOSTAS— desenhadas em ciano na cena; confirmar ou recusar.
 *  · LOG      — cada operação com ok/explicação/adaptação (acompanhar).
 *  · TESTES   — runAllChecks() ao vivo (12 fluxos; kernels novos).
 *  · ESTADO   — regiões, topologia, estrutura da seleção.
 *
 * Acesso: `/?wb20=editor` · Prontidão: `window.__wb20ready === true`
 * + `window.__wb20editor` (JSON do estado para verificação).
 */
import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { WorldKernel } from './WorldKernel';
import { confirmConnectionProposal } from './connection';
import { buildStructureReport } from './structure';
import { generateForEditor, runAllChecks, type LiveCheckResult } from './liveChecks';
import { buildTopSurface } from './topSurfaceBuilder';
import { buildSideWalls } from './sideWallBuilder';
import type {
  ConnectionIntent,
  MaterialId,
  OperationReport,
  PlatformPlan,
  Vec2XZ,
} from './contracts';
import type { RegionId } from '../level-builder/topology/HalfEdgeTypes';

declare global {
  interface Window {
    __wb20editor?: string;
  }
}

const MATERIAL_COLORS: Record<MaterialId, number> = {
  grass: 0x7cb342,
  dirt: 0xa1745a,
  sand: 0xe8c87a,
  stone: 0x9e9e9e,
  water: 0x4fc3f7,
};
const BRIDGE_COLOR = 0xc9a227;
const SELECT_COLOR = 0xe0a458;
const PROPOSAL_COLOR = 0x4fc3f7;

const MATERIALS: MaterialId[] = ['grass', 'dirt', 'sand', 'stone'];
const INTENTS: ConnectionIntent[] = ['unknown', 'requested', 'forbidden'];

interface LogEntry {
  seq: number;
  t: string;
  label: string;
  ok: boolean;
  explain: string;
  adaptation?: string;
}

type Tool = 'select' | 'place';
type Tab = 'editor' | 'log' | 'testes' | 'estado';

const QUAD = (x0: number, z0: number, x1: number, z1: number): Vec2XZ[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

function toGeometry(data: {
  positions: Float32Array;
  indices: Uint32Array;
  uvs: Float32Array;
  normals: Float32Array;
}): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(data.indices, 1));
  return g;
}

function centroid(ring: Vec2XZ[]): { x: number; z: number } {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p.x;
    z += p.z;
  }
  return { x: x / ring.length, z: z / ring.length };
}

function adaptSummary(r: OperationReport): string | undefined {
  const a = r.adaptation;
  if (!a) return undefined;
  const kept = a.keptSeparate
    .map((k) => `${k.aId}↔${k.bId}:${k.rule}`)
    .join(', ');
  return `avaliados ${a.evaluated} · ligados ${a.executedPairs.length} · propostas ${a.proposed.length} · separadas ${a.keptSeparate.length}${kept ? ` [${kept}]` : ''}`;
}

const MONO = "'JetBrains Mono', ui-monospace, monospace";

/* ─────────────────────────── componente ─────────────────────────── */

export function Wb20EditorTester() {
  const kernelRef = useRef<WorldKernel | null>(null);
  if (!kernelRef.current) {
    // Mundo inicial de demonstração: duas peças a gap2.5 → a adaptação
    // (4.5) guarda uma PROPOSTA pendente — o primeiro exercício do
    // utilizador é decidir CONFIRMAR/RECUSAR no painel ESTADO.
    const kk = new WorldKernel({ seed: 47 });
    kk.createRegion({
      ring: QUAD(0, 0, 4, 4),
      material: 'grass',
      topY: 1,
      connectionIntent: 'requested',
    });
    kk.createRegion({
      ring: QUAD(6.5, 0, 10.5, 4),
      material: 'dirt',
      topY: 1,
      connectionIntent: 'requested',
    });
    kernelRef.current = kk;
  }
  const k = kernelRef.current;

  // Uma única versão de mundo visível: cada operação incrementa-a e o
  // efeito de reconstrução3D observa-a (sem estados duplicados).
  const [version, setVersion] = useState(0);
  const bump = (): void => setVersion((v) => v + 1);
  const [log, setLog] = useState<LogEntry[]>(() => [
    {
      seq: 1,
      t: new Date().toLocaleTimeString('pt-PT', { hour12: false }),
      label: 'mundo inicial (Round4.7)',
      ok: true,
      explain:
        'Duas peças criadas a gap2.5 com intenção=requested: a adaptação guardou1 PROPOSTA pendente (desenhada a ciano). Decide em ESTADO → Confirmar/Recusa. Depois: ferramenta "colocar" + clique no chão.',
    },
  ]);
  const [selectedId, setSelectedId] = useState<RegionId | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [placeMat, setPlaceMat] = useState<MaterialId>('grass');
  const [placeIntent, setPlaceIntent] = useState<ConnectionIntent>('requested');
  const [tab, setTab] = useState<Tab>('editor');
  const [checks, setChecks] = useState<LiveCheckResult[] | null>(null);
  const [running, setRunning] = useState(false);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const worldRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const orbitRef = useRef({ yaw: 0.85, pitch: 0.62, dist: 30, cx: 4, cy: 0, cz: 4 });
  const dragRef = useRef({ active: false, x: 0, y: 0, moved: 0, id: -1 });
  const sizeRef = useRef({ w: 800, h: 600 });
  const rayRef = useRef(new THREE.Raycaster());
  const planeRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));

  const pushLog = (e: Omit<LogEntry, 'seq' | 't'>): void => {
    setLog((prev) => {
      const next = [
        ...prev,
        {
          ...e,
          seq: prev.length + 1,
          t: new Date().toLocaleTimeString('pt-PT', { hour12: false }),
        },
      ];
      return next.length > 200 ? next.slice(next.length - 200) : next;
    });
  };

  const runOp = (label: string, r: OperationReport): void => {
    pushLog({
      label,
      ok: r.ok,
      explain: r.explain ?? r.reason ?? '',
      adaptation: adaptSummary(r),
    });
    bump();
  };

  /* ── Efeito A: renderer, cena, input, loop ── */
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      return;
    }
    rendererRef.current = renderer;
    const w = mount.clientWidth || 800;
    const h = mount.clientHeight || 600;
    sizeRef.current = { w, h };
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#14100d');
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(10, 16, 6);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x9db7ff, 0.3);
    fill.position.set(-8, 6, -6);
    scene.add(fill);

    const grid = new THREE.GridHelper(60, 60, 0x3a2f24, 0x241c14);
    scene.add(grid);

    const world = new THREE.Group();
    scene.add(world);

    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 400);
    sceneRef.current = scene;
    worldRef.current = world;
    cameraRef.current = camera;

    const el = renderer.domElement;

    const onPointerDown = (e: PointerEvent): void => {
      dragRef.current = { active: true, x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent): void => {
      const d = dragRef.current;
      if (!d.active || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.moved += Math.abs(dx) + Math.abs(dy);
      d.x = e.clientX;
      d.y = e.clientY;
      const o = orbitRef.current;
      o.yaw -= dx * 0.008;
      o.pitch = Math.min(1.45, Math.max(0.12, o.pitch + dy * 0.006));
    };
    const onPointerUp = (e: PointerEvent): void => {
      const d = dragRef.current;
      d.active = false;
      if (d.moved < 6) handleClick(e);
    };
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const o = orbitRef.current;
      o.dist = Math.min(90, Math.max(6, o.dist * (1 + Math.sign(e.deltaY) * 0.08)));
    };

    const handleClick = (e: PointerEvent): void => {
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const ray = rayRef.current;
      ray.setFromCamera(ndc, camera);

      if (toolRef.current === 'place') {
        const hit = new THREE.Vector3();
        if (ray.ray.intersectPlane(planeRef.current, hit)) placeAt(hit.x, hit.z);
        return;
      }
      const hits = ray.intersectObjects(worldRef.current?.children ?? [], true);
      for (const h of hits) {
        const id = (h.object as THREE.Mesh).userData?.regionId as RegionId | undefined;
        if (id) {
          setSelectedId(id);
          setTab('editor');
          return;
        }
      }
      setSelectedId(null);
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('wheel', onWheel, { passive: false });

    const onResize = (): void => {
      const rw = mount.clientWidth || 800;
      const rh = mount.clientHeight || 600;
      sizeRef.current = { w: rw, h: rh };
      renderer.setSize(rw, rh);
      camera.aspect = rw / rh;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', onResize);

    let raf = 0;
    const loop = (): void => {
      const o = orbitRef.current;
      camera.position.set(
        o.cx + o.dist * Math.cos(o.pitch) * Math.sin(o.yaw),
        o.cy + o.dist * Math.sin(o.pitch),
        o.cz + o.dist * Math.cos(o.pitch) * Math.cos(o.yaw),
      );
      camera.lookAt(o.cx, o.cy, o.cz);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('wheel', onWheel);
      renderer.dispose();
      if (el.parentElement === mount) mount.removeChild(el);
      sceneRef.current = null;
      worldRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
    };
    // handleClick/placeAt usam refs atuais (tool/seed) — via refs estáveis
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // refs de ação lidos pelo handler de input (evita stale closures)
  const toolRef = useRef<Tool>('select');
  toolRef.current = tool;
  const placeCfgRef = useRef({ mat: placeMat, intent: placeIntent });
  placeCfgRef.current = { mat: placeMat, intent: placeIntent };

  const placeAt = (x: number, z: number): void => {
    const seed = Math.floor(Math.random() * 900000) + 1000;
    const gen = generateForEditor(seed);
    if (!gen.ok) {
      pushLog({ label: `colocar (seed ${seed})`, ok: false, explain: gen.error });
      bump();
      return;
    }
    const c = centroid(gen.ring);
    const ring = gen.ring.map((p) => ({ x: p.x + (x - c.x), z: p.z + (z - c.z) }));
    const { mat, intent } = placeCfgRef.current;
    const r = k.createRegion({
      ring,
      material: mat,
      topY: 1,
      connectionIntent: intent,
    });
    runOp(`colocar forma gerada (seed ${seed}) @ (${x.toFixed(1)}, ${z.toFixed(1)})`, r);
    if (r.ok) {
      const ids = k.topology.getAllRegions().map((r2) => r2.id);
      setSelectedId(ids[ids.length - 1] ?? null);
    }
  };

  /* ── Efeito B: reconstruir o mundo3D a partir do kernel ── */
  useEffect(() => {
    const world = worldRef.current;
    const scene = sceneRef.current;
    if (!world || !scene) return;

    // limpar (dispose de geometrias/materials antigos)
    for (const child of [...world.children]) {
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else if (m) m.dispose();
      });
      world.remove(child);
    }

    const box = new THREE.Box3();
    let any = false;

    for (const region of k.topology.getAllRegions()) {
      const plan = k.planPlatform(region.id);
      if ('ok' in plan) {
        // sem plano → anel vermelho (honestidade: o que não pode ser malha)
        const ring = k.topology.getRegionOuterRingXZ(region.id);
        const pts = ring.map((p) => new THREE.Vector3(p.x, 0.1, p.z));
        if (pts.length >= 3) {
          const g = new THREE.BufferGeometry().setFromPoints(pts);
          world.add(
            new THREE.LineLoop(
              g,
              new THREE.LineBasicMaterial({ color: 0xe05b5b }),
            ),
          );
        }
        continue;
      }
      const top = buildTopSurface(plan);
      const sides = buildSideWalls(plan);
      const tg = toGeometry(top);
      const sg = toGeometry(sides);
      const matId = k.getLogical(region.id)?.material;
      const isBridge = region.semanticFamily === 'connection';
      const selected = region.id === selectedId;
      const topMat = new THREE.MeshStandardMaterial({
        color: isBridge ? BRIDGE_COLOR : MATERIAL_COLORS[matId ?? 'grass'] ?? 0x7cb342,
        roughness: 0.9,
        side: THREE.FrontSide,
        emissive: selected ? 0x443311 : 0x000000,
      });
      const sideMat = new THREE.MeshStandardMaterial({
        color: 0x9c7a56,
        roughness: 0.95,
        side: THREE.FrontSide,
        emissive: selected ? 0x332208 : 0x000000,
      });
      const tm = new THREE.Mesh(tg, topMat);
      const sm = new THREE.Mesh(sg, sideMat);
      tm.userData.regionId = region.id;
      sm.userData.regionId = region.id;
      world.add(tm, sm);
      box.expandByObject(tm);
      box.expandByObject(sm);
      any = true;

      // contorno da seleção (âmbar)
      if (selected) {
        const y = plan.elevation.topY + 0.03;
        const outline = [...plan.outerRing, plan.outerRing[0]].map(
          (p) => new THREE.Vector3(p.x, y, p.z),
        );
        const og = new THREE.BufferGeometry().setFromPoints(outline);
        world.add(
          new THREE.Line(
            og,
            new THREE.LineBasicMaterial({ color: SELECT_COLOR }),
          ),
        );
      }
    }

    // propostas pendentes em ciano (consequência visível)
    for (const d of k.pendingConnectionProposals()) {
      if (!d.proposal) continue;
      const ra = k.topology.getRegion(d.proposal.aId);
      const rb = k.topology.getRegion(d.proposal.bId);
      const y = Math.max(ra?.elevation.topY ?? 1, rb?.elevation.topY ?? 1) + 0.08;
      const pts = [...d.proposal.outline, d.proposal.outline[0]].map(
        (p) => new THREE.Vector3(p.x, y, p.z),
      );
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      world.add(
        new THREE.Line(g, new THREE.LineBasicMaterial({ color: PROPOSAL_COLOR })),
      );
    }

    // centrar câmara no conteúdo
    if (any && !box.isEmpty()) {
      const c = box.getCenter(new THREE.Vector3());
      const o = orbitRef.current;
      o.cx = c.x;
      o.cy = c.y;
      o.cz = c.z;
    }

    // prontidão + estado para verificação externa
    const regions = k.topology.getAllRegions();
    window.__wb20ready = true;
    window.__wb20editor = JSON.stringify({
      regions: regions.length,
      selected: selectedId,
      tool,
      proposals: k.pendingConnectionProposals().length,
      logEntries: log.length,
      topologyValid: k.validateTopology().valid,
      worldVersion: k.worldVersion,
    });
  }, [k, selectedId, tool, log.length, version]);

  /* ── ações ── */

  const selected = selectedId ? k.topology.getRegion(selectedId) : undefined;
  const selectedLogical = selectedId ? k.getLogical(selectedId) : undefined;
  const selectedStructure =
    selectedId && selected ? buildStructureReport(k.topology, selectedId, (id) => k.planPlatform(id)) : null;
  const proposals = k.pendingConnectionProposals();
  const topo = k.validateTopology();
  const worldVal = k.validate();

  const setIntent = (id: RegionId, intent: ConnectionIntent): void => {
    runOp(`intenção → ${intent}`, k.setConnectionIntent(id, intent));
  };
  const setMaterial = (id: RegionId, mat: MaterialId): void => {
    runOp(`material → ${mat}`, k.assignMaterial(id, mat));
  };
  const toggleLock = (id: RegionId, locked: boolean): void => {
    const ok = k.topology.setRegionLocked(id, locked);
    pushLog({
      label: locked ? 'bloquear peça' : 'desbloquear peça',
      ok,
      explain: ok
        ? `"${id}" ${locked ? 'BLOQUEADA — automação não toca (autoridade do designer)' : 'desbloqueada — volta a poder ser adaptada'}.`
        : `Falha ao ${locked ? 'bloquear' : 'desbloquear'} "${id}".`,
    });
    bump();
  };
  const removeSelected = (): void => {
    if (!selectedId) return;
    const r = k.removeRegion(selectedId, { intentional: true });
    runOp(`remover "${selectedId}"`, r);
    if (r.ok) setSelectedId(null);
  };
  const readapt = (): void => {
    const r = k.adaptNearbyConnections();
    pushLog({
      label: 'reavaliar proximidade (global)',
      ok: true,
      explain: `${r.evaluated} pares avaliados · ${r.executed.length} ligados · ${r.proposed.length} propostas · ${r.keptSeparate.length} separadas.`,
      adaptation: r.keptSeparate
        .map((s) => `${s.aId}↔${s.bId}:${s.rule}`)
        .join(', '),
    });
    bump();
  };
  const confirmProposal = (idx: number): void => {
    const d = proposals[idx];
    if (!d) return;
    const r = confirmConnectionProposal(k, d);
    runOp('confirmar proposta', r);
  };
  const declineProposal = (idx: number): void => {
    const d = proposals[idx];
    if (!d) return;
    const r = k.declineConnectionProposal(d);
    runOp('recusar proposta', r);
  };
  const runChecksNow = (): void => {
    setRunning(true);
    // dá tempo ao UI para mostrar "a correr…"
    window.setTimeout(() => {
      setChecks(runAllChecks());
      setRunning(false);
    }, 30);
  };

  /* ── JSX ── */
  const btn = (
    label: string,
    onClick: () => void,
    opts: { primary?: boolean; danger?: boolean; disabled?: boolean } = {},
  ): React.ReactElement => (
    <button
      onClick={onClick}
      disabled={opts.disabled}
      style={{
        background: opts.primary ? '#c84b31' : opts.danger ? '#3a1d1d' : '#241c14',
        color: opts.primary ? '#14100d' : '#e8dcc8',
        border: `1px solid ${opts.primary ? '#c84b31' : opts.danger ? '#7a3a3a' : '#5a4636'}`,
        padding: '7px 12px',
        borderRadius: 6,
        fontFamily: MONO,
        fontSize: 12,
        fontWeight: opts.primary ? 700 : 400,
        cursor: opts.disabled ? 'default' : 'pointer',
        opacity: opts.disabled ? 0.5 : 1,
      }}
    >
      {label}
    </button>
  );

  const chip = (
    label: string,
    active: boolean,
    onClick: () => void,
    color = '#e0a458',
  ): React.ReactElement => (
    <button
      onClick={onClick}
      style={{
        background: active ? color : '#241c14',
        color: active ? '#14100d' : '#e8dcc8',
        border: `1px solid ${active ? color : '#5a4636'}`,
        padding: '5px 10px',
        borderRadius: 999,
        fontFamily: MONO,
        fontSize: 11,
        fontWeight: active ? 700 : 400,
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );

  const passCount = checks?.filter((c) => c.ok).length ?? 0;

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#14100d', color: '#e8dcc8', display: 'flex', flexDirection: 'column', fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>
      {/* cabeçalho */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '8px 16px',
          background: '#1d1813',
          borderBottom: '1px solid #3a2f24',
          fontFamily: MONO,
          fontSize: 12,
        }}
      >
        <span style={{ color: '#c84b31', fontWeight: 700 }}>WB20 · EDITOR &amp; TESTER</span>
        <span style={{ color: '#e0a458' }}>Round 4.7 · em curso</span>
        <span style={{ color: '#a89880' }}>
          v{k.worldVersion} · {k.topology.getAllRegions().length} regiões ·{' '}
          {proposals.length} proposta(s) · topologia {topo.valid ? 'VÁLIDA' : 'INVÁLIDA'}
        </span>
        <span style={{ flex: 1 }} />
        <a href="?wb20=test" style={{ color: '#7fc96b' }}>← página de testes</a>
        <a href="?wb20=game" style={{ color: '#9db7ff' }}>jogo</a>
      </header>

      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* canvas3D */}
        <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
          <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />

          {/* ferramentas */}
          <div
            style={{
              position: 'absolute',
              left: 12,
              bottom: 12,
              background: '#1d1814ee',
              border: '1px solid #5a4636',
              borderRadius: 8,
              padding: '10px 12px',
              fontFamily: MONO,
              fontSize: 12,
              display: 'grid',
              gap: 8,
              maxWidth: 360,
            }}
          >
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ color: '#a89880' }}>ferramenta:</span>
              {chip('selecionar', tool === 'select', () => setTool('select'), '#7fc96b')}
              {chip('colocar', tool === 'place', () => setTool('place'), '#c84b31')}
              <span style={{ color: '#6a5a48', fontSize: 11 }}>
                {tool === 'place' ? 'clique no chão' : 'clique numa peça'}
              </span>
            </div>
            {tool === 'place' && (
              <>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ color: '#a89880' }}>material:</span>
                  {MATERIALS.map((m) => chip(m, placeMat === m, () => setPlaceMat(m), '#7cb342'))}
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <span style={{ color: '#a89880' }}>intenção:</span>
                  {INTENTS.map((i) => chip(i, placeIntent === i, () => setPlaceIntent(i), '#4fc3f7'))}
                </div>
              </>
            )}
            <div style={{ color: '#6a5a48', fontSize: 11 }}>
              arrastar = orbitar · rodar = zoom · peças próximas são adaptadas sozinhas (4.5)
            </div>
          </div>

          {/* legenda de propostas */}
          {proposals.length > 0 && (
            <div
              style={{
                position: 'absolute',
                top: 12,
                left: 12,
                background: '#10222bee',
                border: '1px solid #4fc3f7',
                borderRadius: 8,
                padding: '8px 12px',
                fontFamily: MONO,
                fontSize: 12,
                color: '#4fc3f7',
              }}
            >
              {proposals.length} proposta(s) desenhada(s) a ciano — decide no painel ESTADO
            </div>
          )}
        </div>

        {/* painel lateral */}
        <aside
          style={{
            width: 430,
            background: '#1d1813',
            borderLeft: '1px solid #3a2f24',
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          <div style={{ display: 'flex', borderBottom: '1px solid #3a2f24' }}>
            {(['editor', 'log', 'testes', 'estado'] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                style={{
                  flex: 1,
                  background: tab === t ? '#2a2015' : 'transparent',
                  color: tab === t ? '#e0a458' : '#a89880',
                  border: 'none',
                  borderBottom: tab === t ? '2px solid #e0a458' : '2px solid transparent',
                  padding: '10px 4px',
                  fontFamily: MONO,
                  fontSize: 12,
                  fontWeight: tab === t ? 700 : 400,
                  cursor: 'pointer',
                  textTransform: 'uppercase',
                }}
              >
                {t}
              </button>
            ))}
          </div>

          <div style={{ flex: 1, overflow: 'auto', padding: 14 }}>
            {/* ── EDITOR ── */}
            {tab === 'editor' && (
              <div style={{ display: 'grid', gap: 12 }}>
                {!selected && (
                  <div style={{ color: '#a89880', fontSize: 13, lineHeight: 1.6 }}>
                    Nenhuma peça selecionada. Clique numa peça na cena (ferramenta
                    <b> selecionar</b>) ou muda para <b>colocar</b> e clica no chão para
                    criar uma forma gerada nova.
                  </div>
                )}
                {selected && (
                  <>
                    <div style={{ background: '#241c14', border: '1px solid #5a4636', borderRadius: 8, padding: 12, fontFamily: MONO, fontSize: 12 }}>
                      <div style={{ color: '#e0a458', fontWeight: 700, marginBottom: 6 }}>
                        {selected.id}
                        {selected.semanticFamily === 'connection' ? ' · PONTE' : ''}
                        {selected.locked ? ' ·🔒 BLOQUEADA' : ''}
                      </div>
                      <div>material: {selectedLogical?.material ?? '(vazio)'} · elevação {selected.elevation.baseY}→{selected.elevation.topY}</div>
                      <div>intenção: {k.connectionIntentOf(selected.id)} · família: {selected.semanticFamily}</div>
                      <div>vizinhos: {k.topology.findEdgeNeighbors(selected.id).join(', ') || '—'}</div>
                      {selectedStructure && (
                        <div style={{ color: '#7fc96b', marginTop: 4 }}>
                          estrutura: {selectedStructure.regionIds.length} membros · contorno{' '}
                          {selectedStructure.outlineRings.length} anel(is) ·{' '}
                          {selectedStructure.outlineAreaSqMeters.toFixed(1)} m² ·{' '}
                          {selectedStructure.valid ? 'VÁLIDA' : `INVÁLIDA (${selectedStructure.explain})`}
                        </div>
                      )}
                    </div>

                    <div>
                      <div style={{ fontSize: 11, color: '#a89880', marginBottom: 6, textTransform: 'uppercase' }}>Material</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {MATERIALS.map((m) => chip(m, selectedLogical?.material === m, () => setMaterial(selected.id, m), '#7cb342'))}
                      </div>
                    </div>

                    <div>
                      <div style={{ fontSize: 11, color: '#a89880', marginBottom: 6, textTransform: 'uppercase' }}>Intenção de ligação</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {INTENTS.map((i) => chip(i, k.connectionIntentOf(selected.id) === i, () => setIntent(selected.id, i), '#4fc3f7'))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {btn(selected.locked ? 'desbloquear' : 'bloquear', () => toggleLock(selected.id, !selected.locked), { primary: !selected.locked })}
                      {btn('reavaliar proximidade', readapt)}
                      {btn('remover peça', removeSelected, { danger: true })}
                    </div>
                  </>
                )}

                <div style={{ borderTop: '1px solid #3a2f24', paddingTop: 10 }}>
                  {btn('reavaliar proximidade (global)', readapt, { primary: true })}
                  <div style={{ color: '#6a5a48', fontSize: 11, marginTop: 6, lineHeight: 1.5 }}>
                    Pares próximos são reavaliados pelas regras Q-002: auto ≤1.5m,
                    proposta ≤4m, bloqueios/vazios/camadas preservados.
                  </div>
                </div>
              </div>
            )}

            {/* ── LOG ── */}
            {tab === 'log' && (
              <div style={{ display: 'grid', gap: 8 }}>
                {log.length === 0 && (
                  <div style={{ color: '#a89880', fontSize: 13 }}>
                    Ainda não há operações. Coloca, edita ou remove uma peça — cada
                    ação aparece aqui com o resultado real do kernel.
                  </div>
                )}
                {[...log].reverse().map((e) => (
                  <div
                    key={e.seq}
                    style={{
                      background: '#241c14',
                      border: `1px solid ${e.ok ? '#3f5a33' : '#7a3a3a'}`,
                      borderRadius: 6,
                      padding: '8px 10px',
                      fontFamily: MONO,
                      fontSize: 11,
                      lineHeight: 1.5,
                    }}
                  >
                    <div style={{ display: 'flex', gap: 8 }}>
                      <span style={{ color: '#6a5a48' }}>#{e.seq}</span>
                      <span style={{ color: '#6a5a48' }}>{e.t}</span>
                      <span style={{ color: e.ok ? '#7fc96b' : '#e05b5b', fontWeight: 700 }}>
                        {e.ok ? '✓' : '✗'}
                      </span>
                      <span style={{ color: '#e8dcc8', fontWeight: 700 }}>{e.label}</span>
                    </div>
                    <div style={{ color: '#a89880', marginTop: 3 }}>{e.explain}</div>
                    {e.adaptation && <div style={{ color: '#4fc3f7', marginTop: 2 }}>⚡ {e.adaptation}</div>}
                  </div>
                ))}
              </div>
            )}

            {/* ── TESTES ── */}
            {tab === 'testes' && (
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ color: '#a89880', fontSize: 12, lineHeight: 1.6 }}>
                  Verificações executadas contra kernels <b>novos</b> (não tocam no teu
                  mundo). A mesma função corre nos testes automatizados — verde aqui
                  significa verde lá.
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {btn(running ? 'a correr…' : checks ? 'correr outra vez' : 'CORRER VERIFICAÇÕES', runChecksNow, { primary: true, disabled: running })}
                  {checks && (
                    <span
                      style={{
                        fontFamily: MONO,
                        fontSize: 13,
                        fontWeight: 700,
                        color: passCount === checks.length ? '#7fc96b' : '#e05b5b',
                      }}
                    >
                      {passCount}/{checks.length} passam
                    </span>
                  )}
                </div>
                {checks?.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      background: '#241c14',
                      border: `1px solid ${c.ok ? '#3f5a33' : '#7a3a3a'}`,
                      borderRadius: 6,
                      padding: '8px 10px',
                      fontFamily: MONO,
                      fontSize: 11,
                      lineHeight: 1.5,
                    }}
                  >
                    <div style={{ display: 'flex', gap: 8 }}>
                      <span style={{ color: c.ok ? '#7fc96b' : '#e05b5b', fontWeight: 700 }}>
                        {c.ok ? '✓' : '✗'}
                      </span>
                      <span style={{ color: '#e8dcc8', fontWeight: 700 }}>{c.label}</span>
                    </div>
                    <div style={{ color: '#a89880', marginTop: 3 }}>{c.detail}</div>
                  </div>
                ))}
              </div>
            )}

            {/* ── ESTADO ── */}
            {tab === 'estado' && (
              <div style={{ display: 'grid', gap: 12 }}>
                {/* validação */}
                <div style={{ background: '#241c14', border: '1px solid #5a4636', borderRadius: 8, padding: 12, fontFamily: MONO, fontSize: 11, lineHeight: 1.6 }}>
                  <div style={{ color: '#e0a458', fontWeight: 700, marginBottom: 4 }}>VALIDAÇÃO DO MUNDO</div>
                  <div>topologia: {topo.valid ? 'VÁLIDA' : 'INVÁLIDA'} · regiões {topo.regionCount} · vértices {topo.vertexCount} · arestas {topo.halfEdgeCount}</div>
                  <div>issues: {topo.issues.length === 0 ? 'nenhuma' : topo.issues.map((i) => JSON.stringify(i)).join(' | ')}</div>
                  <div>ocupação: {worldVal.occupancy.valid ? 'ok' : worldVal.occupancy.problems.join('; ')}</div>
                  <div>autoridade: {worldVal.authority.valid ? 'ok' : worldVal.authority.problems.join('; ')}</div>
                  <div>fronteiras: {worldVal.boundaries.valid ? 'ok' : worldVal.boundaries.problems.join('; ')}</div>
                </div>

                {/* propostas */}
                <div>
                  <div style={{ fontSize: 11, color: '#4fc3f7', marginBottom: 6, textTransform: 'uppercase', fontWeight: 700 }}>
                    Propostas pendentes ({proposals.length})
                  </div>
                  {proposals.length === 0 && (
                    <div style={{ color: '#a89880', fontSize: 12 }}>Nenhuma proposta à espera de decisão.</div>
                  )}
                  {proposals.map((d, i) => (
                    <div key={`${d.proposal?.aId}-${d.proposal?.bId}-${i}`} style={{ background: '#10222b', border: '1px solid #4fc3f7', borderRadius: 8, padding: 10, marginBottom: 8, fontFamily: MONO, fontSize: 11, lineHeight: 1.5 }}>
                      <div style={{ color: '#4fc3f7', fontWeight: 700 }}>
                        {d.proposal?.label ?? d.outcome} · {d.proposal?.aId} ↔ {d.proposal?.bId}
                      </div>
                      <div>gap {d.metrics.gapMeters.toFixed(2)} m · Δh {d.metrics.heightDeltaMeters.toFixed(2)} m</div>
                      <div style={{ color: '#a89880' }}>{d.reasons.join(' | ')}</div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                        {btn('CONFIRMAR', () => confirmProposal(i), { primary: true })}
                        {btn('RECUSAR', () => declineProposal(i), { danger: true })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* regiões */}
                <div>
                  <div style={{ fontSize: 11, color: '#a89880', marginBottom: 6, textTransform: 'uppercase', fontWeight: 700 }}>
                    Regiões ({k.topology.getAllRegions().length})
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: MONO, fontSize: 11 }}>
                    <thead>
                      <tr style={{ color: '#6a5a48', textAlign: 'left' }}>
                        <th style={{ padding: 3 }}>id</th>
                        <th>mat</th>
                        <th>top</th>
                        <th>intenção</th>
                        <th>flags</th>
                      </tr>
                    </thead>
                    <tbody>
                      {k.topology.getAllRegions().map((r) => (
                        <tr
                          key={r.id}
                          onClick={() => {
                            setSelectedId(r.id);
                            setTab('editor');
                          }}
                          style={{
                            cursor: 'pointer',
                            background: r.id === selectedId ? '#2a2015' : 'transparent',
                            color: r.semanticFamily === 'connection' ? '#c9a227' : '#e8dcc8',
                          }}
                        >
                          <td style={{ padding: 3 }}>{r.id}</td>
                          <td>{k.getLogical(r.id)?.material ?? '—'}</td>
                          <td>{r.elevation.topY}</td>
                          <td>{k.connectionIntentOf(r.id)}</td>
                          <td>
                            {r.locked ? '🔒 ' : ''}
                            {r.semanticFamily === 'connection' ? 'ponte' : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
