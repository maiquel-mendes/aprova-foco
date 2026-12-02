# Spec — Rodada "Jogos": Hub de jogos no menu + Trilha do Concurso (1º jogo novo)

- **Autor:** PM
- **Data:** 2026-11-30
- **Status:** Em andamento — Entrega A **concluída** (QA/Security aprovados; merge local na `main` em `a8e9aec`). Entrega B (Jogo da Memória) especificada em `specs/jogo-memoria.md`; Entrega C (Bingo) pendente de spec própria. `origin/main` segue em `94418a5` sem push autorizado.
- **Pedido do usuário:** em vez de só a Arena, criar **mais 3 jogos**; no menu header passa a existir **"Jogos"**, e a Arena fica contida nessa página junto com os 3 novos. **Dividir e criar um jogo por vez.** O usuário pode escolher **matéria/disciplina ou aleatório** em todos os jogos.
- **Requisitos permanentes (do usuário, vigentes):** jogo **bonito e criativo**; **clean code** — sem repetição, sem arquivos longos, reaproveitar funções, fácil manutenção. Ambos viram critérios testáveis.
- **Base:** `main` local em `d9a43fd` (Arena Fase 2 + hardening mesclados; QA 43/43, Security LIBERADO). `origin/main` ainda em `94418a5` (push pendente de autorização). Regras da Arena intocáveis: seed, teto, idempotência, sem gabarito no start.
- **Divisão em entregas (uma por vez, branch separada cada):**
  - **Entrega A (concluída; esta spec cobriu):** Hub "Jogos" no header + **Trilha do Concurso** (Cobras e Escadas).
  - **Entrega B (próxima; spec própria pronta em `specs/jogo-memoria.md`):** **Jogo da Memória** (pares pergunta → resposta). Plano na seção 6.
  - **Entrega C (depois):** **Bingo de Conceitos** (conceitos/datas/artigos no lugar de números). Plano na seção 6.
  - Os demais jogos sugeridos (Taboo/Just One!, Monikers, Conecta 4, Risco/Batalha Naval, Caça-Palavras/Crossword, Stump the Genius, Two Truths and a Lie, Codenames, Pictionary) ficam no **catálogo futuro** — a maioria é multiplayer/grupo, fora do escopo do PWA individual nesta rodada (ver Q6).

---

## 1. Contexto

A Arena de Cartas provou o modelo: partida curta, pontuação autoritativa no servidor, XP com teto, visual próprio. O usuário pediu o próximo passo: uma **página "Jogos"** no menu header reunindo a Arena e **3 jogos novos**, entregues um por vez, todos com escolha de **matéria/disciplina ou aleatório** e mantendo as regras de segurança e clean code que o projeto já fixou.

Hoje a navegação tem seções soltas em `App.tsx` (`ActiveSection`), com `arena` como item próprio ("Arena de Cartas"). Esta entrega cria a seção **`games`** ("Jogos") com um **hub interno** de abas/cards, a Arena dentro dela, e o primeiro jogo novo: a **Trilha do Concurso**.

**Princípio de aproveitamento (clean code):** a Trilha reutiliza o que a Arena já consolidou — `arena-pool-query` (sorteio SQL por seed, limitado, só `approved`), o padrão de run (`open`→`finished`, idempotência por UPDATE...RETURNING, expiração 30 min), o lock por usuário e os tetos de XP, `evaluateAchievements` na transação, tokens/CSS e padrões de componente. **Nada disso é copiado: é importado.** O que muda por jogo é a regra de movimento/estado da partida, isolada em módulo puro próprio.

---

## 2. Escopo da Entrega A

### 2.1 Hub "Jogos" no header

1. Nova seção `games` em `App.tsx` ("Jogos"), entrando no `ActiveSection` e no menu header pelo padrão existente (label curta "Jogos", ícone próprio do projeto).
2. **`GamesHub`** (`src/components/games/GamesHub.tsx`): composição de cards/abas com **Arena de Cartas** + **Trilha do Concurso** (habilitado) e placeholders informativos de Memória e Bingo ("em breve" — desabilitados com explicação).
3. **`GamesHub` é o novo dono da entrada da Arena:** o item `arena` sai do menu de topo e passa a abrir `games` com a Arena ativa (link antigo redireciona — ver CA-H4). Nada da lógica da Arena muda.
4. Sub-navegação por query/hash simples (`?game=arena|trilha`) para compartilhar/retornar ao jogo aberto — decisão final de navegação com o Arquiteto (Q1).
5. Em todos os jogos do hub: seletor **matéria/disciplina ou aleatório** antes de iniciar (mesmo componente `SubjectPicker` reutilizado, novo arquivo único reaproveitado pelos 3 jogos).

