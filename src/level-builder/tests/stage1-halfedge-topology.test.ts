import { describe, expect, it } from 'vitest';
import { createDemoShowcaseLevelAsset } from '../dev/DemoShowcaseBuilder';
import { createWindIslandLevelAsset } from '../dev/WindIslandMapBuilder';
import { createStarterTileRegistry } from '../tiles/StarterTileCatalog';
import {
  HalfEdgeTopology,
  buildCanonicalTopologySnapshot,
  classifyPointInPolygonWithHolesXZ,
  convertLegacyLevelAssetToTopology,
  deserializeTopology,
  serializeTopology,
  signedAreaXZ,
} from '../index';

function buildBenchmarkGrid(regionCountTarget: number): HalfEdgeTopology {
  const topo = new HalfEdgeTopology(4.0);
  const cols = Math.ceil(Math.sqrt(regionCountTarget));
  let created = 0;
  for (let row = 0; created < regionCountTarget; row++) {
    for (let col = 0; col < cols && created < regionCountTarget; col++) {
      // Alterna quads e pentágonos/trapézios irregulares para exercitar topologia não apenas quadrada
      const x0 = col * 2.5;
      const z0 = row * 2.5;
      const x1 = x0 + 2.5;
      const z1 = z0 + 2.5;
      const midTop = { x: (x0 + x1) * 0.5, z: z1 };
      const ring =
        (row + col) % 3 === 0
          ? [
              { x: x0, z: z0 },
              { x: x0, z: z1 },
              midTop,
              { x: x1, z: z1 },
              { x: x1, z: z0 },
            ]
          : [
              { x: x0, z: z0 },
              { x: x0, z: z1 },
              { x: x1, z: z1 },
              { x: x1, z: z0 },
            ];
      const res = topo.createRegion({
        layer: 0,
        semanticFamily: 'bench_patch',
        outerRing: ring,
      });
      if (!res.ok) {
        throw new Error(`Falha ao construir região benchmark #${created}: ${res.reason}`);
      }
      created++;
    }
  }
  return topo;
}

