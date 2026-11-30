---
revisor: review
autor: developer
branch: feat/arena-cartas-fase2
base: main
resultado: APROVADO
veredito_por_arquivo:
  - compose.yaml: APROVADO
  - docs/adr/0017-arena-de-cards.md: APROVADO
  - docs/adr/0018-security-hardening.md: APROVADO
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
  - src/server/app.ts: APROVADO
  - src/server/db/schema.ts: APROVADO
  - src/server/dev-log-routes.ts: APROVADO
  - src/server/gamification/card-game-service.ts: APROVADO
  - src/server/gamification/card-game.ts: APROVADO
  - src/server/middleware/security-headers.ts: APROVADO
  - src/server/repositories/PostgresRepository.ts: APROVADO
  - src/server/repositories/arena-pool-query.ts: APROVADO
  - src/server/repositories/card-game-runs.ts: APROVADO
  - src/server/repositories/postgres.ts: APROVADO
  - src/server/repositories/profile-ownership.ts: APROVADO
  - src/server/routes/helpers/arena-params.ts: APROVADO
  - src/server/routes/helpers/session-author.ts: APROVADO
  - src/server/routes/v1.ts: APROVADO
  - src/shared/gamification/arena.ts: APROVADO
  - tests/client/arena-q7-copy.test.ts: APROVADO
  - tests/server/arena-p2.test.ts: APROVADO
  - tests/server/card-game-routes.test.ts: APROVADO
  - tests/server/card-game-scoring.test.ts: APROVADO
  - tests/server/dev-log-routes.test.ts: APROVADO
  - tests/server/security-headers.test.ts: APROVADO
  - tests/server/session-and-ownership.test.ts: APROVADO
---

# Parecer do revisor — Arena de Cartas (Fase 2) + hardening P2

- **Manifesto recebido:** `docs/deliveries/feat-arena-cartas-fase2/MANIFESTO.md` — autor `developer`, branch `feat/arena-cartas-fase2`, base `main` @ `94418a5`, HEAD revisado `97aef23`. Commits P2: `db31753` (A1/A2/A3), `dad5ccd` (B1/B2/B5/B6), `f2e1e7b` (B3/B4), `97aef23` (ADR-0018 versionada + manifesto recalculado).
- **Parecer anterior substituído:** o `APROVADO` de `836c653` cobria só 30 arquivos e precedia o hardening. Este parecer reavalia o diff completo `94418a5..97aef23`, inclusive os 13 arquivos que não tinham veredito.
- **Inventário Git:** 45 arquivos em `94418a5..97aef23`; descontando `MANIFESTO.md`/`REVIEW.md` (isentos pelo gate), **43** — exatamente os 43 de `arquivos_alterados` do manifesto. Divergência: **não** (`missing=[]`, `stale=[]`).
- **Revisor impedido:** não. Não participei da autoria do código, do hardening, da spec/ADR nem do manifesto. Não editei `src/`, `tests/`, spec, ADR ou manifesto; os REVIEWs de curadoria e gamificação Fase 1 permanecem intactos.
- **Cobertura:** 100% do diff `836c653..97aef23` lido e verificado contra `plans/p2-security-hardening-plano.md` (265 linhas), `docs/adr/0018-security-hardening.md`, `specs/arena-cartas-fase2.md` (209 linhas, R2/R6/R15), `docs/adr/0017-arena-de-cards.md` (decisão 12) e ADR-0016. A1–A3 e B1–B6 foram conferidos **no código**, não no relatório do Dev; R1, tetos 100/60 e idempotência foram reauditados.

## Resumo do veredito

| Item | Resultado |
|---|---|
| P0 | **0** |
| P1 | **0** |
| P2 | **4** (3 históricos/decisões registradas + 1 documentação; nenhum bloqueante) |
| Resultado | **APROVADO** — 43/43 arquivos aprovados |

## Confirmação de A1 — teto diário atômico

