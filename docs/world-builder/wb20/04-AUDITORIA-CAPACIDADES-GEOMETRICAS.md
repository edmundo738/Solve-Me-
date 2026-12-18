# WB20 — Auditoria Conceptual de Capacidades Geometricas

**Data:** 2026-12-12 · **Pedido do proprietário** (pré-condição à Round 4.3) · **Sem alterações de código**
**Estado de referência:** `5bb19ee` (Round 4.2 publicada, aguarda revisão)

> Princípio orientador que esta auditoria protege:
> **"Não queremos apenas peças com formas diferentes. Queremos peças capazes de se
> adaptar, transformar e trabalhar juntas para produzir formas maiores e mais complexas."**

---

##0. O que as imagens da Round 4.2 mostram — e o que NÃO mostram

Três operações distintas, honestamente separadas:

| Operação | Descrição | Estado |
|---|---|---|
| **A. Definir uma forma** | Alguém escreve coordenadas de um polígono (no preview: `Wb20MeshPreview.tsx`; nos testes: `sideWall.test.ts`/`topSurface.test.ts`; nos cenários: `scenarios.ts` com `QUAD()`). | **Demonstrado** — mas é um HUMANO a escrever as coordenadas. |
| **B. Construir a geometria** | `TopSurfaceBuilder` triangula; `SideWallBuilder` extrude os segmentos; Three.js apresenta. | **Demonstrado e provado** (R4.1–4.1.3, R4.11,5 capturas medidas). |
| **C. Gerar uma forma nova** | O sistema recebe uma intenção (dimensão, estilo), aplica regras e produz uma plataforma não previamente escrita. | **NÃO demonstrado — não existe.** |

As imagens da Round 4.2 são A+B. Dizer que o World Builder "já cria plataformas orgânicas"
porque construiu correctamente os exemplos seria falso — e esta auditoria existe para
impedir essa confusão.

---

##1. Que partes do sistema CRIAM geometria (coordenadas novas)

| Mecanismo | O que cria | Estado |
|---|---|---|
| **`connection.ts → bridgeOutline(ringA, ringB)`** | SÍNTESE PROCEDURAL: escolhe o par de arestas mais próximo entre dois anéis e produz um outline NOVO (fita de4 vértices, meia-largura ≤0.5m, escolha de ordem anti-bowtie por área assinada) → `createRegion({ring: outline})`. Coordenadas calculadas, não escritas à mão. | **IMPLEMENTADO** — vocabulário geométrico estreito: uma só forma (quase-ponte reta de4 pontos). |
| **`triangulation.ts` (pontes/keyholes)** | Vértices INTERNOS (pontos de fusão de furo) para a malha — não altera a silhueta. | **IMPLEMENTADO** (interno à malha). |
| **`WorldKernel.createRegion({ring})` / `removeRegion`** | Registo/topologia DCEL de um anel FORNECIDO pelo chamador. Cria e remove REGIÕES; não gera formas. Não existem operações de merge/split que reescrevam contornos. | **IMPLEMENTADO** (mecanismo de registo; não é gerador). |
| **Geradores de teste `ring()` / `QUAD()`** | n-gon regular / retângulo alinhado — apenas em testes e cenários. | **PARCIAL** (só prova; regulares; não orgânico). |
| **Coordenadas escritas à mão** | Todos os cenários e formas de prova. | **IMPLEMENTADO** — mas é autoria manual, não geração. |

##2. Que partes apenas RECEBEM geometria pré-definida

| Componente | Recebe | Estado |
|---|---|---|
| `platformPlan.ts → planPlatform` | anel da região → `PlatformPlan` (área, centroide, estratos, elevação) | IMPLEMENTADO |
| `topSurfaceBuilder` / `triangulation` | `PlatformPlan` → malha superior | IMPLEMENTADO |
| `sideWallBuilder` | `PlatformPlan` → paredes | IMPLEMENTADO |
| `Wb20MeshPreview` / `Wb20Viewer` | planos/cenários → imagem | IMPLEMENTADO (mostra o DADO; não gera) |
| Construtores `StrataBandBuilder`, `UndersideBuilder`, `CollisionProxyBuilder` | contratos em `meshContracts.ts` | **APENAS PLANEADO** (sem ficheiro de implementação) |

##3. Onde é criada a irregularidade

**Resposta directa: em lado nenhum automaticamente.**

- Irregularidade actual = onde um humano escreve coordenadas (círculos, U, C, pentágonos —
  formas PROVA, não geração).
- A única irregularidade algorítmica é `bridgeOutline` — e é uma fita recta de4 pontos.
- **Não existe:** ruído, campos, grammáticas de formas, deformação adaptativa, suavização
  orgânica, variação a partir de semente.
- `silhouetteSeed` (hash determinístico de `regionId`+perímetro em `platformPlan.ts:169`)
  está calculado e guardado em proveniência, mas **nenhum consumidor o usa para variação**
  — é um gancho inerte, planeado para futuro.

##4. Onde é que as peças se conectam

| Nível | Mecanismo | Estado |
|---|---|---|
| **Topológico (DCEL)** | arestas partilhadas entre regiões; `findEdgeNeighbors`; vizinhança como autoridade. | IMPLEMENTADO |
| **Decisão de ligação** | `connection.ts`: gap, Δh, compatibilidade de materiais, espaço livre (sensor independente), veto DCEL → auto/executada, proposta, ou mantida separada; cascata de adaptação (`impact.ts` — verificado: **não mexe em coordenadas**, só reavaliação lógica/material). | IMPLEMENTADO |
| **Geometria na ligação** | `bridgeOutline` sintetiza a fita e cria a região-ponte. | IMPLEMENTADO (forma estreita) |
| **Nível MESH (costura)** | Duas plataformas vizinhas são malhadas INDEPENDENTEMENTE: cada uma extrude a sua aresta partilhada → paredes duplicadas costas-costas na montagem; não existe costura, fusão de vértices nem transição de superfícies entre peças. | **INEXISTENTE** |
| **Transições superfície↔superfície** (uma superfície transformar-se noutra, degraus, rampas entre elevações) | — | **INEXISTENTE** |

