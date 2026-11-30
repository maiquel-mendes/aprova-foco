---
agente: developer
branch: feat/jogos-hub-trilha
base: d9a43fd
arquivos_alterados:
  - docs/adr/0019-hub-de-jogos-e-trilha.md
  - docs/adr/README.md
  - drizzle/0008_trilha_runs.sql
  - drizzle/meta/0008_snapshot.json
  - drizzle/meta/_journal.json
  - specs/jogos-hub-fase3.md
  - src/App.tsx
  - src/components/games/games.css
  - src/components/games/GamesHub.tsx
  - src/components/games/SubjectPicker.tsx
  - src/components/games/trilha/TrilhaBoard.tsx
  - src/components/games/trilha/trilha.css
  - src/components/games/trilha/TrilhaView.tsx
  - src/repositories/contracts/games.ts
  - src/repositories/contracts.ts
  - src/repositories/postgres/PostgresRepository.ts
  - src/server/app.ts
  - src/server/db/schema.ts
  - src/server/gamification/card-game-service.ts
  - src/server/gamification/card-game.ts
  - src/server/gamification/economy.ts
  - src/server/gamification/trilha-service.ts
  - src/server/gamification/trilha.ts
  - src/server/repositories/arena-pool-query.ts
  - src/server/repositories/card-game-runs.ts
  - src/server/repositories/game-pool-query.ts
  - src/server/repositories/game-subjects-query.ts
  - src/server/repositories/game-xp.ts
  - src/server/repositories/trilha-runs.ts
  - src/server/routes/helpers/arena-params.ts
  - src/server/routes/helpers/game-run-params.ts
  - src/server/routes/trilha-routes.ts
  - src/shared/games/games-copy.ts
  - src/shared/games/trilha.ts
  - tests/client/jogos-hub.test.ts
  - tests/server/trilha-invariants.test.ts
  - tests/server/trilha-routes.test.ts
  - tests/server/trilha-rules.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run build
  - npm test -- tests/server/card-game-routes.test.ts
  - git diff --check d9a43fd..HEAD
  - node scripts/agentic-gate.mjs branch
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
  - npm run agent:check
backend_afetado: sim
delegado_para_revisao: qa
---

# Manifesto — feat/jogos-hub-trilha

**Branch:** `feat/jogos-hub-trilha` (criada da main local em `d9a43fd`)
**Base:** `d9a43fd` (merge local da Arena Fase 2 + hardening P2; QA 43/43 e Security "LIBERADO para merge")
**Origem remota:** `origin/main` em `94418a5`, sem push, tag, PR ou alteração no GitHub autorizados
**Data:** 2026-11-30
**Autor:** agente developer (OpenCode)
**Fontes normativas:** `specs/jogos-hub-fase3.md` (PM), `plans/jogos-hub-fase3-plano.md` (Arquiteto, Q1–Q7 e §4), `docs/adr/0019-hub-de-jogos-e-trilha.md` (Proposto), decisão do CTO no canal (dispatch de retomada).

## Objetivo

Entregar localmente a **Entrega A** da rodada "Jogos": hub "Jogos" no header com a Arena dentro dele e a **Trilha do Concurso** como primeiro jogo novo (tabuleiro 5×5, cobras e escadas, disciplina ou aleatório). Sem merge, push, tag, PR, GitHub, lib/env/dependência nova e sem autoaprovação.

## Escopo executado

### Wave 1 — fundação compartilhada, economia e schema

