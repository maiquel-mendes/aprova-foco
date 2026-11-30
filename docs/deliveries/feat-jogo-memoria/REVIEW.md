---
revisor: qa
autor: developer
branch: feat/jogo-memoria
base: a8e9aec
resultado: APROVADO
veredito_por_arquivo:
  - "docs/adr/0020-jogo-da-memoria.md: APROVADO"
  - "docs/adr/README.md: APROVADO"
  - "drizzle/0009_memory_runs.sql: APROVADO"
  - "drizzle/meta/0009_snapshot.json: APROVADO"
  - "drizzle/meta/_journal.json: APROVADO"
  - "specs/jogo-memoria.md: APROVADO"
  - "specs/jogos-hub-fase3.md: APROVADO"
  - "src/components/games/GamesHub.tsx: APROVADO"
  - "src/components/games/memory/MemoryBoard.tsx: APROVADO"
  - "src/components/games/memory/MemoryView.tsx: APROVADO"
  - "src/components/games/memory/memory.css: APROVADO"
  - "src/repositories/contracts.ts: APROVADO"
  - "src/repositories/contracts/games.ts: APROVADO"
  - "src/repositories/postgres/PostgresRepository.ts: APROVADO"
  - "src/server/app.ts: APROVADO"
  - "src/server/db/schema.ts: APROVADO"
  - "src/server/gamification/card-game.ts: APROVADO"
  - "src/server/gamification/memory-service.ts: APROVADO"
  - "src/server/gamification/memory.ts: APROVADO"
  - "src/server/repositories/game-xp.ts: APROVADO"
  - "src/server/repositories/memory-finish.ts: APROVADO"
  - "src/server/repositories/memory-runs.ts: APROVADO"
  - "src/server/routes/memory-routes.ts: APROVADO"
  - "src/shared/games/games-copy.ts: APROVADO"
  - "src/shared/games/memory.ts: APROVADO"
  - "tests/client/memory-board.test.ts: APROVADO"
  - "tests/server/memory-economy.test.ts: APROVADO"
  - "tests/server/memory-routes.test.ts: APROVADO"
  - "tests/server/memory-scoring.test.ts: APROVADO"
---

# Parecer independente — Re-auditoria Entrega B: Jogo da Memória

- **Branch / HEAD revisado:** `feat/jogo-memoria` @ `667655e24b79f732643706dcf42ab2141b5fc99d` (commits `96d019b`, `da32332`, `3cb9bef`, `667655e`).
- **Base normativa:** `a8e9aecf9128ff1427c509be3f7cfdaf4db6786c` (main local); `origin/main` em `94418a53d697b0aab6cac2f4bf782f9642267f73`, sem push autorizado.
- **Fontes:** `specs/jogo-memoria.md`, `plans/jogo-memoria-plano.md`, `docs/adr/0020-jogo-da-memoria.md`, decisões Q1–Q8, `docs/deliveries/feat-jogo-memoria/MANIFESTO.md` e o parecer QA anterior (PENDENTE/BLOQUEANTE por P1).
- **Independência:** revisão somente leitura do código; não alterei código, spec, ADR, manifesto nem review anterior. A única escrita desta re-auditoria é este `REVIEW.md`.
- **Inventário:** `git diff a8e9aec..HEAD --name-status` retorna 30 entradas; o manifesto declara 29 arquivos e bate 1:1 com o diff excluído o próprio `MANIFESTO.md` (artefato de entrega). O gate `manifesto` já estava OK. Este parecer cobre todos os 29 arquivos declarados no manifesto.

## Resumo executivo

