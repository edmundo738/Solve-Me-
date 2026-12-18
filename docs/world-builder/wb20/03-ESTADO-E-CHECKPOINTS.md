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
| Validação visual (screenshot da app) | **feita** (WB20-02/03:8 screenshots + JSON da execução na app real, `evidence/`) |
| Ligações Q-002 (auto/proposta/recusa) | **corrigida e testada** (WB20-03: unknown=separadas, espaço independente, confirmação reavaliada) |
| Propagação por dependências indiretas | **corrigida** (WB20-03: assinatura anel+vizinhança; cadeia A–B–C–D testada) |
| Estratos sincronizados (lógico/visual/colisão) | **corrigido + validação semântica separada** (WB20-03) |
| Contexto de vazio vs regras de materiais | **corrigido** (WB20-03: `voidContext` já não contorna `material_transition`) |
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

---

## CHECKPOINT WB20-03 — Robustez comportamental (auditoria do proprietário)

**Data:** 2026-12-17 · **Branch:** `arena/fb6ce274-solve-me`

###1. Objetivo
Corrigir os problemas apontados na auditoria do proprietário — sem avançar para editor/malha — e provar as correções com testes que tentam deliberadamente ENGANAR o sistema.

###2. Alterações realizadas (os5 resultados pedidos)
1. **Propagação por dependências indiretas** (`WorldKernel`): assinatura de estado = anel + vizinhos por aresta; criações com T-junction marcam os donos da aresta partida; remoções marcam os vizinhos que perdem o twin; a consequência segue pelos estados alterados e PARA na primeira fronteira inalterada (sem raio fixo). Cadeia A–B–C–D testada: remover A → afetadas A,B · paragem C · D intacto.
2. **Sincronização dos três estratos** (`assignMaterial`): lógico + `visual.strata` (canónico via `strataForMaterial`) + `collision.walkableTop` mudam juntos; `validateSemantics()` apanha dessincronizações (testes adversariais de "poke" passam a falhar).
3. **`voidContext` não contorna `material_transition`** (`coAuthor`): candidato incompatível em contexto de vazio é VIOLADO e reportado; `protected_void_stays_open` mantém-se como regra própria; nada é preenchido à força.
4. **Q-002 corrigido** (`connection.ts`): (a) intenção `unknown` → **mantidas separadas** (desconhecer não autoriza); (b) `space_available` como sensor INDEPENDENTE (pegada XZ ∩ faixa de altura — o DCEL mantém-se veto final e prova-se com obstáculo aéreo: espaço passa, DCEL recusa); (c) `confirmConnectionProposal` reavalia o estado ATUAL (decisão classificada `propose`, regiões existentes, `evaluateConnection` de novo, outline idêntico) — proposta obsoleta → `PROPOSAL_STALE`, nada é criado; `kernel.worldVersion` para diagnóstico.
5. **Inspeção visual precisa** (`Wb20Viewer`): verde = SÓ o segmento de aresta partilhado; azul = SÓ o vértice partilhado (anel com marcador branco); vértices próprios discretos e nunca azuis; legenda corrigida; novo cenário `relations` (P1 aresta×P2, vértice×P3, proximidade×P4 @1,5 m).

###3. Ficheiros envolvidos
`WorldKernel.ts`, `connection.ts`, `coAuthor.ts`, `platformPlan.ts` (+`strataForMaterial`), `scenarios.ts`, `Wb20Viewer.tsx`, `connection.test.ts` (expectativas corrigidas + adversarial), `wb20-03.test.ts` (novo; round1: **8 testes** — a menção "14" era um erro desta doc, corrigido no round2; round2: **11 testes**), `tools/capture-wb20.mjs`, `evidence/` (round1:9 ficheiros; round2:10 ficheiros re-capturados).

###4. Testes executados (comando → resultado → ambiente)
- `npx tsc --noEmit` → **0 erros**
- `npx vitest run src/wb20/` → **44/44** (wb20.test17 + connection.test19 + wb20-03.test8)
- `npm run test` → **209/210,20 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **912 ms, exit0**
- Execução real: `npm run dev` (porta3001) + Chromium headless →8 screenshots + `wb20-run-normal.json` re-capturados após as correções
- Ambiente: Linux x64 container cloud (**não** UHD620), seeds fixas.

###5. Resultados — auditoria → correção → evidência
| Problema da auditoria | Estado | Evidência |
|---|---|---|
| Propagação por dependências indiretas | ✅ corrigida | teste cadeia A–B–C–D (remoção) + T-junction; log em `wb20-01` |
| Material sincroniza lógico/visual/colisão | ✅ corrigido | teste relva→água (3 estratos) +2 testes adversariais de dessincronização |
| `voidContext` contorna regra de materiais | ✅ corrigido | teste: fill_grass/fill_stone VIOLADOS em vazio junto de água |
| Q-002: unknown autorizava; proposta era permanente | ✅ corrigido | adversarial: desconhecida+distância perfeita→separadas; proposta+moveVertex→`PROPOSAL_STALE` |
| Espaço avaliado só pelo DCEL | ✅ sensor próprio | adversarial: obstáculo no vão→`space_available`; obstáculo aéreo→espaço passa, DCEL recusa |
| Relações não distinguidas no visual | ✅ preciso | `wb20-08-relations-panel.png` (3 tipos+métrica) + `wb20-07` |

###6. Testes adversariais adicionados (tentam enganar o sistema)
intenção desconhecida com distância perfeita · proposta antiga após mover plataforma · confirmação com decisão que não é `propose` · materiais incompatíveis com métrica perfeita (pedra↔água) · região protegida · obstáculo aéreo (espaço livre/topologia inválida) · dessincronização forçada dos estratos · vazio com candidatos incompatíveis.

###7. Limitações (honestas)
- `worldVersion` só incrementa em mutações do kernel (via `topology.*` diretamente não conta) — a reavaliação de geometria é o detector real; o versão é diagnóstico.
- A assinatura de estado compara anéis+vizinhos por aresta; alterações de elevação por via externa não são detetadas (o kernel não expõe esse caminho).
- Screenshots dependem de viewport1440×900 (coordenadas de clique derivam disso).
- Container cloud, não UHD620; sem CI no repositório — reprodução pelos comandos acima.

###8. Decisões tomadas
Sem decisões novas de design: as5 correções materializam Q-001/Q-002 e o mandato (separação de validações = exigência da própria auditoria).

###9. Perguntas em aberto
Iguais ao checkpoint WB20-02 (editor = passo5 Q-001; malha3D Front B).

###10. Próxima ação
Aguardar direção do proprietário: integração com editor (passo5 Q-001) ou malha3D de plataforma.

---

## CHECKPOINT WB20-03 · ROUND 2 — Auditoria repetida (2 falhas em aberto)

**Data:** 2026-12-12 · **Branch:** `arena/fb6ce274-solve-me` · **Regra:** nada de editor/malha3D até estas duas falhas estarem corrigidas e provadas.

###1. As duas falhas em aberto e a correção
| Falha (auditoria) | Causa raiz | Correção | Prova (teste adversarial) |
|---|---|---|---|
| **A · Void protegido não era verdadeiramente protegido** | `protectedVoidRule` recompensava TODOS os candidatos em voidContext (+4 até aos preenchimentos); `proposeFill` nunca consultava `region.protectedVoid`; o teste só passava `voidContext:true` numa região normal | `protectedVoidRule` VIOLA qualquer `candidateMaterial` em voidContext (só `keep_open` ganha +4); `proposeFill` força `voidContext = options.voidContext \|\| region.protectedVoid === true` (a proteção não se esquece por omissão) | `wb20-03.test.ts` · "void protegido": região **`protectedVoid:true` real** → `fill_grass` viola `protected_void_stays_open`, **`keep_open` é a melhor alternativa mesmo sem `voidContext`**; tentativa de forçar candidatos só de preenchimento → `NO_COHERENT_ALTERNATIVE` (CONFLITO), nada é preenchido |
| **B · Cascata de materiais não adaptava nada** | `stateSignature` só servia create/remove; `assignMaterial` mantinha o `computeImpact` de1-salto — marcar "afetada" sem mudar composição | `assignMaterial` com **BFS de ADAPTAÇÕES**: cada região atingida é reavaliada pela co-autoria (candidatos sólidos, água só por edição), **mudança real quando o ótimo difere do atual**, empate→mantém (estabilidade), cadeia PARA onde não muda / região bloqueada; `OperationReport.adapted[]` lista só mudanças reais; `propagationStoppedAt` = paragens clássicas + vizinhos de avaliação sem mudança | `wb20-03.test.ts` · "cadeia A→B→C": A,B,C,D relva → A=água → **`adapted = [B,C]`**, B=sand, C=dirt, **D avaliada e mantida (grass)**, seed intacto, `explain` contém "parou"; rebuild determinístico idêntico; cenário `chain` (novo) + `wb20-09-material-chain.png` |

###2. Observações da auditoria (4a/4b) + doc
- **4a** · `validateSemantics()` passou a iterar o DCEL: região criada direto no `topology` sem material lógico → `região DCEL sem material lógico` (teste adversarial com bypass deliberado; `validateTopology()` continua `valid` — separação explícita).
- **4b** · **Limitação documentada:** `space_available` avalia altura num modelo3D simplificado, mas o DCEL valida a projeção **2D** — a recusa é conservadora e não prova que a ligação3D está resolvida; ligação espacial verdadeira3D = Front B (malha), fora do escopo até autorização.
- **Doc** · menção "14 testes" do §3 era erro: round1 = **8** (total44 =17+19+8); com round2 = **11** (total **47** =17+19+11). Corrigido acima.
- **D4 (suite existente)** · atualizado, NÃO enfraquecido: a cascata adapta B dirt→sand e repara a fronteira (nova asserção); o sensor continua a provar violações com um par criado diretamente (criação não cascata) → relva|água ilegal mantém-se explicado.
- **Cenário `conflict`** · narrativa pós-adaptação: sensor B|C agora OK *porque* B foi adaptada (dirt→sand); o preenchimento continua rejeitado (`NO_COHERENT_ALTERNATIVE`).

###3. Gates round2 (sem CI no repo — outputs re-executados)
- `npx tsc --noEmit` → **exit0,0 erros**
- `npx vitest run src/wb20/` → **47/47** (wb20.test17 + connection.test19 + wb20-03.test11),3 ficheiros
- `npm run test` → **212/213,20 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **995 ms, exit0**
- Execução real: dev :3001 + Chromium headless → **10 ficheiros** em `evidence/` (01–09 + `wb20-run-normal.json`); `wb20-09-material-chain.png` é novo. Conteúdo dos PNGs verificado por amostragem de pixels (botão de cenário ativo) — o `read_file` deste ambiente já serviu imagens trocadas; prova por px.

###4. Estado final
As2 falhas principais estão corrigidas e provadas por testes que tentam enganar o sistema;4a corrigido;4b documentado; contagens corrigidas; gates re-executados e mostrados. **Editor e malha3D continuam NÃO avançados** (aguardam nova direção do proprietário).
---

## CHECKPOINT WB20-04 · Investigação externa e evolução da proposta de slots

**Data:** 17 de dezembro de 2026  
**Branch:** `arena/fb6ce274-solve-me`  
**Head observado antes desta atualização documental:** `13dbc27c119976d27717edf2200be311b4c316f5`  
**Tipo:** documentação/investigação; sem alteração de código de jogo.

### 1. O que foi lido e validado

Foram relidos no GitHub os documentos de visão, arquitetura, decisões, estado/checkpoints, estudo Townscaper, estudo de probabilidade/entropia, briefing do gerador e diagnóstico de arquitetura. A investigação externa combinou leitura de README, licenças disponíveis, tree e código-fonte de funções centrais quando acessíveis.

Referências principais acrescentadas:
- TownBuilder e MesoGen: malha/slots, interfaces, deformação e composição.
- DeBroglie: `GraphTopology`, `GraphAdjacentModel`, `MeshTopologyBuilder`, `ConnectedConstraint`, pesos, seletores e backtracking.
- MarkovJunior, MarkovJuniorWeb e MarkovJunior-unity-lib: reescrita, inferência e portabilidade.
- ShapeML, Shape Grammar Language e shape-grammar-city: expansão hierárquica de formas e estruturas.
- Three-WFC, fast-wfc e addons Godot: comparações de solver e sockets.
- WebGPU wave equation e mc-dc: compute/extração de superfície, sem os confundir com WFC.

As fontes, licenças e limitações conhecidas estão em `04-TOWNSCAPER-ALGORITMOS-ESTUDO.md` §10. A síntese de funções e a hierarquia de restrições estão em `09-PROBABILITY-ENTROPY-COAUTHOR-STUDY.md` §8.

### 2. Estado arquitetural após a investigação

| Elemento | Estado atual |
|---|---|
| DCEL como fonte de verdade espacial | Mantido |
| Separation / adaptive-terrain / composition / co-author existentes | Mantidos; esta atualização não altera código |
| Generation Slot Layer | Proposta documentada; **não implementada** |
| Port / Interface Catalog | Proposta documentada; **não implementado** |
| WFC/CSP sobre grafo irregular ligado ao WorldKernel | Investigação externa; **não implementado** |
| MarkovJunior / Shape Grammars | Referências complementares; **não integradas** |
| WebGPU/compute shader para campos e simulações | Linha de investigação; **não integrada** |
| Godot como engine do jogo | Não decidido; foi pedido um âmbito de investigação independente da engine |
| Slot multi-região | **Q-003 em aberto** |

