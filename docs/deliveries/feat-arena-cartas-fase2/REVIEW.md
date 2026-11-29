---
revisor: review
autor: developer
branch: feat/arena-cartas-fase2
base: main
resultado: APROVADO
veredito_por_arquivo:
  - docs/adr/0017-arena-de-cards.md: APROVADO
  - docs/adr/README.md: APROVADO
  - drizzle/0007_card_game_runs.sql: APROVADO
  - drizzle/meta/0007_snapshot.json: APROVADO
  - drizzle/meta/_journal.json: APROVADO
  - specs/arena-cartas-fase2.md: APROVADO
  - src/App.tsx: APROVADO
  - src/components/arena/ArenaMessages.ts: APROVADO
  - src/components/arena/CardFace.tsx: APROVADO
  - src/components/arena/combo-display.ts: APROVADO
  - src/components/arena/CardGameLobby.tsx: APROVADO
  - src/components/arena/CardGameResult.tsx: APROVADO
  - src/components/arena/CardGameTable.tsx: APROVADO
  - src/components/arena/CardGameView.tsx: APROVADO
  - src/components/arena/ComboMeter.tsx: APROVADO
  - src/components/arena/XpCeilingBadge.tsx: APROVADO
  - src/components/arena/arena.css: APROVADO
  - src/repositories/contracts.ts: APROVADO
  - src/repositories/postgres/PostgresRepository.ts: APROVADO
  - src/server/db/schema.ts: APROVADO
  - src/server/gamification/card-game-service.ts: APROVADO
  - src/server/gamification/card-game.ts: APROVADO
  - src/server/repositories/PostgresRepository.ts: APROVADO
  - src/server/repositories/card-game-runs.ts: APROVADO
  - src/server/repositories/postgres.ts: APROVADO
  - src/server/routes/v1.ts: APROVADO
  - src/shared/gamification/arena.ts: APROVADO
  - tests/client/arena-q7-copy.test.ts: APROVADO
  - tests/server/card-game-routes.test.ts: APROVADO
  - tests/server/card-game-scoring.test.ts: APROVADO
---

# Parecer do revisor — Arena de Cartas (Fase 2), reemitido após Q7

- **Manifesto recebido:** `docs/deliveries/feat-arena-cartas-fase2/MANIFESTO.md` — autor `developer`, branch `feat/arena-cartas-fase2`, base `main` @ `94418a5`, HEAD revisado `614f170`. Commits: `932dad7` (spec + ADR-0017), `adea15e` (implementação + manifesto), `614f170` (fix Q7 + P2 + docs do Arquiteto versionadas).
- **Parecer anterior substituído:** o `REPROVADO` de `adea15e` (P1=1 — `ComboMeter` fixo em `combo={0}`) é retirado; este parecer reavalia o diff completo `94418a5..614f170`.
- **Inventário Git:** 31 arquivos em `94418a5..614f170` | Manifesto: 31 arquivos | Divergência: **não** (`git diff --name-status` comparado 1:1). Inclui os 2 arquivos novos do fix: `src/components/arena/combo-display.ts` e `tests/client/arena-q7-copy.test.ts`.
- **Revisor impedido:** não. Não participei da autoria do código, do fix Q7, da spec/ADR nem do manifesto; não editei `src/`, `tests/` ou a documentação da entrega. Os REVIEWs da curadoria e da gamificação Fase 1 não foram tocados.
- **Cobertura:** 100% do diff lido e verificado contra `specs/arena-cartas-fase2.md` (208 linhas; Q7 em 181–197, UX2 em 140, `ARENA_COPY` obrigatório em 94–101), `docs/adr/0017-arena-de-cards.md` (`Aceito`, decisão 11), `plans/arena-cartas-fase2-plano.md` e `docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md`. Regras R1–R14, CC1–CC6, UX1–UX7 (UX2 conforme Q7) e G1–G4 conferidas no código, não no relatório do Dev.

## Resumo do veredito

| Item | Resultado |
|---|---|
| P0 | **0** |
| P1 | **0** — P1 anterior (UX2) resolvido por Q7, confirmado no código |
| P2 | **2** (históricos, decididos pelo CTO como não bloqueantes: teste de rotas de 369 linhas e `biome-ignore-all format` em `arena.css`. O P2 do texto duplicado do teto foi corrigido.) |
| Resultado | **APROVADO** — todos os 31 arquivos aprovados |

