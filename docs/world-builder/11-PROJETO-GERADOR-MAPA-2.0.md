# 11 — Briefing de projeção: Gerador de Mapa 2.0 (híbrido adaptativo)

**Data:** 17 de dezembro de 2026
**Objetivo:** organizar TUDO o que foi estudado e decidido num briefing executável, para a IA de implementação começar a projetar o gerador de mapa nível 2.0.
**Referência de código:** `arena/fb6ce274-solve-me` @ `f158e15` (inclui fundação Half-Edge/DCEL da Etapa 1 + separação de espaço visual + testes stage1-5).
**Estado baseline:** `vitest` **165/166** (única falha = system3, pré-existente, intocável) · `tsc 0` · `build 913 ms`.

---

## 0. O problema que este projeto resolve

Estamos **presos à grelha regular** (células2×1×2 m, `GridOffset` inteiro, footprints rígidos,6 direções). Isso foi provado na Etapa 0 (`05-ETAPA0-AUDITORIA-REFORMA-ESPACIAL.md`). O objetivo NÃO é "trocar quadrados por polígonos e repetir o mesmo problema" — é separar três níveis que hoje estão fundidos:

1. **Mapa espacial (topologia)** — organiza regiões e relações. *(Half-Edge/DCEL — já existe em `src/level-builder/topology/`)*
2. **Sistema de assets** — decide como cada peça usa uma ou várias regiões. *(a criar)*
3. **Gerador de geometria** — adapta superfícies, bordas, volumes, transições. *(evoluir de `transitions/`, `roads/`)*

**Princípio central (CP-0006):** a topologia organiza o mundo; os assets adaptam-se-lhe; a geometria visível pode ultrapassá-la; a validade do gameplay continua protegida de forma independente.

## 1. Direção visual (pranchas de referência)

As pranchas em `/tmp/arena-coding-uploads/` fixam a direção:

- **`image-8.png`** — as **3 variantes da plataforma voadora triangular** (Terra/Relva · Pedra · Areia/Rocha): topo vivo, camadas de pedra em baixo, rochas/cascalhos/raízes, altura variável2–6 m. **Geradas nesta sessão:** `platform-variant-1-grass.png`, `platform-variant-2-stone.png`, `platform-variant-3-sand.png`.
- **`17e7ac44-…png`** — o mapa de zonas: **PERIFERIA5–9 m · TRANSIÇÃO4–7 m · CENTRO3–5 m**, distinção explícita entre **região lógica (tracejado)** e **geometria visível (sólido)**, camadas3D empilhadas.
- **`b5f705bc-…png`** — tiles irregulares3–9 m, variantes por material, transições suaves, "grade adaptativa".
- **`image-9.png`** — prancha Solve-Me: centro regular → transição deformada → periferia livre; lista de características (formas irregulares, tamanhos variados, Half-Edge/DCEL, mundo vivo).

**Especificação do asset plataforma (família piloto):** um asset = composição de componentes adaptativos, não um mesh pré-fabricado: topo adapta ao contorno das regiões → camada de terra acompanha o perfil → suporte de pedra com espessura variável → raízes podem atravessar fronteiras visuais → **sobreposição visual permitida não cria ligação lógica falsa** → colisão gerada independentemente. Pode ocupar várias regiões sem deixar de ser um único asset lógico.

## 2. Comportamento híbrido do mapa (resposta à pergunta "qual contorno?")

**NÃO escolher entre ilha orgânica / área retangular / mapa aberto.** Um único sistema espacial com três comportamentos contextuais:

| Comportamento | Onde ativa | Como se manifesta |
|---|---|---|
| **Orgânico** | ilhas, penhascos, costas, periferias | contorno livre, polígonos livres, ramificações |
| **Estruturado** | construções, puzzles, caminhos, áreas de gameplay | quadriláteros próximos de quadrados, mas não obrigatoriamente quadrados |
| **Expansível** | extensões, novas ilhas, descobertas | novas regiões sem reconstruir o resto |

**Centro regular e periferia orgânica são TENDÊNCIAS, não regras** — a decisão considera: intenção do designer, forma da área, terreno, densidade de assets, continuidade vizinha, espaço disponível, gameplay e expansão. Ex.: periferia pode precisar de construção regular; centro pode ter formação rochosa totalmente irregular.

**Dimensões:**3–9 m como dimensão **característica** (não limite absoluto). Um centro tende a3–5 m, transição4–7 m, periferia5–9 m; uma região pode ter5 m por8 m; passagens estreitas podem ser pequenas mesmo na periferia. Tamanhos variam por **área, posição e deformação** (pedido explícito:3,5,6,7,8,9 m).

## 3. Pipeline de geração (campos → malha → DCEL)

Quatro elementos (proposta consolidada):

