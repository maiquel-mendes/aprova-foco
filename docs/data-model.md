# Modelo de dados de questões

Este documento descreve o estado alvo após a migração `drizzle/0004_practice_retake.sql`. A fonte da verdade para colunas e índices é `src/server/db/schema.ts` + o SQL da migração; este texto é o guia de manutenção.

## Visão geral

| Tabela | Papel | Chave |
|---|---|---|
| `questions` | Acervo e estado editorial de cada questão | `id uuid` |
| `question_sources` | Arquivo/portal de origem (hash + metadados) | `id`, único `(source_type, file_hash)` |
| `question_batches` | Lote idempotente de importação | `id`, único `idempotency_key` |
| `question_raw_items` | Payload bruto preservado para auditoria/reprocessamento | `id`, único `(batch_id, fingerprint)` |
| `question_reviews` | Decisões humanas (aprovar/rejeitar/arquivar) | `id` |
| `question_revisions` | Snapshot versionado por edição | `id`, `(question_id, version)` |
| `question_duplicates` | Candidatos a duplicata e decisão humana | `id`, único `(question_id, candidate_id)` |
| `user_question_state` | Estado consolidado do aluno por questão; `is_reset` marca treino pendente | `(user_id, question_id)` |
| `question_attempts` | Log append-only de tentativas; `xp_earned`, `is_practice` e `is_current` controlam XP e resposta visível | `id` |

## `questions` — colunas editoriais

| Coluna | Valores | Significado |
|---|---|---|
| `origin` | `official_exam`, `doctrine`, `manual`, `scrape` | Tipo da fonte. `doctrine` = fonte de estudo. |
| `source_kind` | `concurso`, `estudo` | Define o rótulo visível ao aluno. |
| `status` | `draft`, `needs_key`, `in_review`, `approved`, `rejected`, `archived` | Estado editorial. Padrão `approved` para linhas legadas. |
| `answer_origin` | `answer_key`, `ai_inferred`, `null` | Autoridade da resposta. `null` = legado pontuável. |
| `answer_confidence` | `0..1` | Confiança interna da inferência; nunca exibida ao aluno. |
| `answer_approved_by` / `answer_approved_at` | uuid / timestamp | Curador que validou a resposta inferida. |
| `ai_suggestion` | letra | Resposta inferida quando divergiu do gabarito. |
| `warnings` | `text[]` em jsonb | `AI_DIVERGENCE`, `NO_ANSWER_KEY`, `LOW_CONFIDENCE`, `DUPLICATE_CANDIDATE`. |
| `canonical_key` | sha256 | Dedupe: enunciado normalizado + opções ordenadas. Índice único parcial. |
| `version` | inteiro | Incrementado a cada edição/decisão. |
| `batch_id` / `pdf_import_id` / `created_by_user_id` | uuid | Rastreabilidade de origem e autoria. |

### `search_vector`

Coluna gerada `STORED` (não declarada no Drizzle):

```sql
to_tsvector('portuguese', translate(
  coalesce(code,'') || ' ' || coalesce(subject,'') || ' ' || coalesce(topic,'') || ' ' ||
  coalesce(organ,'') || ' ' || coalesce(statement,'') || ' ' || coalesce(commentary,''),
  'áàâãéèêíìîóòôõúùûçÁÀÂÃÉÈÊÍÌÎÓÒÔÕÚÙÛÇ',
  'aaaaeeeiiioooouuucAAAAEEEIIIOOOOUUUC'))
```

Índice GIN `questions_search_idx`. Edição direta da coluna é impossível por ser gerada; altere os campos de origem.

## Regras de pontuação

`canScoreQuestion(q)` em `src/server/questions/curation.ts`:

```text
status === 'approved'
E ( answer_origin é null         // legado
    OU answer_origin = answer_key
    OU (answer_origin = ai_inferred E answer_approved_by não nulo) )
```

Qualquer outra combinação registra tentativa, mas não concede XP, streak ou conquista. O mesmo critério filtra `mock_exams` e `offline-pack`.

## Índices que sustentam a leitura

- `questions_feed_idx` — `(status, created_at DESC, id DESC)`
- `questions_filter_idx` — `(status, board, career, subject, year, created_at DESC, id DESC)`
- `questions_search_idx` — GIN em `search_vector`
- `questions_canonical_key_idx` — único parcial
- `user_question_state_bookmark_idx` / `_correct_idx`
- `attempts_user_question_idx` / `attempts_current_idx` — histórico por questão e tentativa corrente (ADR-0012)
- `question_batches_idempotency_idx`, `question_raw_items_fingerprint_idx`

## Mutação e auditoria

- Nunca `DELETE` de `questions`: use `archived` (`pgDeleteQuestion`, `pgArchiveQuestion`).
- Toda decisão editorial escreve em `question_reviews` **e** `question_revisions`, na mesma transação e com lock otimista por `version`; versão desatualizada aborta a decisão sem auditoria órfã.
- `pgUpdateQuestion(..., editorId)` usa lock otimista por `version` e grava snapshot. Se enunciado, opções ou gabarito mudarem, a aprovação anterior é invalidada (`answer_approved_by=null`, `status='in_review'`) e registrada como `answer_invalidated`.
- `admin`/`editor` podem revisar itens de qualquer autor, inclusive os próprios (ADR-0011). Decisões e edições são atômicas: UPDATE com lock por `version`, auditoria e snapshot na mesma transação. `created_by_user_id` e `question_batches.created_by` continuam apenas como procedência.
- `answerConfidence`, `answerApprovedBy`, `answerApprovedAt` e `aiSuggestion` são internos: `mapQuestion` só os inclui em respostas para `admin`/`editor`.
- A migração 0003 faz backfill de `user_question_state` a partir de `question_attempts` (última resposta, `bool_or` de bookmark e contagem). Daí em diante, bookmark é controlado por `PUT /questions/:id/bookmark` (atribuição exata) e preservado nos submits que omitem o campo; responder errado não marca favorito.
- A migração 0004 adiciona `xp_earned`, `is_practice` e `is_current` às tentativas e `is_reset` ao estado consolidado; o backfill marca tentativas antigas pontuáveis como já creditadas. XP é creditado no máximo uma vez por questão e `POST /questions/:id/reset-answer` faz reset lógico sem apagar histórico (ADR-0012).

## Migrações

```bash
npx drizzle-kit generate --name <nome>
cat drizzle/<nova>.sql        # revisar sempre
npx drizzle-kit migrate
npm test                      # PGlite aplica todas as migrações em memória
```

A migração 0003 foi complementada manualmente com `search_vector` e o índice GIN porque o Drizzle não gera colunas geradas com `translate()` desta forma; mantenha esse trecho ao gerar snapshots posteriores.
