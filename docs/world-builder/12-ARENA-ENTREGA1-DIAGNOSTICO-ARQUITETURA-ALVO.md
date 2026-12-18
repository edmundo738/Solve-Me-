# 12 — Entrega Arena: Diagnóstico confrontado com o código, arquitetura-alvo e caminho

**Data:** 17 de dezembro de 2026
**Estado avaliado:** branch `arena/fb6ce274-solve-me` @ `94120c5` (inclui `f158e15` = merge de `main`/`ac4d0d2` com a implementação das Etapas 1–5 do Gemini).
**Ambiente das evidências:** Linux x64 container (cloud) — **não** Intel UHD 620; medições rotuladas como tal.
**Comandos-execução desta avaliação:**
- `npm run test` → **165/166 passam, 17 ficheiros** (falha única: `system3` baseline, linha de rampa, intocada)
- `npx vitest run stage1…stage5` (via suite completa) → stage1 **25/25** (1 259 ms), stage2 **9/9**, stage3 **8/8**, stage4 **7/7**, stage5 **4/4**
- `npx tsc --noEmit` → 0 · `npm run build` → 913 ms (registado no merge; commit de docs não altera código)
- Greps de integração, assinaturas de API e leituras integrais: `HalfEdgeTypes.ts` (156 ln), `LegacyGridTopologyAdapter.ts` (194 ln), `05-STAGE1-HALFEDGE-DCEL.md` (114 ln), nomes dos 25 testes stage1, API pública de `HalfEdgeTopology` (25 métodos públicos), assinatura de `buildLayeredIslandMesh`.

---

## 1. Diagnóstico do estado real (confrontado com o código)

### 1.1 O que o projeto já consegue fazer (demonstrado, não presumido)

**Frente A — topologia (Etapa 1, Gemini):**
- Subdivisão planar **2.5D Half-Edge/DCEL** completa em `src/level-builder/topology/` (**3 137 ln**, 7 módulos): regiões tri/quad/pent/polígonos côncavos, furos e vazios protegidos, camadas verticais (`layer`), elevação `baseY/topY` por região.
- **Os 6 requisitos da Missão 01 estão cobertos por testes reais** (§8): criação+validação, partilha aresta/vértice, adjacência distinguida (`edge_shared` | `vertex_only` | `nearby_disconnected`), consulta ponto→região (`queryRegionAtPoint` testado em interior/exterior/furo/ilha-em-furo), fronteiras (`twinEdgeId === null` explícito), serialização byte-a-byte.
- **Autoridade do designer dentro da topologia**: `locked`, `protectedVoid`, `origin`, erros `LOCKED_PROTECTED`, mutações transacionais com rollback O(k local) (Caso 16: rollback 100 %).
- **Fuzzing determinístico** de 80 operações mistas mantém invariantes a cada passo; validador exaustivo (`validateTopology`, 7 invariantes documentados).
- **Grelha como recurso auxiliar, nunca autoridade**: `LegacyGridTopologyAdapter` converte `LevelAsset/Grid3D` → regiões quadrilaterais conformes **sem tocar no original**, com skip-reasons, metadados e `regionByLegacyInstanceId` (prova de ida; a volta usa a conversão inversa quad→células — ainda não existe função dedicada).
- Desempenho medido e documentado com honestidade: 1 000 regiões → ~0,25 ms/região, ~4,6 µs/query, serialização 7,9 ms (container cloud).

**Pilha nova que já se apoia no DCEL (9 653 ln no total dos 5 grupos):**
`separation/` (overhang, offset poligonal, mesh separada — geometria visual ≠ lógica), `adaptive-terrain/`, `composition/` (**inclui `buildLayeredIslandMesh(topology, regionId, profile)` — ilha flutuante em camadas geológicas gerada A PARTIR de uma região DCEL**, testada em S4.2), `coauthor/` (atualização incremental local + WFC local), `WfcSolver`/`LocalEntropyWfcDirector`.

**Frente B — pipeline3D:** **não existe glTF nem .glb/.gltf no repo** (grep loader = 0, find modelos = 0). Todo o3D é **BufferGeometry procedural** (`GameEngine`, `models.ts`, `RoadMeshBuilder`, `TransitionBuilder`, `AdaptiveTerrainBuilder`, `LayeredIslandMeshBuilder`). Isto é um facto: os assets plataforma serão procedurais ou exigem um loader novo (decisão em §6).

