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
| P2 | 3 (não bloqueantes) |
| Resultado | **APROVADO** |

## Verificações reexecutadas

| Comando | Resultado |
|---|---|
| `git diff --check 3836f50..HEAD` | limpo |
| `npm run typecheck` | OK (TS estrito, sem erros) |
| `npm run check` | OK — 32 avisos informativos `lint/complexity/useLiteralKeys`, todos em `src/server/ai/provider-config.ts`, pré-existentes na base |
| `npm test` | **33 arquivos, 235 testes aprovados** (2ª rodada; 1ª rodada teve 6 timeouts intermitentes de ambiente, isolados e repetidos com sucesso: `gamification-migration`, `practice-retake-migration` 2/2; `question-ingestion`, `question-scale-schema`, `rate-limit` 13/13) |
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
| `specs/gamificacao-medalhas-fase1.md` | APROVADO | P2 — `specs/gamificacao-medalhas-fase1.md:3` — status ainda `Proposta para implementação` após a entrega; atualizar para `Implementada` em commit documental futuro. |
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
| `src/server/gamification/evaluator.ts` | APROVADO | P2 — `src/server/gamification/evaluator.ts:99` — janela de precisão usa `slice(0, 50)` ordenado por `createdAt`; `accuracy_90` pode ser concedida com 50 acertos recentes mesmo com histórico ruim anterior. É a interpretação declarada na spec ("janela de 50 questões"), não defeito; explicitar no produto se a janela é deslizante. |
| `src/server/gamification/service.ts` | APROVADO | P2 — `src/server/gamification/service.ts:71` — `seen_at` é gravado fora da transação de leitura do `GET`; dois `GET`s concorrentes podem marcar duas vezes o mesmo `id` (update idempotente, sem dano). |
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

## Achados P2 (não bloqueantes)

- **P2 — `specs/gamificacao-medalhas-fase1.md:3`** — status da spec segue `Proposta para implementação` após a entrega. Remediação: atualizar o campo `Status` em commit documental separado, sem reabrir o código.
- **P2 — `src/server/gamification/evaluator.ts:99`** — `accuracy_90` é avaliada nos 50 `attempts` mais recentes (`recent = attempts.slice(0, 50)`), o que permite a medalha mesmo com histórico ruim anterior. Remediação: confirmar com o PM se a janela deve ser "últimos 50" (como implementado e como diz a spec) ou "50 desde o início"; se mudar, ajustar critério e teste na próxima entrega.
- **P2 — `src/server/gamification/service.ts:71`** — marcação de `seen_at` fora da transação de leitura do `GET`; concorrência gera atualizações redundantes, sem risco de duplicidade. Remediação: se vier a importar auditoria de "primeira visualização", mover o `UPDATE` para transação com `SELECT ... FOR UPDATE` ou usar `WHERE seen_at IS NULL`.

## Conferências especiais

