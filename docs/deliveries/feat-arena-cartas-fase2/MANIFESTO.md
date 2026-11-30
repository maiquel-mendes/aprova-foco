---
agente: developer
branch: feat/arena-cartas-fase2
base: main
arquivos_alterados:
  - compose.yaml
  - docs/adr/0017-arena-de-cards.md
  - docs/adr/0018-security-hardening.md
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
  - src/server/app.ts
  - src/server/db/schema.ts
  - src/server/dev-log-routes.ts
  - src/server/gamification/card-game-service.ts
  - src/server/gamification/card-game.ts
  - src/server/middleware/security-headers.ts
  - src/server/repositories/PostgresRepository.ts
  - src/server/repositories/arena-pool-query.ts
  - src/server/repositories/card-game-runs.ts
  - src/server/repositories/postgres.ts
  - src/server/repositories/profile-ownership.ts
  - src/server/routes/helpers/arena-params.ts
  - src/server/routes/helpers/session-author.ts
  - src/server/routes/v1.ts
  - src/shared/gamification/arena.ts
  - tests/client/arena-q7-copy.test.ts
  - tests/server/arena-p2.test.ts
  - tests/server/card-game-routes.test.ts
  - tests/server/card-game-scoring.test.ts
  - tests/server/dev-log-routes.test.ts
  - tests/server/security-headers.test.ts
  - tests/server/session-and-ownership.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run build
  - git diff --check 94418a5..HEAD
  - podman compose config com COMPOSE_DB_PASSWORD definido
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
**Fontes normativas:** `specs/arena-cartas-fase2.md` (PM), `plans/arena-cartas-fase2-plano.md`, `plans/p2-security-hardening-plano.md` (Arquiteto), `docs/adr/0017-arena-de-cards.md`, `docs/adr/0018-security-hardening.md`, decisões Q1–Q7 e achados A1–A3/B1–B7.

## Objetivo

Entregar a Fase 2 (Arena de Cartas) com score e XP autoritativos, tetos de 60 XP/partida e 100 XP/dia e interface lúdica em pt-BR; na sequência, aplicar o hardening P2 **antes** de qualquer DevOps, merge, push, tag, PR ou publicação. Nenhum segredo, rede ou alteração no GitHub foi usado.

## Escopo executado

### Regras puras e persistência

- `src/server/gamification/card-game.ts` (141 linhas): constantes de economia, `drawQuestions`, `validateAnswers`, `scoreRun`, `applyDailyCeiling`, `isRunExpired` e `dayBounds`, sem Drizzle/pg/Express.
- `src/server/repositories/card-game-runs.ts` (216 linhas): `start` com reaproveitamento do run aberto antes do sorteio; `finish` transacional com `UPDATE ... WHERE status='open' RETURNING`, teto diário recalculado **dentro** da transação sob `pg_advisory_xact_lock(hashtext(user_id))`, `addXpAndCheckStreak` e `evaluateAchievements` na mesma transação, replay sem XP e `xpRemainingToday` devolvido pela transação.
- `src/server/repositories/arena-pool-query.ts` (64 linhas): extração autorizada do pool — `distinct on (canonical_key)` no SQL, `ORDER BY md5(id::text || seed) LIMIT 5` e hidratação só das 5 cartas sorteadas.
- Migração `drizzle/0007_card_game_runs.sql` + snapshot + `_journal.json` gerados por `drizzle-kit generate`: apenas `card_game_runs` e o índice `(finished_at, user_id)`.

### Serviço, contrato e rotas

- `src/server/gamification/card-game-service.ts` (131 linhas): cartas públicas sem gabarito, tradução única de `ArenaError` para 400/404/409/410 e mensagens pt-BR de `ARENA_MESSAGES`.
- `src/shared/gamification/arena.ts` (67 linhas) e `contracts.ts` (413 linhas): contrato único sem `planTier` em `UserPreferencesUpdate`.
- `src/server/routes/v1.ts` (937 linhas): duas rotas finas com `requireAuth`, validação de UUID em `helpers/arena-params.ts` (11 linhas) e identidade de fórum/chat em `helpers/session-author.ts` (17 linhas); `authorName`/`authorLevel` e `planTier` do corpo são ignorados.

