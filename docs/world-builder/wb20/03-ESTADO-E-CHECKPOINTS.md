# WB20 ·03 — Estado de Implementação e Checkpoints

## Estados por funcionalidade (mandato §7.1 — nunca esconder diferenças)

| Funcionalidade | Estado |
|---|---|
| Contratos (`contracts.ts`) | **testada isoladamente** (tipos + usos em D1–D10) |
| Kernel create/remove/material/select/relations | **testada em integração** (D1–D8, D10) |
| Propagação por consequência (`impact`) | **testada em integração** (D8) |
| Co-autoria regras+softmax+Shannon | **testada isoladamente** (D9) |
| Plano de plataforma (dados) | **testada isoladamente** (D5) |
| Sensores (`explainLast`, `evaluateBoundaries`, `snapshotState`) | **testada em integração** (D4, D8, D10, determinismo) |
| Validação visual (screenshot da app) | **NÃO iniciada** — próximo checkpoint |
| Hardware-alvo (UHD620) | **NÃO medida** — só container cloud |
| Integração com editor | **planeada** (Q-001, aguarda direção) |
| Regras descobertas / gramática | **planeada** (fontes B/C, §6 mandato) |

---

## CHECKPOINT WB20-01 — Fundação integrada + primeira demonstração

**Data:**2026-12-17 · **Branch:** `arena/fb6ce274-solve-me`

###1. Objetivo
Estabelecer a nova fundação e os contratos dos sistemas comunicarem (mandato §11) e provar os itens1–10 da primeira demonstração em nível executável de dados/geometria.

###2. Alterações realizadas
- `src/wb20/` novo: `contracts.ts`, `WorldKernel.ts`, `impact.ts`, `coAuthor.ts`, `platformPlan.ts`, `wb20.test.ts`.
- `docs/world-builder/wb20/` novo: `00-VISAO-E-PRINCIPIOS`, `01-ARQUITETURA`, `02-DECISOES-PERGUNTAS`, `03-ESTADO-E-CHECKPOINTS` (este).

###3. Ficheiros envolvidos
6 ficheiros de código (~1100 ln) +4 documentos. Zero alterações a ficheiros legados.

###4. Sistemas relacionados
topology/ (backend autorizado) · co-autoria · impacto · plano de plataforma · sensores.

###5. Testes executados (comando → resultado → ambiente)
- `npx tsc --noEmit` → **0 erros**
- `npx vitest run src/wb20/wb20.test.ts` → **17/17** (D1–D10 + determinismo)
- `npm run test` → **182/183 passam,18 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **907 ms, exit0**
- Ambiente: Linux x64 container cloud (**não** UHD620), vitest node, seed fixas.

###6. Resultados — itens da demonstração §11
| # | Item | Estado | Evidência |
|---|---|---|---|
|1| Regiões com geometrias diferentes | ✅ nível dados | D1 (tri/quad/penta + rejeição borboleta com snapshot intacto) |
|2| Seleção de faces e arestas | ✅ nível dados | D2 (face/aresta/vértice; rejeição de aresta alheia com razão) |
|3| Relações espaciais | ✅ | D3 (edge/vertex/nearby disjointas;0,05 m sem ligação) |
|4| Composição com materiais/estruturas | ✅ nível dados | D4 (cadeia coerente; água viola fronteira; sensor explica) |
|5| Adaptação de plataforma triangular | ✅ plano de dados | D5 (triangle/quad, determinístico, variação entre regiões) |
|6| Separação visual/lógico/colisão | ✅ | D6 (overhang0,8 m não cria relação; lógica/colisão byte-idênticas) |
|7| Remoção intencional | ✅ | D7 (sem auto-fill, vizinhos íntegros, locked rejeitado+preservado) |
|8| Adaptação localizada | ✅ | D8 (afetados A,B; paragem em E; distante F byte-idêntico) |
|9| Regras+probabilidades coerentes | ✅ | D9 (Σp=1, determinístico, T→Shannon, conflito reportado, seed estável) |
|10| Inspeção | ✅ dados /❌ visual | D10 sensores completos; **screenshot ainda não feito** |

###7. Limitações (honestas)
- Itens1–10 validados em **dados/geometria**, não em imagem — **nenhuma validação visual** nesta etapa.
- Sem UI/editor novo; sem medição UHD620; escala ≤~50 regiões testada (1000+ não repetida aqui).
- Furos/vazios e camadas verticais usam o backend como na Etapa1 (limitações conhecidas do doc stage1 mantêm-se).
- `platformPlan` usa centroide de polígono para silhueta — sem LOD/simplificação ainda.

###8. Decisões tomadas
D-001 (envolver DCEL autorizado), D-002 (3 camadas tipadas), D-003 (entropia4-greza), D-004 (procedural, sem glTF). Ver `02-DECISOES-PERGUNTAS.md`.

###9. Perguntas em aberto
Q-001 (momento de integração com editor — recomendação (a)), Q-002 (autonomia de ligações entre plataformas).

###10. Próxima ação
Checkpoint WB20-02: **instrumentos visuais §8.1** — visualizador de topologia/regiões/fronteiras + screenshot real a partir da execução (fecha o item10), depois plataforma malha (não só plano).
