---
agente: developer
branch: feat/question-list-enhancements
base: 3a8ebb9
arquivos_alterados:
  - src/components/QuestionBankView.tsx
  - src/repositories/contracts.ts
  - src/repositories/postgres/PostgresRepository.ts
  - src/server/normalization.ts
  - src/server/repositories/postgres.ts
  - src/server/routes/v1.ts
  - tests/client/jogos-hub.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
backend_afetado: sim
delegado_para_revisao: review
---

# Manifesto — feat/question-list-enhancements

## Objetivo

Implementar cinco melhorias na `QuestionBankView` (banco de questões), alinhadas ao padrão QConcursos:

1. **5 níveis de dificuldade** (Muito Fácil, Fácil, Média, Difícil, Muito Difícil) na escrita normalizada e nos filtros dinâmicos.
2. **Contador de resultados** na lista (total encontradas, respondidas na lista, acertos) com sinalização de "há mais questões" quando há próxima página.
3. **Ordenação** da lista: mais recentes, mais antigas e mais difíceis primeiro.
4. **Paginação configurável**: 5, 10, 15 ou 20 questões por página, com "Carregar mais questões".
5. **ID da questão (`code`) visível** na UI de cada item da lista.

Tudo segue o contrato: `contracts.ts` → rota `/api/v1/questions` → adaptador Postgres → consumo via `apiFetch` (sem `fetch` direto com token).

## Mudanças

### `src/repositories/contracts.ts`

- `QuestionFilters` ganha `orderBy?: string | undefined` e `cursor?: string | undefined` (compatível com `exactOptionalPropertyTypes`).

### `src/server/normalization.ts`

- `DIFICULDADE_ALIASES` expande de 3 para 5 valores canônicos: adiciona `muito facil/muito difícil → Muito Fácil` e `muito dificil/muito difícil → Muito Difícil`. Disciplinas/bancas continuam sem dicionário hardcoded (regra da entrega anterior).

### `src/server/routes/v1.ts`

- Rota `GET /api/v1/questions` passa `orderBy` do query string para os filtros do repositório.

### `src/server/repositories/postgres.ts`

- `pgQueryQuestions` aplica ordenação SQL: `newest` (padrão: `createdAt DESC, id DESC`), `oldest` (`createdAt ASC, id ASC`), `difficulty` (`CASE` dos 5 níveis desc, depois `createdAt DESC`).
- Adicionado `orderBy?: string | undefined` ao tipo local de filtros.
- O `limitCount` continua respeitando teto de 100.

### `src/repositories/postgres/PostgresRepository.ts` (cliente)

- `query()` envia `orderBy` no `URLSearchParams` da chamada `/api/v1/questions`.

### `src/components/QuestionBankView.tsx`

- Estados `orderBy`, `pageSize`, `cursor`, `hasMore`, `isLoadMore`, `loadMorePage`.
- Select de ordenação (mais recentes / mais antigas / mais difíceis) e select de tamanho de página (5, 10, 15, 20).
- Botão "Carregar mais questões" aparece quando `hasMore` e executa o próximo cursor via `fetchQuestions`.
- Contador no cabeçalho mostra total, respondidas nesta lista, acertos e "há mais questões".
- Reset de cursor quando filtros/ordenação/tamanho de página mudam.
- `code` da questão já exibido no cabeçalho de cada item (mantido).

### `tests/client/jogos-hub.test.ts`

- Ajuste da contagem de linhas de `server/routes/v1.ts` (946 → 947) pela linha adicionada de `orderBy`.

## Por que essas escolhas

- Ordenação por `relevance` foi descartada porque não há coluna `search_vector` no schema; apenas `newest`, `oldest` e `difficulty` são suportados.
- A paginação usa cursor opaco (created_at, id) existente, com `limitCount` limitado a 100 pelo servidor e a 20 na UI.
- Dificuldade mantém dicionário mínimo (valores canônicos fixos do sistema), enquanto board/career/subject/topic seguem normalização sem dicionário hardcoded.

## Limitações declaradas

- Não há `relevance` (ordenação semântica) por falta de coluna `search_vector` no schema atual.
- O cursor não persiste entre recargas; a página volta para a primeira ao mudar qualquer filtro.
