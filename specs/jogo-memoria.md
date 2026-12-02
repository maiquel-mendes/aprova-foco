# Spec — Entrega B: Jogo da Memória (pares pergunta → resposta)

- **Autor:** PM
- **Data:** 2026-11-30
- **Status:** Proposta para o Arquiteto
- **Autossuficiente:** esta spec basta para o Arquiteto desenhar e o Dev implementar; referências apenas para contexto.
- **Fontes normativas:** `specs/jogos-hub-fase3.md` (spec da rodada — Entrega B), `plans/jogos-hub-fase3-plano.md` (ondas B/C), `docs/adr/0019-hub-de-jogos-e-trilha.md`, `specs/arena-cartas-fase2.md`, e o código atual em `src/components/games`, `src/server/gamification`, `src/server/repositories`.
- **Base:** `main` local em `a8e9aec` (Entrega A — hub + Trilha — já aprovada por QA/Security e mesclada). `origin/main` segue em `94418a5`, **sem push autorizado**. Branch nova da Entrega B sobre a `main` local.
- **Requisitos permanentes do usuário:** jogo **bonito e criativo**; **clean code** — sem repetição, sem arquivos longos, reaproveitar funções; **matéria/disciplina ou aleatório** em todos os jogos. Ambos são critérios de aceitação.
- **Autoridade para decidir:** o usuário autorizou o CTO a decidir dúvidas de escopo sem esperar resposta; as perguntas Q1–Q8 ao final vêm com **recomendação pronta** para decisão imediata.

---

## 1. Contexto e objetivo

O hub "Jogos" já reúne Arena de Cartas e Trilha do Concurso. O card **Jogo da Memória** está hoje desabilitado com "em breve". Esta entrega o ativa: **8 pares (16 cartas)** por partida — uma carta com o **enunciado/questão**, a carta parceira com a **resposta correta + fonte** (artigo/lei/banca/ano, quando houver). O jogador vira **duas cartas por vez**; o **servidor** valida se formam par. A fonte é lida do **registro da questão** (`questions.sourceId → question_sources`: `title`, `board`, `year`, `sourceKind`), **nunca do corpo do cliente**.

A economia já consolidada é reutilizada por **import, não por cópia**: seed, pool SQL, helper de `runId`, lock diário e teto global de XP. O limite de **100 XP/dia agora soma as três tabelas** (`card_game_runs` + `trilha_runs` + `memory_runs`) na mesma transação sob `pg_advisory_xact_lock(hashtext(userId))`.

**Objetivo:** um jogo de memória curto, visualmente agradável e hermético — com o gabarito conhecido só pelo servidor — jogável com disciplina específica ou aleatória, sem mexer na Arena, na Trilha nem no contrato de XP existente.

---

## 2. Escopo

1. **Hub:** card Jogo da Memória passa de "em breve" (desabilitado) a **ativo**, navegável por teclado; **Bingo segue como único "em breve"** (Q1). O estado interno do hub (sem query/hash, decisão Q1 da Entrega A) ganha o valor `memory` — Arena continua como aba default.
2. **Regras puras:** módulo `src/server/gamification/memory.ts` (novo, sem import de banco/rotas): composição dos 8 pares a partir da seed, decision de `match` e cálculo de `score` reaproveitando `scoreRun()` da economia compartilhada.
3. **Persistência:** tabela **`memory_runs`** na migração **0009** (aditiva): `id`, `user_id`, `status`, `seed`, `subject`, `card_ids`, `flips`, `matched_pairs`, `score`, `xp_awarded`, `started_at`, `finished_at`, `created_at` (+ índice `(finished_at, user_id)`). Nada em tabelas existentes.
4. **Serviço/persistência:** `src/server/repositories/memory-runs.ts` (novo) com o padrão de run da Arena/Trilha: `start` (cria run + devolve 16 cartas **sem gabarito**), `flip` (valida o par no servidor), `finish` (autoritativo, idempotente por `UPDATE ... WHERE status='open' RETURNING`, expiração 30 min) e o crédito de XP na mesma transação do avaliador, sob o lock global de jogos.
5. **Rotas:** módulo `src/server/routes/memory-routes.ts` (novo), montado uma vez em `app.ts`, com `requireAuth`, `userId` só de `req.user!.uid` e `runId` validado como UUID → 404 pt-BR antes do banco (via `gameRunId()` de `game-run-params.ts`). **`v1.ts` fica 937/937; `postgres.ts` delta 0.**
6. **Economia:** teto **30 XP/partida** e **100 XP/dia global** (Arena + Trilha + Memória) no `game-xp.ts` existente, com `withDailyGameLock` como primeira instrução da transação de `finish`.
7. **UI:** `src/components/games/memory/*` — `MemoryView`, `MemoryBoard`, `MemoryCard`, `memory.css` — com frente (`enunciado`) e verso (`resposta correta + fonte`) e feedback de acerto/erro. `SubjectPicker` existente é reutilizado; nenhum componente >300 linhas.
8. **Testes:** arquivos novos e herméticos (`tests/server/memory-scoring.test.ts`, `tests/server/memory-routes.test.ts`, `tests/server/memory-economy.test.ts`, `tests/client/memory-board.test.ts`); `card-game-routes.test.ts` (369) e os testes da Trilha **não crescem**.

