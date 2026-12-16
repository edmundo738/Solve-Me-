# Estudos e referências — World Builder

**Estado:** caderno inicial; não é uma revisão bibliográfica completa.

## 1. WFC — introdução através de transcrição fornecida

### O que a transcrição descreve

- O WFC extrai padrões de uma imagem de entrada, usando padrões de tamanho definido.
- Cada célula mantém uma superposição de possibilidades.
- O algoritmo repete observar, colapsar e propagar.
- A observação pode escolher a célula com menor entropia.
- Cada padrão tem identificador, frequência e compatibilidades por lado.
- Padrões duplicados podem ser removidos; rotações e reflexões podem ser acrescentadas.
- Frequências procuram preservar proporções aproximadas dos padrões da entrada.
- Máscaras/bitsets representam padrões possíveis e permitem propagar restrições.
- O método pode ser aplicado a tiles, não apenas a pixels.
- O autor pode acrescentar restrições específicas do jogo, por exemplo, evitar adjacências incompatíveis ou exigir elementos em determinadas regiões.
- A geração de decoração 3D pode ser feita depois da resolução dos padrões.

### O que isto sugere para Solve-Me (interpretação, ainda não decisão)

WFC pode ser estudado como um solver de compatibilidade entre módulos. Contudo, a visão do Solve-Me inclui edição incremental, controlo explícito do designer, análise de regiões, geometria de transição e validação de gameplay. A transcrição introdutória não demonstra que WFC sozinho resolva esses problemas.

### Perguntas para estudo

- Como representar regras direcionais e conectividade em 3D?
- Como tratar células bloqueadas e alterações locais?
- Como recuperar de contradições sem apagar trabalho do designer?
- Como limitar a propagação e controlar o custo?
- Como impedir repetições visualmente óbvias?
- Como representar peças de tamanho variável?

## 2. Bad North — conectividade 3D inspirada em WFC / Model Synthesis

### O que foi relatado na transcrição fornecida

- O sistema é descrito como WFC 3D customizado, inspirado também em Model Synthesis de Paul Merrell (2007).
- Foram criados mais de 300 tiles 3D, incluindo rochas, escadas, praias e falésias.
- As arestas dos tiles são analisadas para determinar conexões possíveis nos eixos X, Y e Z.
- Um tile costeiro pode continuar a costa, recuar para o interior ou terminar em água, conforme os vizinhos.
- Água e céu são usados como condições de limite inicial.
- Limites, praias e falésias restringem as possibilidades.
- Há regras codificadas para reduzir padrões repetidos ou espelhados lado a lado.
- Existem tiles grandes que ocupam mais de uma célula, para reduzir a aparência de grelha.
- Colocar uma casa influencia as possibilidades à sua volta.
- Há requisitos de jogabilidade, como caminhos navegáveis entre a praia e as casas.
- A navegação é tratada como uma verificação posterior e não presume que todo o interior de cada tile seja navegável.

### Possíveis lições para investigar

- Conectores/arestas podem representar compatibilidade espacial em várias direções.
- Peças com footprints múltiplos podem ajudar a quebrar a aparência de grelha.
- Regras de gameplay podem ser separadas da compatibilidade visual.
- Restrições de limite podem orientar a composição.

### Limites do que sabemos

A transcrição não fornece o algoritmo completo, o formato dos dados, os custos medidos, o detalhe do editor ou a solução geral para edição arbitrária em runtime. Não devemos preencher essas lacunas com suposições.

## 3. Townscaper — construção e reavaliação incremental

### O que foi relatado na transcrição fornecida

- Quando um bloco é colocado ou removido, a estrutura local reavalia possibilidades.
- O sistema pode adicionar ou atualizar módulos e decoração.
- O custo pode crescer com o tamanho da estrutura conectada e a propagação.
- Foram mencionadas falhas silenciosas em encaixes impossíveis.
- Decorações podem depender da topologia.
- “Recipes”/receitas representam segmentos especiais e podem ter prioridade elevada sobre padrões comuns.

### Possíveis lições para investigar

- A construção pode ser uma sequência de alterações com reavaliação da estrutura existente.
- Receitas especiais podem representar soluções compostas que não são facilmente expressas como um único tile comum.
- Decoração pode depender da forma/topologia resultante, não apenas do tipo de bloco isolado.

### Riscos a evitar

- Falhas silenciosas que deixam o designer sem explicação.
- Crescimento descontrolado da região recalculada.
- Receitas especiais que criam resultados opacos ou difíceis de editar.

## 4. Minecraft — voxel e conectores (referência indicada pelo designer)

### Aspetos que o designer quer estudar

- Blocos com comportamento e padrões definidos.
- Regras sobre onde e quando cada elemento aparece.
- Regiões, vizinhanças e atualização por passos/ticks.
- Conectores como redstone, caminhos de ferro e cercas.
- Continuidade, curvas, ramificações e ligações entre segmentos.

### Limite

A referência é conceptual. O objetivo não é copiar a estética quadrada ou assumir a lógica voxel como arquitetura final de Solve-Me.

## 5. Registo de novas fontes

Para cada vídeo, artigo, jogo ou experiência futura, acrescentar:
- nome e origem;
- excerto/transcrição ou observação do designer;
- factos efetivamente demonstrados;
- interpretação possível;
- o que não é possível concluir;
- princípios que merecem teste;
- relação com decisões já confirmadas;
- questões novas.

## 6. Separação obrigatória: fonte vs. interpretação

Uma referência pode inspirar uma solução, mas não a torna automaticamente adequada a Solve-Me. Manter sempre três níveis:
1. **Fonte:** o que foi dito/mostrado.
2. **Interpretação:** o que podemos aprender ou inferir.
3. **Decisão de Solve-Me:** apenas depois de discussão e validação com o designer.
