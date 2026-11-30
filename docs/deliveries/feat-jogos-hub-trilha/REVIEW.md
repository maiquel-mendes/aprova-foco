---
revisor: qa
autor: developer
branch: feat/jogos-hub-trilha
base: d9a43fd
resultado: APROVADO
veredito_por_arquivo:
  - "docs/adr/0019-hub-de-jogos-e-trilha.md: APROVADO"
  - "docs/adr/README.md: APROVADO"
  - "drizzle/0008_trilha_runs.sql: APROVADO"
  - "drizzle/meta/0008_snapshot.json: APROVADO"
  - "drizzle/meta/_journal.json: APROVADO"
  - "specs/jogos-hub-fase3.md: APROVADO"
  - "src/App.tsx: APROVADO"
  - "src/components/games/games.css: APROVADO"
  - "src/components/games/GamesHub.tsx: APROVADO"
  - "src/components/games/SubjectPicker.tsx: APROVADO"
  - "src/components/games/trilha/TrilhaBoard.tsx: APROVADO"
  - "src/components/games/trilha/trilha.css: APROVADO"
  - "src/components/games/trilha/TrilhaView.tsx: APROVADO"
  - "src/repositories/contracts/games.ts: APROVADO"
  - "src/repositories/contracts.ts: APROVADO"
  - "src/repositories/postgres/PostgresRepository.ts: APROVADO"
  - "src/server/app.ts: APROVADO"
  - "src/server/db/schema.ts: APROVADO"
  - "src/server/gamification/card-game-service.ts: APROVADO"
  - "src/server/gamification/card-game.ts: APROVADO"
  - "src/server/gamification/economy.ts: APROVADO"
  - "src/server/gamification/trilha-service.ts: APROVADO"
  - "src/server/gamification/trilha.ts: APROVADO"
  - "src/server/repositories/arena-pool-query.ts: APROVADO"
  - "src/server/repositories/card-game-runs.ts: APROVADO"
  - "src/server/repositories/game-pool-query.ts: APROVADO"
  - "src/server/repositories/game-subjects-query.ts: APROVADO"
  - "src/server/repositories/game-xp.ts: APROVADO"
  - "src/server/repositories/trilha-runs.ts: APROVADO"
  - "src/server/routes/helpers/arena-params.ts: APROVADO"
  - "src/server/routes/helpers/game-run-params.ts: APROVADO"
  - "src/server/routes/trilha-routes.ts: APROVADO"
  - "src/shared/games/games-copy.ts: APROVADO"
  - "src/shared/games/trilha.ts: APROVADO"
  - "tests/client/jogos-hub.test.ts: APROVADO"
  - "tests/server/trilha-invariants.test.ts: APROVADO"
  - "tests/server/trilha-routes.test.ts: APROVADO"
  - "tests/server/trilha-rules.test.ts: APROVADO"
---

# Parecer independente — Entrega A: Hub de Jogos + Trilha do Concurso

- **Branch / HEAD revisado:** `feat/jogos-hub-trilha` @ `330474b7c2f43aed2f35e7ca6bfbd63e9b8bb24e` (commits `b9a2169`, `dbf2f0a`, `f5fe263`, `330474b`).
- **Base normativa:** `d9a43fd1300e53fc7915965096e1e66a3541c0a5` (main local); `origin/main` em `94418a53d697b0aab6cac2f4bf782f9642267f73`, sem push autorizado.
- **Fontes:** `specs/jogos-hub-fase3.md`, `plans/jogos-hub-fase3-plano.md`, `docs/adr/0019-hub-de-jogos-e-trilha.md`, decisões Q1–Q7 do Arquiteto e `docs/deliveries/feat-jogos-hub-trilha/MANIFESTO.md`.
- **Independência:** não participei da autoria; não alterei código, spec, ADR, plano, manifesto nem parecer anterior. Revisão somente leitura; a única escrita nesta entrega é este `REVIEW.md`.
- **Inventário:** `git diff d9a43fd..HEAD --name-only` retorna 39 entradas; descontado o próprio manifesto (artefato isento pelo gate), restam **38 arquivos**, idênticos 1:1 ao `arquivos_alterados` do manifesto. `git status -sb` limpo antes da escrita deste parecer; `git diff`/untracked vazios.

