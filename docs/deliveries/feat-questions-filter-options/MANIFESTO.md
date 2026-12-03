---
agente: developer
session_id: "ses_dc42d9d6affemyga1IUOjby9Bb"
branch: feat/questions-filter-options
base: e6ea597
arquivos_alterados:
  - src/components/QuestionBankView.tsx
  - src/components/QuestionFormModal.tsx
  - src/repositories/contracts.ts
  - src/repositories/postgres/PostgresRepository.ts
  - src/server/normalization.ts
  - src/server/repositories/PostgresRepository.ts
  - src/server/repositories/postgres.ts
  - src/server/routes/v1.ts
  - tests/client/jogos-hub.test.ts
  - tests/server/normalization.test.ts
  - tests/server/questions-filter-options.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npx biome check src/server/normalization.ts tests/server/normalization.test.ts src/server/repositories/postgres.ts src/server/repositories/PostgresRepository.ts src/server/routes/v1.ts src/components/QuestionBankView.tsx src/components/QuestionFormModal.tsx src/repositories/contracts.ts src/repositories/postgres/PostgresRepository.ts tests/server/questions-filter-options.test.ts tests/server/normalization.test.ts
  - npx vitest run tests/server/questions-filter-options.test.ts tests/server/normalization.test.ts
backend_afetado: src/server/repositories, src/server/routes, src/repositories, src/server/normalization.ts
delegado_para_revisao: review
---

# Manifesto — feat/questions-filter-options

## Objetivo

Substituir os arrays hardcoded de filtros de questões (bancas, carreiras, disciplinas, dificuldades, tipos de questão, etc.) por valores distintos lidos dinamicamente do banco, seguindo o padrão contrato → rota `/api/v1/*` → adaptador Postgres → consumo via `apiFetch`, e normalizar na **escrita** os valores de domínio para que grafias variantes da mesma entidade (ex.: CEBRASPE / cebraspe / Cespe; "noções de direito constitucional" / "direito constitucional") caiam no mesmo filtro e na curadoria.

## Mudanças

### Filtros dinâmicos

**Contrato** (`src/repositories/contracts.ts`)
- Novo tipo `FilterOptions` com `boards`, `careers`, `subjects`, `topics`, `difficulties`, `sourceTypes`, `origins`, `sourceKinds`, `statuses`, `questionTypes` e `years`.
- Método `listFilterOptions(): Promise<FilterOptions>` na interface `IQuestionRepository`.

**Servidor** (`src/server/repositories/postgres.ts`)
- `pgListFilterOptions()` executa `SELECT DISTINCT` (via `groupBy` + `orderBy`) nas colunas de `questionsTable`, filtrando `status = 'approved'`.

**Adaptador servidor** (`src/server/repositories/PostgresRepository.ts`)
- Expõe `questions.listFilterOptions()` delegando para `pgListFilterOptions()`.

**Rota** (`src/server/routes/v1.ts`)
- `GET /api/v1/questions/filter-options` com `requireAuth`, retornando `FilterOptions`.

**Adaptador cliente** (`src/repositories/postgres/PostgresRepository.ts`)
- `PostgresQuestionRepository.listFilterOptions()` chama `apiFetch('/api/v1/questions/filter-options')`.

**UI** (`QuestionBankView.tsx`, `QuestionFormModal.tsx`)
- Arrays `BOARDS`, `CAREERS`, `SUBJECTS`, `DIFFICULTIES` hardcoded removidos; carregamento dinâmico com `useEffect` e renders a partir de `filterOptions`.

### Normalização de domínio (escrita)

**Util dedicado** (`src/server/normalization.ts`, novo)
- `normalizeBoard`, `normalizeCareer`, `normalizeSubject`, `normalizeDifficulty`, `normalizeQuestionType` e `normalizeQuestionFields`.
- Trim + colapso de espaços, title case para exibição consistente.
- **Sem dicionários hardcoded de bancas/carreiras/disciplinas:** a extração e criação de questões é muito dinâmica (dezenas de bancas no Brasil), então esses valores vêm do banco via `SELECT DISTINCT`, não de constantes no código.
- Disciplina semântica: remove prefixos genéricos (`noções de`, `introdução à`, `fundamentos de`, `princípios de`, `elementos de`) porque o que diferencia a questão é o nível de dificuldade, não o nome da disciplina.
- `normalizeDifficulty` e `normalizeQuestionType` mantêm dicionários mínimos porque são valores canônicos fixos do sistema (Fácil/Média/Difícil e multiple_choice/true_false), não dados externos que crescem.
- `normalizeQuestionFields` retorna objeto pronto para `insert`/`update` em `questionsTable`.

**Aplicada nas escritas** (`src/server/repositories/postgres.ts`)
- `pgCreateManualQuestion`, rota de edição de questão e `pgSaveScrapedQuestions` passam `board`, `career`, `subject`, `topic`, `organ`, `difficulty` e `questionType` pela normalização antes de gravar.

### Testes
- `tests/server/questions-filter-options.test.ts`: rota `GET /api/v1/questions/filter-options` (sucesso + autenticação obrigatória), sem rede e sem segredos.
- `tests/server/normalization.test.ts`: cobre normalização de banca, carreira, disciplina (prefixos), dificuldade e tipo de questão, determinístico, sem rede.
- `tests/client/jogos-hub.test.ts`: ajuste de contagem de linhas de `routes/v1.ts` (937 → 946).

## Por que normalizar na escrita, não nos filtros

Os filtros fazem `SELECT DISTINCT` sobre valores já gravados. Normalizar apenas na leitura deixaria o banco sujo e contaminaria analytics, curadoria, detecção de duplicatas (`canonicalQuestionKey`) e exports. A normalização na escrita garante um ponto único de verdade e beneficia todos os consumidores.

## Limitações declaradas

- A normalização na escrita só limpa questões **novas**. Dados existentes no banco continuam com grafias antigas; uma migração one-time separada seria necessária para limpar o histórico.
- Sem persistência de preferências de filtro do usuário; os valores vêm do banco a cada abertura.
- Se a rota de filtros falhar, os selects ficam vazios até o próximo carregamento.
