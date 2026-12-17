# CP-0009 — Etapa 3: Geometria Adaptativa de Terreno sobre Regiões Irregulares

**Data:** 2026-12-16  
**Tipo:** Checkpoint técnico pós-implementação da Etapa 3  
**Responsável pela implementação:** Gemini  
**Revisor técnico adversarial pendente:** Arena  
**Dependências verificadas:** `CP-0007` (Etapa 1 — Half-Edge/DCEL), `CP-0008` (Etapa 2 — Separação Lógico/Visual/Colisão)

---

## 1. O que foi construído (CONFIRMADO por código e testes)

- `src/level-builder/adaptive-terrain/AdaptiveTerrainTypes.ts` — contratos para famílias de solo (`meadow_terrace`, `rocky_highland`, `dirt_mound`), modos de relevo (`flat_undulating`, `directional_slope`, `rounded_mound`), arestas/cantos contextuais e saídas da Etapa 3.
- `src/level-builder/adaptive-terrain/TerrainSurfaceField.ts` — presets de famílias, classificação Half-Edge contextual e função contínua `evaluateAdaptiveTerrainHeightXZ` com atenuação exata nas costuras partilhadas.
- `src/level-builder/adaptive-terrain/AdaptiveTerrainBuilder.ts` — gerador de `THREE.BufferGeometry` adaptativa sobre regiões irregulares (incluindo L-côncavos e polígonos com furos): subdivisão canónica simétrica, refinamento conforme vermelho-verde interior sem T-junctions, cantos convexos com chanfro opcional na coroa, beiral fechado com sofito, saia lateral estratificada em terra/rocha com talude validado e fonte única de verdade `sampleSurfaceAtXZ` integrada à separação da Etapa 2.
- `src/level-builder/index.ts` — re-exportação dos módulos da Etapa 3.
- `src/level-builder/tests/stage3-adaptive-terrain.test.ts` — 8 testes (`S3.1`–`S3.9`) cobrindo famílias, costura zero-fenda (< `1e-6 m`), declive contínuo, lomba arredondada, degrau + furo protegido, separação lógica/beiral, consistência analítica, junção tripla em Y, orientação direta de triângulos e benchmark em 120 regiões.

## 2. Verificação executada (OBSERVADO)

- `npm test` (`vitest run`): **14 ficheiros · 149/150 PASS · 1 FAIL** (`system3-hybrid-physics.test.ts:172`, falha baseline pré-existente intocada). Etapa 3: **8/8 PASS**; Etapa 2: **9/9 PASS**; Etapa 1: **25/25 PASS**.
- Benchmark `S3.8` (120 regiões irregulares contíguas em CPU Node): `215,5 ms` (`1,80 ms/região`), `8 707` vértices, `8 131` triângulos, 100% com `inspectGeometryIntegrity().ok === true`.
- Compilação (`vite build`) e typecheck (`tsc --noEmit`): executados nesta passagem.
- Preview WebGPU em navegador e ensaio em hardware alvo Intel UHD 620 permanecem **NÃO TESTADOS** neste container.

## 3. Registos em aberto para Revisão Arena e Etapa 4 (EM ABERTO)

1. Revisão técnica adversarial da Arena ao pipeline da Etapa 3 (`TerrainSurfaceField.ts` e `AdaptiveTerrainBuilder.ts`), incluindo junções entre famílias distintas e arestas curtas próximas de vértices partilhados.
2. **Etapa 4 (Composição e transições):** transições visuais e estruturais coerentes entre regiões de famílias/materiais distintos, larguras diferentes e variações de cota.
3. **Etapa 5+:** geração/atualização incremental local ligada a mutações na `HalfEdgeTopology` e validação em WebGPU no navegador / Intel UHD 620.