**APROVADO.** P0=0, P1=0, P2=0 abertos. O P1 bloqueante foi corrigido: `flipMemory` valida pares por `buildMemoryPairMap(secrets.map(toInput), run.seed)`, mapa determinístico por seed construído no servidor, sem uso de `publicCards()` com `cardId: ''`. O P2 de ordenação foi corrigido: `pgGetMemorySecrets` reidrata segredos na ordem de `questionIds` do run. Os testes de rota cobrem flip correto/incorreto, terceira carta, carta reutilizada, run de outro usuário, expiração, fonte omitida e fluxo completo start→8 flips→finish. A re-revisão obrigatória de `game-xp.ts` (Q5) confirma lock-first, soma UNION ALL das 3 tabelas na mesma janela UTC, replay sem XP e concessão de XP apenas no claim atômico. Arena/Trilha permaneceram verdes nos testes direcionados.

## Confirmação das correções

| Achado anterior | Status | Evidência |
|---|---|---|
| **P1 — `flipMemory` rejeitava toda virada válida** | **Corrigido** | `memory-service.ts` passou a usar `buildMemoryPairMap(secrets.map(toInput), run.seed)`. `memory.ts` expõe `buildMemoryPairMap`, constrói pares por `buildMemoryPairCards` + `shuffleBySeed(seed)` e indexa `cardIdFor(seed, index) -> {questionId, side}`. `flipMemory` rejeita ids ausentes do mapa, repetidos, usados ou quantidade != 2 antes de aceitar o par. `tests/server/memory-routes.test.ts` agora cobre flip correto, incorreto, 3ª carta (400), carta reutilizada (400), outro usuário (404), expiração (410) e fluxo completo com 8 pares. |
| **P2 — ordem de segredos não preservada** | **Corrigido** | `pgGetMemorySecrets` consulta por `inArray` e devolve via `byId` + `questionIds.flatMap(...)`, preservando a ordem do run. Isso mantém coerência do tabuleiro determinístico por seed em retomada/reconstrução. |
| **P2 — cobertura insuficiente de M4/M5/M11** | **Corrigido** | O teste de rotas cresceu para 244 linhas e inclui os cenários pedidos: correto/incorreto, 3ª carta, carta já usada, outro usuário, expiração, fonte omitida quando ausente, fluxo completo start→flips→finish com `matchedPairs 8`, `flips 8`, `replayed false`. |

## Re-revisão obrigatória `game-xp.ts` (Q5)

Arquivo auditado: `src/server/repositories/game-xp.ts` (53 linhas, ≤120). **Sem regressão identificada.**

- **Lock-first:** `dailyGameState` chama `await withDailyGameLock(executor, userId)` antes de consultar/somar. `withDailyGameLock` executa `pg_advisory_xact_lock(hashtext(${userId}))` como primeira instrução.
- **Soma global 3 tabelas:** `pgSumGameXpAwardedToday` soma `card_game_runs + trilha_runs + memory_runs` por `UNION ALL` dentro da mesma janela UTC (`dayBounds()`), filtrando `user_id`, `status='finished'`, `finished_at >= start` e `< end`.
- **Sem função paralela de teto:** a regra continua centralizada em `game-xp.ts`/`economy.ts`; Memória usa `dailyGameState` + `applyDailyCeiling`.
- **Replay sem XP:** `memory-finish.ts` faz claim atômico `UPDATE ... WHERE status='open' RETURNING`; se não reclamar, lê run original e devolve `memoryFinishResult(..., replayed: true, remaining)` sem creditar XP. O teste de rota confirma replay com mesmo `xpAwarded`.
- **Rollback sem XP:** `pgFinishMemoryRun` roda em transação; credita XP apenas após claim (`granted > 0` → `addXpAndCheckStreak`) e chama `evaluateAchievements` na mesma transação. Não observei caminho que credite XP fora do claim.
- **Sem regressão Arena/Trilha:** Arena e Trilha já consomem a mesma soma/lock; a suíte direcionada Arena+Trilha passou 24/24. O teste de economia da Memória confirma 90 (Arena+Trilha) + 30 Memória = 100, com `xpAwarded` concedido apenas até o teto restante.

## Confirmação por critério

