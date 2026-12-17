# WB20 ·02 — Registo de Decisões e Perguntas

**Formato (mandato §5.2):** ID · data · sistema · problema · alternativas · recomendação · pergunta · resposta · decisão · afetados · estado.
Estados: `aberta` · `respondida` · `implementada` · `substituída`.

---

## D-001 · Backend topológico do kernel WB20 — usar o DCEL da Etapa1
- **Data:** 2026-12-17 · **Sistema:** fundação/topologia · **Estado:** `implementada` (visível ao proprietário)
- **Problema:** a nova fundação precisa de um DCEL; já existe um na branch (`src/level-builder/topology/`,3137 ln,25/25 testes stage1, fuzz80).
- **Análise de origem (regra1.1):** o DCEL **não pertence ao sistema antigo** (Grid3D/occupancy/editor/catálogo) — nasceu nesta reforma sob autorização explícita ("Half-Edge já foi autorizado para experimentação") e foi aprovado na Entrega Arena1 com3 melhorias. Logo não é "transporte de implementação antiga"; é continuação de linha nova autorizada.
- **Alternativas:** (a) reescrever DCEL do zero → duplicaria trabalho testado, risco sem ganho; (b) envolver o DCEL existente atrás dos contratos `wb20` → trocável no futuro (nenhum outro módulo vê o concreto).
- **Decisão:** (b) — `WorldKernel` importa apenas `topology/`. Se o proprietário preferir núcleo reescrito do zero, sinalizar que isto é reversível (fronteira única).
- **Afetados:** `src/wb20/WorldKernel.ts`, `01-ARQUITETURA.md`.

## D-002 · Três camadas separadas como tipos, não comentários
- **Data:** 2026-12-17 · **Estado:** `implementada`
- **Decisão:** `LogicalOccupancy` / `VisualGeometry` / `CollisionShape` são interfaces distintas; overhang visual NÃO toca relações (teste D6). Colisão independente (`walkableTop` próprio).
- **Afetados:** `contracts.ts`, testes D6.

## D-003 · Entropia multi-greza (resposta à observação do proprietário)
- **Data:** 2026-12-17 · **Estado:** `implementada`
- **Problema:** risco de colapsar incerteza/naturalidade num só número.
- **Decisão:** `EntropyReport` com4 campos separados + `note` de não-fusão; teste de propriedade (temperatura ↑ ⇒ Shannon ↑) e teste de conflito (repetitionRisk=1 com coerência<1).
- **Afetados:** `coAuthor.ts`, testes D9.

## D-004 · Plataformas: procedural vs loader glTF
- **Data:** 2026-12-17 · **Estado:** `respondida` (recomendação técnica assumida; revertível)
- **Problema:** não existe glTF nem .glb no repo; todo o3D é BufferGeometry procedural; alvo UHD620.
- **Decisão:** **procedural** sobre `planPlatform` (planos de dados) + construtores de malha; não introduzir loader/peso novo nesta fase. Se surgir arte autoral `.glb`, retomar como decisão de design.

## Q-001 · Momento de integração com editor
- **Estado:** `respondida` (decisão do proprietário, 2026-12-17) · **Sistema:** edição/UX
- **Contexto:** fundação wb20 existe e é testada; o editor vivo continua grid. O mandato proíbe "adaptar o editor anterior" como ponto de partida.
- **Resposta do proprietário:** **standalone primeiro**, mas desde o início a respeitar os contratos da arquitura principal — o visualizador é ferramenta de inspeção/desenvolvimento, **nunca uma segunda implementação da topologia**, e não será forçado a adaptar-se mais tarde. Sequência acordada: (1) visualizar regiões/vértices/arestas/fronteiras → (2) relações + proximidade métrica separadamente → (3) observar edições e propagação local → (4) capturar screenshots reais → (5) preparar integração com editor **sem UI prematura**.
- **Decisão:** seguir a sequência; passos (1)–(4) cumpridos no checkpoint WB20-02 (`Wb20Viewer.tsx`, gate `?wb20=1`).
- **Afetados:** `src/wb20/Wb20Viewer.tsx`, `src/App.tsx`, `03-ESTADO-E-CHECKPOINTS.md`.

## Q-002 · Nível de autonomia em ligações entre plataformas próximas (§4.1)
- **Estado:** `respondida` (decisão do proprietário, 2026-12-17) · **Sistema:** co-autoria/comportamento
- **Contexto:** duas plataformas a2 m — independentes, proposta de ligação, ou automática?
- **Resposta do proprietário:** **híbrido com comportamento preciso** — a proximidade **nunca** autoriza ligação automática; considerar distância, diferença de altura, orientação/geometria, compatibilidade estrutural, materiais/contexto, espaço disponível e intenção conhecida do designer. Claramente válida + baixo risco + autorizada pelas regras → pode executar automaticamente; múltiplas soluções plausíveis → **apresentar proposta**; informação insuficiente → **manter estruturas separadas**. Uma proposta **não se torna efetiva só porque o algoritmo encontrou solução geometricamente possível**.
- **Decisão:** implementado em `src/wb20/connection.ts` — limiares: automática ≤1,5 m e Δh≤0,3 m; proposta ≤4,0 m e Δh≤1,5 m; acima, mantidas separadas; **DCEL como veto final** (geometria possível não basta — ver `link-no`); `confirmConnectionProposal` é a única transição que efetiva uma proposta.
- **Afetados:** `src/wb20/connection.ts`, `connection.test.ts`, `scenarios.ts`, `Wb20Viewer.tsx`.

## D-005 · Visualizador como rota de inspeção na aplicação real
- **Data:** 2026-12-17 · **Estado:** `implementada`
- **Problema:** o item "screenshot real da aplicação em execução" exige correr na app real sem misturar UI nova no editor.
- **Decisão:** gate por query param — `/?wb20=1[&scenario=…]` devolve `<Wb20Viewer/>`; sem o parâmetro, o jogo é byte-a-byte o mesmo (`GameApp` intacto). Zero dependências do viewer para o editor.
- **Afetados:** `src/App.tsx`, `tools/capture-wb20.mjs`.
---

## Q-003 · Escopo espacial de um Generation Slot

- **Data:** 2026-12-17 · **Estado:** `em aberto` · **Sistema:** topologia / composição / WFC
- **Contexto:** TownBuilder e MesoGen separam o espaço-base dos slots onde o solver escolhe módulos. No WB20, o DCEL continua a ser a fonte de verdade e um asset pode ocupar mais do que uma região. Ainda não foi decidido se cada slot de geração deve ficar contido numa só região ou se um slot pode representar uma composição multi-região.
- **Alternativas:**  
  (A) um slot por região DCEL; subdivisões internas continuam pertencentes a essa região.  
  (B) slots podem atravessar várias regiões quando um módulo/asset ocupa uma composição maior.  
  (C) híbrido: ambos, com propriedade lógica explícita de cada região abrangida.
- **Recomendação técnica (não é decisão):** C — permitir slots locais e multi-região, com `ownerRegionIds` explícito, sem fundir regiões DCEL, apropriar-se de vazio protegido ou transferir autoridade. A geometria visual que ultrapassa fronteiras continua sem alterar a ocupação lógica.
- **Pergunta ao proprietário:** o World Builder deve permitir slots que atravessem várias regiões DCEL quando um único asset precisa de uma composição maior, mantendo a propriedade lógica individual das regiões?
- **Regra:** não repetir esta pergunta até existir resposta ou nova evidência que altere materialmente o problema.