## Confirmação do P1/Q7 (fix do REVIEW anterior)

- **`src/components/arena/CardGameTable.tsx:3,22,46,74`** — o `<ComboMeter combo={0} multiplier={1} />` foi substituído por `combo={answered}` e `multiplier={potentialMultiplier}`, onde `potentialMultiplier = multiplierForCombo(answered)` (linha 22). A função vem de `../../server/gamification/card-game` (linha 3), já exportada (`src/server/gamification/card-game.ts:68`) e pura; **a escada não foi reimplementada no cliente** — o teste `tests/client/arena-q7-copy.test.ts:9-22` verifica o import e a ausência de `COMBO_MULTIPLIERS`/literais `1.5, 2, 2.5, 3` na mesa. `answered` é o número de cartas respondidas (`Object.keys(picks).length`, linha 21), conforme `combo={answered}` da UX2/Q7.
- **`src/components/arena/CardFace.tsx:39,54`** — reaproveita a prop `multiplier` já existente: `seal = !revealed && multiplier ? `×${multiplier}` : ''`, renderizada com `title={ARENA_COPY.comboPotential}`. Mesmo valor potencial da mesa, sem novo componente, sem nova prop de veredito e sem dizer "acertou"/"errou" (`verdict` só aparece quando `revealed`, linhas 38 e 80–85, e a mesa nunca passa `revealed`).
- **`src/components/arena/combo-display.ts:1-13` (novo, 13 linhas)** — helper puro `comboMeterLabel`: `final=true` devolve `ARENA_COPY.comboFinal` + `bestCombo` (valores reais do `finish`); durante a partida, `combo>0` devolve `combo` + `×multiplier` + `comboPotential` + `comboLive`; `combo=0` devolve `comboIdle`. Nenhum veredito de acerto/erro, nenhum cálculo de escada.
- **`src/components/arena/ComboMeter.tsx:2,13,19-21,27-28`** — usa exclusivamente `comboMeterLabel` para `aria-label` e texto visível; `role="status"`/`aria-live="polite"` permanece, agora com rótulo de potencial. `data-level` segue o multiplicador recebido (mesmo valor potencial na mesa, valor autoritativo no resultado).
- **`src/components/arena/CardGameResult.tsx:40,46,56`** — resultado continua com `combo={result.maxCombo}` e `multiplier={finalMultiplier}` calculado de `result.rounds` do servidor, `final` ligado; combo/score/XP reais e autoritativos. O erro zera a sequência no cálculo do servidor e aparece como `Errou` por rodada (linha 75), **só no resultado** — como Q7 determina.
- **`src/components/arena/ArenaMessages.ts:22-25,42-45`** — `comboPotential`, `comboLive` revisado, `comboFinal` e `comboIdle` centralizados; nenhum literal de rótulo nos componentes. Busca por `acertou|errou` no helper/teste Q7 é negativa (`tests/client/arena-q7-copy.test.ts:33`), e a busca por `correctOption`/`commentary` em `src/components/arena/` só encontra as frases "gabarito só no fim"/"aparece no fim" — nenhum campo de gabarito é referenciado.
- **R1 intacto e fronteira intacta:** `toCard` em `card-game-service.ts:40-49` continua projetando só campos públicos; nenhuma rota nova e nenhuma mudança de contrato no fix (`git diff adea15e..614f170 -- src/server src/repositories src/shared src/App.tsx drizzle` = **0 linhas**). `IGamificationRepository`, `v1.ts`, `schema.ts`, migração `0007` e `postgres.ts` são idênticos ao parecer anterior.
- **P2 do teto corrigido:** `src/components/arena/CardGameResult.tsx:65` usa `ARENA_COPY.ceilingReached`, definido em `ArenaMessages.ts:42` como `ARENA_MESSAGES.noXpToday` (`src/shared/gamification/arena.ts:63`). Não há mais literal "Teto de hoje atingido" no componente; `tests/client/arena-q7-copy.test.ts:42-46` cobre a igualdade e a ausência do literal.

## Verificações reexecutadas