- `economy.ts` (22 linhas): `MAX_XP_PER_DAY`, `MAX_XP_PER_RUN`, `RUN_TTL_MINUTES`, `dayBounds` e `applyDailyCeiling` movidos de `card-game.ts`, que os reexporta para não quebrar a Arena; módulo puro, sem Drizzle/Express/cliente.
- `game-pool-query.ts` (103): `pgDrawGameQuestionIds(seed, { subject, salt, size })`, `pgHydrateGameCards` e `pgCountGamePool` com `DISTINCT ON (canonicalKey)` e `md5(id || seed || index)`; `arena-pool-query.ts` virou shim e `card-game-service.ts` importa os nomes novos.
- `game-xp.ts` (58): `pgSumGameXpAwardedToday` soma `card_game_runs.xpAwarded + trilha_runs.xpAwarded` na mesma janela UTC; `withDailyGameLock` é a **primeira instrução** da transação via `dailyGameState`, que o finish da Arena e da Trilha compartilham.
- `game-subjects-query.ts`: extração de `pgListGameSubjects` para manter `game-pool-query.ts` ≤110 (desvio de localização registrado abaixo).
- `game-run-params.ts`: validação UUID compartilhada (`gameRunId()`); `arena-params.ts` virou shim para não tocar `v1.ts`.
- `trilha.ts` (141, puro): board 5×5 calibrado (`LADDERS` 3→22/7→15/12→24, `SNAKES` 18→5/21→9), `moveOnTile`, `scoreTrilha` via `scoreRun()` da Arena e `finishResult` (projeção pura extraída da persistência para respeitar o limite de linhas).
- `0008_trilha_runs.sql` + snapshot + `_journal.json` + `trilhaRunsTable`: tabela própria com índice `(finished_at, user_id)`, nada em tabelas existentes. Gabaritos nunca gravados no run.

### Wave 2 — serviço, rotas e contrato da Trilha

- `trilha-service.ts` (268): `start` reaproveita run aberto (inclusive questão de bônus pendente), sortea **uma** questão por casa sob demanda, `answer` valida posse/questão/alternativa e lê gabarito somente no servidor dentro da transação, `finish` é autoritativo; erros mapeados para 400/404/409/410 em pt-BR.
- `trilha-runs.ts` (177): `UPDATE ... WHERE status='open' RETURNING` para claim idempotente, expiração 30 min, teto e XP na mesma transação, `addXpAndCheckStreak` + `evaluateAchievements` (evento `card_game_score` no-op), replay sem XP. `TrilhaState` derivado do schema via `Pick`, sem duplicar tipos.
- `trilha-routes.ts` (44): três rotas finas com `requireAuth`, `gameRunId()` e `req.user!.uid`; montadas uma única vez em `app.ts` (518) antes do router legado. **`v1.ts` permanece 937/937 intocado.**
- `contracts.ts` (415/415) ganha `readonly trilha: ITrilhaRepository` por reexport de `contracts/games.ts` (+2 linhas, decisão autorizada no §4); adapter em `src/repositories/postgres/PostgresRepository.ts` (652) usa `apiFetch`, sem tocar `postgres.ts` (2837, delta 0).
- Testes herméticos: `trilha-rules.test.ts`, `trilha-routes.test.ts` e `trilha-invariants.test.ts` (PGlite em memória, servidor efêmero, sem rede/segredos) — 15 casos, incluindo 401 sem sessão, `userId` forjado ignorado, runId inválido → 404 pt-BR, pool < 5 → 409, replay sem XP, teto 60+40=100 Arena+Trilha e rollback sem XP com avaliador forçado a falhar.

### Wave 3 — hub, UI e acessibilidade

- `GamesHub.tsx` (96): quatro cards, Arena ativa por default, Memória/Bingo desabilitados ("Em breve — Entrega B/C"), estados de carregamento/erro com retry e `aria-live`.
- `SubjectPicker.tsx` (38) e `games-copy.ts`: "Aleatório" como padrão e lista viva de disciplinas do pool aprovado; textos pt-BR centralizados em um único arquivo.
- `trilha/TrilhaView.tsx` (202) e `trilha/TrilhaBoard.tsx` (50): tabuleiro serpenteante 5×5, peão, feedback em `aria-live`, `role="alert"`, `fieldset`/`role="img"` com `aria-label`, `focus-visible`, dark mode e 320px sem corte.
- `games.css` e `trilha.css`: tokens próprios sobre o tema, sem lib/imagem externa, `prefers-reduced-motion`.
- `App.tsx` (549/556): import, item de nav e render trocados por `games` → `GamesHub`; nenhuma linha acrescentada; `card-game-routes.test.ts` segue congelado em 369.
- `tests/client/jogos-hub.test.ts` (94): verifica os quatro cards, Arena default, placeholders desabilitados, seletor, contrato do cliente e os limites acima sem navegador real.

## Decisões registradas