- **Catálogo:** 12 chaves únicas, 4 legadas preservadas (`streak_3`, `first_question`, `pdf_creator`, `simulado_finisher`), 3 por categoria, 4 raridades e 12 glifos sem repetição. Estrutura com `AchievementDefinition` e tipo `criterion` aberto aceita 24 sem quebrar contrato; `card_game_score` existe apenas como variante de tipo e retorna `false`/progresso 0. Texto de UI vem do catálogo: `DashboardView` não lê `ach.title`/`ach.description`, `pgListPinnedAchievements` usa `definition?.title ?? row.title` (fallback apenas para chaves órfãs).
- **Visual e acessibilidade:** `MedalBadge` compõe moldura por raridade × glifo × fita por categoria em SVG inline, `currentColor`, tokens de dark mode, `role="img"` com `aria-label` contendo nome + estado + progresso/data, `title` com o critério; bloqueada com `opacity-40 grayscale` e barra `current/target`; desbloqueada com data em pt-BR e brilho apenas em `group-hover` (sem animação contínua). `src/index.css:45` já define `@media (prefers-reduced-motion: reduce)` para o projeto. Sem biblioteca nova (`package.json`/lockfile inalterados); a grade usa 2 colunas em 320px.
- **Migração:** `0006` tem exatamente 3 `ALTER TABLE` aditivos em `achievements` (`progress`, `pinned`, `seen_at`), snapshot e journal coerentes; teste em PGlite aplica 0000–0006 e preserva linha e snapshot legados. Sem `card_game_runs`, sem `0007`, sem alteração de XP (`+25/+10/100/60`) e sem mudança em `floor(xp/250)+1`.
- **Avaliador e XP:** `evaluateAchievements` roda dentro da transação existente de cada ponto de crédito — `addXpAndCheckStreak` (attempt/simulado/PDF/streak) e `pgUpvoteForumPost`. `onConflictDoNothing` em `(user_id, badge_key)` garante idempotência; `getAchievementStats` não grava `progress`. P1 resolvido: `pgUpvoteForumPost` chama `evaluateAchievements(updated.userId, { kind: 'forum_upvote', authorId: updated.userId }, tx)`, premiando o autor do tópico, nunca quem curtiu; o teste cobre o caso negativo.
- **P2 (`seen_at`):** o `GET` devolve `isNew` com `seenAt === null` e marca `seenAt` no mesmo ciclo; o teste confirma que o selo desaparece na segunda leitura.
- **P3 (`perfect_block`):** definido como a maior sequência de acertos consecutivos (do mais antigo para o mais recente) em `attempts` com `questions.difficulty` normalizada para `dificil`; o `leftJoin` trata questão sem dificuldade como quebra de sequência.
- **P4 (pin):** `pgSetPinnedAchievements` usa `pg_advisory_xact_lock(hashtext(userId))`, deduplica chaves, aceita 1–3 desbloqueadas, rejeita bloqueadas/desconhecidas com erro em pt-BR e lança `PinLimitError` (409, mensagem em pt-BR) na 4ª; o teste concorrente mantém o limite. O `userId` vem de `req.user!.uid` na rota; corpo com `userId` de outro usuário é ignorado e testado.
- **P5 (ordem):** `ACHIEVEMENTS` define a ordem; `filterAchievementBadges` preserva a ordem do array e `pgListGamificationAchievements` mapeia diretamente o catálogo.
- **Contratos e rotas:** `IGamificationRepository` em `contracts.ts`, adaptador cliente via `apiFetch` e adaptador servidor ligado ao serviço; payload `{ achievements }` idêntico nos dois lados. Rotas novas com `requireAuth`; 401 sem sessão e 400 para payload inválido testados. Nenhum componente chama `fetch` próprio para gamificação.
- **Segurança e escopo:** nenhuma env ou dependência nova; nenhum segredo em log/resposta (campos `secretRef` em `v1.ts` são pré-existentes e não fazem parte do diff); SQL parametrizado via Drizzle; allowlist anti-SSRF e gestão de provedores intactas. Nenhuma rota de Arena, tabela `card_game_runs`, migração `0007`, power-ups, offline, placar semanal, ranking global, alteração de nível ou gamificação da curadoria.
- **Estado Git:** `main` e `origin/main` em `a535f0b`; curadoria (`3836f50`) não integrada; `docs/deliveries/feat-curadoria-dedup-scraping-otimizado/REVIEW.md` permanece untracked e não foi tocado; ADR-0016 é arquivo novo versionado (rascunho em `plans/` continua ignorado pelo Git, conforme `.gitignore`), com linha no índice. Sem merge, push, tag, rebase ou alteração no GitHub.

## Não verificado

Comportamento em navegador real (renderização visual, contraste e largura de 320px são inferidos do código e das classes Tailwind), chamadas reais a provedores de IA, volume de produção para custo do progresso sob demanda e o estado de `secretRef` legado em produção — itens fora do alcance da revisão estática e sem relação com este diff.

## Próximo passo

Aprovado para integração pelo fluxo normal. Nenhuma correção obrigatória; os três P2 podem ser tratados em commits documentais ou ajustes de produto futuros, sem reabrir esta entrega.