| Comando | Resultado |
|---|---|
| `git status -sb` / `git rev-parse main origin/main HEAD` | branch `feat/arena-cartas-fase2`, HEAD `614f170`, `main`/`origin/main` em `94418a5` — intactos |
| `git diff --check 94418a5..HEAD` | limpo (exit 0) |
| `git diff 94418a5..HEAD --numstat` | `src/server/repositories/postgres.ts`: **1 alterada / 1 inserida / 1 removida** — só `async function` → `export async function` em `addXpAndCheckStreak`; 2843 linhas antes e depois |
| `npm run typecheck` | OK — TS estrito, sem erros |
| `npm run check` | OK — 32 infos `lint/complexity/useLiteralKeys`, pré-existentes; nenhuma nos arquivos desta branch |
| `npm test` (1ª rodada) | 36 arquivos, **252/254 testes** — 2 timeouts intermitentes em `practice-retake-migration.test.ts:14` e `rate-limit.test.ts:47`, ambos pré-existentes e sem relação com o diff |
| `npm test` (rerun completo) | **36 arquivos, 254 testes aprovados**, sem timeouts — confirma o relatório do Dev (1ª execução com timeouts, rerun limpo) |
| `npm test -- tests/server/practice-retake-migration.test.ts tests/server/rate-limit.test.ts` | 2/2 aprovados isoladamente |
| `npm test -- tests/client/arena-q7-copy.test.ts tests/server/card-game-scoring.test.ts tests/server/card-game-routes.test.ts` | 3 arquivos, 19 testes aprovados, sem rede/segredos |
| `npm run build` | OK — Vite/PWA concluídos; único aviso pré-existente de chunk > 500 kB |
| `npm run agent:check` | antes do parecer: `branch`/`invariants`/`manifesto` OK; falha apenas em `review` (`REPROVADO` antigo + sem veredito para os 2 arquivos novos). Reexecutado após este parecer: **verde** |

## Limites medidos (`wc -l`, executado por mim)

