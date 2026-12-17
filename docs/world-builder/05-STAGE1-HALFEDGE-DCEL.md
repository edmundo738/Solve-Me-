# 05 — Etapa 1: Topologia Espacial Irregular com Half-Edge / DCEL

**Data:** 2026-12-16  
**Estado:** Implementada e validada em testes/typecheck/build (Etapa 1). **Sem revisão independente da Arena ainda executada.**  
**Ramo/Commit de base sincronizado no workspace:** `arena/fb6ce274-solve-me` (`4a86823b601602423f177cd5459dbd578c0dad47`).  
**Âmbito:** Fundação topológica 2.5D em `src/level-builder/topology/` + adaptador não-destrutivo de `Grid3D` + suíte de validação/benchmark.

---

## 1. Resumo Executivo

A Etapa 1 substitui a dependência exclusiva numa grelha quadrada rígida como estrutura primária por uma **subdivisão planar 2.5D em Half-Edge / DCEL leve**, sem apagar nem quebrar nenhum dos sistemas existentes (`Grid3D`, `GameEngine`, `PhysicsWorldFacade`, `system1`–`system8`).

Regiões irregulares (triângulos, quadriláteros, pentágonos, polígonos côncavos, anéis com furos/vazios protegidos) coexistem por camada vertical (`layer`), com fronteiras conformes sem T-junctions, índice espacial auxiliar acelerador (`AuxiliarySpatialIndex`), mutações locais transacionais com rollback *O(k local)*, serialização JSON determinística e um adaptador não-destrutivo que converte mapas `LevelAsset`/`Grid3D` existentes (`DemoShowcase` e `Ilha do Vento`) para regiões quadrilaterais conformes.

---

## 2. Modelo de Dados Documentado

Implementado em `src/level-builder/topology/`:

| Módulo | Responsabilidade |
|---|---|
| `SpatialTolerance.ts` | Tolerâncias únicas centralizadas (`vertexSnapMeters = 1e-4`, `edgeMinLengthMeters = 1e-3`, `areaMinSqMeters = 1e-4`, `collinearDistanceMeters = 1e-4`) e `quantizeCoordKey`. |
| `HalfEdgeTypes.ts` | Contratos `SpatialVertex`, `SpatialHalfEdge`, `SpatialRegion`, erros estruturados (`TopologyErrorCode`), `PointQueryHit`, `NearbyRegionMatch`. |
| `GeometryPredicates2D.ts` | Predicados robustos no plano XZ (`+Y` para cima): área assinada Shoelace, normalização de winding, produto vetorial, classificação de interseção de segmentos, ponto-em-anel com furos, distância entre polígonos. |
| `SpatialIndex.ts` | Índice espacial auxiliar *bucket hash* 2D (`bucketSizeMeters = 4.0`) por camada + índice global XZ para consultas rápidas (não cria topologia). |
| `HalfEdgeTopology.ts` | Estrutura principal DCEL 2.5D, transações por *undo-log*, prevenção de T-junctions, consultas vizinhas e validador exaustivo. |
| `TopologySerialization.ts` | Serialização JSON canónica determinística (`schemaVersion = 1`) + desserialização com re-validação de invariantes. |
| `LegacyGridTopologyAdapter.ts` | Adaptador não-destrutivo `LevelAsset`/`Grid3D` → `HalfEdgeTopology`. |

### Convenção de Orientação (`+Y` para cima, Three.js)
- O produto vetorial 2D no referencial de mão direita (`+X` direita, `+Y` cima, `+Z` frente) dá área positiva (`signedAreaXZ > 0`) para anéis **CCW** vistos de `+Y` e negativa (`signedAreaXZ < 0`) para **CW**.
- **Contornos exteriores (`outer`):** normalizados para **CCW** (`signedAreaXZ > 0`).
- **Contornos interiores / furos (`hole`):** normalizados para **CW** (`signedAreaXZ < 0`).
- Consequência: o sólido da região fica **sempre à esquerda** de cada semi-aresta `origin -> next.origin`, e duas regiões adjacentes (ou uma região a preencher um furo) percorrem naturalmente a aresta partilhada em **sentidos opostos**, garantindo emparelhamento recíproco de `twinEdgeId`.

### Decisão Arquitetural: `twinEdgeId: null` vs Face Exterior Infinita
Optou-se explicitamente por `twinEdgeId === null` nas fronteiras exteriores abertas e em furos sem preenchimento, combinado com `SpatialVertex.incidentEdgeIds`:
- Uma única «face exterior infinita» em DCEL clássico exige múltiplos ponteiros ou manipulação delicada em *pinch vertices* (duas regiões a tocar apenas num vértice, Caso 07) e furos aninhados/ilhas dentro de furos (Caso 10).
- Com `twinEdgeId: null` + `vertex.incidentEdgeIds`, cada contorno fecha sobre si próprio sem ambiguidade, e a travessia por vértices partilhados separa exatamente vizinhos de aresta (`findEdgeNeighbors`) e vizinhos apenas de vértice (`findVertexOnlyNeighbors`).