---

## 3. Fora de escopo

1. Bingo de Conceitos (Entrega C) e todos os jogos de grupo do catálogo futuro (Taboo, Codenames, Pictionary etc.).
2. Matéria simultânea/múltiplas disciplinas por partida — **uma disciplina ou aleatório** por partida.
3. Menos ou mais de 8 pares configuráveis pelo usuário (número é constante); modo multiplayer/tempo real; chat.
4. Offline/placar semanal/ranking global; power-ups, loja, moeda.
5. Mudar regras da Arena ou da Trilha; mudar `floor(xp/250)+1`; alterar XP de attempt/simulado/PDF/upvote.
6. Novas dependências, novas env vars, mudança em `package.json`/lock.
7. Generalizar `card_game_runs` em `game_runs` (decisão Q4 da Entrega A: tabelas próprias até reavaliação futura).

---

## 4. Regras de negócio (numeradas)

1. **8 pares por seed:** a seed determina 8 questões `approved` distintas (`DISTINCT ON (canonicalKey)`) e a ordem das 16 cartas (`md5(id || seed || índice)`), por `game-pool-query.ts`. Mesma seed + mesmo pool ⇒ mesmo tabuleiro.
2. **Frente/verso:** a carta da frente mostra o **enunciado da questão**; a parceira mostra a **resposta correta + fonte** do registro da questão (`question_sources.title/board/year/sourceKind`). **A fonte nunca vem do corpo do cliente**; se o registro não tiver fonte preenchida, a carta mostra apenas a resposta (sem texto inventado).
3. **R1 — gabarito só no servidor:** `start` devolve 16 cartas com enunciado/resposta separadas **sem indicar qual é o par**, sem `correctOption` em campo algum e sem comentário/veredito. O servidor lê o gabarito apenas na validação do `flip`, dentro da transação.
4. **Virada de 2 cartas:** o estado da partida só aceita duas cartas abertas por vez; terceira virada antes de resolver o par é erro em pt-BR (Q4). O par é **sempre validado no servidor**: o cliente envia só os dois `cardIds`; o servidor confere se um é enunciado e o outro é a resposta correta da **mesma questão**.
5. **Acerto/erro:** par correto → cartas ficam abertas e `matched_pairs` aumenta; par errado → `flips` aumenta e as cartas viram de volta, com feedback em pt-BR. Contadores são do servidor.
6. **Disciplina ou Aleatório:** `SubjectPicker` existente; **Aleatório é o default**; pool com menos de 8 questões `approved` → **409 em pt-BR** e estado vazio no hub (Q3).
7. **XP:** ≤ **30 por partida**, dentro do **teto global de 100 XP/dia** somando `card_game_runs + trilha_runs + memory_runs` na janela UTC, dentro da transação e sob `pg_advisory_xact_lock(hashtext(userId))` como primeira instrução. Teto consumido → `score` integral, `xp_awarded = 0`, explicação em pt-BR. Dia definido por `now()` do servidor (nunca por `startedAt` do cliente).
8. **Run:** idempotente por `runId` (replay devolve o mesmo resultado, sem XP), expiração em 30 min para `open`, `userId` **sempre da sessão**, `finish` autoritativo; XP e `evaluateAchievements` na mesma transação, rollback sem XP.
9. **Reuso obrigatório (clean code):** importar `economy.ts`, `game-xp.ts`, `game-pool-query.ts`, `game-run-params.ts`, `scoreRun` e o padrão de run existente. **Nada copiado, nada reescrito.**
10. **Fronteira:** toda operação passa por `contracts.ts` (novo domínio `memory` em `IAppRepositories`, ou extensão de `games` — decisão do Arquiteto, Q2) e `apiFetch`; payload idêntico cliente/servidor.
11. **Limites de arquivo:** nenhum arquivo novo/modificado acima de 300 linhas sem justificativa documentada e aprovação do Arquiteto; `v1.ts` 937/937, `postgres.ts` delta 0, `card-game-routes.test.ts` 369/369.