##5. Que mecanismos criam geometria NOVA sem coordenadas manuais

1. **`bridgeOutline`** — o ÚNICO existente (síntese de fita entre dois anéis).
2. **`proposeFill`** — NÃO cria formas: os candidatos são decisões de material
   (`keep_open`/`fill_grass`/…); o preenchimento reutiliza o outline JÁ EXISTENTE do vazio.
3. **Nada mais.** Não há "intenção → forma" em lado nenhum do sistema.

##6. O que existe realmente para transformar uma plataforma simples em estrutura orgânica

**Honesto: ainda não há um caminho completo.** O que existe:

- ✔ Geometria CORRECTA para contornos dados (superfície + paredes, provada);
- ✔ Mundo lógico verdadeiro (DCEL, ocupação, propostas, cascata, ligações);
- ✔ Um gerador de ligação (pontes) com regras espaciais e materiais;
- ✔ Ferramentas de observação (viewer de topologia + preview3D da malha).

O que falta para "orgânico" é precisamente a camada do meio: **gerar e adaptar contornos**
(sem coordenadas manuais), **juntar peças a nível de malha** e **dar identidade de
camadas/materiais à geometria**.

##7. Capacidades que NÃO existem

Geração orgânica de contornos · sistema de formas adaptativas (intenção→forma) ·
variação determinística a partir de semente · transições entre superfícies ·
costura de malhas entre peças · estratos/underside/colisão (só contratos) ·
composição procedural de conjuntos · editor visual · mecânicas de jogo
(construir/destruir/escavar) · validação visual completa (Round4.6).

---

## Tabela de classificação (implementado / parcial / planeado / inexistente)

### Estágio1 — Geometria fundamental: **PARCIALMENTE IMPLEMENTADO**
| Capacidade | Estado |
|---|---|
| Superfície superior com furos, pontes, validação topológica | **IMPLEMENTADO** (R4.1–4.1.3) |
| Paredes laterais (exterior+furos, orientação provada) | **IMPLEMENTADO** (R4.2) |
| Estratos/bandas de materiais | **APENAS PLANEADO** (contrato + tabela de espessuras decidida) |
| Base inferior (underside) | **APENAS PLANEADO** (contrato) |
| Colisão (`CollisionProxy`, `CollisionSource`) | **APENAS PLANEADO** (contrato + doutrina) |
| Adaptação de render (BufferGeometry) | **PARCIAL** (preview consome buffers directamente; adaptador de produção não existe) |

### Estágio2 — Sistema de formas adaptativas: **INEXISTENTE**
(Existe apenas `bridgeOutline` e geradores de teste regulares. `silhouetteSeed` = gancho inerte.)

### Estágio3 — Sistema de camadas: **APENAS PLANEADO**
(Decisões de espessura por material registadas; construtor não existe; Round4.3 na sequência.)

### Estágio4 — Sistema de conexão: **PARCIALMENTE IMPLEMENTADO**
| Capacidade | Estado |
|---|---|
| Decisões de ligação (gap/Δh/materiais/espaço/veto DCEL) | **IMPLEMENTADO** |
| Síntese de ponte (outline novo) | **IMPLEMENTADO** (forma estreita) |
| Cascata de adaptação pós-mudança | **IMPLEMENTADO** (lógica/material; sem reconfiguração de coordenadas) |
| Costura de malha / transições entre peças | **INEXISTENTE** |

### Estágio5 — Composição procedural: **INEXISTENTE**
### Estágio6 — Editor visual: **INEXISTENTE**

---

## Respostas directas às perguntas do proprietário

1. **Criam geometria:** `bridgeOutline`, triângulo-interno da malha, `createRegion/removeRegion`
   (registo), geradores de teste, autoria manual. **Recebem:** planPlatform, todos os
   construtores Round4, viewers.
2. **Irregularidade:** criada apenas por mãos humanas; algoritmo = só a fita de ponte.
3. **Conexões:** DCEL (topologia) + `connection` (decisão+síntese); a nível de malha = não.
4. **Sem coordenadas manuais:** `bridgeOutline` é o único mecanismo.
5. **Para o orgânico:** falta a camada de geração/adaptação de contornos — é o vazio central.
6. **Não existem:** as7 capacidades listadas na secção anterior.

## Novo requisito de trabalho (registrado, vinculativo a partir da próxima capacidade geométrica)

> **Cada capacidade geométrica importante precisa de uma demonstração que prove que
> consegue produzir resultados DIFERENTES, não apenas os exemplos programados.**

Para o sistema de formas adaptativas, o padrão de aceitação será o cenário completo do
proprietário: pedir plataforma → escolher dimensão aproximada → pedir forma irregular →
gerar várias possibilidades → alterar uma parte da geometria → ver ligações e transições
reconstruídas → bloquear uma região e verificar que o resto respeita a decisão.
Cinco polígonos previamente desenhados NÃO contarão como demonstração de geração.

## Posição do proprietário preservada

Não transformar o Solve-Me num construtor de blocos com formatos diferentes: o objectivo é
um sistema capaz de construir mundos através de REGRAS geométricas, espaciais e
estruturais. Rigor sobre velocidade; uma responsabilidade de cada vez.

## Estado

Auditoria entregue **sem alterações de código**. Round 4.3 (estratos) **não iniciada** —
aguarda revisão e decisão do proprietário sobre a sequência.
