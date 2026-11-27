# 0008 — Escala de leitura de questões: FTS nativo e paginação por cursor

- Status: **Aceito**
- Data: 2026-11-27
- Relacionados: [0001](./0001-backend-unico-better-auth.md), `../agents/01-arquiteto.md`, `../api/questions.md`, `../search-and-indexing.md`

## Contexto

O banco precisava crescer até centenas de milhares de questões sem degradar a listagem. O caminho anterior (`pgQueryQuestions`) carregava **todas** as questões e **todos** os attempts do usuário, aplicava `ILIKE '%termo%'` e fatiava em memória. O simulado fazia o mesmo: `select().from(questions)` virava um `Map` com o banco inteiro. Com 100k linhas isso é O(n) por requisição, sem índice utilizável e com transferência desnecessária de colunas grandes (`statement`, `commentary`, `options_json`).

A suíte roda em PGlite, que não fornece `unaccent` nem `pg_trgm`; o ambiente de produção é Postgres 16 com Drizzle.

## Decisão

1. **Filtros e ordenação no banco**: `status`, `reviewStatus`, `board`, `career`, `subject`, `difficulty`, `origin`, `sourceKind`, `search` e visibilidade por papel viram condições SQL. `topic` e `year` são campos de texto pesquisável via `search`, não filtros exatos. `LIMIT` e `ORDER BY` são executados pelo Postgres.
2. **Busca textual nativa**: coluna gerada `search_vector tsvector` (`to_tsvector('portuguese', translate(...))`) com índice GIN. A remoção de acentos usa `translate()` explícito para funcionar em PGlite; a consulta usa `websearch_to_tsquery('portuguese', ...)` com a mesma normalização.
3. **Paginação por cursor**: `(created_at, id)` codificado em base64url. O timestamp vem de `created_at::text` para preservar microsegundos — `Date.toISOString()` trunca para ms e saltaria linhas de um mesmo lote. `nextCursor` e `hasMore` substituem `offset` no feed infinito. `limit`/`total` são mantidos por compatibilidade; `includeTotal=0` suprime o `COUNT(*)` e devolve `total=0`.
4. **Attempts da página**: a consulta de estado do aluno usa `inArray(questionId, idsDaPagina)` — nunca varre o histórico completo.
5. **Simulado limitado**: `pgSubmitMockExam` busca no máximo 200 ids com `inArray`, exige `status='approved'` e nunca materializa o banco inteiro.
6. **Benchmark reproduzível**: `npm run bench:questions` gera 100k linhas sintéticas em banco de desenvolvimento e imprime `EXPLAIN (ANALYZE, BUFFERS)` para feed, FTS e contagem.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| OpenSearch/Elasticsearch | Novo serviço, custo e operação; o volume atual cabe no GIN do Postgres. |
| `ILIKE '%termo%'` com `pg_trgm` | `pg_trgm` não existe em PGlite e quebraria a suíte; FTS oferece ranking e parsing em português. |
| `OFFSET`/`LIMIT` | Em páginas profundas o custo cresce linearmente e duplica linhas quando novos itens entram. |
| Manter o `Map` do banco no simulado |-transferência e memória proporcionais ao acervo, não ao simulado. |

## Consequências

- A ordenação do feed passa a ser estritamente `(created_at DESC, id DESC)`; o cursor é opaco para o cliente.
- `search` deixou de ser substring exata: agora é busca por termos (`websearch_to_tsquery`). Prefixos dependem da sintaxe do `websearch`.
- `total` continua disponível, mas deve ser evitado em feeds infinitos (`includeTotal=0`).
- A coluna gerada não está declarada no Drizzle; o SQL cru da migração é a fonte da verdade e `SELECT *` a preserva.
- Índices novos aumentam custo de escrita; a ingestão é em lote e fora do caminho crítico de leitura.

## Verificação de aceite

- `npm run bench:questions` com `ALLOW_BENCHMARK=1` mostra índice GIN/composto nos planos e sem `Seq Scan` nas três consultas.
- `GET /api/v1/questions?includeTotal=0` não executa `count(*)`.
- Um cursor inválido retorna 400 com `Cursor inválido.`.
- `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --check` verdes.
