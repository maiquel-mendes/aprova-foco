# 0020 — Jogo da Memória: pares pergunta → resposta

- **Status:** Aceito
- **Data:** 2026-11-30
- **Relacionados:** [0014](./0014-artefatos-entrega-por-branch.md), [0017](./0017-arena-de-cards.md), [0018](./0018-security-hardening.md), [0019](./0019-hub-de-jogos-e-trilha.md) (Aceito — não reaberto), `../../specs/jogo-memoria.md`, `../../plans/jogo-memoria-plano.md`

## Contexto

A Entrega A entregou o hub "Jogos" com Arena e Trilha (`a8e9aec`, QA 38/38, Security LIBERADO). A Entrega B ativa o card Jogo da Memória: 8 pares (16 cartas) por seed, frente com o enunciado e verso com resposta correta + fonte do registro. Servidor valida o par; o cliente nunca decide o match. O usuário autorizou o CTO a fechar Q1–Q8 sem esperar resposta; recomendações do PM aceitas salvo dois desvios de localização registrados no plano. Restrições: `v1.ts` 937/937, `postgres.ts` delta 0, `contracts.ts` só via `contracts/games.ts`, nenhum arquivo novo >300 linhas, reuso por import sem duplicação.

## Decisão

1. **Hub e estado.** "Jogo da Memória" passa a card ativo; Bingo é o único "em breve". Arena segue como aba default; `memory` entra no estado interno do `GamesHub`, sem URL/router novo (Q1).
2. **Contrato.** `IMemoryRepository` em `src/repositories/contracts/games.ts` (arquivo já criado na Entrega A), reexportado em `contracts.ts` (+2 linhas, 416/416); tipos em `src/shared/games/memory.ts` (Q2).
3. **Pool.** Exigem-se 8 questões `approved` distintas via `DISTINCT ON (canonicalKey)`; pool < 8 → 409 pt-BR sem revelar contagem. Seed + pool ⇒ tabuleiro idêntico (Q3).
4. **Viradas.** A UI desabilita a terceira carta durante a resolução; o servidor também rejeita 400 pt-BR se chamado diretamente. Contadores e par são decididos no servidor, dentro da transação (Q4).
5. **Teto global.** `game-xp.ts` (em `src/server/repositories/`, não em `gamification/`) passa a somar `card_game_runs + trilha_runs + memory_runs` na janela UTC, sob `pg_advisory_xact_lock(hashtext(userId))` como primeira instrução; sem função paralela. Mudança em código auditado exige re-revisão de QA e Security (Q5).
6. **Fonte.** `sourceId` é lido de `question_sources` no servidor (`title`, `board`, `year`, `sourceKind` de `questions`); campo `source` do cliente é ignorado; sem fonte, a linha é omitida — nada inventado (Q6).
7. **XP.** 30 XP fixos no `finish` válido, dentro do teto global de 100; `score` calculado à parte por `scoreRun()`, sem nova regra de multiplicador (Q7).
8. **Run.** `memory_runs` aditiva na migração 0009, com índice `(finished_at, user_id)`; gabarito nunca gravado. Idempotência por `UPDATE ... WHERE status='open' RETURNING`, expiração 30 min, `userId` só da sessão, UUID validado por `gameRunId()` → 404 pt-BR, XP + `evaluateAchievements` na mesma transação, replay sem XP (Q8).
9. **Fronteiras.** Rotas em `src/server/routes/memory-routes.ts` montadas em `app.ts`; persistência em `src/server/repositories/memory-runs.ts`; serviço em `src/server/gamification/memory-service.ts`; regras puras em `src/server/gamification/memory.ts`; reuso de `economy.ts`, `game-pool-query.ts`, `game-run-params.ts`, `scoreRun`, `SubjectPicker` e `games-copy.ts`.

## Consequências

**Positivas.** Terceiro jogo no mesmo hub, economia anti-farm única, gabarito e fonte sob autoridade do servidor, nenhuma dependência/env nova e contrato único preservado.

**Negativas.** `game-xp.ts` e `contracts.ts` são tocados depois de auditados — QA e Security reavaliam a entrega inteira. `memory_runs` duplica colunas de run (mitigada por helpers compartilhados). O custo de sortear/hidratar 8 questões por partida é maior que o da Arena, aceito pelo tamanho fixo do tabuleiro.

**Neutras.** ADR-0019 permanece `Aceito`; Arena e Trilha não mudam; medalhas seguem com o evento no-op `card_game_score`.

## Alternativas consideradas

- **Função de teto paralela só para Memória:** rejeitada — farm e duplicação de regra.
- **Generalizar `game_runs` agora:** rejeitada — reabertura dos pareceres da Arena/Trilha; reavaliar após a Entrega C com ADR próprio.
- **Confiar no match do cliente:** rejeitada — quebra R1 e autoridade do servidor.
- **Inventar fonte no cliente:** rejeitada — informação jurídica errada; fonte vem do registro.
- **Menos de 8 questões com pares repetidos:** rejeitada — enunciado repetido e resultado degenerado.

## Critérios de aceitação

H1–H3, S1–S3, M1–M12, V1–V5, G1–G4 em `specs/jogo-memoria.md`; limites, ondas e testes em `plans/jogo-memoria-plano.md`. Nenhum merge, push, tag ou publicação sem parecer do QA, do Security e autorização explícita do usuário.

## Estado de implementação

`IMemoryRepository` é definido em `src/repositories/contracts/games.ts` e **importado** por `src/repositories/contracts.ts` para tipar `IAppRepositories.memory`; não há reexport nominal. Consumidores importam diretamente de `contracts/games.ts`.
