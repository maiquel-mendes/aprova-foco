---
agente: developer
branch: feat/gamificacao-medalhas-fase1
base: feat/curadoria-dedup-scraping-otimizado
arquivos_alterados:
  - docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md
  - docs/adr/README.md
  - drizzle/0006_gamification_medals.sql
  - drizzle/meta/0006_snapshot.json
  - drizzle/meta/_journal.json
  - specs/gamificacao-medalhas-fase1.md
  - src/App.tsx
  - src/components/CommunityView.tsx
  - src/components/DashboardView.tsx
  - src/components/MedalBadge.tsx
  - src/components/MedalGrid.tsx
  - src/components/ProfileView.tsx
  - src/lib/achievement-filters.ts
  - src/repositories/contracts.ts
  - src/repositories/index.ts
  - src/repositories/postgres/PostgresRepository.ts
  - src/server/db/schema.ts
  - src/server/gamification/evaluator.ts
  - src/server/gamification/service.ts
  - src/server/repositories/PostgresRepository.ts
  - src/server/repositories/postgres.ts
  - src/server/routes/v1.ts
  - src/shared/gamification/catalog.ts
  - src/types.ts
  - tests/client/achievement-filters.test.ts
  - tests/server/gamification-evaluator.test.ts
  - tests/server/gamification-migration.test.ts
  - tests/server/gamification-pin.test.ts
  - tests/server/gamification-routes.test.ts
  - tests/shared/achievement-catalog.test.ts
verificacoes_executadas:
  - npm run check
  - npm run typecheck
  - npm test
  - npm run build
  - git diff --check feat/curadoria-dedup-scraping-otimizado..HEAD
  - node scripts/agentic-gate.mjs branch
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
  - npm run agent:check (executado; depende apenas do REVIEW.md do QA)
backend_afetado: sim
delegado_para_revisao: qa
---

# Manifesto — feat/gamificacao-medalhas-fase1

**Branch:** `feat/gamificacao-medalhas-fase1` (criada de `3836f50` na branch `feat/curadoria-dedup-scraping-otimizado`; `main` permanece em `a535f0b`)
**Base:** `feat/curadoria-dedup-scraping-otimizado` (`3836f50`)
**Data:** 2026-11-29
**Autor:** agente developer (OpenCode)
**Fontes normativas:** `specs/gamificacao-medalhas-fase1.md` (PM), `docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md` (Arquiteto), parecer do CTO no canal.

## Objetivo

Entregar Fase 0 + Fase 1 da gamificação: catálogo tipado de 12 medalhas ilustradas, avaliador idempotente na transação de XP existente, progresso calculado sob demanda, álbum completo com filtros, até 3 medalhas fixadas na comunidade e duas rotas autenticadas — sem alterar a economia de XP, sem Arena de Cartas e sem qualquer publicação no GitHub.

## Escopo executado

### Fase 0 — fundação visual

- `src/shared/gamification/catalog.ts`: 12 medalhas (4 legadas + 8 novas, 3 por categoria), critérios declarativos, glifos 1:1, raridades bronze/prata/ouro/platina, rótulos pt-BR e helpers; estrutura aberta para 24 sem quebrar contrato.
- `MedalBadge.tsx`/`MedalGrid.tsx`: SVG inline por composição (moldura de raridade × glifo × fita de categoria), `currentColor`, dark mode, `role="img"` + `aria-label` com nome/estado/progresso, dark mode e `prefers-reduced-motion` herdado de `src/index.css`. Sem dependência nova.
- `DashboardView`: cards de texto puro substituídos pela grade ilustrada; contador usa `unlocked !== false`.
- `tests/shared/achievement-catalog.test.ts`: chaves únicas, 4 legadas, 3 por categoria, cobertura de raridades/glifos e alvo de progresso positivo.

### Fase 1 — persistência, avaliador, progresso e fixação