| Elemento | Responsabilidade |
|---|---|
| `SizingField` | tamanho espacial pretendido por zona (3–9 m) |
| `RegularityField` | quanto a malha parece regular ou orgânica |
| `SpatialTopology` | vértices, arestas, faces, relações Half-Edge/DCEL (**já existe — alimentar, não reescrever**) |
| `AssetAdapter` | componentes adaptam-se às regiões e fronteiras |

**Processo:**1) definir área →2) calcular onde quer regiões pequenas/grandes →3) distribuir pontos com espaçamento adaptativo →4) triangulação inicial →5) agrupar/reorganizar triângulos em malha **predominantemente quadrilateral** (polígonos onde fizer sentido) →6) manter relações no DCEL →7) validar ângulos, áreas, interseções, qualidade →8) assets adaptam geometria à malha.

**Ponto de partida de terreno (decisão de contorno):** massa central relativamente regular + extensões orgânicas em várias direções + algumas regiões isoladas separadas por vazios + áreas retangulares internas onde fizer sentido + possibilidade de crescer sem reconstruir. *(Híbrido "mais inteligente", conforme decidido.)*

## 4. Lições acionáveis da transcrição do Oskar Stålberg ("Beyond Townscaper")

Extraídas da transcrição fornecida — aplicáveis diretamente:

1. **Dual grid:** a grelha que o jogador INTERAGE (pentágonos/hexágonos/triângulos) ≠ a grelha onde a GERAÇÃO acontece (tudo quads). Geração no dual = muito menos módulos.
2. **Módulos autorados quadrados e depois ENVEJESCIDOS ("skewed")** para caber na malha irregular → **os assets mantêm forma padrão; a malha é que se deforma.** É exatamente o nosso princípio de separação lógico/visual.
3. **Transições moram nas bordas (dual slicing):** o corte no dual dá espaço visual máximo às transições (relva→penhasco→água). Casos concavos/convexos têm compensações — escolher o corte por família (terreno = dual; casas/props = célula direta).
4. **Rios entre células (arestas), estradas com semântica diferente** — features de borda não são features de célula.
5. **WFC prático:** poucos tiles + reiniciar em contradição; geração **de fora para dentro** (sem mínimos locais: só igual ou subir a partir das bordas = água) + **restrição de navegabilidade** (só adicionar tile que mantém o mundo navegável).
6. **Triangulação → junção de triângulos em quads → subdivisão → relaxamento:** os "cages" tentam voltar à sua forma de origem (quad-built fica mais quadrado, tri-built mais triangular), com pesos — casas têm mais voto na forma.
7. **Relaxamento com intenção guardada:** slivers pequenos demais para tile guardam "quero contrair"; peças grandes guardam "quero expandir" — a suavização posterior respeita isso. Cuidado com flips de triângulos no smoothing secundário.
8. **Mix de grelhas:** triângulos para rios/deltas/junções≤3; quadrados para transições que exigem ângulo reto (praia+penhasco no mesmo ponto) e cascatas perpendiculares.
9. **Patches desenhados à mão** dentro da malha gerada (trechos retos, círculos = estruturas voadoras) — o gerador aceita ilhas de regularidade autoral.
10. **Prop placement system** (máximo sem sobreposição) para portas/janelas/decoração — resolve o problema da "meia porta" nas costuras; fake-boolean por stencil para recortes.
11. **Vantagem dos tiles:** topologia de gameplay conhecida a priori (larguras caminháveis, níveis discretos) — um heightfield erodido NÃO dá isso. Manter essa garantia no2.0.
12. **Textura sutil + linhas pixel-perfect** escondem costuras de UV; AO baker por atlas poligonal → textura de distância (roda em mobile).

## 5. Fundação existente — o que alimentar vs o que não reescrever

**Já existe (usar, não duplicar):**
- `src/level-builder/topology/` — `HalfEdgeTopology` (1 794 L), `GeometryPredicates2D`, `SpatialIndex`, `LegacyGridTopologyAdapter`, `TopologySerialization`, `SpatialTolerance` + testes `stage1-halfedge-topology` — **a fundação DCEL pedida na Ordem de Execução**.
- `src/level-builder/separation/` — overhang/offset/mesh separada (Etapa2).
- `WfcSolver` — núcleo entropia/backtracking; alimentar por adjacência de regiões quando a malha existir.
- `RoadMeshBuilder` — splines a partir de pontos livres (pronto para estradas sobre fronteiras irregulares).
- `designerAuthority` — locked/undo; evoluir para regiões/fronteiras/vazios protegidos.
- `PhysicsWorldFacade` + `FixedTimestepClock` + `evaluateSurface` partilhado.

**Não fazer nesta fase:** apagar o sistema antigo, migrar níveis, reescrever física, merge para `main`, tocar em `system3`.

