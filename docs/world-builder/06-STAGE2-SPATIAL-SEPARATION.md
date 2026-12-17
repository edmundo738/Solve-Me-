# 06 — Etapa 2: Separação Lógico / Visual / Colisão & Beiral Controlado

**Data:** 2026-12-16  
**Estado:** Implementada e validada em testes/typecheck/build (Etapa 2). **Sem revisão independente da Arena nem preview WebGPU em navegador executados neste container.**  
**Depende de:** Etapa 1 (`src/level-builder/topology/`, `CP-0007`).  
**Âmbito:** `src/level-builder/separation/` + `src/level-builder/tests/stage2-spatial-separation.test.ts`.

---

## 1. Problema Resolvido

Na arquitetura anterior de tiles fixos, limites lógicos, malha visível e colisão eram implicitamente derivados do mesmo bloco `Grid3D`. Conforme definido em `SUPER-PROMPT-IRREGULAR-ADAPTIVE-GRID.md` (§2.2–§2.4 e Etapa 2 §9), esta etapa separa explicitamente:

1. **Região lógica e propriedade (`LogicalRegionRepresentation`):** polígono irregular (`HalfEdgeTopology`), `locked`, `protectedVoid`, fronteiras partilhadas (`twinEdgeId !== null`).
2. **Envolvente visual e beiral controlado (`VisualGeometryRepresentation`):** polígonos expandidos por aresta (`offsetPolygonRingVariableXZ`), mantendo `0 m` nas arestas partilhadas para fusão sem parede dupla (`shared_boundary_fusion`) e projetando abas/beirais (`+0.28 m` a `+0.45 m`) apenas nas fronteiras permitidas.
3. **Colisão e superfície caminhável (`GameplayCollisionRepresentation`):** polígono caminhável independente (`logical_core_only` ou `safety_inset`), com `evaluateWalkableAtXZ(x, z)` devolvendo `null` sobre o beiral visual decorativo sobre o vazio.

---

## 2. Módulos Criados em `src/level-builder/separation/`

| Ficheiro | Responsabilidade |
|---|---|
| `SpatialSeparationTypes.ts` | Contratos separados (`LogicalRegionRepresentation`, `VisualGeometryRepresentation`, `GameplayCollisionRepresentation`), presets e taxonomia de 9 classificações de sobreposição. |
| `PolygonOffset2D.ts` | *Offset* variável por aresta em polígonos irregulares XZ (`+Y` cima, normal exterior `(-dz/len, dx/len)`), com *miter clamp*/chanfro em cantos agudos e prevenção de autointerseção. |
| `OverhangAssetAdapter.ts` | Presets iniciais (`terrace_overhang_grass`, `cliff_canopy_ledge`), recorte seguro diante de vãos/vazios, deteção de z-fighting coplanar (`< 0.005 m`), separação da colisão e diagnósticos detalhados. |
| `SeparatedMeshBuilder.ts` | Construção de `THREE.BufferGeometry` multicamada estanque (corpo lógico + coroa visual com beiral, triangulação com furos via `THREE.ShapeUtils.triangulateShape`, verificação explícita de normais `+Y` no topo e `-Y` na base) + `buildSeparationDebugOverlayGroup` (camadas de inspeção `logical_outline`, `visual_overhang_outline`, `walkable_collision_outline`). |

---

## 3. Taxonomia de Políticas de Sobreposição Verificadas

Substitui qualquer booleano global único por políticas explícitas testáveis:

- **`permitted_visual_overhang`**: geometria visual estende-se além da fronteira lógica sobre espaço aberto válido sem criar conexão topológica falsa nem alargar `HalfEdgeTopology`.
- **`shared_boundary_fusion`**: duas regiões ligadas por aresta partilhada recebem `0 m` de beiral interno e omitem paredes internas coplanares na malha, preservando `regionId` e colisões separadas.
- **`intentional_visual_overlap`**: duas peças distintas podem sobrepor-se visualmente quando possuem separação vertical suficiente (`>= zFightMinSeparationMeters`) e identidades lógicas separadas.
- **`forbidden_z_fighting_coplanar`**: rejeita sobreposições visuais não fundidas cuja diferença vertical em `topY` seja `< 0.005 m`.
- **`forbidden_protected_void_intrusion` & `forbidden_gap_bridge`**: impede que beirais atravessem vãos intencionais (`gapSafetyClearanceMeters`), fechem furos internos ou invadam `protectedVoid` (recortando quando `clipToSafeClearance: true` ou rejeitando quando `false`).
- **`forbidden_neighbor_claim`**: bloqueia invasão de geometria protegida (`locked`) ou do interior lógico de vizinhos.
- **`forbidden_collision_overhang_mismatch`**: impede que a colisão de gameplay copie automaticamente o beiral visual sem suporte estrutural.

---

## 4. Verificação Automatizada e Benchmark CPU

### Suíte Completa (`npm test`)
- **Total:** **13 ficheiros · 141/142 PASS · 1 FAIL**
  - `stage2-spatial-separation.test.ts`: **9/9 PASS** (`S2.1`–`S2.9`).
  - `stage1-halfedge-topology.test.ts`: **25/25 PASS**.
  - Testes legados: **107/107 PASS**, preservando exclusivamente a falha baseline pré-existente de `system3-hybrid-physics.test.ts:172` (`0.1147734686834222 < 0.085`).

### Medição CPU em Container Node (200 Regiões Irregulares — `S2.9`)
- **Avaliação de separação + políticas:** `189,70 ms` (~`0,95 ms/região`).
- **Geração de 200 malhas 3D separadas (`5544` triângulos totais, todas com `inspectGeometryIntegrity().ok === true`):** `33,95 ms` (~`0,17 ms/malha`).
- **Limitação explícita:** testado em Node CPU / Three.js `BufferGeometry`; ainda **não** validado visualmente em navegador WebGPU nem em GPU física Intel UHD 620.

---

## 5. Limitações Conhecidas e Próxima Etapa

1. **Beirais ainda planares por camada (`topY` constante por região):** nesta Etapa 2 o topo é planar; superfícies inclinadas/orgânicas adaptativas entram na **Etapa 3 (Geometria adaptativa de terreno por família)**.
2. **Sem câmara interativa no Editor 3D ainda:** os *overlays* (`buildSeparationDebugOverlayGroup`) geram objetos Three.js prontos e validados em teste, mas a integração na UI visual do editor virá após consolidar terreno adaptativo e reações incrementais.
3. **Inspeção pendente da Arena:** auditar casos extremos de *miter* em furos altamente côncavos com ilhas internas e validar políticas de fusão quando duas regiões vizinhas têm alturas distintas (`topY_A !== topY_B`, preparação direta da Etapa 3/4).
