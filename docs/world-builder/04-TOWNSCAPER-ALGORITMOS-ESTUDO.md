# 04 — Estudo: Townscaper, clones e algoritmos de grelha orgânica

**Data:** 16 de dezembro de 2026
**Tipo:** estudo de referência (NÃO é implementação; nada foi alterado no código)
**Método:** clone raso dos repositórios GitHub + leitura direta de algoritmos e notas internas.
**Fontes inacessíveis neste ambiente** (hosts não permitidos): PDF da HAW Hamburg, threads do Reddit, YouTube, pesquisa Google. Tudo o resto foi lido na fonte.

> Cruza-se com `03-CODE-EVIDENCE-DELTA.md` (estado real do nosso código vs visão).

---

## 1. Inventário (verificado por clone, não pela pesquisa colada)

| Repositório | Stack real | Licença | Código próprio | Estado |
|---|---|---|---|---|
| **pastel-harbour** (DanieliusIsiunas) | Three.js + ES modules + Vite + Vitest | **SEM LICENÇA** (`private: true`, sem LICENSE) | ~5 800 linhas | Jogável, testado, deploy em CI — o mais completo |
| **TownBuilder** (eliemichel) | **Unity C#** (58 `.cs`) + marching cubes | **MIT** (Élie Michel 2020–24) | ~7 600 linhas | Experimento educacional WIP |
| **townscaper-decompile** (ed-slopper) | Rust/Bevy + tools Python/Ghidra | sem LICENSE; IP sensível | ~93 600 linhas (inclui projeto) | **Notas provadas de altíssimo valor + port praticamente no início** |
| **quadrangulation** (ludwigpeking) | p5.js no browser | informal ("feel free to use") — **ambígua** | ~1 330 próprios (resto é p5.js embutido) | Ferramenta com export JSON/PNG, Lloyd relaxation |
| **organic-grid-townscaper** (LouisAndreN) | Python (numpy/matplotlib) | **MIT** | 305 linhas | Versão didática pura da matemática |
| **WaveFunctionCollapse** (mxgmn) | C# | **MIT** | ~800 linhas | Referência canónica do algoritmo |
| **hexagrid-relaxed** (megowan) | Godot 4 GDScript | **CC0-1.0** | 341 linhas (`hexagrid.gd`) | Port de Cedric Guillemet's `HexagridRelaxing` |

## 2. Correções à pesquisa colada (factos verificados)

1. **TownBuilder não é C++/OpenGL** — é projeto **Unity C#** (`Assets/Scripts/…`, marching cubes). O README confirmou MIT.
2. **townscaper-decompile NÃO é um clone jogável.** O `WORK.md` é explícito: índice de448 tipos /2 269 métodos, *"all dumped, none read, ported or checked"*; o rewrite Rust abre janela e lê headers, **nenhum código de jogo portado**. O que ele dá são **notas provadas** (`docs/notes/grid.md`, `wfc.md`, `building.md`, `modules.md`…) — ouro puro para estudar o jogo real.
3. **pastel-harbour não tem licença.** Pode-se jogar, clonar para estudar, mas **copiar código para um produto sem autorização é juridicamente arriscado**. Estudo de ideias: sim. Colar código: não.
4. **"Grelha + WFC" é uma simplificação imprecisa:** no jogo real a **grelha é determinística** (patches, triangulate, quadrangulate, subdivide, relax — ver notas E3) e o **WFC escolhe módulos sobre qubes** (notas E6). Não é WFC a gerar a grelha.
5. O port Godot da pesquisa (`hexagrid-relaxed`, CC0) existe e foi obtido — é o port de Cedric Guillemet.

---

## 3. A pipeline universal da grelha orgânica (5 passos)

Todos os clones convergem para o mesmo desenho (fontes: `pastel-harbour/src/core/grid.js` L5–111, `organic-grid…py`, `hexagrid.gd`, notas `grid.md`):

