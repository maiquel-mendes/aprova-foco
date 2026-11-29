---
agente: developer
branch: feat/arena-cartas-fase2
base: main
arquivos_alterados:
  - docs/adr/0017-arena-de-cards.md
  - docs/adr/README.md
  - drizzle/0007_card_game_runs.sql
  - drizzle/meta/0007_snapshot.json
  - drizzle/meta/_journal.json
  - specs/arena-cartas-fase2.md
  - src/App.tsx
  - src/components/arena/ArenaMessages.ts
  - src/components/arena/CardFace.tsx
  - src/components/arena/combo-display.ts
  - src/components/arena/CardGameLobby.tsx
  - src/components/arena/CardGameResult.tsx
  - src/components/arena/CardGameTable.tsx
  - src/components/arena/CardGameView.tsx
  - src/components/arena/ComboMeter.tsx
  - src/components/arena/XpCeilingBadge.tsx
  - src/components/arena/arena.css
  - src/repositories/contracts.ts
  - src/repositories/postgres/PostgresRepository.ts
  - src/server/db/schema.ts
  - src/server/gamification/card-game-service.ts
  - src/server/gamification/card-game.ts
  - src/server/repositories/PostgresRepository.ts
  - src/server/repositories/card-game-runs.ts
  - src/server/repositories/postgres.ts
  - src/server/routes/v1.ts
  - src/shared/gamification/arena.ts
  - tests/client/arena-q7-copy.test.ts
  - tests/server/card-game-routes.test.ts
  - tests/server/card-game-scoring.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run build
  - git diff --check 94418a5..HEAD
  - node scripts/agentic-gate.mjs branch
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
  - npm run agent:check
backend_afetado: sim
delegado_para_revisao: qa
---

# Manifesto — feat/arena-cartas-fase2

**Branch:** `feat/arena-cartas-fase2` (criada de `main` em `94418a5`)
**Base:** `main` (`94418a5`)
**Data:** 2026-11-29
**Autor:** agente developer (OpenCode)
**Fontes normativas:** `specs/arena-cartas-fase2.md` (PM), `plans/arena-cartas-fase2-plano.md` (Arquiteto), `docs/adr/0017-arena-de-cards.md`, decisões Q1–Q7 (Q7 do CTO, pós-REVIEW, com o P2 do texto de teto).

## Objetivo

Entregar a Fase 2 (Arena de Cartas) do AprovaFoco: partida de 5 cartas com combo e multiplicadores, score e XP recalculados no servidor, tetos de 60 XP/partida e 100 XP/dia, execução autoritativa e idempotente, e interface lúdica em pt-BR com dark mode e acessibilidade. Nenhuma publicação, push, merge, rebase, tag ou alteração no GitHub.

## Escopo executado

### Regras puras e persistência

- `src/server/gamification/card-game.ts` (141 linhas): `COMBO_MULTIPLIERS`, `SCORE_STEP_XP = 10`, `MAX_XP_PER_RUN = 60`, `MAX_XP_PER_DAY = 100`, `RUN_TTL_MINUTES = 30`, `HAND_SIZE = 5`; `drawQuestions` (Fisher–Yates com seed determinística sobre pool ordenado), `validateAnswers`, `scoreRun`, `applyDailyCeiling`, `isRunExpired` e `dayBounds`. Sem import de Drizzle, `pg` ou Express.
- `src/server/repositories/card-game-runs.ts` (215 linhas): pool `approved` com `DISTINCT` por `canonicalQuestionKey` e ordem por `id`, `start` com reaproveitamento do run aberto, soma de `xp_awarded` do dia — janela calculada no servidor — e `finish` transacional com `UPDATE ... WHERE status='open' RETURNING`, reaproveitando `addXpAndCheckStreak` e `evaluateAchievements(userId, { kind:'card_game_score', score }, tx)`. Evento sem medalha nova.
- Migração `drizzle/0007_card_game_runs.sql` (17 linhas) + snapshot + `_journal.json` gerados por `drizzle-kit generate`: apenas `card_game_runs` e o índice `(finished_at, user_id)`. Nenhuma tabela/coluna existente alterada.

### Serviço, contrato e rotas