**Rede de regressão:** 16 testes de sistema/autoridade/mapa/WFC +5 suítes stage — 165/166, falha única conhecida e identificada (`system3`, `maxDyPerStep 0.1147 < 0.085`).

### 1.2 Como o consegue fazer atualmente

O caminho vivo do editor continua **integralmente grid**: `updatePointerHover → evaluateHover(worldToGridCell) → occupancy.reserve → instantiate → adaptRoad/Terrain → syncPhysics → rebuildDecorations → save`. A topologia nova **não é importada por `DevTileBuilderEngine`** (grep `topology|HalfEdge|SpatialRegion` no motor = 0 ocorrências); ela é exportada por `level-builder/index.ts` e consumida apenas pelos módulos novos (adaptive-terrain, coauthor, composition, separation).

### 1.3 O que impede a experiência pretendida

1. **Realidade dual sem ponte**: o DCEL existe e é bom, mas o editor não o usa — não há um único fluxo do utilizador que passe pela topologia. O utilizador continua preso à grelha de2 m.
2. **Validação apenas automática**: zero validação visual dos módulos novos (sem screenshots, sem cena) — o mandato proíbe confundir testes com validação visual.
3. **Escala futura não garantida**: fallback linear em `getOrCreateVertex` (auto-documentado no doc Etapa1) — cliff de performance >5 000 regiões.
4. **Gerador de malha ainda não existe como serviço**: `composition/` tem gerador de patches centro→periferia (S4.1), mas não há `SizingField`/`RegularityField` nem o pipeline pontos→triângulos→quads→relax do briefing `11-`.
5. **Editor é um gestor gigante** (`DevTileBuilderEngine` ~1 700 ln + `DevBuilderStudio` ~1 500 ln após merge) — qualquer integração nova nejunta-o mais; o super prompt §12 avisa contra.
6. **Dois WFC** (`WfcSolver` grid vs `LocalEntropyWfcDirector` sobre regiões) — caminho de consolidação por definir.
7. **system3** continua a falhar (baseline; não tocar sem tarefa própria).
8. **Numeração de docs colidida** (dois `05-*`: auditoria Etapa0 e stage1) — higiene menor.

---

## 2. Mapa dos sistemas e dependências

| Sistema | Papel atual | Estado | Dependências críticas | Veredito |
|---|---|---|---|---|
| `topology/` (7 ficheiros,3 137 ln) | DCEL2.5D + índice + serialização + adaptador | **Novo, testado (25/25)** | nenhum do editor (puro) | **Núcleo — evoluir** |
| `composition/` (patches, ilhas camadas, transições+suportes, entropia local) | Ilha-flutuante/mesh a partir de regiões | **Novo, testado (7/7)** | `topology/` | **Núcleo da Frente B — evoluir** |
| `separation/` | Geometria visual descolada da lógica | **Novo, testado (9/9)** | `topology/` | Manter |
| `adaptive-terrain/` | Superfície adaptativa por campos | **Novo, testado (8/8)** | `topology/` | Manter |
| `coauthor/` | Edição incremental local + proposta/aceitação | **Novo, testado (4/4)** | `topology/` | Manter (autoridade) |
| `DevTileBuilderEngine` + `Grid3D` + `GridOccupancyMap` | Caminho vivo do editor (hover→peça→malha) | **Legado, funcional** | `GridOffset` 13 f./80, `cellSize` 5 f./37 (Etapa0) | **Ponte de integração — não substituir agora** |
| `WfcSolver` | WFC sobre grelha 12×12 | Funcional, testado | caixa de região grid | Consolidar com `LocalEntropyWfcDirector` depois |
| `designerAuthority` | locked/undo/redo/import-report | Funcional (+9 testes) | `asset.blueprint.lockedCells` | **Alinhar com `SpatialRegion.locked`** |
| `RoadMeshBuilder` / `TransitionBuilder` / `TerrainAdaptation` | Estradas spline, transições, adaptação | Funcional | pontos livres / células | Evoluir para fronteiras de região |
| `PhysicsWorldFacade` + `evaluateSurface` | Colisão e superfície | Funcional; system3 falha | grade atual | Preservar; colisão futura independente |
| `StarterTileCatalog` | ~31 definições + geometria `2` m hardcodada | Funcional | footprint/anchorCell | Fonte do legado + matéria-prima de variação |