- **`src/server/repositories/card-game-runs.ts:59-68`** — `dailyState` executa `select pg_advisory_xact_lock(hashtext(${userId}))` como **primeira instrução**, antes de `dayBounds()` e da soma `pgSumXpAwardedToday`. Janela UTC does servidor preservada (`card-game.ts:119-123`).
- **`card-game-runs.ts:178-216`** — `pgFinishCardGameRun` recebe `scoring` (não um `xpAwarded` já decidido pelo serviço), recalcula `applyDailyCeiling(input.scoring.xpAwarded, awardedToday)` **dentro da transação** (`:186-187`), usa `UPDATE ... WHERE ownRun(...) AND status='open' RETURNING` (`:188-200`), credita `addXpAndCheckStreak(userId, granted, tx)` somente se `granted > 0` (`:207`) e chama `evaluateAchievements(..., tx)` na **mesma transação** (`:209-213`). `xpRemainingToday` é devolvido da transação (`:214`).
- **`card-game-runs.ts:163-176`** + **`card-game-service.ts:97-104`** — replay abre transação, refresha o teto e devolve o resultado gravado com `replayed: true`, **sem XP**. O serviço não calcula mais `granted` fora da transação (`card-game-service.ts:125-130`).
- **Ordem dos locks:** `postgres.ts:185-193` adquire par `(user, question)` e só depois o lock de usuário; a Arena adquire apenas o lock de usuário e nunca o par — não há inversão. Padrão idêntico ao já aceito em `postgres.ts:1990-1996`.
- **Provas:** `tests/server/arena-p2.test.ts:134-149` — dois `finish` concorrentes com teto 100 concedem exatamente `60 + 40 = 100` e o usuário fica com 100 XP; `:151-165` — replay não altera XP; `tests/server/card-game-routes.test.ts:315-328` — 80 já creditados + partida de 40 ⇒ `xpAwarded=20`, `score=45`, `xpRemainingToday=0`; `:330-352` — falha injetada no avaliador faz rollback de XP e status.

## Confirmação de A2 — amostragem no SQL e hidratação limitada

- **`src/server/repositories/arena-pool-query.ts:20-41`** — `select distinct on (coalesce(canonicalKey, id::text)) id` sobre `status='approved'`, com `jsonb_array_length(optionsJson) >= 2` e `exists` garantindo que `correctOption` pertence às alternativas; ordem canônica interna e外层 `order by md5(id::text || ${seed}) limit ${HAND_SIZE}` (5). Parâmetros via Drizzle, sem concatenação de texto.
- **`arena-pool-query.ts:43-64`** — `pgHydrateArenaCards` busca só os IDs sorteados por `inArray` e reconstrói a mão na ordem gravada; nenhuma coluna de pool inteiro é carregada.
- **`card-game-service.ts:62-80`** — `pgFindOpenCardGameRun` é chamado **antes** de qualquer sorteio; run aberta reaproveitada hidrata apenas `questionIds` e devolve a mesma `seed`; só na ausência de run há `createSeed()` + sorteio SQL; `ids.length < 5` ⇒ `ArenaError('empty_pool')` → 409 pt-BR sem gravar run.
- **`card-game.ts:39-52`** — `drawQuestions` permanece como referência pura nos testes; a nova regra de amostragem está registrada em R2 e na decisão 12 do ADR-0017, sem alterar valores.
- **Provas:** `tests/server/arena-p2.test.ts:108-119` — mesma seed ⇒ mesmos 5 IDs, seed diferente ⇒ mão diferente, hidratação só das 5 cartas; `:121-132` — segundo `start` devolve mesmo `runId`/`seed` e não cria segundo run. `card-game-routes.test.ts:195-219` — 5 cartas distintas, sem `correctOption`/`commentary`/`gabarito` no payload, 409 com pool de 4.

## Confirmação de A3 — `runId` inválido

- **`src/server/routes/helpers/arena-params.ts:1-11`** — regex UUID sem dependência nova; qualquer outro valor lança `ArenaError('not_found', ARENA_MESSAGES.notFound)` **antes** do serviço e do banco.
- **`src/server/routes/v1.ts:18,130`** — a rota de `finish` passa `arenaRunId(req.params.runId)`; `card-game-service.ts:19-24,36-42` traduz `not_found` para 404 com mensagem pt-BR centralizada.
- **Prova:** `tests/server/arena-p2.test.ts:167-177` — `POST .../não-e-uuid/finish` ⇒ 404 e `error === ARENA_MESSAGES.notFound`.

## Confirmação de B1–B6

