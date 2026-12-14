---
description: Abre uma lane isolada e encadeia arquiteto → developer → gates → revisor
agent: build
---

Pedido de entrega: $ARGUMENTS

Você é o orquestrador desta entrega. Siga `AGENTS.md`, `docs/agents/README.md` e `docs/runbooks/paralelismo-lanes.md`. Não implemente você mesmo o código de domínio nesta sessão: o trabalho acontece na lane, despachado para os papéis.

Passos obrigatórios, nesta ordem:

1. **Extrair slug e objetivo.** O primeiro token de `$ARGUMENTS` é o slug (kebab-case, sem prefixo de tipo). O restante é o objetivo. Se faltar o slug, pare e peça.
2. **Verificar a lane.** Rode `scripts/lane.sh list`. Se o slug já existir, pare e peça confirmação; não reuse lane alheia.
3. **Reservar recursos globais.** Confirme `git branch -a`, `ls docs/adr` e `git status --porcelain`. Se a entrega exigir ADR novo, reserve o próximo número livre e diga qual é. Se outra lane estiver mexendo em `drizzle/` ou no índice de ADR, avise e proponha serializar.
4. **Mapa de impacto.** Use o subagente `arquiteto` com o objetivo: contrato, rota, adaptador, schema, UI, testes, ADR e riscos. Ele não escreve código.
5. **Criar a lane.** `scripts/lane.sh new <slug> --type feature` (troque o tipo quando for `fix`, `docs` ou `chore`). Registre diretório, branch, porta e banco.
6. **Despachar o developer.** `scripts/lane.sh run <slug> --agent developer "<briefing com o mapa de impacto, o escopo e os critérios de aceite>"`. O developer trabalha no worktree da lane, com o manifesto e os gates.
7. **Gates na lane.** No diretório da lane: `npm run typecheck`, `npm run check`, `npm test`, `npm run agent:check`. Falha volta para o developer; não mascare. Registre a saída/resumo no manifesto (ou no briefing do review) para o revisor não repetir gates.
8. **Revisão independente.** Só depois dos gates verdes: `scripts/lane.sh run <slug> --agent review "Revise 100% do diff main..HEAD desta branch. Base: <base>. Manifesto: docs/deliveries/<slug>/MANIFESTO.md. Gates já executados (não repetir): <resumo typecheck/check/test/agent:check>. Devolva veredito por arquivo e custo da revisão"`. O revisor é read-only, não pode ser a mesma instância do developer e não deve rodar testes/gates pesados. O parecer volta para esta sessão; **você** registra `docs/deliveries/<slug>/REVIEW.md` com os campos do gate — o revisor não escreve arquivo.
9. **Encerrar no gate humano.** Reporte: branch, diretório, porta, banco, manifesto, parecer (resultado e achados) e o comando de merge sugerido. **Não** faça merge, push, tag nem remova a lane — isso é do operador.

Encerre com um resumo de uma tela: o que foi entregue, o que ficou pendente e o próximo comando que o operador deve rodar.