## Verificações executadas pelo revisor

| Comando | Resultado |
|---|---|
| `git diff --check d9a43fd..HEAD` | EXIT 0, sem whitespace |
| `npm run typecheck` | EXIT 0 |
| `npm run check` | EXIT 0 (32 infos `useLiteralKeys` pré-existentes, nenhuma neste diff) |
| `npm test` | **43 arquivos / 286 testes aprovados** em uma rodada limpa, sem timeouts |
| `npm test -- tests/server/card-game-routes.test.ts` | 1 arquivo / 9 testes aprovados |
| `npm test -- tests/server/trilha-{routes,rules,invariants}.test.ts tests/client/jogos-hub.test.ts` | 4 arquivos / 20 testes aprovados |
| `npm run build` | EXIT 0 (apenas aviso pré-existente de chunk > 500 kB) |
| `node scripts/agentic-gate.mjs branch` / `invariants` / `manifesto` | OK nos três modos |
| `npm run agent:check` | OK após a emissão deste parecer (antes: falha apenas por `REVIEW.md` ausente) |

`wc -l` conferido: `v1.ts` 937/937 (diff vazio), `contracts.ts` 415/415 (+2 por reexport), `postgres.ts` 2837 (delta 0, diff vazio), `App.tsx` 549/556, `card-game-routes.test.ts` 369/369 (diff vazio), `shared/gamification/arena.ts` e `components/arena/CardGameView.tsx` intocados. `economy.ts` 22, `game-pool-query.ts` 103, `game-xp.ts` 58, `game-subjects-query.ts` 17, `trilha.ts` 141, `trilha-runs.ts` 177, `trilha-service.ts` 268, `trilha-routes.ts` 44, `GamesHub.tsx` 96, `SubjectPicker.tsx` 38, `TrilhaView.tsx` 202, testes novos 299/163/79/94. Nenhum arquivo novo/modificado acima de 300 linhas, exceto `drizzle/meta/0008_snapshot.json` (3435, artefato gerado; `0007` tem 3258). `package.json`, lockfile, `.env.example` e `compose.yaml` sem alteração.

## Confirmação por critério

### Bloco H — Hub
- **H1:** `App.tsx` troca `'arena'` por `'games'` no tipo, na nav (`label: 'Jogos'`, ícone `Crown` já existente) e no render (`<GamesHub uid=… />`); `GamesHub` mostra Arena e Trilha habilitadas e Memória/Bingo desabilitados com "Em breve — Entrega B/C" em pt-BR. Teste `jogos-hub.test.ts` verifica as quatro condições por leitura de fonte.
- **H2:** `CardGameView` é importado **uma única vez**, dentro de `GamesHub`; nenhuma duplicação da Arena. Diferenças na Arena são apenas troca de imports para o pool comum e delegação do teto/lock: regras puras (`scoreRun`, `validateAnswers`, `createSeed`, `isRunExpired`), contrato `shared/gamification/arena.ts`, componentes de `arena/**` e os 369/369 testes da Arena estão intactos; suíte específica 9/9 verde.
- **H3:** não há router na aplicação; conforme Q1/ADR-0019, o atalho antigo deixa de existir como item órfão e qualquer entrada pela seção de jogos abre a Arena como aba inicial (`useState<Game>('arena')`), sem 404.
- **H4:** cards com `role="tablist"`/`role="tab"`, `aria-selected`, `aria-current`, `aria-disabled` e `disabled`; estados de carregamento (`aria-live="polite"`), erro (`role="alert"` + retry) e vazio em pt-BR; `.dark .games-hub`, `:focus-visible`, `@media (max-width: 400px)` e `prefers-reduced-motion` presentes no CSS.

