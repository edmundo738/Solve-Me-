# 09 — Estudo Arquitetural: Probabilidade, WFC, Entropia Local e Co-Autoria Criativa

**Data:** 2026-12-17  
**Tipo:** Estudo teórico e de engenharia aplicado ao Solve-Me World Builder (base para a Etapa 5)  
**Contexto no repositório:** Analisa o estado real de `src/level-builder/wfc/WfcSolver.ts`, `src/level-builder/composition/LocalEntropyWfcDirector.ts`, `src/level-builder/dev/designerAuthority.ts` e `04-TOWNSCAPER-ALGORITMOS-ESTUDO.md`.

---

## 1. Diagnóstico: Porque o WFC Clássico e Regras Rígidas Cansam o Autor

Ao observar o `WfcSolver.ts` atual do Solve-Me (e implementações canónicas como mxgmn):

1. **Matriz binária rígida (`0/1`) + pesos estáticos (`def.weight`):** uma opção ou é compatível (`1`) ou proibida (`0`). Dentro das válidas, a roleta usa sempre os mesmos pesos fixos por catálogo.
   - **Consequência ("parece diferente, mas é a mesma coisa"):** em grandes áreas (florestas, prados, falésias), o candidato com maior peso vence repetidamente, gerando manchas homogéneas ou ciclos mecânicos previsíveis (efeito *tiling repetitivo*).
2. **Sopa plana sem ordem causal:** no WFC clássico, todas as células competem no mesmo nível. Tentar escolher vegetação, pilares, paredes e terreno num único passo misturado leva a contradições artificiais e retrocessos (`backtracks`) sem sentido construtivo.
3. **Risco sobre a intenção do designer:** sem um modelo explícito de confiança espacial, uma regeneração automática pode modificar peças adjacentes cuidadosamente desenhadas pelo autor para "satisfazer" uma regra local.

Para tornar a ferramenta **prazerosa, adaptativa, não-repetitiva e fiel ao autor**, precisamos combinar quatro mecanismos complementares inspirados em biologia, termodinâmica estatística e ordem construtiva real.

---

## 2. Os Quatro Pilares do Sistema Probabilístico Co-Autoral

### Pilar 1 — Hierarquia de Regras: Invariantes Rígidas × Envelopes Regionais × Estocástica Local
*(Metáfora biológica: crescimento capilar e diferenciação celular)*

Em sistemas biológicos não existe nem "tudo aleatório" nem "grelha carimbada":
- **Nível 1 — Regras Rígidas Invioláveis (`P = 0` fora do domínio):** definem *onde* e *quando* algo pode existir.
  - Ex.: *"cabelo só cresce na região do couro cabeludo e após certas condições"*; no Solve-Me: *"relva não nasce debaixo de água"*, *"região `locked` e `protectedVoid` são intocáveis"*, *"pilares não pousam no vazio protegido"*, *"costuras partilhadas mantêm zero fenda"*.
- **Nível 2 — Campos Contínuos de Permissão / Densidade (`[0..1]`):** curvas suaves ditadas por eixos naturais (`NaturalFlowAxis`), altitude, declive (`normal.y`) e proximidade ao autor. Definem a *probabilidade regional* de ocorrer floresta densa, clareira, rocha exposta ou margem arenosa.
- **Nível 3 — Variação Estocástica com Inibição Lateral (*Blue Noise* / Folículos):** dentro da região permitida, nenhum elemento é colocado em espaçamento rígido de grelha nem em ruído branco puro (que aglomera). Usa-se **inibição lateral** (se uma árvore ou rocha grande nasceu num ponto `p`, a probabilidade de outra idêntica nascer a `< r_min` cai perto de zero, subindo suavemente até `r_ideal`). Resultado: padrões orgânicos sempre distintos, mas equilibrados e naturais.

---

### Pilar 2 — Probabilidade Dinâmica por Energia (Softmax) e Temperatura Controlada pelo Autor