---

## 5. Critérios de aceitação testáveis

Padrão da rodada: **H** (hub), **S** (seletor de matéria), **M** (mecânica/servidor), **V** (visual/acessibilidade), **G** (entrega/clean code).

### H — Hub e navegação

- **H1 — Card ativo:** Dado o hub Jogos, quando a Entrega B é aplicada, então o card **Jogo da Memória está ativo e navegável** por clique e teclado, e **Bingo é o único** com "em breve"/`aria-disabled`. Arena segue como aba default.
- **H2 — Sem regressão do hub:** Dado o hub com Memória aberta, quando se navega para Arena e Trilha e se joga, então ambas funcionam como antes; nenhum arquivo de `src/components/games/trilha/**` nem da Arena é modificado (verificação por `git diff`).
- **H3 — Sem deep link novo:** O estado do jogo ativo continua interno ao `GamesHub` (sem query/hash), conforme decisão Q1 da Entrega A; nenhuma rota/URL nova aparece.

### S — Matéria/disciplina ou aleatório

- **S1 — Default aleatório:** Dado o início da partida sem escolha, então as 8 questões vêm de disciplinas variadas (pool global de `approved`).
- **S2 — Disciplina escolhida:** Dado o usuário escolhe uma disciplina com ≥8 questões `approved`, então as 8 cartas-questão são todas dessa disciplina e a seed mantém determinismo dentro do filtro.
- **S3 — Pool insuficiente:** Dada disciplina com menos de 8 questões `approved`, então `start` responde **409 com mensagem pt-BR** e o hub mostra estado vazio com explicação e botão desabilitado; a mensagem não revela quantas questões existem nem gabarito algum. Comando: `npm test -- tests/server/memory-routes.test.ts` → passa.

### M — Mecânica e servidor

- **M1 — 16 cartas, 8 pares, sem gabarito:** Dado `POST /games/memory/start` autenticado, então a resposta contém `runId`, `seed` e **16 cartas**, metade com enunciado e metade com resposta, **em ordem embaralhada pela seed**, sem `correctOption`, sem comentário, sem veredito e sem indicar o par. `npm test -- tests/server/memory-routes.test.ts` verifica a ausência dos campos.
- **M2 — Seed determinística:** Dada a mesma `seed` e o mesmo pool, então as 16 cartas aparecem na **mesma posição**; duas seeds diferentes produzem embaralhamentos diferentes (teste puro em `tests/server/memory-scoring.test.ts`).
- **M3 — Par validado no servidor:** Dado o cliente envia dois `cardIds` que **parecem** par no front mas não são da mesma questão, então o servidor rejeita como erro; quando são enunciado + resposta correta da mesma questão, então confirma o par. **O cliente nunca decide o match.**
- **M4 — Virada de 2 cartas:** Dado duas cartas abertas, então uma terceira virada antes da resolução responde erro pt-BR e não é registrada no estado da partida. Teste no adaptador/serviço; UI desabilita a terceira carta enquanto a par é resolvida (V3).
- **M5 — Acerto e erro refletidos no estado:** Dado par correto, então `matched_pairs` incrementa e as cartas ficam abertas; dado par errado, então `flips` incrementa e as cartas voltam para a posição original (feedback pt-BR). Contadores vêm do servidor, nunca calculados no cliente.
- **M6 — Fonte do registro da questão:** Dada uma questão com `sourceId` apontando para `question_sources` com título/órgão/ano, então a carta de resposta exibe a fonte correspondente; **dada uma requisição `flip`/`start` com campo `source` no corpo**, então o campo é ignorado e a fonte exibida continua a do registro (teste de tentativa de manipulação).
- **M7 — Finish autoritativo e idempotente:** Dado `finish` com `matched_pairs`/`score` forjados no corpo, então o servidor recalcula os valores; segundo `finish` com o mesmo `runId` devolve o **mesmo resultado e sem novo XP**; run `open` com mais de 30 min responde erro pt-BR e fica `expired`.
- **M8 — Teto global de 100 XP com 3 tabelas:** Dado o usuário com 90 XP de jogos no dia (Arena+Trilha) e uma partida de Memória que renderia 30 XP, então `xp_awarded = 10`, `score` integral e mensagem pt-BR sobre teto restante; o cálculo acontece **dentro da transação sob `pg_advisory_xact_lock(hashtext(userId))` como primeira instrução**, somando `card_game_runs + trilha_runs + memory_runs` na janela UTC. Teste concorrente/hermético em `tests/server/memory-economy.test.ts` (Q5).
- **M9 — Teto por partida e dia do servidor:** `xp_awarded ≤ 30` por partida; `started_at` enviado pelo cliente **nunca** altera o dia do teto (`now()` do servidor).
- **M10 — XP e avaliador na mesma transação:** Dado o `finish` válido, então `addXpAndCheckStreak` e `evaluateAchievements` rodam na mesma transação; se qualquer passo falha, nada é persistido (teste de rollback).
- **M11 — userId da sessão e UUID:** Dado corpo com `userId` alheio, então ignorado; sem sessão → 401; `runId` inválido → **404 pt-BR antes do banco** (helper `gameRunId()`).
- **M12 — Migração 0009 aditiva:** Cria só `memory_runs` + índice `(finished_at, user_id)`; nenhuma tabela existente é alterada; `npm test -- tests/server/db-schema-drift.test.ts` e teste de migração verdes; sem GRANT novo.

