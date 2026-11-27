# 0010 — Estado do aluno e sincronização offline consistentes

- Status: **Aceito**
- Data: 2026-11-27
- Relacionados: [0008](./0008-escala-leitura-fts-cursor.md), [0009](./0009-curadoria-resposta-ia.md), `../data-model.md`, `../agents/05-security.md`

## Contexto

Antes desta decisão, o estado do aluno (acertos, bookmark, última resposta) vivia apenas em `question_attempts`, que é um log append-only. Reconstruir "o que o aluno já respondeu" exigia varrer o histórico — o mesmo gargalo da listagem. No offline, tentativas filas eram descartadas com `clearPendingAttempts()` mesmo quando a questão não estava no cache, e `profileId`/`isBookmarked` não eram enviados na sincronização.

## Decisão

1. **Estado consolidado**: `user_question_state` com PK `(user_id, question_id)` guarda `is_correct`, `is_bookmarked`, `attempt_count` e `last_selected_option`. Todo submit (online, simulado ou offline) faz upsert. Bookmark é intenção explícita: `PUT /questions/:id/bookmark` atribui o valor exato (marcar ou desmarcar), funciona sem tentativa prévia e não é alterado por erro em simulado. No submit com `isBookmarked` ausente, o estado anterior é preservado.
2. **Pontuação condicionada à autoridade**: XP, streak e conquistas só são concedidos quando `canScoreQuestion()` é verdadeiro. Questão em revisão ou com resposta inferida não aprovada registra a tentativa, devolve `scored: false` e `xpEarned: 0`.
3. **Pacote offline filtrado**: a API expõe no máximo 100 itens (padrão da rota; `pgFetchOfflinePack` aceita até 500 por parâmetro), apenas `status='approved'` e pontuáveis. Questões em curadoria não vazam para o dispositivo.
4. **Sincronização incremental**: cada tentativa enviada com sucesso é removida individualmente do IndexedDB (`removePendingAttempt`); tentativas cuja questão não foi encontrada permanecem na fila. `profileId` e `isBookmarked` são preservados do enfileiramento até o submit.
5. **Simulado**: usa apenas ids aprovados, limita a 200 questões e atualiza o mesmo estado consolidado, sem carregar o acervo em memória.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Derivar estado de `question_attempts` a cada leitura | Custo linear e duplicidade de regras entre feed, simulado e offline. |
| Limpar toda a fila após sincronizar | Perda silenciosa de tentativas de questões fora do cache. |
| Pontuar tentativa em revisão | Incentivar resposta não verificada e distorcer o ranking. |
| Enviar todo o banco ao cliente offline | Bandeira larga, vazamento de itens não publicados e storage imprevisível. |

## Consequências

- Uma questão rejeitada continua com attempts históricos, mas deixa de pontuar e de aparecer no feed padrão.
- O contador `attempt_count` é consolidado por par e pode divergir do número de linhas em `question_attempts` quando o mesmo item é respondido em simulado e no banco — isso é esperado.
- Clientes antigos que não enviam `scored` continuam funcionando: o campo é opcional no contrato.

## Verificação de aceite

- Teste PGlite: upsert mantém uma única linha por par, preserva bookmark e incrementa `attempt_count`.
- Teste de migração: `user_question_state` é preenchido a partir de `question_attempts` existentes (última resposta, `bool_or` de bookmark e contagem).
- Teste de repositório: `pgSubmitAttempt` em questão `in_review` devolve `scored=false`, `xpEarned=0` e não altera XP.
- Com offline ativo, responder e sincronizar preserva perfil e bookmark; falha isolada não apaga as demais da fila e o contador é recalculado no `finally`.
- `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --check` verdes.
