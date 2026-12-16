# Questões em aberto — World Builder

Esta lista evita que hipóteses sejam confundidas com decisões. As perguntas devem ser trabalhadas progressivamente, uma de cada vez, com exemplos concretos.

## A. Modelo espacial e unidades

- [ ] Qual é a unidade espacial base: grelha regular, grelha de ocupação, coordenadas livres, ou sistema híbrido?
- [ ] Como representar peças com dimensões e footprints diferentes?
- [ ] Existem níveis separados para macroestrutura e microdetalhe?
- [ ] Como representar altura, inclinação, volume, espessura e superfícies curvas?
- [ ] Que relações espaciais contam: contacto, proximidade, alinhamento, sobreposição, contenção, visibilidade?

## B. Assets e dados locais

- [ ] Que informação mínima cada asset expõe ao sistema central?
- [ ] Como representar conectores, bordas, portas, sockets e zonas de transição?
- [ ] Como declarar variantes e condições de uso?
- [ ] Como manter assets leves em runtime sem sacrificar qualidade visual?
- [ ] Como separar geometria, material, metadados e regras?

## C. Conectividade e transições

- [ ] Como duas estradas se encontram perpendicularmente?
- [ ] Quais são as peças de cruzamento, T-junction, curva, cotovelo e terminação?
- [ ] Quando a diferença de largura exige uma transição?
- [ ] Como adaptar uma estrada a uma peça maior ou a um espaço irregular?
- [ ] Como gerar vértices, cantos e junções sem costuras ou sobreposições?
- [ ] Os conectores são explícitos, inferidos pela geometria, ou uma combinação?
- [ ] Como distinguir ligação visual de ligação estrutural/jogável?

## D. Regiões, proximidade e preenchimento

- [ ] Quando peças sem contacto direto pertencem à mesma composição?
- [ ] Como definir raio de influência ou critérios de proximidade?
- [ ] Quando preencher um espaço entre peças e quando preservar um vazio?
- [ ] Como reconhecer configurações em L, S, anéis, ilhas e recortes?
- [ ] Como impedir que a adaptação crie pontes ou ligações não desejadas?

## E. Camadas e composição de terreno

- [ ] Como representar superfície, subcamadas e substrato?
- [ ] As camadas são volumes, módulos, materiais, malhas ou abstrações?
- [ ] Como garantir continuidade entre relva, terra, pedra e outros materiais?
- [ ] Como lidar com bordas externas, penhascos, margens e transições de altura?
- [ ] Que elementos são estruturais e quais são apenas visuais?

## F. WFC e outras técnicas

- [ ] Onde WFC é realmente útil e onde seria uma ferramenta inadequada?
- [ ] Precisamos de solver hierárquico ou de mais de um mecanismo especializado?
- [ ] Como tratar regras probabilísticas sem tornar o resultado incoerente?
- [ ] Como preservar soluções já aceites pelo designer?
- [ ] Como evitar contradições e como explicar falhas?
- [ ] Como implementar receitas/padrões compostos sem criar regras opacas?

## G. Edição e autoridade do designer

- [ ] Quais são os níveis de bloqueio: peça, propriedade, região, camada?
- [ ] Como funciona substituir uma proposta por outra?
- [ ] Como o redesenho manual comunica alterações ao sistema?
- [ ] Como mostrar previews e consequências antes de confirmar?
- [ ] Como desfazer/refazer operações e recuperar estados?
- [ ] Como apresentar conflitos e alternativas?

## H. Runtime, desempenho e validação

- [ ] Que trabalho acontece no editor e que trabalho acontece durante o jogo?
- [ ] Que eventos/ticks desencadeiam atualização?
- [ ] Como limitar a região de propagação?
- [ ] Como medir CPU, memória, draw calls e custo de geração de geometria?
- [ ] Como validar caminhos, saltos, colisões e acessibilidade?
- [ ] Como garantir que otimizações não mudam a intenção visual?

## I. Método e entregáveis

- [ ] Criar catálogo de famílias de peças.
- [ ] Criar glossário de conectores e tipos de junção.
- [ ] Construir biblioteca de casos de teste visuais e estruturais.
- [ ] Definir formato de regras e receitas.
- [ ] Definir critérios de aceitação por sistema.
- [ ] Só então propor arquitetura e implementação incremental.

## Regra de prioridade

Não tentar responder tudo de uma vez. Escolher a pergunta que desbloqueia mais entendimento, estudar exemplos e atualizar o checkpoint antes de avançar.
