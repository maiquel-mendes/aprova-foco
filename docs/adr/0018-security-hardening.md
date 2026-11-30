# 0018 — Hardening de segurança P2: teto atômico, pool limitado e defesa perimetral

- **Status:** Proposto (rascunho do Arquiteto; entra como `docs/adr/0018-security-hardening.md` no primeiro commit da entrega, via `git mv`, pelo Dev)
- **Data:** 2026-11-29
- **Relacionados:** [0017](./0017-arena-de-cards.md) (Arena, decisões 1–12), [0016](./0016-gamificacao-medalhas-e-arena-de-cards.md), [0007](./0007-logs-dev-tempo-real.md) (logs de dev), [0014](./0014-artefatos-entrega-por-branch.md), [contexto do projeto](../agents/00-contexto-projeto.md), `../../specs/arena-cartas-fase2.md`, `../../plans/p2-security-hardening-plano.md`

---

## Contexto

A Arena de Cartas foi entregue em `feat/arena-cartas-fase2` (`836c653`), com QA `APROVADO` (P0=0/P1=0) e Security `LIBERADO`. O parecer de segurança não encontrou falha no diff, mas levantou três P2 na Arena (A1–A3) e sete achados pré-existentes (B1–B7). O usuário decidiu **"p2 primeiro"**: nenhum DevOps, merge, push, tag ou publicação antes das correções.

O desenho é limitado por arquivos no teto: `v1.ts` 937/937, `postgres.ts` 2843 com delta 0, `card-game-runs.ts` 215/220, `card-game-service.ts` 153/160, `contracts.ts` 414/415. A regra permanente do usuário — sem repetição, sem arquivo longo, reaproveitar funções — vale mais que a conveniência de colar código no fim do arquivo.

## Decisão

1. **Teto diário é transacional (A1).** A soma de `xp_awarded` do dia e o `applyDailyCeiling` saem de `card-game-service.ts` e entram na transação do `finish`, atrás de `pg_advisory_xact_lock(hashtext(user_id))` — padrão já usado em `postgres.ts`. A janela UTC continua vinda de `dayBounds()` com `now()` do servidor; `addXpAndCheckStreak` e `evaluateAchievements` permanecem na mesma transação, e o replay continua sem novo XP. `xpRemainingToday` passa a ser retornado pela transação.

2. **Amostragem no SQL, hidratação limitada (A2).** O `start` reaproveita a run aberta antes de sortear. Quando precisa sortear, usa `ORDER BY md5(id::text || seed) LIMIT 5` sobre o pool `approved`, deduplicado por `canonicalQuestionKey`/`id`, com gabarito válido; só as 5 cartas escolhidas são hidratadas. Mesma seed + mesmo pool ⇒ mesma mão, sem carregar a tabela em memória. Pool <5 continua 409 pt-BR (Q3).

3. **`runId` inválido é 404 (A3).** Validação de UUID em `src/server/routes/helpers/arena-params.ts`, antes do serviço; mensagem pt-BR vem de `ARENA_MESSAGES.notFound`. Nenhuma nova rota, nenhuma linha nova em `v1.ts`.

4. **`planTier` não é do cliente (B1, P1 pré-existente).** Campo removido de `UserPreferencesUpdate` e do ramo de escrita em `pgUpdatePreferences`. Leitura em `mapUser` permanece informativa. Escrita futura só por admin/webhook em rota própria, quando houver cobrança.

5. **Identidade vem da sessão (B2).** Helper único `session-author.ts` fornece `uid`, `name` e `level` de `req.user` para fórum e chat; `authorName`/`authorLevel` do corpo são ignorados. WebSocket já seguia esse padrão.

