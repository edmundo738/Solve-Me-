# Visão e requisitos iniciais — Solve-Me World Builder

**Versão:** 0.1 — 16-12-2026  
**Estado:** documento de trabalho; sujeito a revisão pelo designer.  
**Âmbito:** visão do sistema de construção modular, composição espacial e adaptação procedural. Não especifica ainda a implementação.

---

## 1. Objetivo do projeto

Criar para Solve-Me um sistema de construção de mundos/níveis 3D baseado em peças, módulos e regras de composição. O sistema deve permitir ao designer construir livremente e, ao mesmo tempo, ajudar a adaptar, conectar, preencher e refinar as peças para produzir ambientes visualmente coerentes, interessantes e jogáveis.

Não se pretende um gerador que simplesmente distribui tiles aleatórios. Pretende-se um **construtor procedural assistido e orientado por regras**, capaz de compreender a configuração espacial de uma construção e responder às alterações do designer.

A identidade visual e a propriedade intelectual devem ser próprias de Solve-Me. Referências existentes servem para estudar princípios e soluções, não para copiar literalmente a sua estética, grelha ou comportamento.

## 2. Princípios confirmados pelo designer

### 2.1 Comportamento adaptativo é o dominante

O comportamento geral aproxima-se da opção C discutida:

- o sistema reconhece a configuração espacial e as relações entre peças;
- pode criar transições, ligações, preenchimentos, recortes, curvas, ilhas ou separações;
- não obriga todas as peças a ficarem unidas;
- a continuidade total e a independência absoluta são comportamentos especiais, usados em situações controladas;
- o resultado deve seguir regras coerentes e a intenção de construção.

A, B e C são aqui nomes das opções de uma conversa, não nomes finais de modos ou algoritmos.

### 2.2 O designer mantém a autoridade

O sistema pode propor e adaptar, mas respeita as decisões explícitas do designer.

A interação deverá permitir, conforme a situação:
- substituir uma configuração sugerida;
- bloquear uma peça ou região;
- redesenhar ou modificar manualmente;
- deixar o sistema adaptar os elementos que não estão protegidos.

Uma decisão bloqueada não deve ser silenciosamente alterada por uma atualização procedural.

### 2.3 Atualização incremental com expansão adaptativa

Quando uma peça é colocada, removida ou modificada:
1. o sistema começa por analisar a vizinhança afetada;
2. reavalia as possibilidades locais;
3. se a solução local não for suficiente, expande a análise para regiões maiores;
4. procura preservar as configurações existentes que continuam válidas;
5. altera apenas o necessário, respeitando os bloqueios do designer.

Recalcular uma região não significa reconstruir indiscriminadamente tudo o que está dentro dela.

### 2.4 Resolução de conflitos

Quando as regras entram em conflito:
1. o sistema deteta a incompatibilidade;
2. procura alternativas válidas;
3. tenta resolver automaticamente, alterando apenas elementos editáveis;
4. se não encontrar solução, apresenta o conflito ao designer;
5. explica, tanto quanto possível, a localização, a causa e as alternativas;
6. não destrói silenciosamente a construção existente nem ignora os bloqueios.

O comportamento escolhido é uma combinação de tentativa automática e decisão humana quando necessário.

## 3. Inteligência distribuída, mas coordenada

O designer quer os dois níveis:

- **Sistema central de construção:** concentra a coordenação, a análise espacial, a resolução de regras, a propagação de restrições, a gestão de regiões e a arbitragem entre peças.
- **Assets/peças:** possuem descrições e comportamentos locais simples e leves, incluindo informação suficiente sobre a sua estrutura, identidade, encaixes e possibilidades.

A simplicidade é uma consequência de uma boa arquitetura, não uma desculpa para produzir assets pobres, genéricos ou visualmente inacabados. O objetivo é que cada peça seja bem construída, detalhada e adequada à identidade visual do jogo, sem carregar lógica duplicada ou custos desnecessários em runtime.

