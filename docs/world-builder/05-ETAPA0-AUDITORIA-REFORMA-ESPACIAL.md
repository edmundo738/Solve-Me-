# 05 — ETAPA 0: Auditoria da reforma espacial irregular (Super Prompt)

**Data:** 17 de dezembro de 2026
**Instrução de origem:** `SUPER-PROMPT-IRREGULAR-ADAPTIVE-GRID.md` (430 linhas, lido na íntegra em `docs/world-builder-research` @ `4b5a643`) + `CP-0006-irregular-adaptive-spatial-grid.md`.
**Branch auditada:** `arena/fb6ce274-solve-me` @ `4a86823` (HEAD igual ao citado no CP-0006 §7).
**Método:** leitura estática + execução real de testes e build. Sem alterações de código (regra: nada se apaga antes desta análise).

---

## 1. Estado do repositório (Super Prompt §6.1)

| Item | Valor |
|---|---|
| Branch | `arena/fb6ce274-solve-me` (ativa) |
| HEAD | `4a86823` — MISSÃO AUTORIDADE (locked/undo/import) |
| Worktree | limpo, só `wind-island-*.png` por gerar (nunca commitados) |
| Divergência vs `origin/main` (`f801be4`) | **12 commits · +10 698 linhas · 26 ficheiros** |
| Testes em main vs dev | **4 ficheiros / 25 testes → 11 ficheiros / 108 testes** |
| Documentação | `docs/world-builder-research` @ `4b5a643` (CP-0006 + Super Prompt); não contradiz CP-0005 (princípios mantidos, ver §5 do Super Prompt) |

## 2. Baseline executada (§6.7 — resultados reais, não inventados)

| Gate | Resultado |
|---|---|
| `vitest run` | **107/108** — única falha: `system3` "Travessia contínua em rampa…" (**pré-existente**, baseline conhecida da sessão) |
| `tsc --noEmit` | **0 erros** |
| `npm run build` | **867 ms** ✓ |
| Execução em browser (evidência da sessão, complementar) | mapa de **140 peças / 446 decorações a 60 FPS**, playtest com spawn no checkpoint, screenshots `wind-island-*.png` |

## 3. Mapa de dependências da grelha (§6.5 — inventário quantitativo)

**Contagens em `src/` (ficheiros · ocorrências):**

| Símbolo | Ficheiros | Ocorrências | Papel |
|---|---:|---:|---|
| `GridOffset` (ints x,y,z) | 13 | 80 | moeda universal de posição |
| `anchorCell` | 20 | 81 | toda a serialização/instâncias |
| `Direction6` | 11 | 58 | conectores, rotações, adaptadores |
| `gridToWorldAnchor` | 7 | 23 | ponte mundo↔grelha |
| `getOccupiedWorldCells` | 6 | 22 | ocupação multi-célula |
| `cellSize` | 5 | 37 | métrica fixa2×1×2 |
| `GridFootprint` (ints) | 3 | 12 | extensão lógica das peças |
| `worldToGridCell` / `isCellInBounds` | 3/2 | 5/4 | picking e limites |
| `quarterTurn` | 5 | 15 | rotações90° |
| `evaluateSurface` | 5 | 13 | geometria↔física partilhada |

**Ficheiros com densidade de grelha (27 listados):** núcleo (`Grid3D`, `TileCompatibility`, `TileRotation`), esquema (`LevelAsset`, `TileConnector`), motores (`DevTileBuilderEngine`, `AnalyticalTilePhysics`, `RapierPrototypeBackend`), famílias (`terrain/TerrainAdaptation`, `roads/RoadGraph`, `wfc/WfcSolver`, `adaptation/AutoRotationSolver`, `decoration/DecorationPlacer`), conteúdo (`StarterTileCatalog`, `DemoShowcaseBuilder`, `WindIslandMapBuilder`) e **11 ficheiros de testes** (a rede de regressão também é dependente da grelha — é ela que protege a migração).