### Defesa perimetral e infraestrutura

- `src/server/middleware/security-headers.ts` (51 linhas): `nosniff`, `Referrer-Policy`, `X-Frame-Options`, HSTS somente em HTTPS e CSP por ambiente (HMR/fonts em dev, sem `unsafe-eval` em prod); página de logs fica sem CSP, com os demais headers. Uma única montagem em `app.ts`.
- `src/server/repositories/profile-ownership.ts` (20 linhas): `assertOwnedStudyProfile` valida `study_profiles` dentro da transação do `submit`, antes do insert; `postgres.ts` recebe uma única chamada.
- `src/server/dev-log-routes.ts`: `requireAuth` no `POST /api/v1/dev/logs`.
- `compose.yaml`: bind `127.0.0.1:5432:5432` e `COMPOSE_DB_PASSWORD` obrigatório via `:?` no `POSTGRES_PASSWORD` e no `DATABASE_URL` do app; comentário `podman-compose`/`COMPOSE_*` preservado e estendido.

### Interface e testes

- `src/components/arena/*` e `src/App.tsx` (549 linhas): lobby/mesa/resultado, medidor com `multiplierForCombo(answered)` (Q7), sem veredito em tempo real, acessibilidade, dark mode e 320px sem scroll horizontal.
- `tests/client/arena-q7-copy.test.ts` (55), `tests/server/card-game-scoring.test.ts` (105), `tests/server/card-game-routes.test.ts` (369), `tests/server/arena-p2.test.ts` (178), `tests/server/security-headers.test.ts` (82), `tests/server/session-and-ownership.test.ts` (172) e o caso extra em `dev-log-routes.test.ts` (158). PGlite em memória e servidor efêmero, sem rede ou segredos.

## Decisões registradas

1. **Q1–Q6 sem reabertura.** Combo anterior ao acerto, `round(10 × mult)`, score sem teto, pool deduplicado por chave canônica, pool < 5 → 409, respostas inválidas → 400 com run aberto, evento `card_game_score` no-op.
2. **Teto diário é só da Arena** e a janela UTC vem de `dayBounds()` com `now()` do servidor.
3. **Um run aberto por usuário**; segundo `finish` devolve `replayed: true` sem novo XP.
4. **Fonte única de texto**: erros em `ARENA_MESSAGES`, rótulos em `ArenaMessages.ts`.
5. **CSS compacto** com supressão de formatação apenas em `arena.css`.
6. **`postgres.ts` com delta líquido negativo:** 2843 → 2837 (−6): `planTier` removido da escrita e uma chamada de posse adicionada. Nenhuma regra duplicada.
7. **Sem dependências/env novos:** `package.json`, lockfile e `.env.example` intactos; sem `helmet` e sem testing-library.
8. **`REVIEW.md` não é escrito pelo autor**; o autor não autoaprova.
9. **Q7 sem nova rota e sem vazar gabarito:** `combo-display.ts` centraliza o rótulo potencial/final.
10. **A1 — teto atômico:** lock transacional por usuário antes de qualquer leitura; `granted` e `xpRemainingToday` recalculados na transação; replay não credita XP. Contrato e regras de XP inalterados.
11. **A2 — amostragem no SQL:** `md5(id || seed)` com `LIMIT 5`, hidratação apenas das 5 cartas, run aberto reaproveitado antes do sorteio; dedupe por `canonicalKey` e seed determinística preservados.
12. **A3 — `runId` inválido é 404 pt-BR** sem tocar no banco.
13. **B1 — `planTier` não é do cliente:** removido do contrato e da escrita; leitura informativa em `mapUser` permanece.
14. **B2 — identidade da sessão:** helper único para `uid`/`name`/`level`; corpo forjado ignorado.
15. **B3 — headers próprios:** CSP por ambiente e exceção explícita na página de logs, sem lib nova.
16. **B4 — Postgres local e sem senha padrão:** `:?` falha cedo; bind só em loopback.
17. **B5 — posse de perfil:** validação no mesmo tipo de transação usada no `submit`.
18. **B6 — ingestão de dev logs autenticada; B7 fica de fora:** os 8 achados moderados são majors de build (`drizzle-kit`/`esbuild`, `vite-plugin-pwa`/`workbox-build`/`glob`/`minimatch`), registrados como tarefa futura, sem tocar `package.json`/lockfile.

