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
  - "tests/client/jogos-hub.test.ts: APROVADO"
  - "tests/client/memory-board.test.ts: APROVADO"
  - "tests/server/memory-economy.test.ts: APROVADO"
  - "tests/server/memory-routes.test.ts: APROVADO"
  - "tests/server/memory-scoring.test.ts: APROVADO"
---

# Parecer independente — Re-auditoria final Entrega B: Jogo da Memória

- **Branch / HEAD revisado:** `feat/jogo-memoria` @ `4b1ba3db88735cb54e9b01c7a2899152b5f288b7` (commits `96d019b`, `da32332`, `3cb9bef`, `667655e`, `4b1ba3d`).
- **Base normativa:** `a8e9aecf9128ff1427c509be3f7cfdaf4db6786c` (main local, Entrega A mesclada); `origin/main` em `94418a5`, sem push autorizado.
- **Fontes:** `specs/jogo-memoria.md` (146 linhas), `docs/adr/0020-jogo-da-memoria.md` (41 linhas), decisões Q1–Q8 do Arquiteto, `docs/deliveries/feat-jogo-memoria/MANIFESTO.md`, pareceres anteriores de QA e Security.
- **Independência:** auditoria somente leitura do **código** (não dos relatórios). Não alterei código, spec, ADR, manifesto nem review anterior; a única escrita é este `REVIEW.md`. Nenhum commit além do próprio parecer; sem merge, push, tag, rebase ou GitHub.
- **Inventário:** `git diff --name-only a8e9aec..HEAD` retorna **32 entradas**; descontados os artefatos de entrega (`MANIFESTO.md`, `REVIEW.md`) sobram **30 arquivos**, exatamente os 30 declarados em `arquivos_alterados`. O gate `manifesto` retorna `OK` (1:1, sem faltando nem sobrando). Observação: a instrução de tarefa citava “34 arquivos”; o manifesto real, já validado pelo gate, declara 30 — este parecer cobre os 30.

## Resumo executivo

**APROVADO.** P0=0, P1=0, P2=0 abertos.

Os dois P1 do Security permanecem corrigidos e confirmados no código, e os três P1 apontados pelo QA foram corrigidos em `4b1ba3d` e verificados aqui lendo o código-fonte e reexecutando os gates. A árvore está limpa (`git status --porcelain` vazio), `biome check .` retorna exit 0 e a suíte completa passa **47/47 arquivos e 301/301 testes** quando o `testTimeout` do PGlite não é atingido. A re-revisão obrigatória de `game-xp.ts` (Q5) não encontrou regressão.

## Confirmação dos P1 do Security (mantidos)

| Achado Security | Status | Evidência no código |
|---|---|---|
| **P1 — par errado “queimava” as cartas** | **Corrigido** | `src/server/gamification/memory-service.ts:159-163`: `used` é `new Set(run.answers.filter((answer) => answer.correct).flatMap(...))`. Só cartas de pares **corretos** entram no conjunto de exclusão. O erro grava `correct:false` e `questionId:null` (`memory-service.ts:183-190`), incrementa `flips`/`wrongCount` (`:199-201`) e não marca `matchedPairs`. As cartas do par errado seguem válidas e a partida alcança 8 pares no teste de fluxo. |
| **P1 — fonte nunca presente (join de um salto)** | **Corrigido** | `src/server/repositories/memory-runs.ts:170-171`: dois saltos reais — `leftJoin(questionBatchesTable, eq(questionsTable.batchId, questionBatchesTable.id))` e `leftJoin(questionSourcesTable, eq(questionBatchesTable.sourceId, questionSourcesTable.id))`. Isso espelha o schema (`schema.ts:181` `questions.batch_id → question_batches.id`; `schema.ts:114` `question_batches.source_id → question_sources.id`). `sourceOf()` (`memory-runs.ts:140-153`) devolve a fonte real; `formatSource()` (`memory.ts:20-28`) só monta a string quando há dado. O `source` enviado pelo cliente é ignorado (payload só carrega `cardIds` em `memory-service.ts`). Fonte nula é omitida. O teste positivo confirma `CF/88 · STF · 1988`. |

## Confirmação dos 3 P1 do QA (corrigidos em `4b1ba3d`)