### 2.2 Trilha do Concurso (Cobras e Escadas)

Jogo de trilha 5×5 (25 casas, ajustável por constante), caminho serpenteante:

1. **`start`** cria um `game_run` com as regras da Trilha: seed, disciplina/aleatório, 25 casas com tipo (`normal` | `escada` | `cobra`), posição inicial 1. Nenhuma questão sai neste ponto — **cada casa busca a questão só quando o jogador chega nela** (evita expor 25 questões de uma vez; mantém o padrão "sem gabarito" da Arena).
2. **A cada casa com questão:** o servidor sorteia 1 questão `approved` (mesma mecânica `md5(id || seed)` do pool) e devolve enunciado + alternativas **sem gabarito**. O cliente envia só `answers[]`; o **servidor** valida:
   - **Acertou** → avança para a casa seguinte.
   - **Errou** → recua 1 casa (ou para, conforme regra fixada — ver Q2; spec assume **recua 1**).
   - **Escada** → acertar dá **questão bônus** (uma extra na mesma casa; acertou a bônus, sobe a escada); errou a bônus, não sobe.
   - **Cobra** → **questão eliminatória**: errou, desce pela cobra; acertou, segue normal.
3. **`finish`** (ao chegar na casa final ou ao abandonar): servidor recalcula total de questões respondidas, acertos, maior sequência, `score` e **XP** — teto **60 XP/partida**, dentro do **teto global de jogos 100 XP/dia compartilhado com a Arena** (ver Q3; proposta: um único teto diário para todos os jogos, evita farm).
4. Idempotência por `runId` (segundo `finish` devolve o mesmo resultado, sem XP), expiração 30 min, `userId` da sessão, XP + `evaluateAchievements` na transação — **mesmo contrato de run da Arena**, tabela própria `trilha_runs` na migração `0008` (ver Q4 sobre generalizar `card_game_runs`).

### 2.3 Visual (requisito do usuário)

Trilha ilustrada com **SVG/CSS e tokens do projeto**, sem lib nova: tabuleiro serpenteante com casas numeradas, escadas e cobras desenhadas em SVG com identidade do projeto (glifos do catálogo como marcadores), peão do aluno animado uma casa por acerto, destaque de combo de acertos, estados completos em pt-BR (hub, escolha de matéria, jogando, resultado, erro, vazio), dark mode, 320px, acessível (foco, `aria-live`, contraste AA, `prefers-reduced-motion` desliga animação do peão).

---

## 3. Fora de escopo (Entrega A)

1. Implementação de Jogo da Memória e Bingo (têm spec própria depois).
2. Multiplayer em qualquer forma (Taboo, Monikers, Codenames, Pictionary, Stump the Genius, Two Truths) — catálogo futuro.
3. Placar global entre usuários, ranking, ligas; histórico além do resultado da partida.
4. Power-ups, loja, moeda.
5. Offline (Fase 3 já planejada segue separada).
6. Mudar qualquer regra da Arena existente (teto, seed, idempotência, copy normativo).
7. Mudar `floor(xp/250)+1` ou XP de attempt/simulado/PDF/upvote.
8. Novas dependências, novas env vars.

---

## 4. Regras de negócio (numeradas)

1. **Toda pontuação é do servidor.** O cliente envia só `answers[]`; acertos, movimento, `score` e XP são recalculados. O gabarito nunca sai antes da resposta validada.
2. **Escolha de matéria/disciplina:** em todos os jogos do hub, antes de iniciar: **aleatório** (default) ou disciplina específica (lista das disciplinas com questões `approved` disponíveis). O pool respeita a escolha; disciplina sem ≥5 questões mostra estado vazio com explicação.
3. **Trilha — movimento:** acerto avança 1; erro recua 1 (mínimo casa 1); escada exige acerto na questão bônus para subir; cobra desce na questão eliminatória errada.
4. **Run de uso único** com idempotência por `runId`; expiração 30 min em `open`.
5. **Tetos:** 60 XP/partida; **100 XP/dia compartilhado entre Arena e Trilha** (Q3). Ao consumir o teto, o jogo continua valendo `score`, com `xp_awarded = 0` e explicação em pt-BR.
6. **XP + avaliador na mesma transação**, lock por usuário, `userId` sempre da sessão — padrão já implementado na Arena, **reutilizado, não replicado**.
7. **Contrato único:** novas operações em `contracts.ts` + `apiFetch`; payload idêntico cliente/servidor.
8. **Limite de tamanho:** nenhum arquivo novo/modificado acima de 300 linhas sem justificativa documentada e aprovação do Arquiteto; `App.tsx`, `contracts.ts`, `postgres.ts` e `card-game-runs.ts` recebem só colagem mínima.
9. **Nada bloqueia o estudo:** jogos são opcionais; questões/simulados intocados.