### 3. Limitações e avisos que têm de acompanhar a pesquisa

- DeBroglie é a referência prioritária para WFC em grafo e constraints não locais, mas o `MeshTopologyBuilder` público observado está limitado a Cartesian2D/quatro direções. Não presumir um adaptador direto para todas as faces/portas de valência variável.
- Mazzel está confirmado na Godot Asset Library (MIT/Godot 4.2), mas o repositório-fonte original não foi validado nesta ronda.
- O plugin de lepungo/MarkusMannil é Godot 3.5; não o descrever como plugin Godot 4.
- `three-wfc` anuncia 2D/2.5D/3D, mas a API pública examinada nesta ronda expõe WFC2D retangular.
- ShapeML é GPL-3.0; shape-grammar-city não apresenta LICENSE; MarkovJuniorWeb declara MIT no package mas não tem LICENSE encontrado na raiz analisada; mc-dc não apresenta licença verificável e tem referência CC0 malformada. Estes casos são estudo apenas até revisão de licença.
- Uma descrição de README/Asset Library não equivale a validação de build, runtime, qualidade ou performance.

### 4. Alterações documentais realizadas

Apenas documentação existente foi atualizada:
- `docs/world-builder/04-TOWNSCAPER-ALGORITMOS-ESTUDO.md` — commit `5b7204242017e4e83b3a3be3cc8c8e5127c9575f`
- `docs/world-builder/09-PROBABILITY-ENTROPY-COAUTHOR-STUDY.md` — commit `7870395a688c79e006d87640d49c200f2da23ee3`
- `docs/world-builder/wb20/00-VISAO-E-PRINCIPIOS.md` — commit `d2af9562e2c890ba414470bc1c723e5231e7c1e4`
- `docs/world-builder/wb20/01-ARQUITETURA.md` — commit `785858c1cf86430b98c689cb49bacbbe0b30469b`
- `docs/world-builder/wb20/02-DECISOES-PERGUNTAS.md` — commit `ccbba75c09df0f54b86ba3209e760965af63a936`
- `docs/world-builder/11-PROJETO-GERADOR-MAPA-2.0.md` — commit `1c032fa252c205f89361d8f571ffe8950ed101b5`

### 5. Gates e honestidade

- Nenhum ficheiro de implementação, teste, asset ou configuração do jogo foi alterado nesta ronda.
- Não foram executados testes, TypeScript, build, preview, screenshot ou benchmark do Solve-Me nesta ronda documental.
- Os projetos externos foram inspecionados estaticamente; não foram compilados nem executados.
- Não se afirma adoção, compatibilidade de runtime, melhoria de performance ou conclusão da Generation Slot Layer.

### 6. Próxima ação

Aguardar a resposta do proprietário à Q-003 e novo material de investigação. Só depois, converter a proposta de slots/portas em contratos executáveis e um protótipo isolado de solver sobre grafo, com evidência e critérios de integração. Não iniciar uma migração geral nem importar bibliotecas externas automaticamente.

---

## CHECKPOINT WB20-03 · ROUND 3 — Integridade das decisões, ocupação e composição

**Data:** 2026-12-12 · **Branch:** `arena/fb6ce274-solve-me` · **Regra do proprietário:** nada de editor, malha3D ou WFC até esta ronda fechar as regras que governam o mundo.

###1. Brechas encontradas (auditoria estática do caminho completo de mutações)
| # | Brecha (reportada + outras encontradas) | Correção |
|---|---|---|
| A | `assignMaterial` não verificava `locked`/`protectedVoid` do PRÓPRIO alvo (a cascata respeitava vizinhas; o alvo contornava) | Verificação de AUTORIDADE no kernel antes de qualquer mutação: `REGION_LOCKED`, `VOID_PROTECTED`, `VOID_PROPOSAL_ONLY` |
| B | Atribuir o material já existente marcava o seed como alterado e acendia a cascata | `NO_OP` explícito: sem versão, sem proveniência, sem cascata, `affected:[]` |
| C | `validateSemantics` só sincronizava estratos — mundo com fronteira relva\|água era "válido" | `validateBoundaries()` GLOBAL: todos os pares de aresta, incluindo pares novos criados por mutações diretas no DCEL |
| + | `removeRegion` apagava vazio protegido (destruía a intenção) | Recusa `VOID_PROTECTED` no kernel |
| + | `proposeFill` em região inexistente devolvia proposta coerente para o vazio | `NOT_FOUND` explícito (alternativas vazias, entropia zerada, sem exceção) |
| + | `getVisual`/`getCollision`/`getLogical` devolviam referências internas — mutação silenciosa | Devolvem CÓPIAS; `visuals`/`collisions` ficam públicos como superfície de adulteração DETETÁVEL (precedente de `topology`) |
| + | `RegionSpec` exigia `material` mesmo para vazios (material fictício) | Ocupação formal discriminada (abaixo); specs ambíguos → `SPEC_INVALID` antes do DCEL |
| + | `moveVertex` direto (fora do kernel) podia criar pares de fronteira novos | Coberto por `validateBoundaries()` global — deteta, não inventa reparação |

###2. Ocupação e autoridade formalizadas (contratos)
```
RegionOccupancy = {kind:'solid', material} | {kind:'void', intent, fillPolicy:'forbidden'|'proposal-only'|'allowed'}
RegionAuthority = {locked, autoAdapt, owner:'designer'|'generator'}
```
- `LogicalOccupancy` ganhou `occupancy` + `authority`; `material` passou a OPCIONAL (presente só em sólidos — nunca fictício); `locked`/`protectedVoid` mantêm-se como espelhos de leitura.
- **Migração (consumidores identificados)**: `RegionSpec` = scenarios, connection (ponte), testes, viewer — todos passam `material` para sólidos (inalterados); vazios usam `occupancy:{kind:'void'}` ou `protectedVoid:true` sem material. `getLogical().material` = `MaterialId | undefined`; consumidores usam `?? default` (connection) ou leem só sólidos (viewer/scenarios/testes) — **62/62 sem quebras**. `material` + `protectedVoid` no mesmo spec = rejeitado (o padrão da Round 2 passou a `SPEC_INVALID`, com teste próprio).

###3. Operações transacionais + obrigações antes das probabilidades
- `assignMaterial`: **autoridade → no-op → estado provisório (cascata num mapa não comprometido) → restrições obrigatórias (fronteiras do estado provisório) → conflito? NADA muda (`BOUNDARY_CONFLICT`, rollback byte-a-byte, sem proveniência) ou confirmação ATÔMICA** (commit + sync dos estratos + `provenance:{before,after}`).
- Co-autoria: `Rule.kind: 'hard'|'soft'` — `material_transition` e `protected_void_stays_open` = hard; `avoid_repetition` = soft. Candidato hard-violado → `eligible:false`, `hardViolations`, `probability:0`, **visível no relatório mas nunca selecionável** (`selectAlternative` filtra e lança erro se nenhum elegível). Softmax APENAS entre elegíveis; `coherent` = ≥1 elegível; `softScore` reportado à parte.
- Efeitos honestos nos testes antigos (documentados, não enfraquecidos): conflito passa a exigir violação OBRIGATÓRIA (D9 dividiu-se: hard→CONFLITO+inelegível; soft→elegível+risco na entropia); teste de temperatura usa contexto com vários elegíveis (com1 elegível Shannon=0 em qualquer σ, por definição); D6/poke usam a superfície interna pública (getters são cópias); D4 passa a afirmar a SEPARAÇÃO topologia✓/mundo✗.

###4. Validadores separados
`validateTopology()` · `validateOccupancy()` (estratos + DCEL-sem-ocupação + órfãs + vazio sem estratos de sólido) · `validateBoundaries()` (pares de aresta globais) · `validateAuthority()` (locked/fillPolicy coerentes DCEL↔kernel, órfãs) · **`validateWorld()` = os quatro**. `validateSemantics()` = alias de ocupação; `validate()` = `validateWorld()` (mantém `.semantics` por compat).

###5. Testes adversariais (tabela do proprietário → `src/wb20/integrity.test.ts`,14 testes)
| Cenário exigido | Teste | Comportamento provado |
|---|---|---|
| grass→grass | R3.1 | `NO_OP`: versão/snapshot/vizinhas intactos, `provenance` ausente |
| alterar locked | R3.2 | `REGION_LOCKED` byte-idêntico; remover locked → `LOCKED_PROTECTED`; remover void → `VOID_PROTECTED` |
| alterar vazio protegido | R3.3 | `VOID_PROTECTED` + caminho legítimo explicado (`proposeFill`); forma legada também |
| A→fronteira impossível com B locked | R3.4 | `BOUNDARY_CONFLICT`, **NENHUMA alteração aplicada**, snapshot=idêntico, explica o bloqueio |
| forçar candidatos hard | R3.5 | `eligible:false`+`probability:0` em todos os fills; qualquer seed devolve `keep_open`; lista mista só devolve elegível |
| criar incompatível | R3.6 | criação aceite com aviso `ATENÇÃO…INVÁLIDO`; topologia✓ / fronteiras✗ / mundo✗; reparo legítimo (água→areia) re-verde |
| região inexistente | R3.7 | `NOT_FOUND` em assign/remove/proposeFill/select; relations/evaluateBoundaries/getters não lançam |
| mutar getVisual() | R3.8 | cópias: overhang/strata/walkable/material/authority do kernel intactos |
| vazio sem material fictício | R3.9 | `occupancy`/`authority`/estratos coerentes; `keep_open` vence; specs ambíguos → `SPEC_INVALID`, DCEL intocado |
| validadores separados | R3.10 | bypass DCEL: topologia✓, ocupação✗, autoridade✗, fronteiras✓ (domínios distintos), mundo✗; mundo saudável passa os4 |

###6. Gates Round 3 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0,0 erros**
- `npx vitest run src/wb20/` → **62/62** (connection19 + wb20.test18 + wb20-03.test11 + integrity.test14),4 ficheiros
- `npm run test` → **227/228,21 ficheiros** — falha única = `system3` baseline (intocada, sem enfraquecimento)
- `npm run build` → **1.02 s, exit0**
- Smoke real (Chromium headless, dev :3001): cenários `normal`/`conflict`/`chain`/`relations` carregam, `invariantes OK`, **0 erros de página**
- Sem mudança visual de comportamento → as10 evidências da Round 2 continuam corretas (nenhuma nova captura necessária; nenhum teste visual alegado)

###7. Limitações mantidas (honestas)
- `space_available` vs DCEL2D (Round 2 · 4b); `worldVersion` como diagnóstico (o detector real é a reavaliação); mutações diretas no DCEL são DETETADAS pelos validadores globais mas não reparadas automaticamente (reportar ≠ inventar); container cloud ≠ UHD620 (sem alegação de desempenho).

###8. Estado final Round 3
As3 brechas + os6 bypasses adicionais estão fechados e provados; ocupação/autoridade formalizadas com migração compatível; transacionalidade com rollback; obrigações antes das probabilidades; validadores separados. **Editor, malha3D e WFC continuam NÃO avançados** — próximas rondas aguardam direção do proprietário.

---

## CHECKPOINT WB20-03 · ROUND 3.1 — Integridade final + preparação da Round 4

**Data:** 2026-12-12 · **Branch:** `arena/fb6ce274-solve-me` · **Regra:** Round 4 (malha) só começa depois de a Round 3.1 estar aprovada.

###1. Fase A — as3 lacunas da auditoria estática
| Lacuna (auditoria) | Correção | Prova |
|---|---|---|
| Vazio `fillPolicy:'forbidden'` aceitava `protectedVoid:false` (espelho contraditório → criação aceita + mundo inválido) | `resolveOccupancy` recusa a contradição ANTES do DCEL; `protectedVoid` DERIVADO do `fillPolicy` (o occupancy é a fonte de verdade) | **R3.11**: `SPEC_INVALID`, `regionCount=0`, mundo válido; forma coerente continua a funcionar com espelho derivado |
| `proposeAlternatives([])`/`proposeFill({candidates:[]})` → `scored[0]` indefinido → exceção em caminho público | Guarda explícito: `alternatives:[]`, `coherent:false`, entropia finita zerada, `reason:'NO_CANDIDATES'`, sem mutação, sem proposta guardada | **R3.12**: resposta explícita nos dois caminhos, `worldVersion` intacto, `selectAlternative` também não lança |
| `proposal-only` proibia o assign direto mas não tinha ciclo de confirmação (propor sem concluir) | **`FillProposal{id, regionId, worldVersion, alternatives}`** guardada com o contexto (candidatos+voidContext); **`confirmFillProposal({proposalId, alternativeId})`**: existe a proposta? região existe? `forbidden`→**recusa absoluta**; `keep_open`→`KEPT_OPEN` sem mutação; **reavaliação do estado atual** (filosofia de `confirmConnectionProposal`); elegível+coerente? senão `PROPOSAL_STALE`; autoridade/no-op; **núcleo transacional partilhado** (`transactionalAssign` extraído do `assignMaterial`) → rollback ou commit atómico com `provenance` | **R3.13** (direto continua `VOID_PROPOSAL_ONLY`; confirmação efetiva `fill_sand` com proveniência+estratos+validação; id desconhecido→`NO_PROPOSAL`) · **R3.14** (mundo muda vizinha→água: `PROPOSAL_STALE`, snapshot e versão intactos, vazio continua proposta) · **R3.15** (`VOID_PROTECTED` absoluto para `fill_sand` E `keep_open`, sem mutação) |