1. **Tesselar** uma grelha hexagonal em triângulos equiláteros (coords cúbicas hex; o jogo usa `hexScale` = 12, patches em lattice de 72).
2. **Fundir pares de triângulos** → quadriláteros "diamante".
   - Python: ordem aleatória. Hexagrid: % aleatório. Pastel v2: **ordena pelo triângulo com menos vizinhos livres** → menos triângulos órfãos → menos cantos onde3/5 ruas se encontram. Jogo real: merge com seed xorshift por patch + `quadTriCutoff`.
3. **Subdividir** cada polígono em 4 em torno do centroide. Cada célula nova = `[canto, meio-aresta, centro, meio-aresta]` — é isto que gera a malha quad final.
4. **Relaxar até quadrado melhor-fit** ("Stålberg's method"):
   - **Pastel (JS, o mais refinado dos clones)**: para cada quad, soma os offsets dos cantos girados90°/180°/270°, normaliza, escala para `R0` (meia-diagonal da área média — iguala tamanhos!), empurra com força `0.14`, **160 iterações**, **vértices de borda fixos**.
   - **Jogo real (notas E3d)**: `deltas` partilhados, passo `0.4 × delta`, até **255 iterações**, organizado em **bits/patches/clusters** (relax local) e **compose** final com pesos barycentricos `ModuleMath.baryVectors` (blend entre bit e clusters vizinhos) — é isto que faz as transições entre patches serem suaves.
   - **quadrangulation**: Lloyd clássico + **equalização de área** (força proporcional ao desvio da área alvo; doc próprio `RELAXATION_ALGORITHM.md`, strength 0.08 / area 0.5).
   - **Python**: apenas média de vizinhos (Laplaciano) — mais pobre, serve para entender.
5. **Determinar vizinhos** (mapa de aresta→dono) e construir o **dual**: **as casas vivem nos VÉRTICES da grelha**, não nas células — cada bloco é `"vértice:nível"` (`model.js`: `blocks = Map "vertex:level"`), e cada célula quad é a "rua/área" em volta.

**Nível de fidelidade para estudar:** python305 L (entender) → hexagrid341 L (Cedric) → **pastel `grid.js`169 L (produção JS, comentado, com versionamento de saves!)** → `grid.md` (internais provados do jogo).

---

## 4. Regras de colocação com razões (pastel-harbour `target.js`)

O clique não é "clicar na célula" — há **semântica de alvo** com justificação:

- `footprintAt(x,z)`: cada célula quad divide-se em4 **footprints** (canto → meio → centro → meio); o hub mede proximidade ao centro (4 footprints encontram-se lá).
- `bridgesTo(v)`: se uma peça só tocaria a rua **num ponto ("pinch", ninguém passa)**, o alvo **cede ao canto entre elas** — ruas em diagonal viram escadas ligadas lateralmente.
- `groundTarget`: hierarquia — juntar-se a rua por lado > preferir footprint livre ligado > nunca desperdiçar o clique (passa ao canto livre mais próximo da mesma célula).

**Relevância para nós:** é exatamente o tipo de regra que os nossos adaptadores fazem *depois* da colocação (T↔retas, pontes), mas eles resolvem-no **no momento do alvo**, antes de existir peça. Complementar ao nosso validador de conectores.

---

## 5. O WFC do Townscaper real vs mxgmn vs o nosso `WfcSolver`

| | Townscaper (notas E6, provadas) | mxgmn (referência MIT) | Solve-Me `WfcSolver` |
|---|---|---|---|
| Substrato | **qubes** (grafo voxel) com `corner values` → `CornerLookup` | pixéis / padrões NxN de amostra | células de grelha + rotações de peças |
| Restrição | **perfis de lado** (`sideLookups`) por orientação; vizinhos estreitam a lista | adjacência de padrões N×N | conectores Direction6 + perfis/etiquetas |
| Escolha | candidatos ordenados por **`custo + frac(posição)`** (frac = `fmod(|(x+y+z)·π·17|,1)` — determinístico por posição) | entropia de Shannon mínima | **entropia mínima** (domínio mais pequeno) + pesos `def.weight` |
| Propagação | filas **ordenadas** (`propagationIndex`, y, cost desc…), contador passo 4, reset em `0x7FFF`, remove→vizinhos, *"one module left → build now"* | propagação por restrições | `propagate()` com pilha de undo |
| Contradição | `RemovePossibleModule` → "No Modules" (não vi backtracking nas notas) | backtracking opcional | **backtracking cronológico com orçamento** (`recover()`) |
| Atualização | **incremental** (só qubes afetados; re-planning à volta do clique) | geração batch | geração batch (`runWfcGeneration`) |