| Achado | Evidência no código | Teste / validação |
|---|---|---|
| **B1 — `planTier`** | `src/repositories/contracts.ts:96` remove o campo de `UserPreferencesUpdate`; `src/server/repositories/postgres.ts:430-459` não tem mais ramo de escrita; `:112` mantém só leitura informativa em `mapUser` | `session-and-ownership.test.ts:136-150` — PATCH com `planTier:'free'` mantém `premium_trial`; rota `v1.ts:143-148` continua fina |
| **B2 — identidade** | `src/server/routes/helpers/session-author.ts:1-17` devolve `uid/name/level` da sessão; `v1.ts:873-874,885,922-928` substitui as três expressões que liam o corpo; WebSocket em `app.ts:465-466` já usava a sessão; `postgres.ts:2321-2340,2460-2475` só clampa os valores recebidos | `session-and-ownership.test.ts:108-134` — `authorName`/`authorLevel` forjados no fórum/chat ignorados; nome da sessão e nível 7 persistidos; `http-ws-security.test.ts:269-277` segue verde |
| **B3 — headers/CSP** | `src/server/middleware/security-headers.ts:5-28` — CSP por ambiente, `script-src 'self'` e sem `unsafe-eval` em produção, `connect-src ws: wss:` em dev; `:30-51` — `nosniff`, `Referrer-Policy`, `X-Frame-Options`, HSTS só em HTTPS, `setOnce` não sobrescreve outra camada e exceção de CSP para `/dev/logs`/NDJSON via `dev-log.ts:121-129`; uma única montagem em `app.ts:22,59`; nenhuma lib nova | `tests/server/security-headers.test.ts:32-82` — headers em JSON/HTML, CSP prod/dev, sem CSP na página de logs, HSTS só com `x-forwarded-proto: https` |
| **B4 — compose** | `compose.yaml:6-18` — bind `127.0.0.1:5432:5432` e `POSTGRES_PASSWORD: ${COMPOSE_DB_PASSWORD:?...}`; `:42` — `DATABASE_URL` do app usa a mesma variável obrigatória; comentário `podman-compose`/`COMPOSE_*` preservado e estendido | `podman compose config` com senha: OK (`127.0.0.1:5432:5432`, `POSTGRES_PASSWORD: validation-only`); sem senha: falha com `defina COMPOSE_DB_PASSWORD no ambiente`; `--profile full` mostra `DATABASE_URL` resolvida |
| **B5 — posse do perfil** | `src/server/repositories/profile-ownership.ts:1-20` — `assertOwnedStudyProfile` consulta `study_profiles` por `id + user_id` e lança erro pt-BR; `postgres.ts:83,1056` — chamada única **dentro** da transação do `submit`, depois de `lockPracticePair`, antes do insert | `session-and-ownership.test.ts:152-171` — `profileId` alheio rejeitado e nenhuma tentativa gravada |
| **B6 — dev logs** | `src/server/dev-log-routes.ts:1,46` — `router.post('/', requireAuth, ...)`; cota por IP e restrição a admin da leitura/SSE intactas; cliente já envia `credentials: 'include'` | `dev-log-routes.test.ts:103-122` — POST sem sessão ⇒ 401; demais casos (204/400/403/429) verdes |
| **B7 — fora de escopo** | Nenhuma alteração em `package.json`, lockfile ou `.env.example` (`git diff 94418a5..HEAD --name-only -- package.json package-lock.json pnpm-lock.yaml yarn.lock` vazio); sem `helmet`/testing-library | 8 avisos moderados permanecem como majors de build, registrados como tarefa futura — sem impacto nesta entrega |

## Reavaliação das regras da Arena (sem regressão)

- **R1 / Q7 intactos:** `card-game-service.ts:44-55` (`toCard`) continua projetando só campos públicos; `git diff 836c653..97aef23` não toca `src/components/arena/*` nem `src/App.tsx`, então o P1/Q7 anterior (medidor potencial via `multiplierForCombo(answered)`) permanece como aprovado em `836c653`. Nenhuma terceira rota, nenhum veredito em tempo real.
- **Economia inalterada:** `card-game.ts:7-12,68-112` mantém `×1/×1.5/×2/×2.5/×3`, `round(10 × mult)`, `MAX_XP_PER_RUN=60`, `MAX_XP_PER_DAY=100`, `HAND_SIZE=5`, `TTL=30 min`, `score` sem teto e `applyDailyCeiling` com `now()` do servidor. Nenhuma constante de XP de attempt/simulado/PDF/upvote ou `floor(xp/250)+1` foi tocada.
- **Idempotência/expiração/validação:** `card-game-runs.ts:188-205` garante uso único por `UPDATE ... RETURNING`, com replay sem XP; `card-game-service.ts:105-114` expira a 30 min e devolve 400 com run `open` para respostas inválidas; `card-game.ts:125-141` exige as 5 respostas exatas, sem duplicatas e com `optionKey` válido.
- **Fronteira/segurança:** `requireAuth` nas rotas e `req.user!.uid`; `errorResponse` centraliza 400/404/409/410/500; SQL parametrizado via Drizzle; nenhuma mudança em provedores de IA/anti-SSRF; migração `0007` estritamente aditiva com índice `(finished_at, user_id)`.

