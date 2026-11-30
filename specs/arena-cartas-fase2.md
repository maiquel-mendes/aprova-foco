# Spec — Gamificação, 2ª entrega: Arena de Cartas (Fase 2)

- **Autor:** PM
- **Data:** 2026-11-29
- **Status:** **Implementada** — Q1–Q6 fechadas pelo Arquiteto em 2026-11-29; **Q7 fechada pelo CTO em 2026-11-29** após o P1 do REVIEW (ver §7). Correção de Q7 e P2s pendentes de implementação pelo Dev e nova revisão do QA; o status corresponde ao ciclo de entrega, não a uma aprovação de merge.
- **Fontes normativas:** `plans/gamificacao-medalhas-e-jogo-de-cards.md` (seções 0, 2-D4, 5, 6-Fase 2, 8, 10) e `docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md` (decisões 7, 8, 9); CTO: teto **100 XP/dia** e **60 XP/partida**, XP real só no `finish` validado, `score` separado para o placar, ranking global fora.
- **Requisitos do usuário (não negociáveis):** (1) **"jogo bonito, temos que ser criativos"** — requisito de produto; (2) **clean code**: evitar repetição, arquivos longos proibidos, reaproveitar funções, manutenção fácil — requisito de engenharia. Ambos entram como critérios de aceitação explícitos (seção 6, blocos CC e UX).
- **Base:** `main`/`origin/main` em `94418a5`, CI #5 verde. Fase 0+1 publicada. Entrega em **branch separada sobre a main**, mesmo pipeline (Dev → QA → Security, manifesto + REVIEW + `agent:check`). **Emendas de hardening A1–A3 de 2026-11-29 em R2/R6/R15** (ver `plans/p2-security-hardening-plano.md` e ADR-0017 decisão 12); usuário decidiu "p2 primeiro": sem DevOps, merge ou publicação antes das correções e do novo REVIEW.

---

## 1. Contexto

A Fase 0+1 entregou a fundação: 12 medalhas ilustradas por composição (`MedalBadge.tsx`, 288 linhas), catálogo em `src/shared/gamification/catalog.ts` (265 linhas), avaliador idempotente em `src/server/gamification/evaluator.ts` na transação do XP, e o tipo `card_game_score` **já existe no catálogo de critérios** (sem medalha ativa). Falta o "modo lúdico curto" que converta o banco de questões em sessão de 3–5 minutos.

A Arena de Cartas é essa sessão: o aluno recebe 5 cartas de questões aprovadas, responde, e o servidor recalcula acertos, **combo/multiplicador** e XP com teto rígido. Pontuação é moeda do produto, então **tudo autoritativo no servidor**: o cliente nunca envia `score`, o run é de uso único e o dia do teto vem de `now()` no servidor.

**Estado atual que a spec respeita:** `src/App.tsx` (544 linhas, crescente), `src/server/routes/v1.ts` (915 linhas), `src/server/repositories/postgres.ts` (2.843 linhas), `src/server/gamification/service.ts` (149 linhas). Nenhum desses pode crescer sem o limite da seção 6-CC1. A migração vigente mais alta é a `0006`.

---

## 2. Escopo

### 2.1 Migração `0007`

- Cria **`card_game_runs`**: `id`, `user_id`, `status` (`open`/`finished`/`expired`), `seed`, `question_ids` (array), `answers` (jsonb, nulo até o finish), `correct_count`, `max_combo`, `score`, `xp_awarded`, `started_at`, `finished_at`, `created_at`.
- **Índice** por `(finished_at, user_id)` — prepara o placar semanal da Fase 3 sem nova migração.
- Via `drizzle-kit`, artefato versionado em `drizzle/0007_card_game_runs.sql` + entradas em `schema.ts`. Nenhuma coluna em tabela existente é alterada.

### 2.2 Scoring puro e testável — `src/server/gamification/card-game.ts`

