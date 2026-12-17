# 07 — Etapa 3: Geometria Adaptativa de Terreno em Regiões Irregulares

**Data:** 2026-12-16  
**Estado:** Implementada e validada em testes/typecheck/build (Etapa 3). **Sem revisão independente da Arena, sem preview WebGPU em navegador e sem ensaio em GPU física Intel UHD 620 neste container.**  
**Depende de:** Etapa 1 (`src/level-builder/topology/`, `CP-0007`) e Etapa 2 (`src/level-builder/separation/`, `CP-0008`).  
**Âmbito:** `src/level-builder/adaptive-terrain/` + `src/level-builder/tests/stage3-adaptive-terrain.test.ts`.

---

## 1. Objetivo e Problema Resolvido

Na Etapa 2 o topo das regiões irregulares ainda era estritamente planar (`topY` constante). Conforme definido em `SUPER-PROMPT-IRREGULAR-ADAPTIVE-GRID.md` (§2.5 e §9 — Etapa 3), esta etapa estende uma família completa de terreno e solo para se adaptar a regiões poligonais irregulares (triângulos, pentágonos, polígonos em L côncavos e praças com furos protegidos), garantindo:

1. **Contorno e costura hermética (zero fenda):** arestas partilhadas ao mesmo nível (`shared_same_level`) subdividem-se de forma canónica simétrica e travam a altura no plano base/declive para unir regiões vizinhas sem fendas nem paredes duplas internas.
2. **Relevos adaptativos sobre topologia irregular:** suporte nativo a três modos contínuos (`flat_undulating`, `directional_slope`, `rounded_mound`) aplicados através de uma fonte única de verdade partilhada entre geração de malha e amostragem física/gameplay.
3. **Cantos e perfis laterais coerentes:** classificação contextual de arestas e cantos, chanfro opcional em cantos exteriores convexos abertos, coroa de beiral fechada com sofito inferior e saia lateral estratificada em dois níveis (terra superior -> rocha inferior com talude até `baseY`), preservando furos internos protegidos e a separação lógico/visual/colisão da Etapa 2.

---

## 2. Módulos Criados em `src/level-builder/adaptive-terrain/`

| Ficheiro | Responsabilidade |
|---|---|
| `AdaptiveTerrainTypes.ts` | Contratos de família (`meadow_terrace`, `rocky_highland`, `dirt_mound`), modos de relevo (`flat_undulating`, `directional_slope`, `rounded_mound`), classificação contextual de arestas/cantos, amostra `AdaptiveSurfaceSample`, `BoundarySeamSample` e resultado `AdaptiveTerrainBuildResult`. |
| `TerrainSurfaceField.ts` | Presets das 3 subfamílias de solo adaptativo (`createAdaptiveGroundFamilyPreset`), classificação Half-Edge de fronteiras/cantos (`buildAdaptiveSurfaceContext`), avaliação contínua de altura (`evaluateAdaptiveTerrainHeightXZ`) com isolamento de costuras (`seamEnvelope`), e cálculo de normal analítica por diferenças finitas (`sampleAdaptiveTerrainSurface`). |
| `AdaptiveTerrainBuilder.ts` | Construtor geométrico principal (`buildAdaptiveTerrain`): subdivisão simétrica canónica das bordas, triangulação com furos (`THREE.ShapeUtils.triangulateShape`), refinamento conforme 2D vermelho-verde apenas no interior (zero T-junctions nas costuras), coroa visual de beiral com chanfro convexo, saia lateral em duas camadas com talude seguro (`validateSimpleRingXZ`), tampa inferior `-Y`, normais suaves separadas por estrato, integração com `evaluateSeparatedComponent` da Etapa 2 e `inspectGeometryIntegrity`. |

---

## 3. Regras Geométricas e Físicas Verificadas