Em vez de roleta fixa com `def.weight`, cada opção válida $c$ numa região $r$ recebe um **score contextual** $S(c, r)$ e é convertida em probabilidade via distribuição de Boltzmann / Softmax:

$$P(c \mid r) = \frac{\exp\big(S(c, r) / T(r)\big)}{\sum_{k \in \text{Válidos}(r)} \exp\big(S(k, r) / T(r)\big)}$$

Onde o **Score Contextual $S(c, r)$** combina:
1. **Afinidade de vizinhança e eixos** (já iniciado em `BIOME_TRANSITION_AFFINITY` + `NaturalFlowAxis`);
2. **Penalidade Anti-Repetição (Memória de Curto Prazo / Decaimento de Markov):**
   $$-\lambda_{\text{rep}} \cdot \text{freq}_{\text{vizinhança}}(c)$$
   Se várias regiões vizinhas acabaram de escolher exatamente a mesma variante ou módulo, o score dessa variante cai suavemente para a próxima região — eliminando blocos clonados;
3. **Bónus de Intenção do Autor:** fidelidade ao bioma/cota original quando não há conflito real.

E a **Temperatura Local $T(r)$** regula o quanto o sistema obedece vs. improvisa:
- **Perto de edição manual / peças `locked` ($d = 0..1$ saltos):** $T(r)$ muito baixa ($\approx 0{,}15$). O sistema fica **conservador e obediente**, adaptando apenas as costuras e transições mínimas para encaixar o que o autor fez sem distorcer o seu desenho.
- **Em zonas abertas de expansão automática ($d \ge 2$ ou áreas marcadas como "gerar natureza"):** $T(r)$ moderada ($\approx 0{,}75\text{–}1{,}2$). O sistema explora variações ricas, misturas de altura, clareiras e transições inesperadas, sempre sem violar nenhuma regra de Nível 1.

*(Ao contrário da simples escolha `argmax` usada no protótipo da Etapa 4 em `LocalEntropyWfcDirector.ts`, a amostragem Softmax com seed determinística por posição `frac(posição)` evita repetição mantendo reprodutibilidade exata quando desejado.)*

---

### Pilar 3 — Ordem Causal em Fases ("Receita do Bolo" / Construção de Casa)
*(Por oposição ao WFC em passo único plano)*

Tal como numa receita de bolo (*primeiro manteiga/base, depois ovos/estrutura, só no fim cobertura*) ou na construção real de uma casa (*escavar -> bater laje -> levantar pilares se o vão for largo -> erguer paredes -> pôr cobertura*), regras probabilísticas tornam-se **inteligentes, rápidas e legíveis** quando organizadas num **grafo acíclico de fases causais**:

| Fase | Papel na "Casa / Bolo" | O que decide | Tipo de regra dominante |
|---|---|---|---|
| **Fase 1 — Fundação e Macro-Eixos** | Terreno base, laje, leito de rio | Cotas, grelha `HalfEdgeTopology`, `grounded_flat` vs `faceted_excavated`, eixos `river`/`road`/`ridge` | Geométrica determinística + envelopes regionais |
| **Fase 2 — Infraestrutura e Suporte** | Pilares, fundações sob vãos | Pilares automáticos sob estradas/tabuleiros largos ou altos (`TransitionAndSupportBuilder`), omissão em vazios | Causal condicionada ao vão e carga estrutural |
| **Fase 3 — Invólucro e Transições** | Paredes, rampas, costuras | `material_blend_seam`, `step_apron_ramp`, beirais (`AdaptiveTerrainBuilder`), redução de fendas | WFC contextual + restrições topológicas locais |
| **Fase 4 — Pele, Floresta e Micro-Detalhe** | Reboco, árvores, pedras, musgo | Crescimento orgânico sobre superfícies estabilizadas nas Fases 1–3, usando *Blue Noise* + temperatura $T(r)$ | Probabilidade estocástica + inibição lateral |

