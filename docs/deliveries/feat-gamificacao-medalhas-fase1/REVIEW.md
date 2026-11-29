---
revisor: review
autor: developer
branch: feat/gamificacao-medalhas-fase1
base: feat/curadoria-dedup-scraping-otimizado
resultado: APROVADO
veredito_por_arquivo:
  - docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md: APROVADO
  - docs/adr/README.md: APROVADO
  - drizzle/0006_gamification_medals.sql: APROVADO
  - drizzle/meta/0006_snapshot.json: APROVADO
  - drizzle/meta/_journal.json: APROVADO
  - specs/gamificacao-medalhas-fase1.md: APROVADO
  - src/App.tsx: APROVADO
  - src/components/CommunityView.tsx: APROVADO
  - src/components/DashboardView.tsx: APROVADO
  - src/components/MedalBadge.tsx: APROVADO
  - src/components/MedalGrid.tsx: APROVADO
  - src/components/ProfileView.tsx: APROVADO
  - src/lib/achievement-filters.ts: APROVADO
  - src/repositories/contracts.ts: APROVADO
  - src/repositories/index.ts: APROVADO
  - src/repositories/postgres/PostgresRepository.ts: APROVADO
  - src/server/db/schema.ts: APROVADO
  - src/server/gamification/evaluator.ts: APROVADO
  - src/server/gamification/service.ts: APROVADO
  - src/server/repositories/PostgresRepository.ts: APROVADO
  - src/server/repositories/postgres.ts: APROVADO
  - src/server/routes/v1.ts: APROVADO
  - src/shared/gamification/catalog.ts: APROVADO
  - src/types.ts: APROVADO
  - tests/client/achievement-filters.test.ts: APROVADO
  - tests/server/gamification-evaluator.test.ts: APROVADO
  - tests/server/gamification-migration.test.ts: APROVADO
  - tests/server/gamification-pin.test.ts: APROVADO
  - tests/server/gamification-routes.test.ts: APROVADO
  - tests/shared/achievement-catalog.test.ts: APROVADO
---

# Parecer do revisor — gamificação Fase 0 + Fase 1

- **Manifesto recebido:** `docs/deliveries/feat-gamificacao-medalhas-fase1/MANIFESTO.md` — autor `developer`, branch `feat/gamificacao-medalhas-fase1`, base declarada `feat/curadoria-dedup-scraping-otimizado` (`3836f50`), HEAD revisado `8a55151`.
- **Inventário Git:** 31 arquivos em `3836f50..8a55151` | Manifesto: 31 arquivos | Divergência: **não**.
- **Revisor impedido:** não. Declaro que não participei da autoria desta branch; não editei `src/`, `tests/`, o manifesto do Dev nem o parecer untracked da curadoria.
- **Cobertura:** 100% do diff lido e verificado contra `specs/gamificacao-medalhas-fase1.md`, `plans/gamificacao-medalhas-e-jogo-de-cards.md` e `docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md`.

## Resumo do veredito

| Item | Resultado |
|---|---|
| P0 | 0 |
| P1 | 0 |
| P2 | 3 (nao bloqueantes) |
| Resultado | **APROVADO** |

## Verificações reexecutadas