| Critério | Status | Evidência / ressalva |
|---|---|---|
| Q1 Hub ativo, Bingo único "em breve", Arena default, sem query/hash | OK | `GamesHub.tsx` mantém estado interno; Memória ativa; Bingo desabilitado; textos em `games-copy.ts`. |
| Q2 `IMemoryRepository` em `contracts/games.ts`, reexport, 416/416 | OK | Contrato em `contracts/games.ts`; reexport em `contracts.ts` (416/416, desvio Q2 registrado). |
| Q3 8 questões approved distintas; pool <8 → 409 pt-BR | OK | `memory-service.ts` usa `pgCountGamePool`/`pgDrawGameQuestionIds` com `MEMORY_POOL_SIZE=8`; teste cobre 409. |
| Q4 UI trava 3ª virada e servidor rejeita | OK | `MemoryView.tsx` impede pick com `flipped.length >= 2`/`busy`; `MemoryBoard` desabilita carta aberta; `flipMemory` rejeita tamanho != 2, ids repetidos/usados/fora do mapa. Teste cobre 3ª carta e reutilização. |
| Q5 Teto global 100 XP/dia, lock-first, 3 tabelas | OK | `game-xp.ts` com `UNION ALL` das 3 tabelas e `pg_advisory_xact_lock` como primeira instrução em `dailyGameState`; `memory-finish.ts` usa `dailyGameState` dentro da transação antes do claim. Teste 90+30=100 passou. |
| Q6 Fonte lida do registro no servidor; omitir ausente; corpo ignorado | OK | `pgGetMemorySecrets` lê `question_sources` via join por `batchId`; `formatSource` omite vazio; payload `source` é ignorado; teste confirma ausência de `source` quando não há dado. |
| Q7 30 XP fixos no finish, score à parte | OK | `MEMORY_XP_PER_RUN=30`; `scoreMemory` reaproveita `scoreRun`; finish aplica teto global. |
| Q8 `memory_runs` própria, migração 0009 aditiva | OK | Migração cria apenas `memory_runs` + FK + índice; sem ALTER em tabelas existentes. |
| M1 16 cartas por seed | OK | `memory-scoring.test.ts` e geração determinística por seed. |
| M2 Sem gabarito no payload público | OK | Start não expõe `correctOption`, comentário, `questionId`, vínculo de par. |
| M3 `userId` só da sessão | OK | Rotas autenticadas; adapter ignora uid forjado; teste confirma posse. |
| M4 Par validado no servidor | OK | `buildMemoryPairMap` + `isMatchingPair` no servidor; teste cobre correto/incorreto. |
| M5 Flip atualiza estado | OK | `pgAdvanceMemoryRun` persiste respostas/flips/matchedPairs/wrongCount/maxCombo/score; teste verifica estado. |
| M6 Finish idempotente, replay sem XP | OK | Claim atômico `UPDATE...WHERE status='open' RETURNING`; replay testado. |
| M7 Expiração 30 min | OK | `isRunExpired` em start/flip/finish; teste cobre 410 em flip. |
| M8 Teto 30/100 com 3 jogos | OK | Teste de economia 90+30=100; lock-first/soma global revisados. |
| M9 Score separado, XP fixo | OK | `scoreMemory`/`scoreRun`; XP fixo 30. |
| M10 XP + achievements na mesma transação; rollback sem XP | OK por código | `memory-finish.ts` credita XP e chama `evaluateAchievements` na mesma transação após claim. Não há teste de rollback explícito novo para Memória, mas o padrão transacional está preservado. |
| M11 Sem endpoint público de gabarito; source só servidor | OK | Apenas subjects/start/flip/finish autenticados; segredos não expostos. |
| M12 Sem duplicação Arena/Trilha | OK | Reuso de `scoreRun`, `shuffleBySeed`, `createSeed`, `isRunExpired`, pool/subjects/game-xp. |
| V1–V5 UI | OK por inspeção estática | 4×4, estados completos, aria-live/alert, foco, reduced-motion, 320px, dark. Sem verificação em navegador real. |
| G1–G4 | OK | `typecheck`, `check`, `build`, `git diff --check`, manifest OK, testes direcionados verdes; sem deps/env novos; congelados Arena/Trilha sem diff. |

## Limites