**Ponto-chave:** a dependência do jogo em `GridOffset/anchorCell/footprint` (Etapa0: 80/81/12 ocorrências) está **inteira no caminho legado**; a pilha nova não a herda. A fronteira entre os dois mundos é hoje nula — é aí que se constrói a ponte.

---

## 3. Problemas estruturais que limitam a visão

1. **A topologia é ilha** (semântica dupla): código excelente, testes excelentes, **zero consumidores no fluxo do utilizador**. Enquanto isso não mudar, a reforma é papel bonito (o risco que o diretor nomeou explicitamente).
2. **Sem caminho de ida-e-volta completo**: `LegacyGridTopologyAdapter` faz grid→regiões; **não existe** regiões→instâncias legadas nem regiões→renderizador. Sem isso, nem undo do legado nem visualização.
3. **Interface de intenções não existe ainda**: o gesto do designer (clicar face/aresta/percurso) mapeia hoje para `worldToGridCell` — não há camada que interprete intenção sobre regiões.
4. **Escala**: fallback linear de vértices; validação global O(n) por mutação (aceitável até ~1k, rever acima).
5. **Perf sem medição em alvo real**: tudo medido em cloud; UHD620/12 GB continua só como alvo declarado.
6. **Acoplamento de UI**: lógica de menus/estúdio misturada com apresentação em `DevBuilderStudio` (~1 500 ln) — regressões visuais são caras.
7. **Dois sistemas WFC e dois geradores de terreno** (legado `TerrainAdaptation` vs `adaptive-terrain/`) — convergência por planificar, não por apagar.

---

## 4. Arquitetura-alvo e justificação

**Princípio (mantido do CP-0006 e reforçado pelo super prompt):** três dimensões separadas, uma fonte de verdade topológica.

```
┌─ INTENÇÃO (gestos do designer) ─────────────────────────────┐
│  face superior→crescer · aresta→continuidade · traço→percurso │
└──────────────────────────┬──────────────────────────────────┘
                           ▼
┌─ A · TOPOLOGIA (fonte de verdade lógica) ───────────────────┐
│  HalfEdgeTopology/DCEL2.5D (EXISTE, TESTADO)                │
│  + campos: SizingField, RegularityField (a criar)           │
│  + gerador de malha pontos→tri→quads→relax (a criar)        │
│  + índice espacial (EXISTS) · serialização determinística   │
│  + adaptador grid legado (EXISTS) + volta regiões→legado    │
└───────┬──────────────────────────────┬─────────────────────┘
        ▼                              ▼
┌─ B · ASSETS ADAPTATIVOS ──────┐ ┌─ C · GEOMETRIA VISUAL ──────────┐
│ família plataforma (componentes│ │ LayeredIslandMeshBuilder (EXISTE)│
│ topo/solo/stratos/raízes/decor)│ │ SeparatedMeshBuilder (EXISTE)    │
│ adapta-se a1..N regiões        │ │ TransitionAndSupport (EXISTE)    │
│ colisão INDEPENDENTE da visual │ │ sobreposição visual ≠ conexão    │
└──────────────┬───────────────┘ └──────────────┬──────────────────┘
               └──────────► THREE.js ◄───────────┘
                           ▼
┌─ D · GAMEPLAY (inalterado nesta fase) ──────────────────────┐
│ PhysicsWorldFacade · evaluateSurface · navegação · autoridade│
└─────────────────────────────────────────────────────────────┘
```

**Justificação por evidência:**
- A camada A **já existe e passa nos seus testes** — reconstruí-la seria vaidade; falta-lhe campos, gerador e ponte.
- A camada B/C tem os primeiros blocos reais (`buildLayeredIslandMesh` = ilha a partir de região DCEL com estratos, keel, jitter de seed, materiais por grupos) — é a semente exata das plataformas voadoras.
- A separação lógico/visual **já é demonstrada** por `separation/` — não é conceito, é código testado.
- O caminho legado continua a dar gameplay (testes1–11 verdes); substituí-lo de uma vez viola "não apagues sem demonstrar".
- **Grid vira índice auxiliar** (adaptador existe) — exatamente o veredito da auditoria Etapa0.