---

## 5. Critérios de aceitação testáveis

### Bloco H — Hub "Jogos"

- **H1 — Menu e rota.** Dado usuário autenticado, quando o header renderiza, então existe "Jogos" no menu (sem "Arena de Cartas" como item de topo) e ao abrir a página o hub mostra Arena (ativa), Trilha (ativa) e Memória/Bingo como "em breve" desabilitados com explicação pt-BR.
- **H2 — Arena dentro do hub funciona igual.** Dado o hub com a Arena aberta, quando o usuário joga uma partida, então **todas** as regras e testes da Arena passam sem alteração (`npm test -- tests/server/card-game-routes.test.ts` verde) e nenhum arquivo da Arena é modificado nesta entrega (verificação por `git diff` vazio em `src/components/arena/**` e `src/server/gamification/card-game*`).
- **H3 — Deep link/redirecionamento.** Dado um atalho antigo para a Arena, ao acessar, a UI abre a página Jogos com a Arena ativa (sem 404, sem entrada órfã).
- **H4 — Estados do hub.** Hub em pt-BR com loading/erro/vazio; dark mode; 320px sem corte; cada card acessível por teclado com foco visível.

### Bloco S — Seletor de matéria (todos os jogos)

- **S1 — Aleatório é o default.** Dado o início de qualquer jogo, quando o usuário não escolhe matéria, então o pool abrange todas as disciplinas com `approved`.
- **S2 — Disciplina específica.** Dado o usuário escolhe uma disciplina com ≥5 questões `approved`, então todas as questões sorteadas são dessa disciplina.
- **S3 — Disciplina sem questões suficientes.** Dada disciplina com menos de 5 questões `approved`, então o jogo mostra estado vazio com explicação em pt-BR e o botão iniciar fica desabilitado (mesmo padrão da Arena, pool < 5 → 409).

### Bloco T — Trilha do Concurso (servidor)

- **T1 — Start sem gabarito.** Dado `POST /games/trilha/start` (sessão válida, matéria aleatória), então a resposta traz `runId`, `seed`, 25 casas com tipo (`normal`/`escada`/`cobra`) e a **questão da casa atual sem gabarito/comentário** — e nenhuma outra questão.
- **T2 — Acerto avança.** Dado o usuário responde corretamente a questão da casa N, então o servidor valida, avança para N+1 e devolve a questão da nova casa sem gabarito.
- **T3 — Erro recua.** Dado erro na casa N (com N > 1), então o servidor recua 1 casa; em N = 1, permanece. Nunca retrocede abaixo de 1.
- **T4 — Escada = bônus.** Dada casa `escada`, ao acertar a questão da casa, então o servidor oferece a questão bônus; acertada a bônus, a posição salta para o topo da escada (constante por casa); errada a bônus, não sobe. A questão bônus também sai **sem gabarito**.
- **T5 — Cobra = eliminatória.** Dada casa `cobra`, ao errar a questão, então o servidor move o peão para a casa de destino da cobra (constante por casa); ao acertar, segue normal.
- **T6 — Determinismo por seed.** Dado o mesmo `seed` e o mesmo pool, então a sequência de questões das casas é idêntica (mesma mecânica `md5(id || seed)` da Arena, reutilizada).
- **T7 — Finish autoritativo e idempotente.** Dado o `finish`, então acertos/maior sequência/`score`/XP são recalculados no servidor; segundo `finish` com o mesmo `runId` devolve o mesmo resultado **sem novo XP**; run `open` >30 min responde erro pt-BR e fica `expired`.
- **T8 — Tetos.** XP por partida ≤ **60**; soma diária de **Arena + Trilha** ≤ **100**, dia por `now()` do servidor, com lock por usuário e recálculo dentro da transação (mesma mecânica A1 da Arena). Teto consumido → `xp_awarded = 0` com `score` integral e mensagem pt-BR.
- **T9 — Transação única.** XP + `evaluateAchievements` (evento por jogo) na mesma transação; falha em qualquer passo não persiste nada (teste de rollback).
- **T10 — userId da sessão.** `start`/`answer`/`finish` com `userId` no corpo de outro usuário são ignorados; vale `req.user!.uid`; sem token → 401.
- **T11 — Migração 0008.** Cria só `trilha_runs` (campos do run + estado da trilha: posição, resultados por casa) + índice `(finished_at, user_id)`; nada em tabelas existentes; `db-schema-drift` verde.
- **T12 — Contrato e clean code.** Toda operação via `contracts.ts`/`apiFetch`; regra de movimento/estado em módulo puro `src/server/gamification/trilha.ts` **sem import de banco/rotas**; `routes/v1.ts` e `postgres.ts` recebem só colagem; nenhum arquivo do manifesto acima de 300 linhas (`wc -l` verificado no review); reuso confirmado no diff: pool/seed, run/idempotência/expiração, lock/teto, avaliador, tokens e componentes reimportados, **não copiados**.

