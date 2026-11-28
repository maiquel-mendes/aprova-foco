# API de questões (v1)

Base: `/api/v1`. Todas as rotas exigem sessão; papéis são derivados do banco, nunca do payload.

## `GET /questions`

Lista paginada do acervo.

| Parâmetro | Tipo | Descrição |
|---|---|---|
| `board`, `career`, `subject`, `difficulty` | string | Filtros estruturados (`topic` é pesquisável via `search`) |
| `sourceType` | string | `curated`, `pdf_import`, `portal_scrape`, … |
| `status` | string | Estado da **resposta do aluno** (`unanswered`, `wrong`, `correct`, `bookmarked`); questão resetada volta a `unanswered` |
| `reviewStatus` | string | Estado **editorial** (`draft`, `in_review`, `approved`, `archived`, …) |
| `origin` | string | `official_exam`, `doctrine`, `manual`, `scrape` |
| `sourceKind` | string | `concurso` ou `estudo` |
| `search` | string | Termos FTS em português (aceita acento) |
| `limit` | number | 1..100, padrão 40 |
| `cursor` | string | Cursor opaco de `(created_at, id)` |
| `includeTotal` | `0`\|`1` | `0` desliga `COUNT(*)`, padrão `1` |

Resposta:

```json
{
  "questions": [
    { "id": "uuid", "code": "Q-1", "statement": "...", "sourceLabel": "Prova oficial · gabarito", "isBookmarked": false }
  ],
  "total": 1234,
  "nextCursor": "eyJjcmVhdGVkQXQiOiIyMDI2LTExLTI3IDEyOjAwOjAwLjEyMzQ1NiswMCIsImlkIjoiMTExMTExMTEtMTExMS00MTExLTgxMTEtMTExMTExMTExMTExIn0",
  "hasMore": true
}
```

Erros: `400 Cursor inválido.`, `401` sem sessão.

> `total` volta `0` quando `includeTotal=0` (o `COUNT(*)` não é executado). Não use `total` para paginar em feed infinito; use `nextCursor`/`hasMore`.

## `GET /questions/:id`

Detalhe de uma questão visível ao papel do solicitante. Usuários comuns só veem itens `approved`; `admin`/`editor` também veem itens em curadoria. Fora isso, resposta `404`.

## `PUT /questions/:id/bookmark`

Marca ou desmarca favorito explicitamente. Corpo: `{ isBookmarked: boolean }`. O valor é atribuído exatamente (desmarcar apaga o estado), independente de haver tentativa. Um erro em simulado **não** cria favorito. Alunos só podem favoritar itens `approved`; `admin`/`editor` também podem operar em itens em curadoria.

## `POST /questions/:id/attempt`

Registra tentativa em questão `approved`; para alunos, um UUID de item em curadoria retorna `400` sem devolver gabarito ou comentário. Corpo: `{ question, selectedOption, timeSpentSec, profileId?, isBookmarked? }`. Quando `isBookmarked` é enviado, ele reflete a intenção atual do aluno (marcar **ou** desmarcar); quando omitido, o bookmark já consolidado é preservado no estado e no log de tentativas.

Resposta inclui `isCorrect`, `correctOption`, `commentary`, `xpEarned`, `scored` e `user`. Quando `scored=false` (questão em revisão, resposta inferida não aprovada ou XP já creditado para a questão), `xpEarned` é `0` e XP/streak não mudam. XP é creditado no máximo uma vez por questão, mesmo em reenvios sem reset (ADR-0012).

## `POST /questions/:id/reset-answer`

Apaga a resposta visível do aluno para refazer a questão como treino. Resposta: `{ "ok": true }`. O histórico de tentativas, o XP já creditado e o bookmark são preservados; o estado consolidado passa a `is_reset=true`, a questão volta a `status=unanswered` e `userAttempt` vira `null`. Toda resposta posterior a uma tentativa anterior ou a um reset vira `is_practice=true` e `scored=false`, mesmo se a resposta anterior não tiver pontuado. Idempotente: repetir o reset não altera o histórico. Alunos só podem resetar itens `approved`; `admin`/`editor` também podem operar em itens em curadoria.

## `GET /questions/offline-pack`

Pacote com no máximo 100 questões `approved` e pontuáveis. Usado pelo IndexedDB; itens em curadoria nunca aparecem.

## Rotas de curadoria (`admin`/`editor`)

| Método | Rota | Corpo / efeito |
|---|---|---|
| `GET` | `/questions/review-queue?limit=50` | Itens aguardando decisão |
| `POST` | `/questions/:id/approve-answer` | `{ note? }` → autoriza resposta inferida e publica |
| `POST` | `/questions/:id/review` | `{ decision: "approved"\|"rejected"\|"in_review", note? }` |
| `GET` | `/questions/:id/revisions` | Histórico versionado |
| `GET` | `/questions/duplicates?limit=50` | Candidatos pendentes |
| `POST` | `/questions/duplicates/:id/decide` | `{ decision: "merge"\|"keep_both" }` |
| `PUT` / `DELETE` | `/questions/:id` | Edição / arquivamento lógico (auditoria registrada) |

A identidade do revisor vem da sessão: qualquer `admin`/`editor` pode aprovar, rejeitar, editar, arquivar ou decidir duplicatas de qualquer item, inclusive o próprio (ADR-0011). Auditoria e lock otimista por `version` permanecem obrigatórios; o corpo da requisição nunca define o revisor.

## Convenções

- Nunca confiar em `viewerRole`, `uid` ou papel vindos do corpo: o servidor usa a sessão.
- Erros de validação retornam `{ "error": "mensagem em pt-BR" }`.
- Nenhuma rota devolve chaves de provedores, ciphertext, bearer tokens ou cookies.
