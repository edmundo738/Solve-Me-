# Auditoria — Level Builder (MISSION 00)

_Data: 2026-12-13 · Branch: `arena/fb6ce274-solve-me` · Base: merge `2bbba30`_

## 1. Baseline de testes (executado, não inventado)

```
npm test (vitest run) → 24/25 PASS · 1 FAIL
```

- ✅ `system1-foundation.test.ts`
- ✅ `system2-demo-showcase.test.ts`
- ✅ `system2-geometry-transitions.test.ts`
- ❌ `system3-hybrid-physics.test.ts` — "Travessia contínua em rampa e curva":
  `maxDyPerStep = 0.1148m` > limite `0.085m` (degrau vertical por passo ao
  atravessar a rampa/curva de estrada). **Custo de baseline conhecido** —
  costura de geometria exatamente do tipo que a MISSION 04 (estradas
  contínuas) elimina. Não foi afrouxado o limite.

## 2. Verificação das alegações (análise externa confirmada no código)

| # | Alegação | Veredicto | Evidência |
|---|----------|-----------|-----------|
| 1 | Colocação usa só a rotação atual, sem busca | **CONFIRMADO** | `DevTileBuilderEngine.handlePrimaryActionAtPointer` → `validateTilePlacementInWorld({… rotation: this.rotation})` → `Bloqueado` sem alternativas |
| 2 | Validação só diz "não encaixa" | **CONFIRMADO** | `DemoShowcaseBuilder.validateTilePlacementInWorld` devolve `PlacementCheckResult` + razões; nenhum chamador pesquisa soluções |
| 3 | Não existe WFC | **CONFIRMADO** | Ocorrências de "WFC" são só comentário (`DecorationPlacer`), validação de peso (`TileRegistry`) e o enum `origin: 'wfc'` (`LevelAsset`). Sem solver, sem propagação, sem entropia |
| 4 | `RoutePort`/`TileConnector` são fundação, não sistema | **CONFIRMADO** | Schema + `areRoutePortsConnected` + `validateAdjacentTiles` existem; não há grafo de rede que os consuma |
| 5 | Curva/ponte pré-fabricadas | **CONFIRMADO** | `RoadMeshBuilder`: `const radius = 2.0` fixo; ponte com 4 pontos de controlo fixos |

## 3. O que JÁ existe e está sólido (reutilizar, não deitar fora)

- **`TileCompatibility`**: comparação face-a-face completa — tipos, perfis,
  tags, elevação, largura, `edgeProfile.samples` espelhado, conectores
  obrigatórios vs `open_air`. Base sólida para o Topology Solver.
- **`TileRotation`/`RotatedTileView`**: rotação cardeal correta de footprints,
  conectores, routePorts, colliders e slopeElevation.
- **`GridOccupancyMap`**: ocupação atómica multi-célula com limites e ignore.
- **`validateAdjacentTiles`**: varre faces partilhadas (inclui multi-célula).
- **Catálogo Starter**: pesos, tags, `allowedRotations`, routePorts com
  direção/elevação/largura — matéria-prima do WFC e da topologia.
- **`TransitionBuilder` + `RoadMeshBuilder`**: perfis e geometrias por peça
  (retas, curva, rampa, T, jump, ponte) — geometria base para reconstrução.

## 4. O que falta (confirmado por ausência)

1. **Auto-rotação/auto-snap** — pesquisa de rotação válida → **CONSTRUÍDO (MISSION 01)**: `adaptation/AutoRotationSolver.ts` + integração no motor/estúdio + `tests/system4-adaptive-placement.test.ts`.
2. **Topology Solver** — grafo nodes/edges a partir de RoutePorts; reconhecer
   reta/L/T/cruzamento; atualização incremental (MISSION 02).
3. **Adaptação de terreno** — resolvedor global de cantos/bordas/penhascos;
   cursor ainda assenta em plano horizontal, não na superfície real (MISSION 03).
4. **Estradas/pontes contínuas A→B** — spline global com tangentes suaves;
   eliminar ondas de módulos repetidos; suportes calculados (MISSION 04).
5. **WFC real** — domínios por célula, entropia, propagação, backtracking,
   seed determinística; pesos do catálogo ainda não são WFC (MISSION 05).
6. **World Director** — plano→simulação→validação→commit atómico, dirty
   regions, estratégias mínimas (MISSION 06).

## 5. Riscos conhecidos

- `loadRoom` do jogo não dispose children (leak GPU pré-existente, alheio a este módulo).
- Falha `system3` acima (costura de rampa/curva) — não bloqueia MISSION 01-02;
  é o critério de aceitação da MISSION 04.
- `@dimforge/rapier3d-compat` resolve via dependência transitiva de
  `@types/three` (não é dependência direta do `package.json`) — funciona em
  npm e bun hoje; torná-lo dependência direta é higiene futura.
- Dois locks (`bun.lock` + `package-lock.json`) coexistem — decisão pendente
  do utilizador.

## 6. Mapa missão → ficheiros

| Missão | Ficheiros principais | Estado |
|--------|---------------------|--------|
| 00 Auditoria | este documento + `tests/` (baseline) | ✅ |
| 01 Auto-Snap | `adaptation/AutoRotationSolver.ts`, `dev/DevTileBuilderEngine.ts`, `components/DevBuilderStudio.tsx`, `tests/system4-*` | ✅ |
| 02 Topology | `topology/` (novo), `schema/TileConnector.ts` | ⬜ |
| 03 Terreno | `adaptation/TerrainAdapter.ts`, `transitions/TransitionBuilder.ts` | ⬜ |
| 04 Estradas/Pontes | `roads/ContinuousRoadBuilder.ts`, `RoadMeshBuilder.ts` | ⬜ |
| 05 WFC | `wfc/` (novo), `tiles/StarterTileCatalog.ts` (pesos) | ⬜ |
| 06 Director | `director/` (novo) | ⬜ |
| 07 Validação | `tests/`, cena demo, benchmarks | ⬜ |
