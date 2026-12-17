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
- **Estado:** `aberta` · **Sistema:** edição/UX
- **Contexto:** fundação wb20 existe e é testada; o editor vivo continua grid. O mandato proíbe "adaptar o editor anterior" como ponto de partida.
- **Alternativas:** (a) primeiro instrumentos de experimentação standalone (§8.4) + demo visual, depois decidir editor; (b) ponte cedo no editor antigo.
- **Recomendação técnica:** (a) — cumprir a primeira demonstração executável e visual antes de tocar UI.
- **Pergunta ao proprietário:** (a) ou (b)? — **aguarda resposta**; enquanto isso segue-se (a) por ser a leitura literal do mandato §11.

## Q-002 · Nível de autonomia em ligações entre plataformas próximas (§4.1)
- **Estado:** `aberta` · **Sistema:** co-autoria/comportamento
- **Contexto:** duas plataformas a2 m — independentes, proposta de ligação, ou automática?
- **Recomendação técnica:** híbrido (proposição quando compatível; automática só com regras satisfeitas; nunca sobrepor sem pedido).
- **Pergunta:** nível de autonomia — decisão de design → **aguarda resposta**.