**Prova da geometria presa à célula:** `buildTileGeometryFromDefinition` → `buildTerrainOrTransitionGeometry(key, def.footprint, **2**)` — o `2` é o XZ em metros **hardcoded**, ignora `gridSettings.cellSize` (confirma o P2 da auditoria anterior). ~31 `generatorKey`s geram malhas1:1 com footprints inteiros.

**Campos declarados sem comportamento (confirmado por grep sem uso fora do esquema):** `blueprint.regions` (min/max cells), `blueprint.roads`, `blueprint.anchors`, `emptyZones` — livres para redesenhar sem migração de comportamento.

**Adjacência rígida provada:** `TerrainAdaptation` itera `HORIZONTAL_DIRS` sobre células ocupadas (`L191`); `RoadGraph` deriva portas de `Direction6` + `getOccupiedWorldCells`; `WfcSolver` indexa `width×height` plano com4 direções (`L55, L149-158`).

## 4. Fluxo completo rastreado (§6.6)

**Edição (build):**
`updatePointerHover` (raio → `worldToGridCell` → `activeLayerY`) → `evaluateHoverAtCell` (`validateTilePlacementInWorld` + `solveAutoRotation` + `terrainGate` + ghost) → `handlePrimaryActionAtPointer` → [`lockedCells` gate → `pushUndo`] → `occupancy.reserve` → `instantiateTileInstance` → **adaptação**: `adaptRoadNetwork` (`planRoadAdaptation` sobre portas/grafo) e `adaptTerrainNetwork` (`planTerrainAdaptation` sobre células vizinhas) → `syncPhysicsWorldFromAsset` (`analyticalBackend.syncFromLevelAsset`) → `rebuildDecorations` (**global**) → `saveDevLevelToLocalStorage` → `emitSnapshot` (UI).
Remoção/autoridade: apagar, `removeTileInstance` (adapters), `clearAllTiles` (preserva `locked`), `importJson` (`reconcileInstances` com relatório), `undo/redo` (`HistoryStack`).

**Gravação:** `serializeLevelAsset` → `schemaVersion: 1` → localStorage `solve_me_dev_builder_asset_v1` / export JSON.

**Jogo (playtest):** `spawnPlayerInWorld` → `PhysicsWorldFacade` (120 Hz fixo) → `AnalyticalTilePhysics` percorre instâncias, `evaluateSurface` nos pontos de contacto + obstáculos → backend `rapier_3d` opcional (colisor esférico, protótipo).

**Geometria:** `getOrBuildTileGeometry` (cache por def) → `buildTileGeometryFromDefinition` → geradores por `generatorKey` → mesh por instância (sem instancing; decoração sim, via instância).

## 5. Inventário: o que serve, o que trava, o que morre

### Reutilizável como está (ou quase) — provado por testes
- **Autoridade do designer** (`designerAuthority.ts`, `HistoryStack`, locks, relatório de descartes) — opera sobre instâncias/serialização; não depende da topologia (o único toque em células é `isCellLocked`, trivial de trocar por regiões).
- **`TileRegistry` / catálogo** — metadados semânticos (família, tags, perfis, colisão) sobrevivem; o esquema *acrescenta* campos de adaptação (CP-0006 §4), não morre.
- **`RoadMeshBuilder`** — malha contínua por Catmull-Rom + banking a partir de **pontos**: é já o oposto do módulo rígido; candidato natural a "estrada sobre região irregular".
- **`PhysicsWorldFacade` + relógio fixo + backends** — fronteira limpa; a superfície de entrada é que muda (de tiles→consultas de terreno).
- **`evaluateSurface` partilhado geometria↔física** — o princípio (uma avaliação, dois consumidores) é exatamente o que a nova direção exige.
- **WFC** (`WfcSolver`) — núcleo entropia/propagação/backtracking **não conhece a grelha**: consome uma interface `width/height/compat` plana; pode ser alimentada por qualquer topologia via adaptador de adjacência. Pesos, seed e contagem de retrocessos já testados (`system8`).
- **Skeleton de serialização** com `schemaVersion` + hook de migração — nunca descartamos dados em silêncio (regra §10).
- **Rede de testes** (108) — protege cada passo da migração.