**Takeaways para a visão (a estudar na ronda de design, não implementar já):**
1. **Propagação incremental** — o nosso rebuild é global (P1 da auditoria deles); o jogo só mexe o que foi afetado.
2. **`frac(posição)` como desempate determinístico** — reprodutibilidade por seed+posição sem RNG extra.
3. **"1 candidato → construir já"** — fecha o ciclo colapso→construção sem passo extra.
4. O nosso solver já tem o que lhe falta ao deles (backtracking, pesos, entropia) — são **complementares**, não concorrentes.

---

## 6. O "planner" — a coisa mais parecida com a nossa visão adaptativa

`pastel-harbour/src/plan/` (843 L: `analysis.js`, `planner.js`, `houses.js`, `folk.js`, `styles.js`) + `features/*` (20+ módulos: porta, varanda, barco, bunting…) + **testes** (`rules`, `registry`, `openings`, `folk`, `fixtures`, `perf`, `zfight`).

Vocabulário de análise espacial (`analysis.js`):
- `groundKind(v)` → `water | built | courtyard | quay | plaza | lane` (classifica cada canto pela vizinhança);
- `sideContext(v,n,y)` → `interior | roof | over-street | over-water | water` — **o que cada parede vê**;
- `houseType(h)` → `warehouse | tower | cottage | townhouse` por massa/altura;
- `lanePair` → duas casas altas frente-a-frente numa rua → estender roupa entre elas.

Depois: **registry de features com "cada colocação tem uma razão" + um validador** que as verifica, e a cidade **re-planeja-se à volta de cada clique**.

**Isto é a classe de sistema que a nossa visão chama "composição que reconhece relações"** — e está em JS puro, com testes. Não existe no nosso código (o delta doc marca exatamente este buraco). Serve de **prova de viabilidade** e de **espelho de arquitetura**: análise espacial → vocabulário → regras com razões → validação.

---

## 7. Licenças e riscos (para eventual reutilização — o objetivo "tecnologia noutros jogos")

| Código | Pode usar no Solve-Me? |
|---|---|
| mxgmn WFC (MIT), organic-grid (MIT), TownBuilder (MIT), hexagrid-relaxed (CC0) | **Sim**, com atribuição (MIT/CC0) |
| quadrangulation ("feel free") | Formalmente **sem licença padrão** = ambíguo; estudar sim, copiar pedir |
| pastel-harbour (**sem licença**) | **Estudar ideias sim; copiar código não** (todos os direitos reservados por omissão) |
| townscaper-decompile | Notas/fatos para estudo; **não copiar** — projeto de engenharia reversa com IP do jogo original (usa cópia própria do jogo) |
| Townscaper original | Fechado — nunca foi open source; clones são reimplementações |

---

## 8. Mapeamento para as perguntas abertas da nossa visão

| Pergunta aberta da visão | O que este estudo ilumina |
|---|---|
| **Grelha/modelo espacial (ainda não decidido)** | Candidato maduro: **grelha hex → triângulos → quads → relax-to-square → dual**. Quatro níveis de referência (CC0/MIT/estudo), o de produção em169 L de JS comentado. |
| **"Adaptativa: reconhecer composição e transformar"** | O planner do pastel-harbour é a prova de que se faz em JS com testes: análise → vocabulário → regras justificadas → validador. O nosso código tem a validação; falta a análise/vocabulário. |
| **WFC = uma ferramenta, não arquitetura** (docs) | Confirmado: até no Townscaper o WFC decide **módulos**, a grelha é outra coisa. O nosso solver está no bom caminho; somar-lhe incremental + frac. |
| **Conectores vs perfis de lado** | O jogo real usa **perfis por orientação** (sideLookups) — converge com o nosso Direction6+profile; valida a direção tomada. |
| **Autoridade do designer / atualizações locais** | O jogo faz re-planning incremental à volta de cada edição; nós rebuild global (P1 da auditoria). Referência concreta para o requisito. |
| **Testes** | pastel-harbour testa fixtures, regras, registry, perf, z-fighting — checklist direto para o nosso `system2/4/5/6/7/8`. |