## 6. Primeiro slice concreto (o que a IA deve implementar primeiro)

**"Gerador experimental híbrido → DCEL"** — pequeno, testável, sem UI:

1. `SizingField` + `RegularityField` (funções puras: posição → tamanho-alvo3–9 m + regularidade0..1, com as três zonas como tendência e pesos de intenção).
2. Distribuição de pontos com espaçamento adaptativo (Poisson-ish controlado pelo `SizingField`, seed determinística).
3. Triangulação → junção de triângulos em quads (priorizando zona central regular) → subdivisão → relaxamento com intenção (§4.6-7).
4. **Saída direta no `SpatialTopology`/DCEL existente** + `SpatialIndex` atualizado.
5. Adaptador: célula antiga → região quadrilateral (prova de ida e volta).

**Testes de aceitação mínimos (propriedades reais, não "devolveu objeto"):**
- centro: ≥70 % quadriláteros com dimensões características3–5 m (tolerância documentada);
- periferia: mix de polígonos (triângulos/pentágonos) e dimensões até9 m;
- **bandas de tamanho são características, não hard-clamps** (uma região de5×8 m é legal);
- zero autointerseções, invariantes DCEL (twin/next/prev) verificados pelo validador;
- mesma seed → mesma topologia byte-a-byte (serialização);
- proximidade ≠ conexão ≠ vértice-partilhado ≠ aresta-partilhada (4 relações testadas separadamente);
- edições locais preservam regiões não afetadas; operação inválida rejeitada com razão + estado preservado;
- baseline **165/166** mantida; `LegacyGridTopologyAdapter` verde.

**Medições:** tempo de geração e de consulta por nº de regiões (100/1k/10k), custo do índice vs consulta — registrar em ambiente de desenvolvimento e **declarar que não é UHD620**.

## 7. Entregáveis da projeção (ordem)

1. `SizingField`/`RegularityField` + testes → 2. amostragem de pontos → 3. malha quads+triângulos → 4. feed no DCEL + testes de invariantes → 5. adaptador de grelha antiga → 6. relatório de medições → 7. primeiro mapa experimental visual (wireframe + ownership + colisão + shaded) → 8. só depois: `AssetAdapter` da família plataforma (3 variantes) e fusões.

**Revisão:** Arena valida (invariantes, orientação, casos-limite, determinismo, integração, medições) a cada passo — nenhum passo é "validado" por compilar.

## 8. Regras de execução (mantidas)

Sem apagar o legado; sem migração de níveis; sem merge para `main`; commits pequenos; system3 intocado; medições honestas; limitações declaradas; documentação/checkpoint atualizados apenas com o que foi realmente verificado.
---

## 9. Atualização de investigação — topologia, slots, interfaces e técnicas complementares (2026-12-17)

Esta atualização amplia o projeto, não substitui a direção anterior.

1. O **DCEL continua a ser a fonte de verdade** para regiões e relações espaciais. A malha de construção e o solver não devem transformar-se numa segunda topologia autoritativa.
2. Estudar uma **Generation Slot Layer derivada do DCEL**, onde o solver decide sobre espaços de composição. Slots locais e slots multi-região são possibilidades em investigação; Q-003 está em aberto.
3. Generalizar a noção de conector existente: um **Port/Interface Contract** deve representar papel semântico, orientação, perfil geométrico, largura/elevação, requisito estrutural e compatibilidade. Proximidade não cria uma porta nem uma ligação.
4. Comparar DeBroglie como referência de WFC sobre grafo/constraints não locais; TownBuilder/MesoGen como referências de slots/interfaces/deformação; MarkovJunior para reescrita faseada; Shape Grammars para decomposição hierárquica de assets; CA/Blue Noise para variação de campo. Nenhuma biblioteca está adotada.
5. A proposta antiga de triangulação seguida de junção prioritária em quads é **uma técnica candidata**, não uma exigência de que o mundo final seja quad-dominant. O modelo deve manter espaço para triângulos, quadriláteros, pentágonos e polígonos com valência variável, conforme a geometria e o contexto.
6. WebGPU deve ser avaliado para operações paralelas (campos, erosão, densidade, vegetação e malha). A decisão de topologia/autoridade e a resolução de conflitos devem continuar explicáveis e determinísticas; qualquer aceleração precisa de benchmark e fallback verificável.
7. Inventário e limites das referências: ver `04-TOWNSCAPER-ALGORITMOS-ESTUDO.md` §10; papel das técnicas e hierarquia de restrições: ver `09-PROBABILITY-ENTROPY-COAUTHOR-STUDY.md` §8.

**Estado honesto:** Generation Slots, Port Catalog, solver WFC sobre grafo irregular e integração destas técnicas com a malha adaptativa continuam por implementar. Esta nota é direção de investigação, não evidência de código funcional.
