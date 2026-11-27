# 0011 — Curadoria da própria autoria

- Status: **Aceito**
- Data: 2026-11-27
- Relacionados: [0009](./0009-curadoria-resposta-ia.md) (substitui apenas o item 3), `../question-curation.md`, `../data-model.md`

## Contexto

A regra de revisor independente impedia que o autor do item ou do lote aprovasse, rejeitasse, editasse, arquivasse ou decidisse duplicatas envolvendo o próprio material. Na operação real do produto isso bloqueia a fila: o mesmo administrador envia o PDF, revisa a extração e é a única conta com papel editorial. A auditoria já registra quem decidiu, e o lock otimista por `version` preserva a consistência das decisões concorrentes.

## Decisão

1. Administradores e editores podem aprovar resposta, aprovar/rejeitar questão, arquivar, editar e decidir duplicatas de **qualquer** item, inclusive os que criaram ou importaram.
2. `assertIndependentReviewer` é removido; `assertCanReview` passa a ser apenas a leitura do estado atual (`loadQuestionForReview`). A autoridade continua sendo a sessão autenticada, nunca um `reviewerId` enviado pelo cliente.
3. `created_by_user_id` e `question_batches.created_by` permanecem como procedência, sem efeito de permissão.
4. Toda decisão continua gravando `question_reviews` e `question_revisions` na mesma transação, com `version+1`; alterar enunciado, opções ou gabarito continua invalidando aprovação anterior.
5. Os demais itens da [ADR-0009](./0009-curadoria-resposta-ia.md) — gabarito prevalecente, aprovação humana da resposta inferida, rótulos ao aluno, dedupe e fila — permanecem em vigor.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Manter a regra e promover outra conta a editor | Dependência de uma segunda pessoa para destravar lote próprio; não escala no uso atual. |
| Flexibilizar apenas aprovar/rejeitar | Edição, arquivamento e duplicatas continuariam bloqueados para o próprio autor, gerando o mesmo impasse. |
| Confiar no `reviewerId` do corpo da requisição | Permitiria personificar outro curador; a identidade deriva da sessão. |

## Consequências

- A fila de curadoria pode ser esvaziada por qualquer administrador/editor, inclusive o importador do lote.
- A trilha de auditoria passa a ser o mecanismo de responsabilização; ela já identifica o revisor em cada decisão.
- A UI da fila não desabilita mais botões por autoria e não mostra aviso de independência.
- Mudanças no servidor exigem reinício do processo de desenvolvimento para entrarem em vigor.

## Verificação de aceite

- Testes HTTP: autor aprova própria resposta, arquiva via `DELETE`, edita via `PUT` e revisa item de lote próprio — todos com 200 e auditoria.
- Nenhuma rota passa a aceitar identificador de revisor no corpo da requisição.
- `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --check` verdes.
