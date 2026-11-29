# Spec — Gamificação, 1ª entrega: Medalhas Ilustradas, Progresso e Fixação (Fase 0 + Fase 1)

- **Autor:** PM
- **Data:** 2026-11-29
- **Status:** Implementada
- **Fontes normativas:** `plans/gamificacao-medalhas-e-jogo-de-cards.md` (Aprovado com ajustes), `docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md` (decisões 1–3, 4, 5, 6, 10), parecer do CTO (teto 100/60, 12 medalhas, 3 fixadas, ranking fora).
- **Entrega:** `feat/gamificacao-medalhas-fase1`, empilhada sobre `feat/curadoria-dedup-scraping-otimizado`. Processo padrão: branch + manifesto + REVIEW + `npm run agent:check`.

---

## 1. Contexto

A gamificação do AprovaFoco existe, mas é rasa: há `xp`, `level = floor(xp/250)+1` e `streakDays` no perfil, e a tabela `achievements` com apenas **4 medalhas emitidas** (`streak_3`, `first_question`, `pdf_creator`, `simulado_finisher`), exibidas no dashboard como **texto puro**, sem ícone, raridade, progresso ou estado bloqueado. `title`/`description` vivem denormalizados no banco — renomear vira migração de dados e a UI não consegue desenhar medalhas ainda não conquistadas.

O usuário pediu: medalhas como **ilustrações criativas** (hoje são texto), e depois um **jogo de cards com pontuação**. O CTO aprovou o plano com ajustes e fixou o escopo mínimo da 1ª entrega em **Fase 0 + Fase 1**: fundação visual do catálogo de 12 medalhas + progresso, fixação e rotas. A Arena de Cartas é a 2ª entrega; offline e placar semanal a 3ª.

**Objetivo desta entrega:** o aluno vê, no dashboard, no perfil e na comunidade, um **álbum de medalhas ilustradas** com estados (bloqueada com progresso / desbloqueada com data), progresso calculado sob demanda e até 3 medalhas fixadas em seu perfil de comunidade — sem alterar a economia de XP existente e sem prejudicar nenhuma regra de segurança vigente.

---

## 2. Escopo

### 2.1 Fase 0 — Fundação visual

1. **Catálogo em código**: `src/shared/gamification/catalog.ts` com dados e tipos puros das **12 medalhas** (4 chaves legadas preservadas sem alteração de `badgeKey` + 8 novas, 3 por categoria), já estruturado para expansão a 24 sem quebra de contrato.
2. **Componentes SVG por composição**: `MedalBadge.tsx` e `MedalGrid.tsx` — moldura por raridade (bronze/prata/ouro/platina) × glifo central (12 temas) × fita/laurel por categoria (constância/precisão/domínio/comunidade), com `currentColor` e tokens CSS. Sem biblioteca nova.
3. **Estados da medalha**: bloqueada (silhueta em escala de cinza, `opacity-40`, barra `progresso/alvo`, tooltip com o critério) e desbloqueada (cor plena, brilho sutil em `group-hover`, data e raridade). Selo "novo" apoiado em `seen_at`.
4. **Contratos estendidos**: `AchievementBadge` ganha `progress`, `pinned`, `rarity`, `category`, `glyph` (todos opcionais, para compatibilidade); tipagem também em `src/types.ts` e `contracts.ts` (`AchievementDefinition`, `PinnedAchievementsUpdate`, `IGamificationRepository`).
5. **Uso no `DashboardView`**: substituir os cards de texto puro pela grade de medalhas.
6. **Testes do catálogo**: chaves únicas, glifo/moldura/fita válidos, 3 por categoria, 4 legadas presentes.

### 2.2 Fase 1 — Progresso e fixação

