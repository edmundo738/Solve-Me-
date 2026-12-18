/**
 * WB20 — Visualizador de topologia e regiões (WB20-02, Q-001 standalone).
 *
 * Ferramenta de INVESTIGAÇÃO sobre a implementação efetivamente existente:
 * desenha o que o kernel DCEL produz (não geometria ilustrativa à parte),
 * executa os cenários reais de `scenarios.ts` e expõe logs, sensores e
 * decisões para inspeção. Respeita os contratos de `contracts.ts` — não é
 * uma segunda implementação da topologia.
 *
 * Acesso: `/?wb20=1[&scenario=normal|conflict|problem|link-ok|link-maybe|link-no]`
 * Prontidão para captura: `window.__wb20ready === true` + `window.__wb20run`
 * (JSON reproduzível da execução).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MaterialId, RegionRelations, Vec2XZ } from './contracts';
import type { ConnectionDecision } from './connection';
import { SCENARIOS, type ScenarioRun } from './scenarios';
import { WorldKernel } from './WorldKernel';

declare global {
  interface Window {
    __wb20ready?: boolean;
    __wb20run?: string;
    __wb20scenario?: string;
  }
}

const MATERIAL_COLORS: Record<MaterialId, string> = {
  grass: '#7cb342',
  dirt: '#a1745a',
  sand: '#e8c87a',
  stone: '#9e9e9e',
  water: '#4fc3f7',
};

const SCENARIO_LABELS: Record<string, string> = {
  normal: '1 · Caso normal',
  conflict: '2 · Conflito',
  problem: '3 · Geometria problemática',
  'link-ok': '4 · Ligação compatível (auto)',
  'link-maybe': '5 · Ligação ambígua (proposta)',
  'link-no': '6 · Ligação impossível (espaço)',
  relations: '7 · Relações (3 tipos)',
  chain: '8 · Cascata A→B→C→D',
};

function samePoint(p: Vec2XZ, q: Vec2XZ): boolean {
  return Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.z - q.z) < 1e-6;
}

/** Segmentos do anel `ring` cujos DOIS extremos pertencem a `neighbor`. */
function sharedSegments(
  ring: Vec2XZ[],
  neighbor: Vec2XZ[],
): Array<[Vec2XZ, Vec2XZ]> {
  const out: Array<[Vec2XZ, Vec2XZ]> = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    if (neighbor.some((pt) => samePoint(pt, p)) && neighbor.some((pt) => samePoint(pt, q))) {
      out.push([p, q]);
    }
  }
  return out;
}

/** Pontos do anel `ring` presentes também em `neighbor` (vértice partilhado). */
function sharedPoints(ring: Vec2XZ[], neighbor: Vec2XZ[]): Vec2XZ[] {
  return ring.filter((p) => neighbor.some((pt) => samePoint(pt, p)));
}

function pointInRing(p: Vec2XZ, ring: Vec2XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function centroid(ring: Vec2XZ[]): Vec2XZ {
  const sx = ring.reduce((s, p) => s + p.x, 0);
  const sz = ring.reduce((s, p) => s + p.z, 0);
  return { x: sx / ring.length, z: sz / ring.length };
}

interface ViewTransform {
  toScreen: (p: Vec2XZ) => { x: number; y: number };
  toWorld: (x: number, y: number) => Vec2XZ;
}

function buildTransform(
  rings: Vec2XZ[][],
  width: number,
  height: number,
  pad: number,
): ViewTransform {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
  }
  if (!isFinite(minX)) {
    minX = -1;
    maxX = 1;
    minZ = -1;
    maxZ = 1;
  }
  const spanX = Math.max(maxX - minX, 0.001);
  const spanZ = Math.max(maxZ - minZ, 0.001);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
  const offX = pad + (width - pad * 2 - spanX * scale) / 2;
  const offY = pad + (height - pad * 2 - spanZ * scale) / 2;
  return {
    toScreen: (p) => ({ x: offX + (p.x - minX) * scale, y: offY + (p.z - minZ) * scale }),
    toWorld: (x, y) => ({ x: minX + (x - offX) / scale, z: minZ + (y - offY) / scale }),
  };
}

function decisionBadge(dec: ConnectionDecision): { text: string; color: string } {
  if (dec.outcome === 'auto_executed') return { text: 'EXECUTADA AUTOMATICAMENTE', color: '#2e7d32' };
  if (dec.outcome === 'propose') return { text: 'PROPOSTA — NÃO EXECUTADA', color: '#e65100' };
  return { text: 'MANTIDAS SEPARADAS', color: '#c62828' };
}