###2. Fase B — preparação da geometria Round 4 (SEM malha)
- **`PlatformPlan` completo** (contrato + implementação): `layer`, `elevation{baseY,topY}`, `outerRing`, `holes` (via `getRegionHolesRingsXZ`), `areaSqMeters` passa a ser **LÍQUIDA** (exterior − furos), `outline` mantido como alias, `centroid` documentado como APENAS referência (**não é garantia de interior em côncavos**). Campos antigos mantidos — consumidores (kernel/D5) inalterados.
- **`src/wb20/meshContracts.ts`** (só tipos + estratégia, zero implementação): `PlatformMeshBuilder` + sub-construtores (`TopSurfaceBuilder`, `SideWallBuilder`, `StrataBandBuilder`, `UndersideBuilder`, `CollisionProxyBuilder`), `MeshData` puro (positions/indices/uvs/normais, independente de Three.js), `CollisionProxy` **nasce do footprint lógico com `overhangMeters:0`**, tabela de critérios de aprovação da Round 4 (área, anti-degenerado, furos, normais, silhueta, colisão, determinismo, visual).
- Estratégia documentada: Earcut/constrained (NUNCA leque do centroide), paredes com orientação DCEL (exterior CW/furo CCW — convenção do backend validada pelo caso donut), bandas por recorte, overhang só visual, água fora da1.ª prova.
- **Teste da preparação**: **R3.16** — donut com furo: `holes=1`, `areaSqMeters=84` (100−16), `elevation={0.5,2}`, `layer=0`, plano byte-idêntico em repetição; sólido sem furos `holes=[]` e área=16 (compat D5).

###3. Gates Round 3.1 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0,0 erros**
- `npx vitest run src/wb20/` → **68/68** (connection19 + wb20.test18 + wb20-03.test11 + integrity.test20),4 ficheiros
- `npm run test` → **233/234,21 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **915 ms, exit0**
- Smoke real (Chromium, dev :3001): `normal`/`conflict`/`chain` com `invariantes OK`, **0 erros de página**
- Testes existentes NÃO enfraquecidos; nenhuma mudança visual de comportamento (evidências Round 2 continuam corretas).

###4. Limitações descobertas nesta ronda
- O `centroid` do plano é computado do anel exterior — em polígonos côncavos pode cair FORA; a Round 4 não pode usá-lo como oráculo de interior (point-in-polygon/earcut obrigatórios).
- `equivalentSideMeters` passou a derivar da área líquida (comportamento idêntico sem furos).
- Confirmações de propostas ficam registadas num mapa do kernel (sem expiração) — para mundos longos pode acumular entradas; limite/ciclo de vida é decisão futura.
- `proposal.worldVersion` é diagnóstico; o detector real de obsolescência continua a ser a REAVALIAÇÃO (doutrina Q-002).

###5. Estado final Round 3.1
As3 lacunas fechadas com testes R3.11–R3.16; ciclo proposal-only completo (propor→escolher→reavaliar→confirmar transacionalmente); `PlatformPlan` pronto para construção independente; contrato do `PlatformMeshBuilder` fixado. **Round 4 (malha), editor, WFC e slots continuam NÃO iniciados** — aguardam aprovação desta ronda.

---

## CHECKPOINT WB20-03 · ROUND 3.2 — Fecho das últimas brechas (pós-revisão)

**Data:** 2026-12-12 · **Base:** revisão do dono sobre `97b92d9` (preparação aceite; malha NÃO autorizada). Três pontos corrigidos + duas questões documentadas.

###A. Ciclo de vida de `FillProposal` (falha 1 — reutilização)
- **Snapshots independentes e imutáveis**: `proposeFill` guarda duas cópias CONGELADAS — os candidatos de INPUT (com `material`, fonte da reavaliação) e as alternativas de RESULTADO (vista do designer) — mais a **ocupação INICIAL do alvo** (`initialOccupancy`). Adulterar o array original depois da proposta não afeta o guardado (objetos e array com `Object.freeze`).
- **Verificação do alvo na confirmação**: `sameOccupancy(atual, inicial)` — se a ocupação do alvo mudou por fora → `PROPOSAL_STALE` (o `worldVersion` continua só diagnóstico; a prova é o estado REAL, doutrina Q-002).
- **Consumo após confirmação bem-sucedida**: `KEPT_OPEN`, `NO_OP` e commit transacional de sucesso apagam a proposta e acrescentam o id a `consumedProposals`; falhas (stale/locked/void/conflicto) NÃO consomem — pode repetir-se a correção.
- **Reutilização bloqueada**: id já consumido → **`PROPOSAL_ALREADY_CONSUMED`** (distinto de `NO_PROPOSAL`, que é id nunca existente).
- **Provas**: **R3.17a** confirmar `fill_sand` → reutilizar o mesmo id com `fill_stone` → `PROPOSAL_ALREADY_CONSUMED`, snapshot e `worldVersion` idênticos, sem mutação · **R3.17b** adulteração externa (push + alteração de label) não muda o snapshot congelado; confirmação segue a usar `fill_sand` guardado.

###B. Coerência do material no `PlatformPlan` (falha 2)
- `WorldKernel.planPlatform` passa **`materialOf(regionId)`** (ocupação LÓGICA ATUAL) explicitamente; sem ocupação sólida → **`REGION_NOT_SOLID`**; região inexistente → **`REGION_NOT_FOUND`** (literais — narrowing tipado via `PlanPlatformFailure`).
- `PlatformPlan` ganhou o campo **`material`** — o plano deixa de depender de `semanticFamily` (que pode ficar desatualizado após `assignMaterial`/confirmação; continua registrado como espelho, mas NÃO é fonte do plano).
- `planPlatform()` (função): sem `options.material` e família não-sólida → **`REGION_NOT_SOLID`** — **o fallback silencioso `'grass'` para vazio foi REMOVIDO**.
- **Provas**: **R3.18** relva → `assignMaterial(sand)` → plano com `material:'sand'` + estratos de areia (a família podecontinuar 'grass' — o plano ignora-a) · **R3.19** vazio proposal-only → `REGION_NOT_SOLID` (e `nao-existe` → `REGION_NOT_FOUND`) → confirmar `fill_sand` → plano com areia.

###C. Contrato de colisão (fragilidade de contrato)
- **`CollisionSource = Pick<PlatformPlan, 'regionId'|'layer'|'elevation'|'outerRing'|'holes'>`** — o `CollisionProxyBuilder` já NÃO RECEBE `overhangMeters`, `strata`, `centroid` nem mais nada que possa expandir a colisão: o TIPO impõe a separação (antes só o comentário).

###D. Semântica vertical (documentada — sem alterar valores)
- Duas grandezas **independentes**: (1) **colisão** = `elevation{baseY,topY}` × footprint (com furos); (2) **profundidade visual dos estratos** = `Σ strata[].thicknessMeters` (grass 4.0 / dirt 3.6 / sand 3.6 / stone 3.0) desenhada para baixo de `topY`, podendo exceder `topY−baseY` (pilha padrão 0→1) — bandas abaixo de `baseY` são **apenas visuais** (underside sem colisão). Recomendação: manter as duas grandezas separadas (ilha com base rochosa profunda sem colisão artificial). Documentado em `meshContracts.ts`.

###E. Critério de furos (fortalecido)
- Critério de aprovação da Round 4: **Σ área(triângulos ∩ furos) = 0 (ε)** — a ÁREA TODA do furo tem de estar livre (centro livre é insuficiente) e a soma dos triângulos = área LÍQUIDA.

###F. Gates Round 3.2 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0, 0 erros**
- `npx vitest run src/wb20/` → **72/72** (connection19 + wb20.test18 + wb20-03.test11 + integrity.test24), 4 ficheiros
- `npm run test` → **237/238, 21 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **994 ms, exit0**
- Smoke real (Chromium, dev :3001): `normal`/`conflict`/`chain` com `invariantes OK`, **0 erros de página**
- Testes R3.1–R3.19 existentes NÃO enfraquecidos.

###G. Limitações desta ronda
- `consumedProposals` cresce com o uso (junto com as propostas em aberto) — ciclo de vida/expiração é decisão futura.
- `semanticFamily` continua a poder ficar desatualizado por desenho (é espelho legado) — o plano e a confirmação já não dependem dele; migrar/remover é decisão de ronda futura.
- A reavaliação usa os candidatos CONGELADOS da proposta (contexto original) — se o designer quiser avaliar novos candidatos, cria-se UMA NOVA proposta (ciclo explícito).

###H. Estado final Round 3.2
Reutilização de propostas bloqueada e provada; plano coerente com a ocupação atual; contrato de colisão imposto pelo tipo; semântica vertical e critério de furos documentados. **Round 4 (malha), editor, WFC e slots continuam NÃO iniciados** — aguardam a revisão desta entrega.

---

## CHECKPOINT WB20-03 · ROUND 3.2.1 — Imutabilidade profunda de FillProposal

**Data:** 2026-12-12 · **Base:** auditoria do dono sobre `3bf4b19` (Round 3.2 aprovada em4 pontos; pendente só esta micro-correção antes de fechar a fase).

###1. A brecha (encontrada na revisão)
`Object.freeze({ ...a })` congelava apenas o objeto exterior de `Alternative` — os **três arrays internos** (`hardViolations`, `satisfiedRules`, `violatedRules`) ficavam partilhados com o objeto devolvido e **mutáveis**: `proposal.alternatives[0].hardViolations.push(...)` alterava o snapshot. Não dava para reutilizar a proposta (a confirmação usa os candidatos congelados), mas quebrava o contrato de imutabilidade recém-estabelecido.

###2. A correção
- **`freezeAlternativeDeep(a)`** (WorldKernel): cópia independente do objeto + dos **três arrays copiados e congelados** — nada partilhado com o resultado vivo.
- O array exterior de `proposal.alternatives` continua congelado; **a decisão apresentada ao designer É o mesmo snapshot** — `proposeFill` devolve `alternatives: frozenAlternatives` (e o relatório `propose_fill` também), em vez do resultado vivo.
- **Tipos reforçados**: `Alternative.hardViolations/satisfiedRules/violatedRules` → `readonly string[]`; `CoAuthorResult.alternatives`, `OperationReport.alternatives` e parâmetro de `selectAlternative` → `readonly Alternative[]` — a estrutura agora IMPIDE a mutação a nível de tipo (nenhum consumidor mutava; único push era o interno do scoring, em arrays locais antes do freeze).
- **Comportamento da confirmação e transacionalidade: NÃO alterado.**

###3. Prova — R3.20
- Proposta criada → alternativa `fill_sand`: objeto exterior +3 arrays + array exterior **todos** `Object.isFrozen === true`; alternativa devolvida é a **mesma referência** (`toBe`) do snapshot.
- Tentativas de adulteração (`push('FORJADO')`, `splice`, `length = 0`) → arrays e decisão **idênticos** ao antes (comparação por cópia), proposta continua presente.
- Confirmação seguinte funciona: `fill_sand` → `ok`, material `sand`, `validate()` OK.

###4. Gates Round 3.2.1 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0, 0 erros**
- `npx vitest run src/wb20/` → **73/73** (connection19 + wb20.test18 + wb20-03.test11 + integrity.test25)
- `npm run test` → **238/239, 21 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **1.15 s, exit0**
- Smoke real (Chromium, dev :3001): `normal`/`conflict`/`chain` com `invariantes OK`, **0 erros de página**

###5. Estado final Round 3.2.1
Imutabilidade profunda provada e imposta por tipo; Round 3.2 fecha com os4 pontos aprovados + esta micro-correção. **Round 4 (malha) continua NÃO autorizada** — aguarda decisão do dono após esta entrega. Objetivo da próxima fase (registrado pelo dono): plataforma com **volume, contorno, espessura, identidade visual e geometria que pertença ao mundo**, sem destruir a lógica espacial construída.

---

## CHECKPOINT WB20-03 · ROUND 4.1 — Superfície superior (1.ª responsabilidade)

**Data:** 2026-12-12 · **Autorização:** dono — Round 4 aprovada com regra: "construir a geometria respeitando a arquitetura desde o primeiro momento"; sequência (1) superfície → (2) paredes → (3) estratos → (4) base → (5) colisão → (6) validação visual; **uma responsabilidade de cada vez**. Esta ronda entrega APENAS o ponto (1).

###1. Triangulação própria — `src/wb20/triangulation.ts`
- **Ear-clipping** ("orelhas") sobre o polígono mesclado — **NUNCA leque do centroide** (prova R4.2: no côncavo em C o centróide do anel cai FORA, na escavação — um leque teria falhado; a área total fica coberta na mesma).
- **Furos por ponte visível (keyhole)**: cada furo é ligado ao anel por uma diagonal interna escolhida por busca EXAUSTIVA determinística (visibilidade = sem cruzar nenhuma aresta do anel atual + de todos os furos; ponto médio fora do próprio furo e dos restantes; empates por distância → índices). O furo percorre orientação OPOSTA ao exterior; o caminho de volta repete **M e V** (caminho zero-largura).
- **Determinístico**: mesma geometria → mesmos vértices e índices (segunda execução `toEqual`). **Zero dependências externas** (doutrina: nada de cópias de bibliotecas sem revisão de licença).
- Normalização: exterior com área assinada positiva, furos negativa (independente da convenção do DCEL — externo CW do donut é invertido automaticamente).
- Progresso garantido nunca trava: orelha limpa → emite; sem orelha → pior-tripla (emite se positiva) ou remove vértice achatado (área ~0).