### Bloco V — Visual da Trilha (requisito "jogo bonito")

- **V1 — Tabuleiro ilustrado próprio.** Trilha serpenteante 5×5 em SVG/CSS com casas numeradas, escadas e cobras com identidade do projeto (glifos/tokens), peão animado uma casa por acerto — uma transição por movimento, CSS puro, sem lib nova e sem imagem externa.
- **V2 — Feedback por resultado.** Acerto: peão avança + micro-feedback; erro: recuo com mensagem clara; bônus/eliminatória: cartão destacado indicando o papel da casa antes de responder.
- **V3 — Estados completos.** Hub → escolha de matéria → jogando (casa atual, questão, alternativas) → resultado (respondidas, acertos, maior sequência, score, XP, teto restante do dia) → erro (expiração, rede, teto esgotado) → vazio (pool insuficiente) — tudo pt-BR.
- **V4 — Acessibilidade e layout.** Foco navegável, `aria-live` no resultado de cada casa e no final, `role`/`aria-label` no tabuleiro e peão, contraste AA, `prefers-reduced-motion` desliga animação do peão, dark mode e 320px sem corte.
- **V5 — Nada muda no estudo.** Suíte completa verde com os testes existentes; nenhum fluxo de questões/simulados alterado. Comando: `npm run check && npm run typecheck && npm test && npm run build && npm run agent:check` → todos verdes.

### Bloco G — Entrega

- **G1 — Gates.** `npm run agent:check` verde; `git diff` contém só os arquivos do manifesto; manifesto + REVIEW conforme ADR-0014; commits locais em inglês (Conventional), sem push/merge/tag sem autorização.
- **G2 — Testes herméticos.** Novos testes em arquivos separados (`tests/server/trilha-*.test.ts`), sem rede e sem segredos reais; `card-game-routes.test.ts` não cresce.
- **G3 — Sem dependência/env nova.** `package.json`, lock e `.env.example` inalterados.

---

## 6. Próximas entregas (outline — spec própria de cada uma antes de implementar)

### Entrega B — Jogo da Memória (pares pergunta → resposta)

- Grade de 8 pares (16 cartas): uma carta com o enunciado, a parceira com a resposta correta (+ fonte: artigo/lei quando houver). Vira de dois em dois; par encontrado fica aberto.
- Servidor: distribui os 8 pares por seed (`md5`), registra tentativas e pares encontrados; **match validado no servidor** (id da questão + id da opção correta) — o cliente não sabe o par antes de virar.
- XP: teto menor por partida (proposto 30 XP, dentro do teto global de 100/dia); run com idempotência e expiração; estado de trapaça (viradas além do limite) tratado como erro pt-BR.
- Visual: cartas com verso comum e padrão por disciplina, virada CSS, contador de tentativas e pares.

### Entrega C — Bingo de Conceitos