1. **Migração `0006_gamification_medals`** — **somente colunas aditivas** em `achievements`: `progress integer not null default 0`, `pinned boolean not null default false`, `seen_at timestamptz null`. Sem `card_game_runs` (vai para a `0007`, da Arena). Sem backfill bloqueante; colunas com default.
2. **Avaliador idempotente**: `src/server/gamification/evaluator.ts` com critérios declarativos; roda **na mesma transação** do crédito de XP nos pontos existentes (attempt, simulado, streak, PDF, upvote), com `onConflictDoNothing` por `(user_id, badge_key)`. `userId` **sempre da sessão**.
3. **Progresso sob demanda**: `GET /gamification/achievements` calcula o progresso de cada medalha na hora (uma consulta agregada por categoria). **Nada grava `progress` por evento** nesta fase; a coluna existe para evitar migração futura. `seen_at` marca "novo".
4. **Fixação**: `PUT /gamification/achievements/pinned` com limite de **3 fixadas** por usuário, garantido em transação com `pg_advisory_xact_lock` por usuário + checagem de contagem; a 4ª devolve **409 com mensagem em pt-BR**. `userId` da sessão, ignorando o corpo.
5. **UI**: `ProfileView` com **álbum completo** (todas as 12, bloqueadas e desbloqueadas) + filtros (categoria, raridade, estado); `CommunityView` exibindo só as **3 fixadas** do autor.
6. **Testes**: catálogo, avaliador, pin, rotas e migração (detalhados na seção 6).

---

## 3. Fora de escopo (1ª entrega)

1. **Arena de Cartas (Fase 2)**: rotas `card-game/start` / `finish`, `card_game_runs`, migração `0007`, combo/multiplicador. A economia já decidida fica registrada e **não entra aqui**: **100 XP/dia e 60 XP/partida**, XP real creditado só no `finish` validado pelo servidor, `score` separado para o placar, run de uso único expirando em 30 min, dia definido por `now()` do servidor (nunca por `startedAt` do cliente). Sem power-ups.
2. **Fase 3**: baralho offline (`arena_deck`, `arena_pending_runs`), crédito pós-sync, placar semanal da Arena.
3. **Ranking global por XP** — fora por decisão do CTO; nesta fase só existe o ranking de simulados já existente.
4. Power-ups, loja, moeda virtual, PvP, torneio, chat de partida.
5. **Alterar a fórmula de nível** (`floor(xp/250)+1`) ou qualquer regra de XP existente (attempt, simulado +100, PDF +60).
6. Gamificação da curadoria editorial com placar.
7. Persistir `progress` por evento (só depois de medir o custo com volume real).
8. Expansão do catálogo a 24 (Fase 1.5 futura) e medalhas sazonais/`card_game_score`.

---

## 4. Regras de negócio (numeradas)

1. **Catálogo é a única fonte de verdade.** Título, descrição, raridade, glifo, fita e critério vêm de `src/shared/gamification/catalog.ts`. **A UI nunca lê `title`/`description` gravados no banco**; o snapshot existente fica restrito a histórico e *fallback* das 4 chaves legadas, caso alguma linha antiga não exista mais no catálogo.
2. **Chaves legadas preservadas**: `streak_3`, `first_question`, `pdf_creator`, `simulado_finisher` mantêm `badgeKey` idêntico. Nenhum histórico é perdido; a migração é aditiva e não altera linhas existentes.
3. **Banco guarda só o desbloqueio.** `achievements` permanece registro de quem desbloqueou o quê e quando, com o índice único `(user_id, badge_key)` como garantia de idempotência.
4. **Concessão idempotente**: `evaluateAchievements(userId, event, executor)` roda na transação do crédito de XP; repetir a mesma ação não duplica medalha nem concede XP duplo.
5. **`userId` sempre da sessão**, nunca do corpo — na concessão e na fixação. Corpo contendo `userId` é ignorado.
6. **Progresso sob demanda**: calculado no `GET /gamification/achievements`, uma consulta agregada por categoria; `progress` gravado em banco fica proibido nesta fase.
7. **Limite de 3 fixadas**: garantido transacionalmente com `pg_advisory_xact_lock` por usuário; a 4ª fixação devolve **409** com mensagem pt-BR. Desafixar e fixar outra é permitido.
8. **Composição visual em camadas**: 4 molduras × 12 glifos × 4 fitas montadas por `MedalBadge`; SVG inline com `currentColor`/tokens; **nenhuma dependência nova**.
9. **Acessibilidade**: `role="img"`, `aria-label` com nome + estado + progresso; respeito a `prefers-reduced-motion`; dark mode e larguras a partir de 320px sem corte.
10. **Migração `0006` estritamente aditiva** em `achievements` (3 colunas com default), sem tocar em nenhuma outra tabela e sem criar índice novo além do necessário.
11. **Fronteira do contrato**: toda leitura/fixação passa por `src/repositories/contracts.ts` via `getRepositories()`/`apiFetch`; nenhum componente chama `fetch` próprio ou Drizzle.
12. **Nenhuma env nova, nenhuma dependência nova, nenhum endpoint sem `requireAuth`.**

