# Curadoria de questões — operação

## Objetivo

Transformar extração de PDF/portal em acervo confiável sem exigir que o gerador tenha a última palavra sobre a resposta. Toda questão nova passa por revisão humana antes de entrar em simulado, XP ou pacote offline.

## Fluxo

```text
PDF/portal → extração (IA) → lote idempotente → questões in_review
                                      │
                                      ├─ gabarito enviado → prevalece; divergência vira aviso
                                      └─ sem gabarito → resposta inferida + aviso
                                      │
                             fila de curadoria (admin/editor)
                                      │
              ┌───────────────────────┼───────────────────────┐
        aprovar resposta        aprovar questão          rejeitar/arquivar
        (authority da resposta)  (status approved)       (fora do acervo ativo)
                                      │
                    simulado, XP e offline-pack a partir de approved + pontuável
```

## Rótulos visíveis ao aluno

| Situação | Rótulo |
|---|---|
| Prova oficial com gabarito enviado | `Prova oficial · gabarito` |
| Prova oficial sem gabarito, resposta validada por curador | `Prova oficial · resposta validada` |
| PDF de doutrina / fonte de estudo | `Fonte de estudo · Doutrina` |

`aiSuggestion`, `answerConfidence` e `answerApprovedBy` são **internos** e nunca aparecem na UI do aluno.

## Gabarito e divergência

- `hasAnswerKey` no payload do lote indica que veio gabarito (mesmo que nenhum item tenha sido aplicado).
- `applyAnswerKeyToQuestions` preserva a inferência em `aiSuggestion` quando `correctOption` diverge do gabarito.
- `buildQuestionWarnings` emite:
  - `AI_DIVERGENCE` — gabarito divergiu da inferência;
  - `NO_ANSWER_KEY` — sem gabarito, resposta inferida;
  - `LOW_CONFIDENCE` — confiança < 0.7;
  - `DUPLICATE_CANDIDATE` — candidato a duplicata.
- O gabarito **sempre** prevalece; a divergência é aviso para o curador, não substituição automática.

## Independência da revisão

`assertIndependentReviewer()` exige que o revisor seja diferente:

1. de `questions.created_by_user_id`; **e**
2. de `question_batches.created_by`.

A violação retorna erro com a palavra "independente" (HTTP 400 nas rotas). A regra vale para aprovar resposta, aprovar/rejeitar questão e arquivar.

## Fila e ações

Na área **Admin & Coletas → Curadoria**:

| Ação | Rota | Efeito |
|---|---|---|
| Listar fila | `GET /api/v1/questions/review-queue?limit=50` | Itens `draft`, `needs_key`, `in_review` |
| Aprovar resposta | `POST /api/v1/questions/:id/approve-answer` | `answer_approved_by`, `status=approved`, `version+1` |
| Decidir revisão | `POST /api/v1/questions/:id/review` | `approved`, `rejected` ou `in_review` |
| Arquivar | exclusão lógica via `pgArchiveQuestion` | `status=archived`, histórico preservado |
| Duplicatas | `GET /api/v1/questions/duplicates`, `POST /:id/decide` | `merge` ou `keep_both` |
| Auditoria | `GET /api/v1/questions/:id/revisions` | Snapshots por versão |

Todas exigem sessão e papel `admin` ou `editor`. A edição (`PUT`) também exige revisor independente; alterar enunciado, opções ou gabarito invalida a aprovação anterior e devolve o item para `in_review`.

## Idempotência

- `sourceFileHash()` usa nome do arquivo + título + banca + carreira + ano.
- `question_batches.idempotency_key` = `creator:sourceType:fileHash:requestedCount`.
- Reenviar o mesmo lote retorna `insertedCount: 0` e não duplica questões.
- `canonical_key` impede duplicata mesmo entre lotes diferentes.

## Verificação rápida

```bash
npx vitest run tests/server/question-curation.test.ts \
  tests/server/question-scale-schema.test.ts \
  tests/server/curation-routes.test.ts
```

Casos cobertos: normalização/dedupe, rótulos, regras de pontuação, divergência de gabarito, independência do revisor, unicidade em banco, FTS e RBAC das rotas.
