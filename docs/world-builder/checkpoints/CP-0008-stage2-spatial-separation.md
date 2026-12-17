# CP-0008 — Etapa 2: Separação Lógico / Visual / Colisão e Beiral Controlado

**Data:** 2026-12-16  
**Tipo:** Checkpoint técnico pós-implementação da Etapa 2  
**Responsável pela implementação:** Gemini  
**Revisor técnico adversarial pendente:** Arena  
**Dependência verificada:** `CP-0007` (Etapa 1 — Half-Edge/DCEL)

---

## 1. O que foi construído (CONFIRMADO por código e testes)

- `src/level-builder/separation/SpatialSeparationTypes.ts` — separação explícita entre região lógica, geometria visual de beiral, colisão caminhável e 9 classificações de sobreposição.
- `src/level-builder/separation/PolygonOffset2D.ts` — *offset* poligonal variável por aresta em polígonos irregulares XZ com chanfro de *miter* e validação anti-autointerseção.
- `src/level-builder/separation/OverhangAssetAdapter.ts` — avaliação de beirais (`terrace_overhang_grass`, `cliff_canopy_ledge`), recorte seguro ante vãos e vazios protegidos, proteção contra z-fighting coplanar (`< 0.005 m`) e amostragem física independente (`evaluateWalkableAtXZ`).
- `src/level-builder/separation/SeparatedMeshBuilder.ts` — malha 3D Three.js estanque (corpo lógico + coroa/beiral visual) e *overlays* de depuração (`logical_outline`, `visual_overhang_outline`, `walkable_collision_outline`).
- `src/level-builder/tests/stage2-spatial-separation.test.ts` — 9 testes verificando todos os critérios da Etapa 2 e integridade 3D.

## 2. Verificação executada (OBSERVADO)

- `npx vitest run`: **13 ficheiros · 141/142 PASS · 1 FAIL** (`system3-hybrid-physics.test.ts:172`, falha baseline intocada). Etapa 2: **9/9 PASS**; Etapa 1: **25/25 PASS**.
- Benchmark `S2.9` (200 regiões irregulares em CPU Node): avaliação `189,70 ms`, construção de 200 malhas (`5544` triângulos) `33,95 ms`.
- Preview WebGPU em navegador e hardware alvo Intel UHD 620 ainda **NÃO TESTADOS** nesta etapa.

## 3. Registos em aberto para a Etapa 3 e Revisão Arena (EM ABERTO)

1. Revisão adversarial da Arena aos módulos de `src/level-builder/topology/` e `src/level-builder/separation/`.
2. **Etapa 3 (Geometria adaptativa de terreno):** estender o topo planar para relevos adaptativos, contornos orgânicos, bordas e perfis laterais coerentes numa família completa sobre regiões irregulares.
3. **Etapa 4 (Composição e transições):** junções e transições entre regiões de materiais/larguras/alturas distintas.