## Como validar cada achado

| Achado | Validação hermética / comando |
|---|---|
| A1 | `npx vitest run tests/server/arena-p2.test.ts` — dois finishes concorrentes com teto 100 (60 + 40 = 100) e replay sem XP; `card-game-routes.test.ts` cobre rollback do avaliador e `xpRemainingToday` pós-crédito. |
| A2 | Mesmo arquivo: mesma seed ⇒ mesmos 5 ids; hidratação só desses ids; segundo `start` devolve o mesmo `runId`/`seed` sem novo run. |
| A3 | Mesmo arquivo: `finish` com `não-e-uuid` ⇒ 404 e `ARENA_MESSAGES.notFound` (helper `arena-params.ts`, antes do banco). |
| B1 | `npx vitest run tests/server/session-and-ownership.test.ts` — PATCH com `planTier: 'free'` mantém `premium_trial`. |
| B2 | Mesmo arquivo: `authorName`/`authorLevel` forjados no fórum/chat são ignorados; sessão fornece nome e nível. |
| B3 | `npx vitest run tests/server/security-headers.test.ts` — headers em JSON/HTML, CSP dev vs prod, sem CSP em `/dev/logs`, HSTS só com HTTPS. |
| B4 | `COMPOSE_DB_PASSWORD=validation-only podman compose config` (ok, bind `127.0.0.1:5432:5432`); sem a variável falha com `defina COMPOSE_DB_PASSWORD no ambiente`. |
| B5 | `npx vitest run tests/server/session-and-ownership.test.ts` — `profileId` alheio rejeita e não insere tentativa. |
| B6 | `npx vitest run tests/server/dev-log-routes.test.ts` — POST sem sessão ⇒ 401. |
| B7 | Sem código nesta entrega; confirmar ausência de diff em `package.json`/lockfile com `git diff --name-only`. |

## Contagem de linhas e limites

| Arquivo | Base | Antes do P2 | Depois | Limite | Situação |
|---|---:|---:|---:|---:|---|
| `src/server/routes/v1.ts` | 915 | 937 | 937 | 937 | intocado no P2 |
| `src/repositories/contracts.ts` | 403 | 414 | 413 | 413 | −1 (B1) |
| `src/App.tsx` | 544 | 549 | 549 | 556 | ok |
| `src/server/repositories/postgres.ts` | 2843 | 2843 | 2837 | delta ≤ 0 | −6 (B1 −8, B5 +2) |
| `src/server/repositories/PostgresRepository.ts` | 457 | 460 | 460 | 470 | ok |
| `src/repositories/postgres/PostgresRepository.ts` | 607 | 623 | 623 | 625 | ok |
| `src/server/db/schema.ts` | 595 | 620 | 620 | pré-existente >300 | sem mudança no P2 |
| `src/server/app.ts` | 513 | 513 | 515 | 600 | +1 import +1 `app.use` |
| `src/server/gamification/card-game.ts` | — | 141 | 141 | 160 | ok |
| `src/server/gamification/card-game-service.ts` | — | 153 | 131 | 160 | −22 (A1/A2) |
| `src/server/repositories/card-game-runs.ts` | — | 215 | 216 | 220 | +1; extração autorizada abaixo |
| `src/server/repositories/arena-pool-query.ts` | — | — | 64 | 80 | novo, extração A2 |
| `src/shared/gamification/arena.ts` | — | 67 | 67 | 80 | ok |
| `src/server/middleware/security-headers.ts` | — | — | 51 | 180 | novo (B3) |
| `src/server/routes/helpers/arena-params.ts` | — | — | 11 | 40 | novo (A3) |
| `src/server/routes/helpers/session-author.ts` | — | — | 17 | — | novo (B2) |
| `src/server/repositories/profile-ownership.ts` | — | — | 20 | 50 | novo (B5) |
| componentes `src/components/arena/*` | — | 13–121 | 13–121 | 180 cada | ok |
| `src/components/arena/arena.css` | — | 75 | 75 | 180 | ok |
| `tests/client/arena-q7-copy.test.ts` | — | 55 | 55 | 300 | ok |
| `tests/server/card-game-scoring.test.ts` | — | 105 | 105 | 300 | ok |
| `tests/server/card-game-routes.test.ts` | — | 369 | 369 | 369 (congelado) | sem crescimento |
| `tests/server/arena-p2.test.ts` | — | — | 178 | 300 | novo |
| `tests/server/security-headers.test.ts` | — | — | 82 | 120 | novo |
| `tests/server/session-and-ownership.test.ts` | — | — | 172 | 300 | novo |
| `tests/server/dev-log-routes.test.ts` | — | 156 | 158 | — | +2 (B6) |
| `drizzle/meta/0007_snapshot.json` | — | 3258 | 3258 | gerado | artefato automático |

