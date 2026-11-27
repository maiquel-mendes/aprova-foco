# API de questões (v1)

Base: `/api/v1`. Todas as rotas exigem sessão; papéis são derivados do banco, nunca do payload.

## `GET /questions`

Lista paginada do acervo.

| Parâmetro | Tipo | Descrição |
|---|---|---|
| `board`, `career`, `subject`, `difficulty` | string | Filtros estruturados (`topic` é pesquisável via `search`) |
| `sourceType` | string | `curated`, `pdf_import`, `portal_scrape`, … |
| `status` | string | Estado da **resposta do aluno** (`unanswered`, `wrong`, `correct`, `bookmarked`) |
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
    { "id": "uuid", "code": "Q-1", "statement": "...", "sourceLabel": "Prova oficial · gabarito" }
  ],
  "total": 1234,
  "nextCursor": "eyJjcmVhdGVkQXQiOiIyMDI2LTExLTI3IDEyOjAwOjAwLjEyMzQ1NiswMCIsImlkIjoiMTExMTExMTEtMTExMS00MTExLTgxMTEtMTExMTExMTExMTExIn0",
  "hasMore": true
}
```

Erros: `400 Cursor inválido.`, `401` sem sessão.

> `total` volta `0` quando `includeTotal=0` (o `COUNT(*)` não é executado). Não use `total` para paginar em feed infinito; use `nextCursor`/`hasMore`.

## `GET /questions/:id`

Detalhe de uma questão visível ao papel do solicitante.

## `POST /questions/:id/attempt`

Registra tentativa. Corpo: `{ question, selectedOption, timeSpentSec, profileId?, isBookmarked? }`.

Resposta inclui `isCorrect`, `correctOption`, `commentary`, `xpEarned`, `scored` e `user`. Quando `scored=false` (questão em revisão ou resposta inferida não aprovada), `xpEarned` é `0` e XP/streak não mudam.

## `GET /questions/offline-pack`

Pacote com no máximo 500 questões `approved` e pontuáveis. Usado pelo IndexedDB; itens em curadoria nunca aparecem.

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

Revisor diferente do autor do item **e** do lote é obrigatório; violação retorna 400.

## Convenções

- Nunca confiar em `viewerRole`, `uid` ou papel vindos do corpo: o servidor usa a sessão.
- Erros de validação retornam `{ "error": "mensagem em pt-BR" }`.
- Nenhuma rota devolve chaves de provedores, ciphertext, bearer tokens ou cookies.
