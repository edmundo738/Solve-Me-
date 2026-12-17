# WB20 ·01 — Arquitetura e Contratos

**Estado:** fundação implementada (checkpoint WB20-01,2026-12-17). Este documento descreve o que EXISTE (verificado por testes) e o que é contrato para o futuro.

## Fronteiras de módulo (o que comunica com o quê)

```
src/wb20/                       ← nova geração (namespace próprio)
├── contracts.ts                ← FRONTEIRA ÚNICA de tipos entre sistemas
│     RegionSpec · Selection · RegionRelations
│     LogicalOccupancy · VisualGeometry · CollisionShape   (3 camadas separadas)
│     PlatformPlan · Rule · Alternative · EntropyReport · OperationReport
├── WorldKernel.ts              ← fachada integrada (única porta de entrada)
│     createRegion · removeRegion · assignMaterial · select · relations
│     evaluateBoundaries · proposeFill · planPlatform · explainLast
│     validate · snapshotState · getLogical/getVisual/getCollision
├── impact.ts                   ← propagação por CONSEQUÊNCIA (sem raio fixo)
├── coAuthor.ts                 ← regras + softmax(T, seed) + Shannon + sensores
│     proposeAlternatives · selectAlternative · DEFAULT_RULES · mulberry32
├── platformPlan.ts             ← região DCEL → plano de plataforma (Frente B)
└── wb20.test.ts                ← demonstração executável D1–D10 (17 testes)

Backend autorizado: src/level-builder/topology/ (linha Half-Edge, Etapa1)
  — o kernel importa APENAS de lá. Nenhum import de core/, dev/, schema/,
    tiles/, wfc/ legados em src/wb20/ (regra1.1 do mandato).
```

## Fluxo de uma operação (integrado por construção)

```
intenção (RegionSpec/Selection/material)
   → WorldKernel valida e executa transação no DCEL
   → computeImpact(before→after) → conjunto afetado + fronteira de paragem
   → validateTopology() → integridade
   → OperationReport {afetados, preservados, propagationStoppedAt, costMs,
                      entropy?, alternatives?, explain}
   → explainLast() / sensores (evaluateBoundaries, snapshotState)
```

## Três camadas (contrato, não convenção)

| Camada | Tipo | Regra |
|---|---|---|
| Ocupação lógica | `LogicalOccupancy` | fonte de verdade = DCEL; `locked`/`protectedVoid` respeitados em toda mutação |
| Geometria visual | `VisualGeometry` | `overhangMeters` pode exceder a fronteira; **nunca** altera relações topológicas (provado em D6) |
| Colisão | `CollisionShape` | derivada de forma independente (`walkableTop`, `baseY/topY`, `clearance`) |

## Co-autoria (contrato)

- Candidatos → regras (`material_transition`, `avoid_repetition`, `protected_void_stays_open`) → score → **softmax com temperatura e seed** → probabilidades.
- `EntropyReport` com4 campos separados (princípio14): `shannonUncertainty`, `structuralCoherence`, `repetitionRisk`, `candidateDiversity`.
- Sem alternativa coerente → `coherent:false` + explicação "CONFLITO" (nunca inventar).
- Propagação de impacto (`impact.ts`): BFS só avança quando a fronteira (a,b) mudou entre snapshot antes/depois; vizinhos inalterados entram em `propagationStoppedAt` (D8).

## Ainda NÃO existe (contratado, por construir)

- Integração com editor/UI — **fora de âmbito desta fundação** (mandato: não adaptar o editor antigo; o editor novo vem depois).
- Renderização/screenshot da topologia (instrumentos visuais §8.1) — próximo checkpoint.
- Regras descobertas (fonte C) e proveniência completa (§6 do mandato).
- Gramática de grafos (geometria/composição/relações).
- Escala >5k regiões (linear fallback do backend; medir antes de otimizar).