### Reutilizável **atrás de abstrações** (refatoração média)
- `Grid3D` → transforma-se em **índice auxiliar/greia grossa** (o Super Prompt §8 permite explicitamente: "regular grid may remain as an auxiliary index"); `worldToGridCell` passa a "região que contém o ponto".
- `GridOccupancyMap` → de célula→instância para **propriedade lógica por região/forma** (hoje só responde "quem é dono desta célula"; amanhã "desta área, desta fronteira").
- `TileCompatibility` (D6 + perfis) → modelo de **relações** (face, aresta, vértice, proximidade, composição); as *regras de perfil/etiquetas* dentro de cada relação são reutilizáveis.
- Adaptadores (`planRoadAdaptation`, `planTerrainAdaptation`) → de vizinhos de célula para **adjacência de regiões**; a arquitetura "plano → aplicar → relatório" já existe e é o molde certo.
- `RoadGraph` portas (posição/direção/largura na grelha) → interfaces sobre **arestas irregulares**.
- Footprints/`anchorCell` → **região lógica + posição contínua** (o ponto onde a Etapa2 separa lógico/visual/colisão).
- Editor (layerY, quartos de volta, ghost, raycast) → picking por região; `AutoRotationSolver` perde importância (rotações90° deixam de ser o mecanismo de encaixe).
- `DecorationPlacer`, `WfcSolver` região `minX..maxX`, `AnalyticalTilePhysics` iteração → entradas por região.
- **Geometria por `generatorKey`** → parâmetros de região (largura, perfil de borda) em vez de `footprint + 2`.

### Substituir a longo prazo (não nesta etapa)
- A **ocupação-célula como verdade única** do espaço (CP-0006 §8: não colapsar tudo numa grelha rígida).
- O **`2`m hardcoded** da geometria e o vínculo malha=footprint (hoje limites visuais == lógicos == de colisão, por construção).
- Caixas min/max de `BiomeRegion`/`emptyZones` (sem comportamento — redesenhar é grátis).
- Render "1 mesh por instância" — fusão de superfícies e UHD 620 pedirão geometria agregada na Etapa4+.

### Incompatível com a nova direção — não propagar
- Validadores que tratem **4-vizinhos horizontais** como suficientes para terreno (é a implementação atual).
- Regra fechada↔fechada como **única** política de fronteira (CP-0006 §3 exige classes de sobreposição explícitas e separadas).
- Qualquer novo código que assuma `GridOffset` como tipo de posição "natural" sem passar pela fronteira de topologia.

## 6. Veredicto: até onde consegue evoluir a arquitetura atual?

**Resposta em três distâncias, com evidência:**

1. **Já provou que evolui na direção certa (CP-0005/6 são continuação, não ruptura):** adaptação por composição (rede de estradas, terreno), reação local com orçamento, autoridade do designer com undo, relatório honesto de descartes, superfície única geometria↔física, WFC como ferramenta isolada. **A cultura arquitetural bate certo com o checkpoint.**

2. **Etapa 1–2 (topologia irregular + separação lógico/visual/colisão) é alcançável SEM romper o que existe:** módulo de topologia novo **ao lado** de `Grid3D` (este rebaixado a índice), com adaptador `GridOffset↔regionId`. Os níveis atuais (DEMO, Ilha do Vento, localStorage v1) reinterpretam-se como **caso especial regular** — grelha regular é uma instância válida de topologia irregular; migração = mudança de representação, **não perda de dados**.

3. **Etapa 3–4 (geometria adaptativa e fusões) exige a refatoração pesada** — validadores, adaptadores, inputs dos geradores e ocupação — mas cada passo é protegido pela rede de108 testes e pelas regras de "não reconstruir o mundo inteiro". **Etapa 5–6** substitui os rebuilds globais (`rebuildDecorations`, `syncPhysicsWorldFromAsset`) por coordenador incremental.

