---
agente: build
session_id: "ses_d904dd4e7ffeR3peO6RtoI66J1"
branch: fix/review-quota-consumption
base: main
arquivos_alterados:
  - .opencode/agents/review.md
  - .opencode/commands/nova-entrega.md
  - docs/agents/06-review.md
  - docs/runbooks/paralelismo-lanes.md
  - tests/tooling/agents-config.test.ts
verificacoes_executadas:
  - npm run typecheck (ok)
  - npm run check (exit 0; 32 infos pre-existentes useLiteralKeys fora do escopo)
  - npm test (1a execucao completa: 1 falha transitoria; reexecucao completa: 55 arquivos, 391 testes OK)
  - npx vitest run tests/tooling/agents-config.test.ts (18 testes OK)
backend_afetado: none
delegado_para_revisao: review
---

# Manifesto — fix/review-quota-consumption

## Objetivo

Reduzir o consumo de cota do agente `review` sem enfraquecer a revisão independente.

## Causa diagnosticada

- `d1bdc82` removeu `model: opencode/big-pickle` de `.opencode/agents/review.md`, fazendo o review herdar o modelo da sessão (mais lento/caro; a spec registra 6,1 min vs 95 min).
- O fluxo duplicava custo: gates rodavam antes da revisão e o review ainda tinha permissão para rodar `npm test/check/typecheck/agent:check`.
- O orçamento de revisão era tratado como sugestão com justificativa, permitindo rodadas excessivas em diffs grandes.

## Mudanças

- `.opencode/agents/review.md`: restaura `model: opencode/big-pickle`; remove allowlist de gates/testes pesados.
- `docs/agents/06-review.md`: torna orçamento limite operacional; proíbe repetir gates pesados por padrão; registra que o `model:` não deve ser removido sem nova medição.
- `.opencode/commands/nova-entrega.md`: passa base/manifesto/resumo de gates no briefing do review e explicita que gates não devem ser repetidos.
- `docs/runbooks/paralelismo-lanes.md`: atualiza exemplo do comando de revisão com contexto pronto.
- `tests/tooling/agents-config.test.ts`: cobre modelo fixo do review e ausência de allow para gates pesados.

## Riscos / limites

- O review deixa de poder confirmar gates por conta própria; isso é intencional para evitar duplicação. Se houver divergência concreta, deve registrar e solicitar confirmação.
- `npm run check` segue com 32 infos pré-existentes (`useLiteralKeys`) fora do escopo; exit code 0.
- `npm test`: primeira execução completa teve 1 falha transitória; reexecução completa passou (55 arquivos, 391 testes). Evidência registrada também em `verificacoes_executadas`.