Arquivo novo, **funções puras** (entrada → saída, sem banco, sem rotas):

1. **Sorteio com seed:** a partir de um pool de `question_ids` aprovados e da `seed`, determina 5 questões. Mesma seed + mesmo pool ⇒ mesma partida (auditoria e reprodução de bug).
2. **Cálculo de score:** acertos, **combo** (sequência de acertos) e **multiplicador** (cresce com o combo, ex.: ×1/×1,5/×2/×2,5/×3 — valor exato é decisão do Arquiteto, fixado em constante nomeada, nunca inline).
3. **XP com teto:** XP bruto da partida limitado a **60 XP**; soma do dia limitada a **100 XP**.
4. **Expiração:** run `open` com mais de **30 minutos** expira.

### 2.3 Rotas (contrato único, `requireAuth`, `userId` da sessão)

1. **`POST /gamification/card-game/start`** — sorteia 5 questões `approved`, grava o run `open` com `seed` e `questionIds`, devolve as cartas **sem gabarito e sem comentário** (enunciado, alternativas, disciplina/dificuldade se houver) e o `runId`. Limite de 1 run `open` por usuário (novo start com run aberto dentro da janela devolve o mesmo run, sem duplicar).
2. **`POST /gamification/card-game/:runId/finish`** — recebe **apenas `answers[]`** (`questionId` + alternativa escolhida). O **servidor recalcula** acertos, combo, multiplicador, `score` e XP. Fecha o run **uma única vez**: segunda chamada devolve o mesmo resultado **sem novo XP**. Run expirado devolve erro pt-BR. Crédito de XP e avaliador rodam **na mesma transação**; `startedAt` do cliente (se enviado) serve só para auditoria — **nunca** para definir o dia do teto.
3. Ambas via `contracts.ts` (`IGamificationRepository` estendido) e `apiFetch`; `userId` **sempre** de `req.user!.uid`.

### 2.4 UI — `CardGameView` e peças coesas

Nova seção `arena` em `App.tsx` (mesma mecânica das demais). **Sem monolito**: componentes pequenos e coesos (ver CC4):

- `CardGameLobby` (estado inicial: regras curtas, XP disponível no dia, botão iniciar),
- `CardGameTable` (carta atual, alternativas, feedback de acerto/erro, combo e multiplicador),
- `CardGameResult` (resultado: acertos, maior combo, score, XP ganho, teto restante do dia),
- suporte: `CardFace` (carta individual), `ComboMeter`, `XpCeilingBadge`.

### 2.5 Testes

`card-game-scoring.test.ts` (função pura: seed determinística, combo, multiplicador, teto 60, teto 100, expiração 30 min) e `card-game-routes.test.ts` (start sem gabarito, finish autoritativo, duplo finish, run expirado, dia pelo `now()`, teto diário, contrato/payload). Detalhes na seção 6.

---

## 3. Fora de escopo (2ª entrega)

1. **Power-ups / inventário / economia de cartas** — fora do MVP por decisão do CTO; exigem decisão específica.
2. **Offline** (`arena_deck`, `arena_pending_runs`, fila de sync) — Fase 3.
3. **Placar semanal da Arena** (`GET /gamification/card-game/weekly`) — Fase 3 (o índice da 0007 só o prepara).
4. **Ranking global por XP** — fora por decisão do CTO.
5. **Medalha `card_game_score`** — permanece **fora das 12 ativas**; **o catálogo não é expandido** nesta entrega (o tipo de critério já existe, sem uso).
6. PvP em tempo real, chat de partida, torneio, loja, moeda virtual, compra/troca de cartas.
7. **Alterar `floor(xp/250)+1`** ou os valores de XP existentes (attempt, simulado +100, PDF +60, upvote).
8. Novas dependências, novas env vars, qualquer endpoint sem `requireAuth`.

---

## 4. Regras de negócio (numeradas)

