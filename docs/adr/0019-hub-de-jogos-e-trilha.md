# 0019 — Hub de Jogos e Trilha do Concurso

- **Status:** Aceito
- **Data:** 2026-11-30
- **Relacionados:** [0014](./0014-artefatos-entrega-por-branch.md), [0016](./0016-gamificacao-medalhas-e-arena-de-cards.md), [0017](./0017-arena-de-cards.md), [0018](./0018-security-hardening.md), `../../specs/jogos-hub-fase3.md`, `../../plans/jogos-hub-fase3-plano.md`

---

## Contexto

O usuário pediu a próxima rodada: em vez de só a Arena de Cartas, uma página **"Jogos"** no header com a Arena dentro dela e **pelo menos 3 jogos novos**, entregues **um por vez**, com escolha de **matéria/disciplina ou aleatório** em todos. A Arena Fase 2 + hardening já está mesclada na `main` local (`d9a43fd`, QA 43/43, Security LIBERADO); `origin/main` segue em `94418a5` sem autorização de push. O PM escreveu `specs/jogos-hub-fase3.md` com a Entrega A (Hub + Trilha do Concurso) e o outline das Entregas B (Memória) e C (Bingo).

A restrição de arquitetura é a mesma das rodadas anteriores: `v1.ts` 937/937, `contracts.ts` 413/415, `postgres.ts` delta ≤0, `App.tsx` 549/556; regra permanente de clean code (sem repetição, sem arquivo longo, reaproveitar funções). O hardening A1–A3/B1–B6 fixou lock por usuário, pool SQL limitado e teto atômico — nada disso pode ser copiado.

## Decisão

1. **Hub sem router.** `GamesHub` (`src/components/games/`) é o dono da navegação interna por estado (`useState`), com Arena ativa por default; o item `arena` sai do header e vira `games`. Sem query/hash: o app não tem router e duas fontes de verdade (URL + estado) custariam mais do que o benefício. Deep link antigo abre `games` com a Arena ativa.

2. **Trilha do Concurso é o primeiro jogo novo.** Tabuleiro 5×5 serpenteante, uma questão por casa buscada sob demanda (`md5(id || seed || index)` no pool SQL, `LIMIT 1`), nunca 25 de uma vez. Acerto avança 1; erro recua 1 (mínimo 1); escada exige questão bônus para subir; cobra é questão eliminatória (erro desce). Última casa também tem questão; `finish` ao resolvê-la ou ao abandonar.

3. **Servidor é a única autoridade.** Cliente envia só `questionId`/`optionKey` da casa atual; acerto, movimento, `score` e XP são recalculados no servidor. Gabarito nunca sai no `start`/`answer` — mesmo contrato de sigilo da Arena (R1). `uid` do corpo é ignorado; `requireAuth` + `req.user!.uid` em todas as rotas.

4. **Run própria, helpers compartilhados.** `trilha_runs` nova na migração 0008 (estado do tabuleiro, respostas, posição, seed, teto), com idempotência por `UPDATE...RETURNING`, TTL de 30 min e lock por usuário. Generalizar `card_game_runs` em `game_runs` com `kind` exigiria migração de dados e reabertura do parecer de segurança da Arena — rejeitado por agora, reavaliado na Entrega B/C.

5. **Economia compartilhada, teto global.** `MAX_XP_PER_DAY = 100`, `RUN_TTL_MINUTES`, `dayBounds`, `applyDailyCeiling` e `pg_advisory_xact_lock(hashtext(userId))` saem de `card-game.ts`/`card-game-runs.ts` para `src/server/gamification/economy.ts`; a soma diária passa a incluir **Arena + Trilha** na mesma janela UTC. `card-game.ts` reexporta os nomes antigos — zero mudança de regra na Arena. `MAX_XP_PER_RUN = 60` vale para cada jogo.

6. **Pool generalizado.** `arena-pool-query.ts` vira `game-pool-query.ts` com `pgDrawGameQuestionIds(seed, subject?)`, `pgHydrateGameCards` e `pgListGameSubjects()` (GROUP BY do pool `approved`, para o seletor sem lista duplicada). `DISTINCT ON (canonicalKey)` e o filtro de gabarito válido permanecem.