export function Wb20Viewer() {
  const initial = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get('scenario') ?? 'normal';
    return s in SCENARIOS ? s : 'normal';
  }, []);

  const [scenarioId, setScenarioId] = useState(initial);
  const [selected, setSelected] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const run: ScenarioRun = useMemo(() => {
    window.__wb20ready = false;
    return SCENARIOS[scenarioId]();
  }, [scenarioId]);

  const rings = useMemo(() => {
    const ids = run.kernel.topology.getAllRegions().map((r) => r.id);
    return ids.map((id) => ({ id, ring: run.kernel.topology.getRegionOuterRingXZ(id) }));
  }, [run]);

  const relations: RegionRelations | null = selected
    ? run.kernel.relations(selected, 3.0)
    : null;

  /* ───────────────────────── desenho ───────────────────────── */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = canvas.clientWidth || 960;
    const height = canvas.clientHeight || 620;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const tf = buildTransform(rings.map((r) => r.ring), width, height, 44);
    const last = run.kernel.explainLast();
    const affected = new Set(last?.affected ?? []);
    const stopped = new Set(last?.propagationStoppedAt ?? []);
    // regiões
    for (const { id, ring } of rings) {
      const logical = run.kernel.getLogical(id);
      const color = MATERIAL_COLORS[logical?.material ?? 'stone'];
      const isBridge = run.kernel.topology.getRegion(id)?.semanticFamily === 'connection';
      ctx.beginPath();
      ring.forEach((p, i) => {
        const s = tf.toScreen(p);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.closePath();
      ctx.fillStyle = isBridge ? '#8d6e63' : color;
      ctx.globalAlpha = affected.has(id) ? 0.85 : 0.55;
      ctx.fill();
      ctx.globalAlpha = 1;

      // traço base da própria região — os tipos de relação são desenhados
      // DEPOIS, por cima, e apenas sobre os segmentos/vértices exatos
      if (affected.has(id)) ctx.strokeStyle = '#e91e63';
      else if (stopped.has(id)) ctx.strokeStyle = '#f9a825';
      else if (id === selected) ctx.strokeStyle = '#000000';
      else ctx.strokeStyle = '#3e2c1c';
      ctx.lineWidth = affected.has(id) || id === selected ? 3 : 1.5;
      if (stopped.has(id) && !affected.has(id)) ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      const c = tf.toScreen(centroid(ring));
      ctx.fillStyle = '#20160f';
      ctx.font = 'bold 11px ui-monospace, monospace';
      const mat = logical?.material ?? '?';
      ctx.fillText(
        isBridge ? 'PONTE' : `${mat} · ${id.replace('reg_', 'R')}`,
        c.x - 24,
        c.y,
      );
      if (affected.has(id)) {
        ctx.fillStyle = '#e91e63';
        ctx.fillText('AFETADA', c.x - 20, c.y + 13);
      } else if (stopped.has(id)) {
        ctx.fillStyle = '#f9a825';
        ctx.fillText('INTACTA (paragem)', c.x - 34, c.y + 13);
      }
    }

    /* ── relações GEOMETRICAMENTE precisas sobre a região selecionada:
       verde = SÓ o segmento de aresta partilhado; azul = SÓ o vértice
       partilhado (relação de vértice); nada de contornar vizinhos inteiros. */
    if (selected) {
      const selRing = run.kernel.topology.getRegionOuterRingXZ(selected);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#2e7d32';
      for (const nid of relations?.edgeShared ?? []) {
        const nRing = run.kernel.topology.getRegionOuterRingXZ(nid);
        for (const [p, q] of sharedSegments(selRing, nRing)) {
          const sp = tf.toScreen(p);
          const sq = tf.toScreen(q);
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.lineTo(sq.x, sq.y);
          ctx.stroke();
        }
      }
      for (const nid of relations?.vertexOnly ?? []) {
        const nRing = run.kernel.topology.getRegionOuterRingXZ(nid);
        for (const v of sharedPoints(selRing, nRing)) {
          const sv = tf.toScreen(v);
          ctx.beginPath();
          ctx.arc(sv.x, sv.y, 6, 0, Math.PI * 2);
          ctx.fillStyle = '#1565c0';
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    // vértices próprios (marcadores discretos — NÃO significam relação)
    for (const { id, ring } of rings) {
      const isSel = id === selected;
      for (const p of ring) {
        const s = tf.toScreen(p);
        ctx.beginPath();
        ctx.arc(s.x, s.y, isSel ? 3.5 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#2b2118';
        ctx.fill();
      }
    }

    // proximidade (MUNDA separada das ligações): linha tracejada + métrica
    if (relations && selected) {
      const selRing = run.kernel.topology.getRegionOuterRingXZ(selected);
      const selC = tf.toScreen(centroid(selRing));
      for (const near of relations.nearbyDisconnected) {
        const ringN = run.kernel.topology.getRegionOuterRingXZ(near.regionId);
        const cN = tf.toScreen(centroid(ringN));
        ctx.beginPath();
        ctx.moveTo(selC.x, selC.y);
        ctx.lineTo(cN.x, cN.y);
        ctx.strokeStyle = '#ef6c00';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ef6c00';
        ctx.font = 'bold 11px ui-monospace, monospace';
        ctx.fillText(
          `PROXIMIDADE ${near.distanceMeters.toFixed(3)} m (sem ligação)`,
          (selC.x + cN.x) / 2 - 60,
          (selC.y + cN.y) / 2 - 6,
        );
      }
    }

    // propostas Q-002 (nunca executadas por si)
    for (const dec of run.decisions) {
      if (!dec.proposal) continue;
      ctx.beginPath();
      dec.proposal.outline.forEach((p, i) => {
        const s = tf.toScreen(p);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(230, 81, 0, 0.25)';
      ctx.fill();
      ctx.strokeStyle = '#e65100';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      const c = tf.toScreen(centroid(dec.proposal.outline));
      ctx.fillStyle = '#e65100';
      ctx.font = 'bold 12px ui-monospace, monospace';
      ctx.fillText('PROPOSTA (não executada)', c.x - 70, c.y);
    }

    window.__wb20scenario = run.id;
    window.__wb20run = JSON.stringify(
      {
        scenario: run.id,
        title: run.title,
        summary: run.summary,
        stats: run.stats,
        entries: run.entries,
        decisions: run.decisions,
        explainLast: run.kernel.explainLast() ?? null,
      },
      null,
      1,
    );
    const raf = requestAnimationFrame(() => {
      window.__wb20ready = true;
    });
    return () => cancelAnimationFrame(raf);
  }, [run, rings, selected, relations]);

  /* ───────────────────────── clique = seleção ───────────────────────── */
  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const tf = buildTransform(rings.map((r) => r.ring), rect.width, rect.height, 44);
    const world = tf.toWorld(x, y);
    const hit = rings.find((r) => pointInRing(world, r.ring));
    setSelected(hit ? hit.id : null);
  };

  const last = run.kernel.explainLast();

  return (
    <div
      ref={wrapRef}
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        background: '#14100c',
        color: '#f0e6d8',
        fontFamily: 'ui-sans-serif, system-ui, sans-serif',
        zIndex: 9999,
      }}
      data-testid="wb20-viewer"
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '10px 14px',
          borderBottom: '1px solid #3a2e22',
          flexWrap: 'wrap',
        }}
      >
        <strong style={{ fontSize: 14 }}>WB20 · Instrumento de investigação da topologia</strong>
        {Object.entries(SCENARIO_LABELS).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setScenarioId(id);
              setSelected(null);
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: '1px solid #5a4633',
              background: id === scenarioId ? '#c84b31' : '#241c14',
              color: '#f0e6d8',
              fontSize: 12,
              fontWeight: id === scenarioId ? 700 : 400,
              cursor: 'pointer',
            }}
          >
            {label}
          </button>
        ))}
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#b9a88f' }}>
          regiões={run.stats.regionCount} · vértices={run.stats.vertexCount} · arestas=
          {run.stats.halfEdgeCount} · invariantes{' '}
          <b style={{ color: run.kernel.validate().valid ? '#66bb6a' : '#ef5350' }}>
            {run.kernel.validate().valid ? 'OK' : 'FALHAM'}
          </b>
        </span>
      </header>

      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <div style={{ flex: '1 1 58%', padding: 10, minHeight: 0 }}>
          <canvas
            ref={canvasRef}
            onClick={onClick}
            style={{
              width: '100%',
              height: '100%',
              background: '#1d1712',
              borderRadius: 10,
              border: '1px solid #3a2e22',
              cursor: 'crosshair',
              display: 'block',
            }}
          />
          <div style={{ fontSize: 11, color: '#b9a88f', marginTop: 6 }}>
            Clique numa região para ver relações · rosa=afetada · amarelo tracejado=intacta
            (paragem) · verde=SÓ o segmento de aresta partilhado · azul=SÓ o vértice
            partilhado (relação de vértice) · laranja tracejado=proximidade sem ligação
          </div>
        </div>

        <aside
          style={{
            flex: '1 1 42%',
            minWidth: 340,
            maxWidth: 560,
            overflowY: 'auto',
            padding: '10px 14px',
            borderLeft: '1px solid #3a2e22',
            fontSize: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div
            style={{
              background: '#241c14',
              border: '1px solid #4a3a2a',
              borderRadius: 8,
              padding: 10,
            }}
          >
            <b>{run.title}</b>
            <div style={{ marginTop: 4, color: run.summary.includes('FALHA') || run.summary.includes('INESPERADO') ? '#ef5350' : '#a5d6a7' }}>
              {run.summary}
            </div>
          </div>

          {run.decisions.map((dec, i) => {
            const badge = decisionBadge(dec);
            return (
              <div
                key={i}
                style={{
                  background: '#241c14',
                  border: `1px solid ${badge.color}`,
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <b style={{ color: badge.color }}>{badge.text}</b>
                <table style={{ marginTop: 6, width: '100%' }}>
                  <tbody>
                    <tr>
                      <td>gap</td>
                      <td>{dec.metrics.gapMeters} m</td>
                      <td>Δh</td>
                      <td>{dec.metrics.heightDeltaMeters} m</td>
                    </tr>
                    <tr>
                      <td>materiais</td>
                      <td>{dec.metrics.materials}</td>
                      <td>intenção</td>
                      <td>{dec.metrics.intent}</td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ marginTop: 6 }}>
                  <span style={{ color: '#66bb6a' }}>✓ {dec.rulesPassed.join(' · ') || '—'}</span>
                  <br />
                  <span style={{ color: '#ef5350' }}>✗ {dec.rulesFailed.join(' · ') || '—'}</span>
                </div>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {dec.reasons.map((r, j) => (
                    <li key={j}>{r}</li>
                  ))}
                </ul>
                {dec.proposal && (
                  <div style={{ marginTop: 6, color: '#ffb74d' }}>
                    Proposta “{dec.proposal.label}” pronta — efetiva apenas com confirmação
                    explícita do designer.
                  </div>
                )}
                {dec.executedReport && (
                  <div style={{ marginTop: 6, color: '#a5d6a7' }}>
                    {dec.executedReport.explain}
                  </div>
                )}
              </div>
            );
          })}

          {relations && selected && (
            <div style={{ background: '#241c14', border: '1px solid #4a3a2a', borderRadius: 8, padding: 10 }}>
              <b>Relações de {selected}</b>
              <div style={{ marginTop: 4 }}>
                <span style={{ color: '#66bb6a' }}>
                  por aresta: {relations.edgeShared.join(', ') || '—'}
                </span>
                <br />
                <span style={{ color: '#64b5f6' }}>
                  só vértice: {relations.vertexOnly.join(', ') || '—'}
                </span>
                <br />
                <span style={{ color: '#ffb74d' }}>
                  proximidade (sem ligação):{' '}
                  {relations.nearbyDisconnected
                    .map((n) => `${n.regionId} @ ${n.distanceMeters.toFixed(3)} m`)
                    .join(', ') || '—'}
                </span>
              </div>
            </div>
          )}

          {last && (
            <div style={{ background: '#1a2318', border: '1px solid #2e5d2e', borderRadius: 8, padding: 10 }}>
              <b>explainLast() — {last.opId}</b>
              <div style={{ color: '#c8e6c9', marginTop: 4 }}>{last.explain}</div>
              <div style={{ color: '#b9a88f', marginTop: 4 }}>
                afetadas: [{last.affected.join(', ')}] · intactas/paragem: [
                {last.propagationStoppedAt.join(', ')}] · custo: {last.costMs.toFixed(3)} ms
              </div>
              {last.adapted && last.adapted.length > 0 && (
                <div style={{ color: '#ffb74d', marginTop: 4 }}>
                  adaptações reais: {last.adapted.join(', ')}
                </div>
              )}
            </div>
          )}

          <div style={{ background: '#241c14', border: '1px solid #4a3a2a', borderRadius: 8, padding: 10 }}>
            <b>Log da execução ({run.entries.length} passos)</b>
            <ol style={{ margin: '6px 0 0', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {run.entries.map((e) => (
                <li key={e.step}>
                  <span
                    style={{
                      color: e.ok ? '#66bb6a' : '#ef5350',
                      fontWeight: 700,
                      marginRight: 6,
                    }}
                  >
                    [{e.ok ? 'OK' : 'REJEITADO' + (e.reason ? ` ${e.reason}` : '')}]
                  </span>
                  <b>{e.label}</b>
                  <div style={{ color: '#b9a88f', fontFamily: 'ui-monospace, monospace', fontSize: 11 }}>
                    {e.explain}
                    {e.affected.length > 0 && (
                      <>
                        <br />
                        afetadas: {e.affected.join(', ')}
                        {e.stoppedAt.length > 0 && <> · paragem: {e.stoppedAt.join(', ')}</>}
                      </>
                    )}
                    {e.costMs > 0 && <> · {e.costMs} ms</>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