- `src/server/gamification/card-game-service.ts` (153 linhas): coordena puro + persistência, mapeia cartas **sem gabarito/comentário**, traduz erros de domínio (`ArenaError`) para 400/409/410/404 com mensagens pt-BR. Erros internos viram mensagem genérica, sem vazar detalhes.
- `src/shared/gamification/arena.ts` (67 linhas) e `contracts.ts` (414 linhas): tipos e operações `startCardGame(uid)` / `finishCardGame(uid, runId, payload)` no contrato único `IGamificationRepository`; adaptadores cliente (`apiFetch`, 623 linhas) e servidor (460 linhas) sem lógica própria.
- `src/server/routes/v1.ts` (937 linhas): duas rotas finas com `requireAuth`, `req.user!.uid` e mapeamento de erro via `arena.errorResponse`. `userId`, `score` e `xpAwarded` enviados no corpo são ignorados.

### Interface e testes

- `src/components/arena/*`: `CardGameView` (121) orquestra `lobby | playing | result | error | empty`; `CardGameLobby` (55), `CardGameTable` (110), `CardGameResult` (93), `CardFace` (92), `ComboMeter` (32), `XpCeilingBadge` (23), `ArenaMessages` (45), `combo-display.ts` (13) e `arena.css` (75). Tokens próprios, virada 3D com uma transição, pulso único, foco visível, `aria-live`, `role="status"`, `aria-label` nas cartas, `prefers-reduced-motion`, dark mode e layout sem scroll horizontal a partir de 320px. Sem lib nova.
- `src/App.tsx` (549 linhas): entrada `arena` em `ActiveSection`, item de navegação desktop/mobile e um bloco de renderização com `uid` da sessão.
- `tests/client/arena-q7-copy.test.ts` (55 linhas): helper puro `comboMeterLabel` e textos `ARENA_COPY` de potencial/final; confere que a mesa importa `multiplierForCombo` do módulo puro do servidor e não reimplementa a escada; confere a chave única do teto. Sem rede, segredos, gabarito ou veredito antecipado.
- `tests/server/card-game-scoring.test.ts` (105 linhas) e `tests/server/card-game-routes.test.ts` (369 linhas): seed reprodutível, escada de combo, score sem teto, tetos 60/100, expiração, validação, start sem gabarito, `userId` forjado, score forjado, duplo finish, rollback do avaliador, pool < 5, teto por `now()` do servidor e 401 sem sessão. PGlite em memória, sem rede, sem segredos.

## Decisões registradas

1. **Q1–Q6 aplicadas sem reabertura.** Multiplicador pelo combo anterior ao acerto; `round(10 × mult)` por acerto com teto de 60; score sem teto; pool approved deduplicado por chave canônica e ordenado por `id`; pool < 5 → 409; respostas inválidas → 400 com run `open`; índice da 0007 reservado ao weekly da Fase 3; evento `card_game_score` é no-op no avaliador.
2. **Teto diário é só da Arena.** Soma `xp_awarded` dos runs finalizados no dia, com janela calculada por `now()` no servidor; XP de questões, simulados e ofensiva não é debitado.
3. **Um run aberto por usuário.** `start` reaproveita o run `open` dentro dos 30 minutos; segundo `finish` devolve o resultado gravado com `replayed: true`, sem novo XP.
4. **Fonte única de texto.** Mensagens de erro de domínio vivem em `src/shared/gamification/arena.ts`; rótulos e estados da interface em `ArenaMessages.ts`. Nenhuma string duplicada nos componentes.
5. **CSS compacto.** `arena.css` usa uma declaração por linha com `/* biome-ignore-all format: ... */` para respeitar o limite de 180 linhas do plano sem perder tokens, responsividade ou `prefers-reduced-motion`; apenas este arquivo tem a supressão de formatação.
6. **`postgres.ts` com zero linhas de delta.** A única alteração é a visibilidade de `addXpAndCheckStreak` (`async function` → `export async function`): 2843 linhas antes e depois. Foi necessária para reaproveitar o crédito de XP sem reimplementar a regra; nenhuma linha foi acrescentada, removida ou reescrita.
7. **Sem dependências/env novos.** `package.json` e `.env.example` intactos; apenas SVG/CSS inline já disponíveis no projeto.
8. **`REVIEW.md` não é escrito pelo autor.** O `agent:check` fica pendente somente do parecer do QA, conforme ADR-0014.
9. **Q7 aplicada sem nova rota e sem vazar gabarito.** `CardGameTable` usa `multiplierForCombo(answered)` (função pura do servidor) para o medidor e o selo da carta; `combo-display.ts` concentra o rótulo puro do medidor, com `comboPotential`/`comboLive` durante a partida e `comboFinal`/`bestCombo` no resultado. Nenhum veredito de acerto/erro em tempo real; o erro zera o combo só no `finish`. O P2 do teto usa `ARENA_COPY.ceilingReached`, que referencia `ARENA_MESSAGES.noXpToday` — uma única fonte para o texto, sem literal no componente.