---

## 5. Caminho de desenvolvimento (com dependências)

| # | Fase | Entrega pequena e verificável | Depende de | Critério de passagem |
|---|---|---|---|---|
| **P0** | **Ponte de leitura** | Overlay/debug no editor: mapa legado→DCEL e volta (`regions→instances`), botão que converte e mostra contagem+validação | adaptador ida (existe) + função volta (nova) | conversão ida-e-volta de `DemoShowcase`/`Ilha do Vento` sem perda (0 skipped, valid=true, snapshot igual) |
| **P1** | **Ponte de escrita** | Colocar/apagar peça passa por `createRegion/removeRegion` no layer atual, mantendo ocupação legada sincronizada | P0 | teste: peça nova cria região; apagar remove; estado anterior restaurável (autoridade) |
| **P2** | **Visualização da topologia** | Render de wireframe de regiões + realce aresta/vértice/proximidade no modo build (prova da relação ≠ conexão) | P1 | screenshot + teste de classificação das4 relações no ecrã |
| **P3** | **Campos + gerador experimental** | `SizingField`/`RegularityField` + pontos→tri→quads→relax → DCEL (slice do briefing `11-`) | A existe | testes de propriedades (bandas3–9 m, ≥70 % quads centro, seed→byte-a-byte) |
| **P4** | **Família plataforma (Frente B)** | 3 variantes procedurais paramétricas (natural/rochosa/mista) construídas sobre `buildLayeredIslandMesh` + variação de silhueta por seed/região | P0 (região de entrada) |3 variantes visíveis + adaptação a2 regiões de contorno diferente (screenshot) |
| **P5** | **Intenção→ação** | Gestos face/aresta/traço sobre regiões → operações DCEL transacionais | P1+P2 | casos de gesto com razão/estado preservado |
| **P6** | **WFC sobre regiões** | Consolidar `WfcSolver`/`LocalEntropyWfcDirector` com adjacência real do DCEL | P3 | suite WFC verde + teste de adjacência por aresta |
| **P7** | **Física/colisão por regiões** | Superfície caminhável derivada de regiões; reavaliar system3 **em tarefa própria** | P1 | system3 tratado à parte, nunca silenciosamente |
| **P8** | **Gramática de regras/exemplos** | Regras com proveniência (A exemplos + B explícitas + C descobertas testáveis) | P3+P5 | regra proposta não aplicada sem aprovação |

**Regra transversal:** cada fase fecha com `tsc0 +165/166 mínimo + evidência visual quando aplicável + registo de limitações`.

---

## 6. Primeiro conjunto de alterações concretas (a executar após aprovação do diretor)

Ordem pequena, verificável, sem reforma global:

1. **Fechar lacunas de revisão da Etapa 1** (já identificadas com evidência):
   a. testes de classificação `location: 'boundary_edge' | 'boundary_vertex'` no `queryRegionAtPoint` (hoje só interior/exterior/furo);
   b. `getOrCreateVertex` → varrimento dos 4 buckets vizinhos em vez de fallback linear (limitação auto-documentada);
   c. teste de ida-e-volta **quad→região→quad** do adaptador (hoje só ida).
2. **`regionsToLegacyInstances`** (função inversa do adaptador) + teste de perda-zero — é o Pré-Requisito de P0.
3. **P0/P1 ponte** no `DevTileBuilderEngine` como módulo novo (`topologyBridge.ts`), não crescendo o gestor gigante: conversão no load, criação/remoção de regiões nos gestos, relatório de validação no snapshot.
4. **Família plataforma (Frente B)** em módulo novo `platforms/` sobre `buildLayeredIslandMesh`: perfil estratigráfico paramétrico ×3 (natural/rochosa/mista), seed→silhueta,3 screenshots; interface `adaptToRegion(topology, regionId)` já testável sem UI.
5. Relatório curto por entrega com: comando, resultado, ambiente, limitação.

**Não farei (sem autorização):** apagar legado, migrar níveis, merge p/ `main`, tocar em system3, gramática completa, novo loader glTF (decisão pendente: procedural vs loader — recomendo **procedural** dado o pipeline existente e o alvo UHD620).

---

## 7. Critérios de validação e evidências que serão recolhidas