- Migração `drizzle/0006_gamification_medals.sql`: apenas `progress integer not null default 0`, `pinned boolean not null default false` e `seen_at timestamptz null` em `achievements`; snapshot `0006_snapshot.json` e entrada no `_journal.json`. Sem `card_game_runs` e sem `0007`.
- `src/server/gamification/evaluator.ts`: `evaluateAchievements(userId, event, executor)` com `onConflictDoNothing` em `(user_id, badge_key)`; critérios de streak, janela de precisão, bloco de 10 difíceis, simulado, PDF, matéria e upvotes recebidos. `getAchievementStats`/`progressForDefinition` calculam progresso sem gravar.
- Integração na transação de XP existente: attempt, simulado, PDF e streak passam pelo avaliador dentro do mesmo `executor`; upvote de fórum premia o **autor do tópico** (P1 resolvido) na transação do incremento. `floor(xp/250)+1` e os valores de XP não mudaram.
- `src/server/gamification/service.ts`: `GET` monta o álbum completo a partir do catálogo, marca `seen_at` na primeira visualização e devolve `isNew`; `PUT` usa `pg_advisory_xact_lock(hashtext(userId))`, aceita 1–3 desbloqueadas e lança `PinLimitError` (409 pt-BR) na 4ª. `userId` exclusivamente da sessão.
- Rotas `GET /api/v1/gamification/achievements` e `PUT /api/v1/gamification/achievements/pinned`, ambas com `requireAuth`; contrato único `IGamificationRepository` em `contracts.ts`, adaptadores cliente (`apiFetch`) e servidor.
- `ProfileView`: álbum das 12 com filtros de categoria, raridade e estado e toggle de fixação com `aria-pressed` e limite em pt-BR. `CommunityView`: no máximo 3 fixadas por autor no cabeçalho do post. `App.tsx` carrega o álbum via `getRepositories()` com fallback do sync legado.

## Decisões registradas

1. **Catálogo é a única fonte de texto.** `title`/`description` gravados são apenas histórico/fallback das 4 chaves legadas; UI e `pinnedAchievements` leem o catálogo. Nenhuma renomeação exige migração de dados.
2. **Base fixada em `3836f50`.** A gamificação não esperou o merge da curadoria; `docs/deliveries/feat-curadoria-dedup-scraping-otimizado/REVIEW.md` (untracked, do QA) não foi tocado.
3. **ADR-0016 relocado, não reescrito.** O rascunho do Arquiteto saiu de `plans/` (ignorado pelo Git) e foi versionado como `docs/adr/0016-...md`, com linha no índice exigida pelo gate.
4. **12 medalhas agora, 24 depois.** A estrutura do catálogo já aceita as medalhas da Arena, mas `card_game_score`, `card_game_runs` e a `0007` ficam de fora.
5. **Progresso sob demanda.** As colunas existem para evitar migração futura, mas nenhum evento grava `progress`; o custo com volume real ainda será medido antes de qualquer persistência.
6. **P1/P2/P3/P4/P5 assumidos conforme a spec:** upvote premia o autor; o `GET` marca `seen_at` automaticamente; `perfect_block` é sequência de acertos em questões com dificuldade `Difícil` (join com `questions`); 1–3 fixadas livres, bloqueadas não podem ser fixadas; ordem do álbum = ordem do catálogo.
7. **Nenhuma env, dependência, endpoint sem auth ou segredo em log/resposta.** SQL parametrizado via Drizzle; allowlist anti-SSRF e gestão de provedores intactos.

## Como reproduzir e validar

### Medalhas e catálogo

1. `npm test -- tests/shared/achievement-catalog.test.ts` — 5 testes: 12 chaves únicas, 4 legadas, 3 por categoria, raridade/glifo válidos e alvo > 0.
2. Abra o dashboard com streak 3: `streak_7` aparece em cinza com barra `3/7` e tooltip do critério; medalhas desbloqueadas mostram data e raridade. Nenhum card lê `ach.title`/`ach.description` (verificado por grep no componente).
3. Abra o perfil: 12 medalhas, filtros por categoria (3 em constância), raridade e estado; clicar em uma desbloqueada fixa/desafixa com `aria-pressed`.

### Progresso, avaliador e fixação

1. `npm test -- tests/server/gamification-evaluator.test.ts` — 4 testes: idempotência, `perfect_block`, streak 30/janela 90%/simulado/PDF e upvote premiando somente o autor.
2. `npm test -- tests/server/gamification-pin.test.ts` — 4 testes: álbum completo com progresso sem escrita, limite 3 com `PinLimitError`, rejeição de bloqueadas e concorrência sob advisory lock.
3. `npm test -- tests/server/gamification-routes.test.ts` — 3 testes: 401 sem sessão, 409 pt-BR na 4ª fixação, `userId` do corpo ignorado e payload inválido com 400.
4. `npm test -- tests/server/gamification-migration.test.ts` — migração 0006 aplicada sobre 0000–0005 em PGlite; linha legada preservada e 3 colunas novas com defaults.
5. `npm test -- tests/client/achievement-filters.test.ts` — filtros puros por categoria, raridade e estado preservando a ordem do catálogo.

## Verificações

- `npm run check` — sem erros; apenas avisos informativos `useLiteralKeys` pré-existentes.
- `npm run typecheck` — sem erros (TS estrito com `exactOptionalPropertyTypes`).
- `npm test` — 33 arquivos, 235 testes aprovados.
- `npm run build` — build de produção concluído.
- `git diff --check feat/curadoria-dedup-scraping-otimizado..HEAD` — sem erros de whitespace.
- `node scripts/agentic-gate.mjs branch|invariants|manifesto` — OK.
- `npm run agent:check` — executado; o gate `review` fica pendente até o `REVIEW.md` do QA, que não é escrito pelo autor.