### V — Visual e acessibilidade (requisito "jogo bonito")

- **V1 — Identidade visual própria:** Tabuleiro 4×4 com cartas frente/verso desenhadas em SVG/CSS com tokens do projeto — frente com padrão por disciplina (glifos do catálogo, sem lib nova), verso com resposta e **fonte em destaque**; virada em CSS puro, sem imagem externa.
- **V2 — Feedback de acerto/erro:** Acerto → par fica iluminado com micro-feedback único e contador "pares encontrados"; erro → cartas retornam com cor/estado distintos e mensagem curta em pt-BR ("Quase! Tente outro par."); nenhuma animação contínua.
- **V3 — Estados completos:** Lobby (regras curtas + XP disponível no dia + `SubjectPicker`), jogando (cartas, tentativas, pares), resultado (acertos, tentativas, score, XP ganho, teto restante), erro (expiração/rede/teto), vazio (pool insuficiente) — todos em pt-BR.
- **V4 — Acessibilidade:** Carta navegável por teclado com foco visível; `aria-live` no resultado de cada par e no resultado final; `role`/`aria-label` com enunciado/resposta quando aberta; contraste AA; `prefers-reduced-motion` desliga virada/pulso; **dark mode** e **320px** sem corte nem scroll horizontal. Comando de checagem documental: CSS sem valores fixos de largura que quebrassem 320px; verificação visual fica registrada como não executada se não houver navegador real (G4).
- **V5 — Nada bloqueia o estudo:** suíte existente intacta; nenhuma alteração em questões/simulados; decisões de Q1 da rodada preservadas.

### G — Gate, clean code, limites

- **G1 — Limites de arquivo:** nenhum arquivo novo/modificado acima de **300 linhas**; em especial `v1.ts` **937/937**, `postgres.ts` **delta 0**, `contracts.ts` crescente só via `contracts/games.ts` + reexport (+1 linha, se necessário), `App.tsx` sem crescimento (só troca do card no hub), `card-game-routes.test.ts` **369/369**. Verificação: `wc -l` sobre cada arquivo do manifesto, registrado no relatório do Dev e conferido pelo QA.
- **G2 — Reuso por import, zero duplicação:** `economy.ts`, `game-xp.ts`, `game-pool-query.ts`, `game-run-params.ts` e `scoreRun` são **importados**; nenhuma reimplementação de seed/lock/pool/UUID/teto/run; revisão do diff com foco em duplicação — duplicar lógica existente é achado P1.
- **G3 — Hermeticidade e fronteira:** testes novos em arquivos separados, **sem rede e sem segredos reais**; chamadas só via `contracts.ts`/`apiFetch`; nenhum `fetch` direto no componente; nenhuma env/dependência nova (`package.json`/lock inalterados).
- **G4 — Gates do repositório:** `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --check`, `npm run agent:check` → verdes (o gate `review` só fecha com o parecer do QA, como nas entregas anteriores); manifesto + REVIEW conforme ADR-0014; commits locais em inglês (Conventional ≤100 chars, trailer `Co-authored-by: OpenBot`), **sem merge, push, tag, PR ou GitHub** sem autorização explícita.