| Arquivo | Medido | Limite | Situação |
|---|---:|---:|---|
| `src/components/arena/ArenaMessages.ts` | 45 | 45 | no limite |
| `src/components/arena/CardFace.tsx` | 92 | 92 | no limite |
| `src/components/arena/ComboMeter.tsx` | 32 | 36 | OK |
| `src/components/arena/CardGameResult.tsx` | 93 | 95 | OK |
| `src/components/arena/CardGameTable.tsx` | 110 | 121 | OK |
| `src/components/arena/CardGameView.tsx` | 121 | 180 | OK |
| `src/components/arena/combo-display.ts` | 13 | 180 | OK |
| `src/components/arena/arena.css` | 75 | 180 | OK |
| `src/components/arena/XpCeilingBadge.tsx` | 23 | 180 | OK |
| `src/components/arena/CardGameLobby.tsx` | 55 | 180 | OK |
| `src/server/routes/v1.ts` | 937 | 937 | exceção aprovada no plano (+22, só colagem) |
| `src/repositories/contracts.ts` | 414 | 415 | exceção aprovada no plano (+11) |
| `src/App.tsx` | 549 | 556 | exceção aprovada no plano (+5) |
| `src/repositories/postgres/PostgresRepository.ts` | 623 | 625 | exceção aprovada no plano (+16) |
| `src/server/repositories/PostgresRepository.ts` | 460 | 470 | exceção aprovada no plano (+3) |
| `src/server/repositories/postgres.ts` | 2843 | delta 0 | só `export`, confirmado no numstat |
| `src/server/gamification/card-game.ts` | 141 | 160 | OK |
| `src/server/gamification/card-game-service.ts` | 153 | 160 | OK |
| `src/server/repositories/card-game-runs.ts` | 215 | 220 | OK |
| `src/shared/gamification/arena.ts` | 67 | 80 | OK |
| `tests/server/card-game-routes.test.ts` | 369 | 300 genérico | exceção **aceita pelo CTO** (9 cenários coesos) |
| `tests/client/arena-q7-copy.test.ts` | 55 | 300 | OK |
| `tests/server/card-game-scoring.test.ts` | 105 | 300 | OK |

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `docs/adr/0017-arena-de-cards.md` | APROVADO | `Status: Aceito`; decisão 11 registra Q7 e alternativas rejeitadas, sem rascunho |
| `docs/adr/README.md` | APROVADO | — |
| `drizzle/0007_card_game_runs.sql` | APROVADO | só `card_game_runs` + FK + índice `(finished_at, user_id)` |
| `drizzle/meta/0007_snapshot.json` | APROVADO | artefato gerado coerente (3258 linhas) |
| `drizzle/meta/_journal.json` | APROVADO | entrada `idx:7` para `0007_card_game_runs` |
| `specs/arena-cartas-fase2.md` | APROVADO | 208 linhas; status `Implementada` com ressalva de ciclo, Q7 em 181–197, UX2 reescrita |
| `src/App.tsx` | APROVADO | +5 linhas, entrada `arena` na nav/seção; sem lógica de jogo |
| `src/components/arena/ArenaMessages.ts` | APROVADO | textos Q7 e teto centralizados; sem literal duplicado |
| `src/components/arena/CardFace.tsx` | APROVADO | selo reaproveita `multiplier`, `title` de potencial; sem veredito antes do `finish` |
| `src/components/arena/combo-display.ts` | APROVADO | helper puro de rótulo, 13 linhas, sem escada própria |
| `src/components/arena/CardGameLobby.tsx` | APROVADO | estados início/vazio, botão desabilitado com explicação |
| `src/components/arena/CardGameResult.tsx` | APROVADO | valores autoritativos do servidor; P2 do teto corrigido |
| `src/components/arena/CardGameTable.tsx` | APROVADO | P1/Q7 resolvido: `combo={answered}` + `multiplierForCombo(answered)` |
| `src/components/arena/CardGameView.tsx` | APROVADO | orquestração de fases; sem reimplementação de regra |
| `src/components/arena/ComboMeter.tsx` | APROVADO | rótulo via helper puro; potencial na mesa, final no resultado |
| `src/components/arena/XpCeilingBadge.tsx` | APROVADO | barra informativa, sem autorização de crédito |
| `src/components/arena/arena.css` | APROVADO | P2 decidido: `biome-ignore-all format` fica, sem regra escondida |
| `src/repositories/contracts.ts` | APROVADO | contrato único estendido, sem mudança no fix Q7 |
| `src/repositories/postgres/PostgresRepository.ts` | APROVADO | adaptador cliente via `apiFetch` |
| `src/server/db/schema.ts` | APROVADO | tabela espelha a `0007`, índice correto |
| `src/server/gamification/card-game-service.ts` | APROVADO | carta pública sem gabarito; seed; erros 400/409/410/404 |
| `src/server/gamification/card-game.ts` | APROVADO | puro; escada, `round(10×mult)`, tetos 60/100, validação, expiração |
| `src/server/repositories/PostgresRepository.ts` | APROVADO | duas entradas finas para o serviço |
| `src/server/repositories/card-game-runs.ts` | APROVADO | pool deduplicado, transação atômica, XP + avaliador juntos |
| `src/server/repositories/postgres.ts` | APROVADO | delta 0 exceto `export` de `addXpAndCheckStreak` |
| `src/server/routes/v1.ts` | APROVADO | duas rotas finas com `requireAuth`, `userId` da sessão |
| `src/shared/gamification/arena.ts` | APROVADO | tipos e mensagens compartilhadas; fonte do texto do teto |
| `tests/client/arena-q7-copy.test.ts` | APROVADO | 3 casos herméticos, sem gabarito/veredito antecipado, sem rede |
| `tests/server/card-game-routes.test.ts` | APROVADO | 9 cenários; 369 linhas aceitas como exceção pelo CTO |
| `tests/server/card-game-scoring.test.ts` | APROVADO | 7 casos puros da economia |

## Reavaliação do restante (sem repetir trabalho cego)