describe('Etapa 1 — Topologia Espacial Irregular Half-Edge / DCEL', () => {
  it('Caso 01 · Criar região triangular válida (winding CCW normalizado e área positiva)', () => {
    const topo = new HalfEdgeTopology();
    // Passado intencionalmente em CW; deve normalizar para CCW (+Y up)
    const res = topo.createRegion({
      semanticFamily: 'terrain_grass',
      outerRing: [
        { x: 0, z: 0 },
        { x: 4, z: 0 },
        { x: 2, z: 3 },
      ],
    });
    expect(res.ok).toBe(true);
    expect(res.value).toBeDefined();
    const ring = topo.getRegionOuterRingXZ(res.value!.id);
    expect(ring).toHaveLength(3);
    expect(signedAreaXZ(ring)).toBeCloseTo(6, 6);
    expect(topo.getExteriorBoundaryEdges()).toHaveLength(3);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 02 · Criar região quadrilateral regular 2m×2m', () => {
    const topo = new HalfEdgeTopology();
    const res = topo.createRegion({
      semanticFamily: 'grid_quad',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
      ],
    });
    expect(res.ok).toBe(true);
    expect(topo.halfEdgeCount).toBe(4);
    expect(topo.vertexCount).toBe(4);
    expect(topo.queryRegionAtPoint(1, 1, 0)?.regionId).toBe(res.value!.id);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 03 · Criar região pentagonal irregular e polígono côncavo em L', () => {
    const topo = new HalfEdgeTopology();
    const pent = topo.createRegion({
      semanticFamily: 'irregular_pentagon',
      outerRing: [
        { x: 0, z: 0 },
        { x: -0.4, z: 2.2 },
        { x: 1.5, z: 3.8 },
        { x: 3.6, z: 2.1 },
        { x: 2.8, z: -0.3 },
      ],
    });
    expect(pent.ok).toBe(true);
    expect(topo.getRegionOuterEdges(pent.value!.id)).toHaveLength(5);

    const concaveL = topo.createRegion({
      semanticFamily: 'concave_terrace',
      outerRing: [
        { x: 10, z: 0 },
        { x: 10, z: 4 },
        { x: 12, z: 4 },
        { x: 12, z: 2 },
        { x: 14, z: 2 },
        { x: 14, z: 0 },
      ],
    });
    expect(concaveL.ok).toBe(true);
    // Ponto dentro do recorte côncavo deve estar FORA da região
    expect(topo.queryRegionAtPoint(13, 3, 0)).toBeNull();
    expect(topo.queryRegionAtPoint(11, 3, 0)?.regionId).toBe(concaveL.value!.id);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 04 · Regiões com tamanhos e proporções diferentes partilhando fronteira sem T-junction', () => {
    const topo = new HalfEdgeTopology();
    // Bloco grande 4x4: [0..4] x [0..4]
    const big = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    });
    // Dois blocos 2x2 encostados na face direita x=4: [4..6]x[0..2] e [4..6]x[2..4]
    const smallBottom = topo.createRegion({
      outerRing: [
        { x: 4, z: 0 },
        { x: 4, z: 2 },
        { x: 6, z: 2 },
        { x: 6, z: 0 },
      ],
    });
    const smallTop = topo.createRegion({
      outerRing: [
        { x: 4, z: 2 },
        { x: 4, z: 4 },
        { x: 6, z: 4 },
        { x: 6, z: 2 },
      ],
    });

    expect(big.ok && smallBottom.ok && smallTop.ok).toBe(true);
    // A aresta direita de `big` deve ter sido subdividida automaticamente em (4,2)
    expect(topo.getRegionOuterEdges(big.value!.id)).toHaveLength(5);
    expect(topo.findEdgeNeighbors(big.value!.id)).toEqual([
      smallBottom.value!.id,
      smallTop.value!.id,
    ]);
    expect(topo.getSharedEdgesBetween(big.value!.id, smallBottom.value!.id)).toHaveLength(1);
    expect(topo.getSharedEdgesBetween(big.value!.id, smallTop.value!.id)).toHaveLength(1);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 05 · Transição de região regular tipo grid para polígono irregular na borda', () => {
    const topo = new HalfEdgeTopology();
    const g1 = topo.createRegion({
      semanticFamily: 'meadow_core',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
      ],
    });
    const g2 = topo.createRegion({
      semanticFamily: 'meadow_core',
      outerRing: [
        { x: 2, z: 0 },
        { x: 2, z: 2 },
        { x: 4, z: 2 },
        { x: 4, z: 0 },
      ],
    });
    // Polígono irregular encostado ao longo de TODO o topo [0..4] (atravessa vértice partilhado (2,2))
    const cliffBevel = topo.createRegion({
      semanticFamily: 'irregular_rim',
      outerRing: [
        { x: 0, z: 2 },
        { x: 0.7, z: 3.9 },
        { x: 2.3, z: 4.4 },
        { x: 4, z: 2 },
      ],
    });
    expect(cliffBevel.ok).toBe(true);
    // O anel novo subdividiu-se em (2,2), ficando com 5 arestas em vez de 4
    expect(topo.getRegionOuterEdges(cliffBevel.value!.id)).toHaveLength(5);
    expect(topo.findEdgeNeighbors(cliffBevel.value!.id)).toEqual([g1.value!.id, g2.value!.id]);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 06 · Duas regiões que partilham exatamente uma aresta', () => {
    const topo = new HalfEdgeTopology();
    const a = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
      ],
    });
    const b = topo.createRegion({
      outerRing: [
        { x: 2, z: 0 },
        { x: 2, z: 2 },
        { x: 5, z: 1.5 },
      ],
    });
    expect(a.ok && b.ok).toBe(true);
    const shared = topo.getSharedEdgesBetween(a.value!.id, b.value!.id);
    expect(shared).toHaveLength(1);
    expect(topo.findEdgeNeighbors(a.value!.id)).toEqual([b.value!.id]);
    expect(topo.findVertexOnlyNeighbors(a.value!.id)).toEqual([]);
    expect(topo.classifyRegionRelation(a.value!.id, b.value!.id)).toBe('edge_shared');
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 07 · Duas regiões que partilham APENAS um vértice (separação rigorosa aresta vs vértice)', () => {
    const topo = new HalfEdgeTopology();
    const a = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
      ],
    });
    const b = topo.createRegion({
      outerRing: [
        { x: 2, z: 2 },
        { x: 2, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 2 },
      ],
    });
    expect(a.ok && b.ok).toBe(true);
    expect(topo.findEdgeNeighbors(a.value!.id)).toEqual([]);
    expect(topo.findVertexOnlyNeighbors(a.value!.id)).toEqual([b.value!.id]);
    expect(topo.findVertexOnlyNeighbors(b.value!.id)).toEqual([a.value!.id]);
    expect(topo.classifyRegionRelation(a.value!.id, b.value!.id)).toBe('vertex_only');
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 08 · Duas regiões muito próximas sem conexão topológica (nearby_disconnected)', () => {
    const topo = new HalfEdgeTopology();
    const a = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
      ],
    });
    // Fenda explícita de 0.05m (5cm) entre x=2.00 e x=2.05
    const b = topo.createRegion({
      outerRing: [
        { x: 2.05, z: 0 },
        { x: 2.05, z: 2 },
        { x: 4.05, z: 2 },
        { x: 4.05, z: 0 },
      ],
    });
    expect(a.ok && b.ok).toBe(true);
    expect(topo.findEdgeNeighbors(a.value!.id)).toEqual([]);
    expect(topo.findVertexOnlyNeighbors(a.value!.id)).toEqual([]);
    expect(topo.classifyRegionRelation(a.value!.id, b.value!.id)).toBe('nearby_disconnected');

    const nearby = topo.queryNearbyRegions(a.value!.id, 0.1);
    expect(nearby).toHaveLength(1);
    expect(nearby[0].regionId).toBe(b.value!.id);
    expect(nearby[0].relation).toBe('nearby_disconnected');
    expect(nearby[0].distanceMeters).toBeCloseTo(0.05, 4);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 09 · Identificação explícita de fronteiras exteriores abertas (twinEdgeId === null)', () => {
    const topo = new HalfEdgeTopology();
    topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
      ],
    });
    topo.createRegion({
      outerRing: [
        { x: 2, z: 0 },
        { x: 2, z: 2 },
        { x: 4, z: 2 },
        { x: 4, z: 0 },
      ],
    });
    // 2 quads ligados por 1 par de arestas partilhadas (2 half-edges com twin != null) -> 6 arestas de borda exterior
    const exterior = topo.getExteriorBoundaryEdges();
    expect(exterior).toHaveLength(6);
    expect(exterior.every((e) => e.twinEdgeId === null)).toBe(true);
  });

  it('Caso 10 · Contorno interior / vazio protegido por furo + preenchimento opcional de furo', () => {
    const topo = new HalfEdgeTopology();
    const donut = topo.createRegion({
      semanticFamily: 'courtyard_ring',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
        { x: 10, z: 10 },
        { x: 10, z: 0 },
      ],
      holes: [
        [
          { x: 3, z: 3 },
          { x: 7, z: 3 },
          { x: 7, z: 7 },
          { x: 3, z: 7 },
        ],
      ],
    });
    expect(donut.ok).toBe(true);
    expect(topo.getHoleBoundaryEdges(donut.value!.id)).toHaveLength(4);
    // Centro do vazio deve dar null; borda sólida deve dar a região
    expect(topo.queryRegionAtPoint(5, 5, 0)).toBeNull();
    expect(topo.queryRegionAtPoint(1.5, 5, 0)?.regionId).toBe(donut.value!.id);

    // Ilha solta dentro do furo com fosso de 1m ao redor
    const island = topo.createRegion({
      semanticFamily: 'floating_core',
      outerRing: [
        { x: 4, z: 4 },
        { x: 4, z: 6 },
        { x: 6, z: 6 },
        { x: 6, z: 4 },
      ],
    });
    expect(island.ok).toBe(true);
    expect(topo.findEdgeNeighbors(island.value!.id)).toEqual([]);
    expect(topo.queryRegionAtPoint(5, 5, 0)?.regionId).toBe(island.value!.id);
    expect(topo.queryRegionAtPoint(3.5, 5, 0)).toBeNull(); // fosso vazio

    // Remover a ilha e preencher EXATAMENTE o furo com outra região deve emparelhar os 4 twins!
    expect(topo.removeRegion(island.value!.id).ok).toBe(true);
    const plug = topo.createRegion({
      semanticFamily: 'plaza_center',
      outerRing: [
        { x: 3, z: 3 },
        { x: 3, z: 7 },
        { x: 7, z: 7 },
        { x: 7, z: 3 },
      ],
    });
    expect(plug.ok).toBe(true);
    expect(topo.getSharedEdgesBetween(donut.value!.id, plug.value!.id)).toHaveLength(4);
    expect(topo.getHoleBoundaryEdges(donut.value!.id)).toHaveLength(0);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 11 · Rejeitar criação de polígono auto-intersectante (borboleta)', () => {
    const topo = new HalfEdgeTopology();
    const res = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
        { x: 0, z: 4 },
      ],
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('SELF_INTERSECTION');
    expect(topo.regionCount).toBe(0);
    expect(topo.halfEdgeCount).toBe(0);
    expect(topo.vertexCount).toBe(0);
  });

  it('Caso 12 · Rejeitar polígono de área nula (colinear) e aresta degenerada/comprimento zero', () => {
    const topo = new HalfEdgeTopology();
    const collinear = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 2, z: 2 },
        { x: 4, z: 4 },
      ],
    });
    expect(collinear.ok).toBe(false);
    expect(collinear.code).toBe('DEGENERATE_AREA');

    const zeroEdge = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0.0001, z: 0 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
      ],
    });
    expect(zeroEdge.ok).toBe(false);
    expect(zeroEdge.code).toBe('DEGENERATE_EDGE');
    expect(topo.regionCount).toBe(0);
  });

  it('Caso 13 · Verificar reciprocidade estrita de arestas gémeas (e.twin.twin === e e sentidos opostos)', () => {
    const topo = buildBenchmarkGrid(9);
    const allEdges = topo.getAllHalfEdges();
    let twinPairsChecked = 0;
    for (const e of allEdges) {
      if (e.twinEdgeId === null) continue;
      const twin = topo.getHalfEdge(e.twinEdgeId)!;
      expect(twin).toBeDefined();
      expect(twin.twinEdgeId).toBe(e.id);
      const eNext = topo.getHalfEdge(e.nextEdgeId)!;
      const tNext = topo.getHalfEdge(twin.nextEdgeId)!;
      expect(twin.originVertexId).toBe(eNext.originVertexId);
      expect(tNext.originVertexId).toBe(e.originVertexId);
      expect(twin.regionId).not.toBe(e.regionId);
      twinPairsChecked++;
    }
    expect(twinPairsChecked).toBeGreaterThan(0);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 14 · Dividir aresta partilhada (splitEdge) preservando ambos os lados e gémeas', () => {
    const topo = new HalfEdgeTopology();
    const rA = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    }).value!;
    const rB = topo.createRegion({
      outerRing: [
        { x: 4, z: 0 },
        { x: 4, z: 4 },
        { x: 8, z: 4 },
        { x: 8, z: 0 },
      ],
    }).value!;

    const beforeV = topo.vertexCount;
    const beforeE = topo.halfEdgeCount;
    const shared = topo.getSharedEdgesBetween(rA.id, rB.id);
    expect(shared).toHaveLength(1);

    const splitRes = topo.splitEdge(shared[0].id, { x: 4, z: 2 });
    expect(splitRes.ok).toBe(true);
    expect(splitRes.affectedRegionIds).toEqual([rA.id, rB.id]);
    expect(topo.vertexCount).toBe(beforeV + 1);
    expect(topo.halfEdgeCount).toBe(beforeE + 2);
    expect(topo.getRegionOuterEdges(rA.id)).toHaveLength(5);
    expect(topo.getRegionOuterEdges(rB.id)).toHaveLength(5);
    expect(topo.getSharedEdgesBetween(rA.id, rB.id)).toHaveLength(2);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 15 · Mover vértice partilhado de forma válida sem corromper vizinhos nem regiões não relacionadas', () => {
    const topo = new HalfEdgeTopology();
    const rA = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    }).value!;
    const rB = topo.createRegion({
      outerRing: [
        { x: 4, z: 0 },
        { x: 4, z: 4 },
        { x: 8, z: 4 },
        { x: 8, z: 0 },
      ],
    }).value!;
    const unrelated = topo.createRegion({
      outerRing: [
        { x: 20, z: 20 },
        { x: 20, z: 22 },
        { x: 22, z: 22 },
        { x: 22, z: 20 },
      ],
    }).value!;

    const unrelatedBefore = JSON.stringify(topo.getRegionOuterRingXZ(unrelated.id));
    const sharedVertex = topo
      .getRegionOuterVertices(rA.id)
      .find((v) => v.x === 4 && v.z === 4)!;

    const moveRes = topo.moveVertex(sharedVertex.id, { x: 4.5, z: 5.2 });
    expect(moveRes.ok).toBe(true);
    expect(moveRes.affectedRegionIds).toEqual([rA.id, rB.id]);
    expect(topo.getVertex(sharedVertex.id)?.x).toBeCloseTo(4.5, 6);
    expect(topo.getVertex(sharedVertex.id)?.z).toBeCloseTo(5.2, 6);
    expect(JSON.stringify(topo.getRegionOuterRingXZ(unrelated.id))).toBe(unrelatedBefore);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 16 · Rejeitar movimento inválido de vértice (inversão, colisão, cruzamento de furo, locked) com rollback 100%', () => {
    const topo = new HalfEdgeTopology();
    const donut = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
        { x: 10, z: 10 },
        { x: 10, z: 0 },
      ],
      holes: [
        [
          { x: 3, z: 3 },
          { x: 7, z: 3 },
          { x: 7, z: 7 },
          { x: 3, z: 7 },
        ],
      ],
    }).value!;
    const neighbor = topo.createRegion({
      outerRing: [
        { x: 10, z: 0 },
        { x: 10, z: 10 },
        { x: 14, z: 10 },
        { x: 14, z: 0 },
      ],
    }).value!;
    const lockedReg = topo.createRegion({
      locked: true,
      outerRing: [
        { x: 30, z: 0 },
        { x: 30, z: 2 },
        { x: 32, z: 2 },
        { x: 32, z: 0 },
      ],
    }).value!;

    const snapshotBefore = serializeTopology(topo);

    // 1. Movimento que inverte/auto-intersecta o polígono (arrasta (14,10) para esquerda de x=10 cruzando a aresta x=10)
    const farRightTop = topo
      .getRegionOuterVertices(neighbor.id)
      .find((v) => v.x === 14 && v.z === 10)!;
    const crossNeighbor = topo.moveVertex(farRightTop.id, { x: 5, z: 5 });
    expect(crossNeighbor.ok).toBe(false);
    expect(serializeTopology(topo)).toBe(snapshotBefore);

    // 2. Arrastar vértice exterior (0,0) de donut para (8,8) cruzando o furo interior!
    const outerCorner = topo
      .getRegionOuterVertices(donut.id)
      .find((v) => v.x === 0 && v.z === 0)!;
    const crossHole = topo.moveVertex(outerCorner.id, { x: 8, z: 8 });
    expect(crossHole.ok).toBe(false);
    expect(serializeTopology(topo)).toBe(snapshotBefore);

    // 3. Mover vértice para cima de vértice existente (colisão)
    const collideRes = topo.moveVertex(outerCorner.id, { x: 0, z: 10 });
    expect(collideRes.ok).toBe(false);
    expect(collideRes.code).toBe('DEGENERATE_EDGE');
    expect(serializeTopology(topo)).toBe(snapshotBefore);

    // 4. Mover vértice de região bloqueada (`locked`)
    const lockedV = topo.getRegionOuterVertices(lockedReg.id)[0];
    const lockedRes = topo.moveVertex(lockedV.id, { x: 30, z: -1 });
    expect(lockedRes.ok).toBe(false);
    expect(lockedRes.code).toBe('LOCKED_PROTECTED');
    expect(serializeTopology(topo)).toBe(snapshotBefore);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 17 · Serialização determinística byte-a-byte e rejeição de snapshot corrompido', () => {
    const buildSequence = () => {
      const t = new HalfEdgeTopology();
      const a = t.createRegion({
        outerRing: [
          { x: 0, z: 0 },
          { x: 0, z: 3 },
          { x: 3, z: 3 },
          { x: 3, z: 0 },
        ],
      }).value!;
      const b = t.createRegion({
        outerRing: [
          { x: 3, z: 0 },
          { x: 3, z: 3 },
          { x: 6, z: 3 },
          { x: 6, z: 1 },
        ],
      }).value!;
      const shared = t.getSharedEdgesBetween(a.id, b.id)[0];
      t.splitEdge(shared.id, { x: 3, z: 1.5 });
      return t;
    };

    const json1 = serializeTopology(buildSequence());
    const json2 = serializeTopology(buildSequence());
    expect(json1).toBe(json2);

    const restored = deserializeTopology(json1);
    expect(restored.validateTopology().valid).toBe(true);
    expect(serializeTopology(restored)).toBe(json1);
    expect(buildCanonicalTopologySnapshot(restored)).toEqual(
      buildCanonicalTopologySnapshot(buildSequence())
    );

    // Corrupção proposital: partir reciprocidade de um twin
    const corrupted = JSON.parse(json1) as ReturnType<typeof buildCanonicalTopologySnapshot>;
    const linked = corrupted.halfEdges.find((e) => e.twinEdgeId !== null)!;
    linked.twinEdgeId = null;
    expect(() => deserializeTopology(JSON.stringify(corrupted))).toThrow();
  });

  it('Caso 18 · Camadas verticais distintas sem contaminação horizontal', () => {
    const topo = new HalfEdgeTopology();
    const ground = topo.createRegion({
      layer: 0,
      elevation: { baseY: 0, topY: 0.5 },
      semanticFamily: 'meadow',
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    });
    // Ponte/plataforma exatamente em cima no XZ, em layer=1
    const skyBridge = topo.createRegion({
      layer: 1,
      elevation: { baseY: 2.0, topY: 2.5 },
      semanticFamily: 'floating_platform',
      outerRing: [
        { x: 1, z: -1 },
        { x: 1, z: 5 },
        { x: 3, z: 5 },
        { x: 3, z: -1 },
      ],
    });

    expect(ground.ok).toBe(true);
    expect(skyBridge.ok).toBe(true);
    expect(topo.findEdgeNeighbors(ground.value!.id)).toEqual([]);
    expect(topo.findVertexOnlyNeighbors(ground.value!.id)).toEqual([]);

    const hits = topo.queryRegionsAtPointXZ(2, 2);
    expect(hits).toHaveLength(2);
    expect(hits[0].regionId).toBe(skyBridge.value!.id);
    expect(hits[0].layer).toBe(1);
    expect(hits[1].regionId).toBe(ground.value!.id);
    expect(hits[1].layer).toBe(0);

    expect(topo.queryVerticallyOverlappingRegions(ground.value!.id)).toEqual([
      skyBridge.value!.id,
    ]);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Caso 19 · Adaptador de compatibilidade para grelha antiga Grid3D (DemoShowcase & Ilha do Vento)', () => {
    const registry = createStarterTileRegistry();

    const demoAsset = createDemoShowcaseLevelAsset(registry);
    const demoSnapshotBefore = JSON.stringify(demoAsset);
    const demoConverted = convertLegacyLevelAssetToTopology(demoAsset, registry);
    expect(demoConverted.skippedInstances).toEqual([]);
    expect(demoConverted.convertedCount).toBe(demoAsset.instances.length);
    expect(demoConverted.validation.valid).toBe(true);
    expect(JSON.stringify(demoAsset)).toBe(demoSnapshotBefore);

    // Verifica vizinhança partilhada entre multi-célula e 1x1 na DemoShowcase
    const roadRegions = demoConverted.topology
      .getAllRegions()
      .filter((r) => r.semanticFamily === 'road');
    expect(roadRegions.length).toBeGreaterThanOrEqual(5);
    expect(
      roadRegions.some((r) => demoConverted.topology.findEdgeNeighbors(r.id).length > 0)
    ).toBe(true);

    // Verifica também o mapa Ilha do Vento (>120 instâncias multi-camada e rotações)
    const windAsset = createWindIslandLevelAsset(registry);
    const windConverted = convertLegacyLevelAssetToTopology(windAsset, registry);
    expect(windConverted.skippedInstances).toEqual([]);
    expect(windConverted.convertedCount).toBe(windAsset.instances.length);
    expect(windConverted.validation.valid).toBe(true);
    expect(windConverted.topology.getRegionsByLayer(0).length).toBeGreaterThan(0);
    expect(windConverted.topology.getRegionsByLayer(1).length).toBeGreaterThan(0);
  });

  it('Caso 20 · Edição local não corrompe nem altera regiões distantes não relacionadas', () => {
    const topo = new HalfEdgeTopology();
    const localA = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 2, z: 2 },
        { x: 2, z: 0 },
      ],
    }).value!;
    const distant = topo.createRegion({
      outerRing: [
        { x: 50, z: 50 },
        { x: 50, z: 53 },
        { x: 53, z: 53 },
        { x: 53, z: 50 },
      ],
    }).value!;

    const distantSnap = {
      outer: topo.getRegionOuterRingXZ(distant.id),
      edges: topo.getRegionOuterEdges(distant.id).map((e) => e.id),
    };

    const localB = topo.createRegion({
      outerRing: [
        { x: 2, z: 0 },
        { x: 2, z: 2 },
        { x: 4, z: 2 },
        { x: 4, z: 0 },
      ],
    }).value!;
    expect(topo.removeRegion(localA.id).ok).toBe(true);
    expect(topo.getRegion(localB.id)).toBeDefined();

    expect(topo.getRegionOuterRingXZ(distant.id)).toEqual(distantSnap.outer);
    expect(topo.getRegionOuterEdges(distant.id).map((e) => e.id)).toEqual(distantSnap.edges);
    expect(topo.validateTopology().valid).toBe(true);
  });
});