1. **Pontuação autoritativa no servidor.** O cliente envia só `answers[]`; acertos, combo, multiplicador, `score` e XP são recalculados. Nenhuma resposta correta sai do servidor no `start`.
2. **Run de uso único.** `finish` com `runId` já fechado devolve o resultado original, **sem novo XP** (idempotência).
3. **Expiração.** Run `open` com mais de 30 minutos não aceita `finish`; resposta em pt-BR informando a expiração.
4. **Teto por partida: 60 XP.** XP bruto calculado é truncado a 60.
5. **Teto diário: 100 XP** de Arena. O dia é definido por `now()` do **servidor** no recebimento do `finish`; `startedAt` do cliente nunca o move. Quando o teto do dia já foi consumido, o `finish` ainda registra `score` para o placar, mas `xp_awarded = 0` (e a UI explica, em pt-BR).
6. **XP real, avaliador na mesma transação.** O crédito de XP e `evaluateAchievements` acontecem na mesma transação do `finish` validado; nenhuma medalha muda nesta entrega, mas o evento `card_game_score` fica pronto para a expansão futura.
7. **`userId` sempre da sessão**, nunca do corpo — em `start` e `finish`.
8. **Sorteio reprodutível:** `seed` registrada no run; mesma seed e mesmo pool reproduzem a mesma partida.
9. **5 questões `approved`** por partida, sem repetição dentro do run.
10. **Contrato único:** novas operações entram em `contracts.ts` e no cliente `apiFetch`; payload idêntico cliente/servidor. `routes/v1.ts` e `postgres.ts` recebem **só a colagem** (rota + chamada), lógica fica em `gamification/`.
11. **Nada bloqueia o estudo:** a Arena é opcional; nenhuma mudança em questões, simulados ou XP existente.

---

## 5. Design do jogo (requisito do usuário: bonito e criativo)

Identidade visual própria, **SVG/CSS e tokens do projeto** — sem lib nova, sem imagem externa:

- **Cartas com personalidade:** dor/trás com padrão geométrico por disciplina (glifos já existentes no catálogo reaproveitados: alvo para precisão, livro para domínio, etc.), verso com badge de dificuldade. Reverso comum cria suspense: a carta vira ao responder (uma transição CSS, respeitando `prefers-reduced-motion`).
- **Combo visível (Q7):** `ComboMeter` com chama/glifo que esquenta a cor conforme as cartas respondidas; multiplicador aparece como selo na carta ("×2") calculado por `multiplierForCombo(answered)`. É **potencial**, não veredito: o rótulo acompanha o medidor. Sem bufo/estímulo por "acerto" durante a partida — isso revelaria gabarito. Micro-feedback de pulso único fica reservado ao resultado, onde o acerto é conhecido.
- **Texto e tom pt-BR (`ARENA_COPY` em `src/components/arena/ArenaMessages.ts`):** "Começar partida", "Teto de hoje: 40/100 XP", "Resposta registrada. O gabarito aparece no fim." — frases curtas e sem jargão. **Textos obrigatórios da correção Q7**, todos centralizados em `ARENA_COPY` (nunca literais inline):
  - `comboPotential: 'Multiplicador potencial — confirmado pelo servidor no fim'` (rótulo visível junto ao `ComboMeter` durante a partida);
  - `comboLive` passa a dizer `'Escada em alta — valor potencial, confirmado no fim'` (substitui o texto antigo "Sequência aquecida — não perca o fôlego!", que sugeria acerto real);
  - `comboIdle: 'Combo em disputa'` permanece;
  - `comboFinal: 'Combo confirmado no resultado'` para o medidor do resultado, onde os valores são autoritativos.
  - Fonte única também para o teto: reaproveitar `noXpToday`/`ARENA_COPY` correspondente, sem duplicar literal em `CardGameResult.tsx` (P2).
  - "Pontuação pendente de validação" não se aplica aqui (offline é Fase 3).
