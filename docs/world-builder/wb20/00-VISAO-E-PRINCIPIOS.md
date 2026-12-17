# WB20 ·00 — Visão e Princípios (memória permanente)

**Projeto:** Solve-Me — World Builder2.0
**Fonte:** Mandato de Reconstrução do proprietário (ordem de execução recebida a2026-12-17).
**Regra:** este documento é memória operacional. Consultar antes de cada sessão; atualizar quando a visão mudar (só o proprietário muda a visão).

## Visão

Um sistema inteligente, versátil, adaptativo e intuitivo de construção de mundos3D:
o designer cria a intenção; o sistema interpreta, propõe, constrói, adapta e mantém coerência.
Construir deve ser parte divertida do jogo, não microgestão técnica.

## Princípios vinculativos (do mandato)

1. **Reconstruir, não maquilhar** — arquitetura nova com liberdade total (regiões irregulares, faces/arestas selecionáveis, estruturas compostas, probabilidades, adaptação incremental). Grelha = ferramenta auxiliar, nunca autoridade universal.
2. **Código antigo: consulta autorizada, reutilização condicionada** — estudar é livre; transportar implementação exige autorização explícita do proprietário (apresentar componente, problema, justificação, integração, prós/contras → aguardar).
3. **Nascer integrado** — cada sistema define responsabilidade, informação entra/sai, dependências, propagação de alterações, conflitos e como é testado isolado E em conjunto. Sem fontes de verdade duplicadas. Sem fragmentação excessiva.
4. **Co-autoria** — regras explícitas + WFC + probabilidades + entropia de Shannon + contexto espacial + preferências do designer + adaptação incremental. Naturalizar SEM destruir a intenção: regras > probabilidades; sem solução coerente → reportar conflito, nunca inventar solução destrutiva.
5. **Adaptação localizada** — "React as far as the consequences genuinely reach, but no farther." Sem raio fixo: parar quando as consequências reais cessam.
6. **Perguntas ao designer** — só decisões reais de design; antes: consultar docs, decisões, checkpoints, estado. Registar sempre no `02-DECISOES-PERGUNTAS.md`.
7. **Anti-perda de contexto** — documentos A–G desta pasta são instrumento de trabalho, não decoração. Contradições entre docs → identificar e resolver (ou perguntar, se for design).
8. **Anti-mentira** — estados separados (planeada → investigação → implementada → testada isolada → testada em integração → validada visualmente → validada em hardware-alvo → com limitações). Evidência obrigatória: comando+resultado+ambiente; se não verifiquei, digo que não verifiquei.
9. **Instrumentos de observação** — a IA não tem olhos: cria ferramentas (screenshots reais, visualização de topologia/regiões/fronteiras, raycasts, áreas, fendas, sensores de entropia/custo/alternativas). Nunca "parece correto" sem medição.
10. **Checkpoints frequentes** — commits pequenos, reversíveis, com objetivo/alterações/testes/limitações/próxima ação.
11. **Iniciativa técnica, humildade** — decisões de engenharia são minhas; decisões de visão/design são do proprietário. Dificuldade → investigar → causa → alternativas → medir → (só então perguntar).
12. **Performance** — alvo Intel UHD 620 +12 GB; medir desde as primeiras experiências; nunca apresentar medição de container como hardware real.
13. **Nenhuma arquitetura é sagrada** — inclusive esta. Se evidência mostrar limite, registar, propor alternativa, evoluir. Não proteger trabalho próprio por vaidade.
14. **ENTROPIA ≠ NATURALIDADE** (observação direta do proprietário,2026-12-17): incerteza das alternativas (Shannon), coerência estrutural, risco de repetição e diversidade/naturalidade são grandezas **distintas** — reportar sempre separadas, nunca colapsar num número só. Objetivo: não acabar com um gerador matematicamente elegante mas artisticamente aborrecido.
15. **BUILD. MEASURE. OBSERVE. TEST. LEARN. EVOLVE.**

## Proibido sem autorização

Apagar sistemas legados · migrar níveis · merge para `main` · tocar na falha `system3` (tarefa própria) · transportar código antigo para a nova arquiteta sem aprovação · declarar "concluído" sem evidência · confundir testes com validação visual.
---

## 16. Investigação independente da engine (2026-12-17)

A investigação técnica do World Builder não fica limitada ao Godot. O repositório atual do Solve-Me é TypeScript/Three.js; Godot, Unity, C#, C++, Rust, WebAssembly e WebGPU são fontes possíveis de estudo e comparação, não uma decisão de trocar a tecnologia do jogo.

- Estudar código aberto não autoriza copiar/importar componentes. A regra de autorização explícita para transportar código mantém-se.
- Verificar a licença real e as licenças de dependências antes de qualquer reutilização. Sem licença encontrada ou com aviso incompleto → estudo técnico apenas até esclarecimento.
- Um projeto que anuncia WFC 3D não é automaticamente adequado a regiões DCEL/portas arbitrárias; confirmar a API e a topologia no código, não apenas no README.
- WebGPU é uma opção de aceleração, não um requisito nem a autoridade de decisão. Medir contra uma referência CPU determinística; não colocar a lógica de locks, vazios protegidos ou conflitos fora de um caminho verificável.
- WFC, reescrita Markov, gramáticas de forma, autómatos celulares e extração de malha têm responsabilidades diferentes. A combinação deve ser orientada pelo problema, sem colapsar tudo num «gerador universal».
