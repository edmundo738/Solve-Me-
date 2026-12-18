/**
 * Round 4.7 — verificações VIVAS do Editor & Tester.
 *
 * Cada verificação executa um fluxo real contra um WorldKernel NOVO
 * (semente fixa) e devolve { ok, detail }. A MESMA função corre:
 *   - no browser (painel "Testes" do editor) — o utilizador vê ✓/✗ ao vivo;
 *   - em `liveChecks.test.ts` — garante que o painel só mostra verde
 *     quando verde é verdade (honestidade de evidência).
 *
 * NÃO toca no mundo do editor: cada fluxo cria o seu próprio kernel.
 */
import { WorldKernel } from './WorldKernel';
import { confirmConnectionProposal } from './connection';
import { buildStructureReport } from './structure';
import { generateOutline, type ShapeParams } from './shapeGenerator';
import { assembleSideWalls } from './regionAssembly';
import type { Vec2XZ } from './contracts';

export interface LiveCheckResult {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

const QUAD = (x0: number, z0: number, x1: number, z1: number): Vec2XZ[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

const GEN_PARAMS: ShapeParams = {
  radiusMin: 3,
  radiusMax: 6,
  vertexCountMin: 5,
  vertexCountMax: 9,
  radiusJitter: 0.6,
  angleJitter: 0.3,
  concavity: 0.5,
  asymmetry: 0.6,
  minEdgeMeters: 0.8,
  minAngleRad: 0.3,
  maxAttempts: 40,
};

type Flow = () => { ok: boolean; detail: string };

const FLOWS: Array<{ id: string; label: string; run: Flow }> = [
  {
    id: 'auto',
    label: 'Proximidade gap1 → ponte AUTOMÁTICA',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1, connectionIntent: 'requested' });
      const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1, connectionIntent: 'requested' });
      const exec = b.adaptation?.executedPairs.length ?? 0;
      const regions = k.topology.getAllRegions().length;
      const bridge = k.topology.getAllRegions().find((r) => r.semanticFamily === 'connection');
      const ok = b.ok && exec === 1 && regions === 3 && !!bridge;
      return {
        ok,
        detail: `executados=${exec} · regiões=${regions} · ponte=${bridge?.id ?? 'AUSENTE'} · ${b.explain.slice(0, 90)}`,
      };
    },
  },
  {
    id: 'proposta+confirm',
    label: 'Gap2.5 → PROPOSTA pendente → confirmação do designer',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1, connectionIntent: 'requested' });
      k.createRegion({ ring: QUAD(6.5, 0, 10.5, 4), material: 'dirt', topY: 1, connectionIntent: 'requested' });
      const pending = k.pendingConnectionProposals();
      if (pending.length !== 1 || k.topology.getAllRegions().length !== 2) {
        return { ok: false, detail: `esperado1 proposta/2 regiões; obtido ${pending.length}/${k.topology.getAllRegions().length}` };
      }
      const res = confirmConnectionProposal(k, pending[0]);
      const regions = k.topology.getAllRegions().length;
      const ok = res.ok && regions === 3 && k.pendingConnectionProposals().length === 0;
      return { ok, detail: `confirm=${res.ok} · regiões=${regions} · pendentes=${k.pendingConnectionProposals().length} · ${res.explain.slice(0, 80)}` };
    },
  },
  {
    id: 'forbidden',
    label: 'Intenção forbidden → mantidas separadas (designer vence)',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1, connectionIntent: 'forbidden' });
      const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1, connectionIntent: 'forbidden' });
      const kept = b.adaptation?.keptSeparate[0];
      const ok = b.ok && kept?.rule === 'designer_intent' && k.topology.getAllRegions().length === 2;
      return { ok, detail: `regra=${kept?.rule ?? 'NENHUMA'} · regiões=${k.topology.getAllRegions().length}` };
    },
  },
  {
    id: 'locked',
    label: 'Peça locked → adaptação respeita o bloqueio',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1, connectionIntent: 'requested' });
      const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1, connectionIntent: 'requested', locked: true });
      const kept = b.adaptation?.keptSeparate[0];
      const intact = k.topology.getRegion('reg_00002')?.locked === true;
      const ok = kept?.rule === 'locked' && intact && k.topology.getAllRegions().length === 2;
      return { ok, detail: `regra=${kept?.rule ?? 'NENHUMA'} · lockedIntacto=${intact} · regiões=${k.topology.getAllRegions().length}` };
    },
  },
  {
    id: 'estrutura',
    label: 'Cadeia de3 → estrutura válida com contorno reconstruído',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      for (const x0 of [0, 5, 10]) {
        k.createRegion({ ring: QUAD(x0, 0, x0 + 4, 4), material: 'grass', topY: 1, connectionIntent: 'requested' });
      }
      const s = buildStructureReport(k.topology, 'reg_00001', (id) => k.planPlatform(id));
      const ok = s.valid && s.regionIds.length === 5 && s.outlineRings.length === 1 && s.transitions.length === 2;
      return {
        ok,
        detail: `membros=${s.regionIds.length} · anéis=${s.outlineRings.length} · transições=${s.transitions.length} · válida=${s.valid}`,
      };
    },
  },
  {
    id: 'vazio-encerrado',
    label: 'Vazio encerrado → contorno com2 anéis, áreas coerentes',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      const spec = (ring: Vec2XZ[], material: 'grass' | 'dirt') => ({
        ring, material, topY: 1, connectionIntent: 'requested' as const,
      });
      k.createRegion(spec(QUAD(0, 0, 6, 6), 'grass'));
      k.createRegion(spec(QUAD(0, 7, 6, 13), 'dirt'));
      k.createRegion(spec(QUAD(7, 0, 13, 13), 'grass'));
      const s = buildStructureReport(k.topology, 'reg_00001', (id) => k.planPlatform(id));
      const ok = s.valid && s.outlineRings.length === 2 && s.outlineHoleCount === 1 && Math.abs(s.areaDeltaSqMeters) < 1e-3;
      return {
        ok,
        detail: `membros=${s.regionIds.length} · anéis=${s.outlineRings.length} · furos=${s.outlineHoleCount} · Δárea=${s.areaDeltaSqMeters.toFixed(4)}`,
      };
    },
  },
  {
    id: 'remocao-limpa',
    label: 'Remover peça → propostas pendentes limpas',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1, connectionIntent: 'requested' });
      k.createRegion({ ring: QUAD(6.5, 0, 10.5, 4), material: 'dirt', topY: 1, connectionIntent: 'requested' });
      const before = k.pendingConnectionProposals().length;
      const rm = k.removeRegion('reg_00002', { intentional: true });
      const after = k.pendingConnectionProposals().length;
      const aIntact = !!k.topology.getRegion('reg_00001');
      const ok = before === 1 && rm.ok && after === 0 && aIntact;
      return { ok, detail: `pendentes ${before}→${after} · remoção=${rm.ok} · peçaAIntacta=${aIntact}` };
    },
  },
  {
    id: 'recusa',
    label: 'Designer RECUSA proposta → fila limpa, nada construído',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1, connectionIntent: 'requested' });
      k.createRegion({ ring: QUAD(6.5, 0, 10.5, 4), material: 'dirt', topY: 1, connectionIntent: 'requested' });
      const pending = k.pendingConnectionProposals();
      if (pending.length !== 1) return { ok: false, detail: `esperado1 proposta; obtido ${pending.length}` };
      const res = k.declineConnectionProposal(pending[0]);
      const ok = res.ok && k.pendingConnectionProposals().length === 0 && k.topology.getAllRegions().length === 2;
      return { ok, detail: `recusa=${res.ok} · pendentes=${k.pendingConnectionProposals().length} · regiões=${k.topology.getAllRegions().length}` };
    },
  },
  {
    id: 'edicao-intencao',
    label: 'Editar intenção depois da criação (mudar de ideias)',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
      const set = k.setConnectionIntent('reg_00001', 'forbidden');
      const intent = k.connectionIntentOf('reg_00001');
      // agora com intenção conhecida: par gap1 NÃO liga
      const b = k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1, connectionIntent: 'requested' });
      const kept = b.adaptation?.keptSeparate[0];
      const ok = set.ok && intent === 'forbidden' && kept?.rule === 'designer_intent' && k.topology.getAllRegions().length === 2;
      return { ok, detail: `edição=${set.ok} · intenção=${intent} · regra=${kept?.rule ?? 'NENHUMA'} · regiões=${k.topology.getAllRegions().length}` };
    },
  },
  {
    id: 'determinismo',
    label: 'Determinismo: dois kernels idênticos → mesmo estado byte-a-byte',
    run: () => {
      const build = (): WorldKernel => {
        const k = new WorldKernel({ seed: 47 });
        k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1, connectionIntent: 'requested' });
        k.createRegion({ ring: QUAD(5, 0, 9, 4), material: 'dirt', topY: 1, connectionIntent: 'requested' });
        return k;
      };
      const a = build();
      const b = build();
      const sa = a.snapshotState();
      const sb = b.snapshotState();
      const structA = JSON.stringify(buildStructureReport(a.topology, 'reg_00001'));
      const structB = JSON.stringify(buildStructureReport(b.topology, 'reg_00001'));
      const ok = sa === sb && structA === structB;
      return { ok, detail: `snapshot=${sa === sb ? 'igual' : 'DIFERENTE'} · estrutura=${structA === structB ? 'igual' : 'DIFERENTE'}` };
    },
  },
  {
    id: 'malha',
    label: 'Malha: todos os membros planeados + paredes finitas',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      for (const x0 of [0, 5, 10]) {
        k.createRegion({ ring: QUAD(x0, 0, x0 + 4, 4), material: 'grass', topY: 1, connectionIntent: 'requested' });
      }
      const plans = k.topology
        .getAllRegions()
        .map((r) => k.planPlatform(r.id))
        .filter((p): p is import('./contracts').PlatformPlan => !('ok' in p));
      const asm = plans.length > 0 ? assembleSideWalls(plans) : null;
      const finite = !!asm && asm.positions.every((v) => Number.isFinite(v));
      const ok = plans.length === k.topology.getAllRegions().length && !!asm && asm.indices.length > 0 && finite;
      return {
        ok,
        detail: `planos=${plans.length}/${k.topology.getAllRegions().length} · triângulos=${asm ? asm.indices.length / 3 : 0} · finito=${finite}`,
      };
    },
  },
  {
    id: 'vertice-nao-liga',
    label: 'Toque só num vértice NÃO combina estruturas',
    run: () => {
      const k = new WorldKernel({ seed: 47 });
      k.createRegion({ ring: QUAD(0, 0, 4, 4), material: 'grass', topY: 1 });
      k.createRegion({ ring: QUAD(4, 4, 8, 8), material: 'dirt', topY: 1 });
      const s1 = buildStructureReport(k.topology, 'reg_00001');
      const s2 = buildStructureReport(k.topology, 'reg_00002');
      const ok = s1.regionIds.length === 1 && s2.regionIds.length === 1;
      return { ok, detail: `estruturas=${s1.regionIds.length}+${s2.regionIds.length} membros (esperado1+1)` };
    },
  },
];

/** Corre TODAS as verificações contra kernels novos (nunca no mundo do editor). */
export function runAllChecks(): LiveCheckResult[] {
  return FLOWS.map((flow) => {
    try {
      const { ok, detail } = flow.run();
      return { id: flow.id, label: flow.label, ok, detail };
    } catch (err) {
      return {
        id: flow.id,
        label: flow.label,
        ok: false,
        detail: `exceção: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  });
}

/** Gerador para a ferramenta "colocar" do editor (mesmas regras da4.4). */
export function generateForEditor(seed: number): { ok: true; ring: Vec2XZ[] } | { ok: false; error: string } {
  const gen = generateOutline(seed, GEN_PARAMS);
  if (!gen.ok) return { ok: false, error: `${gen.reason} — ${gen.explain}` };
  return { ok: true, ring: gen.ring };
}