- **Scoring puro/CC3:** `src/server/gamification/card-game.ts` importa apenas `type CardGameAnswer` de `arena.ts` — zero Drizzle, `pg` ou Express (grep de imports confirmado). `COMBO_MULTIPLIERS = [1, 1.5, 2, 2.5, 3]`, `multiplierForCombo` indexa pelo combo **anterior**, erro zera a sequência, `xpRaw` com `Math.round(10 × mult)` truncado a 60 e `score = 10 × mult` sem teto (7 testes puros verdes).
- **Tetos/R6/Q1:** `applyDailyCeiling` usa `MAX_XP_PER_DAY=100`; `dayBounds()` e `pgSumXpAwardedToday` derivam a janela de `now()` do servidor e somam só `card_game_runs.xp_awarded` com `status='finished'`; `startedAt` do cliente é ignorado (teste de rotas `:356-368`). XP de attempts/simulados/ofensiva e `floor(xp/250)+1` seguem intocados em `postgres.ts`.
- **Start/pool/R1/R2/R11/Q2/Q3:** `pgListArenaPool` filtra `approved`, deduplica por `canonicalKey ?? id` e valida alternativas/gabarito; `drawQuestions` ordena por `id` antes da seed; `toCard` não expõe `correctOption`/`commentary`; pool < 5 → 409 pt-BR sem gravar run; seed registrada e um único run aberto reaproveitado (R10).
- **Finish/R3/R7/R8/R9/Q4/Q6:** `validateAnswers` exige as 5 respostas exatas, sem duplicatas e com `optionKey` válido → 400 com run `open` se inválido; `pgFinishCardGameRun` usa `UPDATE ... WHERE status='open' RETURNING` na transação, devolve resultado gravado com `replayed: true` sem novo XP no duplo finish; expiração 30 min → 410 com run `expired`; `addXpAndCheckStreak` e `evaluateAchievements(userId, { kind:'card_game_score', score }, tx)` na mesma transação, evento no-op sem medalha nova (rollback injetado testado). `score`/`userId`/`xpAwarded` forjados no corpo são ignorados.
- **Fronteira/R12/R13/G2/G4:** rotas com `requireAuth` e `req.user!.uid`; `errorResponse` centraliza 400/409/410/404/500; contrato único via `IGamificationRepository` + `apiFetch` (`credentials: 'include'`); nenhum `fetch` próprio em `src/components/arena/`; SQL parametrizado via Drizzle; allowlist anti-SSRF e provedores intactos.
- **Migração/G1:** `0007` estritamente aditiva; `schema.ts`, journal e snapshot coerentes; sem índice por `score` (Q5) e sem mudança em tabela existente.
- **Clean code/UX (CC1–CC6, UX1, UX3–UX7):** limites na tabela; `postgres.ts` com delta 0; componentes coesos (maior 121 linhas); textos pt-BR centralizados; `aria-live` no progresso/resultado/erro, foco visível, `prefers-reduced-motion`, dark mode, 320px; nenhuma dependência/env novo; nenhum fluxo de estudo alterado. Exceções de tamanho são exatamente as aprovadas no plano.

## P2 (decididos, não bloqueantes)

1. **`tests/server/card-game-routes.test.ts:1-369`** — 369 linhas, acima do limite genérico de 300 da spec (o plano só fixa limites para código de produção). **Decisão do CTO:** fica, 9 cenários PGlite coesos (auth, start sem gabarito, pool < 5, score forjado, duplo finish, respostas inválidas, expiração, teto diário, rollback do avaliador, dia do servidor) sem divisão. Sem remediação pendente.
2. **`src/components/arena/arena.css:1`** — `/* biome-ignore-all format: ... */`. **Decisão do CTO:** fica. Conferido: as 75 linhas contêm tokens, dark mode, virada 3D com uma transição, pulso único, foco visível, 320px e `prefers-reduced-motion`; nenhuma regra duplicada ou seletor órfão escondido. Sem remediação pendente.
3. **Texto do teto (antigo P2)** — corrigido: `CardGameResult.tsx:65` usa `ARENA_COPY.ceilingReached` → `ARENA_MESSAGES.noXpToday`; literal removido e teste `arena-q7-copy.test.ts:42-46` cobre.

## Estado Git e publicação

`main` e `origin/main` permanecem em `94418a5`. Nenhum merge, push, tag, rebase ou alteração no GitHub. O único arquivo escrito nesta revisão é este `REVIEW.md`, que substitui o parecer `REPROVADO` anterior na mesma branch. REVIEWs da curadoria e da gamificação Fase 1 não foram alterados.

## Não verificado

Renderização em navegador real (layout, contraste AA e 320px inferidos do CSS/classes), concorrência de dois `finish` simultâneos sob carga real (a correção usa `UPDATE ... WHERE status='open' RETURNING`, correta em teoria), chamadas reais a provedores de IA, volume de produção e o estado de `secretRef` legado. Os 2 timeouts da 1ª rodada de `npm test` são intermitentes conhecidos de PGlite/rate-limit, confirmados limpos no rerun e isoladamente; nenhuma causa relacionada a este diff.

## Próximo passo

Aprovado para a sequência do fluxo (Security e, depois, DevOps), mediante autorização do usuário para qualquer publicação. Nenhuma correção obrigatória resta; os dois P2 são decisões registradas do CTO e não reabrem esta entrega.