- **Estados completos:** início (lobby), jogando, resultado, **erro** (rede, run expirado, teto diário esgotado) e **vazio** (menos de 5 questões aprovadas: botão desabilitado com explicação).
- **Acessibilidade:** foco visível navegável, `aria-live` para o resultado de cada carta, contraste AA nos tokens, `prefers-reduced-motion` desliga viradas/pulsos, dark mode nativo, responsivo a partir de 320px.

---

## 6. Critérios de aceitação testáveis

Formato **Dado / Quando / Então**, com comando de validação quando aplicável.

### Bloco R — Regras da Arena (servidor)

- **R1 — Start devolve cartas sem gabarito.** Dado um usuário autenticado com ≥5 questões `approved`, quando faz `POST /gamification/card-game/start`, então a resposta contém `runId`, `seed` e 5 cartas com enunciado e alternativas, e **nenhuma** carta contém gabarito, resposta correta ou comentário. Verificação: asserção de ausência de campos no payload de teste.
- **R2 — Seed registrada e reprodutível.** Dado dois runs com a mesma `seed` e o mesmo pool, então o sorteio produz as mesmas 5 questões. A amostragem ocorre no SQL por `ORDER BY md5(id::text || seed) LIMIT 5`, sobre o pool `approved` deduplicado por `canonicalQuestionKey`/`id` com gabarito válido; o `start` hidrata só as 5 cartas escolhidas e reaproveita a run aberta **antes** de sortear (emenda A2, 2026-11-29). Comando: `npm test -- tests/server/card-game-scoring.test.ts` e teste de rotas → passam.
- **R3 — Finish autoritativo.** Dado um run `open`, quando o cliente envia `answers[]` **incluindo um campo `score` forjado**, então o campo é ignorado: `score`, acertos, combo e XP vêm exclusivamente do recálculo do servidor.
- **R4 — Combo e multiplicador.** Dada uma resposta com 4 acertos nas primeiras 4 e erro na 5ª, então `max_combo = 4`, o multiplicador cresce conforme a constante nomeada e o `score` reflete o combo (valores conferidos no teste puro da função).
- **R5 — Teto por partida (60 XP).** Dada uma partida cujo XP bruto calculado excede 60, então `xp_awarded = 60` e o excedente não é creditado.
- **R6 — Teto diário (100 XP) com dia do servidor, atômico (emenda A1, 2026-11-29).** Dado o usuário que já ganhou 80 XP de Arena hoje, quando fecha uma partida que renderia 40 XP, então `xp_awarded = 20` (soma do dia = 100) e o `score` é integral. Dado o mesmo `started_at` **adulterado pelo cliente** para "ontem", então o dia continua sendo o `now()` do servidor e o teto de hoje se aplica. A soma do dia e o `applyDailyCeiling` são recalculados **dentro da transação do `finish`, sob `pg_advisory_xact_lock(hashtext(user_id))`**: duas partidas paralelas do mesmo usuário serializam por usuário — a primeira concede XP, a segunda vê o total já creditado e recebe só o restante. `xpRemainingToday` vem dessa mesma transação. Comando: teste com relógio simulado e teste de dois `finish` concorrentes com teto 100.
- **R7 — Idempotência por runId.** Dado um run já fechado, quando o `finish` é chamado de novo com as mesmas respostas, então a resposta é o **mesmo resultado** e o XP do usuário não muda (comparação antes/depois).
- **R8 — Expiração em 30 min.** Dado um run `open` criado há mais de 30 minutos (relógio simulado), quando o `finish` é chamado, então responde erro em pt-BR informando expiração e o run fica `expired`, sem XP.
- **R9 — XP e avaliador na mesma transação.** Dado um `finish` válido, então o crédito de XP e a avaliação de conquistas acontecem na mesma transação: se qualquer passo falha, **nada** é persistido (teste de rollback). O evento `card_game_score` fica disponível ao avaliador, **sem medalha nova**.
- **R10 — Um run aberto por usuário.** Dado um run `open` dentro da janela de 30 min, quando o usuário chama `start` de novo, então recebe o **mesmo** run (mesmo `runId`/`seed`), sem segundo run paralelo.
- **R11 — Sorteio só de questões aprovadas, sem repetição.** Dado o pool do usuário, então as 5 cartas vêm de questões com status `approved`, distintas entre si dentro do run.
- **R12 — userId da sessão.** Dado `start`/`finish` com `userId` no corpo apontando outro usuário, então o corpo é ignorado; a operação vale para `req.user!.uid`.
- **R13 — Rotas autenticadas e no contrato.** Sem token, `start`/`finish` respondem 401; o cliente consome só `IGamificationRepository` via `apiFetch`; payload idêntico entre adaptador e rota.
- **R14 — Nível e XP existentes intactos.** `floor(xp/250)+1` e os valores de XP de attempt/simulado/PDF/upvote não mudam; a suíte atual de gamificação passa sem alteração. Comando: `npm test` → 235 testes existentes + novos, todos verdes.
- **R15 — `runId` inválido (emenda A3, 2026-11-29).** Dado um `runId` que não é UUID válido, quando o `finish` é chamado, então responde **404** em pt-BR (`ARENA_MESSAGES.notFound`) sem tocar no banco e sem virar 500. Comando: teste de rotas.