---

## 5. Catálogo das 12 medalhas (Fase 0)

| badgeKey | Título (pt-BR) | Categoria | Raridade | Critério |
|---|---|---|---|---|
| `streak_3` *(legada)* | Constância Inabalável | constância | bronze | `streak` de 3 dias |
| `streak_7` | Semana de Ferro | constância | prata | `streak` de 7 dias |
| `streak_30` | Mês Imparável | constância | ouro | `streak` de 30 dias |
| `first_question` *(legada)* | Primeira Questão Resolvida | precisão | bronze | 1º attempt registrado |
| `accuracy_90` | Mira Fina | precisão | prata | `accuracy_window` ≥90% em ≥50 attempts |
| `perfect_block` | Gabarito Perfeito | precisão | ouro | bloco de 10 questões difíceis sem erro |
| `simulado_finisher` *(legada)* | Maratonista de Simulado | domínio | prata | simulado concluído com correção |
| `pdf_creator` *(legada)* | Curador de Provas PDF | domínio | prata | import de PDF com questões |
| `subject_master` | Mestre da Matéria | domínio | ouro | `subject_mastery` ≥85% em ≥100 attempts da matéria |
| `forum_help` | Mão Amiga | comunidade | bronze | 5 upvotes recebidos no fórum |
| `forum_author` | Voz da Comunidade | comunidade | prata | 25 upvotes recebidos no fórum |
| `community_pillar` | Pilar da Comunidade | comunidade | platina | 100 upvotes recebidos no fórum |

Regras da tabela: 3 medalhas por categoria exatas; raridades cobrindo bronze/prata/ouro/platina; os 12 glifos do plano (chama, alvo, coroa, escudo, livro, balança, martelo, lupa, lâmpada, moeda, estrela, troféu) mapeados 1:1 às chaves acima; estrutura do catálogo preparada para 24 (categoria/raridade/glifo abertos, sem hardcode de contagem).

---

## 6. Critérios de aceitação testáveis

Formato: **Dado / Quando / Então**. Para itens de servidor, cada critério indica comando/verificação esperada.

### Fase 0 — Catálogo e visual

- **CA1 — Catálogo íntegro.** Dado o catálogo em `src/shared/gamification/catalog.ts`, quando o teste `tests/shared/achievement-catalog.test.ts` roda, então verifica: 12 chaves únicas, 3 por categoria, 4 legadas presentes (`streak_3`, `first_question`, `pdf_creator`, `simulado_finisher`), glifo/moldura/fita válidos para cada medalha, e nenhum texto de UI fora do catálogo. Comando: `npm test -- tests/shared/achievement-catalog.test.ts` → passa.
- **CA2 — Medalha ilustrada por composição.** Dada uma medalha desbloqueada de raridade ouro da categoria domínio, quando `MedalBadge` renderiza, então o SVG é composto de moldura de ouro + glifo do tema + fita de domínio, com `currentColor`/tokens CSS, e não usa imagem externa nem biblioteca nova (`package.json` inalterado).
- **CA3 — Estado bloqueado com progresso.** Dado o usuário com streak de 3 e a medalha `streak_7` (alvo 7), quando o dashboard renderiza, então a medalha aparece em silhueta cinza com barra `3/7` e tooltip com o critério legível.
- **CA4 — Estado desbloqueado com data.** Dada uma medalha com linha em `achievements` (`unlocked_at` preenchido), quando renderizada, então aparece em cor plena com a data de desbloqueio e a raridade.
- **CA5 — Sem texto puro no dashboard.** Dado o `DashboardView` atualizado, quando o diff é inspecionado, então nenhum card de conquista exibe apenas `ach.title`/`ach.description` vindos do banco; os nomes vêm do catálogo. Verificação por grep no componente: nenhuma leitura de `title`/`description` gravados para exibição.
- **CA6 — Acessibilidade e layout.** Dada a grade de medalhas, então cada `MedalBadge` tem `role="img"` e `aria-label` com nome + estado + progresso (ex.: "Semana de Ferro, bloqueada, 3 de 7 dias"); em 320px de largura e em dark mode nada é cortado; nenhuma animação contínua (respeita `prefers-reduced-motion`).
- **CA7 — Chaves legadas seguem concedendo.** Dado o fluxo atual de attempt, quando o usuário faz o 1º attempt, então `first_question` é concedida e exibida com a nova ilustração, sem mudança de `badgeKey`.