- **Subdivisão canónica de fronteira (`subdivideEdgeCanonical`):** ordena os extremos lexicograficamente em XZ antes de subdividir, assegurando que `A -> B` e `B -> A` produzem exatamente os mesmos vértices de costura em regiões adjacentes.
- **Refinamento conforme interior (`refineInteriorConformalTriangles`):** aplica divisão vermelho-verde (1, 2 ou 3 arestas) mantendo sempre orientação CCW (`+Y` cima) e bloqueando as arestas de fronteira para evitar T-junctions com vizinhos.
- **Classificação contextual de arestas e cantos:**
  - `shared_same_level`: `|ΔtopY| <= seamElevationToleranceMeters`; altura presa ao plano/declive, beiral `0 m`, sem parede lateral interna (`shared_boundary_fusion`).
  - `shared_step_riser`: vizinho em cota distinta; gera parede de degrau e eventual micro-beiral seguro quando a região está acima do vizinho (`ΔtopY > 0.12 m`).
  - `open_exterior`: borda livre exterior; recebe chanfro suave, beiral de coroa (`overhangLip`) com sofito e talude lateral estratificado.
  - `protected_hole_rim`: remate nítido em furos internos mantendo o vazio central livre e não-caminhável.
  - Cantos classificados em `shared_seam_vertex` (travado em `(x, z)`), `convex_outer_corner` (chanfrável por `outerCornerBevelMeters`), `concave_outer_corner` e `hole_rim_corner`.
- **Fonte única de verdade (`sampleSurfaceAtXZ`):** vértices superiores da malha e consultas de superfície física avaliam exatamente `evaluateAdaptiveTerrainHeightXZ`, enquanto `insideLogical` respeita os limites caminháveis da Etapa 2 (impedindo falsa caminhabilidade sobre o beiral visual).

---

## 4. Verificação Automatizada e Benchmark CPU

### Suíte Completa (`npm test`)
- **Total:** **14 ficheiros · 149/150 PASS · 1 FAIL**
  - `stage3-adaptive-terrain.test.ts`: **8/8 PASS** (`S3.1`–`S3.9`: triângulo/pentágono/L-côncavo, costura hermética zero-fenda com ondulação interior, declive direcional contínuo entre vizinhos, lomba `rounded_mound`, degrau `shared_step_riser` + furo protegido, separação beiral/colisão + consistência malha/fonte analítica, junção tripla em Y + orientação direta de normais de topo/saia/base e benchmark em lote).
  - `stage2-spatial-separation.test.ts`: **9/9 PASS**.
  - `stage1-halfedge-topology.test.ts`: **25/25 PASS**.
  - Testes legados: **107/107 PASS**, preservando intocada exclusivamente a falha baseline pré-existente de `system3-hybrid-physics.test.ts:172` (`0.1147734686834222 < 0.085`).

### Medição CPU em Container Node (120 Regiões Irregulares — `S3.8`)
- **Construção completa + separação Etapa 2 + validação geométrica de 120 regiões:** `215,5 ms` (`1,80 ms/região`).
- **Malha gerada:** `8 707` vértices e `8 131` triângulos totais (~`67,8` triângulos/região, todos com `inspectGeometryIntegrity().ok === true`).
- **Limitação explícita:** executado em Node CPU sobre `THREE.BufferGeometry`; ainda **não** testado em renderização WebGPU no navegador nem em GPU física Intel UHD 620.

---

## 5. Registos em Aberto e Próxima Etapa

1. **Revisão adversarial pendente da Arena** sobre `src/level-builder/adaptive-terrain/` (em particular casos de polígonos com entalhes agudos e junções de cantos partilhados com chanfros assimétricos).
2. **Etapa 4 — Composição e transições:** junções adaptativas entre famílias/materiais diferentes (ex.: prado junto a rocha ou caminho de terra), adaptação entre regiões de larguras distintas e transições verticais de degrau.
3. **Verificação visual WebGPU em browser e Intel UHD 620** após estabilizar composição/transições e ciclo de edição incremental.
