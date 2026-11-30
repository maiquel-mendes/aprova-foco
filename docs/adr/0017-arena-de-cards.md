# 0017 — Arena de Cartas: pontuação no servidor e fronteiras de módulo

- **Status:** Aceito
- **Data:** 2026-11-29
- **Relacionados:** [0016](./0016-gamificacao-medalhas-e-arena-de-cards.md) (decisões 7–9), [0001](./0001-backend-unico-better-auth.md), [0010](./0010-estado-aluno-offline.md), [0014](./0014-artefatos-entrega-por-branch.md), [contexto do projeto](../agents/00-contexto-projeto.md), [papel do Arquiteto](../agents/01-arquiteto.md), `../../specs/arena-cartas-fase2.md`, `../../plans/arena-cartas-fase2-plano.md`

---

## Contexto

A Fase 0+1 da gamificação está publicada (`94418a5`, CI #5 verde): catálogo de medalhas em código, avaliador idempotente, ilustração por composição em `MedalBadge.tsx`. O ADR 0016 já fixou as bases da Arena — `start` sorteia cinco questões aprovadas sem gabarito, `finish` recebe só `answers[]` e o servidor recalcula, run de uso único com TTL de 30 min, teto de 100 XP/dia e 60 XP/partida com `now()` do servidor, sem power-ups e sem ranking global.

O que o 0016 **não** decidiu é onde esse código mora. Essa é a pergunta real desta entrega, porque o repositório tem três arquivos no limite: `src/server/repositories/postgres.ts` (2.843 linhas), `src/server/routes/v1.ts` (915) e `src/App.tsx` (544). O requisito do usuário é explícito — arquivos longos não crescem, nada de duplicação. Além disso a spec do PM (`specs/arena-cartas-fase2.md`) deixou seis perguntas abertas (Q1–Q6) que só podem ser fechadas junto com a fronteira de módulos, já que ambas determinam o desenho. Após a implementação, o REVIEW da Arena levantou um P1 em UX2 (`ComboMeter` fixo em zero) que levou à decisão Q7 do CTO, registrada abaixo como decisão 11.

## Decisão

1. **Scoring é função pura, isolada de infraestrutura.**
   `src/server/gamification/card-game.ts` exporta `drawQuestions`, `validateAnswers`, `scoreRun`, `applyDailyCeiling`, `isRunExpired` e as constantes nomeadas (`COMBO_MULTIPLIERS`, `SCORE_STEP_XP = 10`, `MAX_XP_PER_RUN = 60`, `MAX_XP_PER_DAY = 100`, `RUN_TTL_MINUTES = 30`, `HAND_SIZE = 5`). Zero import de Drizzle, Express ou repositório. Toda calibragem de economia é mudança de constante, não de regra.

2. **Multiplicador indexado pelo combo anterior ao acerto.**
   `combo 0 → ×1`, `1 → ×1.5`, `2 → ×2`, `3 → ×2.5`, `≥4 → ×3`; erro zera o combo. XP por acerto é `round(10 × multiplicador)`; `score` é `10 × multiplicador` por acerto, **sem** os tetos — os tetos limitam XP, não placar. Partida trunca em 60 XP, dia em 100 XP.

3. **Persistência em arquivo próprio, não em `postgres.ts`.**
   `src/server/repositories/card-game-runs.ts` concentra o acesso a `card_game_runs` e ao pool de questões. `postgres.ts` **não cresce em nenhuma linha**. O `finish` roda em transação com `UPDATE ... WHERE status='open' RETURNING` — o run é consumido uma única vez e a segunda chamada devolve o resultado anterior sem novo XP. O teto diário soma `xp_awarded` dos runs da Arena finalizados no dia, com a janela derivada de `now()` do servidor; XP de outros eventos não é descontado do teto.

4. **XP e medalha são reaproveitados, nunca reimplementados.**
   `pgFinishCardGameRun` importa `addXpAndCheckStreak` e `evaluateAchievements` do módulo existente. Nível (`floor(xp/250)+1`), ofensiva e concessão de medalha seguem com um único dono. O evento `{kind:'card_game_score', score}` é registrado no `finish` mesmo sem medalha ativa (Q6) e hoje é *no-op* no avaliador.

5. **Orquestração em serviço, rota sem lógica.**
   `src/server/gamification/card-game-service.ts` liga puro + persistência e traduz falha de domínio em `ArenaError` com código. Em `v1.ts` entram apenas duas rotas finas com `requireAuth` e `req.user!.uid`. Rejeitado criar um router filho: seria uma segunda fronteira de API para duas rotas, com mais cerimônia do que ganho.

6. **Pool do sorteio é determinístico e honesto.**
   Todas as questões `approved` com gabarito e alternativas válidas, `DISTINCT` por `canonicalQuestionKey` quando presente, ordenadas por `id` antes de aplicar a seed. Sem viés por disciplina/dificuldade/banca nesta entrega. Pool com menos de 5 → **409** em pt-BR, sem run (Q2/Q3).

7. **Contrato único é estendido, não duplicado.**
   `IGamificationRepository` ganha `startCardGame` e `finishCardGame`, com tipos vindos de `src/shared/gamification/arena.ts` (novo arquivo de tipos/rótulos compartilhados). Não existe `IArenaRepository` paralelo: `IAppRepositories` continua sendo o único ponto de entrada da UI.

8. **Migração 0007 estritamente aditiva.**
   Só `card_game_runs` e o índice `(finished_at, user_id)`. Nenhuma coluna em tabela existente, nenhuma medalha nova, nenhum índice por `score`. O weekly da Fase 3 usa esse índice; se precisar de `ORDER BY score DESC`, o índice próprio é decisão da Fase 3, não desta migração (Q5).

9. **UI em pasta coesa, sem monolito nem dependência nova.**
   `src/components/arena/` com `CardGameView` (orquestra estados), `CardGameLobby`, `CardGameTable`, `CardGameResult`, `CardFace`, `ComboMeter`, `XpCeilingBadge` e `ArenaMessages` (textos pt-BR centralizados), mais `arena.css`. Reaproveita glifos/tokens do `MedalBadge` e `apiFetch` via `getRepositories().gamification`. Nenhuma lib de animação: CSS com `prefers-reduced-motion`.

10. **Exceções de tamanho são nomeadas e limitadas.**
    Três arquivos existentes podem crescer, com teto e justificativa no plano: `v1.ts` (+22), `contracts.ts` (+12), `App.tsx` (+12). Qualquer outro aumento exige aprovação individual do Arquiteto. É o preço de manter contrato único e navegação única em vez de abrir uma segunda arquitetura para uma feature.

11. **Q7 (CTO, pós-REVIEW) — combo visível sem gabarito e sem terceira rota.**
    O REVIEW da Arena reprovou com P1: `src/components/arena/CardGameTable.tsx:44` deixava `<ComboMeter combo={0} multiplier={1} />`, sem feedback de combo durante a partida (UX2). A correção **não** cria endpoint de feedback: uma terceira rota mudaria `IGamificationRepository` e, ao dizer "acertou/errou" antes do `finish`, quebraria R1. Também **não** revela acerto em tempo real. A mesa passa a mostrar o **multiplicador potencial** da escada calculado no cliente com `multiplierForCombo(answered)` — função pura já exportada por `card-game.ts` — indexado pelo número de cartas respondidas, com rótulo explícito em pt-BR (`ARENA_COPY`) de que é potencial e será confirmado pelo servidor no fim. O resultado segue com combo/score **reais e autoritativos** do `finish`; o erro zera o combo **no resultado**, onde o gabarito final é conhecido. Neto: zero nova rota, zero vazamento de gabarito, reaproveitamento de função pura existente. A correção é feita pelo Dev e reavaliada pelo QA antes de qualquer integração.

12. **Emenda de hardening (A1–A3, Security/Arquiteto, 2026-11-29).** Nenhuma regra de valor muda: escada, `round(10×mult)`, score sem teto, 60/partida, 100/dia, UTC, idempotência, gabarito só no fim e Q7 permanecem. Muda o **onde**: (a) o teto diário é somado e aplicado dentro da transação do `finish`, sob `pg_advisory_xact_lock(hashtext(user_id))`, para duas partidas paralelas não concederem 120 XP — `xpRemainingToday` vem da transação; (b) a amostragem com seed migra da regra pura em memória para SQL determinístico `ORDER BY md5(id::text || seed) LIMIT 5`, hidratando só 5 cartas e reaproveitando a run antes de sortear; (c) `runId` não-UUID responde 404 pt-BR em vez de 500. Detalhes em `plans/p2-security-hardening-plano.md` e ADR-0018 (rascunho). Uma mesma seed pode gerar mão diferente da versão anterior — aceito porque a seed nasce no `start` e nenhuma run sobrevive ao TTL de 30 min. A spec registra R2/R6/R15; o QA reavalia antes de qualquer publicação.

## Consequências

**Positivas.** A economia de XP nasce auditável: score só existe no servidor, run de uso único, teto com relógio do servidor. O scoring puro é testável sem banco e calibragem vira diff de constante. `postgres.ts` e as regras de XP/medalha continuam com um dono só, então a Arena não cria uma segunda verdade de progressão. A UI pode ser bonita sem biblioteca nova e sem arquivo gigante.

**Negativas.** A feature passa a ocupar cinco arquivos novos no servidor e uma pasta na UI — mais arquivos para navegar, em troca de fronteiras claras. O `start` devolve o mesmo run aberto dentro da janela, então o usuário não "re-sorteia" a mão até gostar — comportamento correto para a economia, mas menos flexível para quem quer jogar de novo em seguida (espera o TTL ou finaliza). As três exceções de tamanho são dívida registrada: a próxima feature que precisar de `v1.ts` deve considerar a extração de um router por domínio.

**Neutras.** `card_game_score` entra no avaliador sem medalha ativa; a expansão do catálogo poderá usá-lo sem novo deploy de transação. O placar semanal continua fora desta entrega, com o índice já preparado.

## Alternativas consideradas

- **Scoring no cliente, servidor só grava.** Rejeitada: `xp` é moeda do produto e o payload seria trivialmente forjável — mesma razão do 0016.
- **Colocar as funções da Arena em `postgres.ts`.** Rejeitada: o arquivo tem 2.843 linhas e a instrução do usuário é não crescer; além disso misturaria regra pura com I/O.
- **Router filho `routes/card-game.ts` montado em `createV1Router`.** Rejeitada nesta entrega: duas rotas não sustentam uma segunda fronteira de API; o custo de descoberta (onde a rota mora) supera o ganho de 22 linhas. Reavaliar quando houver um terceiro domínio de jogo.
- **`IArenaRepository` separado do `IGamificationRepository`.** Rejeitada: quebraria o contrato único e obrigaria a UI a conhecer dois pontos de entrada para a mesma área.
- **Persistir progresso/`score` agregado em tabela nova para o weekly.** Rejeitada: `card_game_runs.score` com o índice existente já responde à agregação; tabela nova seria otimização sem medição.
- **Biblioteca de animação (framer-motion e similares).** Rejeitada: dependência nova, peso no bundle, e a virada de carta cabe em CSS.
- **Endpoint leve de combo/feedback durante a partida (alternativa (a) do REVIEW).** Rejeitada pelo CTO em Q7: terceira rota, mudança de contrato e, ao anunciar acerto/erro antes do `finish`, furaria R1 ("gabarito só no fim").
- **Revelar acerto/erro em tempo real no cliente (alternativa (b) com veredito).** Rejeitada: o gabarito não volta no `start` e nenhuma heurística de cliente pode substituir o servidor sem vazar resposta. O cliente mostra só o multiplicador potencial.
- **Revisar UX2 para "combo revelado somente no resultado" (alternativa (c) do REVIEW).** Rejeitada: o usuário pediu jogo bonito e criativo como requisito; Q7 entrega feedback visual durante a partida sem sacrificar R1.

## Critérios de aceitação vinculados (da spec)

R1–R15 (regras e autoridade do servidor), CC1–CC6 (clean code: sem duplicação, arquivos dentro do limite, contrato único), UX1–UX7 (jogo bonito, acessível, responsivo a 320 px) e G1–G4 (entrega por branch, manifesto, REVIEW, `agent:check`) permanecem em `specs/arena-cartas-fase2.md`. Q1–Q6 e Q7 estão fechadas lá e no plano; este ADR registra o *porquê* arquitetural delas. UX2 passa a valer conforme Q7 (multiplicador potencial durante a partida; combo/erro reais só no resultado); R2/R6/R15 valem conforme a decisão 12 (hardening).

**P2 decididos pelo CTO:** teste de rotas de 369 linhas fica (9 cenários coesos); `biome-ignore-all format` em `arena.css` fica (sem regra escondida); texto de teto duplicado em `CardGameResult.tsx:66` deve ser corrigido pelo Dev para reaproveitar a mensagem compartilhada, sem literal duplicado.