| Achado QA | Status | Evidência no código |
|---|---|---|
| **P1 1/3 — import de linha longa rejeitado pelo Biome** | **Corrigido** | `memory-runs.ts:5-10` agora importa em multilinha (`memoryRunsTable`, `questionBatchesTable`, `questionSourcesTable`, `questionsTable`). `npx biome check .` → **exit 0**, “Found 32 infos” (todas `useLiteralKeys` pré-existentes, desnecessárias ao escopo) e **zero erros de formatação**. Nenhum `Found N error` no log. |
| **P1 2/3 — teste de flip não determinístico** | **Corrigido** | `tests/server/memory-routes.test.ts:159-181`: o teste deriva o par pelo **número da questão** (`numberOf` = segundo token de “Enunciado N”/“Resposta N”), escolhe `otherStatement` com número **diferente** do enunciado e `wrongAnswer` com número diferente **tanto** do enunciado quanto do `otherStatement`. Isso garante par errado por construção, independente da seed. Reproduzi o caso antigo (14,2% de seeds davam par correto) e o novo: **10/10 execuções isoladas verdes**, 0 falhas. |
| **P1 3/3 — suíte completa quebrada pelo hub desatualizado** | **Corrigido** | `tests/client/jogos-hub.test.ts:42-44` agora exige `GAMES_COPY.memoria.hint` **sem** “Em breve” e **com** “30 XP”, e só `GAMES_COPY.bingo.hint` com “Em breve” — coerente com `games-copy.ts:13-14`. O teste `H4` passa; suíte completa verde. |

Confirmei também a remoção do resíduo morto: `grep -rn "publicCards\|MemoryPublicCard" src tests` não retorna nada.

## Re-revisão obrigatória `game-xp.ts` (Q5)

Arquivo: `src/server/repositories/game-xp.ts` (**53 linhas**, limite ≤120). **Sem regressão.**

- **Lock-first:** `dailyGameState()` (`:47-54`) executa `await withDailyGameLock(executor, userId)` como primeira instrução; `withDailyGameLock()` (`:10-12`) executa `select pg_advisory_xact_lock(hashtext(${userId}))`. A soma só ocorre depois do lock.
- **Teto global 100 XP somando 3 tabelas:** `pgSumGameXpAwardedToday()` (`:24-45`) faz `select coalesce(sum(xp_awarded),0)::int from (card_game_runs UNION ALL trilha_runs UNION ALL memory_runs)` com o filtro único `xpWindow` (user, `status='finished'`, janela UTC de `dayBounds()`). Uma leitura por finish, sem regra de teto duplicada.
- **Aplicação do teto:** `applyDailyCeiling(xp, alreadyAwardedToday)` em `economy.ts:9-16` limita ao `MAX_XP_PER_DAY` e devolve `remaining`. Memória usa `MEMORY_XP_PER_RUN=30` no finish.
- **Lock na primeira instrução do finish:** `memory-finish.ts:26` chama `dailyGameState(tx, userId)` como primeira instrução da `executor.transaction(...)`, antes de qualquer leitura da run.
- **Replay sem XP:** claim atômico `UPDATE ... WHERE status='open' RETURNING` (`memory-finish.ts:33-38`). Run já finalizada cai no ramo `run.status !== 'open'` (`:28-30`) ou em `!claimed` (`:39-44`) e devolve `memoryFinishResult(..., replayed: true, ...)` **sem** creditar XP. Teste `ignora userId forjado e replay não dá XP` confirma `again.replayed === true` e `xpAwarded` idêntico ao primeiro.
- **Rollback sem XP órfão:** XP (`addXpAndCheckStreak`, `:42`) e `evaluateAchievements` (`:45`) ocorrem dentro da mesma transação, **após** o claim; qualquer falha reverte run e XP juntos. Nenhum caminho credita XP fora do claim.
- **Sem regressão Arena/Trilha:** os quatro arquivos congelados (`trilha-service.ts`, `trilha-runs.ts`, `card-game-runs.ts`) **não aparecem** no diff `a8e9aec..HEAD`. Ambos os serviços continuam usando `dailyGameState` (mesmo lock/soma). Suítes de Arena/Trilha verdes (29 testes direcionados, incluindo `jogos-hub`). O teste de economia da Memória prova 90 (Arena+Trilha) + 30 Memória = 100 com `xpAwarded: 10` e `xpRemainingToday: 0`.

## Cobertura dos testes de flip e fluxo

`tests/server/memory-routes.test.ts` (280 linhas, 7 casos) cobre:

| Cenário exigido | Onde | Verificação |
|---|---|---|
| Start sem gabarito (16 cartas) | `:119-128` | 16 cartas, sem `correctOption`, sem comentário, sem `questionId` |
| Sessão ausente / runId inválido / pool <8 (409) | `:129-142` | 401, 404, 409 com `MEMORY_MESSAGES` |
| `userId` forjado ignorado + replay sem XP | `:143-157` | run pertence à sessão; `replayed:true` |
| Flip **correto** | `:159-197` | `correct:true`, `matchedPairs:1`, `flips:1` |
| Flip **incorreto** | `:185-188` | `correct:false`, `matchedPairs` inalterado, `flips:2` |
| **3ª carta** rejeitada | `:190-193` | 400 `invalid_flip` |
| **Carta usada** rejeitada | `:208-212` | 400 `invalid_flip` |
| **Par errado pode ser revirado** | `:199-206` | 200 `correct:false` na repetição |
| **Fonte positiva** na carta de resposta | `:220-229` | `CF/88 · STF · 1988`, só em `side==='answer'`, sem `correctOption` |
| **Outro usuário** (404) e **expiração** (410) | `:231-251` | 404 e 410 `expired` |
| **Fonte ausente omitida** | `:253-262` | `source` `undefined` |
| **Fluxo completo 8 pares** | `:262-278` | `matchedPairs:8`, `flips:8`, `replayed:false` |

`tests/server/memory-scoring.test.ts` cobre geração determinística por seed (16 cartas), seeds diferentes → ordens diferentes e `scoreRun` + fonte vazia omitida. `tests/server/memory-economy.test.ts` cobre o teto 90+30=100. `tests/client/memory-board.test.ts` cobre hub ativo, contrato do adapter, aria-live/alert e CSS responsivo/dark.

## Critérios da spec

| Critério | Status | Evidência |
|---|---|---|
| M1 — 16 cartas, 8 pares, sem gabarito | OK | `buildMemoryCards` + teste de start |
| M2 — seed determinística | OK | `memory-scoring.test.ts` |
| M3 — `userId` só da sessão | OK | `requireAuth` + teste de `userId` forjado |
| M4 — par validado no servidor | OK | `buildMemoryPairMap`/`isMatchingPair` |
| M5 — flip atualiza estado | OK | `pgAdvanceMemoryRun` + asserts de estado |
| M6 — finish idempotente, replay sem XP | OK | claim + teste de replay |
| M7 — expiração 30 min (410) | OK | `isRunExpired` + teste |
| M8 — teto 30/100 com 3 jogos | OK | teste de economia + Q5 acima |
| M9 — score separado, XP fixo 30 | OK | `scoreMemory`/`MEMORY_XP_PER_RUN` |
| M10 — XP+achievements na mesma transação | OK por código | `memory-finish.ts:42-45` |
| M11 — sem endpoint de gabarito | OK | rotas autenticadas; segredos só no servidor |
| M12 — sem duplicação Arena/Trilha | OK | `shuffleBySeed` extraído em `card-game.ts` e reusado |
| Q1 — hub ativo, Bingo “em breve”, Arena default | OK | `GamesHub.tsx` + testes |
| Q2 — `IMemoryRepository` em `contracts/games.ts` com reexport | OK | `contracts.ts:412-415`, `contracts/games.ts:27-34` |
| Q3 — pool 8 distintas, <8 → 409 pt-BR | OK | `MEMORY_POOL_SIZE` + teste 409 |
| Q4 — UI e servidor barram 3ª virada | OK | `MemoryView`/`MemoryBoard` + 400 |
| Q6 — fonte do registro; cliente ignorado; omitir ausente | OK | join de dois saltos + testes |
| Q7 — 30 XP fixos no finish | OK | `MEMORY_XP_PER_RUN` |
| Q8 — `memory_runs` própria na 0009, aditiva | OK | `0009_memory_runs.sql` só CREATE TABLE/FK/índice |
| V1–V5 UI | OK por inspeção estática | 4×4, aria-live/alert, foco, reduced-motion, 320px, dark |

## Limites