A inteligência local não substitui a coordenação central. O sistema central não deve, por outro lado, tratar todas as peças como objetos sem identidade ou sem regras próprias.

## 4. Peças, módulos e ambiente

O sistema deve permitir que diferentes tipos de elementos tenham regras adequadas à sua natureza. Exemplos mencionados pelo designer:
- relva, terra e pedra;
- estradas e caminhos;
- plataformas e estruturas suspensas/voadoras;
- conectores como caminhos de ferro, ligações tipo redstone e cercas, usados como inspiração conceptual para estudar continuidade e curvas, sem copiar a lógica quadrada do Minecraft.

Uma peça não deve ser entendida apenas como um modelo 3D isolado. Pode participar numa composição maior, ter relações com vizinhos e contribuir para a aparência e estrutura do ambiente.

### Exemplo discutido: composição de relva

Uma peça ou região de relva pode envolver uma composição de superfície e camadas subjacentes, como terra e substrato rochoso. Essas camadas podem usar módulos menores e transições próprias. Peças próximas podem ligar-se visualmente, variar as bordas ou permanecer separadas conforme a configuração e as regras.

Este exemplo é uma intenção visual/estrutural a explorar, não uma decisão sobre a representação técnica, número de camadas, dimensões ou algoritmo.

### Exemplo discutido: peças que não se tocam

Quatro peças nos cantos de uma região podem ser reconhecidas como uma configuração espacial, mesmo sem contacto direto. O sistema poderá considerar ligações, preenchimentos, módulos intermédios, ilhas, curvas ou separações. O comportamento dominante deve ser adaptativo e contextual, não um preenchimento obrigatório.

Ainda falta definir como o sistema determina quando a proximidade é relevante e quando as peças devem permanecer independentes.

## 5. Qualidade visual e identidade

O resultado não pode parecer uma massa de modelar mal estruturada, uma coleção de blocos genéricos ou uma mistura visual incoerente.

O designer quer:
- peças bonitas e bem trabalhadas;
- detalhes que recompensem a observação;
- transições e junções visualmente cuidadas;
- materiais e acabamento intencionais;
- fantasia e estilização próprias, sem obrigação de realismo;
- evitar brilho, materiais ou efeitos estranhos quando usados sem critério;
- preservar uma linguagem visual coerente com Solve-Me.

A qualidade do asset e a qualidade da composição são responsabilidades relacionadas, mas distintas: uma peça bem modelada pode produzir uma má composição se as regras de ligação e transição forem fracas.

## 6. Referências conceptuais mencionadas

### Minecraft — voxel, blocos e conectores

O interesse está em estudar:
- comportamento previsível de cada tipo de bloco;
- padrões e condições de aparecimento;
- regiões e vizinhanças;
- conectores que continuam, fazem curvas ou se ramificam;
- exemplos como redstone, caminhos de ferro e cercas.

**Limite:** não copiar a grelha visual quadrada nem assumir que a lógica de Solve-Me deve ser voxel. Minecraft é uma referência de clareza de regras e conectividade, não um molde de identidade.

### Bad North — conectividade 3D e restrições

Referência estudada através de transcrição. Interessa investigar:
- compatibilidade entre peças em mais de duas dimensões;
- análise das ligações/arestas;
- tiles com footprints maiores;
- restrições de terreno e de jogabilidade;
- regras para evitar repetições visuais.

### Townscaper — construção incremental

Referência estudada através de transcrição. Interessa investigar:
- reação do sistema à colocação e remoção;
- reavaliação de uma estrutura já construída;
- módulos e receitas especiais;
- adaptação local e efeitos de escala da propagação.

Estas referências não validam automaticamente uma solução para Solve-Me. Cada mecanismo deverá ser estudado e avaliado face aos objetivos do jogo.

## 7. WFC e outras técnicas: enquadramento provisório