### Bloco S — Seletor
- **S1:** `SubjectPicker` usa `value ?? ''` com `<option value="">Aleatório — todas as disciplinas</option>`; no servidor, `subject: null` não acrescenta cláusula em `approvedPool`, cobrindo todas as disciplinas aprovadas.
- **S2:** `pgDrawGameQuestionIds` aplica `${subject} = ${subject}` em `start`/cada casa; teste de rotas confirma que todas as questões sorteadas são da disciplina escolhida e que o mesmo `seed` + `salt: 'm:1'` reproduz o id.
- **S3:** `startTrilha` verifica `pgCountGamePool(subject) < MIN_POOL` **antes** de criar a run e lança `TrilhaError('empty_pool')` → HTTP 409 com `TRILHA_MESSAGES.emptyPool` ("São necessárias pelo menos 5 questões aprovadas…"); `TrilhaView` rendered o estado `empty` com essa mensagem. Teste de rotas cobre o 409 pt-BR.

### Bloco T — Trilha (servidor)
- **T1:** `start` grava apenas `questionIds: [questionId]` e devolve `runId`, `seed`, 25 `tiles` com tipos calibrados e a questão da casa 1 via `toQuestion()` — que produz somente `questionId/code/subject/topic/statement/options`. Teste confirma ausência de `correctOption`, `commentary` e do texto do comentário em todo o JSON.
- **T2:** `answerTrilha` recalcula o movimento no servidor com `moveOnTile`, grava a resposta com `UPDATE … WHERE status='open' RETURNING` e hidrata a próxima casa também sem gabarito; teste confirma posição 2 e `next` público.
- **T3:** `WRONG_STEP = -1` e `Math.max(1, position + WRONG_STEP)`; testes puros e de rota confirmam recuo de 2→1 e permanência na casa 1.
- **T4:** casa `escada` com acerto devolve `bonusPending: true` e a questão bônus em `bonus` (`next: null`); acerto da bônus leva ao `target` e erro não sobe. `start` reabre a bônus pendente — coberto em `trilha-invariants.test.ts`.
- **T5:** casa `cobra` com erro move ao `target` e marca `eliminated: true`; acerto segue normal. Constantes `SNAKES` 18→5 e 21→9.
- **T6:** `pgDrawGameQuestionIds` ordena por `md5(id::text || seed || salt)` sobre `DISTINCT ON (coalesce(canonicalKey, id::text))`, com `salt` por casa (`m:<pos>`/`b:<pos>`) e `LIMIT 1` por casa; teste reproduz o sorteado com a mesma seed.
- **T7:** `pgFinishTrilhaRun` recalcula `scoreTrilha(run.answers)`, usa claim atômico `UPDATE … WHERE status='open' RETURNING` e, no replay, devolve o resultado gravado com `replayed: true` sem chamar `addXpAndCheckStreak`. Run `open` com >30 min é expirada e responde 410 em pt-BR; testes cobrem replay sem XP e expiração.
- **T8:** `scoreTrilha` reusa `scoreRun` (teto `MAX_XP_PER_RUN = 60`) e `applyDailyCeiling` calcula o teto global; `pgSumGameXpAwardedToday` soma `card_game_runs.xpAwarded + trilha_runs.xpAwarded` na janela UTC de `dayBounds()`, sob `pg_advisory_xact_lock(hashtext(userId))` como **primeira instrução** de `dailyGameState` na transação de finish de ambos os jogos. Teste hermético 60 (Arena) + 40 (Trilha) = 100 com `xpRemainingToday: 0` e `users.xp = 100`; nenhum teto por jogo foi introduzido.
- **T9:** `addXpAndCheckStreak(userId, granted, tx)` e `evaluateAchievements(userId, event, tx)` usam o mesmo `tx`; teste com avaliador forçado a falhar verifica rollback da run (`open`, `xpAwarded = 0`) e do usuário (`xp = 0`). Evento `card_game_score` é no-op confirmado em `evaluator.ts` (`return false`), sem mexer em `catalog.ts`.
- **T10:** as quatro rotas usam `requireAuth` e `req.user!.uid`; `uid` do corpo é ignorado no adapter (`_uid`) e no servidor; teste confirma 401 sem sessão, `userId` forjado ignorado e 404 pt-BR para `runId` inválido via `gameRunId()`.
- **T11:** migração `0008` **aditiva**: cria somente `trilha_runs` (FK cascade para `users`, índice `(finished_at, user_id)`), sem `ALTER` em tabelas existentes; schema Drizzle e journal/snapshot coerentes; gate `invariants` OK e PGlite aplica o schema nos testes.
- **T12:** contratos em `contracts/games.ts` + reexport (+2 linhas em `contracts.ts`), `apiFetch` no adapter, regras puras em `trilha.ts` sem import de Drizzle/Express/`getPgDb`, e reuso por import de pool/seed/score/lock/soma/UUID; limites de linha medidos acima, todos atendidos (ressalva documentada de `TrilhaView` 202 < 300).