###2. `src/wb20/topSurfaceBuilder.ts` (contrato `TopSurfaceBuilder`)
- `PlatformPlan` → `TopSurfaceData`: positions (y = `elevation.topY` em TODOS os vértices), indices com **wind corrigido triângulo a triângulo para normal +Y**, uvs planares pelo bounding box do exterior, normals (0,1,0), `triangleCount`.
- Sem rendering/Three.js — adaptador futuro converte para BufferGeometry.

###3. Provas — `src/wb20/topSurface.test.ts` (R4.1–R4.5),5 formas próprias
| Teste | Prova |
|---|---|
| **R4.1** | triângulo, quadrilátero, pentágono, C côncavo, donut (unitário): Σ áreas == esperada (1e-6), zero degenerados, índices múltiplos de3, determinismo |
| **R4.2** | centróide do C **FORA** do polígono (leque falharia) + área total coberta + vértices todos dentro |
| **R4.3** | donut: **Σ área(triângulos ∩ furo) < 1e-6** (recorte Sutherland–Hodgman do triângulo pelo furo convexo — não é o teste do centro), Σ == **84** (100−16), vértices nunca estrito-interior do furo |
| **R4.4** | cadeia REAL DCEL→`planPlatform`→`buildTopSurface` para as5 formas (regiões espaçadas — o DCEL rejeita sobreposição): bateria completa (topY, normais +Y, UVs finitos, anti-degenerado, Σ==`plan.areaSqMeters`, fronteiras com tolerância float32) + determinismo ponta-a-ponta byte-a-byte |
| **R4.5** | instância do contrato `topSurfaceBuilder.build` sobre donut real: contagem, área e intersecção-de-área com o furo (tolerância float321e-3) |

###4. Bugs encontrados e corrigidos PELAS provas (a bateria funciona)
1. **Ponte sem duplicar `V`**: o caminho de volta ia a `V+1` — cunha `(V, M, V+1)` fora do polígono; donut dava **69 em vez de84** (exatamente o triângulo da cunha, área15). Corrigido keyhole `… V → M → furo → M → V → V+1 …`.
2. Contagem `≥2` errada para triângulo (n−2 = **1**).
3. Vértices float32 arredondavam para fora da aresta float64 → fronteira com tolerância `distToRing ≤1e-4`.
4. Formas base colidiam no DCEL (TRI ±3 em volta de (0,0) sobrepunha C e donut) → espaçamento no R4.4.

###5. Gates Round 4.1 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0, 0 erros**
- `npx vitest run src/wb20/` → **78/78** (connection19 + wb20.test18 + wb20-03.test11 + integrity.test25 + topSurface.test5)
- `npm run test` → **243/244, 22 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **957 ms, exit0**
- Smoke real (Chromium, dev :3001): `normal`/`conflict`/`chain` com `invariantes OK`, **0 erros de página**

###6. Limitações conhecidas (Round 4.2+)
- Ponte por busca exaustiva O(V²·arestas) — escala de prova (dezenas de vértices) sem problema; otimização só se justificar com geometrias grandes.
- O teste de intersecção-de-área usa recorte por polígono **CONVEXO** (furos de prova são convexos); furo côncavo exigirá interseção polígono–polígono completa na validação final.
- Vértices de ponte ficam duplicados na malha (normal e desejável — costura/UV).
- Caminhos de emergência do ear-clip (pior-tripla/remoção) não são exercidos por entradas válidas — as provas de área guardam a regressão.
- Ainda NÃO existe: paredes, estratos, base, colisão própria, adaptador para BufferGeometry e capturas visuais — pontos (2)–(6) da sequência do dono.

###7. Estado final Round 4.1
Superfície superior construída A PARTIR do `PlatformPlan`, com triangulação própria que passa as5 formas de prova e a bateria geométrica (área = exterior−furos, zero degenerados, intersecção-de-área nula com furos, normais +Y, determinismo). **Próxima ronda (4.2): paredes laterais — volume real, orientação correta e continuidade**, na sequência definida pelo dono.

---

## CHECKPOINT WB20-03 · ROUND 4.1.1 — Robustez geométrica da triangulação

**Data:** 2026-12-12 · **Base:** revisão do dono sobre `85fb0bf` (aprovação condicionada:3 pontos antes da Round 4.2). Princípio do dono preservado: **"não precisamos de abandonar o Ear Clipping — precisamos de provar os seus limites e torná-los explícitos… um algoritmo que nunca mente sobre a geometria que conseguiu construir."**

###1. Falha explícita na ligação de furos (ponto do dono)
- **ANTES**: `if (!bridge) continue;` — ignorava o furo e triangulava por cima (superfície mentirosa).
- **AGORA**: `triangulatePolygonWithHoles` devolve união discriminada:
  `TriangulationSuccess {ok:true, vertices, indices}` |
  `TriangulationFailure {ok:false, reason: 'INVALID_INPUT'|'BRIDGE_NOT_FOUND'|'EARCLIP_IMPOSSIBLE', explain, vertices=EXTERIOR ORIGINAL, indices=[]}`.
- `BRIDGE_NOT_FOUND`: nenhuma ponte visível (ex.: furo FORA do exterior — o teste do ponto médio "dentro do anel" é obrigatório nas duas passagens) → **nenhum triângulo emitido, geometria original preservada, nada preenchido**.
- Validação upfront (`INVALID_INPUT`): <3 vértices distintos, área nula (exterior/furo), furo a cruzar o exterior, furo a cruzar outro furo.
- Pontes calculadas sobre cópia de trabalho; qualquer falha descarta-a e devolve o original — **nunca mescla parcial**.

###2. Ear clipping sem triângulos de emergência (ponto do dono)
- **REMOVIDO** o caminho que emitia a "melhor tripla" sem provar orelha, e a remoção arbitrária de vértices (alterava a região coberta).
- Ciclo novo: **orelha PROVADA** (convexa + sem vértices estritamente dentro) → emite; senão **remoção SEGURA** (só: ponto duplicado consecutivo OU vértice colinear ESTRE os vizinhos — nenhuma altera a região coberta); senão **`EARCLIP_IMPOSSIBLE`** (falha explícita).
- Progresso ≠ validade: cada iteração remove exatamente1 vértice (emissão ou remoção segura) — termina sempre; e só termina com triângulos provados ou uma falha.
- `TopSurfaceBuilder` propaga: lança `Error` com `reason` identificável (`/BRIDGE_NOT_FOUND/`, `/INVALID_INPUT/`) — nunca malha parcial.

###3. Bateria ampliada (ponto do dono)
| Teste | Formas/casos |
|---|---|
| **R4.6** | **convexo assimétrico** (lados/ângulos diferentes), **côncavo multi-reentrância** (U+poste,2 reentrâncias), **furo deslocado ao canto**, **dois furos** — bateria completa + determinismo |
| **R4.7** | **orientações invertidas**: exterior revertido, exterior+furos revertidos, donut totalmente revertido — mesma área, determinístico (o donut CW do backend já era um caso invertido nativo) |
| **R4.8** | **falhas explícitas**: <3 vértices, colineares, bowtie (área nula), furo a cruzar exterior → `INVALID_INPUT` com geometria original (`vertices` intactos, `indices:[]`); **furo fora → `BRIDGE_NOT_FOUND`, zero triângulos**; builder lança `Error(/BRIDGE_NOT_FOUND/)` e `Error(/INVALID_INPUT/)` |
| **bateria ganhou** | **sobreposição par-a-par ≈0** (recorte A∩B triângulo-a-triângulo) em TODOS os níveis — unitário (1e-6) e malha kernel (1e-3 float32) |

Critérios de aceitação todos cobertos: Σ==líquida · zero degenerados · ∩furos nula · fora-do-exterior não · **sem sobreposição** · normais +Y · determinismo · **falhas explícitas**.

###4. Gates Round 4.1.1 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0, 0 erros**
- `npx vitest run src/wb20/` → **83/83** (connection19 + wb20.test18 + wb20-03.test11 + integrity.test25 + topSurface.test10)
- `npm run test` → **248/249, 22 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **992 ms, exit0**
- Smoke real (Chromium, dev :3001): `normal`/`conflict`/`chain` com `invariantes OK`, **0 erros de página**
- Os testes R4.1–R4.5 originais continuam verdes (não enfraquecidos — só reescritos para a união `ok`).

###5. Limitações explícitas (o algoritmo diz onde chega)
- `EARCLIP_IMPOSSIBLE` é o caminho de segurança para entradas que violam o teorema das duas orelhas em vírgula-flutuante (auto-interseções com área não-nula não construídas como caso de teste — o bowtie de área nula é apanhado antes, em `INVALID_INPUT`); não exercitado por entradas válidas, como previsto pelo teorema.
- Ponte por busca exaustiva O(V²·arestas) — escala de prova; interseção par-a-par O(T²) com recorte convexo — dezenas de triângulos.
- Teste de ∩furos assume furos convexos (os de prova são); furo côncavo exigirá interseção polígono–polígono na validação final da Round 4.
- Continua NÃO implementado: paredes, estratos, underside, colisão, adaptador BufferGeometry, capturas visuais (itens2–6 da sequência).

###6. Estado final Round 4.1.1
A triangulação **nunca ignora um furo, nunca emite triângulos não provados e nunca esconde uma falha** — limites tornados explícitos em tipos, erros e testes. Aguarda revisão do dono antes da **Round 4.2 (paredes laterais)**.

---

## CHECKPOINT WB20-03 · ROUND 4.1.2 — Validação topológica de entrada

**Data:** 2026-12-12 · **Base:** revisão do dono sobre `dd026ad` (aprovação condicionada:3 lacunas na validação ANTES da Round 4.2). Ordem do dono: validar TOPOLOGIA antes de qualquer área, orientação ou ponte — e não trocar rigor por velocidade.

###1. Contornos auto-intersectados (lacuna1)
- **`hasSelfIntersection(ring)`**: pares de arestas NÃO ADJACENTES (exclui vizinhas e o par de fecho) — cruzamento próprio, sobreposição colinear ou **contacto** (vértice de uma aresta sobre a outra) → inválido.
- Aplica-se ao **exterior e a cada furo** → `INVALID_INPUT` "auto-intersectado…", `indices: []`, geometria original preservada.
- Fecha o caso que a validação de área NÃO apanhava: **polígono auto-intersectado com área assinada ≠ 0** (prova: "flor de lis" [(0,0),(4,0),(1,2),(4,4)] — shoelace = 4, rejeitado).

###2. Coordenadas não finitas (lacuna2)
- **Primeira validação de todas**: `Number.isFinite` em TODOS os vértices do exterior e de cada furo, ANTES de dedupe/área/orientação/ponte → `INVALID_INPUT` "coordenada não finita… (NaN ou Infinity)".
- Provas: NaN no exterior, `Infinity` no furo #0, e `buildTopSurface` lança `Error(/INVALID_INPUT/ · /não finita/)` — nunca chega ao Ear Clipping.

###3. Contenção e relações entre furos (lacuna3)
Validação de anéis por ordem determinística:
1. **furo ↔ exterior**: vértice NA fronteira → "tem de estar estritamente dentro"; aresta a cruzar → "cruza o anel exterior"; **totalmente fora → cai no estágio de ponte → `BRIDGE_NOT_FOUND`** (R4.8 preservado);
2. **furo ↔ furo**: arestas cruzam → "sobrepostos"; vértice-do-outro na fronteira → "tocam-se"; contenção total (nas duas ordens) → "**aninhados — aninhamento não suportado**";
3. **ponte nunca atravessa furo algum**: passe ÚNICO com checks obrigatórios (ponto médio dentro do anel, fora do próprio furo e fora de QUALQUER outro furo, inclusive na fronteira) — o passe "relaxado" foi **removido**.
- `edgeBlocks` colinear corrigido: sobreposição só conta com **comprimento positivo** (midpoint-betweenness) — contacto fim-a-fim entre anéis distintos é legítimo e NÃO é confundido com sobreposição.

###4. Testes — R4.9 (R4.1–R4.8 PRESERVADOS,14/14 no ficheiro)
| Caso adversarial | Resultado provado |
|---|---|
| auto-interseção exterior **área ≠ 0** + auto-interseção em furo | `INVALID_INPUT` "auto-intersectado", `indices:[]`, `vertices` = original |
| NaN no exterior / `Infinity` no furo / NaN ao builder | `INVALID_INPUT` "não finita" (com localização), builder lança |
| furo tocando a fronteira do exterior | `INVALID_INPUT` "toca o anel exterior" |
| furos aninhados (A⊄B e ordem invertida) | `INVALID_INPUT` "aninhados" nas duas ordens |
| furos sobrepostos (arestas cruzam) / só tocam num canto | `INVALID_INPUT` "sobrepostos" / "tocam-se", `indices:[]` |
| controlo positivo: furos disjuntos válidos | avança (`ok:true`) |

Critérios mantidos: conservação da área líquida · zero degenerados · zero sobreposição · ∩furos nula · normais +Y · determinismo · falhas explícitas sem malha parcial.

###5. Gates Round 4.1.2 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0, 0 erros**
- `npx vitest run src/wb20/` → **87/87** (connection19 + wb20.test18 + wb20-03.test11 + integrity.test25 + topSurface.test14)
- `npm run test` → **252/253, 22 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **1.03 s, exit0**
- Smoke real (Chromium, dev :3001): `normal`/`conflict`/`chain` com `invariantes OK`, **0 erros de página**