**Benefício direto:** cada suporte (como um pilar ou muro de contenção) só aparece porque uma fase anterior criou a condição estrutural que o justifica — exatamente como o usuário descreveu (*"se a casa for larga, constrói suporte; cada suporte tem um sentido na regra do mundo"*).

---

### Pilar 4 — Duas Entropias Cooperativas: Incerteza (Shannon) vs. Perturbação ("Cão Nervoso")

Para o sistema ajudar em vez de atrapalhar, ele deve distinguir matematicamente **o que precisa de ser decidido** de **o que tem permissão para mudar**:

1. **Entropia de Perturbação Local $E_{\text{dist}}(r) \in [0, 1]$ ("Cão Nervoso"):**
   - Em repouso ($E_{\text{dist}} = 0$), **nenhuma região é tocada**, mesmo que outra parte do mapa esteja a ser editada.
   - Ao editar uma face/região, injeta-se $E_{\text{dist}} = 1$ localmente e propaga-se um decaimento controlado até um raio limitado (`maxRadiusHops`, travado por `locked`).
   - Apenas o subgrafo "acordado" entra no ciclo de decisão — o resto do mundo permanece calmo.
2. **Entropia de Shannon $H(r) = -\sum_c P(c \mid r)\log_2 P(c \mid r)$ (Ordem de Colapso estilo Sudoku Inteligente):**
   - Dentro do subgrafo acordado pela perturbação, calcula-se $H(r)$ a partir das probabilidades Softmax válidas.
   - Regiões com **menor $H(r)$** (mais restringidas por vizinhos, altura ou eixo de rio) colapsam primeiro — tal como num Sudoku onde a casa com menos números possíveis resolve a ambiguidade para as vizinhas, evitando contradições sem precisar de apagar trabalho do autor.
   - Se a única alteração possível contradiz uma peça `locked` ou uma intenção explícita do autor, em vez de forçar a mudança às escondidas, o sistema sinaliza **conflito localizado + sugestão de ponte/rampa** (preview fantasma reversível).

---

## 3. Como Isto Torna a Construção Mais Prazerosa (Modo Co-Piloto para a Etapa 5)

Combinando estes quatro pilares no `LocalEntropyWfcDirector.ts` e `WfcSolver.ts`:
1. **Slider ou Perfil de Temperatura do Pincel ("Fiel <-> Criativo"):** o designer escolhe se quer o sistema quase cirúrgico junto às suas estradas/puzzles, ou mais ousado e orgânico ao preencher um vale ou arquipélago.
2. **Crescimento Biológico Progressivo ("Tempo / Idade" das Regiões):** árvores, relva, erosão nas margens e rochas acumuladas seguem uma curva dependente de condições locais (humidade do eixo `river`, declive, idade/maturidade), sem carimbar florestas idênticas.
3. **Preview Reversível Antes de Colapsar (*Ghost Diff*):** antes de confirmar o assentamento da entropia local num raio maior, o editor pode mostrar em *preview* o que a vizinhança propõe adaptar (rampas, margens, pilares, árvores), permitindo aceitar ou bloquear regiões com um clique (`locked`).
4. **Semente + Desempate Determinístico com Anti-Tiling:** manter `frac(posição)` somado à penalidade anti-repetição garante que clicar no mesmo sítio sem mexer em nada é estável, mas expandir uma região nunca produz "papel de parede" repetido.
---

## 8. Segunda ronda — WFC, reescrita, gramáticas e computação GPU

**Data:** 17 de dezembro de 2026  
**Estado:** estudo e direção de investigação; não constitui adoção de biblioteca ou decisão irreversível.

### 8.1. Separar a função de cada técnica