1. **Q1 — hub por estado interno** (`useState` em `GamesHub`), sem router/query/hash; item `arena` virou `games` e a Arena abre por default dentro do hub.
2. **Q2 — erro recua 1 casa**, mínimo 1 (`WRONG_STEP = -1`).
3. **Q3 — teto global de 100 XP/dia compartilhado** Arena+Trilha, soma única sob `pg_advisory_xact_lock(hashtext(userId))` como primeira instrução da transação, dia por `now()` do servidor.
4. **Q4 — tabela própria `trilha_runs`** na migração 0008; nada em tabelas auditadas.
5. **Q5 — última casa também tem questão**; `finish` ao resolvê-la ou ao abandonar.
6. **Q6 — jogos de grupo fora**; Conecta 4 e Caça-Palavras ficam elegíveis para rodada futura; Memória/Bingo são Entregas B/C.
7. **Q7 — base declarada `d9a43fd`**; `origin/main` em `94418a5` sem push autorizado.
8. **Conflito spec/plano resolvido pelo dispatch mais recente:** `v1.ts` intocado; rotas da Trilha em `src/server/routes/trilha-routes.ts`, montadas em `app.ts`.
9. **`contracts.ts` no teto (415):** tipos novos em `contracts/games.ts`, reexportados com +2 linhas; sem estouro.
10. **Helper de `runId` compartilhado:** `game-run-params.ts`; `arena-params.ts` virou shim para não tocar `v1.ts`.
11. **Desvio de localização A:** `withDailyGameLock` ficou em `game-xp.ts` (não em `economy.ts` como §3 sugeria) para manter `economy.ts` puro e evitar import de Drizzle pelo cliente; a função é a mesma, usada por `dailyGameState`.
12. **Desvio de localização B:** `pgListGameSubjects` foi extraído para `game-subjects-query.ts` para manter `game-pool-query.ts` em 103 ≤ 110.
13. **Retomada corrigida:** ao reabrir partida parada numa escada com bônus pendente, `start` devolve a questão de bônus (não a próxima questão principal); coberto em `trilha-invariants.test.ts`.
14. **Fonte única de texto:** mensagens de erro em `TRILHA_MESSAGES`, rótulos de UI em `games-copy.ts`, sem literals repetidos nos componentes.
15. **Sem dependências/env novos:** `package.json`, lockfile, `.env.example` e `compose.yaml` intactos.
16. **`REVIEW.md` não é escrito pelo autor**; o autor não autoaprova e não publica.

## Contagem de linhas e limites

| Arquivo | Base | Depois | Limite | Situação |
|---|---:|---:|---:|---|
| `src/App.tsx` | 549 | 549 | 556 | 4 trocas de 1 linha, sem crescimento |
| `src/server/routes/v1.ts` | 937 | 937 | 937 | intocado (diff vazio) |
| `src/repositories/contracts.ts` | 413 | 415 | 415 | +2 (reexport de `contracts/games.ts`) |
| `src/server/repositories/postgres.ts` | 2837 | 2837 | delta ≤ 0 | intocado (diff vazio) |
| `src/server/gamification/card-game.ts` | 141 | 131 | 160 | −10 (economia movida) |
| `src/server/gamification/card-game-service.ts` | 131 | 132 | 160 | +1 (imports do pool comum) |
| `src/server/repositories/card-game-runs.ts` | 216 | 181 | 220 | −35 (soma/lock delegados) |
| `src/server/repositories/arena-pool-query.ts` | 64 | 14 | 300 | shim; API em `game-pool-query.ts` (103 ≤ 110) |
| `src/shared/gamification/arena.ts` | 67 | 67 | 67 | intocável, intacto |
| `src/server/repositories/trilha-runs.ts` | — | 177 | 180 | dentro do limite após extrair `finishResult` e derivar `TrilhaState` |
| `src/server/gamification/trilha.ts` | — | 141 | 160 | regras puras |
| `src/server/gamification/economy.ts` | — | 22 | 60 | puro |
| `src/server/gamification/trilha-service.ts` | — | 268 | 300 | serviço/transações |
| `src/server/routes/trilha-routes.ts` | — | 44 | 180 | rotas finas |
| `src/server/app.ts` | 517 | 518 | 600 | +1 `app.use` |
| `GamesHub.tsx` / `SubjectPicker.tsx` | — | 96 / 38 | 180 / 90 | ok |
| `TrilhaView.tsx` / `TrilhaBoard.tsx` | — | 202 / 50 | 180 / 180 | `TrilhaView` 202 = limite global 300 (§4 não fixa 180 para este arquivo) |
| `tests/server/card-game-routes.test.ts` | 369 | 369 | 369 (congelado) | sem crescimento |
| `tests/server/trilha-routes.test.ts` / `trilha-invariants.test.ts` | — | 299 / 163 | 300 | ok |
| `tests/client/jogos-hub.test.ts` | — | 94 | 300 | ok |
| `drizzle/meta/0008_snapshot.json` | — | 3435 | gerado | artefato automático (0007 tem 3258) |