| Comando | Resultado |
|---|---|
| `git diff --check 3836f50..HEAD` | limpo |
| `npm run typecheck` | OK (TS estrito, sem erros) |
| `npm run check` | OK — 32 avisos informativos `lint/complexity/useLiteralKeys`, todos em `src/server/ai/provider-config.ts`, pré-existentes na base |
| `npm test` | **33 arquivos, 235 testes aprovados** (2a rodada; 1a rodada teve 6 timeouts intermitentes de ambiente, isolados e repetidos com sucesso: `gamification-migration`, `practice-retake-migration` 2/2; `question-ingestion`, `question-scale-schema`, `rate-limit` 13/13) |
| `npm run build` | OK — Vite 8.3.8, 1693 módulos, bundle 498,99 kB / gzip 130,47 kB; único aviso: `configLoader: 'native'` sobre `__dirname` em `vite.config.ts`, pré-existente |
| `node scripts/agentic-gate.mjs branch` | OK |
| `node scripts/agentic-gate.mjs invariants` | OK |
| `node scripts/agentic-gate.mjs manifesto` | OK |
| `npm run agent:check` | verde após a escrita deste parecer (antes falhava apenas no gate `review`, como esperado) |

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md` | APROVADO | — |
| `docs/adr/README.md` | APROVADO | — |
| `drizzle/0006_gamification_medals.sql` | APROVADO | — |
| `drizzle/meta/0006_snapshot.json` | APROVADO | — |
| `drizzle/meta/_journal.json` | APROVADO | — |
| `specs/gamificacao-medalhas-fase1.md` | APROVADO | P2 — `specs/gamificacao-medalhas-fase1.md:3` — status ainda `Proposta para implementação` apos a entrega; atualizar para `Implementada` em commit documental futuro. |
| `src/App.tsx` | APROVADO | — |
| `src/components/CommunityView.tsx` | APROVADO | — |
| `src/components/DashboardView.tsx` | APROVADO | — |
| `src/components/MedalBadge.tsx` | APROVADO | — |
| `src/components/MedalGrid.tsx` | APROVADO | — |
| `src/components/ProfileView.tsx` | APROVADO | — |
| `src/lib/achievement-filters.ts` | APROVADO | — |
| `src/repositories/contracts.ts` | APROVADO | — |
| `src/repositories/index.ts` | APROVADO | — |
| `src/repositories/postgres/PostgresRepository.ts` | APROVADO | — |
| `src/server/db/schema.ts` | APROVADO | — |
| `src/server/gamification/evaluator.ts` | APROVADO | P2 — `src/server/gamification/evaluator.ts:99` — janela de precisao usa `slice(0, 50)` ordenado por `createdAt`; `accuracy_90` pode ser concedida com 50 acertos recentes mesmo com many erros anteriores. É a interpretacao declarada na spec ("janela de 50 questoes"), nao defeito; explicitar no produto se a janela e deslizante. |
| `src/server/gamification/service.ts` | APROVADO | P2 — `src/server/gamification/service.ts:71` — `seen_at` e gravado fora da transacao de leitura do `GET`; dois GET concorrentes podem marcar duas vezes o mesmo `id` (update idempotente, sem dano). |
| `src/server/repositories/PostgresRepository.ts` | APROVADO | — |
| `src/server/repositories/postgres.ts` | APROVADO | — |
| `src/server/routes/v1.ts` | APROVADO | — |
| `src/shared/gamification/catalog.ts` | APROVADO | — |
| `src/types.ts` | APROVADO | — |
| `tests/client/achievement-filters.test.ts` | APROVADO | — |
| `tests/server/gamification-evaluator.test.ts` | APROVADO | — |
| `tests/server/gamification-migration.test.ts` | APROVADO | — |
| `tests/server/gamification-pin.test.ts` | APROVADO | — |
| `tests/server/gamification-routes.test.ts` | APROVADO | — |
| `tests/shared/achievement-catalog.test.ts` | APROVADO | — |

## Achados P2 (nao bloqueantes)

- **P2 — `specs/gamificacao-medalhas-fase1.md:3`** — status da spec segue `Proposta para implementacao` apos a entrega. Remediacao: atualizar o campo `Status` em commit documental separado, sem reabrir o codigo.
- **P2 — `src/server/gamification/evaluator.ts:99`** — `accuracy_90` e avaliada nos 50 attempts mais recentes (`recent = attempts.slice(0, 50)`), o que permite medalha mesmo com historico ruim anterior. Remediacao: confirmar com o PM se a janela deve ser "ultimos 50" (como implementado e como diz a spec) ou "50 desde o inicio"; se mudar, ajustar criterio e teste na proxima entrega.
- **P2 — `src/server/gamification/service.ts:71`** — marcacao de `seen_at` fora da transacao de leitura do `GET`; concorrencia gera updates redundantes, sem risco de duplicidade. Remediacao: se vier a importar auditoria de "primeira visualizacao", mover o update para transacao com `SELECT ... FOR UPDATE` ou użyć `WHERE seen_at IS NULL`.

## Conferencias especiais

- **Catalogo:** 12 chaves unicas, 4 legadas preservadas (`streak_3`, `first_question`, `pdf_creator`, `simulado_finisher`), 3 por categoria, 4 raridades e 12 glifos sem repeticao. Estrutura com `AchievementDefinition` e tipo `criterion` aberto aceita 24 sem quebrar contrato; `card_game_score` existe apenas como variante de tipo e retorna `false`/progresso 0. Texto de UI vem do catalogo: `DashboardView` nao le `ach.title`/`ach.description`, `pgListPinnedAchievements` usa `definition?.title ?? row.title` (fallback apenas para chaves orfaas).
- **Visual e a11y:** `MedalBadge` compoe moldura por raridade × glifo × fita por categoria em SVG inline, `currentColor`, tokens dark mode, `role="img"` com `aria-label` nome + estado + progresso/data, `title` com criterio; bloqueada com `opacity-40 grayscale` e barra `current/target`; desbloqueada com data pt-BR e brilho apenas em `group-hover` (sem animacao continua). `src/index.css:45` ja define `@media (prefers-reduced-motion: reduce)` para o projeto. Sem biblioteca nova (`package.json`/lockfile inalterados); grid usa 2 colunas em 320px.
- **Migracao:** `0006` tem exatamente 3 `ALTER TABLE` aditivos em `achievements` (`progress`, `pinned`, `seen_at`), snapshot e journal coerentes; teste em PGlite aplica 0000–0006 e preserva linha/snapshot legados. Sem `card_game_runs`, sem `0007`, sem alteracao de XP (`+25/+10/100/60`), sem mudanca em `floor(xp/250)+1`.
- **Avaliador e XP:** `evaluateAchievements` roda dentro da transacao existente de cada ponto de credito — `addXpAndCheckStreak` (attempt/simulado/PDF/streak) e `pgUpvoteForumPost`. `onConflictDoNothing` em `(user_id, badge_key)` garante idempotencia; `getAchievementStats` nao grava `progress`. P1 resolvido: `pgUpvoteForumPost` chama `evaluateAchievements(updated.userId, {kind:'forum_upvote', authorId: updated.userId}, tx)`, premiando o autor do topico, nunca quem curtiu; teste cobre o caso negativo.
- **P2 (`seen_at`):** `GET` devolve `isNew` com `seenAt === null` e marca `seenAt` no mesmo ciclo; teste confirma que o selo some na segunda leitura.
- **P3 (`perfect_block`):** definido como maior sequencia de acertos consecutivos (do mais antigo para o mais recente) em attempts com `questions.difficulty` normalizada para `dificil`; `leftJoin` trata questao sem difficulty como quebra de sequencia.
- **P4 (pin):** `pgSetPinnedAchievements` usa `pg_advisory_xact_lock(hashtext(userId))`, deduplica chaves, aceita 1–3 desbloqueadas, rejeita bloqueadas/desconhecidas com erro pt-BR e lanca `PinLimitError` (409, mensagem pt-BR) na 4a; teste concorrente mantem o limite. `userId` vem de `req.user!.uid` na rota; corpo com `userId` de outro usuario e ignorado e testado.
- **P5 (ordem):** `ACHIEVEMENTS` define a ordem; `filterAchievementBadges` preserva a ordem do array e `pgListGamificationAchievements` mapeia diretamente o catalogo.
- **Contratos e rotas:** `IGamificationRepository` em `contracts.ts`, adaptador cliente via `apiFetch` e adaptador servidor ligado ao servico; payload `{ achievements }` identico nos dois lados. Rotas novas com `requireAuth`; 401 sem sessao e 400 para payload invalido testados. Nenhum componente chama `fetch` proprio para gamificacao.
- **Seguranca e escopo:** nenhuma env/dependencia nova; nenhum segredo em log/resposta (campos `secretRef` em `v1.ts` sao pre-existentes e nao fazem parte do diff); SQL parametrizado via Drizzle; allowlist anti-SSRF e gestao de provedores intactos. Nenhuma rota de Arena, tabela `card_game_runs`, migracao `0007`, power-ups, offline, placar semanal, ranking global, alteracao de nivel ou gamificacao da curadoria.
- **Estado Git:** `main` e `origin/main` em `a535f0b`; curadoria (`3836f50`) nao integrada; `docs/deliveries/feat-curadoria-dedup-scraping-otimizado/REVIEW.md` permanece untracked e nao foi tocado; ADR-0016 e novo arquivo versionado (rascunho em `plans/` continua ignorado pelo Git, conforme `.gitignore`), com linha no indice. Sem merge, push, tag, rebase ou alteracao no GitHub.

## Nao verificado

Comportamento em navegador real (renderizacao visual, contraste e largura 320px sao inferidos do codigo e das classes Tailwind), chamadas reais a provedores de IA, volume de producao para custo do progresso sob demanda e o estado de secrets legados em producao — itens ja fora do alcance da revisao estatica e sem relacao com este diff.

## Proximo passo

Aprovado para integracao pelo fluxo normal. Nenhuma correcao obrigatoria; os tres P2 podem ser tratados em commits documentais/ajustes de produto futuros, sem reabrir esta entrega.