## 9. O que NÃO fazer (governança)

- **Nada foi implementado** com base neste estudo — a visão continua por amadurecer antes de código novo (regra vigente).
- Não copiar código de pastel-harbour (sem licença) nem nada do decompile.
- Próxima etapa legítima: **incluir este estudo na ronda de questões estruturais** (junto com `03-CODE-EVIDENCE-DELTA.md` e a auditoria técnica refeita nesta branch).

---

**Estado:** estudo concluído; fontes primárias clonadas para `/tmp/tsc` (não persiste — repo é a fonte); documento workspace-only, como o delta doc, para moveres para `docs/world-builder-research` quando quiseres.
---

## 10 — Segunda ronda de investigação: algoritmos complementares e motores de referência

**Data:** 17 de dezembro de 2026  
**Natureza:** investigação documental e leitura estática de código. Esta secção amplia a investigação anterior; não altera decisões de arquitetura nem declara qualquer biblioteca integrada.

### 10.1. Correção de enquadramento: as técnicas não são substitutas

O World Builder não deve ser reduzido a WFC. As referências desta ronda cobrem problemas diferentes:

| Família | Problema que resolve | Papel possível no Solve-Me |
|---|---|---|
| WFC / CSP | Selecionar estados/módulos que respeitam compatibilidade e restrições | Resolver domínios de módulos nos Generation Slots |
| Graph topology | Representar os espaços e as ligações sem grelha retangular obrigatória | Adaptar a rede de slots à topologia derivada do DCEL |
| MarkovJunior / reescrita | Transformar padrões por regras ordenadas, em fases e com inferência | Crescimento e transformação macro: caminhos, cavidades, estruturas e sequências |
| Shape Grammars / L-Systems | Subdividir e expandir uma forma em subcomponentes hierárquicos | Construção interna de assets: plataforma, ponte, edifício, suportes e detalhes |
| Cellular Automata / Blue Noise | Simular processos locais e distribuição espacial | Erosão simplificada, vegetação, desgaste, densidade e variação |
| Marching Cubes / Dual Contouring | Converter campos/volumes em superfícies contínuas | Extração de geometria visual, quando a representação for um campo/volume |
| Compute shaders / WebGPU | Executar muitas operações semelhantes em paralelo | Campos, simulações e atualização em massa; não substitui automaticamente um solver de grafo |

Estas técnicas podem colaborar no mesmo pipeline, mas não devem ser fundidas numa única caixa chamada «gerador procedural».

### 10.2. Referências prioritárias — grafos, WFC e interfaces

#### DeBroglie — BorisTheBrave/DeBroglie

- Repositório: https://github.com/BorisTheBrave/DeBroglie
- Licença declarada: MIT.
- Linguagem: C#.
- Elementos de código efetivamente inspecionados: `GraphTopology`, `MeshTopologyBuilder`, `GraphAdjacentModel`, `ITopology`, `ConnectedConstraint`, `PathSpec`, `TilePropagatorOptions` e testes de grafo.
- Capacidades: topologia de grafo, adjacências com rótulos de aresta, frequências/pesos, seleção por entropia mínima, backtracking/backjump e restrições não locais. Inclui uma restrição de conectividade de caminhos.

**Importância para WB20:** é a referência WFC mais próxima da ideia de resolver sobre um grafo de espaços em vez de assumir uma matriz X×Y. O `GraphTopology` representa nós e vizinhos por relações; o `GraphAdjacentModel` define compatibilidade por etiquetas de aresta.