## Contagem de linhas e limites

| Arquivo | Antes | Depois | Limite aplicável | Situação |
|---|---:|---:|---:|---|
| `src/server/routes/v1.ts` | 915 | 937 | 937 | exceção aprovada no plano (+22, só colagem) |
| `src/repositories/contracts.ts` | 403 | 414 | 415 | exceção aprovada no plano (+11) |
| `src/App.tsx` | 544 | 549 | 556 | exceção aprovada no plano (+5) |
| `src/server/repositories/postgres.ts` | 2843 | 2843 | delta 0 | 0 linhas de delta; só `export` |
| `src/server/repositories/PostgresRepository.ts` | 457 | 460 | 470 | exceção aprovada no plano (+3) |
| `src/repositories/postgres/PostgresRepository.ts` | 607 | 623 | 625 | exceção aprovada no plano (+16) |
| `src/server/db/schema.ts` | 595 | 620 | pré-existente >300 | +25: tabela `card_game_runs` + índice |
| `src/server/gamification/card-game.ts` | — | 141 | 160 | novo |
| `src/server/gamification/card-game-service.ts` | — | 153 | 160 | novo |
| `src/server/repositories/card-game-runs.ts` | — | 215 | 220 | novo |
| `src/shared/gamification/arena.ts` | — | 67 | 80 | novo |
| componentes `src/components/arena/*` | — | 13–121 | 180 cada | novos; limites específicos: `CardGameTable` 110/121, `CardFace` 92/92, `ComboMeter` 32/36, `ArenaMessages` 45/45, `CardGameResult` 93/95 |
| `src/components/arena/arena.css` | — | 75 | 180 | novo |
| `tests/client/arena-q7-copy.test.ts` | — | 55 | 300 | novo, puro e hermético |
| `tests/server/card-game-scoring.test.ts` | — | 105 | 300 | novo |
| `tests/server/card-game-routes.test.ts` | — | 369 | 300 | 9 cenários de integração em PGlite; acima do genérico CC1, registrado para o QA |
| `drizzle/meta/0007_snapshot.json` | — | 3258 | gerado | artefato automático do `drizzle-kit`, não editado à mão |
| demais arquivos de spec/ADR/migração | — | 17–184 | — | documentação e SQL gerado |

## Verificações

- `npm run typecheck` — sem erros (TS estrito).
- `npm run check` — sem erros; 32 infos `useLiteralKeys` pré-existentes, nenhuma nesta entrega.
- `npm test` — 36 arquivos, 254 testes aprovados (251 anteriores + 3 do teste Q7/P2); primeira execução teve 3 timeouts intermitentes em testes pré-existentes de PGlite/rate-limit, rerun completo sem timeouts.
- `npm run build` — build de produção concluído (apenas aviso pré-existente de chunk > 500 kB).
- `git diff --check 94418a5..HEAD` — sem erros de whitespace.
- `node scripts/agentic-gate.mjs branch|invariants|manifesto` — OK.
- `npm run agent:check` — executado; depende apenas do `REVIEW.md` do QA, que não é escrito pelo autor.

## Como reproduzir

1. `npm test -- tests/server/card-game-scoring.test.ts tests/server/card-game-routes.test.ts tests/client/arena-q7-copy.test.ts` — 19 testes verdes, sem rede.
2. No app autenticado, abrir **Arena de Cartas** pelo menu: lobby mostra regras e teto do dia; com menos de 5 questões aprovadas o botão fica desabilitado com explicação.
3. Iniciar partida: 5 cartas sem gabarito; escolher alternativas, avançar e validar. O medidor e o selo mostram o multiplicador **potencial** da escada, sem dizer se acertou; o resultado traz acertos, maior combo, score, XP e teto restante, confirmados pelo servidor. Segunda chamada ao `finish` não credita XP.
4. Em dark mode e a 320px, conferir ausência de corte/scroll horizontal; com `prefers-reduced-motion`, viradas e pulsos desligados.

## Pendência

`docs/deliveries/feat-arena-cartas-fase2/REVIEW.md` deve ser escrito pelo QA, com um veredito por arquivo deste manifesto. O autor não autoaprova a entrega.