###6. Limitações explícitas
- `EARCLIP_IMPOSSIBLE` continua não exercitado por entradas válidas (teorema das duas oresthas) — caminho de segurança documentado.
- Furo totalmente fora continua a falhar como `BRIDGE_NOT_FOUND` (não `INVALID_INPUT`) para preservar o contrato R4.8 — a falha é igualmente explícita e sem triângulos.
- Interseção polígono–polígono completa (furos côncavos) continua adiada para a validação final da Round 4.
- Ponte O(V²·arestas) e par-a-par O(T²) — escala de prova.

###7. Estado final Round 4.1.2
A entrada agora é validada em TOPOLOGIA completa: simplicidade, finitude e relações de contenção — **só geometria suportada e comprovada chega ao Ear Clipping**. Aguarda revisão do dono antes da **Round 4.2 — exclusivamente paredes laterais** (o dono lembrou: paredes que ACOMPANHEM os contornos reais — reentrâncias, segmentos aproximando curvas e furos — não uma caixa debaixo da superfície).

---

## CHECKPOINT WB20-03 · ROUND 4.1.3 — Fecho da validação de contactos topológicos

**Data:** 2026-12-12 · **Base:** `bd7c976` (revisão do dono:1 brecha topológica + auditoria de pontes + ordem/documentação). Micro-round — sem alteração de arquitetura da triangulação.

###1. A brecha (encontrada na revisão)
Na validação **furo ↔ exterior** só se testavam: vértice-do-furo na fronteira exterior + `edgeBlocks()` (cruzamento/sobreposição entre arestas). **Faltava o caso inverso**: um **vértice do EXTERIOR pousado no interior de uma aresta do furo** — contacto pontual SEM cruzamento próprio, que `edgeBlocks()` não deteta (o produto dos sinais num extremo é zero). Passava geometria cujo furo toca a fronteira exterior num único ponto — relevante em contornos côncavos/irregulares.

###2. Correção aplicada
- **Validação SIMÉTRICA completa (5a)**: (i) vértice-do-furo na fronteira exterior; (ii) **NOVO: vértice-do-exterior na fronteira do furo** (`pointRelation(v, h) === 'on'`); (iii) cruzamentos entre arestas; (iv) sobreposições colineares de comprimento positivo. Qualquer contacto entre fronteiras → `INVALID_INPUT` — funciona para convexos, côncavos e irregulares (regra genérica, não o exemplo).
- **Auditoria de `findBridge()` (2)**: novo teste de **grazing** — vértice de QUALQUER fronteira no INTERIOR da ponte bloqueia o par (contacto pontual indevido); os **extremos M e V continuam legítimos** (pontos de ligação da ponte: `samePoint` isenta-os). Passe único mantido: ponte não atravessa o exterior nem furo algum (ponto médio dentro do anel, fora do próprio furo e fora de qualquer outro).
- **Ordem e documentação (3)**: sequência real reorganizada E documentada com precisão — `1) finitas (raw) →2) cópias preparadas (dedupe, sem tocar no original) → 3) SIMPLICIDADE (hasSelfIntersection) ANTES da orientação e ANTES da área → 4) orientação + área → 5a) furo↔exterior → 5b) furo↔furo → pontes → ear clipping`. O comentário já não afirma o que o código não faz. Nota: a auto-intersecção é independente da orientação (reversão não muda cruzamentos) — por isso pode correr antes.

###3. Testes — R4.10 (R4.1–R4.9 PRESERVADOS,17/17 no ficheiro)
| Caso | Prova |
|---|---|
| ponta de escavação U pousada no **interior** da aresta do furo (a brecha) | `INVALID_INPUT`, explain com "toca o anel exterior" + "vértice exterior", `indices:[]`, `vertices` = original |
| o **mesmo caso com orientações invertidas** (exterior e furos revertidos) | idêntica recusa, `indices:[]`, `vertices` = original revertido |
| contacto tangencial **vértice-a-canto** (ponta = canto do furo) | `INVALID_INPUT` "toca o anel exterior", sem triângulos |
| **controlo válido**: mesmo U com furo sem contacto | bateria completa (área29 = 33−4, ∩furos, sobreposição) + determinismo |
| **regressão de pontes**: donut clássico pós-correção | bateria completa + determinismo |

Comentário do bowtie no R4.8 corrigido (a SIMPLICIDADE passou a ser verificada antes da área — a recusa continua `INVALID_INPUT`).

###4. Limites da micro-round respeitados
Ear Clipping intocado · `TriangulationResult` intocado · `PlatformPlan` intocado · `TopSurfaceBuilder` intocado · paredes/estratos/underside/colisão/editor/WFC intocados.

###5. Gates Round 4.1.3 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0, 0 erros**
- `npx vitest run src/wb20/` → **90/90** (connection19 + wb20.test18 + wb20-03.test11 + integrity.test25 + topSurface.test17)
- `npm run test` → **255/256, 22 ficheiros** — falha única = `system3` baseline (intocada)
- `npm run build` → **980 ms, exit0**
- Smoke real (Chromium, dev :3001): `normal`/`conflict`/`chain` com `invariantes OK`, **0 erros de página**

###6. Limitações restantes
- `EARCLIP_IMPOSSIBLE` continua não exercitado por entradas válidas (teorema das duas oresthas) — caminho de segurança documentado.
- Furo totalmente fora do exterior continua a falhar como `BRIDGE_NOT_FOUND` (contrato R4.8) — igualmente explícito e sem triângulos.
- Interseção polígono–polígono completa (furos côncavos) continua adiada para a validação final da Round 4.
- Ponte O(V²·arestas) + grazing O(V·arestas) e par-a-par O(T²) — escala de prova.

###7. Estado final Round 4.1.3
**Contactos topológicos fechados e demonstrados por testes** (não só documentados): qualquer contacto furo↔exterior é `INVALID_INPUT` com geometria original e sem triangulação parcial; as pontes continuam a funcionar (provas verdes). Aguarda revisão do dono antes da **Round 4.2 — exclusivamente paredes laterais**.

---

## CHECKPOINT WB20-03 · ROUND 4.2 — CONSTRUÇÃO GEOMÉTRICA DAS PAREDES LATERAIS

**Data:** 2026-12-12 · **Base:** `dc59f69` (4.1.3 revista/aprovada) · **Âmbito:** exclusivamente `SideWallBuilder`. A plataforma deixa de ser um desenho2D: passa a ter VOLUME lateral real — a primeira camada do sólido3D que servirá o World Builder.

###1. Arquitetura implementada
- **`src/wb20/sideWallBuilder.ts`** (NOVO): `SideWallBuilder.build(plan): SideWallData` — o contrato de `meshContracts.ts` deixou de ser só tipos. Geometria pura (positions/indices/uvs/normals + `ringCount`), zero dependência de engine.
- **Algoritmo**: para cada segmento A→B de CADA anel (`outerRing` + cada furo) →4 vértices (A/B a `topY`, A/B a `baseY`) +2 triângulos. O número, posição e orientação dos segmentos resultam dos anéis reais — nunca caixa, nunca bounding box, nunca parede única, furos nunca preenchidos. Cada anel produz a sua própria sequência de paredes.
- **Consumidores**: nenhum existia (só o tipo `PlatformMeshResult.sides`) — zero impacto em sistemas anteriores.
- **Separador de visualização**: `src/Wb20MeshPreview.tsx` + gate em `App.tsx` (`?wb20=1&mesh=<shape>`) — cena three.js construída com os construtores REAIS (`buildTopSurface` + `buildSideWalls`), materiais `FrontSide` (winding invertido seria visível em vez de escondido). O visualizador de topologia2D (`?wb20=1&scenario=…`) ficou intacto.

###2. Decisões geométricas (as críticas)
| Decisão | Regra |
|---|---|
| **Orientação/DCEL** | Normais para FORA do sólido: exterior → ar, furo → vazio. Regra unificada: **material à direita do percurso** (convenção DCEL: exterior CW / furo CCW). Anéis chegam com orientações variadas → `materialRight` é calculado por PAPEL do anel × área assinada e o **winding + normal viram juntos na EMISSÃO** — o `PlatformPlan` original nunca é modificado. |
| **Winding** | `materialRight` → triângulos `(B_topo, A_topo, A_base)`/`(B_topo, A_base, B_base)` (normal = esquerda do percurso); caso contrário, invertido. Provado por sonda: `m − ε·n` = material, `m + ε·n` = fora do sólido, em TODAS as faces. |
| **Cantos** | Segmentos retos, sem suavização, sem curvas inventadas. Normal PLANA por segmento (canto duro); os vértices de canto partilham posição EXATA entre segmentos contíguos (float32 idêntico) → continuidade sem fendas. |
| **UVs** | `u` = comprimento acumulado em metros desde o início do anel (contínuo canto a canto; costura só no fecho), `v` =0 na base e `topY−baseY` no topo (escala métrica). Finitas e determinísticas. |
| **Estrutura** | Dois passes (contagem → alocação única → emissão), determinística. Segmento de comprimento ~0 (duplicado consecutivo) não é segmento — ignorado e documentado. |
| **Falhas** | Entrada estruturalmente impossível → **throw explícito** (exterior/furo <3 vértices, coordenada não finita, área nula, `topY ≤ baseY`) — nunca malha parcial em silêncio. |

###3. Testes — R4.11 (`src/wb20/sideWall.test.ts`,11 its) — OS12 CRITÉRIOS DO DONO
`verify()` prova em CADA caso válido: (1) finitude total · (2)(3) y ∈ {topY, baseY} · (4) sem triângulos degenerados (>1e-9) · (5) normal armazenada ≈ normal do winding (dot>0.999) · (6) **sonda de material** por face (inward=sólido, outward=ar/vazio) · (7) `ringCount = 1 + furos` · (8) **cobertura total**: multiconjunto de arestas de topo == arestas de TODOS os anéis (sem omissões nem duplicações) + grau2 em cada canto (fecho contínuo) · (9) determinismo byte-a-byte (2 construções) · (10) plano NÃO alterado (`structuredClone`) · (11) buffers coerentes (ranges, tamanhos, índices) · (12) UVs: Δu == comprimento do segmento, v coerente.

| Bloco | Casos |
|---|---|
| **A básicas** | triângulo, quadrilátero assimétrico, pentágono irregular |
| **B côncavas** | C, U, multi-reentrância |
| **C furos** | central, deslocado, dois disjuntos, **orientações invertidas** (exterior/furo/ambos/donut revertido) + prova explícita: normal do furo aponta para o VÁZIO (+x), exterior para o AR (−x) |
| **D verticais** | topY5, baseY−3, espessa fina0.75, furo+altura10.5 |
| **E adversariais** | aresta0.02 vs6, canto agudo, reentrância profunda, duplicado consecutivo (defensivo), **inválidas → throw** (`mínimo 3`/`não finita`/`área nula`/`elevação inválida`), instância do contrato |
| **R4.1–R4.10** | **preservados integralmente** — topSurface17/17 verdes |

###4. Validação visual (REGISTA-SE SEPARADO do teste unitário)
- **Executado**: `tools/capture-wb20-mesh.mjs` —5 cenários reais no dev :3001, CADA captura verificada por: `window.__wb20mesh` (contagens reais), **fração de pixels ≠ fundo medida no canvas WebGL** e0 `pageerror`.
- **Resultados medidos**: irregular (top3/side10/ring1,21.2%) · côncava U (6/16/1,26.6%) · furo (8/16/2,27.0%) · multi-furos (14/24/3,22.2%) · alturas (4/16/2,12.1%) — os triângulos laterais =2×segmentos EXATOS em todos.
- **Inspecionadas qualitativamente** (2 imagens abertas): furo com paredes internas visíveis, alturas distintas, sem faces em falta (`FrontSide`).
- **NÃO executado**: medição em hardware Intel UHD620 (não alegada), testes manuais de interacção.

###5. Gates Round 4.2 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0,0 erros**
- `npx vitest run src/wb20/` → **101/101** (connection19 + wb20.test18 + wb20-03.test11 + integrity25 + topSurface17 + **sideWall11**)
- `npm run test` → **266/267,23 ficheiros** — falha única = `system3` baseline (**inalterada vs estado anterior266/267**)
- `npm run build` → **1.09 s, exit0**
- Smoke real (Chromium, dev :3001): `normal`/`conflict`/`chain` com `invariantes OK`, **0 erros de página**
- Capturas visuais: **5/5** com medição de pixels (§4)

###6. Ficheiros alterados
| Ficheiro | Estado |
|---|---|
| `src/wb20/sideWallBuilder.ts` | NOVO — construtor |
| `src/wb20/sideWall.test.ts` | NOVO — R4.11 (11 its) |
| `src/wb20/Wb20MeshPreview.tsx` | NOVO — preview3D (validação visual) |
| `src/App.tsx` | gate `&mesh=` (3 linhas; `?wb20=1` sem `mesh` inalterado) |
| `tools/capture-wb20-mesh.mjs` | NOVO — captura verificada |
| `docs/.../evidence/wb20-10…14-mesh-*.png` | NOVO —5 capturas |
| `docs/.../03-ESTADO-E-CHECKPOINTS.md` | este checkpoint |