## Verificações

- `npm run typecheck` — sem erros (TS estrito).
- `npm run check` — sem erros; 32 infos `useLiteralKeys` pré-existentes, nenhuma nesta entrega.
- `npm test` — 39 arquivos, 266 testes aprovados (254 do baseline em `836c653` + 12 novos do hardening P2). Uma execução intermediária teve um timeout intermitente em `question-scale-schema.test.ts` sob carga; teste isolado e rerun completo passaram.
- `npm run build` — build de produção concluído (apenas aviso pré-existente de chunk > 500 kB).
- `git diff --check 94418a5..HEAD` e `git diff --check` (árvore de trabalho) — sem erros de whitespace.
- `podman compose config` — válido com `COMPOSE_DB_PASSWORD`; falha cedo sem ele.
- `node scripts/agentic-gate.mjs branch|invariants|manifesto` — OK.
- `npm run agent:check` — pendente somente do novo `REVIEW.md` do QA.

## Como reproduzir

1. `npm test -- tests/server/arena-p2.test.ts tests/server/security-headers.test.ts tests/server/session-and-ownership.test.ts tests/server/dev-log-routes.test.ts` — 20 testes herméticos (12 novos), sem rede.
2. No app autenticado, abrir **Arena de Cartas**: 5 cartas sem gabarito, medidor só com multiplicador potencial, resultado com acertos/score/XP/teto restante; segundo `finish` não credita XP.
3. Fórum/chat com `authorName` forjado no corpo: o nome exibido é o da sessão; PATCH de preferências com `planTier` não altera o plano.
4. `POST /api/v1/dev/logs` sem sessão ⇒ 401; página `/dev/logs` abre com os demais headers, porém sem CSP.
5. `COMPOSE_DB_PASSWORD=validation-only podman compose config` mostra o bind em `127.0.0.1`; sem a variável o compose falha antes de subir.

## Riscos

- **Concorrência real:** a prova é hermética em PGlite (uma conexão); o lock `pg_advisory_xact_lock` segue o padrão já usado em `postgres.ts`, mas não houve teste de carga em Postgres remoto.
- **CSP/PWA:** `connect-src` em dev cobre HMR e `style-src` mantém `'unsafe-inline'` para fontes; mudanças futuras em PWA/workbox podem exigir revisão do CSP.
- **Seed/mão:** `md5(id || seed)` troca a mão de uma mesma seed em relação à versão anterior; aceito porque a seed é gerada no `start` e nenhuma run sobrevive ao TTL de 30 min.
- **B7:** 8 avisos moderados de dependências de build permanecem; correções são majors e ficam para tarefa futura autorizada.
- **`planTier`:** sem caminho de escrita até existir rota admin/webhook de cobrança.

## Pendência

`docs/deliveries/feat-arena-cartas-fase2/REVIEW.md` deve ser reemitido pelo QA, com um veredito por arquivo deste manifesto e `APROVADO` (P0=0/P1=0). O autor não autoaprova a entrega e não faz merge, push, tag, PR ou alteração no GitHub sem autorização explícita.