### Bloco CC — Clean code (requisito do usuário, verificável no diff)

- **CC1 — Limite de tamanho de arquivo.** Nenhum arquivo novo ou modificado nesta entrega passa de **300 linhas** sem justificativa documentada no manifesto e aprovação do Arquiteto. Verificação: `awk 'END{print NR}' <arquivo>` ou `wc -l` sobre cada arquivo do manifesto — nenhum acima de 300 (ou com a exceção registrada). Em particular: `routes/v1.ts` e `postgres.ts` só recebem colagem mínima (rota → serviço; chamada de serviço), sem lógica nova inline; a lógica vive em `src/server/gamification/card-game.ts` e no serviço de run.
- **CC2 — Zero duplicação.** Proibido reimplementar: `evaluateAchievements` (reaproveitado na transação do finish), `MedalBadge`/glifos e tokens CSS (reaproveitados nas cartas), `apiFetch` e contratos (reaproveitados no cliente), validações e `clampStr` existentes, padrão de erro `{ error: mensagem pt-BR }`. Verificação: revisão do diff com foco em lógica duplicada; constantes de combo/multiplicador/teto definidas **uma vez** e importadas.
- **CC3 — Scoring puro e isolado.** `src/server/gamification/card-game.ts` contém sorteio/cálculo **sem import de banco, rotas ou Express**; as rotas chamam, o adaptador persiste. Verificação: o arquivo não importa `drizzle`, `pg` nem `express`; testável sem servidor.
- **CC4 — Componentes pequenos e coesos.** `CardGameView.tsx` é composição, não monolito: lobby/mesa/resultado em componentes separados, nenhum acima de 300 linhas, cada um com um único propósito. Verificação: `wc -l` por componente no manifesto.
- **CC5 — Testes herméticos.** Novos testes rodam **sem rede e sem segredos reais** (função pura + relógio/pool simulados). Comando: `npm test -- tests/server/card-game-scoring.test.ts tests/server/card-game-routes.test.ts` → verdes, sem chamadas externas.
- **CC6 — Sem dependência nem env nova.** `package.json` e `.env.example` inalterados; visual só com SVG/CSS/tokens.

### Bloco UX — Jogo bonito e criativo (requisito do usuário)