7. **Fronteiras de arquivo respeitadas por extração.** Rotas de gamificação saem de `v1.ts` para `gamification-routes.ts` (4 rotas antigas + 3 novas); tipos da Trilha ficam em `src/shared/games/trilha.ts`, importados por `contracts.ts`; `postgres.ts` não cresce (usa `addXpAndCheckStreak`/`evaluateAchievements` existentes). Nenhum arquivo novo acima de 300 linhas.

8. **Visual sem dependência nova.** SVG/CSS com tokens do projeto, peão animado por transição CSS, `prefers-reduced-motion`, foco visível, `aria-live`, dark mode e 320 px; textos pt-BR centralizados em `TrilhaMessages`. Medalhas específicas da Trilha ficam para ADR próprio — o evento `card_game_score` (no-op) é reaproveitado sem mexer em `catalog.ts`/`evaluator.ts`.

9. **Escopo da rodada.** Entregas B (Memória, 8 pares, 30 XP) e C (Bingo de conceitos, cartela 3×3/4×4, 20 XP) seguem com spec própria antes do código, usando o mesmo hub/economia/pool. Jogos de grupo (Taboo, Monikers, Codenames, Pictionary, Stump, Two Truths) e os solo Conecta 4 / Caça-Palavras ficam no catálogo futuro.

10. **Base e publicação.** Manifesto da Entrega A declara base `d9a43fd` (main local, já com a rodada anterior mesclada). `origin/main` em `94418a5`; push/merge/tag só com autorização explícita. Cada entrega passa por PM → Arquiteto → Dev → QA → Security → DevOps, com revisor independente e `agent:check` verde.

## Consequências

**Positivas.** Hub único, três jogos progressivamente no mesmo lugar, reutilização auditável de run/pool/lock/XP, sem duplicação de regra de negócio na UI, teto anti-farm desde o primeiro jogo novo.

**Negativas.** Extrair economia e rotas toca arquivos já auditados da Arena — exige que QA/Security revalidem a Rodada A inteira, não só o novo. Tabela `trilha_runs` duplica colunas de `card_game_runs` (mitigada por helpers comuns). Um jogo por vez torna a rodada mais longa, mas mantém cada diff revisável.

**Neutras.** Nenhuma dependência/env nova; `floor(xp/250)+1` e os XP de estudo intactos; nenhuma medalha nova nesta entrega.

## Alternativas consideradas

- **Query/hash para navegação do hub:** rejeitado — app sem router, duas fontes de verdade.
- **Generalizar `game_runs` com `kind`:** rejeitado agora — migração de dados e reabertura do parecer da Arena; reavaliar com 3 jogos.
- **Carregar 25 questões no start:** rejeitado — payload e superfície de vazamento do gabarito.
- **Copiar o padrão de run da Arena:** rejeitado — viola regra permanente de clean code; tudo compartilhado por import.
- **Teto por jogo:** rejeitado — permitiria farm até 400 XP/dia entre 4 jogos e desequilibraria `floor(xp/250)+1`.
- **Incluir jogos de grupo já agora:** rejeitado — PWA individual, sem salas; fora do "um por vez".

## Critérios de aceitação vinculados

H1–H4, S1–S3, T1–T12, V1–V5 e G1–G3 em `specs/jogos-hub-fase3.md`; decisões e limites em `plans/jogos-hub-fase3-plano.md`. Nenhuma publicação sem o parecer do QA, do Security e a autorização explícita do usuário.

## Estado de implementação

As rotas antigas de conquistas, fixação e Arena continuam em `src/server/routes/v1.ts`; a Trilha foi extraída para `src/server/routes/trilha-routes.ts` e a Memória para `src/server/routes/memory-routes.ts`, montadas em `src/server/app.ts` antes do `v1.ts`. O arquivo `gamification-routes.ts` citado na decisão 7 não foi criado: a extração aconteceu por router próprio do jogo, preservando as rotas existentes em `v1.ts`.