**Limitação que não deve ser escondida:** o `MeshTopologyBuilder` observado rejeita topologias que não sejam `Cartesian2d` e foi concebido para quatro direções. A enumeração de direções da biblioteca também é finita. Portanto, DeBroglie não é, sem adaptação, um adaptador universal para qualquer face DCEL com número arbitrário de arestas. Para o Solve-Me seria necessário testar um adaptador de slots/portas ou uma abstração própria que preserve a identidade e orientação de cada porta. Não assumir que basta passar o DCEL à biblioteca.

#### TownBuilder — eliemichel/TownBuilder

- Repositório: https://github.com/eliemichel/TownBuilder
- Projeto Unity, licença MIT; reprodução experimental/educativa, não o código proprietário do Townscaper.
- Observações confirmadas por leitura de código: coordenadas axiais hexagonais, malha triangular subdividida e reorganizada em quads, relaxamento/squarify, estrutura dual para slots WFC, classificação de ocupação pelos oito cantos e deformação de módulos por cage/Mean Value Coordinates.
- Valor para WB20: separar malha espacial, espaços de geração e módulos; classificar módulos pela geometria que têm de preencher; adaptar o mesmo asset a espaços distintos.
- Limites: o modelo de ocupação de oito cantos, a malha quad-dominant e o XWFC de classes não são universais. A representação de candidatos usa um `ulong` e impõe limite de dimensão. O comportamento de saída quando o solver não terminou merece validação própria; não assumir que um estado parcial é uma escolha resolvida.

#### MesoGen — eliemichel/MesoGen

- Repositório: https://github.com/eliemichel/MesoGen
- Projeto de investigação associado à SIGGRAPH 2023; licença MIT indicada no projeto.
- Código observado: `MeshSlotTopology`, `GraphAdjacentModel` equivalente no solver, interfaces de aresta partilhadas, perfis/CSG 2D, caminhos internos e superfícies sweep, solver com backtracking e mecanismo de sugestão de módulo ausente.
- Valor para WB20: as interfaces são contratos geométricos e semânticos, não apenas cores ou etiquetas. A peça deve declarar que perfil partilha com a vizinha; a continuidade é tratada na interface.
- Limite: a implementação examinada usa uma macrosuperfície quad e quatro relações laterais; não prova suporte pronto para qualquer polígono DCEL.

### 10.3. MarkovJunior e reescrita de padrões

#### MarkovJunior — mxgmn/MarkovJunior

- Repositório: https://github.com/mxgmn/MarkovJunior
- Licença MIT. README apresenta uma linguagem probabilística de regras de reescrita e inferência por propagação de restrições, com 153 exemplos.
- O programa é uma sequência ordenada de regras. Em cada execução procura a primeira regra com correspondências, escolhe uma correspondência e aplica a reescrita. A inferência pode restringir o estado futuro e procurar sequências de regras que liguem estados observados.
- Exemplos incluem labirintos, caminhos, dungeons, arquitetura e modelos 2D/3D.

**Papel possível no Solve-Me:** descrever fases de evolução macro (por exemplo: preparar uma massa de terreno → definir uma rota → criar passagens → acrescentar estruturas), ou inferir uma sequência que alcance um objetivo. Não substituir WFC de interfaces locais nem ser tratado como um motor de meshes.

#### MarkovJuniorWeb — Yuu6883/MarkovJuniorWeb

- Repositório: https://github.com/Yuu6883/MarkovJuniorWeb
- Port TypeScript que corre no browser e Node; inclui renderização isométrica, árvore de nós e exportação `.vox`.
- O `package.json` declara MIT, mas não foi encontrado um ficheiro LICENSE na raiz analisada. Antes de reutilizar/distribuir código, verificar os avisos e licenças de todos os componentes.
- Não é um motor WebGPU. O projeto inclui renderização web e experimentação com WebAssembly; isso não equivale a executar a lógica WFC/Markov em WebGPU.

#### MarkovJunior-unity-lib — giollord/MarkovJunior-unity-lib