### Bloco V — Visual
- **V1:** `TrilhaBoard` gera grade serpenteante 5×5 em CSS puro (`repeat(5, minmax(0, 1fr))`), casas numeradas, glifos `↗`/`↘` para escada/cobra, peão `♟` posicionado por linha/coluna com `transition: left/top 260ms`; sem lib ou imagem externa.
- **V2:** `feedback()` distingue acerto, erro, bônus e eliminação com textos de `TRILHA_UI_COPY`/`TRILHA_MESSAGES`, exibidos em `aria-live="polite"` sobre a questão.
- **V3:** fases `lobby → playing → result → error → empty` completas, incluindo `score`, `xpAwarded`, `xpRemainingToday`, teto zerado ("Teto de hoje atingido…"), expiração e retry; tudo pt-BR centralizado.
- **V4:** `fieldset` com `aria-label` no tabuleiro, peão com `role="img"`/`aria-label`, `:focus-visible`, `aria-live` na questão e no resultado, `role="alert"` no erro, dark mode, layout em coluna abaixo de 640px e `prefers-reduced-motion` desligando transições.
- **V5:** suíte completa 286/286 verde; nenhum arquivo de questões/simulados/PDF alterado; o único toque em arquivos da Arena é reexport/impressão de tipos, com os 9 testes congelados aprovados.

### Bloco G — Entrega
- **G1:** gates `branch`, `invariants`, `manifesto` e, com este parecer, `agent:check` verdes; diff contém exatamente os 38 arquivos do manifesto; artefatos em `docs/deliveries/`; nenhum merge/push/tag/PR/GitHub realizado nesta revisão.
- **G2:** quatro arquivos de teste novos e herméticos (PGlite em memória, servidor efêmero, auth mockada, sem rede ou segredos reais); `card-game-routes.test.ts` permanece 369/369.
- **G3:** `package.json`, lockfiles, `.env.example` e `compose.yaml` inalterados; nenhuma dependência/env nova.

## Veredito por arquivo