###7. Limitações desta Round
- Sem overhang, estratos, underside, colisão, editor, WFC (Round4.3+ — NÃO antecipados).
- O construtor NÃO valida topologia do plano (pertence à triangulação/validação já existente) — assume plano validado; valida apenas o estrutural impossível.
- Normais planas por segmento (sem suavização de cantos — decisão); costura de `v` na origem do anel (convención UV).
- Adaptador de rendering para BufferGeometry continua "futuro" — o preview usa os buffers diretamente como ferramenta de validação.
- Escala: O(segmentos) tempo, memória proporcional — adequado a provas, sem otimizações de lote.

###8. Estado final Round 4.2
**A plataforma tem agora volume lateral correto**: paredes que seguem os contornos reais (convexos, côncavos, reentrâncias, furos, alturas variadas), orientação matematicamente provada, UVs contínuas, geometria determinística e separação geometria-visual/ocupação-lógica preservada (nenhum byte do `PlatformPlan` ou DCEL tocado). Aguarda revisão do proprietário. **Round4.3 (estratos) NÃO iniciada.**

---

## CHECKPOINT WB20-03 · ROUND 4.2.1 — ROBUSTEZ E INTEGRIDADE (paredes)

**Data:** 2026-12-12 · **Base:** `21930a9` (auditoria conceptual publicada) · **Âmbito:** as duas correções de robustez do4.2 + testes que identificam o limite das paredes duplicadas + documentação honesta dos limites. **Sem alterações de arquitetura.**

**Nota de sequência (proprietário):** a sequência do projeto foi SUBSTITuíDA — estratos saem do calendário imediato; após o fecho do4.2 vem **4.3 Conexões geométricas** (ver `05-ROTEIRO-VERTICAL-SLICE.md`). O marco de engenharia passa a ser a **vertical slice jogável**.

###1. Correções de robustez
| Problema (do proprietário) | Correção |
|---|---|
| **Alturas inválidas**: `Infinity > x` é verdade — a comparação `topY > baseY` deixava passar `topY=Infinity`/`baseY=−Infinity` (NaN já era apanhado de raspão) | `sideWallBuilder.ts`: **finitude ANTES da comparação** — `!Number.isFinite(topY) \|\| !Number.isFinite(baseY)` → throw `elevação não finita (topY=…, baseY=…)`. |
| **Erros de WebGL**: ecrã preto sem explicação | `Wb20MeshPreview.tsx`: painel VISÍVEL `data-testid="webgl-error"` — "WebGL indisponível — preview3D não pôde ser criado", com o detalhe do erro, aviso de que a validação visual NÃO foi executada e nota de que os testes geométricos não dependem de WebGL. `__wb20mesh.error` continua exposto para os scripts de captura falharem explicitamente. |

###2. Teste que IDENTIFICA as paredes duplicadas (R4.12, `sideWall.test.ts`)
"Dois quadros colados partilham a aresta x=4": prova que **AMBAS as malhas extrudem a aresta partilhada** e que as normais são **opostas (dot < −0.99, +x vs −x)** — duas paredes costas-costas onde uma estrutura unida não deveria tê-las.
- O teste **deteta e documenta** o limite — **NÃO o corrige** (a costura é Round4.3).
- Comentário no teste: quando a costura existir, ESTE TESTE MUDA para exigir UMA única parede (falhará de propósito, sinal de progresso).
- **Continuidade entre peças continua NÃO demonstrada** — registado como limite, não fingido como resolvido.

###3. Gates Round 4.2.1 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0,0 erros**
- `npx vitest run src/wb20/` → **102/102** (connection19 + wb20.test18 + wb20-03.test11 + integrity25 + topSurface17 + **sideWall12**)
- `npm run test` → **267/268,23 ficheiros** — falha única = `system3` baseline (**inalterada**:266/267 → +1 teste desta round de ambos os lados)
- `npm run build` → **980 ms, exit0**
- Smoke: `normal`/`conflict`/`chain` `invariantes OK`, **0 erros**
- **Prova do caminho de falha WebGL** (script puppeteer com `getContext` webgl forçado a `null`): painel visível com texto completo, `__wb20mesh={"…","error":"THREE.WebGLRenderer: Error creating WebGL context."}`, **0 pageerrors**, `__wb20ready` dispara (capturas detetam o erro em vez de pendurarem)
- Capturas normais re-executadas: **5/5** com contagens e frações de pixels idênticas às da Round4.2

###4. Limites da construção de paredes (documentados, não escondidos)
1. **Paredes duplicadas em aresta partilhada** — montagem multi-região independente (detetado por R4.12; correção = Round4.3).
2. **Continuidade entre peças NÃO demonstrada** — não há costura de malha nem transições (Round4.3/4.6).
3. O construtor **não valida a topologia do plano** (pertence à validação existente) — só o estrutural impossível.
4. Normais planas por segmento (cantos duros, decisão); costura de `v` na origem do anel.
5. Preview exige WebGL — sem contexto, falha VISÍVEL e honesta (não silenciosa).
6. Sem overhang/estratos/underside/colisão (fora da sequência atual).

###5. Ficheiros alterados
`src/wb20/sideWallBuilder.ts` (finitude) · `src/wb20/sideWall.test.ts` (elevações não finitas + R4.12) · `src/wb20/Wb20MeshPreview.tsx` (painel de erro) · `docs/…/05-ROTEIRO-VERTICAL-SLICE.md` (NOVO — sequência e marco) · `docs/…/03-ESTADO-E-CHECKPOINTS.md` (checkpoint).

###6. Estado final Round 4.2.1
Robustez fechada: elevações não finitas rejeitadas com throw explícito; preview falha de forma compreensível; o limite das paredes duplicadas está **testado e registado** como limite conhecido (Round4.3 é que o resolve). **Agenda:** revisão do4.2+4.2.1 → **Round4.3 Conexões geométricas** →4.4 geração →4.5 adaptação →4.6 estruturas →4.7 validação3D → vertical slice jogável.

###7. FECHO da Round 4.2.1 — brecha final do dono (subtração/Float32)
O dono encontrou, após revisão, o último detalhe: `height = topY - baseY` pode transbordar para `Infinity` mesmo com ambos finitos, e o `Float32Array` converte finitos grandes em `Infinity`. **Correção (sem ampliar âmbito):**
- `FLOAT32_MAX = 3.4028234663852886e38` (constante documentada);
- **elevação**: alcance Float32 verificado após a finitude (ex.: `topY=1e300` → `elevação fora do alcance Float32`);
- **altura calculada**: `height` validada (finita E ≤ Float32) ANTES de qualquer alocação (ex.: `±3e38 →6e38` → `altura calculada não representável em Float32`);
- **coordenadas dos anéis**: finitude + alcance Float32 (`1e300` → `coordenada fora do alcance Float32`);
- **perímetro por anel** (fonte do `u` acumulado das UVs) validado na passe1, antes dos buffers (`2e38×4` → `perímetro do exterior não representável em Float32`).
**Testes:**4 asserções adversariais novas no bloco de inválidas (a–d acima) — **sideWall12/12**.
**Gates do fecho:** tsc0 · wb20 **102/102** · full **267/268** (só `system3`, inalterado) · build **992 ms** · smoke **3/3,0 erros**.

###8. Round 4.2.1 — ENCERRADA
Revisão do dono: "praticamente aprovada" + esta última verificação concluída. **Próxima: Round4.3 — Conexões geométricas** com a pergunta-guia: *quando duas regiões partilham fronteira, como construímos uma geometria única e coerente, sem paredes internas duplicadas?* — e a regra preservada: **não esconder paredes duplicadas; estabelecer uma regra geométrica correcta para a montagem de regiões, fundação do resto do World Builder.** (Itens: identificação de arestas partilhadas; eliminação de paredes internas; preservação das exteriores; diferenças de elevação; preservação de furos/vazios/fronteiras lógicas; testes com2,3 e várias regiões. Sem geração orgânica/erosão/adaptação por proximidade.)

---

## CHECKPOINT WB20-03 · ROUND 4.3 — CONEXÕES GEOMÉTRICAS (montagem de regiões)

**Data:** 2026-12-12 · **Base:** `b586f2f` (4.2.1 fechada) · **Âmbito autorizado:** os6 itens do dono; SEM geração orgânica, erosão ou adaptação por proximidade.

###1. A pergunta-guia e a regra (fundação, não maquilhagem)
*Quando duas regiões partilham fronteira, como construímos uma geometria única e coerente, sem paredes internas duplicadas?*

**REGRA GEOMÉTRICA — classificar, não esconder** (`src/wb20/regionAssembly.ts`):
Cada segmento de fronteira de cada anel de cada plano sólido é classificado pela relação com os OUTROS planos do conjunto:
1. **FRONTERA EXTERIOR** (sem correspondência) → parede completa. Preserva paredes exteriores, furos e **fronteiras lógicas**: vazios/regiões não sólidas não estão no conjunto → nunca casam → mantêm parede (**proximidade não é ligação** — disjuntos e contacto-só-canto provam zero supressão).
2. **FRONTEIRA PARTILHADA** (extremidades coincidentes INVERTIDAS, `MATCH_EPS=1e-9`) → fronteira interna; a regra de elevações decide:
   - intersecção dos intervalos `[base,top]` → material dos dois lados → **nenhuma parede**;
   - **diferença simétrica** → só o trecho exposto, emitido do lado do material que o ocupa (norma para fora mantém-se correcta). Ex.: A[0,2]+B[0,1] → faixa [1,2] de A; A[0,3]+B[1,2] → faixas [0,1] e [2,3], **[1,2] sem parede**.
3. **Identificação** exige alinhamento de vértices (o DCEL garante em arestas genuinamente partilhadas — ambos os anéis vêm dos mesmos vértices). **Limite documentado:** sobreposição parcial (T-junction) exige split de outline (rodada futura) — NÃO é escondida.

###2. Arquitetura
- **`sideWallBuilder.ts` refactor (comportamento byte-a-byte — R4.11/R4.12 verdes):** extraídos `prepareWallPlan` (validação completa: NaN, alcance Float32, altura, área, perímetro), `emitWallSegment` (fonte ÚNICA de winding/normal/UV) e helpers `ringMaterialRight`/`ringCumLengths`/`signedAreaXZ` — partilhados com a montagem; construtor por plano mantém o contrato.
- **`regionAssembly.ts` (NOVO):** `assembleSideWalls(plans[]): SideWallData` — **sem mudar contratos** (devolve o tipo existente). Validação reutilizada; determinístico; planos nunca modificados; UVs com `u` do anel original (os trechos removidos avançam o parâmetro — textura das paredes que ficam na posição correcta) e `v` relativo à base do plano emissor.
- O R4.12 permanece como documentação do limite do caminho POR PLANO (um plano não conhece vizinhos) — comentário actualizado para apontar à regra em R4.13.

###3. Testes — R4.13 (`regionAssembly.test.ts`,10 its) — os6 itens do dono
| Item | Prova |
|---|---|
| Identificação de arestas partilhadas | duas coladas: aresta interna AUSENTE na montagem (e PRESENTE em ambas as malhas cruas — contraste explícito regra≠sintoma) |
| Eliminação de paredes internas | grelha2×2:4 internas ausentes; três em linha: AB e BC ausentes |
| Preservação das exteriores | perímetro completo presente em todos os casos (inclui sonda por face) |
| Diferenças de elevação |3 casos: [1,2] só de A · [0,1] só de A · duas faixas com [1,2] SEM parede (intersecção = material dos dois lados) — com faces na aresta interna verificadas y a y |
| Furos/vazios/fronteiras lógicas | furo com as4 paredes preservadas; plano isolado → montagem **byte-idêntica** ao construtor (toda a fronteira para vazio mantém-se) |
|2,3 e várias regiões |2 coladas ·3 em linha · grelha2×2 — contagens de triângulos/anéis à mão |
**Provas comuns a todos os casos:** buffers coerentes+finitos · sem degenerados · normal≈winding · **sondas3D por face** (centroide−εn dentro do sólido; +εn fora de TODOS — inclui as faixas de elevação) · Δu==comprimento · determinismo · planos intactos · inválidas → throw (`nenhum plano`, `não finita`).

###4. Limites registados (não escondidos)
1. T-junction/sobreposição parcial → exige split de outline (futura rodada).
2. Coincidência de sólidos = entrada inválida (o DCEL não a produz); primeira correspondência vence (determinística).
3. Tops continuam por-região (abrangem-se sem folga na mesma elevação; reconstrução de contornos unificados = Round4.6).
4. Matching O(n²) — escala de prova.
5. Sem geração/erosão/adaptação por proximidade (Round4.4/4.5 — fora do âmbito).

###5. Gates Round 4.3 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0,0 erros**
- `npx vitest run src/wb20/` → **112/112** (connection19 + wb20.test18 + wb20-03.test11 + integrity25 + topSurface17 + sideWall12 + **regionAssembly10**)
- `npm run test` → **277/278,24 ficheiros** — falha única = `system3` baseline (**inalterada**)
- `npm run build` → **913 ms, exit0**
- Smoke: `normal`/`conflict`/`chain` `invariantes OK`, **0 erros**

###6. Ficheiros alterados
`src/wb20/sideWallBuilder.ts` (extração, byte-a-byte) · `src/wb20/regionAssembly.ts` (NOVO — regra) · `src/wb20/regionAssembly.test.ts` (NOVO — R4.13) · `src/wb20/sideWall.test.ts` (comentário R4.12) · `docs/…/03-ESTADO-E-CHECKPOINTS.md`.

