# WB20 ·01 — Arquitetura e Contratos

**Estado:** fundação implementada (checkpoint WB20-01,2026-12-17). Este documento descreve o que EXISTE (verificado por testes) e o que é contrato para o futuro.

## Fronteiras de módulo (o que comunica com o quê)

```
src/wb20/                       ← nova geração (namespace próprio)
├── contracts.ts                ← FRONTEIRA ÚNICA de tipos entre sistemas
│     RegionSpec · Selection · RegionRelations
│     LogicalOccupancy · VisualGeometry · CollisionShape   (3 camadas separadas)
│     PlatformPlan · Rule · Alternative · EntropyReport · OperationReport
├── WorldKernel.ts              ← fachada integrada (única porta de entrada)
│     createRegion · removeRegion · assignMaterial · select · relations
│     evaluateBoundaries · proposeFill · planPlatform · explainLast
│     validate · snapshotState · getLogical/getVisual/getCollision
├── impact.ts                   ← propagação por CONSEQUÊNCIA (sem raio fixo)
├── coAuthor.ts                 ← regras + softmax(T, seed) + Shannon + sensores
│     proposeAlternatives · selectAlternative · DEFAULT_RULES · mulberry32
├── platformPlan.ts             ← região DCEL → plano de plataforma (Frente B)
└── wb20.test.ts                ← demonstração executável D1–D10 (17 testes)

Backend autorizado: src/level-builder/topology/ (linha Half-Edge, Etapa1)
  — o kernel importa APENAS de lá. Nenhum import de core/, dev/, schema/,
    tiles/, wfc/ legados em src/wb20/ (regra1.1 do mandato).
```

## Fluxo de uma operação (integrado por construção)

```
intenção (RegionSpec/Selection/material)
   → WorldKernel valida e executa transação no DCEL
   → computeImpact(before→after) → conjunto afetado + fronteira de paragem
   → validateTopology() → integridade
   → OperationReport {afetados, preservados, propagationStoppedAt, costMs,
                      entropy?, alternatives?, explain}
   → explainLast() / sensores (evaluateBoundaries, snapshotState)
```

## Três camadas (contrato, não convenção)

| Camada | Tipo | Regra |
|---|---|---|
| Ocupação lógica | `LogicalOccupancy` | fonte de verdade = DCEL; `locked`/`protectedVoid` respeitados em toda mutação |
| Geometria visual | `VisualGeometry` | `overhangMeters` pode exceder a fronteira; **nunca** altera relações topológicas (provado em D6) |
| Colisão | `CollisionShape` | derivada de forma independente (`walkableTop`, `baseY/topY`, `clearance`) |

## Co-autoria (contrato)

- Candidatos → regras (`material_transition`, `avoid_repetition`, `protected_void_stays_open`) → score → **softmax com temperatura e seed** → probabilidades.
- `EntropyReport` com4 campos separados (princípio14): `shannonUncertainty`, `structuralCoherence`, `repetitionRisk`, `candidateDiversity`.
- Sem alternativa coerente → `coherent:false` + explicação "CONFLITO" (nunca inventar).
- Propagação de impacto (`impact.ts`): BFS só avança quando a fronteira (a,b) mudou entre snapshot antes/depois; vizinhos inalterados entram em `propagationStoppedAt` (D8).

## Ainda NÃO existe (contratado, por construir)

- Integração com editor/UI — **fora de âmbito desta fundação** (mandato: não adaptar o editor antigo; o editor novo vem depois).
- Renderização/screenshot da topologia (instrumentos visuais §8.1) — próximo checkpoint.
- Regras descobertas (fonte C) e proveniência completa (§6 do mandato).
- Gramática de grafos (geometria/composição/relações).
- Escala >5k regiões (linear fallback do backend; medir antes de otimizar).
---

## 5. Camada de slots de geração e contratos de interface — proposta em investigação