- Repositório: https://github.com/giollord/MarkovJunior-unity-lib
- Licença MIT; inclui variantes de biblioteca .NET, Unity e Godot.
- O README esclarece que não possui GUI nem comportamento de interação com o mundo e não instancia assets automaticamente: recebe texturas, XML ou dados `.vox` e devolve resultados de imagem/voxels.
- É referência de portabilidade/API e de reescrita probabilística, não um World Builder pronto.

### 10.4. Shape Grammars e construção hierárquica

#### ShapeML — stefalie/shapeml

- Repositório: https://github.com/stefalie/shapeml
- Licença GPL-3.0; framework C++/OpenGL com parser, interpretador e ShapeMaker.
- Permite dividir formas, extrudir, repetir módulos e aplicar regras recursivas a fachadas, telhados, janelas e outros elementos.
- Muito útil para estudar decomposição hierárquica de um asset; a GPL-3.0 exige revisão jurídica antes de incorporar código derivado num produto distribuído sob outra licença.

#### Shape Grammar Language — cosmicpotato137/ShapeGrammarLanguage

- Repositório: https://github.com/cosmicpotato137/ShapeGrammarLanguage
- Licença MIT; package para Unity 2021.3.
- Gramática textual com regras recursivas, parâmetros, transformações, condicionais e alternativas probabilísticas.
- É uma implementação didática/experimental; um dos exemplos de casa medieval está marcado no próprio package como ainda não funcional. Melhor referência para estudar a linguagem e a estrutura das regras do que como sistema pronto.

#### Procedural City and Bridges — salaark/shape-grammar-city

- Repositório: https://github.com/salaark/shape-grammar-city
- Código C++ para Unreal, com edifícios modulares, salas, portas/objetos, pontes, escadas e suportes.
- O README descreve uma geração dependente de grelha/tamanho de célula.
- Não foi encontrado um ficheiro de licença no repositório analisado. **Estudo apenas; não considerar código autorizado para reutilização.**

### 10.5. WFC em Three.js, C++ e Godot

