# 03 — Evidência do código (delta) — World Builder vs. repositório

**Versão:** 0.1 — 2026-12-12
**Estado:** documento de trabalho com etiquetas da governação; **hipótese até revisão do designer**.
**Âmbito:** mapear o que o código atual JÁ demonstra contra `00-VISION-AND-REQUIREMENTS.md` e `02-OPEN-QUESTIONS.md`. **Nada disto aprova arquitetura nem substitui a revisão do designer ao 00.**
**Ramo de origem:** `arena/fb6ce274-solve-me` (commits `91e530d`…`de26c5c`). Nenhum código de jogo foi alterado por este documento.

---

## 0. Método

1. Leitura direta dos ficheiros do repositório (não de memória de conversas).
2. Etiquetas da governação aplicadas a cada afirmação: **CONFIRMADO** / **OBSERVADO** / **HIPÓTESE** / **EM ABERTO**.
3. Separação fonte vs. interpretação: a coluna «o que o código faz» é fonte; a coluna «o que isto responde» é interpretação.

---

## 1. Estado do código (OBSERVADO)

Quatro missões entregues, todas com suíte própria e gates (testes + lint + build + preview):

| Missão | O que demonstra | Testes |
|---|---|---|
| TERRA (`f888f66`/`91e530d`) | Adaptação de terreno: módulo **puro**, idempotente, sem tabela manual (transições relva↔terra↔rocha são peças próprias) | system6 16/16 |
| ESTRADAS | Rede de estradas com orientação automática; junções **curva/T/cruz** como peças; recálculo local idempotente | system5 18/18 |
| PONTES | Regra de preenchimento de **vazio**: família pendente → vão ≤6 → peça alinhada com âncora; remoção quando a âncora cai | system7 13/13 |
| WFC | Solver de entropia mínima + retrocesso orçamentado; compatibilidade derivada do **validador real** (fonte única); seed visível; limites honestos (12×12, 1×1×1) | system8 16/16 |

Total: **93/94** (falha única = baseline `system3`, pré-existente). Hardware-alvo modesto respeitado: orçamento de desempenho nos testes (WFC 16×16 < 5 s).

---

## 2. Delta por área (`02-OPEN-QUESTIONS` A–I)

### A. Modelo espacial e unidades
- **[OBSERVADO]** Existe uma grelha regular em uso: `GridSettings { cellSize, subdivisionY, origin, dimensions }`.
- **[OBSERVADO]** Footprints variáveis já são reais: 1×1, 2×1, 2×2 (`road_straight_2x1x2`, `bridge_suspended_2x1x1`, `platform_island_small_2x2x2`).
- **[EM ABERTO]** Altura/inclinação/curvas; relações que contam (proximidade, visibilidade); footprints > 2.

### B. Assets e dados locais
- **[OBSERVADO]** `TileDefinition` já expõe: `footprint`, `allowedRotations`, `allowMirroring`, `connectors` (6 direções), `routePorts`, `surfaceProfiles`, `collision`, `gameplay`, `biomeTags`, `semanticTags`, `weight`, `variants`.
- **[EM ABERTO]** Separar geometria/material/metadados/regras em runtime (hoje `generatorKey` + `materialPresetIds` vivem na mesma definição).

### C. Conectividade e transições
- **[OBSERVADO]** Conectores **explícitos** por direção: `Direction6 = '+x','-x','+y','-y','+z','-z'` com perfil, tags, altura de borda e espelho; validação real em 6 direções (`validateAdjacentTiles`).
- **[OBSERVADO]** «Como duas estradas se encontram» tem **uma** resposta concreta: peças de curva/T/cruz + orientação resolvida pela rede (`planRoadAdaptation`). Vale para a família estrada/caminho; não está generalizado a outras famílias.
- **[EM ABERTO]** Ligação visual vs. estrutural/jogável (`gameplay.anchorKind` existe, nada valida jogabilidade por conexão); transições de largura/altura.

### D. Regiões, proximidade e preenchimento
- **[OBSERVADO]** Existe **UMA** regra explícita de «quando preencher vs. preservar vazio»: família pendente + vão ≤ 6 + mesma família alinhada + âncora → preenche; sem âncora → não preenche (e remove o que ficou sem âncora). É o caso das pontes.
- **[HIPÓTESE]** O critério «âncora + família + alinhamento» poderá generalizar a L/S/anéis — **não testado**.
- **[EM ABERTO]** Raio de influência; configurações sem contacto (o exemplo das quatro peças nos cantos); quando impedir ligações não desejadas.

### E. Camadas e composição de terreno
- **[OBSERVADO]** Bordas modeladas por conectores com elevação (`EdgeHeightProfile`) + `surfaceProfiles`; transições de material são peças próprias (3 existem).
- **[EM ABERTO]** Subcamadas/substrato (exemplo relva → terra → rocha por baixo); bordas externas em altura; o que é estrutural vs. apenas visual.