Wave Function Collapse (WFC) é uma referência importante para estudar geração baseada em restrições e compatibilidade. Na formulação clássica, existem células/variáveis com conjuntos de possibilidades; o algoritmo observa uma variável, escolhe/colapsa uma possibilidade e propaga restrições para as variáveis relacionadas. A propagação pode levar a novas decisões ou a contradições.

**Não assumir que WFC, sozinho, resolve todo o sistema pretendido.** A visão descrita também envolve problemas que podem exigir mecanismos próprios:
- análise de proximidade e de regiões;
- conectores, portas, bordas e footprints;
- transições e adaptação geométrica;
- composição de camadas;
- atualização incremental;
- controlo manual e bloqueios;
- validação de jogabilidade;
- apresentação e explicação de conflitos.

A eventual arquitetura poderá combinar várias técnicas. WFC hierárquico é uma hipótese de estudo, não uma decisão aprovada.

## 8. Exemplos de problemas que teremos de resolver em conjunto

Estes exemplos são perguntas de investigação, não requisitos já especificados:

- Duas estradas encontram-se perpendicularmente: formam cruzamento, curva, junção, sobreposição ou conflito?
- Uma estrada chega a uma peça maior do que o espaço disponível: adapta a geometria, cria uma transição, escolhe outra peça ou reporta conflito?
- Como são gerados automaticamente cantos, vértices, curvas, T-junctions e cruzamentos?
- Como se garante continuidade visual sem criar costuras, interseções defeituosas ou paredes artificiais?
- Como distinguir proximidade de ligação efetiva?
- Quando quatro peças delimitam uma área vazia, o sistema preenche, cria ilhas ou mantém o vazio?
- Como tratar camadas de superfície e substrato sem obrigar todos os assets a carregar estruturas pesadas?
- Como combinar peças naturais com plataformas voadoras e estruturas de fantasia?
- Como definir regras específicas por família de assets sem duplicar a inteligência central?
- Como preservar a intenção do designer durante propagação e atualizações?
- Como explicar uma contradição e oferecer alternativas compreensíveis?

## 9. Restrições e cuidados de projeto

- O jogo deve continuar adequado ao hardware-alvo modesto já identificado para Solve-Me; custos de CPU, memória e geometria terão de ser medidos.
- Não escolher agora uma grelha, dimensão de célula, resolução de micro-módulos ou frequência de atualização sem casos de uso e testes.
- Não assumir que tudo deve ser voxel, tile-based, spline-based ou mesh-deformed.
- Não assumir que todas as peças têm de conhecer profundamente o mundo; a coordenação global pertence ao sistema central.
- Não assumir que o sistema deve sempre preencher espaços vazios.
- Não assumir que uma solução visualmente válida é também jogável.
- Não avançar para implementação antes de existir uma especificação suficientemente clara e exemplos de aceitação.

## 10. Processo de trabalho e governação

O designer mantém a direção criativa e aprova as regras. O assistente ajuda a:
- decompor problemas;
- estudar técnicas e projetos existentes;
- comparar soluções;
- formular regras e casos-limite;
- manter documentação e checkpoints;
- identificar contradições e lacunas;
- propor experiências e critérios de validação.

Cada afirmação deve ser identificada como confirmada, observada numa fonte, hipótese ou questão em aberto. Quando uma referência não responder a uma pergunta, isso deve ser dito explicitamente.

## 11. Estado atual

**Confirmado:** visão adaptativa C dominante; autoridade do designer; ferramentas de substituir/bloquear/redesenhar; atualização incremental com expansão; tentativa de resolução automática e escalada para o designer; inteligência central coordenadora e comportamento local leve nos assets; exigência de qualidade visual e identidade própria.

**Ainda não definido:** modelo espacial, grelha, conectores formais, regras de borda, transições de estradas, vértices, footprints, representação das camadas, mecanismo de proximidade, divisão entre WFC e outros sistemas, formatos de dados, arquitetura de runtime/editor, custos e testes.

O próximo passo é continuar a recolher referências e exemplos concretos, depois transformar cada problema em regras testáveis.