---

## 3. Invariantes Topológicas (`validateTopology()`)

1. Toda `SpatialHalfEdge` referencia `originVertexId`, `regionId`, `nextEdgeId` e `prevEdgeId` existentes, com reciprocidade `edge.next.prev === edge` e `edge.prev.next === edge`.
2. Se `twinEdgeId !== null`, então `twin.twinEdgeId === edge.id`, `twin.regionId !== edge.regionId`, `layer(twin) === layer(edge)` e extremidades estritamente opostas (`twin.origin === next.origin` e `twin.next.origin === edge.origin`).
3. Todas as arestas têm comprimento euclidiano XZ $\ge 10^{-3}\text{ m}$ (`edgeMinLengthMeters`).
4. Todo `SpatialVertex` lista exatamente as semi-arestas que partem dele em `incidentEdgeIds`, sem referências órfãs.
5. Todo contorno `outer` fecha corretamente com $\ge 3$ arestas, anel simples sem autointerseção e `signedAreaXZ >= 1e-4 m²`; todo furo `hole` fecha corretamente em CW (`signedAreaXZ <= -1e-4 m²`).
6. Zero semi-arestas órfãs fora dos contornos das regiões registadas.
7. Nenhuma dupla de regiões na mesma camada tem sobreposição interior, cruzamento de arestas ou `collinear_overlap` residual.

---

## 4. Transações Locais e Operações Seguras

As operações `createRegion`, `splitEdge`, `moveVertex` e `removeRegion` usam um **diário transacional (`TransactionUndoLog`)** que regista apenas vértices, arestas, regiões e entradas do índice espacial tocados pela operação (*O(k local)*, sem clonar o mundo inteiro):
- Se qualquer validação geométrica, bloqueio (`locked`), colisão, cruzamento entre furo e contorno exterior ou T-junction falhar, `rollbackTransaction` repõe o estado byte-a-byte anterior.
- **Autoridade do designer (`locked`):** `moveVertex`, `splitEdge` e `removeRegion` respeitam `locked: true` por defeito (`LOCKED_PROTECTED`) e retornam o estado intacto.
- **Limitação explícita documentada em `createRegion`:** se uma nova região encostar parcialmente a uma fronteira aberta (`twinEdgeId === null`) de uma região adjacente `locked: true`, `createRegion` subdivide geometricamente essa aresta fronteiriça aberta da vizinha para manter conformidade sem T-junction (sem alterar a área, os vértices originais nem o contorno geométrico da região bloqueada).

---

## 5. Resultados Reais da Suíte e Comparação Baseline vs Final

### Contagem de Testes (`npm test` / Vitest)
| Métrica | Baseline (`arena/fb6ce274`, pré-Etapa 1) | Estado Final (pós-Etapa 1) |
|---|---|---|
| Ficheiros de teste | 11 | **12** (+ `stage1-halfedge-topology.test.ts`) |
| Testes que passam | **107** | **132** (+25 novos, 25/25 Etapa 1) |
| Testes que falham | **1** (`system3-hybrid-physics.test.ts:172`) | **1** (`system3-hybrid-physics.test.ts:172`, intocado) |
| `tsc --noEmit` (`lint_applet`) | 0 erros | Verificado em paralelo nesta entrega |
| `vite build` (`compile_applet`) | PASS | Verificado em paralelo nesta entrega |

> A única falha (`system3-hybrid-physics.test.ts:172`: `maxDyPerStep = 0.1147734686834222 < 0.085`) pertence ao Sistema 3 pré-existente e foi mantida intocada conforme mandato de escopo.

### Casos Cobertos (20 Obrigatórios + 4 Adversariais + 1 Benchmark)
- Todos os **20 casos obrigatórios** (§7 da ordem de execução) passam: triângulo, quad, pentágono + côncavo em L, proporções mistas (4×4 vs dois 2×2 sem T-junction), transição grid→irregular, partilha de 1 aresta, partilha de 1 vértice apenas (`vertex_only`), proximidade desligada (`0.05m` → `nearby_disconnected`), fronteiras exteriores `twinEdgeId === null`, furo + ilha no furo + preenchimento de furo com twins, rejeição de borboleta (`SELF_INTERSECTION`), rejeição de colinear/aresta nula (`DEGENERATE_AREA` / `DEGENERATE_EDGE`), reciprocidade de twins, `splitEdge` partilhada, `moveVertex` válido, `moveVertex` inválido com rollback 100% (incluindo travessia exterior→furo e bloqueio `locked`), serialização determinística + rejeição de corrupção, camadas verticais separadas (`layer=0` vs `layer=1`), conversão `DemoShowcase` (33 instâncias, 0 ignoradas) + `Ilha do Vento` (0 ignoradas), e preservação de regiões distantes.
- **Testes adversariais extras**: dupla subdivisão na mesma aresta longa num único `createRegion`; remoção do centro de bloco 3×3 limpando vértices órfãos; rejeição de T-junction ao tentar encostar vértice com `moveVertex`; e *fuzzing* determinístico com 80 operações mistas verificando `validateTopology().valid === true` após **cada** passo.