## Verificações reexecutadas

| Comando | Resultado |
|---|---|
| `git status -sb` / `git rev-parse main origin/main HEAD` | branch `feat/arena-cartas-fase2`, HEAD `97aef23`, `main`/`origin/main` em `94418a5` — intactos; árvore limpa antes deste parecer |
| `git diff --check 94418a5..HEAD` | limpo (exit 0) |
| `npm run typecheck` | OK — TS estrito, sem erros |
| `npm run check` | OK — 32 infos `lint/complexity/useLiteralKeys` pré-existentes, nenhuma em arquivo desta branch |
| `npm test` | 3ª rodada completa: **39 arquivos, 266/266 testes aprovados**. As duas primeiras rodadas tiveram o timeout intermitente conhecido em `question-scale-schema.test.ts:125` (5 s, PGlite sob carga); isolado (`6/6`), em grupo com `card-game-routes`/`practice-retake`/`rate-limit` (`17/17`) e na 3ª rodada completa: verde. Nenhuma causa relacionada ao diff |
| `npm test -- tests/server/arena-p2.test.ts tests/server/security-headers.test.ts tests/server/session-and-ownership.test.ts tests/server/dev-log-routes.test.ts` | 4 arquivos, 17 testes aprovados, sem rede/segredos |
| `npm run build` | OK — Vite/PWA concluídos; único aviso pré-existente de chunk > 500 kB |
| `node scripts/agentic-gate.mjs branch\|invariants\|manifesto` | OK (os três); antes deste parecer `review` falhava só pelos 13 arquivos sem veredito |
| `npm run agent:check` | Reexecutado após este parecer: **verde** |
| `podman compose config` | OK com `COMPOSE_DB_PASSWORD`; falha cedo sem ele; `--profile full` resolve `DATABASE_URL` |

## Limites medidos (`wc -l`, executado por mim)

