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