- Cartela 3×3 ou 4×4 com conceitos/datas/artigos; o "locutor" é o app: lê **a definição/enunciado** (não a palavra) e o usuário marca a casa que corresponde.
- Servidor: gera a cartela por seed e o roteiro de "cantadas" pareando definição → conceito (par conhecido só do servidor); marca validada no servidor (casa marcada é a parceira da definição lida); "bingo" só se todas as marcas válidas.
- XP: pequeno por cartela concluída (proposto 20 XP, dentro do teto global); sem roleta de sorte audiovisual pesada — locutor textual/voz do sistema conforme acessibilidade.
- Cartela em SVG/CSS com identidade do projeto; estados completos.

### Catálogo futuro (fora desta rodada)

Taboo/Just One!, Monikers, Conecta 4, Risco/Batalha Naval, Caça-Palavras/Crossword, Stump the Genius, Two Truths and a Lie, Codenames, Pictionary — maioria multiplayer/grupo; reavaliar quando houver salas/multiplayer no produto.

---

## 7. Riscos e perguntas em aberto

### Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Hub virar "menu dentro do menu" e `App.tsx` crescer | monolito | `GamesHub` isolado; `App.tsx` só colagem; item antigo redireciona (H3) |
| Copiar o padrão de run da Arena para a Trilha | duplicação (violação clean code) | helpers de run/pool/lock/teto **reutilizados por import**; CC como critério T12 verificável no review |
| 25 questões expostas de uma vez | gabarito em risco, payload pesado | questão buscada casa a casa (T1), hidratação de 1 por vez |
| Farm de XP com 4 jogos | progressão inflada | teto global de 100 XP/dia compartilhado (Q3), 60 máx./partida |
| Cobras/escadas mal calibradas | partida longa ou sem graça | constantes nomeadas de escada/cobra/retorno, calibráveis; playtest informado no manifesto |
| Disciplina específica sem questões suficientes | jogo travado | estado vazio + validação pool < 5 (S3) |
| Tabela `trilha_runs` duplicando `card_game_runs` | manutenção dupla | Q4: avaliar generalização do run em 0008 vs. tabela própria |

### Perguntas em aberto (Arquiteto/CTO)

- **Q1 — Navegação do hub:** sub-rota (`/games?game=trilha`), hash ou estado interno? Decidir o padrão mais simples compatível com o router atual (spec assume query/hash, H3).
- **Q2 — Erro na Trilha: recua ou para?** Exemplos do usuário admitem os dois. Proposta: **recua 1** (mais dinâmico); confirmar.
- **Q3 — Teto diário:** **compartilhado entre todos os jogos (100 XP/dia no total)** ou por jogo? Proposta: compartilhado (anti-farm, mantém `floor(xp/250)+1` equilibrado). Decidir antes da Entrega B, pois a Migração/config pode precisar da decisão agora.
- **Q4 — Run generalizado:** a migração 0008 cria `trilha_runs` própria ou se generaliza `card_game_runs` em `game_runs` com `kind`? Proposta: **tabela própria `trilha_runs`** (menos risco à Arena já auditada), com helpers de run reutilizados; revisar na Entrega B se a duplicação de schema justifica unificação.
- **Q5 — A casa final:** exige questão para "chegar" ou chega direto? Proposta: última casa também tem questão (simetria); confirmar.
- **Q6 — Jogos multiplayer do exemplo do usuário (Taboo, Codenames, Pictionary…):** confirmar que ficam de fora desta rodada (exigem salas/grupos que o PWA não tem) e viram catálogo futuro.
- **Q7 — A paridade da rodada com o push pendente:** `origin/main` ainda está em `94418a5` e a Entrega A nasce sobre a `main` local com a Arena (push da rodada anterior ainda não autorizado). Confirmar a base declarada no manifesto e a ordem de publicação.

---

## 8. Definições

- **Hub "Jogos":** página do menu header (`ActiveSection: 'games'`) que contém a Arena e os novos jogos em abas/cards.
- **Trilha do Concurso:** Cobras e Escadas com questões — acerto avança, erro recua; escada = questão bônus; cobra = questão eliminatória.
- **Casa:** célula da trilha, com tipo `normal`/`escada`/`cobra`; cada casa tem exatamente uma questão sorteada por seed.
- **Teto global de jogos:** limite diário de XP de jogos (100), compartilhado entre Arena e Trilha (decisão em Q3).
- **Run:** partida de um jogo, com seed, idempotência por `runId` e expiração de 30 min.
- **Catálogo futuro:** jogos do exemplo do usuário que ficam fora desta rodada.