| Tipo | O que | Como se prova |
|---|---|---|
| Topologia | invariantes, transações, determinismo | `vitest run stage1` (25 casos) + novos casos de fronteira |
| Regressão | nada partiu | `npm run test` ≥165/166, system3 identificada |
| Types/build | integração | `tsc --noEmit`=0, `build` <2 s |
| Ponte | ida-e-volta sem perda | teste round-trip + relatório `skipped=0` |
| Visual | wireframe/ilhas/plataformas | **screenshots reais** (recipe CDP já validado na sessão), nunca "testes = visual" |
| Performance | escala | micro-bench em cloud **rotulado** + nota de que falta medição UHD620 |
| Decisões | rastro | docs `13-*`, checkpoints, limitações registadas |

---

## 8. Avaliação da Missão 01 (primeira resposta, com evidências)

### Frente A — checklist "Primeira entrega"
| Requisito | Estado | Evidência |
|---|---|---|
| Criação e validação de regiões | ✅ | Casos 01–03 + `validateTopology` (7 invariantes) + rejeição Casos 11–12 |
| Vértices e arestas partilhadas | ✅ | Caso 06 (aresta), Caso 07 (só vértice), Caso 13 (reciprocidade twin) |
| Adjacência aresta vs vértice vs proximidade | ✅ | `classifyRegionRelation` + Casos 06/07/08 (`nearby_disconnected` a0,05 m) |
| Consulta posição→região | ✅ (1 lacuna) | Casos 02/03/10/20 testam interior/exterior/furo; **falta classificação de fronteira `boundary_edge/vertex`** → item 6.1a |
| Fronteiras consistentes | ✅ | Caso 09 (`twinEdgeId===null`), Caso 10 (furos), invariantes 5–7 |
| Serialização determinística | ✅ | Caso 17 (byte-a-byte + rejeição de corrupção) |
| Grelha = auxiliar, não autoridade | ✅ | `LegacyGridTopologyAdapter` não-destrutivo, Caso 19 (DemoShowcase33/33, Ilha do Vento) |
| Autoridade (locked/undo/redo) | ✅ na topologia | `LOCKED_PROTECTED`, rollback Caso 16; undo/redo do editor intacto (`4a86823`) |
| **Veredito Frente A** | **Fundação APROVADA com3 itens de melhoria** (6.1a-c) | Nada obsta P0 |

### Frente B — estado
- Pipeline real: **procedural, sem glTF**; `LayeredIslandMeshBuilder` já faz ilha flutuante estratificada a partir de região DCEL (S4.2 verde) — **é o motor natural da família plataforma**.
- **Falta:** perfis paramétricos ×3 variantes, interface `adaptToRegion`, screenshots, estudo de variação de silhueta.
- **Não farei:**3 modelos rígidos isolados (proibido pela regra de adaptatividade).

### Integração entre frentes (o que já funciona vs forçado)
- **Já funciona (teste):** topologia→mesh de ilha camada (S4.2), patches centro→periferia (S4.1), suportes evitando vazio protegido (S4.5), WFC local preservando `locked` (S4.6).
- **Ainda não existe:** editor→topologia (P0/P1) e plataformas→família paramétrica (P4).
- Interfaces necessárias identificadas: `regionsToLegacyInstances`, `adaptToRegion`, bridge de gestos — **sem integração artificial nesta entrega**, conforme mandato.

### Relatório curto
- **Feito:** leitura integral da branch (código+docs), baseline executada, API/limites do DCEL verificados, integração real mapeada, lacunas encontradas com linha/caso, arquitetura-alvo e8 fases definidas.
- **Funciona:** fundação DCEL + pilha nova (53 testes stage verdes) + ilha-a-partir-de-região.
- **Falhou/não existe:** ponte editor↔topologia, inverso do adaptador, classificação de fronteira em testes, visualização, UHD620 medido, glTF.
- **Próximo passo:** aprovar item §6 (5 passos) → executo P0 + lacunas + primeira família plataforma, com evidências por passo.

---
*Limitações desta avaliação: não corri o fuzzing adversarial extra sugerido no doc Etapa1 (arestas quase-paralelas, furos côncavos múltiplos, moveVertex grau≥4) — fica como trabalho de revisão da próxima iteração; medições de perf não foram repetidas (confio nas tabelas do doc Etapa1 rotuladas como cloud).*
