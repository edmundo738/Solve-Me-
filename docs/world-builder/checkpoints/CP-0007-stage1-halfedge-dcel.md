# CP-0007 — Etapa 1: Fundação Topológica Espacial Irregular (Half-Edge / DCEL)

**Data:** 2026-12-16  
**Tipo:** Checkpoint técnico pós-implementação da Etapa 1  
**Responsável pela implementação:** Gemini  
**Revisor técnico adversarial pendente:** Arena (não executado neste ambiente)  
**Base verificada no repositório:** `arena/fb6ce274-solve-me` (`4a86823b601602423f177cd5459dbd578c0dad47`), workspace sem `.git`.

---

## 1. O que foi construído (CONFIRMADO por código e testes)

- `src/level-builder/topology/SpatialTolerance.ts` — tolerâncias numéricas únicas (`1e-4 m` snap/colinear, `1e-3 m` aresta mínima, `1e-4 m²` área mínima).
- `src/level-builder/topology/HalfEdgeTypes.ts` — tipos `SpatialVertex`, `SpatialHalfEdge`, `SpatialRegion`, códigos de erro estruturados e contratos de consulta.
- `src/level-builder/topology/GeometryPredicates2D.ts` — predicados geométricos no referencial XZ (`+Y` para cima: `outer` CCW > 0, `hole` CW < 0).
- `src/level-builder/topology/SpatialIndex.ts` — índice espacial auxiliar 2D por *buckets* de `4.0 m` (separado da topologia).
- `src/level-builder/topology/HalfEdgeTopology.ts` — subdivisão DCEL 2.5D por camada, `twinEdgeId === null` explícito em bordas/furos, prevenção de T-junctions, transações *O(k local)* com rollback e validador `validateTopology()`.
- `src/level-builder/topology/TopologySerialization.ts` — JSON canónico determinístico v1 com re-validação na desserialização.
- `src/level-builder/topology/LegacyGridTopologyAdapter.ts` — adaptador não-destrutivo de `LevelAsset`/`Grid3D` para regiões quadrilaterais conformes.
- `src/level-builder/tests/stage1-halfedge-topology.test.ts` — 25 testes (20 casos obrigatórios + 4 testes adversariais/fuzzing + 1 benchmark 50..1000 regiões).

## 2. Verificação executada (OBSERVADO)

- `npx vitest run`: **12 ficheiros · 132/133 PASS · 1 FAIL** (apenas a falha baseline pré-existente `system3-hybrid-physics.test.ts:172`, intocada). Etapa 1: **25/25 PASS**.
- `LegacyGridTopologyAdapter`: converte integralmente `DemoShowcase` (0 ignoradas) e `Ilha do Vento` (0 ignoradas) com `validateTopology().valid === true`.
- Benchmark em Node CPU (1000 regiões / 4706 semi-arestas): criação `250,06 ms`, 500 point queries `2,31 ms`, 25 splits `2,31 ms`, 25 moves `14,88 ms`, serialização `7,88 ms`. (Hardware alvo Intel UHD 620 ainda **NÃO TESTADO** nesta etapa.)

## 3. Registos pendentes para a Etapa 2 / Revisão Arena (EM ABERTO)

1. Revisão adversarial independente da Arena ao código e testes de `src/level-builder/topology/`.
2. Otimização de `getOrCreateVertex` para consulta nos 4 *buckets* vizinhos caso o alvo venha a exceder ~2000–5000 regiões simultâneas.
3. Decisão explícita sobre subdivisão automática de arestas `twin === null` de regiões vizinhas `locked: true` durante `createRegion`.
4. Portais/costuras topológicas verticais entre camadas + extrusão/malhas 3D contínuas (Etapa 2).