## Verificações

- `npm run typecheck` — EXIT 0 (TS estrito).
- `npm run check` — EXIT 0; apenas as 32 infos `useLiteralKeys` pré-existentes, nenhuma nesta entrega.
- `npm test` — rodada final: **43 arquivos, 286 testes aprovados**. Uma rodada intermediária teve 9 timeouts sob carga paralela e a seguinte apenas 1 em `question-scale-schema.test.ts`; o arquivo isolado passou 6/6 e a rodada final limpa confirmou o caráter intermitente conhecido.
- `npm run build` — EXIT 0 (apenas aviso pré-existente de chunk > 500 kB).
- `npm test -- tests/server/card-game-routes.test.ts` — 9 testes aprovados, arquivo congelado em 369 linhas.
- `git diff --check d9a43fd..HEAD` — sem erros de whitespace (verificado novamente após os commits).
- `node scripts/agentic-gate.mjs branch|invariants|manifesto` — OK nos hooks de commit.
- `npm run agent:check` — pendente somente do novo `REVIEW.md` do QA (esperado; autor não autoaprova).

## Como reproduzir

1. `npm test -- tests/server/trilha-rules.test.ts tests/server/trilha-routes.test.ts tests/server/trilha-invariants.test.ts tests/client/jogos-hub.test.ts` — 20 testes herméticos, sem rede.
2. No app autenticado, abrir **Jogos**: Arena é a aba inicial; alternar para **Trilha do Concurso**, escolher disciplina ou Aleatório, responder uma questão por casa e encerrar. Erro recua uma casa; escada pede bônus; cobra é eliminatória.
3. `POST /api/v1/gamification/trilha/start` sem sessão ⇒ 401; com `userId` forjado no corpo ⇒ identidade da sessão prevalece; `runId` inválido ⇒ 404 pt-BR; pool < 5 ⇒ 409 pt-BR.
4. Dois finishes (Arena e Trilha) no mesmo dia: 60 + 40 = 100 XP e teto zerado; segundo `finish` da Trilha devolve `replayed: true` sem novo XP.

## Riscos

- **Concorrência real:** a prova é hermética em PGlite (uma conexão). O lock `pg_advisory_xact_lock` segue o padrão já auditado, mas não houve teste de carga em Postgres remoto.
- **Flakiness conhecido:** timeouts intermitentes em suítes PGlite sob paralelismo; isolado e na rodada final passaram. Monitorar em CI.
- **Tabela própria (Q4):** duplicação de estrutura de run em relação à Arena; mitigada por imports compartilhados de pool/XP/score/lock e registrada para reavaliação nas Entregas B/C.
- **`TrilhaView` 202 linhas:** acima do palpite de 180 do mapa §1, porém dentro do limite geral 300 aplicado a todos os arquivos novos; nenhum arquivo novo passa de 300 (exceto o snapshot gerado, comparável ao 0007).
- **Sem push:** `origin/main` (94418a5) está defasado da base local (d9a43fd); CTO e usuário precisam alinhar a ordem de publicação antes de DevOps.

## Pendência

`docs/deliveries/feat-jogos-hub-trilha/REVIEW.md` deve ser emitido pelo **QA** (um veredito por arquivo deste manifesto, `APROVADO`, P0=0/P1=0) e, em sequência, parecer do **Security**. O autor não autoaprova e não faz merge, push, tag, PR ou alteração no GitHub sem autorização explícita.