- **CSP/WFC:** reduz domínios de possibilidades e escolhe módulos que respeitam contratos de adjacência. É adequado para resolver os módulos dos Generation Slots.
- **Restrições não locais:** verificam propriedades que não se reduzem à compatibilidade entre vizinhos imediatos, como uma rota conectada entre dois pontos, ausência de ciclos ou separação mínima.
- **MarkovJunior:** aplica regras ordenadas de reescrita e pode usar inferência para procurar sequências que alcancem um estado futuro observado. É adequado para transformações macro/faseadas; não substitui o sistema de portas dos módulos.
- **Shape Grammars/L-Systems:** expandem uma forma em subestruturas hierárquicas e repetíveis. São adequadas à construção interna de um asset (ex.: massa principal → suportes → superfície → bordas → detalhes).
- **Cellular Automata/Blue Noise:** ajudam a simular processos locais e distribuir variação/elementos orgânicos; não definem sozinhos a topologia de gameplay.
- **Dual Contouring/Marching Cubes:** extraem superfícies de campos ou volumes; são técnicas geométricas, não solvers de compatibilidade.
- **WebGPU/compute shaders:** aceleram tarefas com grande paralelismo uniforme; não substituem automaticamente raciocínio sobre grafo, backtracking e decisões ramificadas.

### 8.2. Hierarquia de autoridade e incerteza

A ordem de resolução continua a ser:

1. **Regras duras:** locks, decisões explícitas, vazios protegidos, limites de gameplay, colisão, suporte e interfaces obrigatórias.
2. **Restrições de composição:** compatibilidade das portas, continuidade, relações estruturais e regras não locais (por exemplo, uma rota necessária).
3. **Preferências suaves:** materiais, bioma, variação, repetição, qualidade de composição e preferências estéticas.
4. **Escolha probabilística:** apenas entre candidatos que sobreviveram às regras duras e às restrições necessárias.

A entropia de Shannon mede a incerteza da distribuição de candidatos. Não mede naturalidade, beleza, segurança estrutural ou qualidade do gameplay. Esses objetivos continuam separados em métricas próprias. Temperatura de inferência de MarkovJunior, softmax do co-author e entropia de Shannon também não são a mesma grandeza.

### 8.3. Aplicação localizada

Uma edição em A deve atualizar os slots e relações cuja validade depende efetivamente de A. O solver pode propagar restrições ao longo das portas/dependências e parar quando os domínios deixam de mudar. Não deve reconstruir o mapa inteiro por defeito.

- Candidatos gerados e não aprovados continuam reversíveis.
- Um domínio vazio é conflito diagnosticável, não permissão para preencher o espaço com qualquer coisa.
- Um vazio intencional nunca é transformado em slot preenchível por inferência fraca.
- A conectividade global necessária deve ser declarada como requisito próprio, não inferida apenas de adjacência local.

### 8.4. Referência técnica prioritária

DeBroglie (C#, MIT) é o primeiro solver externo a comparar porque expõe topologia de grafo, modelo de adjacência genérico, pesos/seletores e constraints não locais, incluindo caminhos conectados. O código examinado também mostra um limite: o seu MeshTopologyBuilder pronto suporta apenas Cartesian2d/quatro direções. Para regiões DCEL com valência variável, precisamos de avaliar um adaptador/contrato de portas ou uma camada própria; não presumir integração direta.

O estudo TownBuilder/MesoGen suporta a separação entre superfície-base, slots e módulos com interfaces. MarkovJunior e gramáticas são complementos de maior escala/hierarquia. Ver inventário, limitações e licenças em `04-TOWNSCAPER-ALGORITMOS-ESTUDO.md`, secção 10.

### 8.5. Computação GPU

A GPU é candidata para atualizações maciças de campos, simulações de terreno, erosão, densidade, autómatos celulares e geração/atualização de malhas quando o trabalho é suficientemente uniforme. A primeira fonte de verdade da topologia e da resolução de conflitos mantém-se determinística e verificável na CPU, salvo benchmark comparativo que prove outra solução sem perda de explicabilidade.

**Nenhuma arquitetura GPU, WebGPU ou biblioteca externa foi integrada nesta ronda.**
