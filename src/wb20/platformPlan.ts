/**
 * WB20 — Plano de adaptação de plataforma voadora a uma região.
 *
 * Frente B do mandato: a plataforma NÃO é um modelo rígido — derive o seu
 * plano (forma, dimensões, estratos, silhueta) da região topológica que
 * ocupa. Determinístico: mesma região → mesmo plano; regiões diferentes →
 * planos diferentes (variação natural de silhueta e dimensão).
 */
import type { HalfEdgeTopology } from '../level-builder/topology/HalfEdgeTopology';
import type { RegionId } from '../level-builder/topology/HalfEdgeTypes';
import type { MaterialId, PlatformPlan, PlatformShapeKind, StrataLayer } from './contracts';

/** Estratos por material de superfície (camadas naturais, mandato §Frente B). */
const STRATA_BY_MATERIAL: Record<MaterialId, StrataLayer[]> = {
  grass: [
    { material: 'grass', thicknessMeters: 0.4 },
    { material: 'dirt', thicknessMeters: 1.4 },
    { material: 'stone', thicknessMeters: 2.2 },
  ],
  dirt: [
    { material: 'dirt', thicknessMeters: 1.2 },
    { material: 'stone', thicknessMeters: 2.4 },
  ],
  sand: [
    { material: 'sand', thicknessMeters: 0.8 },
    { material: 'dirt', thicknessMeters: 1.0 },
    { material: 'stone', thicknessMeters: 1.8 },
  ],
  stone: [
    { material: 'stone', thicknessMeters: 3.0 },
  ],
  water: [
    { material: 'sand', thicknessMeters: 0.6 },
    { material: 'stone', thicknessMeters: 2.0 },
  ],
};

/** Estratos canônicos de um material (cópia nova — fonte única). */
export function strataForMaterial(material: MaterialId): StrataLayer[] {
  return STRATA_BY_MATERIAL[material].map((s) => ({ ...s }));
}

function signedAreaXZ(ring: { x: number; z: number }[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

function centroidOf(ring: { x: number; z: number }[]): { x: number; z: number } {
  // Centroide do polígono (área ponderada) — cai dentro de polígonos simples.
  const area2 = signedAreaXZ(ring) * 2;
  if (Math.abs(area2) < 1e-9) {
    const sx = ring.reduce((s, p) => s + p.x, 0);
    const sz = ring.reduce((s, p) => s + p.z, 0);
    return { x: sx / ring.length, z: sz / ring.length };
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const cross = a.x * b.z - b.x * a.z;
    cx += (a.x + b.x) * cross;
    cz += (a.z + b.z) * cross;
  }
  return { x: cx / (3 * area2), z: cz / (3 * area2) };
}

function shapeKindOf(vertexCount: number): PlatformShapeKind {
  if (vertexCount === 3) return 'triangle';
  if (vertexCount === 4) return 'quad';
  return 'polygon';
}

/** Hash FNV-1a de string → uint32 (seed estável de silhueta). */
function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface PlanOptions {
  /**
   * Material da OCUPAÇÃO LÓGICA ATUAL — o `WorldKernel.planPlatform`
   * passa-o explicitamente (Round 3.2); sem ele, a família semântica só é
   * usada se for um material sólido conhecido (nunca fallback 'grass'
   * silencioso para vazio).
   */
  material?: MaterialId;
  /** Fator visual: quanto a geometria decorativa pode exceder a fronteira lógica. */
  overhangMeters?: number;
}

/** Falhas possíveis de `planPlatform` (literais — consumidores fazem narrowing). */
export type PlanPlatformFailure =
  | { ok: false; reason: 'REGION_NOT_FOUND' }
  | { ok: false; reason: 'REGION_NOT_SOLID' }
  | { ok: false; reason: 'INVALID_OUTLINE' };

/**
 * Deriva o plano da plataforma a partir do contorno da região no DCEL.
 * Região sem ocupação sólida NÃO gera plano (Round 3.2).
 */
export function planPlatform(
  topology: HalfEdgeTopology,
  regionId: RegionId,
  options: PlanOptions = {},
): PlatformPlan | PlanPlatformFailure {
  const region = topology.getRegion(regionId);
  if (!region) {
    return { ok: false, reason: 'REGION_NOT_FOUND' };
  }
  // Material: opção explícita → família sólida conhecida → SEM PLANO.
  // (Round 3.2: semanticFamily pode estar desatualizado após atribuição;
  // o kernel passa sempre o material atual — aqui é rede de segurança.)
  const material =
    options.material ??
    (region.semanticFamily && region.semanticFamily in STRATA_BY_MATERIAL
      ? (region.semanticFamily as MaterialId)
      : undefined);
  if (!material) {
    return { ok: false, reason: 'REGION_NOT_SOLID' };
  }
  const outline = topology.getRegionOuterRingXZ(regionId);
  if (outline.length < 3) {
    return { ok: false, reason: 'INVALID_OUTLINE' };
  }
  // Round 4 (preparação): o plano tem de descrever a superfície COMPLETA —
  // exterior + furos — para a malha não preencher vazios interiores.
  const holes = topology.getRegionHolesRingsXZ(regionId);

  const outerArea = Math.abs(signedAreaXZ(outline));
  const holesArea = holes.reduce((sum, h) => sum + Math.abs(signedAreaXZ(h)), 0);
  const netArea = Math.max(0, outerArea - holesArea);
  // Centroide: APENAS referência — não é garantia de interior em côncavos
  // (a malha usará point-in-polygon/earcut, nunca o centroide como oráculo).
  const centroid = centroidOf(outline);

  const perim = outline.reduce((sum, p, i) => {
    const q = outline[(i + 1) % outline.length];
    return sum + Math.hypot(q.x - p.x, q.z - p.z);
  }, 0);

  const overhang = options.overhangMeters ?? 0.35;

  return {
    regionId,
    layer: region.layer,
    elevation: { baseY: region.elevation.baseY, topY: region.elevation.topY },
    material,
    shapeKind: shapeKindOf(outline.length),
    outline,
    outerRing: outline,
    holes,
    areaSqMeters: round3(netArea),
    centroid: { x: round3(centroid.x), z: round3(centroid.z) },
    equivalentSideMeters: round3(Math.sqrt(Math.max(netArea, 1e-6))),
    vertexCount: outline.length,
    strata: strataForMaterial(material),
    overhangMeters: overhang,
    // silhueta: seed da região + perímetro arredondado → variação estável
    silhouetteSeed: (hashString(regionId) ^ Math.round(perim * 1000)) >>> 0,
  };
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