**Estado: PROPOSTA, NÃO IMPLEMENTADA, NÃO APROVADA COMO DECISÃO FINAL.** Esta camada é uma hipótese de integração derivada do estudo TownBuilder, MesoGen e DeBroglie. Não substitui nem duplica o DCEL.

### 5.1. Responsabilidades

- **DCEL / World Topology:** continua a ser a fonte de verdade de regiões, vértices, arestas, elevação, adjacência, locks e vazios protegidos.
- **Generation Slots:** representação derivada dos espaços em que um solver pode escolher uma composição. Um slot pode corresponder a uma região, a uma subdivisão de região ou — questão ainda aberta — a uma composição que envolve várias regiões.
- **Port / Interface Catalog:** descreve as condições de ligação entre slots e módulos. Uma porta não é apenas uma etiqueta: pode incluir papel semântico, orientação, perfil geométrico, elevação, largura, requisitos estruturais e compatibilidade.
- **Solver:** recebe o grafo de slots e contratos de portas. Não define a topologia espacial autoritativa nem pode sobrepor-se à intenção do designer.
- **Asset Geometry Adapter:** adapta a geometria visual ao espaço e às interfaces aprovadas. Ocupação lógica, overhang visual e colisão continuam independentes.

### 5.2. Contrato conceptual (nomes provisórios)

Um slot deverá poder identificar, no mínimo:
- identidade própria e versão;
- região/regiões DCEL proprietárias (`ownerRegionIds`);
- footprint ou domínio lógico, layer/elevação e portas disponíveis;
- estado de autoridade (bloqueado, protegido, gerado, não resolvido);
- domínio transitório de variantes admissíveis e estado de resolução;
- proveniência, seed e relatório de explicação.

Uma porta deverá descrever:
- posição/aresta de origem e frame local/orientação;
- papel (terreno, falésia, margem de água, suporte, caminho, raiz, vazio, etc.);
- perfil geométrico e parâmetros relevantes (altura, largura, secção);
- identificador de interface/compatibilidade e regras de transformação;
- se a ligação é obrigatória, opcional, de fronteira ou proibida.

Uma ligação deverá registar os dois slots/portas, a relação topológica que a autoriza (aresta partilhada, vertical, suporte, acesso) e a orientação inversa. **Proximidade métrica, por si só, não cria uma ligação.**

Os domínios e decisões do solver são dados transitórios/reconstruíveis; não se tornam uma segunda fonte de verdade em paralelo com o DCEL. Uma proposta não confirmada não efetiva uma ligação.

### 5.3. Algoritmos e limites de referência

- DeBroglie é a referência externa prioritária para comparar WFC/CSP em grafos e constraints não locais. O seu `GraphTopology` e `GraphAdjacentModel` são relevantes; o `MeshTopologyBuilder` pronto é limitado a `Cartesian2d`/quatro direções, pelo que não se deve presumir suporte direto para toda a valência variável do DCEL.
- TownBuilder/MesoGen são referências para espaços duais, interfaces e deformação de módulos. As implementações originais são mais restritas do que a topologia do Solve-Me.
- MarkovJunior pode orquestrar reescritas macro/faseadas; Shape Grammars podem decompor assets; CA/Blue Noise podem produzir variação local. Nenhum substitui o contrato de slot/porta.
- WebGPU pode acelerar campos e simulações paralelas; não é assumido como solver de grafo ou de backtracking.

### 5.4. Integração com o kernel

A intenção passa por uma futura fronteira explícita (nome provisório: `GenerationSlotGraph`) consumida pelo solver, com adaptador unidirecional da topologia autoritativa. A camada deve expor domínio, links, invalidação/impacto local, conflito e explicação ao `WorldKernel`; não deve importar o editor ou o sistema legado.

**Ainda não existe** `GenerationSlotLayer`, catálogo de interfaces ou ligação DeBroglie/WFC ao `WorldKernel`. A questão de slots multi-região permanece em Q-003. Esta secção não autoriza implementar/copiar qualquer biblioteca externa.
