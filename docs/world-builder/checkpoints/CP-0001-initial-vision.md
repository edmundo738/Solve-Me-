# Checkpoint CP-0001 — Visão inicial do World Builder

**Data:** 16-12-2026  
**Estado:** registado; aguarda leitura e correção do designer.  
**Branch:** `docs/world-builder-research`  
**Implementação de jogo:** nenhuma. Este checkpoint contém apenas documentação.

## Mini-relatório

A visão atual é um construtor modular/procedural assistido para Solve-Me. O sistema central coordena regras e composição; os assets mantêm descrições e comportamentos locais simples e leves. A simplicidade deve resultar de uma arquitetura bem pensada, nunca de assets pobres ou genéricos.

O comportamento adaptativo (opção C da conversa) é dominante: o sistema reconhece configurações espaciais e pode propor transições, ligações, preenchimentos, ilhas, curvas e separações, sem obrigar tudo a conectar-se. Independência absoluta e continuidade obrigatória são comportamentos especiais, controlados pelas regras.

O designer mantém a autoridade. Pode substituir propostas, bloquear peças/regiões e redesenhar manualmente. O sistema adapta o restante, sem alterar silenciosamente decisões protegidas.

As alterações devem ser incrementais: analisar primeiro a vizinhança e expandir a região se necessário. O sistema tenta resolver conflitos automaticamente; se não conseguir, explica o problema e pede uma decisão ao designer.

A qualidade visual é requisito central: peças bem trabalhadas, transições coerentes, materiais intencionais e identidade própria. O objetivo não é realismo obrigatório nem imitação de Minecraft, Bad North ou Townscaper.

## Decisões confirmadas nesta conversa

1. Comportamento C adaptativo é o padrão dominante.
2. A independência e a continuidade são comportamentos especiais e controlados.
3. O sistema propõe e adapta, mas respeita as decisões explícitas do designer.
4. O designer pode substituir, bloquear e redesenhar.
5. Após uma alteração, recalcular primeiro a vizinhança e expandir quando necessário.
6. Preservar soluções válidas existentes sempre que possível; não reconstruir a região indiscriminadamente.
7. Em conflito, tentar resolver automaticamente e, se falhar, apresentar o conflito ao designer.
8. A inteligência de coordenação pertence ao sistema central.
9. Os assets também têm informação e comportamento local simples, coerente com a sua função e leve em runtime.
10. Qualidade visual e identidade própria são essenciais; “simples” não significa mal acabado.

## Hipóteses / enquadramentos provisórios

- WFC pode ser uma das ferramentas de resolução de compatibilidade, mas não foi escolhido como arquitetura total.
- Uma solução futura poderá combinar análise espacial, conectores, regras, receitas, adaptação geométrica e validação.
- Poderão existir escalas macro e micro, mas a separação ainda não foi aprovada.
- A grelha/voxel não está decidida.
- Minecraft, Bad North e Townscaper são referências de estudo, não modelos a copiar.

## Estudos já introduzidos

- WFC: padrões, entropia, colapso, propagação, frequências e restrições.
- Bad North: conectividade 3D, edges, footprints maiores, limites e requisitos de gameplay.
- Townscaper: reavaliação incremental, topologia e receitas especiais.
- Minecraft: blocos, vizinhanças, ticks e conectores como caminhos de ferro, redstone e cercas.

Detalhes e limites estão em `01-STUDIES-AND-REFERENCES.md`.

## Ainda não decidido

Modelo espacial, dimensão da unidade, footprints, estrutura interna dos assets, conectores formais, junções de estrada, curvas, vértices, transições de largura/altura, regras de proximidade, preenchimento, camadas de terreno, algoritmo(s), arquitetura de runtime/editor e critérios de desempenho.

## Próximo passo

O designer deve ler `00-VISION-AND-REQUIREMENTS.md` e assinalar:
- o que está correto;
- o que está incompleto;
- o que foi mal interpretado;
- o que deve ser removido;
- o que precisa de exemplos visuais.

Depois, continuar a recolher transcrições, vídeos, imagens e relatórios. Não iniciar implementação até a visão e as regras estarem suficientemente amadurecidas.

## Nota de integridade

Este checkpoint é um resumo da conversa e das transcrições já descritas no contexto. Não afirma que o sistema esteja tecnicamente especificado nem que tenha sido validado por protótipo.
