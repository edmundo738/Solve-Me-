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
| Validação visual (screenshot da app) | **feita** (WB20-02:7 screenshots + JSON da execução na app real, `evidence/`) |
| Ligações Q-002 (auto/proposta/recusa) | **testada em integração + visualmente demonstrada** (12 testes + cenários `link-*`) |
| Hardware-alvo (UHD620) | **NÃO medida** — só container cloud |
| Integração com editor | **Q-001 respondida** (standalone primeiro; passos1–4 cumpridos; editor = passo5) |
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

---

## CHECKPOINT WB20-02 — Visualizador de topologia + cenários + evidências reais

**Data:** 2026-12-17 · **Branch:** `arena/fb6ce274-solve-me`

###1. Objetivo
Construir o visualizador de topologia e regiões **sobre a implementação efetivamente existente** (sem nova fase de diagnóstico arquitetural), criar cenários de inspeção, executar a demonstração na aplicação real e produzir evidências visuais — respeitando Q-001 (standalone com contratos) e Q-002 (autonomia híbrida).

###2. Alterações realizadas
- `src/wb20/connection.ts` (novo): avaliador Q-002 — `evaluateConnection` (regras → limiares → DCEL como veto) e `confirmConnectionProposal` (única transição efetiva de propostas); ponte com escolha de ordem anti-bowtie por área assinada.
- `src/wb20/scenarios.ts` (novo): 6 cenários determinísticos (seed fixa) — `normal`, `conflict`, `problem`, `link-ok`, `link-maybe`, `link-no` — cada um com pipeline de logs (`LogEntry`) reproduzível.
- `src/wb20/connection.test.ts` (novo):12 testes — Q-002 (auto/proposta/proibido/travado/distância/veto DCEL/determinismo) + cenários (invariância, propagção, conflito, geometria preservada, trio de ligações).
- `src/wb20/Wb20Viewer.tsx` (novo): canvas2D + painéis — regiões por material, vértices, aresta-partilhada vs só-vértice vs proximidade (linhas tracejadas com métrica), fronteiras afetadas vs intactas (paragem), propostas sempre tracejadas e rotuladas "não executada", painel `explainLast`, decisões com regras/motivos/métricas, log completo; seleção por clique; `window.__wb20ready`/`__wb20run` para captura.
- `src/App.tsx`: gate `?wb20=1` → `<Wb20Viewer/>`; `App` renomeada `GameApp` (jogo inalterado sem o parâmetro).
- `src/wb20/WorldKernel.ts`: alias `validateTopology()`; `coAuthor.ts`: `transitionAllowed` transições de mesmo material.
- `tools/capture-wb20.mjs` (novo): captura puppeteer dos6 cenários + vista de relações + JSON da execução.
- D do cenário normal aproximada para (13,6)–(17,10) — mantém "distante" da propagação mas evita bbox de50 m que esmagava a composição.

###3. Ficheiros envolvidos
7 ficheiros de código/tooling em `src/wb20/` + `App.tsx` + `tools/`;8 evidências em `docs/world-builder/wb20/evidence/`;2 documentos de decisão/estado. Zero alterações a componentes legados.

###4. Sistemas relacionados
conexão Q-002 · cenários sementeáveis · visualizador (§8.1/§8.4) · sensores (`explainLast`, `relations`, `evaluateBoundaries`) · gate da aplicação.

###5. Testes executados (comando → resultado → ambiente)
- `npx tsc --noEmit` → **0 erros**
- `npx vitest run src/wb20/` → **29/29** (wb20.test17 + connection.test12)
- `npm run test` → **194/195,19 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **908 ms, exit0**
- Execução real: `npm run dev` (Vite, porta3001) + Chromium headless →7 screenshots + `wb20-run-normal.json`
- Ambiente: Linux x64 container cloud (**não** UHD620), seeds fixas, cenários reproduzíveis por código.

###6. Resultados — critérios de aceitação WB20-02
| # | Critério | Estado | Evidência |
|---|---|---|---|
|1| Topologia real produzida pelo sistema (não ilustração | ✅ | canvas desenha `getRegionOuterRingXZ` do DCEL; invariantes OK visíveis |
|2| Regiões, arestas, vértices, proximidade, fronteiras, relações distinguidos | ✅ | `wb20-07`: painel "Relações de…" (aresta/só-vértice/proximidade com métrica), vértices azuis, borda-partilhada verde |
|3| Reação a remoção/alteração de região | ✅ | `wb20-01`: alteração A→areia com fronteiras; `wb20-03`: entradas inválidas rejeitadas, estado byte-idêntico |
|4| Área efetivamente afetada + regiões intactas | ✅ | `wb20-01`: rosa=afetadas, amarelo tracejado=paragem, D intacta; `explainLast` lista `affected`/`propagationStoppedAt` |
|5| Motivos via `explainLast` + sensores | ✅ | painel `explainLast()` + log com razões (ex.: `NO_COHERENT_ALTERNATIVE`, `dcel_rejects_bridge`) |
|6| Aplicação real com screenshots verificáveis | ✅ | `evidence/wb20-01..07.png` + `wb20-run-normal.json` (dados de execução acompanham imagem) |
|7| ≥1 normal, ≥1 conflito, ≥1 geometria problemática | ✅ | `wb20-01`, `wb20-02`, `wb20-03` |
|+| Experiência de ligação (3 situações, decisão+justificativa+resultado geométrico) | ✅ | `wb20-04` PONTE executada · `wb20-05` PROPOSTA tracejada nunca efetivada · `wb20-06` recusa DCEL com obstáculo visível |

###7. Limitações (honestas)
- Validado em **container cloud**, não em UHD620; sem medição de performance.
- O visualizador é vista2D de topo (inspeção), não a cena3D do jogo — a cena continua intocada.
- Escala demonstrada: ≤4 regiões por cenário (D10 cobre50+, sem captura visual disso).
- Screenshots dependem de viewport fixo1440×900 (coordenadas do clique de captura derivam disso).
- `link-maybe` mostra proposta; a transição `confirmConnectionProposal` está testada em unidade, não num fluxo de UI de confirmação (não existe UI — por decisão Q-001 passo5).

###8. Decisões tomadas
Q-001 `respondida` (standalone com contratos, sequência5 passos), Q-002 `respondida` (híbrido preciso), D-005 (gate `?wb20=1`). Ver `02-DECISOES-PERGUNTAS.md`.

###9. Perguntas em aberto
Nenhuma nova. Editor (passo5 de Q-001) espera direção; malha3D de plataforma (Front B `adaptToRegion`) continua em aberto.

###10. Próxima ação
Preparar a integração com o editor (passo5 Q-001) **sem UI prematura**, e/ou plataforma malha — conforme direção do proprietário.
