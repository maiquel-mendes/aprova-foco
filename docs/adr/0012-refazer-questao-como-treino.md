# 0012 — Refazer questão como treino

- Status: **Aceito**
- Data: 2026-11-27
- Relacionados: [0010](./0010-estado-aluno-offline.md), `../api/questions.md`, `../data-model.md`

## Contexto

O aluno podia reenviar uma questão já respondida pelo botão “Responder Novamente”, e cada reenvio creditava XP novamente. Além de permitir pontuação repetida, a resposta anterior continuava visível (seleção, acerto/erro e gabarito), então “refazer” não era realmente recomeçar. O histórico de tentativas é usado para auditoria, diagnóstico e estatísticas; apagá-lo destruiria informação útil.

## Decisão

1. `question_attempts` continua append-only. Cada linha passa a registrar `xp_earned`, `is_practice` e `is_current`; a migração 0004 faz backfill de `xp_earned` para tentativas que já creditaram XP sob a regra antiga e normaliza o histórico legado para no máximo uma tentativa corrente por par.
2. `pgSubmitAttempt` credita XP **no máximo uma vez por `(user_id, question_id)`**: qualquer resposta anterior ou estado `is_reset=true` torna a nova tentativa treino (`scored=false`, `xpEarned=0`, `is_practice=true`), mesmo que a resposta anterior não tenha pontuado e o gabarito tenha sido aprovado depois. A conquista `first_question` segue a mesma condição. A checagem, o insert, o upsert e o crédito de XP ocorrem em uma transação com lock advisory por questão e por usuário.
3. `POST /questions/:id/reset-answer` faz reset **lógico**: marca as tentativas anteriores como `is_current=false` e o estado consolidado como `is_reset=true`, preservando `is_bookmarked` e `attempt_count`. A questão volta a aparecer em `status=unanswered` e `userAttempt` passa a `null`. Reset e submit usam a mesma transação e os mesmos locks advisory, evitando que uma resposta em voo reapareça como corrente após o reset.
4. Filtros `correct`/`wrong` ignoram estados resetados; as estatísticas do workspace ignoram tentativas de treino, mantendo a taxa de acerto ancorada nas respostas originais.
5. O botão “Refazer como treino” só aparece para questões respondidas, exige confirmação e está disponível apenas online. A fila offline não ganha uma nova operação nesta versão.
6. A identidade do aluno vem da sessão; o corpo da requisição não informa `uid`, papel nem intenção de pontuação.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Excluir a tentativa anterior | Apagaria histórico, diagnóstico e estatísticas; impossibilitaria auditar o crédito de XP. |
| Confiar em `isPractice` enviado pelo cliente | O cliente poderia pedir XP para um treino; a decisão é derivada do histórico no servidor. |
| Apenas esconder o XP no banner | O servidor continuaria creditando XP; a API permaneceria explorável. |
| Estender a fila offline com resets | Exigiria versionar o store do IndexedDB e ordenar reset → resposta na sincronização; fora do escopo desta entrega. |

## Consequências

- Questões já respondidas deixam de creditar XP em qualquer reenvio, inclusive sem reset prévio.
- Reset não estorna XP: o crédito original permanece, mas os filtros de estado voltam a tratar a questão como não respondida.
- Tentativas de treino entram no histórico com `is_practice=true` e não alteram `summary.totalAttempts`/`correctAttempts`.
- Simulados continuam creditando +100 por prova. Suas tentativas também passam a ser a única corrente do par, com `xp_earned=0`, `is_practice=false` e `is_reset=false` no estado; elas participam dos mesmos locks de submit/reset e tornam treino qualquer resposta posterior no banco. Backfill marca tentativas legadas de itens pontuáveis como já creditadas (pelo estado editorial atual, de forma conservadora).
- A migração 0004 e as mudanças no servidor exigem `npx drizzle-kit migrate` e reinício do processo de desenvolvimento.

## Verificação de aceite

- Testes HTTP: responder → reset → responder novamente, com `xpEarned=0` na segunda resposta, XP do usuário inalterado e duas tentativas no banco (`is_current` um verdadeiro e um falso).
- `GET /questions?status=unanswered` volta a incluir a questão resetada; `GET /questions?status=correct` a exclui.
- `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --check` verdes.