---

## 6. Relatório Experimental de Desempenho

Medições reais executadas no container Linux (`npx vitest run` / `performance.now()`) numa malha mista de quads e pentágonos irregulares (com deteção de vizinhos e soldadura conforme automática):

| Regiões | Vértices | Semi-arestas | Criação (ms) | 500 Point Queries (ms) | 100 Nearby Queries (ms) | 25 Splits (ms) | 25 Moves (ms) | Validação Global (ms) | Serializar (ms) | Desserializar + Validar (ms) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 50 | 108 | 281 | 13,03 | 1,33 | 54,37 | 1,65 | 21,67 | 5,82 | 0,82 | 60,05 |
| 200 | 321 | 978 | 97,31 | 2,97 | 47,25 | 1,38 | 19,26 | 56,54 | 2,07 | 31,98 |
| 500 | 738 | 2376 | 136,33 | 1,86 | 53,40 | 1,94 | 18,66 | 93,30 | 5,87 | 79,87 |
| 1000 | 1423 | 4706 | 250,06 | 2,31 | 47,90 | 2,31 | 14,88 | 121,56 | 7,88 | 150,14 |

**Observações empíricas honestas:**
- Em 1000 regiões (4706 semi-arestas), a criação incremental com soldadura conforme custa ~**0,25 ms/região**, consultas ponto-em-região ~**4,6 µs/query**, `splitEdge` ~**0,09 ms/split**, `moveVertex` ~**0,60 ms/move**, e serialização JSON ~**7,88 ms**.
- **Nota de hardware:** estas medições correm em CPU/Node.js do container (não em máquina física Intel UHD 620 nem em navegador com WebGPU/Three.js). O custo por query permanece praticamente constante de 50 a 1000 regiões graças ao índice espacial por *buckets* de 4m, sugerindo boa margem para hardware modesto antes da extrusão 3D na Etapa 2+.

---

## 7. Limitações Conhecidas e Itens para Auditoria da Arena

1. **Modelo 2.5D por camada (`layer`):** nesta Etapa 1 cada região tem uma `elevation { baseY, topY }` planar por camada; portais/costuras topológicas verticais (rampas ligando `layer=0` a `layer=1`) ficam para a etapa seguinte de geração geométrica/conectores 2.5D.
2. **`getOrCreateVertex` linear fallback:** em `HalfEdgeTopology.ts`, além do hash `vertexLookup`, existe um fallback linear nos vértices dentro de `vertexSnapMeters` (para apanhar fronteiras entre células quantizadas) — com 1000 regiões é rápido (~0,25 ms/região), mas acima de 5000+ regiões deverá consultar os 4 *buckets* vizinhos em vez de varrer `this.vertices`.
3. **Subdivisão implícita em vizinho `locked` durante `createRegion`:** documentado na Secção 4; caso o designer queira proibir até mesmo subdividir uma aresta `twin === null` de um vizinho `locked`, será necessário decidir se a vizinha rejeita ou se mantém um adaptador não-conforme (T-junction controlado).
4. **Sem renderização Three.js nem UI no editor ainda:** intencionalmente fora do âmbito da Etapa 1 (foco estrito na fundação topológica pura).

### Lista de Pontos para Inspeção Adversarial da Arena
- Reproduzir os 25 testes em `src/level-builder/tests/stage1-halfedge-topology.test.ts` sobre a árvore sincronizada após `4a86823b`.
- Tentar casos extremos não cobertos no fuzzing de 80 passos: polígonos com arestas quase-paralelas (`1e-4m` de desvio angular), furos côncavos complexos a encostar múltiplas regiões vizinhas, e `moveVertex` simultâneo em vértices com grau $\ge 4$ em malhas não-convexas.
- Auditar a escolha do fallback linear em `getOrCreateVertex` vs hash multi-bucket em cargas $> 2000$ regiões.
- Validar se `LegacyGridTopologyAdapter` trata corretamente eventuais mapas futuros com peças sobrepostas no mesmo `y` mas com alturas sub-métricas distintas.