describe('Etapa 1 — Testes Adversariais, Fuzzing & Edge Cases Críticos', () => {
  it('Múltiplos vértices novos assentando sobre a MESMA aresta longa existente (prevenção de T-junction múltiplo)', () => {
    const topo = new HalfEdgeTopology();
    const longWall = topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 2 },
        { x: 10, z: 2 },
        { x: 10, z: 0 },
      ],
    }).value!;
    // Pequeno anexo encostado em [3..6] na aresta z=2 do bloco de [0..10]
    const middleTab = topo.createRegion({
      outerRing: [
        { x: 3, z: 2 },
        { x: 3, z: 4 },
        { x: 6, z: 4 },
        { x: 6, z: 2 },
      ],
    });
    expect(middleTab.ok).toBe(true);
    // A aresta z=2 de longWall [0..10] foi partida em [0..3], [3..6] e [6..10] -> 6 arestas no total
    expect(topo.getRegionOuterEdges(longWall.id)).toHaveLength(6);
    expect(topo.getSharedEdgesBetween(longWall.id, middleTab.value!.id)).toHaveLength(1);
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('Remoção do centro de um bloco 3×3 deixa 8 vizinhos válidos e limpa vértices órfãos', () => {
    const topo = buildBenchmarkGrid(9);
    // Grelha 3x3: região central é índice 4 (reg_00005)
    const center = topo.getAllRegions()[4];
    expect(topo.findEdgeNeighbors(center.id)).toHaveLength(4);
    expect(topo.findVertexOnlyNeighbors(center.id)).toHaveLength(4);

    const rem = topo.removeRegion(center.id);
    expect(rem.ok).toBe(true);
    expect(topo.regionCount).toBe(8);
    expect(topo.queryRegionAtPoint(3.75, 3.75, 0)).toBeNull();
    expect(topo.validateTopology().valid).toBe(true);
  });

  it('moveVertex não permite criar T-junction ao encostar vértice no interior da aresta vizinha', () => {
    const topo = new HalfEdgeTopology();
    topo.createRegion({
      outerRing: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 4, z: 4 },
        { x: 4, z: 0 },
      ],
    });
    const floating = topo.createRegion({
      outerRing: [
        { x: 5, z: 1 },
        { x: 5, z: 3 },
        { x: 7, z: 3 },
        { x: 7, z: 1 },
      ],
    }).value!;
    const vLeft = topo.getRegionOuterVertices(floating.id).find((v) => v.x === 5 && v.z === 1)!;
    // Tentar encostar diretamente em (4, 2) no meio da aresta direita do primeiro bloco
    const snapBefore = serializeTopology(topo);
    const res = topo.moveVertex(vLeft.id, { x: 4, z: 2 });
    expect(res.ok).toBe(false);
    expect(serializeTopology(topo)).toBe(snapBefore);
  });

  it('Fuzzing determinístico (80 operações mistas válidas e inválidas) mantém 100% das invariantes', () => {
    const topo = buildBenchmarkGrid(16);
    let state = 133742;
    const rand = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    };

    let accepted = 0;
    let rejected = 0;

    for (let step = 0; step < 80; step++) {
      const op = step % 4;
      if (op === 0) {
        // Tenta criar triângulo ou quad numa célula livre/sobreposta
        const gx = Math.floor(rand() * 7) * 2.5;
        const gz = Math.floor(rand() * 7) * 2.5;
        const r = topo.createRegion({
          outerRing: [
            { x: gx, z: gz },
            { x: gx, z: gz + 2.5 },
            { x: gx + 2.5, z: gz + 2.5 },
          ],
        });
        if (r.ok) accepted++;
        else rejected++;
      } else if (op === 1) {
        const edges = topo.getAllHalfEdges();
        if (edges.length > 0) {
          const e = edges[Math.floor(rand() * edges.length)];
          const r = topo.splitEdge(e.id);
          if (r.ok) accepted++;
          else rejected++;
        }
      } else if (op === 2) {
        const verts = topo.getAllVertices();
        if (verts.length > 0) {
          const v = verts[Math.floor(rand() * verts.length)];
          const dx = (rand() - 0.5) * 0.8;
          const dz = (rand() - 0.5) * 0.8;
          const r = topo.moveVertex(v.id, { x: v.x + dx, z: v.z + dz });
          if (r.ok) accepted++;
          else rejected++;
        }
      } else {
        const regs = topo.getAllRegions();
        if (regs.length > 6) {
          const target = regs[Math.floor(rand() * regs.length)];
          const r = topo.removeRegion(target.id);
          if (r.ok) accepted++;
          else rejected++;
        }
      }

      const report = topo.validateTopology();
      expect(report.valid, `Violação no passo ${step}: ${JSON.stringify(report.issues)}`).toBe(true);
    }

    expect(accepted).toBeGreaterThan(10);
    expect(rejected).toBeGreaterThan(0);
  });
});