| Arquivo | Medido | Limite | Situação |
|---|---:|---:|---|
| `src/server/routes/v1.ts` | 937 | 937 | no limite, intocado no P2 |
| `src/repositories/contracts.ts` | 413 | 415 | −1 (B1) |
| `src/server/repositories/postgres.ts` | 2837 | delta ≤ 0 | 2843 → 2837 (−6: B1 −8, B5 +2) |
| `src/App.tsx` | 549 | 556 | intocado no P2 |
| `src/server/app.ts` | 515 | 600 | +1 import +1 `app.use` |
| `src/server/gamification/card-game.ts` | 141 | 160 | inalterado |
| `src/server/gamification/card-game-service.ts` | 131 | 160 | −22 (A1/A2) |
| `src/server/repositories/card-game-runs.ts` | 216 | 220 | +1; extração autorizada abaixo |
| `src/server/repositories/arena-pool-query.ts` | 64 | 80 | novo (A2) |
| `src/server/middleware/security-headers.ts` | 51 | 180 | novo (B3) |
| `src/server/repositories/profile-ownership.ts` | 20 | 50 | novo (B5) |
| `src/server/routes/helpers/arena-params.ts` | 11 | 40 | novo (A3) |
| `src/server/routes/helpers/session-author.ts` | 17 | 40 | novo (B2) |
| `compose.yaml` | 60 | 120 | OK |
| `src/server/db/schema.ts` | 620 | pré-existente >300 | sem mudança no P2 |
| `src/server/repositories/PostgresRepository.ts` | 460 | 470 | OK |
| `src/repositories/postgres/PostgresRepository.ts` | 623 | 625 | OK |
| `src/components/arena/*` | 13–121 | 180 cada (pontuais 45/92/36/95/121) | nenhum cresceu no P2 |
| `tests/server/card-game-routes.test.ts` | 369 | 369 (congelado) | sem crescimento |
| `tests/server/arena-p2.test.ts` | 178 | 300 | novo |
| `tests/server/security-headers.test.ts` | 82 | 120 | novo |
| `tests/server/session-and-ownership.test.ts` | 172 | 300 | novo |
| `tests/server/dev-log-routes.test.ts` | 160 | — | +2 asserções (B6) |
| `drizzle/meta/0007_snapshot.json` | 3258 | gerado | artefato automático |
| **Nenhum arquivo novo > 300** | — | 300 | confirmado |

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `compose.yaml` | APROVADO | B4: bind loopback + `COMPOSE_DB_PASSWORD` obrigatório no db e na `DATABASE_URL` do app |
| `docs/adr/0017-arena-de-cards.md` | APROVADO | decisão 12 registra A1–A3 sem reabrir Q1–Q7; R1–R15 amarrados |
| `docs/adr/0018-security-hardening.md` | APROVADO | 10 decisões, impacto e alternativas; ver P2-2 (status ainda `Proposto`) |
| `docs/adr/README.md` | APROVADO | ADR-0018 indexada; nenhuma migração órfã |
| `drizzle/0007_card_game_runs.sql` | APROVADO | só `card_game_runs` + índice `(finished_at, user_id)` |
| `drizzle/meta/0007_snapshot.json` | APROVADO | artefato gerado coerente |
| `drizzle/meta/_journal.json` | APROVADO | entrada `idx:7` consistente |
| `specs/arena-cartas-fase2.md` | APROVADO | 209 linhas; R2/R6/R15 emendados; escada/tetos/idempotência preservados |
| `src/App.tsx` | APROVADO | navegação `arena` inalterada no P2; 549/556 |
| `src/components/arena/ArenaMessages.ts` | APROVADO | textos Q7/teto centralizados |
| `src/components/arena/CardFace.tsx` | APROVADO | selo de potencial, sem veredito antes do `finish` |
| `src/components/arena/combo-display.ts` | APROVADO | helper puro; sem escada própria |
| `src/components/arena/CardGameLobby.tsx` | APROVADO | estados início/vazio; pool < 5 → 409 no servidor |
| `src/components/arena/CardGameResult.tsx` | APROVADO | valores autoritativos do `finish`; teto restante da transação |
| `src/components/arena/CardGameTable.tsx` | APROVADO | P1/Q7 resolvido e intocado no P2 |
| `src/components/arena/CardGameView.tsx` | APROVADO | composição, sem regra duplicada |
| `src/components/arena/ComboMeter.tsx` | APROVADO | rótulo via helper; potencial na mesa, real no resultado |
| `src/components/arena/XpCeilingBadge.tsx` | APROVADO | informativo, sem autorização de crédito |
| `src/components/arena/arena.css` | APROVADO | 75 linhas; `biome-ignore-all` decidido pelo CTO (P2-1) |
| `src/repositories/contracts.ts` | APROVADO | B1: `planTier` fora do contrato do cliente |
| `src/repositories/postgres/PostgresRepository.ts` | APROVADO | adaptador cliente via `apiFetch`; inalterado no P2 |
| `src/server/app.ts` | APROVADO | B3: única montagem de `securityHeaders`; HSTS com trust proxy resolvido em tempo de requisição |
| `src/server/db/schema.ts` | APROVADO | espelha `0007`; inalterado no P2 |
| `src/server/dev-log-routes.ts` | APROVADO | B6: `requireAuth` no POST; demais rotas admin intactas |
| `src/server/gamification/card-game-service.ts` | APROVADO | A1/A2: decide só得分/validação; carta pública sem gabarito; erros pt-BR |
| `src/server/gamification/card-game.ts` | APROVADO | puro; escada, `round(10×mult)`, tetos 60/100, validação, TTL |
| `src/server/middleware/security-headers.ts` | APROVADO | B3: CSP por ambiente, HSTS condicional, sem lib nova |
| `src/server/repositories/PostgresRepository.ts` | APROVADO | duas entradas finas para o serviço; inalterado no P2 |
| `src/server/repositories/arena-pool-query.ts` | APROVADO | A2: `md5(id||seed) LIMIT 5`, `DISTINCT ON`, hidratação só das 5 |
| `src/server/repositories/card-game-runs.ts` | APROVADO | A1: lock transacional, teto atômico, replay sem XP; 216/220 |
| `src/server/repositories/postgres.ts` | APROVADO | B1/B5: sem escrita de `planTier`, posse dentro da transação; delta −6 |
| `src/server/repositories/profile-ownership.ts` | APROVADO | B5: posse do perfil no mesmo executor do `submit` |
| `src/server/routes/helpers/arena-params.ts` | APROVADO | A3: UUID inválido → 404 pt-BR antes do banco |
| `src/server/routes/helpers/session-author.ts` | APROVADO | B2: uma única fonte para `uid`/`name`/`level` |
| `src/server/routes/v1.ts` | APROVADO | rotas finas; helpers nas fronteiras; 937/937 |
| `src/shared/gamification/arena.ts` | APROVADO | tipos e mensagens compartilhadas, fonte do texto de 404/teto |
| `tests/client/arena-q7-copy.test.ts` | APROVADO | 3 casos herméticos; inalterado no P2 |
| `tests/server/arena-p2.test.ts` | APROVADO | A1/A2/A3: concorrência 60+40, seed SQL, replay, 404 pt-BR |
| `tests/server/card-game-routes.test.ts` | APROVADO | 9 cenários; 369 linhas congeladas por decisão do CTO (P2-1) |
| `tests/server/card-game-scoring.test.ts` | APROVADO | 7 casos puros da economia; inalterado |
| `tests/server/dev-log-routes.test.ts` | APROVADO | B6: POST sem sessão ⇒ 401 |
| `tests/server/security-headers.test.ts` | APROVADO | B3: headers/CSP/HSTS em servidor efêmero |
| `tests/server/session-and-ownership.test.ts` | APROVADO | B1/B2/B5: plano, identidade e posse, sem rede |