###7. Estado final Round 4.3
A montagem de regiões tem agora uma **regra geométrica correcta e provada**: classificar fronteiras (externa/partilhada), suprimir só o interno, expor só o que o material mostra nas diferenças de elevação, preservar furos e fronteiras lógicas. É esta regra — não maquilhagem — que serve de fundação às próximas rondas. **NÃO iniciada:** Round4.4 (geração de novas formas). Aguarda revisão do proprietário.

---

## CHECKPOINT WB20-03 · MICRO-ROUND 4.3.1 — INTEGRIDADE DAS RELAÇÕES ENTRE CAMADAS

**Data:** 2026-12-12 · **Base:** `726f8fe` (4.3 revisada pelo dono: "bem encaminhada, não aprovada definitivamente") · **Âmbito:** só a lacuna de identidade lógica na classificação de fronteiras.

###1. A lacuna (revisão do dono, confirmada no código)
`assembleSideWalls()` casava fronteiras **só por coincidência geométrica em XZ** — `isReversedMatch` sem olhar para `PlatformPlan.layer`. Duas estruturas suspensas em **camadas DCEL diferentes** com contornos coincidentes em XZ (e intervalos verticais sobrepostos) teriam paredes **ilegitimamente suprimidas**: *a coincidência geométrica não prova ligação topológica.*

###2. Correção — identidade lógica ANTES da coincidência
Regra de casamento agora exige **duas portas** (nenhuma alteração de contratos — `PlatformPlan.layer` e `regionId` já existem; `SideWallData` inalterado):
1. **`planS.layer === planT.layer`** — camadas DCEL distintas NUNCA casam (identidade mínima, sempre aplicada);
2. **`options.isAdjacent?(regionIdA, regionIdB)`** — oráculo opcional de adjacência: o DCEL continua a **AUTORIDADE**; a montagem não importa o kernel nem duplica topologia — quando o chamador tem o DCEL, consulta-o **explicitamente** (item4 do pedido: verificado — a arquitetura consegue, sem mudar contratos, via `AssemblyOptions`).

Sem oráculo → a igualdade de `layer` (proveniência DCEL já presente no plano) é a identidade mínima. Com oráculo → `false` impede a supressão mesmo com XZ coincidente e mesma camada.

###3. Testes obrigatórios (R4.14 —5 its) + nota de sonda
| Caso (do dono) | Resultado |
|---|---|
| mesma camada + aresta partilhada | parede interna **suprimida** (12 triângulos) |
| camadas DIFERENTES + XZ coincidentes | paredes **preservadas** (16 triângulos, aresta nos DOIS lados com normais opostas +x/−x) |
| camadas DIFERENTES + intervalos VERTICALMENTE sobrepostos (A[0,2], B[1,3]) | paredes **preservadas** — A mantém y{0,1,2} completos (sem o portão, A ficaria só [0,1]) e B y{1,2,3} |
| camadas DIFERENTES + intervalos SEPARADOS | paredes **preservadas** (16 triângulos) |
| oráculo DCEL | veto → preserva (16) · confirma → suprime (12) — consulta explícita provada nos DOIS sentidos |
**Regressão:** os10 testes R4.13 + todos os anteriores verdes.
**Ajuste de sonda honesto:** a sonda3D passou de "para fora da união" a **"testemunha = plano emissor"** (material atrás ∈ P, material próprio à frente ∉ P) — porque com camadas sobrepostas ou fronteira lógica mantida (veto), o "para fora" é legitimamente face a outro sólido. Para fronteiras externas (R4.13) o comportamento é equivalente. Contagens, chaves de aresta e y-a-y continuam a prova estrita de presença/ausência.

###4. Limitações registadas pelo dono (mantidas, não resolvidas aqui)
| Questão | Estado |
|---|---|
| Arestas com subdivisões diferentes (T-junction) | **Não suportadas** (futuro split de outline) |
| União das superfícies superiores | **Continua por região** (Round4.6) |
| Transições geométricas entre peças | **Não implementadas** (Round4.6) |
A Round4.3 resolveu a **montagem das paredes laterais**, não a construção de uma superfície unificada.

###5. Gates Micro-Round 4.3.1 (re-executados; sem CI no repo)
- `npx tsc --noEmit` → **exit0,0 erros**
- `npx vitest run src/wb20/` → **117/117** (connection19 + wb20.test18 + wb20-03.test11 + integrity25 + topSurface17 + sideWall12 + regionAssembly **15**)
- `npm run test` → **282/283,24 ficheiros** — falha única = `system3` baseline (**inalterada**)
- `npm run build` → **957 ms, exit0**
- Smoke: `normal`/`conflict`/`chain` `invariantes OK`, **0 erros**
- Nota do dono reconhecida: os gates acima são execução DO AGENTE; a revisão do proprietário é estática e independente.

###6. Ficheiros alterados
`src/wb20/regionAssembly.ts` (portões de camada + `AssemblyOptions`, removido acumulado morto) · `src/wb20/regionAssembly.test.ts` (makePlan com `layer`/`regionId`, R4.14, sonda com testemunha) · `docs/…/03-ESTADO-E-CHECKPOINTS.md`.

###7. Estado final Micro-Round 4.3.1
**A montagem respeita a identidade topológica das regiões, não apenas a coincidência das coordenadas.** Contratos intactos; sem geração/erosão/adaptação/superfícies. Encerra a Round4.3. **Próxima (sequência do dono): Round4.4 — geração de novas formas** — sair dos polígonos escritos manualmente e demonstrar contornos NOVOS produzidos pelas regras (não mais uma demonstração de formas conhecidas). ~~Não iniciada — aguarda autorização.~~ → **AUTORIZADA e CONCLUÍDA (abaixo).**

---

## ROUND 4.4 — Geração de novas formas (condições → o sistema propõe) · CONCLUÍDA

> Dono (2026-12-11): *"Quero que o sistema comece a aprender a criá-las
> através das regras que estamos a desenvolvendo"* — fora dos polígonos
> escritos à mão. **Executada, testada, demonstrada visualmente** e
> publicada (`arena/fb6ce274-solve-me`).

###1. Implementação
- **`src/wb20/shapeGenerator.ts` (NOVO)** — `generateOutline(seed, params)`:
  polígono radial DETERMINÍSTICO (mulberry32) com ângulos jitterados,
  raios com jitter, **sectores de concavidade** (raios recuados →
  reentrâncias) e **assimetria** (modulação cos do raio). Restrições:
  `radiusMin/Max`, `vertexCountMin/Max`, `radiusJitter`, `angleJitter`,
  `concavity`, `asymmetry`, `minEdgeMeters`, `minAngleRad`, `maxAttempts`.
  Cada candidato: validação total (finitude, aresta/ângulo mínimos,
  simplicidade via `hasSelfIntersection` — **exportada** de
  `triangulation.ts`, mudança de1 palavra, fonte única) → falhas
  `INVALID_PARAMS`/`NO_VALID_SHAPE` EXPLÍCITAS com `explain`.
- **Integração pelo caminho real (contratos intactos)** — anel gerado →
  `WorldKernel.createRegion` (DCEL valida; sobreposição → `OVERLAP_CONFLICT`
  com estado preservado) → `planPlatform` → `buildTopSurface` +
  `buildSideWalls` → `assembleSideWalls`. O gerador não toca no mundo —
  gera geometria; a autoridade topológica decide.
- **Preview** — `?wb20=1&mesh=gen&seed=N` (botão "6 · Gerada"): HUD com
  seed/vértices/rejeitados/área/parâmetros/valid=SIM; recusa aparece como
  caixa honesta (nada construído). `capture-wb20-mesh.mjs` +4 entradas.

###2. Testes — `shapeGenerator.test.ts` **16/16**
Determinismo byte-a-byte · seeds distintas → formas distintas ·
parâmetros respeitados (intervalo de vértices, arestas, ângulos, CCW) ·
controle (jitters→0 = regular EXATO) · concavidade → ≥5/50 seeds com
vértice reflexo · `INVALID_PARAMS` (10 casos) · `NO_VALID_SHAPE` explícito
(sem hang) · **adversarial**:6 configs ×30 seeds com validador
INDEPENDENTE (próprio crossing-check, não reutiliza o do módulo) ·
pipeline gerar→DCEL→plano→construtores→montagem · **veto do DCEL** em
sobreposição (anel anterior byte-identico,1 região) · **preservação**:
vazio protegido (`protectedVoid`) + sólidos existentes intactos após
criação de forma gerada.

###3. Bug encontrado e corrigido (ETAPA C)
`ringViolations` media `prev` com `(i+1+n)%n` (= **próximo**!) → todo o
ângulo0 → **tudo** rejeitado (14 testes vermelhos). Corrigido para
`(i+n-1)%n`. Ajustes de teste: `gen2` do caso montagem nascia sobre
`gen1` (deslocado40m); célula "muitos vértices" com `minEdge0.35`
compatível com a circunferência (n24-40 em r3-7).

###4. Evidência visual REAL (ETAPA D — executada, não afirmada)
`evidence/wb20-15..18-mesh-gen-{7,42,1337,2026}.png` —4 hashes de imagem
DISTINTOS,4 formas distintas: **5/9/6/8 vértices**, áreas
**39.8/46.0/61.2/41.9 m²**, contadores `topTris`3/7/4/6 ·
`sideTris`10/18/12/16 (=2×arestas ✓) · `ringCount`1 · não-fundo12–18%
(threshold5%) · **`pageerrors: none`** · HUD visível em cada PNG.
Capturas wb20-10..14 re-executadas: **mesmos contadores** da Round4.2.

###5. Gates (executados)
`tsc0` · wb20 **133/133** (117+16) · full **298/299** (única falha =
system3 baseline pré-existente, intocada) · build **967ms** · smoke3/3 ·
capturas **9/9**.

###6. Ficheiros
`shapeGenerator.ts` (NOVO) · `shapeGenerator.test.ts` (NOVO) ·
`triangulation.ts` (export de `hasSelfIntersection`) ·
`Wb20MeshPreview.tsx` (modo gen + HUD) · `tools/capture-wb20-mesh.mjs`
(+4 seeds) · `evidence/wb20-15..18` (+refresh de10..14) · `docs/03`.

###7. Limitações honestas (para a próxima ronda)
Gerador **poligonal radial**: reentrâncias por recorte de raios (não há
formas orgânicas nem furos gerados — furos continuam manuais); sem
garantia de colocalização/ligação entre formas (candidato natural a
Round4.5: colocação + ligação topológica com DCEL); `NO_VALID_SHAPE` é
possível com restrições extremas (contrato: recusa explícita); controlo
por parâmetros é via API/testes (HUD lê seed do URL; sem sliders).

###8. Estado final Round4.4
**Formas novas REAIS produzidas por restrições+seed, validadas,
vetadas quando inválidas, colocadas pela autoridade topológica e
demonstradas visualmente.** Critério do dono cumprido: saímos dos
polígonos escritos à mão. **Próximo passo (sequência do dono):
Round4.5** — provavelmente colocação/ligação das formas geradas
(candidato: ligação topológica entre plataformas geradas) — aguarda
autorização.

---

## ROUND 4.5 — Adaptação inteligente (proximidade → conexão) · CONCLUÍDA

> Dono (roteiro L16): *"Peças próximas → o sistema propõe/executa conexões
> quando as regras indicarem; preserva bloqueios, vazios e decisões
> explícitas do designer"* — comportamento predefinido inteligente, sem
> autorização pendente por decisão técnica. **Executada, testada
> (14 adversariais) e demonstrada visualmente** em `arena/fb6ce274-solve-me`.

### API e semântica

- `connectionIntent?: 'unknown'|'requested'|'forbidden'` na `RegionSpec`
  (padrão `unknown` → comportamento atual, SEPARADAS; sem quebra de API).
- `adaptNearbyConnections({scopeRegionId?, radiusMeters?=4})` no kernel:
  pares ordenados por distância, mesma camada, dentro do raio →
  cascade de regras **intacta** (designer_intent → intent_known → locked →
  protected_void → layer_match → not_solid → distance → height_delta →
  material/water → bridge_geometry → space_available → auto → propose).
- **Auto** (≤1.5m, Δh≤0.3): proposta `evaluateConnection` → DCEL
  `createRegion` → **executada**; `bridgeIds = affected − [a,b]` (só as
  NOVAS regiões). **Proposta** (1.5–4m): `pendingConnProposals`, nunca
  executa; confirmação reavaliada (doutrina Q-002).
- Relatório `AdaptationReport` em `OperationReport.adaptation` (avaliados,
  executados, propostas, keptSeparate com regra) — evidência honesta em
  cada operação; `connectionIntentOf`/`pendingConnectionProposals` públicos;
  limpeza em `removeRegion`; `semanticFamily:'connection'` nas pontes
  (material sempre via `planPlatform(…, {material})`, como o kernel já faz).

### Geometria da ponte (a lição grande da ronda)

Candidato diagonal **não é contorno simples**: `outlineStaysOutside`
(exata) foi abandonada. Sistema final: **MÚLTIPLOS candidatos**
(aresta×aresta, maior|área| primeiro, `MAX_BRIDGE_CANDIDATES=8`) →
filtros `area ≥ 0.05` + **`outlineCutsShapes`** (corte legítimo = parâmetros
normalizados t,u ∈ (0.01,0.99) — toques nas extremidades são a ligação da
ponte) → espaço livre (`space_available`) → DCEL tenta **cada** outline
até um passar (`createRegion` rejeita em vez de falhar).

