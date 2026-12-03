---
resultado: APROVADO
revisor: review
autor: developer
branch: feat/questions-filter-options
base: e6ea597
veredito_por_arquivo:
  - src/repositories/contracts.ts: APROVADO
  - src/server/repositories/postgres.ts: APROVADO
  - src/server/normalization.ts: APROVADO
  - src/server/repositories/PostgresRepository.ts: APROVADO
  - src/server/routes/v1.ts: APROVADO
  - src/repositories/postgres/PostgresRepository.ts: APROVADO
  - src/components/QuestionBankView.tsx: APROVADO
  - src/components/QuestionFormModal.tsx: APROVADO
  - tests/server/questions-filter-options.test.ts: APROVADO
  - tests/server/normalization.test.ts: APROVADO
  - tests/client/jogos-hub.test.ts: APROVADO
---

# Parecer de Revisão — feat/questions-filter-options

## Resumo

A entrega implementa filtros dinâmicos de questões (bancas, carreiras, disciplinas, tópicos, dificuldades, tipos de origem, origem, tipos de fonte, status, tipos de questão e anos), substituindo arrays hardcoded em `QuestionBankView` e `QuestionFormModal` por valores distintos lidos do banco via novo contrato, rota `/api/v1/questions/filter-options` e adaptador Postgres, consumido pelo cliente via `apiFetch`.

Adiciona ainda normalização de valores de domínio na escrita (util dedicado `src/server/normalization.ts`) para evitar que grafias variantes da mesma entidade apareçam como filtros diferentes. Remove dicionários hardcoded de bancas/carreiras/disciplinas (a extração é dinâmica, dezenas de bancas no Brasil); esses valores vêm do banco via `SELECT DISTINCT`. Mantém apenas dicionários mínimos para `difficulty` e `questionType`, que são valores canônicos fixos do sistema. A disciplina remove prefixos genéricos porque o que diferencia a questão é o nível de dificuldade, não o nome da disciplina.

## Veredito por arquivo

| Arquivo | Veredito | Observação |
|---|---|---|
| src/repositories/contracts.ts | APROVADO | Tipo `FilterOptions` e `listFilterOptions()` no contrato `IQuestionRepository`. |
| src/server/repositories/postgres.ts | APROVADO | `pgListFilterOptions()` com `SELECT DISTINCT` filtrando `status = 'approved'`; normalização aplicada nas escritas. |
| src/server/normalization.ts | APROVADO | Util dedicado de normalização de domínio (board, career, subject, difficulty, questionType). |
| src/server/repositories/PostgresRepository.ts | APROVADO | Expõe `questions.listFilterOptions()` no adaptador servidor. |
| src/server/routes/v1.ts | APROVADO | `GET /api/v1/questions/filter-options` com `requireAuth`. |
| src/repositories/postgres/PostgresRepository.ts | APROVADO | `listFilterOptions()` no adaptador cliente via `apiFetch`. |
| src/components/QuestionBankView.tsx | APROVADO | Arrays hardcoded removidos; carregamento dinâmico com `useEffect`. |
| src/components/QuestionFormModal.tsx | APROVADO | Arrays hardcoded e literais de dificuldade removidos; carregamento dinâmico. |
| tests/server/questions-filter-options.test.ts | APROVADO | Testa rota (sucesso + autenticação obrigatória), sem rede e sem segredos. |
| tests/server/normalization.test.ts | APROVADO | Testa aliases de banca, carreira, disciplina, dificuldade e tipo de questão, determinístico. |
| tests/client/jogos-hub.test.ts | APROVADO | Ajuste de contagem de linhas de `routes/v1.ts` (937 → 946). |

## Requisitos verificados

- [x] Contrato em `contracts.ts` como única fronteira de dados.
- [x] Contrato → rota `/api/v1/*` → adaptador Postgres → consumo via `apiFetch`.
- [x] Rota protegida por `requireAuth`.
- [x] Normalização na escrita (ponto único de verdade), não nos filtros.
- [x] UI em pt-BR, dark mode, responsiva, estados de loading/erro/vazio mantidos.
- [x] Testes sem rede e sem segredos reais.
- [x] `npm run typecheck` passa (strict).
- [x] `npm run check` (biome) limpo nos arquivos alterados.
- [x] `npm test` passa (53 arquivos, 372 testes; 1 falha flaky de PGlite pré-existente, passa isoladamente).
- [x] MANIFESTO com inventário vs `git diff`.
- [x] Revisor independente (`revisor: review`, `autor: developer`).

## Recomendação

APROVADO. Pode seguir para merge `--no-ff` na `main` após autorização explícita do operador para push.