## Mudanças por arquivo

| Arquivo | Mudança |
|---|---|
| `specs/gamificacao-medalhas-fase1.md` | Spec do PM, primeira entrega (Fase 0 + Fase 1) |
| `docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md` | ADR do Arquiteto relocado de `plans/`, conteúdo inalterado |
| `docs/adr/README.md` | Índice atualizado com ADR-0016 |
| `src/shared/gamification/catalog.ts` | Catálogo tipado das 12 medalhas e helpers |
| `src/components/MedalBadge.tsx` | Medalha SVG composta por raridade/glifo/fita, estados e a11y |
| `src/components/MedalGrid.tsx` | Grade summary/álbum/fixadas com toggle de pin |
| `src/lib/achievement-filters.ts` | Filtros puros do álbum |
| `src/components/DashboardView.tsx` | Grade ilustrada no lugar de texto puro; contador de desbloqueadas |
| `src/components/ProfileView.tsx` | Álbum completo com filtros e fixação |
| `src/components/CommunityView.tsx` | Até 3 medalhas fixadas por autor no post |
| `src/App.tsx` | Carrega o álbum via repositório e propaga atualizações |
| `src/types.ts` | `AchievementBadge` estendido; `authorId`/`pinnedAchievements` no post |
| `src/repositories/contracts.ts` | `AchievementDefinition`, `PinnedAchievementsUpdate`, `IGamificationRepository` |
| `src/repositories/index.ts` | Re-export dos novos tipos do contrato |
| `src/repositories/postgres/PostgresRepository.ts` | Adaptador cliente das duas rotas via `apiFetch` |
| `src/server/repositories/PostgresRepository.ts` | Adaptador servidor ligado ao serviço de gamificação |
| `src/server/gamification/evaluator.ts` | Critérios declarativos, concessão idempotente e progresso sob demanda |
| `src/server/gamification/service.ts` | Álbum, `seen_at`, pin transacional e fixadas por autor |
| `src/server/repositories/postgres.ts` | Avaliador na transação de XP, upvote do autor, fixadas no fórum |
| `src/server/routes/v1.ts` | `GET /gamification/achievements` e `PUT .../pinned` com `requireAuth`/409 |
| `src/server/db/schema.ts` | Colunas `progress`, `pinned`, `seen_at` em `achievements` |
| `drizzle/0006_gamification_medals.sql` | Três `ALTER TABLE` aditivos |
| `drizzle/meta/0006_snapshot.json` | Snapshot gerado pelo Drizzle a partir do schema |
| `drizzle/meta/_journal.json` | Entrada `idx: 6` para a migração 0006 |
| `tests/shared/achievement-catalog.test.ts` | Integridade do catálogo |
| `tests/client/achievement-filters.test.ts` | Filtros por categoria/raridade/estado |
| `tests/server/gamification-evaluator.test.ts` | Concessão idempotente e critérios |
| `tests/server/gamification-migration.test.ts` | Migração aditiva sem perda de histórico |
| `tests/server/gamification-pin.test.ts` | Limite 3, concorrência e progresso sem escrita |
| `tests/server/gamification-routes.test.ts` | Autenticação, 409 pt-BR e origem do `userId` |

## Riscos e acompanhamento

- **Custo do progresso sob demanda:** o `GET` faz agregações por categoria; medir com volume real antes de persisted `progress` por evento.
- **`postgres.ts` grande:** o avaliador ficou em módulo separado, mas os pontos de crédito continuam no repositório; acompanhar acoplamento na Fase 2.
- **Definição de bloco difícil:** adotada como sequência de attempts consecutivos corretos com `questions.difficulty = Difícil`; validar com o produto se o simulado deve reiniciar a sequência.
- **Concorrência de pin:** coberta por advisory lock e teste com duas operações simultâneas; em Postgres real, monitorar espera por lock se o volume crescer.
- **`seen_at` automático:** o primeiro `GET` já marca como visto; se o produto quiser "novo" até clique explícito, a regra muda sem migração.
- **Nenhuma publicação:** branch local, sem push, merge, tag ou alteração no GitHub; curadoria segue pendente de integração e REVIEW desta entrega é do QA.

## Fora do escopo

- Arena de Cartas, power-ups, inventário, `card_game_runs`, migração `0007`, teto 100 XP/dia e 60 XP/partida.
- Offline, placar semanal, ranking global por XP, mudança de `floor(xp/250)+1`, persistência de `progress` por evento e expansão para 24 medalhas.
- `docs/deliveries/feat-curadoria-dedup-scraping-otimizado/REVIEW.md` e `docs/deliveries/feat-gamificacao-medalhas-fase1/REVIEW.md` — este último é de responsabilidade do QA.