### F. WFC e outras técnicas
- **[OBSERVADO]** WFC existe como **gerador de teste** com limites declarados (sem multi-célula, sem gameplay, sem pontes), retrocesso orçamentado e razões de falha legíveis.
- **[CONFIRMADO pelo código]** O enquadramento do 00 §7 é o que o código pratica: WFC resolve compatibilidade **local**; adaptação (terra/estradas/pontes) e validação são sistemas separados. WFC não é a arquitetura total.
- **[EM ABERTO]** Solver hierárquico; preservação de soluções já aceites ao re-colar; receitas compostas; probabilidades coerentes.

### G. Edição e autoridade do designer
- **[OBSERVADO]** Os campos `locked` e `origin` existem no `TileInstance`.
- **[OBSERVADO — CONTRADIÇÃO]** **Nenhum código lê `locked`** (0 ocorrências fora do schema; `TerrainAdaptation` e `RoadGraph` não o referenciam). A promessa do 00 §2.2 («uma decisão bloqueada não deve ser silenciosamente alterada») está **declarada mas não aplicada**.
- **[EM ABERTO]** `origin: 'manual'` é gravado mas não foi encontrado ramo condicionado a ele na lógica de adaptação (a confirmar por estudo dedicado); níveis de bloqueio, substituição de proposta, preview de consequências, desfazer/refazer, apresentação de conflitos.

### H. Runtime, desempenho e validação
- **[OBSERVADO]** Orçamentos de desempenho nos testes (ex.: WFC 16×16 < 5 s) e gates por missão (testes/lint/build/preview).
- **[EM ABERTO]** Draw calls, memória, eventos/ticks de atualização, validação de caminhos/saltos/acessibilidade como critério escrito.

### I. Método e entregáveis
- **[OBSERVADO]** Catálogo de famílias existe (`StarterTileCatalog`: 35 peças, categorias terrain/road/bridge/gameplay/platform/transition); glossário parcial de conectores (`TileConnector`, `EdgeHeightProfile`); biblioteca de casos: 9 suítes, 94 testes.
- **[EM ABERTO]** Formato de regras e receitas; critérios de aceitação escritos por sistema (os gates existem como prática, não como especificação).

---

## 3. Contradições e lacunas (HIPÓTESE — interpretação minha, para revisão)

1. **Grelha:** o 00 §9 diz «não escolher agora uma grelha», mas `GridSettings` é a realidade das labs atuais. Ou a decisão é «a grelha das labs não é a do World Builder» (e o texto deve dizê-lo), ou o texto está desatualizado face ao código.
2. **`locked` não aplicado:** é a contradição mais séria entre visão e código — qualquer adaptador pode sobrescrever uma peça «protegida» sem avisar. Candidato natural a primeira história de trabalho do editor.
3. **Mensagem «Natureza» (transcrição externa) vs. governação:** a matriz de compatibilidade 6×6 ali proposta é **assimétrica** (rocha×lama = Natural, lama×rocha = Condicional) e duplica a fonte de verdade dos conectores. Deve ser etiquetada HIPÓTESE; a alternativa que não duplica fontes são **campos por célula** (humidade/altitude) a filtrar candidatos — recomendação alinhada com a filosofia B do próprio autor.
4. **CP-0001 lê-se como «não há código»** — verdade para o World Builder, mas o delta acima mostra que há **evidência empírica** relevante (labs + 94 testes). Sem esta nota, o ramo de investigação corre o risco de decidir sobre perguntas que o código já respondeu parcialmente.
5. **Fila do projeto vs. governação:** o «Editor de níveis» (tarefa 11) está abrangido pela regra «não implementar até a visão amadurecer». O «World Director» (pontos de interesse, ritmo) **nem aparece** nas questões abertas — é uma lacuna de âmbito: gameplay/ritmo não está inventariado em A–I.

---

## 4. Próximo passo recomendado (regra de prioridade: uma pergunta de cada vez)

**A.1 — «Qual é a unidade espacial base?»** é a pergunta que desbloqueia mais (condiciona B, C, D e E).

Proposta de estudo (só depois da revisão do designer ao 00, conforme CP-0001):
- comparar **grelha regular de ocupação** (realidade atual) vs. **grelha + footprints livres** (lição Bad North) vs. **híbrido**;
- usar 3 casos concretos do repositório como ensaio: estrada 2×2, ponte 2×1, ilha 2×2×2;
- medir o que cada modelo simplifica em conectores, adaptação e preenchimento de vazio;
- entregar como nota de estudo com prós/contras — **não** como decisão.

Mantém-se, primeiro, o passo do CP-0001: revisão e anotação do designer sobre `00-VISION-AND-REQUIREMENTS.md`.

---

## 5. Nota de integridade

- Etiquetas aplicadas; nenhuma afirmação aqui é decisão aprovada.
- Nenhum código de jogo foi alterado; nenhum outro ramo foi alterado (o ramo `docs/world-builder-research` foi apenas lido via `git fetch`).
- Fontes: os 5 ficheiros de `docs/world-builder/` + leitura direta do código indicado.
