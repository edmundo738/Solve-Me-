# 10 — Etapa 5: Probabilidade Co-Autoral, Ordem Causal em 4 Fases e Reconstrução Incremental

**Data:** 2026-12-17  
**Estado:** Implementada e verificada em testes/typecheck/build (Etapa 5). **Sem revisão independente da Arena, sem preview WebGPU em navegador e sem ensaio em hardware Intel UHD 620 neste container.**  
**Depende de:** `09-PROBABILITY-ENTROPY-COAUTHOR-STUDY.md` + Etapas 1–4 (`topology/`, `separation/`, `adaptive-terrain/`, `composition/`).  
**Âmbito:** `src/level-builder/coauthor/` + `src/level-builder/tests/stage5-coauthor-entropy.test.ts`.

---

## 1. O que Foi Implementado

Materializa diretamente os quatro pilares definidos no estudo `09-PROBABILITY-ENTROPY-COAUTHOR-STUDY.md`:

| Módulo | Responsabilidade |
|---|---|
| `CoAuthorTypes.ts` | Contratos para temperatura local controlada pelo autor, scores Softmax, entropia de Shannon, *Ghost Preview Diff* reversível, crescimento biológico com maturidade e sessão incremental. |
| `ProbabilisticCoAuthorSolver.ts` | Distância em saltos às âncoras do autor (`computeAuthorHopDistances`), campo de temperatura `T(r)` (`authorNearTemperature` $\to$ `frontierTemperature`), regras rígidas de Nível 1 (`hardAllowed`), penalidade Markov anti-repetição, amostragem Softmax determinística (`frac(posição)`), e `proposeReversibleLocalAdaptation` (ordem Sudoku por menor entropia de Shannon dentro da vizinhança acordada + `apply()`/`reject()`). |
| `BiologicalScatterAndPhases.ts` | Pipeline causal em 4 fases (`executeCausal4PhaseWorldBuild`: Fundação/Eixos $\to$ Infraestrutura/Pilares $\to$ Invólucro/Transições $\to$ Cobertura Biológica) e crescimento com inibição lateral *Blue Noise* (`generateBiologicalSurfaceDetails`) sobre solo lógico suave (`normal.y >= 0,87`), omitindo água/estradas/pontes. |
| `IncrementalWorldUpdater.ts` | `IncrementalWorldSession`: cache de malhas e assinaturas por região; reconstrói seletivamente apenas a vizinhança suja após edição local ou expansão na fronteira, preservando por identidade de referência as geometrias das regiões calmas. |

---

## 2. Verificação Automatizada

- **Suíte Completa (`npm test`):** **16 ficheiros · 160/161 PASS · 1 FAIL**
  - `stage5-coauthor-entropy.test.ts`: **4/4 PASS** (`S5.1`–`S5.5`).
  - `stage4-composition-transitions.test.ts`: **7/7 PASS**.
  - `stage3-adaptive-terrain.test.ts`: **8/8 PASS**.
  - `stage2-spatial-separation.test.ts`: **9/9 PASS**.
  - `stage1-halfedge-topology.test.ts`: **25/25 PASS**.
  - Testes legados: **107/107 PASS** (mantendo intocada exclusivamente a falha baseline pré-existente de `system3-hybrid-physics.test.ts:172`).
- **Compilação & Typecheck:** `vite build` **PASS** · `tsc --noEmit` **PASS**.
- **Limitação explícita:** testado em CPU Node sobre `THREE.BufferGeometry`; falta integração interativa no UI 3D do editor, revisão da Arena e ensaio WebGPU em navegador / GPU Intel UHD 620.