### Fase 1 — Migração, avaliador, progresso, fixação

- **CA8 — Migração aditiva e sem perda.** Dado o banco com linhas existentes em `achievements`, quando `drizzle/0006_gamification_medals` aplica, então apenas `progress`, `pinned`, `seen_at` são adicionadas (com default), todas as linhas e `unlocked_at` são preservados, e nenhuma outra tabela muda. Comando: `npm test -- tests/server/gamification-migration.test.ts` → passa.
- **CA9 — Avaliador idempotente.** Dado o usuário que dispara o mesmo evento duas vezes (ex.: dois attempts seguidos na 1ª questão), quando o avaliador roda na transação do XP, então a medalha existe uma única vez e o XP não é concedido em dobro. Comando: `npm test -- tests/server/gamification-evaluator.test.ts` → passa (inclui streak 3/7/30, janela de precisão, simulado).
- **CA10 — Progresso sob demanda, sem escrita por evento.** Dado `GET /api/v1/gamification/achievements` autenticado, quando chamado, então a resposta traz as 12 medalhas do catálogo com estado, data de desbloqueio, `pinned` e progresso calculado na hora; e nenhuma execução de attempt/simulado/PDF/upvote grava `progress` na tabela (verificável por teste que compara a coluna antes/depois do evento).
- **CA11 — Fixação até 3.** Dado usuário com 3 medalhas desbloqueadas, quando faz `PUT /gamification/achievements/pinned` com as 3, então responde 200 e `GET` reflete `pinned: true` nas 3.
- **CA12 — Quarta fixação → 409 pt-BR.** Dado usuário com 3 fixadas, quando tenta fixar uma 4ª, então a resposta é **409** com `{ "error": "…mensagem em pt-BR…" }` e nenhuma 4ª linha fica `pinned: true`. Comando: `npm test -- tests/server/gamification-pin.test.ts` → passa (inclui caso concorrente sob `pg_advisory_xact_lock`).
- **CA13 — userId da sessão.** Dado um PUT de pin cujo corpo contém `userId` de outro usuário, quando processado, então o corpo é ignorado e a fixação vale para o usuário da sessão. Comando: `npm test -- tests/server/gamification-routes.test.ts` → passa.
- **CA14 — Rotas autenticadas e no contrato.** Dadas as rotas novas `GET /gamification/achievements` e `PUT /gamification/achievements/pinned`, então ambas exigem `requireAuth`; sem token, `GET` responde 401; o cliente consome só `IGamificationRepository` via `getRepositories()`/`apiFetch`, com payload idêntico entre adaptador e rota.
- **CA15 — Álbum completo no perfil com filtros.** Dado o `ProfileView` atualizado, quando o usuário abre o perfil, então vê as 12 medalhas (bloqueadas e desbloqueadas) com filtros funcionais por categoria, raridade e estado (verificação: filtrar por "constância" mostra exatamente 3; por "bloqueadas" mostra só não desbloqueadas).
- **CA16 — Comunidade com 3 fixadas.** Dado um autor com 2 medalhas fixadas, quando seu post/perfil aparece na `CommunityView`, então exibe exatamente essas 2 (nunca mais que 3) e nunca medalhas não fixadas.
- **CA17 — Selo "novo".** Dada uma medalha recém-desbloqueada com `seen_at` nulo, então a UI marca "novo"; após a visualização, `seen_at` é preenchido e o selo não reaparece.
- **CA18 — Fórmula de nível intacta.** Dado qualquer fluxo desta entrega, quando `npm test` roda a suíte inteira, então os testes existentes de XP/nível passam sem alteração (`floor(xp/250)+1`) e nenhum ponto de crédito de XP muda de valor.
- **CA19 — Gate do repositório.** Comando: `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `npm run agent:check` → todos verdes; `git diff` contém só os arquivos do manifesto; manifesto + REVIEW conforme ADR-0014.
- **CA20 — Sem regressão de segurança.** Nenhum endpoint novo sem `requireAuth`; nenhum segredo em log/resposta; nenhuma dependência ou env nova; SQL parametrizado via Drizzle (checagem na revisão do diff).

---

## 7. Riscos e perguntas em aberto

### Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| `postgres.ts` já é grande; avaliador empilhado lá aumenta acoplamento | manutenção | módulo separado `src/server/gamification/` conforme plano/ADR |
| Custo da consulta agregada de progresso com volume real | latência do GET | progresso sob demanda medido antes de persistir; persistência por evento só com justificativa medida |
| Medalha legada sem linha correspondente no catálogo | medalha "órfã" sem ilustração | fallback do snapshot apenas para as 4 chaves legadas |
| SVG inline inflando o bundle | performance | 12 glifos + 4 molduras + 4 fitas reutilizados, `currentColor`, sem lib nova |
| Concorrência de pin (dois PUT simultâneos) | >3 fixadas | `pg_advisory_xact_lock` por usuário + contagem na transação + teste de concorrência |
| Migração em produção | indisponibilidade | colunas aditivas com default, sem backfill bloqueante |
| Gamificação virar ruído no estudo | produto | nada nesta entrega bloqueia questões/simulados; medalhas são passivas |

### Perguntas em aberto (para o Arquiteto/CTO decidirem, não bloqueiam o início da Fase 0)

- **P1 — Upvote no fórum:** a concessão de `forum_help`/`forum_author`/`community_pillar` precisa de um ponto de XP/gatilho no upvote. Confirmar que o evento de upvote existe e é o local correto para chamar o avaliador; se não existir, decidir gatilho alternativo antes da Fase 1.
- **P2 — Retenção de `seen_at`:** quem preenche `seen_at` (GET de achievements marca como visto, ou ação explícita do usuário)? Spec assume marcação automática na visualização; confirmar.
- **P3 — Critério de `perfect_block`:** "bloco de 10 difíceis" — confirmar a definição de bloco na prática (sequência dentro de um simulado? série de attempts consecutivos?) e o campo de dificuldade disponível.
- **P4 — Fixação quando há menos de 3 desbloqueadas:** permitir fixar 1–3 livremente (spec assume sim) e se medalhas bloqueadas podem ser pré-fixadas (spec assume não).
- **P5 — Ordem de exibição:** catálogo define ordem padrão (por categoria e raridade) ou o usuário pode reordenar o álbum? Spec assume ordem do catálogo na 1ª entrega.

---

## 8. Definições

- **Raridade:** bronze, prata, ouro, platina — define a moldura da medalha.
- **Fita/laurel:** camada SVG que indica a categoria (constância, precisão, domínio, comunidade).
- **Glifo:** símbolo central temático da medalha (12 no total).
- **Fixada (pinned):** medalha destacada pelo usuário no perfil de comunidade; máx. 3.
- **Progresso sob demanda:** valor calculado no GET, não gravado por evento.
- **Snapshot:** par `title`/`description` denormalizado existente em `achievements`; mantido só como histórico/fallback das 4 chaves legadas.