**Ponto fraco estrutural a atacar cedo:** `DevTileBuilderEngine` (~1 700 linhas) é o "giant manager" que o Super Prompt §12 proíbe — mistura hover, colocação, adaptação, autoridade, WFC, física e câmara. A refatoração por etapas deve **descarregar responsabilidades** (topologia, coordenação incremental) para módulos novos, não adicionar mais nele.

**Conclusão: a arquitetura atual NÃO é um beco sem saída e NÃO está pronta.** Chega íntegra até à fronteira da Etapa 1; a partir daí evolui por abstração (topologia, ocupação, relações, geometria paramétrica), não por demolição. Nada dos subsistemas úteis (compatibilidade, rotação, conectores, transições, adaptação, autoridade, WFC, física) precisa de morrer — todos têm uma fronteira de extração identificada acima.

## 7. Riscos de regressão

| Risco | Severidade | Miteração |
|---|---|---|
|108 testes dependem de `GridOffset` (11 ficheiros) | alta | adaptador de compatibilidade; manter suite verde em cada etapa (§14) |
| Níveis guardados (localStorage v1, DEMO, Ilha) | alta | `schemaVersion1→2` + migração explícita; nunca descartar (já há `reconcileInstances`) |
| `system3` já falha (1/108) | média | baseline registada; não usar como nova regressão; corrigir só se bloquear etapas |
| Physic/colisão sobre fronteiras geradas (Etapa4) | alta | testes §10.17-18 antes de qualquer fusão visual |
| Performance UHD 620 | média | medições pendentes (§8); hoje: build867 ms, editor60 FPS @140 peças, decoração global instantânea |
| Acoplo dos adaptadores à ordem de inserção (histórico) | média | Etapa5 deve fixar determinismo por seed/ordem explícita |

## 8. Proposta de migração (ancorada nas etapas do Super Prompt)

- **Etapa 0 (esta):** relatório ✓ + baseline ✓ + mapa de dependências ✓.
- **Etapa 1 (próximo passo proposto, NÃO implementado aqui):** módulo `spatial-topology` — `RegionGraph` (vértices, arestas, regiões, fronteiras partilhadas), queries (`pointToRegion`, `neighborsOf` incl. vértice/canto, `sharedBoundary`), serialização determinística, **testes de propriedades geométricas reais** (não "devolve um objeto"). Adaptador `GridOffset↔regionId`. Sem UI.
- **Etapa 2:** um asset de demonstração com região lógica ≠ bounds visíveis ≠ bounds de colisão + política de overhang testável (classes do CP-0006 §3).
- **Etapa 3:** família relva a adaptar contorno a região irregular (reutilizar `TransitionBuilder` + perfis).
- **Etapa 4:** duas regiões com fusão/gap intencional; `RoadMeshBuilder` sobre spline de fronteira irregular.
- **Etapa 5:** coordenador incremental (substituir rebuilds globais) + undo/redo já existente a serem provados sobre regiões.
- **Etapa 6:** expansão às restantes famílias.

## 9. Limitações desta auditoria

- Leitura estática + testes/build; **não medi** em hardware UHD 620 (proxy: build/ FPS da sessão).
- Não li em detalhe os geradores de geometria internos (31 `generatorKey`s) — a classificação "footprint+2m" vem da fronteira única `buildTerrainOrTransitionGeometry(key, footprint, 2)`.
- CP-0001..0005 consultados indiretamente (princípios sintetizados no Super Prompt §5 e CP-0006 §6); CP-0006 e Super Prompt lidos na íntegra.
- Nenhum código foi alterado nesta etapa.

---

**Próximo passo:** aprovação/ajuste do slice da Etapa 1 (módulo de topologia + adaptador + testes), conforme "exige primeiro a auditoria" — o prompt completo está na origem desta análise (`docs/world-builder/SUPER-PROMPT-IRREGULAR-ADAPTIVE-GRID.md`, branch `docs/world-builder-research` @ `4b5a643`).