| Arquivo | Veredito | Justificativa |
|---|---|---|
| `docs/adr/0019-hub-de-jogos-e-trilha.md` | APROVADO | Registra Q1–Q7, reuso e limites; coerente com spec/plano e com o código entregue (exceto a ressalva P2-3 sobre o item 7). |
| `docs/adr/README.md` | APROVADO | ADR-0019 indexada com status Proposto e data corretos; nenhuma entrada duplicada. |
| `drizzle/0008_trilha_runs.sql` | APROVADO | Aditiva; uma tabela nova, FK cascade e índice `(finished_at, user_id)`; nenhuma alteração em tabelas existentes. |
| `drizzle/meta/0008_snapshot.json` | APROVADO | Artefato gerado coerente com o schema (3435 linhas; comparável ao 0007). |
| `drizzle/meta/_journal.json` | APROVADO | Entrada `idx: 8`, `tag: 0008_trilha_runs`, sequência e formato preservados. |
| `specs/jogos-hub-fase3.md` | APROVADO | Spec do PM com H/S/T/V/G e decisões em aberto Q1–Q7; sem edição após a aprovação. |
| `src/App.tsx` | APROVADO | Quatro trocas de uma linha, 549/556; sem item `arena` órfão e sem lógica de jogo no shell. |
| `src/components/games/games.css` | APROVADO | Tokens próprios, dark mode, foco, 320px e reduced-motion; sem lib externa. |
| `src/components/games/GamesHub.tsx` | APROVADO | Dono único da entrada dos jogos; Arena default, placeholders desabilitados, estados de loading/erro com retry. |
| `src/components/games/SubjectPicker.tsx` | APROVADO | "Aleatório" default, lista viva do repositório, sem lista fixa duplicada. |
| `src/components/games/trilha/TrilhaBoard.tsx` | APROVADO | Tabuleiro 5×5 serpenteante, peão e marcadores acessíveis. |
| `src/components/games/trilha/trilha.css` | APROVADO | Layout responsivo, feedback, dark mode e reduced-motion. |
| `src/components/games/trilha/TrilhaView.tsx` | APROVADO | Orquestração de UI sem regra de negócio; estados completos e `aria-live`. |
| `src/repositories/contracts/games.ts` | APROVADO | `ITrilhaRepository` tipado; `uid` resolvido pela sessão, nunca pelo corpo. |
| `src/repositories/contracts.ts` | APROVADO | +2 linhas (import de tipo e propriedade), exatamente 415/415. |
| `src/repositories/postgres/PostgresRepository.ts` | APROVADO | Adapter via `apiFetch` com `encodeURIComponent(runId)`; `_uid` ignorado por design. |
| `src/server/app.ts` | APROVADO | +1 `app.use` para o router da Trilha antes do router legado; sem duplicação de middlewares. |
| `src/server/db/schema.ts` | APROVADO | `trilhaRunsTable` tipada a partir de `shared/games/trilha.ts`; índice e FK corretos. |
| `src/server/gamification/card-game-service.ts` | APROVADO | Apenas troca de imports para o pool comum e a soma global; contrato da Arena preservado. |
| `src/server/gamification/card-game.ts` | APROVADO | Economia movida para `economy.ts` e reexportada; `scoreRun`/`validateAnswers` intactos. |
| `src/server/gamification/economy.ts` | APROVADO | Módulo puro com constantes, `applyDailyCeiling` e `dayBounds`; sem Drizzle/Express. |
| `src/server/gamification/trilha-service.ts` | APROVADO | Transações de start/answer, gabarito lido só no servidor, erros 400/404/409/410 em pt-BR. |
| `src/server/gamification/trilha.ts` | APROVADO | Regras puras e determinísticas; `scoreTrilha` reaproveita `scoreRun` da Arena. |
| `src/server/repositories/arena-pool-query.ts` | APROVADO | Shim de compatibilidade; nenhuma query duplicada. |
| `src/server/repositories/card-game-runs.ts` | APROVADO | −35 linhas: lock/soma delegados a `game-xp.ts`; claim, replay e transação da Arena intactos. |
| `src/server/repositories/game-pool-query.ts` | APROVADO | Pool único com `DISTINCT ON`, gabarito válido, filtro de disciplina e `md5(id||seed||salt)`; 103 linhas. |
| `src/server/repositories/game-subjects-query.ts` | APROVADO | Lista de disciplinas derivada do pool aprovado; 17 linhas. |
| `src/server/repositories/game-xp.ts` | APROVADO | Soma global Arena+Trilha e lock como primeira instrução de `dailyGameState`. |
| `src/server/repositories/trilha-runs.ts` | APROVADO | Persistência transacional, claim por `UPDATE…RETURNING`, expiração e XP inside tx; 177 linhas. |
| `src/server/routes/helpers/arena-params.ts` | APROVADO | Shim de compatibilidade; API da Arena inalterada. |
| `src/server/routes/helpers/game-run-params.ts` | APROVADO | Validação UUID compartilhada; erro de domínio escolhido por quem chama. |
| `src/server/routes/trilha-routes.ts` | APROVADO | Quatro rotas finas, `requireAuth`, `req.user!.uid`, tradução única de erros. |
| `src/shared/games/games-copy.ts` | APROVADO | Fonte única de textos pt-BR do hub e da Trilha. |
| `src/shared/games/trilha.ts` | APROVADO | Contrato cliente/servidor sem campo de gabarito; mensagens normativas centralizadas. |
| `tests/client/jogos-hub.test.ts` | APROVADO | 94 linhas; verifica H1/H3/H4/S1/S2/V3/V4/T12/G2 sem navegador. |
| `tests/server/trilha-invariants.test.ts` | APROVADO | 163 linhas; rollback com avaliador falho, expiração, última casa e retomada do bônus. |
| `tests/server/trilha-routes.test.ts` | APROVADO | 299 linhas; 8 rotas/segurança/teto, PGlite hermético. |
| `tests/server/trilha-rules.test.ts` | APROVADO | 79 linhas; board, +1/−1, escada/cobra e teto 60 puros. |