6. **Headers e CSP sem dependência nova (B3).** Middleware próprio com `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, CSP por ambiente e HSTS só em HTTPS. CSP de produção não usa `unsafe-eval`; `style-src` permite `'unsafe-inline'` e Google Fonts; `connect-src` cobre HMR em dev. Página de logs (dev/admin) fica sem CSP explícito para não quebrar o `<script>` inline, mas com os demais headers. Sem `helmet`.

7. **Postgres não é público e não tem senha padrão (B4).** `compose.yaml` passa a publicar `127.0.0.1:5432:5432` e exige `COMPOSE_DB_PASSWORD` com sintaxe `:?`, preservando o comentário sobre podman-compose e o prefixo `COMPOSE_*`.

8. **Posse de perfil verificada (B5).** `assertOwnedStudyProfile(profileId, userId, executor)` em módulo novo valida `study_profiles` dentro da transação do `submit`, antes do insert em `questionAttemptsTable`. `postgres.ts` recebe uma única chamada, sem crescimento líquido.

9. **Ingestão de dev logs exige sessão (B6).** `requireAuth` no `POST /api/v1/dev/logs`; o cliente de dev já envia credenciais. Cota por IP e restrição a admin da leitura/SSE permanecem.

10. **Dependências moderadas ficam para depois (B7).** Oito avisos em build (`drizzle-kit`/`esbuild`, `vite-plugin-pwa`/`workbox-build`/`glob`/`minimatch`), nenhum em runtime; correções são majors. Registradas como tarefa futura, sem `package.json`/lockfile nesta entrega.

11. **Exceções de tamanho continuam nomeadas.** `v1.ts` não cresce; `postgres.ts` tem delta líquido negativo; `app.ts` recebe uma linha; `card-game-runs.ts` pode extrair `arena-pool-query.ts` se passar de 220. Qualquer outro crescimento exige aprovação do Arquiteto.

12. **A Arena continua com a mesma promessa.** Mudam apenas o *onde* do cálculo do teto e da amostragem e o tratamento de `runId` inválido — ver decisão 12 do ADR-0017. Tetos 60/100, escada, score sem teto, idempotência, gabarito só no fim e Q7 permanecem intactos. Spec e ADR-0017 são emendados no mesmo commit da onda 1; o QA reavalia antes de qualquer publicação.

## Consequências

**Positivas.** Duas partidas paralelas não inflam XP; um `start` não lê a tabela inteira; um `runId` inválido não vira 500. Auto-promoção por `planTier`, falsa identidade no fórum e perfil alheio em tentativa deixam de ser possíveis. O servidor passa a ter defesa perimetral explícita e o Postgres deixa de escutar em todas as interfaces com senha fraca. Tudo sem dependência nova.

**Negativas.** A amostragem com `md5(id || seed)` muda a mão gerada por uma mesma seed em relação à implementação anterior — aceito porque a seed é gerada no `start` e nenhuma run sobrevive ao TTL de 30 min. O lock por usuário serializa finais do mesmo usuário (custo pequeno e necessário). HSTS e CSP exigem distinção dev/prod e uma exceção para a página de logs. `planTier` não terá caminho de escrita até existir rota admin/webhook.

**Neutras.** O contrato `IGamificationRepository` não muda; nenhuma rota nova é criada. O manifesto precisa ser recomputado de `changedFiles()` e o REVIEW reemitido com veredito para todos os arquivos — é o custo do gate, não uma mudança de regra.

## Alternativas consideradas

- **Ler o teto dentro da transação sem lock.** Rejeitado: `READ COMMITTED` não serializa duas transações que leem o mesmo total; o problema A1 continuaria.
- **Lock em linha da tabela de usuários (`SELECT ... FOR UPDATE`).** Rejeitado: bloqueia atualizações de perfil e cria ordem de lock diferente da já usada no repositório.
- **Cachear o pool em memória (A2).** Rejeitado: nova superfície de invalidação e estado, sem medição de volume que a justifique.
- **`helmet` (B3).** Rejeitado: dependência nova e política mais ampla que a necessária; `res.setHeader` explícito é suficiente e revisável.
- **Corrigir as 8 dependências agora (B7).** Rejeitado: majors com risco de quebra em build/PWA, fora do escopo "p2 primeiro" e sem necessidade em runtime.
- **Deixar `planTier` para a entrega de cobrança.** Rejeitado pelo CTO: é P1 pré-existente e a correção é barata nos mesmos arquivos.

## Critérios de aceitação vinculados

R1–R15, CC1–CC6, UX1–UX7 e G1–G4 em `specs/arena-cartas-fase2.md`. As decisões 1–12 do ADR-0017 permanecem, com a emenda registrada na decisão 12. Detalhes de implementação, limites por arquivo e ordem das ondas em `plans/p2-security-hardening-plano.md`. Nenhuma publicação sem o novo REVIEW do QA e a autorização explícita do usuário.
