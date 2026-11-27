# Busca e indexação de questões

## Como funciona

A busca usa **Full Text Search nativo do Postgres**, sem serviço externo:

```sql
-- Coluna gerada e índice: ver drizzle/0003_question_scale.sql
ALTER TABLE questions ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (...) STORED;
CREATE INDEX questions_search_idx ON questions USING gin (search_vector);
```

A coluna é gerada com `to_tsvector('portuguese', translate(...))`. O `translate()` remove acentos de forma determinística porque PGlite (usado nos testes) não disponibiliza `unaccent` nem `pg_trgm`.

A consulta aplica a mesma normalização no termo do usuário:

```sql
search_vector @@ websearch_to_tsquery(
  'portuguese',
  translate($1, 'áàâãéèêíìîóòôõúùûçÁÀÂÃÉÈÊÍÌÎÓÒÔÕÚÙÛÇ',
                'aaaaeeeiiioooouuucAAAAEEEIIIOOOOUUUC'))
```

`normalizeSearchText()` em `src/server/questions/curation.ts` é a contraparte em TypeScript.

## Campos indexados no texto

`code`, `subject`, `topic`, `organ`, `statement`, `commentary`.

Filtros estruturados (não fazem parte do `search_vector`): `status`, `reviewStatus`, `board`, `career`, `subject`, `difficulty`, `origin`, `sourceKind`. `topic` entra apenas no texto pesquisável. `year` é exibido no cartão, mas não é filtro nem termo do `search_vector` (participa apenas do índice composto de filtros).

> **Nota**: `subject` aparece nos dois lugares — como filtro exato e como texto pesquisável. Use `subject=` para igualdade e `search=` para termos. `topic` é apenas texto pesquisável, não filtro exato.

## Ordenação e cursor

Ordem canônica: `created_at DESC, id DESC`. O cursor é base64url de:

```json
{ "createdAt": "2026-11-27 12:00:00.123456+00", "id": "11111111-1111-4111-8111-111111111111" }
```

O timestamp é o **texto exato** de `created_at::text`, com os microsegundos do Postgres. Nunca use `Date.toISOString()` (ms) — ele truncaria a fração e saltaria linhas do mesmo lote. Exemplo de cursor: `eyJjcmVhdGVkQXQiOiIyMDI2LTExLTI3IDEyOjAwOjAwLjEyMzQ1NiswMCIsImlkIjoiMTExMTExMTEtMTExMS00MTExLTgxMTEtMTExMTExMTExMTExIn0`.

A condição SQL é `(created_at, id) < ($cursorCreatedAt::timestamptz, $cursorId)`. Cursor inválido (JSON, formato de data ou UUID inválidos) gera `Cursor inválido.` e HTTP 400.

## Uso

```http
GET /api/v1/questions?search=direitos%20fundamentais&limit=20&includeTotal=0
GET /api/v1/questions?board=FGV&subject=Direito%20Constitucional&cursor=eyJj...&limit=20
```

- `limit`: 1..100 (padrão 40).
- `includeTotal=0`: desliga `COUNT(*)`; use em feed infinito.
- `total` e `limit` permanecem no contrato para compatibilidade.
- `reviewStatus` filtra estado editorial; `status` filtra estado da resposta do aluno.

## Visibilidade

`viewerRole` é passado pelo servidor a partir da sessão:
- `admin`/`editor` podem ver itens em curadoria;
- `user` vê apenas `approved`.

Nunca confie em `viewerRole` enviado pelo cliente — a rota sempre deriva da sessão.

## Benchmark

```bash
# Banco de desenvolvimento (NUNCA produção)
DATABASE_URL=postgres://... ALLOW_BENCHMARK=1 npm run bench:questions
```

Padrão: 100.000 questões (`BENCH_QUESTIONS`), limpeza automática (`BENCH_CLEANUP=0` preserva). O script imprime `EXPLAIN (ANALYZE, BUFFERS)` para:

1. feed filtrado com cursor;
2. busca FTS;
3. contagem com filtros.

Esperado: uso de `questions_filter_idx`/`questions_feed_idx` e `questions_search_idx`, sem `Seq Scan` nas três consultas. Se o planner escolher seq scan, rode `ANALYZE questions` e confira estatísticas.

## Manutenção

- Após mudar o texto indexado, atualize **todos os três**: migração (`translate`), `normalizeSearchText()` e testes.
- `VACUUM ANALYZE questions` após cargas grandes.
- Se o acervo ultrapassar alguns milhões de registros ou exigir sinônimos/fuzziness, reavalie em novo ADR (alternativas: `pg_trgm` em Postgres, dicionários de sinônimos, ou motor dedicado).