## Achados

Nenhum achado P0 ou P1. Os pontos abaixo são observações **P2 não bloqueantes**, registradas para acompanhamento e fora do escopo desta entrega:

- **P2-1 — `pgListGameSubjects` (`game-subjects-query.ts`).** O seletor lista disciplinas com ≥1 questão aprovada e ≥2 alternativas, sem exigir o mesmo mínimo de 5 do pool de sorteio nem o filtro de gabarito válido de `approvedPool`. Em disciplina pequena o clique em "Começar trilha" produz o estado vazio pt-BR (409), em vez de desabilitar previamente o botão como a redação literal de S3 sugere. O contrato de erro e a mensagem foram verificados; é uma diferença de UX, não de autoridade ou segurança.
- **P2-2 — semântica de abas (`GamesHub.tsx`).** Os cards usam `role="tablist"/"tab"` sem `aria-controls`/`tabpanel` nem navegação por setas; a navegação é por Tab/Enter com `aria-selected`/`aria-current` corretos, atendendo H4 ("acessível por teclado com foco visível"). WAI-ARIA completa para tablist pode ser refinada sem alterar regras do jogo.
- **P2-3 — ADR-0019, item 7.** O texto diz que as rotas de gamificação saem de `v1.ts` para `gamification-routes.ts`; a entrega seguiu a decisão posterior registrada no próprio manifesto (item 8) e montou `trilha-routes.ts` em `app.ts`, mantendo `v1.ts` 937/937. Prevalece a decisão mais recente e o código auditado; sugere-se alinhar a redação da ADR em entrega documental futura.

## Limites da revisão

Não verifiquei em ambiente real: navegador/layout renderizado, concorrência sob carga em Postgres remoto (a prova do lock é PGlite monconexão), provedores de IA, volume de produção e `secretRef` legado. Timeouts intermitentes conhecidos em PGlite sob paralelismo não apareceram na rodada final executada aqui (43/286 limpos); não alterei testes para mascará-los. Não foi feito merge, push, tag, rebase, PR ou alteração no GitHub.

## Resumo

- **P0:** 0 | **P1:** 0 | **P2:** 3 observações não bloqueantes.
- **Resultado:** **APROVADO** — `revisor: qa` ≠ `autor: developer`, 38/38 arquivos do manifesto com veredito, nenhum `BLOQUEANTE`, gate `agent:check` verde.
- **HEAD final revisado:** `330474b7c2f43aed2f35e7ca6bfbd63e9b8bb24e`.
- **Próximo passo:** encaminhar ao CTO para despachar o **Security** (revisão independente de segurança, em especial teto global/lock, sigilo do gabarito e rotas autenticadas). Sem publicação até parecer do Security e autorização explícita do usuário.
