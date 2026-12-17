# 08 — Etapa 4: Composição, Transições Inteligentes, Camadas, Eixos Naturais e Entropia Local

**Data:** 2026-12-16  
**Estado:** Implementada e verificada em testes/typecheck/build (Etapa 4). **Sem revisão independente da Arena, sem preview WebGPU em navegador e sem ensaio em hardware Intel UHD 620 neste container.**  
**Depende de:** Etapa 1 (`topology/`), Etapa 2 (`separation/`), Etapa 3 (`adaptive-terrain/`).  
**Âmbito:** `src/level-builder/composition/` + `src/level-builder/tests/stage4-composition-transitions.test.ts`.

---

## 1. Problema Resolvido

Superando o problema de peças encostadas com "cortes de Frankenstein", a Etapa 4 implementa um sistema unificado de composição e transições adaptativas capaz de:

1. **Grelha adaptativa centro-regular -> periferia-orgânica (`AdaptivePatchGridGenerator`):** células centrais mantêm-se próximas de quadrados regulares enquanto as células periféricas tornam-se progressivamente irregulares, relaxadas e variadas (incluindo polígonos de 3/5 lados), com expansão incremental direta a partir de qualquer borda exterior (`expandGridFromBoundaryEdge`).
2. **Camadas geológicas e ilhas flutuantes escavadas (`LayeredIslandMeshBuilder`):** blocos em estratos verticais coerentes (`surface_turf -> upper_dirt -> sub_rock -> deep_bedrock`), gerando quer uma malha unificada com ponta inferior rochosa cónica/facetada (`tapered_wedge` / `faceted_excavated`) quer **camadas independentemente separáveis** fechadas e validadas (`separableLayers`).
3. **Eixos naturais de fluxo e fronteiras (`NaturalFlowAxes`):** meandros de rio, estradas, costas e cristas montanhosas com orientação tangencial explícita (`de onde vem -> para onde vai`), lado esquerdo/direito, escavação suave do leito e sugestão de bioma marginal (`water -> sand -> dirt`).
4. **Transições suaves e pilares estruturais automáticos (`TransitionAndSupportBuilder`):**
   - `material_blend_seam` & `river_shore_bank`: faixas contínuas em gradiente suave entre regiões vizinhas com biomas e larguras diferentes, evitando z-fighting (`+0,006 m` a `+0,012 m`).
   - `step_apron_ramp` & `step_cliff_terracing`: rampas adaptativas que descem suavemente em degraus moderados (adaptando larguras distintas entre regiões) ou cornijas rochosas em degraus íngremes/margem aquática.
   - `structural_pillar`: pilares octogonais com sapata e capitel gerados automaticamente sob estradas/tabuleiros elevados quando existe solo válido ao alcance abaixo, omitindo sempre pilares sobre `protectedVoid` ou abismos fora de alcance.
5. **Sistema de Entropia Local + WFC + Faces Inteligentes (`LocalEntropyWfcDirector`):**
   - Modelo de perturbação localizada ("cão nervoso"): edições acordam entropia apenas na vizinhança topológica afetada (`maxRadiusHops`), propagando compatibilidade WFC entre vizinhos, eixos naturais e desempate determinístico `frac(posição)` estilo Townscaper, mantendo intactas regiões calmas distantes e regiões `locked`.
   - `suggestFaceAction`: identifica a face/borda tocada e sugere a ação construtiva coerente (`bridge_to_neighbor`, `smooth_step_ramp`, `carve_floating_drop`, `expand_irregular_patch`).

---

## 2. Verificação Automatizada e Métricas Observadas

- **Suíte Completa (`npm test`):** **15 ficheiros · 156/157 PASS · 1 FAIL**
  - `stage4-composition-transitions.test.ts`: **7/7 PASS** (`S4.1`–`S4.7`).
  - `stage3-adaptive-terrain.test.ts`: **8/8 PASS**.
  - `stage2-spatial-separation.test.ts`: **9/9 PASS**.
  - `stage1-halfedge-topology.test.ts`: **25/25 PASS**.
  - Testes legados: **107/107 PASS** (apenas a falha baseline pré-existente intocada em `system3-hybrid-physics.test.ts:172`).
- **Compilação & Typecheck:** `vite build` **PASS** · `tsc --noEmit` **PASS**.
- **Composição integrada em CPU Node (`S4.7` — 13 terrenos adaptativos + 1 ilha em camadas + 8 transições):** `57,1 ms`.

---

## 3. Registos em Aberto e Próxima Etapa

1. **Revisão adversarial da Arena** aos módulos `src/level-builder/composition/`.
2. **Etapa 5 — Atualização incremental em tempo real & editor visual 3D:** ligar `applyLocalEditAndPropagateEntropy` e `composeAdaptiveWorld` à reconstrução seletiva de *chunks*/regiões no editor/runtime e validar visualmente em browser WebGPU / Intel UHD 620.