## P2 (decididos, não bloqueantes)

1. **Histórico CTO (sem remediação pendente):** `tests/server/card-game-routes.test.ts:1-369` (369 linhas, 9 cenários coesos) e `src/components/arena/arena.css:1` (`biome-ignore-all format`) permanecem por decisão registrada em `specs/arena-cartas-fase2.md:195-198`.
2. **`docs/adr/0018-security-hardening.md:3`** — o status ainda diz `Proposto (rascunho do Arquiteto; entra ... via git mv ...)` embora o arquivo já esteja versionado e o índice em `docs/adr/README.md` também diga `Proposto`. Não altera A1–A3/B1–B6 nem a promessa da Arena; recomenda-se ao Arquiteto formalizar o status para `Aceito` em entrega própria, sem reabrir este parecer.
3. **`docs/deliveries/feat-arena-cartas-fase2/MANIFESTO.md:184`** — "20 testes herméticos (12 novos)" no item 1 de "Como reproduzir"; medição direta dos 4 arquivos do hardening é **17 casos** (5 + 4 + 3 + 5), dos quais **12 são novos** em relação a `836c653` (o caso extra de `dev-log-routes.test.ts` é uma asserção dentro de teste existente). Divergência documental, sem impacto na suíte (266/266 verdes).
4. **Concorrência real não medida:** `arena-p2.test.ts:134-149` usa PGlite em uma conexão; prova o teto atômico no caminho hermético, não carga em Postgres remoto. Risco já registrado no manifesto (`## Riscos`); sem alteração de código exigida.

## Estado Git e publicação

`main` e `origin/main` permanecem em `94418a5`. Nenhum merge, push, tag, rebase ou alteração no GitHub. O único arquivo escrito nesta revisão é este `REVIEW.md`, que substitui o parecer de `836c653` na mesma branch. Não houve alteração de código, spec, manifesto, ADR ou REVIEWs anteriores.

## Não verificado

Renderização em navegador real (layout, contraste AA e 320 px inferidos do CSS/classes), concorrência sob carga real em Postgres, chamadas a provedores de IA, volume de produção e o estado de `secretRef` legado. Os timeouts de `question-scale-schema.test.ts` nas duas primeiras rodadas completas são intermitentes conhecidos de PGlite sob carga; isolados e na rodada final completa passaram, sem relação com este diff.

## Próximo passo

APROVADO para a sequência do fluxo (Security e, depois, DevOps), mediante autorização explícita do usuário para qualquer publicação. Nenhuma correção obrigatória resta; os quatro P2 são decisões registradas ou observações de documentação e não reabrem esta entrega.