Bugs encontrados e corrigidos (todos com teste vermelho antes):
`bridgeIds` incluía o V vizinho alterado; `u` de Cramer sem negação
(cortes escapavam ao EPS → outline diagonal que recortava A/B virava
proposta → DCEL recusava na confirmação); `freeOutlines: Vec2XZ[]` em vez
de `Vec2XZ[][]` (proposta virava 1 ponto); offsetAlong rejeitava contacto
exato em VÉRTICE (par radial d=0); candidate colinear (área→0) matava o
caso; testes exigiam `planPlatform` cru na ponte (semanticFamily
'connection' não é strata → wrapper do kernel resolve).

### Evidência

- `adaptation.test.ts` — **14 its** (default→separate sem mutação; auto;
  forbidden; locked; protectedVoid; proposta 1.5–4.0; camadas; void
  not_solid; determinismo byte-equal; integração4.4 malha válida +
  paredes partilhadas SUPRIMIDAS; re-entrância; obstáculo→space_available;
  limpeza na remoção) — **14/14 ✓**.
- Gates: **tsc 0 · wb20 146/146 · full 311/312 (só system3) · build 988ms**.
- Capturas reais (`?wb20=1&mesh=gen-connect*`): **wb20-19** gap1 →
  `regiões=3, ligados=1` (ponte visível); **wb20-20** gap2.5 → `propostas=1`,
  vazio visível, "aguardam confirmação"; **wb20-21** gap1 forbidden →
  `separadas=1 regra designer_intent`. `pageerrors: none`.
- Botão7 no preview · seed fixo 7+42 · HUD com regra de cada separação.

### Limitações declaradas (para rondas futuras)

- **Re-avaliação de pontes existentes ao editar região = Round4.7**
  (hoje: pontes não são revalidadas quando A/B mudam após a criação).
- Proposta pendente não sobrevive a remoção da região (limpeza) — correto,
  mas sem re-proposição automática.
- `shapeGenerator` não gera sulcos/concavidades dirigidas (fora do âmbito).

---

## ROUND 4.6 — Construção de estruturas maiores · CONCLUÍDA

> Roteiro (L17): *"Combinar várias regiões em superfícies coerentes,
> contornos reconstruídos, transições geométricas."* **Executada, testada
> (11 adversariais) e demonstrada visualmente** (captura wb20-22).

### O que passou a existir

- `buildStructureReport(topology, seed, plan?)` (`src/wb20/structure.ts`,
  módulo puro de LEITURA — o DCEL continua autoridade) + wrapper público
  `kernel.structureOf(regionId)`.
- **Estrutura** = componente conexo por ARESTA (`findEdgeNeighbors` — toque
  em vértice NÃO combina, regra4.3): peças + pontes combinadas.
- **Contorno reconstruído**: arestas que aparecem exatamente UMA vez entre
  os membros (costuras contam2 e ficam de fora) → caminhamento
  determinístico (menor chave, rotação estável) → anéis ordenados por
  |área| (exterior + buracos/vazios encerrados). Pinça (grau>1 num vértice
  de contorno) → `valid:false` declarado, nunca silêncio.
- **Transições geométricas**: cada ponte reporta `aId/bId/Δh`.
- **Coerência de superfícies**: todos os membros com plano (wrapper do
  kernel resolve material da ocupação lógica); `areaDelta = membros −
  contorno ≈ 0` (o vazio encerrado desconta nos DOIS lados — métrica
  honesta de deteção de incoerência).

### Bugs encontrados (com teste vermelho antes)

1. **Limite exato do auto perdido por FP**: `1.0 − 0.7 = 0.30000000000000004
   > 0.3` → par no limiar caía em PROPOSTA. Corrigido com `AUTO_EPS_M=1e-9`
   no gate, nas mensagens e na escolha de espécie da proposta.
2. **`ringC0` colapsado**: `.map(p => ({x: cb.x + …}))` esqueceu `+ p.x` —
   todos os vértices de C iguais → `DEGENERATE_EDGE` na captura. (Tradução
   pura preserva arestas; o erro era meu, não do gerador.)

### Lição de geometria (registrada)

Pontes do par mais próximo são **faixas estreitas (~1×1 m), não preenchem
a fenda toda** — comportamento honesto do `bridgeOutlines` (ancorado no par
mais próximo + slide). Consequência bonita:3 peças com3 pontes1×1 SELARAM
um bolso central → **o contorno reconstruído saiu com2 anéis naturalmente**
(161.5 − 8.5 = 153 = soma dos membros). Teste `vazio encerrado` prova isso.

### Evidência

- `structure.test.ts` — **11 its**: dois QUADs→1 estrutura · cadeia3→5
  membros/2 transições/área50 · isolado · estruturas distintas (sem
  vazamento) · furo→2 anéis · **vazio encerrado→2 anéis/153 m²** ·
  determinismo byte-equal · **formas GERADAS (4.4) integradas** · Δh0.3 no
  limite do auto · void→`valid:false` com motivo · **vértice não combina**.
- Gates: **tsc0 · wb20 157/157 · full 322/323 (só system3) · build 906ms**.
- **Captura wb20-22** (`?wb20=1&mesh=gen-connect-chain`): cadeia de3 formas
  geradas (seeds7/42/1337) +2 pontes automáticas + **contorno âmbar
  desenhado sobre a cena**; HUD: `5 membros (3+2) · contorno1 anel ·
  148.6 m² (membros148.6) · costuras4 · transições2 (Δh0,0) · VÁLIDA`;
  `pageerrors: none`.

### Limitações declaradas (para rondas futuras)

- **Re-avaliação de pontes ao editar/remover peças = Round4.7**.
- Pinça de contorno (dois membros encostados só num vértice DENTRO de uma
  estrutura) → relatório inválido declarado; não há resolução automática.
- Rampa/degrau com Δh>1.5 continua fora (espécie `extension` só como
  proposta); sem transições construídas automaticamente acima do auto.
- Contorno não é reutilizado ainda em colisão/personagem (fica para o
  slice).

---

## ROUND 4.7 — Validação visual e interação (ambiente de testes) · CONCLUÍDA

> Roteiro (L18): *"Tudo num ambiente3D: colocação, edição, remoção,
> bloqueios, visualização das consequências."* Pedido do proprietário:
> *"primeiro abre apenas uma página de testes aqui no preview que vai
> direito para o editor e tester para eu acompanhar o que se está a ser
> feito."* **Executado, testado e demonstrado** (smoke +4 capturas reais).

### O que passou a existir

- **Página de testes (portal)** — `/?` na raiz (sem parâmetros) ou
  `/?wb20=test`: estado da sequência4.1→4.7→slice, entrada direta no
  editor, acesso ao jogo (`?wb20=game`) e aos instrumentos.
- **Editor & Tester3D** — `/?wb20=editor` sobre o kernel REAL:
  - **Colocar**: clique no chão cria forma GERADA (4.4) com material e
    intenção escolhidos; a adaptação (4.5) tenta ligar sozinha.
  - **Editar**: material (`assignMaterial`), intenção (`setConnectionIntent`
    — NOVO), bloqueio (`setRegionLocked`).
  - **Remover**: `removeRegion` + limpeza de propostas (4.5).
  - **Propostas**: desenhadas a CIANO na cena; CONFIRMAR
    (`confirmConnectionProposal`) ou RECUSAR (`declineConnectionProposal`
    — NOVO) no painel ESTADO.
  - **LOG**: cada operação com ok/explicação/resumo de adaptação.
  - **TESTES**: `runAllChecks()` ao vivo — **12 fluxos contra kernels
    novos**; a MESMA função corre em `liveChecks.test.ts` (verde aqui =
    verde lá).
  - **ESTADO**: validação do mundo (topologia/ocupação/autoridade/
    fronteiras), tabela de regiões, estrutura da seleção.
- **Roteamento**: raiz limpa = portal; `?wb20=game` = jogo inalterado;
  `?wb20=1…` = instrumentos como sempre; outros parâmetros de jogo
  (`?room`, `?debug`, `?editor=1`) continuam a abrir o jogo.

### Bugs encontrados e corrigidos (com vermelho antes)

1. **Proposta confirmada não era consumida da fila** (bug latente da4.5 —
   nenhum teste aferia): `confirmConnectionProposal` criava a ponte mas
   deixava o cartão "pendente" para sempre. Corrigido com
   `kernel.consumeConnectionProposal(decision)` no caminho de sucesso —
   o teste `proposta+confirm` falhava antes (`pendentes=1`) e passa agora.
2. Smoke frágil com `networkidle0` (módulos do dev server + fonts
   externas bloqueadas) → `domcontentloaded` + esperas explícitas.

### Evidência

- `liveChecks.test.ts` — **12 fluxos verdes** (auto, proposta+confirm,
  forbidden, locked, estrutura, vazio encerrado, remoção limpa, recusa,
  edição de intenção, determinismo, malha, vértice não liga).
- **Smoke real** (`tools/smoke-wb20-editor.mjs`, exit0): portal ✓ ·
  editor `{regions:2, proposals:1, topologyValid:true}` ✓ · jogo
  (canvas) ✓ · sem pageerrors.
- **Capturas reais** (puppeteer, `tools/capture-wb20-47.mjs`):
  wb20-23 portal (sequência4.1–4.7 EM CURSO) · wb20-24 editor (2 peças +
  proposta a ciano + banner) · wb20-25 **12/12 passam NO BROWSER** ·
  wb20-26 estado (validação toda ok + cartão CONFIRMAR/RECUSAR).
- Gates: **tsc0 · wb20 160/160 · full325/326 (só system3) · build1.04s**.

### Limitações declaradas

- **Sem arrastar vértices/geometria**: mover a forma de uma peça exige
  cascata DCEL+kernel (moveVertex direto deixaria caches obsoletos) —
  edição é material/intenção/bloqueio/remoção/colocação.
- Sem edição de elevação (topY) — API dedicada não existe ainda.
- Mundo inicial do editor = demonstração fixa (2 peças + proposta).
- `DISABLE_HMR=true` no dev server do preview: após edições de código é
  preciso REINICIAR o servidor (o watch está desligado por estabilidade).

---

## ROUND SLICE — Vertical Slice jogável (roteiro §3) — CONCLUÍDA

**Commits**: `f09f897` (física + cenário +23 testes) · `f759527` (página
jogável + rota + smokes + fix de ambiente).

### O que passou a existir

- **`src/wb20/slicePhysics.ts`** — física PURO do personagem sobre a
  geometria real (footprint DCEL + faixa vertical): chão = maior topY
  compatível (degraus ≤0.6 sobem a andar), paredes bloqueiam com deslizo
  por eixos, aterrissagem nunca atravessa o piso, buraco → queda →
  respawn honesto, salto≈1.28 m. Determinístico (teste byte-a-byte).
- **`src/wb20/sliceScenario.ts`** — cenário REAL do WorldKernel:
  principal gerada (seed7) + secundária (seed42) gap1 → ponte automática;
  passagem S2↔S3 com VAZIO PROTEGIDO no meio (repulsão registada);
  escadaria1.55/2.10/2.65 + pad0.5 + laje suspensa (camada1, top2.9);
  **checklist das9 capacidades avaliada de verdade** (detalhe por item) +
  `simulateTraverse` + `solidsFromKernel`.
- **`src/wb20/Wb20Slice.tsx`** — página JOGÁVEL: WASD/setas + Espaço +
  R, física a cada frame, câmara segue, HUD vivo, checklist9/9 ao vivo
  (os mesmos checks dos testes), `__wb20slice` para validação.
- **Rota** `?wb20=slice` (portal/editor/**jogo**/slice) + link em
  destaque no portal; sequência do portal:4.7→done, slice→current.
- **Smokes permanentes**: `tools/smoke-wb20-slice.mjs` (gameplay:
  W1s>0.5m, salto, checklist, screenshot) + gate4.7 continuou a passar.

### Evidência (tudo executado, nada declarado sem correr)

- **Testes**: slicePhysics **10/10** · sliceScenario **13/13** ·
  wb20 **183/183** · full **348/349** (única falha = system3 pré-existente).
- **Browser real**: checklist9/9 no DOM · spawn no chão (y=1) ·
  **W1s = +4.57 m** (≈ moveSpeed4.5) · salto `grounded=false y1.67` ·
  zero pageerrors · captura **wb20-27**.
- Gates: **tsc0 · build895ms · smoke-4.7 exit0 · smoke-slice PASSOU**.

### Correções encontradas pelos próprios testes

1. **Check `geometria` contava planos contra TODAS as regiões** — o vazio
   protegido devolve `REGION_NOT_SOLID` por design (não-material). Passa
   a contar só as sólidas (10/10, não10/11).
2. **Salto perdia gravidade no mesmo tick** — jump passou para depois da
   integração (velocidade cheia no tick do salto).
3. **Ambiente**: @sparticuz/chromium só define `LD_LIBRARY_PATH` na
   primeira extração — com `/tmp/chromium` já extraído, o binário morria
   sem `libnspr4` (até o smoke4.7 falhava). Fix `??=` em4 scripts.

### Limitações declaradas

- A travessia automática precisou de **3 saltos-de-emergência** (há
  degraus/ressaltos na ponte) — funciona, mas o caminho ideal seria
  plano; polimento futuro (alinhamento de elevação da ponte).
- Sem arrastar vértices / editar elevação (mesmas limitações da4.7).
- Colisão lateral usa footpoint (sem raio do corpo) — cápsula visível é
  mais larga que a colisão em ±0.1 m.