- **UX1 — Identidade visual própria.** As cartas têm face e verso próprios (padrão geométrico por disciplina com glifos do catálogo, badge de dificuldade) e a virada da carta é animada por CSS puro; nenhuma imagem externa.
- **UX2 — Multiplicador potencial durante a partida; combo real só no resultado (Q7).** Durante a partida, o `ComboMeter` recebe `combo={answered}` (número de cartas já respondidas) e usa `multiplierForCombo` de `src/server/gamification/card-game.ts` para mostrar o **multiplicador potencial** da escada — cor/escala e selo na carta ("×2") evoluem com as respostas. O rótulo em pt-BR diz explicitamente que se trata de valor **potencial**, que **não revela acerto nem erro** e que será **confirmado pelo servidor no `finish`**. Nenhum veredito de acerto ou erro em tempo real (R1 continua intacto: gabarito só no fim). No resultado, o `ComboMeter`/`CardGameResult` mostram o combo e o score **reais e autoritativos**; é ali que o erro zera a sequência, com feedback claro, e onde o gabarito final é conhecido. Verificação: asserção de que `start` e a mesa não contêm gabarito, que o rótulo de potencial está presente e que o resultado usa os valores do servidor.
- **UX3 — Estados completos em pt-BR.** Início (regras curtas + XP disponível no dia), jogando, resultado (acertos, maior combo, score, XP ganho, teto restante), erro (run expirado, rede, teto esgotado — mensagens pt-BR) e vazio (menos de 5 questões aprovadas: iniciar desabilitado com explicação).
- **UX4 — Acessibilidade.** Foco visível e navegável por teclado; `aria-live` no resultado de cada carta e no resultado final; contraste AA; `prefers-reduced-motion` desliga virada/pulsos; `role`/`aria-label` nas cartas.
- **UX5 — Dark mode e 320px.** Em dark mode e em largura de 320px, lobby, mesa e resultado ficam sem corte, sem scroll horizontal e com contraste mantido.
- **UX6 — Arena integrada à navegação sem monolito.** A seção `arena` entra em `App.tsx` pelo mesmo padrão das demais (entrada na enumeração `ActiveSection` + componente), sem expandir a lógica de outras seções; `App.tsx` não cresce além da colagem de rota/nav.
- **UX7 — Sem bloqueio do estudo.** Nenhum fluxo de questões/simulado é alterado; a Arena é acessível por navegação e nada a obriga.

### Bloco G — Entrega (gate do repositório)

- **G1 — Migração 0007 correta e isolada.** `drizzle/0007_card_game_runs.sql` cria só `card_game_runs` + índice `(finished_at, user_id)`; nenhuma tabela/coluna existente muda; `schema.ts` coerente. Comando: `npm test -- tests/server/db-schema-drift.test.ts` e novo teste de migração → verdes.
- **G2 — Contrato e rotas na fronteira.** Toda operação nova passa por `contracts.ts` (`IGamificationRepository`) e `apiFetch`; nenhum `fetch` próprio no componente.
- **G3 — Gate do repositório.** Comando: `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --check`, `npm run agent:check` → todos verdes; `git diff` contém só os arquivos do manifesto; manifesto + REVIEW conforme ADR-0014.
- **G4 — Segurança preservada.** Nenhum segredo em log/resposta/teste; SQL parametrizado via Drizzle; `requireAuth` nas duas rotas; nenhuma mudança em provedores/roteador IA/anti-SSRF.

---

## 7. Riscos e perguntas em aberto

### Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| `routes/v1.ts` (915) e `postgres.ts` (2.843) crescerem | violação de CC1 e acoplamento | lógica em `gamification/card-game.ts` + serviço de run; colagem mínima nas rotas/adaptador |
| Gabarito vazando no `start` | jogo sem sentido / resposta client-side | teste R1 com asserção de ausência de campos; mapeamento explícito de saída |
| Sorteio por conta do banco de questões pequeno | lobby vazio em instâncias novas | estado vazio com explicação (UX3); considerar fallback definido pelo Arquiteto (Q3) |
| Relógio/teto mal testados | teto furável por `startedAt` forjado | testes com relógio injetado (R6); regra de `now()` no servidor fixada em R6 |
| Forja de `score`/replay | economia de XP corrompida | R3, R7 (run de uso único), R8 (expiração) |
| Animações pesadas em dispositivos fracos | UX | uma transição por resposta, CSS puro, `prefers-reduced-motion` |
| Escala de combo/multiplicador mal calibrada | XP infla progressão | teto rígido 60/100 domina qualquer escala; valores em constantes nomeadas, fáceis de recalibrar |