| Arquivo | Linhas | Limite | Status |
|---|---:|---:|---|
| `src/server/routes/v1.ts` | 937 | 937 | OK (intocado) |
| `src/server/repositories/postgres.ts` | 2837 | delta 0 | OK (intocado) |
| `src/repositories/contracts.ts` | 416 | 415 registrado (Q2) | OK com desvio registrado |
| `src/server/repositories/game-xp.ts` | 53 | 120 | OK (auditado Q5) |
| `src/server/app.ts` | 520 | 600 | OK |
| `src/components/games/GamesHub.tsx` | 99 | 120 | OK |
| `src/shared/games/games-copy.ts` | 39 | 100 | OK |
| `src/server/db/schema.ts` | 678 | 700 | OK |
| `src/repositories/postgres/PostgresRepository.ts` | 681 | 700 | OK |
| `src/server/repositories/memory-runs.ts` | 227 | 300 | OK |
| `src/server/repositories/memory-finish.ts` | 50 | 300 | OK |
| `src/server/gamification/memory-service.ts` | 221 | 300 | OK |
| `src/server/gamification/memory.ts` | 113 | 120 | OK |
| `src/server/routes/memory-routes.ts` | 43 | 60 | OK |
| `src/components/games/memory/MemoryView.tsx` | 220 | 300 | OK |
| `src/components/games/memory/MemoryBoard.tsx` | 38 | 140 | OK |
| `src/components/games/memory/memory.css` | 95 | 180 | OK |
| `tests/server/memory-routes.test.ts` | 244 | 220 alvo manifesto / 300 teto global | OK (cresceu pelo fix; dentro do teto global) |
| `tests/server/memory-economy.test.ts` | 133 | 160 | OK |
| `tests/server/memory-scoring.test.ts` | 41 | 120 | OK |
| `tests/client/memory-board.test.ts` | 50 | 120 | OK |
| Congelados Arena/Trilha | 369/79/299/163 | congelados | OK (sem diff) |

Observação: `memory-runs.ts`, `memory-service.ts`, `memory.ts` e `memory-routes.test.ts` cresceram em relação ao manifesto original por causa do fix P1/P2; todos permanecem dentro dos tetos globais aplicáveis.

## Gates executados pelo revisor

| Comando | Resultado |
|---|---|
| `git diff --check a8e9aec..HEAD` | OK |
| `npm run typecheck` | OK |
| `npm run check` | OK (32 infos `useLiteralKeys` pré-existentes, sem erros novos) |
| `npm run build` | OK (aviso pré-existente de chunk > 500 kB) |
| `npm test -- tests/server/memory-scoring.test.ts tests/server/memory-routes.test.ts tests/server/memory-economy.test.ts tests/client/memory-board.test.ts tests/server/card-game-routes.test.ts tests/server/trilha-rules.test.ts tests/server/trilha-routes.test.ts tests/server/trilha-invariants.test.ts` | **8 arquivos / 38 testes aprovados** |
| `node scripts/agentic-gate.mjs review feat/jogo-memoria` | OK após este REVIEW |
| `npm run agent:check` | OK após este REVIEW |

## Não verificado

- Suíte `npm test` completa nesta re-auditoria; rodei as 4 suítes de Memória + 4 de Arena/Trilha (38 testes). Timeouts intermitentes PGlite não relacionados podem ocorrer na suíte completa, como já registrado anteriormente.
- Navegador real, acessibilidade por ferramenta (axe/Lighthouse/AT), comportamento mobile real.
- Concorrência real Postgres sob carga (lock/teto) além da prova hermética.
- Teste explícito de rollback de transação específico da Memória (o padrão transacional está correto no código).
- Provedores de IA e fluxos fora da Entrega B.

## Veredito

**APROVADO.** P0=0, P1=0, P2=0 abertos. Correções P1/P2 confirmadas; `game-xp.ts` re-revisado sem regressão aparente. Pode seguir para Security. Não fazer merge/push/tag/PR/GitHub sem autorização explícita.