---

## 6. Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Fonte textual inventada no cliente | informação jurídica errada | M6: fonte lida de `question_sources`, campo do corpo ignorado, teste de manipulação |
| Gabarito vazando em `start`/`flip` | jogo sem sentido, R1 quebrado | M1/M3: ausência de `correctOption`/comentário verificada por teste; gabarito lido só no servidor na transação |
| Teto global esquecido na 3ª tabela | farm de XP | M8: soma das 3 tabelas no mesmo lock/transação, teste 90+30=100 |
| Duplicação da Trilha/Arena | violação de clean code | G2: reuso obrigatório por import; P1 se copiar |
| Cartas com外科 poucas questões | estado vazio confuso | S3: 409 pt-BR, sem contagem vazada, explicação no hub |
| Terceira virada antes da resolução | estado inconsistente | M4: erro no servidor + carta desabilitada na UI |
| `v1.ts`/`postgres.ts` crescendo | monolito | rotas em `memory-routes.ts` montadas em `app.ts`; persistência em `memory-runs.ts` |

---

## 7. Perguntas para o Arquiteto (com recomendação pronta — CTO pode decidir)

- **Q1 — Ativação do card e nome:** Manter "Jogo da Memória" no card do hub (com subtítulo "Pares pergunta → resposta") e ativar agora, deixando só Bingo em "em breve"? **Recomendo: sim.** Nenhuma nova rota de navegação; estado interno do hub como na Entrega A.
- **Q2 — Onde pôr os tipos/contrato:** Novo domínio `memory` em `IAppRepositories` ou extensão de `games` com `contracts/games.ts` + reexport? **Recomendo: domínio `memory` ao lado de `gamification`/`trilha`**, com arquivo `contracts/games.ts` se `contracts.ts` passar de 415; reexport de +1 linha preserva 416/416.
- **Q3 — Pool mínimo:** 8 questões `approved` (8 pares exatos) ou permitir menos com pares repetidos? **Recomendo: exigir 8 distintas**, 409 pt-BR abaixo disso — evita repetição de enunciado e mantém R1.
- **Q4 — Terceira virada:** erro 400 pt-BR ou travar a carta só no cliente? **Recomendo: **as duas coisas** — UI desabilita e servidor ainda rejeita se chamado diretamente (defesa em profundidade; teste M4).**
- **Q5 — Teto global com 3 tabelas:** estender `withDailyGameLock`/soma em `game-xp.ts` para incluir `memory_runs` (precisa mexer em função já auditada — QA/Security re-revisam) ou criar função paralela? **Recomendo: estender a função existente**; é exatamente o reuso que o usuário pediu, com reavaliação pelas revisões da entrega.
- **Q6 — Fonte quando `sourceId` é nulo:** mostrar "Fonte não informada" ou omitir a linha? **Recomendo: omitir** (não inventar texto; M6). Questões com `sourceId` preenchido exibem `title`/`board`/`year`/`sourceKind` formatados no servidor.
- **Q7 — XP por partida:** 30 (proposto na rodada) ou escalonar por pares encontrados? **Recomendo: 30 fixo no `finish` validado**, `score` à parte refletindo tentativas e pares — mantém a economia previsível e o teto soberano.
- **Q8 — Generalizar `game_runs` agora (reabertura da decisão Q4 da Entrega A)?** **Recomendo: não** — `memory_runs` própria na 0009, aditiva e auditável; reavaliar unificação só depois da Entrega C, com ADR específico, para não reabrir pareceres já aprovados.

---

## 8. Definições

- **Par:** um enunciado e a resposta correta da **mesma questão**; casado somente no servidor.
- **Carta frente/verso:** frente = enunciado; verso = resposta correta + fonte do registro (`question_sources`).
- **Seed:** semente do sorteador de 8 questões e da ordem das 16 cartas (`md5(id || seed || índice)`, `DISTINCT ON (canonicalKey)`).
- **Teto global de jogos:** 100 XP/dia somando Arena + Trilha + Memória, janela UTC, sob `pg_advisory_xact_lock(hashtext(userId))`.
- **Run:** partida de Memória com `runId`, idempotência e expiração de 30 min.