describe('Etapa 1 — Benchmark Experimental (50 / 200 / 500 / 1000 regiões)', () => {
  it('Mede tempos reais de criação, consultas, mutações locais, validação e serialização', () => {
    const scales = [50, 200, 500, 1000] as const;
    const rows: Array<Record<string, number>> = [];

    for (const n of scales) {
      const tCreate0 = performance.now();
      const topo = buildBenchmarkGrid(n);
      const createMs = performance.now() - tCreate0;

      const tPoint0 = performance.now();
      const span = Math.ceil(Math.sqrt(n)) * 2.5;
      for (let i = 0; i < 500; i++) {
        topo.queryRegionAtPoint(((i * 1.73) % span) + 0.1, ((i * 2.41) % span) + 0.1, 0);
      }
      const pointQuery500Ms = performance.now() - tPoint0;

      const regs = topo.getAllRegions();
      const tNearby0 = performance.now();
      for (let i = 0; i < 100; i++) {
        topo.queryNearbyRegions(regs[(i * 7) % regs.length].id, 3.0);
      }
      const nearby100Ms = performance.now() - tNearby0;

      const tValidate0 = performance.now();
      const val = topo.validateTopology();
      const validateMs = performance.now() - tValidate0;
      expect(val.valid).toBe(true);

      const tSplit0 = performance.now();
      let splitsOk = 0;
      for (const e of topo.getAllHalfEdges()) {
        if (splitsOk >= 25) break;
        if (e.twinEdgeId && topo.splitEdge(e.id).ok) {
          splitsOk++;
        }
      }
      const split25Ms = performance.now() - tSplit0;

      const tMove0 = performance.now();
      let movesOk = 0;
      for (const v of topo.getAllVertices()) {
        if (movesOk >= 25) break;
        if (v.incidentEdgeIds.length <= 2) {
          if (topo.moveVertex(v.id, { x: v.x + 0.05, z: v.z + 0.05 }).ok) {
            movesOk++;
          }
        }
      }
      const move25Ms = performance.now() - tMove0;

      const tSer0 = performance.now();
      const json = serializeTopology(topo);
      const serMs = performance.now() - tSer0;

      const tDeser0 = performance.now();
      const restored = deserializeTopology(json);
      const deserMs = performance.now() - tDeser0;
      expect(restored.regionCount).toBe(n);

      rows.push({
        regions: n,
        vertices: topo.vertexCount,
        halfEdges: topo.halfEdgeCount,
        createMs: Number(createMs.toFixed(2)),
        pointQuery500Ms: Number(pointQuery500Ms.toFixed(2)),
        nearby100Ms: Number(nearby100Ms.toFixed(2)),
        split25Ms: Number(split25Ms.toFixed(2)),
        move25Ms: Number(move25Ms.toFixed(2)),
        validateMs: Number(validateMs.toFixed(2)),
        serializeMs: Number(serMs.toFixed(2)),
        deserializeMs: Number(deserMs.toFixed(2)),
      });
    }

    console.info('[STAGE1_BENCHMARK_JSON]', JSON.stringify(rows));
    expect(rows).toHaveLength(4);
  });
});
