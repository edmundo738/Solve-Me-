# WB20 — Roteiro até à Vertical Slice (1.º grande objectivo de engenharia)

**Data:** 2026-12-12 · **Estabelecido pelo proprietário** · substitui a sequência
Round4.3–4.6 anterior (estratos saem do calendário imediato).

> "Não precisamos de mais sistemas sofisticados enquanto o sistema principal
> ainda não consegue construir um mundo coerente."

##1. Sequência autorizada (nova)

| Round | Nome | Conteúdo |
|---|---|---|
| **4.2.1** | Robustez e integridade | Corrigir validações (elevações NaN/infinito), erros compreensíveis do preview (WebGL), testes que IDENTIFIQUEM as paredes duplicadas, documentar limites da construção de paredes. **Correções do construtor isolado + honestidade sobre a montagem.** |
| **4.3** | Conexões geométricas | Regiões próximas a trabalhar juntas: aresta partilhada sem paredes duplicadas, paredes internas desnecessárias removidas, continuidade geométrica entre peças. |
| **4.4** | Geração de novas formas | Contornos que NÃO foram desenhados manualmente: irregulares, assimétricos, côncavos, dimensões variáveis — a partir de instruções e parâmetros, incluindo casos não preparados pelo programador. |
| **4.5** | Adaptação inteligente | Peças próximas → o sistema propõe/executa conexões quando as regras indicarem; preserva bloqueios, vazios e decisões explícitas do designer. |
| **4.6** | Construção de estruturas maiores | Combinar várias regiões em superfícies coerentes, contornos reconstruídos, transições geométricas. |
| **4.7** | Validação visual e interação | Tudo num ambiente3D: colocação, edição, remoção, bloqueios, visualização das consequências. |

**Regra de proximidade (do proprietário):** proximidade NÃO significa ligação
obrigatória em todas as situações — mas o comportamento predefinido deve ser
inteligente: duas peças compatíveis e suficientemente próximas → o sistema
TENTA resolver a conexão; o designer pode impedir.

##2. Destino concreto — VERTICAL SLICE

Uma primeira versão **jogável e testável** do World Builder. Critérios de aceitação:

| Capacidade | Critério |
|---|---|
| Construção | Colocar regiões com diferentes dimensões e formatos. |
| Geração | Criar contornos novos sem coordenadas manuais. |
| Conexão | Aproximar peças compatíveis e gerar conexões coerentes. |
| Independência | Manter peças separadas quando o designer assim decidir. |
| Adaptação | Alterar uma peça e reconstruir apenas as dependências necessárias. |
| Topologia | Manter regiões, limites, vazios e adjacências válidos. |
| Geometria | Malhas sem buracos, paredes duplicadas ou interseções indevidas. |
| Edição | Bloquear, desbloquear, remover e modificar peças. |
| Jogabilidade | Personagem no mundo: movimento, colisão, saltos, exploração. |

**Regra de demonstração (vinculativa):** cinco formas predefinidas NÃO
demonstram geração procedural — o teste tem de produzir resultados DIFERENTES
a partir de instruções e parâmetros, incluindo casos não preparados.

##3. Cenário de "parte jogável" (quando o dizemos)

- Plataforma irregular principal · algumas secundárias ·
- uma ligação natural entre duas regiões ·
- uma passagem que permanece intencionalmente vazia ·
- uma elevação e uma descida ·
- uma estrutura suspensa ·
- personagem percorre o cenário ·
- colisões correspondem à geometria de gameplay ·
- edição do cenário e novo teste.

"Tudo isto precisa de funcionar, não apenas aparecer bonito numa captura."
Testes automatizados + validação geométrica + testes de interacção + demonstração jogável real.

##4. Onde termina a primeira fase

> **O designer constrói uma estrutura inicial. O World Builder compreende a
> intenção, gera novas formas, resolve conexões, adapta a geometria e entrega
> um mundo tridimensional funcional onde o jogador pode jogar.**

Depois disso: terrenos, erosão, materiais, vegetação, iluminação e outras camadas.
(Não antes: "não construir o telhado enquanto ainda estamos a descobrir como unir as paredes.")

##5. Estado

- Round **4.2** (paredes) publicada @ `5bb19ee`, aguarda revisão.
- Round **4.2.1** (robustez) em execução.
- Estratos/underside/colisão: contratos mantidos, implementação fora desta sequência.
- Referência da auditoria de capacidades: `04-AUDITORIA-CAPACIDADES-GEOMETRICAS.md`.