| Arquivo | Linhas | Limite | Status |
|---|---:|---:|---|
| `src/server/routes/v1.ts` | 937 | 937 | OK (intocado) |
| `src/server/repositories/postgres.ts` | 2837 | delta 0 | OK (sem diff no range) |
| `src/repositories/contracts.ts` | 416 | 416 (desvio Q2 registrado) | OK |
| `src/server/repositories/game-xp.ts` | 53 | 120 | OK |
| `src/server/repositories/memory-runs.ts` | 205 | 300 | OK |
| `src/server/gamification/memory-service.ts` | 226 | 300 | OK |
| `src/components/games/memory/MemoryView.tsx` | 220 | 300 | OK |
| `src/server/gamification/memory.ts` | 113 | 120 | OK |
| `src/server/repositories/memory-finish.ts` | 50 | 300 | OK |
| `src/server/app.ts` | 520 | 600 | OK |
| `src/server/db/schema.ts` | 678 | 700 | OK |
| `src/repositories/postgres/PostgresRepository.ts` | 681 | 700 | OK |
| `src/server/routes/memory-routes.ts` | 43 | 60 | OK |
| `src/components/games/GamesHub.tsx` | 99 | 120 | OK |
| `src/components/games/memory/MemoryBoard.tsx` | 38 | 140 | OK |
| `src/components/games/memory/memory.css` | 95 | 180 | OK |
| `src/shared/games/games-copy.ts` | 39 | 100 | OK |
| `tests/server/memory-routes.test.ts` | 280 | 300 teto global | OK |
| `tests/server/memory-economy.test.ts` | 126 | 160 | OK |
| `tests/server/memory-scoring.test.ts` | 41 | 120 | OK |
| `tests/client/memory-board.test.ts` | 50 | 120 | OK |
| `tests/client/jogos-hub.test.ts` | 95 | — | OK |
| `drizzle/meta/0009_snapshot.json` | 3594 | artefato gerado (isento) | OK |
| Congelados Arena/Trilha | sem diff | congelados | OK |

## Gates executados pelo revisor

| Comando | Resultado |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm run check` (`biome check .`) | **exit 0**, 0 erros (32 infos `useLiteralKeys` pré-existentes) |
| `npm run build` | **exit 0** |
| `git diff --check a8e9aec..HEAD` | **exit 0** (sem whitespace) |
| `git status --porcelain` | vazio (árvore limpa em `4b1ba3d`) |
| `node scripts/agentic-gate.mjs manifesto feat/jogo-memoria` | **OK** (30 declarados = 30 no diff) |
| `npm run agent:check` | **OK** após este REVIEW |
| Suítes focadas Memória (4 arquivos) | 3× **15/15** verde |
| `memory-routes.test.ts` isolado | **10/10** execuções verdes (determinismo do flip) |
| Suítes Arena + Trilha + hub (5 arquivos) | **29/29** verde |
| Suíte completa `npm test` | 47 arquivos / 301 testes — 300/301 em rodadas com `testTimeout` padrão (5 s), **301/301 com `--testTimeout=30000`** |

**Sobre o timeout intermitente:** observei o `TestTimeoutError` de 5 s em `tests/server/question-scale-schema.test.ts` e, em outra rodada, em `tests/server/question-ingestion.test.ts`. Ambos os arquivos **não foram tocados** pela entrega (`git diff a8e9aec..HEAD -- <arquivo>` vazio) e passam **6/6 isolados** em 3 execuções cada. Com `--testTimeout=30000` a suíte fecha **47/47 e 301/301**. É flake de inicialização do PGlite sob paralelismo, de infraestrutura de teste, não regressão de código — mesma classe já reportada nas entregas anteriores.

## Não verificado

- Navegador real, acessibilidade por ferramenta (axe/Lighthouse/AT), comportamento em mobile físico.
- Concorrência real em Postgres sob carga: o lock `pg_advisory_xact_lock` e o teto foram verificados por leitura de código e pela prova hermética do PGlite, não por teste de estresse concorrente.
- Teste de rollback explícito de falha no meio da transação da Memória (o padrão transacional está correto no código, mas não há caso que force o rollback).
- Provedores de IA e fluxos fora do escopo da Entrega B.
- Nada foi publicado: `origin/main` segue em `94418a5`.

## Veredito

**APROVADO.** P0=0, P1=0, P2=0 abertos. Os dois P1 do Security e os três P1 do QA estão corrigidos e confirmados no código (não apenas no relato); `game-xp.ts` re-revisado sem regressão; limites e gates dentro do contrato; suíte completa verde quando o flake de PGlite não incide. Pode seguir para reavaliação do Security e, aprovado lá, para o merge local. Sem merge/push/tag/PR/GitHub sem autorização explícita.