### Perguntas fechadas pelo Arquiteto (2026-11-29)

Decisões definitivas, registradas também em `plans/arena-cartas-fase2-plano.md` e `docs/adr/0017-arena-de-cards.md`. O Dev implementa esta seção; não reabre Q1–Q7 sem nova decisão do CTO.

- **Q1 — Escada de multiplicador e XP bruto: FECHADO.** Multiplicadores `×1, ×1.5, ×2, ×2.5, ×3`, indexados pelo combo **antes** do acerto corrente (`combo 0→×1, 1→×1.5, 2→×2, 3→×2.5, ≥4→×3`); erro zera o combo. XP bruto por acerto = `round(10 × multiplicador)` em número inteiro; soma truncada a **60 XP** por partida e a **100 XP/dia**. `SCORE_STEP_XP = 10`, `COMBO_MULTIPLIERS` e os tetos são **constantes nomeadas exportadas** de `card-game.ts`, nunca literais inline. `score` é inteiro separado: `10 × multiplicador` por acerto, sem aplicar os tetos de XP (os tetos limitam só XP). **Escopo do teto diário:** os 100 XP/dia contam **apenas XP da Arena** (`xp_awarded` dos runs finalizados no dia, janela calculada com `now()` do servidor); XP de questões, simulados e ofensiva não é descontado — alterar isso mudaria a economia da Fase 1 e está fora do escopo.
- **Q2 — Pool do sorteio: FECHADO.** Pool = **todas** as questões do usuário com `status = 'approved'` e com `correctOption` e alternativas válidas; **`DISTINCT` por `canonicalQuestionKey` quando presente**, senão por `id`. **Sem viés** por disciplina, dificuldade, acertos anteriores ou banca nesta entrega — viés exige decisão de produto e telemetry que ainda não existem. Ordem canônica do pool por `id` (UUID estável) antes de aplicar a seed, para que a mesma seed reproduza a mesma partida mesmo após inserção de novas questões no fim da lista.
- **Q3 — Pool com menos de 5 questões: FECHADO — bloquear.** `start` responde **409** com mensagem pt-BR explicando que são necessárias pelo menos 5 questões aprovadas; o lobby exibe o estado vazio com o botão desabilitado (UX3). **Nenhuma partida com menos de 5 cartas** e nenhum preenchimento com questões reprovadas/rascunho — isso quebraria R11 e a promessa de valor de estudo.
- **Q4 — `questionId` fora do run: FECHADO — 400 pt-BR, e o run NÃO é fechado.** Toda resposta deve corresponder a exatamente um `questionId` do run, sem duplicatas e com alternativa pertencente ao conjunto de opções da carta. Qualquer violação devolve `400` com erro pt-BR; o run permanece `open` para nova tentativa dentro dos 30 min. `answers[]` vazio também é 400. Nenhuma questão do run pode ficar sem resposta no `finish` válido (5 respostas obrigatórias).
- **Q5 — Índice da 0007 e weekly: FECHADO — basta, com ressalva.** `card_game_runs(finished_at, user_id)` atende à agregação semanal da Fase 3 por `user_id` e faixa de `finished_at`; o `score` já gravado no run dispensa tabela nova. **Ressalva:** o índice não ordena por `score`; se o placar semanal precisar de `ORDER BY score DESC` com filtro de data, a Fase 3 Avalia o custo e, se necessário, cria índice próprio — isso **não** autoriza acrescentar índice na 0007. Nesta entrega, `score` aparece só no resultado da partida; nenhum endpoint semanal.
- **Q6 — Evento `card_game_score` no avaliador: FECHADO — registrar, sem medalha ativa.** `finish` chama `evaluateAchievements(userId, { kind: 'card_game_score', score }, tx)` na mesma transação do XP. O avaliador já tem o tipo no catálogo; nenhuma medalha nova entra nas 12 ativas e nenhuma é concedida agora. Não criar ramo novo no avaliador: reaproveitar a chamada existente e tratar o evento como *no-op* até que uma definição use o critério.