| Projeto | Verificação | Utilidade real / limitação |
|---|---|---|
| [Fennec-hub/three-wfc](https://github.com/Fennec-hub/three-wfc) | MIT; TypeScript/Three.js. A descrição anuncia 2D/2.5D/3D, mas os ficheiros públicos da API examinada exportam `WFC2D`, com grelha rectangular e quatro lados. O README assinala WIP. | Estudar typed arrays, heap de entropia, PRNG com seed, pesos, sockets de aresta e ferramentas de visualização. Não classificar como solver de topologia poligonal 3D já pronto. |
| [math-fehr/fast-wfc](https://github.com/math-fehr/fast-wfc) | MIT; C++17, CMake. | Referência CPU para otimização de WFC. Não é WebGPU nem vem integrado com WASM/GDExtension; qualquer port/compilação para esses destinos é trabalho próprio. |
| [AlexeyBond/godot-constraint-solving](https://github.com/AlexeyBond/godot-constraint-solving) | MIT; Godot 4.4 no projeto atual. | CSP genérico com WFC, backtracking, multithreading, aprendizagem por exemplos positivos/negativos e pesos. O README declara que geração 3D ainda não está implementada; GridMap suporta apenas uma fatia 2D. Conectividade global de caminhos também não está incluída. |
| [Astral-Sheep/WaveFunctionCollapse](https://github.com/Astral-Sheep/WaveFunctionCollapse) | C# para Godot 4.0, exemplos 2D/3D; licença MIT no ficheiro, mas o aviso contém placeholders `[year]` e `[fullname]`. | Estudo de um WFC 3D Godot com interfaces de algoritmo; projeto pequeno/demonstrativo. Resolver a situação do aviso de copyright antes de reutilização. |
| [MarkusMannil/WaveFunctionCollapse3DPlugin](https://github.com/MarkusMannil/WaveFunctionCollapse3DPlugin) | MIT; plugin associado à listagem Godot 3.5 de lepungo. | Editor dock para criar regras por seis faces de objetos, selecionar objetos compatíveis e criar rotações Y; trabalha com GridMap. Útil para sockets e UX de regras, mas é Godot 3.x e grid-bound. |
| [Mazzel — WFC 2D/3D Generator](https://godotengine.org/asset-library/asset/2473) | Listagem oficial Godot Asset Library: MIT, Tools 4.2, 2024-12-10. O código-fonte original não foi validado nesta ronda. | A listagem anuncia amostras, match radius, multithreading, análise de possibilidades e geração TileMap/GridMap 2D/3D. A afirmação de que «a geração nunca falha» é uma alegação da descrição, não uma garantia independente. Tratar como candidato para próxima leitura de código. |
| [RodZill4/godot-procedural3d](https://github.com/RodZill4/godot-procedural3d) | MIT; addon Godot 3.x. | Salas modulares com saídas/portas orientadas, objetos em pontos configuráveis e geração de dungeons. Não é WFC, mas é referência direta para conexões de salas/portas e conteúdo interno. |

**Leitura prioritária para a nossa necessidade:** DeBroglie para solver sobre grafo e restrições não locais; TownBuilder/MesoGen para dualidade slots/interfaces/deformação; MarkovJunior para reescrita faseada; ShapeML para decomposição interna de assets. Os addons Godot são experiências comparativas, não uma decisão de engine.

### 10.6. WebGPU, simulação e extração de superfície

#### oneirocosm/webgpu-wave-eqn

- Repositório: https://github.com/oneirocosm/webgpu-wave-eqn
- MIT; TypeScript/WGSL.
- É uma simulação 2D de equação de ondas por diferenças finitas num grid, com paredes e interação por clique. O README descreve requisitos experimentais de browser/WebGPU.
- É referência de dispatch/compute, dados na GPU e atualizações numéricas; **não é WFC**.

#### BorisTheBrave/mc-dc

- Repositório: https://github.com/BorisTheBrave/mc-dc
- Demonstra Marching Cubes 2D/3D e Dual Contouring, acompanhado por artigos.
- O README tem uma referência de licença CC0 malformada e não foi localizado um ficheiro LICENSE na árvore. Estudo técnico apenas até a licença ser confirmada; não copiar código.

### 10.7. Novos princípios de integração para WB20

1. **DCEL permanece a fonte de verdade espacial.** Nenhum solver externo passa a ser dono das regiões.
2. **Generation Slots são uma camada derivada**, dedicada aos domínios de decisão. Cada slot tem relações/portas explícitas; pode subdividir uma região. A possibilidade de um slot abranger várias regiões fica em aberto (Q-003).
3. **Interfaces/ports são contratos**, não apenas cores ou etiquetas: papel semântico, orientação, perfil geométrico, requisitos de altura/largura e compatibilidade.
4. **WFC/CSP resolve as escolhas locais e as relações de portas.** Restrições globais como conectividade de caminhos devem ser expressas como constraints/validações próprias; não fingir que adjacência local garante conectividade global.
5. **MarkovJunior pode propor uma sequência macro de transformações**; Shape Grammars podem detalhar cada asset; CA/Blue Noise podem gerar variação local. Nenhuma destas técnicas retira a autoridade ao designer.
6. **WebGPU é opção de aceleração para operações paralelizáveis**, como campos, erosão e densidades. Não é o fundamento automático do solver de grafo/backtracking. Manter referência CPU determinística e só mover trabalho para GPU quando medição justificar.
7. Os projetos analisados são material de estudo. Nenhum componente, código ou asset foi copiado, importado ou integrado no Solve-Me. A adoção de qualquer dependência exige auditoria técnica, licença e autorização do proprietário.

### 10.8. Limites desta investigação

Leitura estática dos READMEs, metadados, licenças disponíveis e ficheiros/funções referidos; não foram executados estes projetos externos, não foram compiladas portas, não foram medidos desempenhos e não se afirma compatibilidade de runtime com o Solve-Me. Quando uma licença está ausente/incompleta ou o código-fonte não foi validado, isso está explicitamente assinalado acima.
