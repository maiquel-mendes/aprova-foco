# Runbook — escala e curadoria de questões

## Sintomas e ações

| Sintoma | Diagnóstico | Ação |
|---|---|---|
| Feed lento em páginas profundas | Cursor ausente ou `includeTotal=1` | Usar `nextCursor` e `includeTotal=0` |
| Busca não encontra termo acentuado | Termo ou índice divergente | Conferir `search_vector` e `normalizeSearchText()`; `REINDEX INDEX questions_search_idx` |
| Questão nova não aparece no simulado | Está `in_review` | Aprovar resposta/questão na fila de curadoria |
| Resposta da IA não pontua | `answer_approved_by` nulo | Aprovar resposta na fila de curadoria |
| Reenvio de PDF inseriu 0 questões | Idempotência | Conferir `question_batches` pelo `idempotency_key`; é o comportamento esperado |
| "Revisão independente exigida" ao aprovar | Servidor desatualizado anterior à ADR-0011 | Atualizar o código e reiniciar o servidor (`tsx server.ts` não recarrega módulos no HMR); administradores e editores podem revisar os próprios itens |
| Fila mostra só o enunciado, sem alternativas | Servidor desatualizado ou `options_json` vazio | Reiniciar o servidor após atualizar o código; conferir `jsonb_array_length(options_json)` — a fila exibe as alternativas e marca resposta/sugestão |
| "Cursor inválido." | Cursor corrompido/expirado | Reiniciar a listagem sem `cursor` |
| `GET /questions` ou `/review-queue` com `column "origin" does not exist` | Banco local parado na migração `0002` | Rodar `npx drizzle-kit migrate`; `npm test` já inclui guarda de deriva |

## Consultas úteis

```sql
-- tamanho e distribuição editorial
SELECT status, answer_origin, count(*) FROM questions GROUP BY 1, 2 ORDER BY 3 DESC;

-- itens aguardando curadoria
SELECT q.code, q.status, q.warnings, q.created_at
FROM questions q
WHERE q.status IN ('draft', 'needs_key', 'in_review')
ORDER BY q.created_at DESC LIMIT 50;

-- divergências de gabarito
SELECT code, correct_option, ai_suggestion
FROM questions
WHERE warnings ? 'AI_DIVERGENCE' AND status <> 'archived';

-- saúde dos índices
SELECT indexrelname, idx_scan FROM pg_stat_user_indexes
WHERE relname = 'questions' ORDER BY idx_scan DESC;

-- plano do feed (parâmetros devem ser os reais da requisição)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM questions
WHERE status = 'approved' AND board = 'FGV'
ORDER BY created_at DESC, id DESC LIMIT 20;
```

## Procedimentos

### Antes de commitar ou mergear

- `npm test` inclui testes E2E HTTP (`tests/server/question-pages-e2e.test.ts`) que exercitam `GET /questions`, paginação por cursor, FTS e a fila editorial de ponta a ponta, com PGlite e todas as migrações aplicadas.
- `tests/server/db-schema-drift.test.ts` é somente leitura: se `E2E_DATABASE_URL` ou `DATABASE_URL` estiver configurado no ambiente ou no `.env`, ele exige as colunas, tabelas e índices da migração `0003` e falha com instrução de migrate. Nunca imprime a URL.

### Após carga grande

```sql
ANALYZE questions;
VACUUM (ANALYZE) questions;
```

Rode `npm run bench:questions` em development e arbore os planos antes de considerar mudança de índice.

### Adicionar coluna ao texto pesquisável

1. Alterar `search_vector` em `drizzle/0003_question_scale.sql` (ou nova migração que `DROP`/recrie a coluna gerada).
2. Atualizar `normalizeSearchText()` em `src/server/questions/curation.ts`.
3. Atualizar testes de FTS em `tests/server/question-scale-schema.test.ts`.
4. `npx drizzle-kit generate`, revisar SQL, aplicar, `npm test`, `REINDEX INDEX questions_search_idx` em produção.

### Banco que já aplicou a 0003 antes da correção do mapa de acentos

A correção do `translate()` entrou na própria migração 0003, que ainda não tinha sido releaseada. Se você a aplicou em development antes dessa correção, recrie a coluna gerada copiando o `ALTER TABLE`/`CREATE INDEX` da migração atual (com `DROP INDEX IF EXISTS questions_search_idx` e `DROP COLUMN IF EXISTS search_vector` antes). Em produção, a 0003 chega com o mapa correto — não é necessária migração 0004 nem `REINDEX`.

### Revisão independente de código (antes do merge)

Antes de merge na `main`, o diff `main..HEAD` deve ser revisado por agente que não escreveu o código, cobrindo 100% das alterações, com parecer `APROVADO`. Após correções, uma nova revisão integral é obrigatória. Gates: `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --check`.

Mudanças em módulos de servidor (`src/server/**`, `server.ts`) exigem **reiniciar o servidor de desenvolvimento**: o HMR do Vite atualiza apenas o cliente. Sem o reinício, a API continua executando o código antigo — por exemplo, sem `optionsJson` na fila ou com a regra de revisão independente antiga.

## Segurança

- Nunca executar benchmark contra produção (`ALLOW_BENCHMARK=1` é opt-in explícito) e nunca colar `DATABASE_URL` em logs, issues ou documentação.
- O script de benchmark não imprime credenciais e remove a carga sintética por padrão.
- Payloads brutos em `question_raw_items` não devem conter chaves de provedores; revisar antes de exportar.
- Logs dev ficam em `.dev-logs/` (gitignored) e passam por redação de segredos.

## Rollback

A migração 0003 é aditiva. Para reverter em ambiente de desenvolvimento:

```sql
DROP INDEX IF EXISTS questions_search_idx;
ALTER TABLE questions DROP COLUMN IF EXISTS search_vector;
-- demais objetos: revertar via nova migração, nunca editando uma já aplicada
```

Em produção, prefira nova migração de reversão e preserve `question_attempts`/auditoria.