### Q7 (CTO, 2026-11-29) — ComboMeter durante a partida, sem nova rota e sem vazar gabarito

**Origem:** P1 do REVIEW da Arena (`src/components/arena/CardGameTable.tsx:44` — `<ComboMeter combo={0} multiplier={1} />` fixo; UX2 não atendida).

**Decisão definitiva do CTO:**

1. **Não criar endpoint de feedback.** Uma terceira rota terceirizaria a fronteira de API, mudaria o contrato (`IGamificationRepository`) e, ao anunciar "acertou/errou" antes do `finish`, furaria R1 ("gabarito só no fim"). **Zero nova rota.**
2. **Não revelar acerto em tempo real.** Nenhuma mensagem de acerto/erro durante a partida — nem no `ComboMeter`, nem no selo da carta, nem em `aria-live`.
3. **Multiplicador potencial no cliente.** Durante a partida, `CardGameTable` calcula o multiplicador da escada com a **função pura já exportada** `multiplierForCombo` de `src/server/gamification/card-game.ts`, indexada pelo número de cartas respondidas (`combo={answered}`). Reaproveitar a função existente — **sem reimplementar a escada no cliente**.
4. **Rótulo explícito em pt-BR.** O medidor exibe que o valor é **potencial** e será **confirmado pelo servidor no fim** (textos centralizados em `ARENA_COPY`, seção 5). O selo da carta acompanha o mesmo significado.
5. **Resultado continua autoritativo.** Combo/score reais vêm do `finish` e aparecem no resultado. O erro **só zera o combo no resultado**, onde o gabarito final é conhecido; é lá que o feedback claro de erro passa a valer (trecho antes em UX2, agora deslocado para o resultado).
6. **Neto:** zero nova rota, zero vazamento de gabarito, reaproveitamento de função pura existente. O Dev implementa e o QA reavalia; este documento é a fonte normativa.

**P2 decididos pelo CTO no mesmo ciclo:**
- `tests/server/card-game-routes.test.ts` (369 linhas) **fica**: 9 cenários coesos de integração, justificativa aceita; sem divisão.
- `biome-ignore-all format` em `arena.css` **fica**: conferido, sem regra escondida.
- Texto de teto duplicado em `CardGameResult.tsx:66` **deve ser corrigido pelo Dev**: reaproveitar a mensagem compartilhada (`ARENA_COPY`/`ARENA_MESSAGES`), sem duplicar literal.

---

## 8. Definições

- **Run:** uma partida da Arena (`card_game_runs`), com `seed`, 5 questões, respostas e resultado; uso único.
- **Seed:** semente do sorteio, registrada para auditoria e reprodução.
- **Combo:** sequência **real** de acertos consecutivos, conhecida só no `finish`; **Multiplicador:** fator aplicado ao XP bruto por acerto conforme o combo. **Multiplicador potencial:** valor derivado de `multiplierForCombo(answered)` mostrado durante a partida como estimativa da escada — não é veredito de acerto e não é usado para XP.
- **Teto:** limite de XP da Arena — 60 por partida, 100 por dia, com o dia definido por `now()` do servidor.
- **Carta:** representação visual de uma questão na partida; o gabarito nunca sai do servidor no `start`.
- **Scoring puro:** funções de cálculo sem acesso a banco/rotas, em `src/server/gamification/card-game.ts`.
