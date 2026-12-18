/**
 * VERTICAL SLICE — página jogável (roteiro §3).
 *
 * Mostra EXATAMENTE o cenário que os testes provam: geometria real do
 * WorldKernel (solids), personagem controlável por teclado com a física
 * pura (slicePhysics) e o checklist das9 capacidades ao vivo.
 *
 * Não é uma ilustração: o mesmo buildSliceScenario() dos testes alimenta
 * a cena — se um critério falhar, falha aqui também.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildSliceScenario, type SliceScenario } from './sliceScenario';
import { initialCharState, stepPhysics, type CharInput, type CharState } from './slicePhysics';

declare global {
  interface Window {
    __wb20slice?: { ready: boolean; char: CharState; allOk: boolean; checks: number };
  }
}

const VOID_COLOR = '#3b1024';
const COLORS: Record<string, string> = {
  bridge: '#a08b63',
  stair: '#e2bc7a',
  pad: '#e2bc7a',
  suspended: '#9fb4c4',
  secondary: '#4f7f6b',
};

function colorFor(id: string, scenario: SliceScenario): string {
  if (id === scenario.ids.main) return '#5b8a5b';
  if (id === scenario.ids.s1) return COLORS.secondary;
  if (id === scenario.ids.s2 || id === scenario.ids.s3) return '#54718c';
  if (scenario.ids.stairs.includes(id)) return COLORS.stair;
  if (id === scenario.ids.pad) return COLORS.pad;
  if (id === scenario.ids.suspended) return COLORS.suspended;
  if (id === scenario.ids.bridge) return COLORS.bridge;
  return '#777777';
}

/** Triangulação simples do topo (fan do centroide — star-shaped baste). */
function topFan(ring: Array<{ x: number; z: number }>): THREE.BufferGeometry {
  const c = { x: 0, z: 0 };
  for (const p of ring) { c.x += p.x; c.z += p.z; }
  c.x /= ring.length; c.z /= ring.length;
  const pos: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    pos.push(c.x, 0, c.z, a.x, 0, a.z, b.x, 0, b.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function sideWalls(ring: Array<{ x: number; z: number }>, baseY: number, topY: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    // quad (a,top)(b,top)(b,base) + (a,top)(b,base)(a,base)
    pos.push(a.x, topY, a.z, b.x, topY, b.z, b.x, baseY, b.z);
    pos.push(a.x, topY, a.z, b.x, baseY, b.z, a.x, baseY, a.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function addSolid(meshes: THREE.Mesh[], scenario: SliceScenario, id: string): void {
  const s = scenario.solids.find((x) => x.regionId === id);
  if (!s) return;
  const mat = new THREE.MeshLambertMaterial({ color: colorFor(id, scenario) });
  const top = new THREE.Mesh(topFan(s.outer), mat);
  top.position.y = s.topY;
  meshes.push(top);
  if (s.topY - s.baseY > 0.01) {
    const side = new THREE.Mesh(sideWalls(s.outer, s.baseY, s.topY), new THREE.MeshLambertMaterial({ color: '#3f4a55' }));
    meshes.push(side);
  }
}

export default function Wb20Slice() {
  const mountRef = useRef<HTMLDivElement>(null);
  const hudPos = useRef<HTMLDivElement>(null);
  const hudInfo = useRef<HTMLDivElement>(null);
  const [scenario] = useState(() => buildSliceScenario());
  const [failed] = useState(() => scenario.checks.filter((c) => !c.ok));
  const charRef = useRef<CharState>(initialCharState(scenario.solids, scenario.spawn));
  const keysRef = useRef<Set<string>>(new Set());

  const checks = useMemo(() => scenario.checks, [scenario]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0d1b2a');
    const camera = new THREE.PerspectiveCamera(55, mount.clientWidth / mount.clientHeight, 0.1, 400);
    camera.position.set(scenario.spawn.x + 6, 12, scenario.spawn.z + 14);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    mount.appendChild(renderer.domElement);

    const charMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.3, 0.6, 6, 12),
      new THREE.MeshLambertMaterial({ color: '#ffd166' }),
    );
    scene.add(charMesh);
    const charLight = new THREE.PointLight('#ffe9a8', 0.7, 8);
    scene.add(charLight);

    scene.add(new THREE.AmbientLight('#8fb3d9', 0.55));
    const sun = new THREE.DirectionalLight('#ffffff', 0.95);
    sun.position.set(14, 24, 8);
    scene.add(sun);

    const meshes: THREE.Mesh[] = [];
    for (const s of scenario.solids) addSolid(meshes, scenario, s.regionId);
    // vazio protegido: marcador escuro (NÃO é chão — a física cai nele)
    const voidSol = scenario.solids.find((s) => s.regionId === scenario.ids.voidId);
    if (voidSol) {
      const marker = new THREE.Mesh(
        topFan(voidSol.outer),
        new THREE.MeshBasicMaterial({ color: VOID_COLOR, transparent: true, opacity: 0.85 }),
      );
      marker.position.y = voidSol.baseY + 0.02;
      meshes.push(marker);
    }
    for (const m of meshes) scene.add(m);

    // chão de referência infinito (não colide — só visual)
    const grid = new THREE.GridHelper(80, 40, '#223', '#182231');
    grid.position.y = -8;
    scene.add(grid);

    // ── input ──
    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
        e.preventDefault();
        if (down) keysRef.current.add(k);
        else keysRef.current.delete(k);
      }
      if (down && k === 'r') charRef.current = initialCharState(scenario.solids, scenario.spawn);
    };
    const kd = (e: KeyboardEvent) => onKey(e, true);
    const ku = (e: KeyboardEvent) => onKey(e, false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);

    // ── loop ──
    let raf = 0;
    let last = performance.now();
    const camPos = camera.position.clone();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const keys = keysRef.current;
      const input: CharInput = {
        mx: (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0),
        mz: (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0),
        jump: keys.has(' '),
      };
      charRef.current = stepPhysics(scenario.solids, charRef.current, input, dt);

      const c = charRef.current;
      charMesh.position.set(c.x, c.y + 0.6, c.z);
      charLight.position.set(c.x, c.y + 1.4, c.z);

      // câmara segue suavemente
      const want = new THREE.Vector3(c.x + 6, c.y + 11, c.z + 13);
      camPos.lerp(want, Math.min(1, dt * 4));
      camera.position.copy(camPos);
      camera.lookAt(c.x, c.y + 0.6, c.z);

      if (hudPos.current) hudPos.current.textContent = `x ${c.x.toFixed(1)}  y ${c.y.toFixed(1)}  z ${c.z.toFixed(1)}`;
      if (hudInfo.current) {
        hudInfo.current.textContent =
          `${c.grounded ? 'no chão' : 'no ar'} · percurso ${c.traveled.toFixed(1)} m · respawns ${c.respawns}` +
          `${c.respawns > 0 ? ' (caiu num buraco!)' : ''}`;
      }
      window.__wb20slice = { ready: true, char: c, allOk: scenario.allOk, checks: checks.length };

      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    const onResize = () => {
      if (!mount) return;
      camera.aspect = mount.clientWidth / mount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('resize', onResize);
      meshes.forEach((m) => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
      charMesh.geometry.dispose();
      (charMesh.material as THREE.Material).dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === mount) mount.removeChild(renderer.domElement);
      delete window.__wb20slice;
    };
  }, [scenario, checks]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0d1b2a', color: '#e7eef7', overflow: 'hidden' }}>
      <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />

      {/* HUD topo-esquerda */}
      <div style={{ position: 'absolute', top: 10, left: 10, background: 'rgba(10,18,28,0.86)', border: '1px solid #2c4258', borderRadius: 8, padding: '10px 12px', fontSize: 13, lineHeight: 1.7, minWidth: 300 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>▲ VERTICAL SLICE — jogável (real)</div>
        <div style={{ color: '#9db4c9', fontSize: 12 }}>
          WASD / setas mover · <b>Espaço</b> saltar · <b>R</b> respawn
        </div>
        <div ref={hudPos} style={{ fontFamily: 'monospace', color: '#ffd166' }}>—</div>
        <div ref={hudInfo} style={{ fontFamily: 'monospace', color: '#9fe8c0', fontSize: 12 }}>—</div>
        <div style={{ fontSize: 12, color: '#9db4c9', marginTop: 4 }}>
          A física é a MESMA dos testes (slicePhysics) sobre a geometria REAL do kernel.
        </div>
      </div>

      {/* Checklist direita */}
      <div style={{ position: 'absolute', top: 10, right: 10, bottom: 10, width: 340, background: 'rgba(10,18,28,0.9)', border: '1px solid #2c4258', borderRadius: 8, padding: '10px 12px', fontSize: 13, overflowY: 'auto' }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>
          Checklist do roteiro — {scenario.allOk ? <span style={{ color: '#3ddc97' }}>9/9 ✅</span> : <span style={{ color: '#ff6b6b' }}>{9 - failed.length}/9</span>}
        </div>
        {checks.map((c) => (
          <div key={c.id} style={{ marginBottom: 8, paddingBottom: 6, borderBottom: '1px solid #1c2c3d' }}>
            <div style={{ color: c.ok ? '#3ddc97' : '#ff6b6b', fontWeight: 600 }}>
              {c.ok ? '✅' : '❌'} {c.label}
            </div>
            <div style={{ color: '#9db4c9', fontSize: 11.5, fontFamily: 'monospace', marginTop: 2 }}>{c.detail}</div>
          </div>
        ))}
        <div style={{ color: '#9db4c9', fontSize: 11.5, marginTop: 6 }}>
          Estes são os MESMOS checks dos testes automatizados (sliceScenario.test.ts) —
          o que está verde aqui, está verde no CI.
        </div>
      </div>
    </div>
  );
}
