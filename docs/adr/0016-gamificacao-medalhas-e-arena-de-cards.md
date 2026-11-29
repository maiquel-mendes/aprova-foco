# 0016 — Gamificação: medalhas ilustradas, progresso e Arena de Cartas

> **Rascunho do Arquiteto.** Ainda fora de `docs/adr/` porque a árvore está em uso pela branch de curadoria (ADR-0014: artefatos viajam com a branch da entrega). Mover para `docs/adr/0016-gamificacao-medalhas-e-arena-de-cards.md` quando a branch de gamificação abrir.

- **Status:** Proposto
- **Data:** 2026-11-28
- **Relacionados:** [0001](./0001-backend-unico-better-auth.md), [0010](./0010-estado-aluno-offline.md), [0014](./0014-artefatos-entrega-por-branch.md), `../agents/00-contexto-projeto.md`, `../agents/01-arquiteto.md`, `../agents/05-security.md`, `../../plans/gamificacao-medalhas-e-jogo-de-cards.md`

---

## Contexto

A gamificação do AprovaFoco existe, mas é rasa. `UserProfile` já carrega `xp`, `level` e `streakDays`; o nível é `floor(xp / 250) + 1` em `addXpAndCheckStreak`. A tabela `achievements` guarda `(user_id, badge_key, title, description, unlocked_at)` com índice único `(user_id, badge_key)`, e `awardAchievementIfMissing` já garante idempotência via `onConflictDoNothing`. Porém apenas **quatro** medalhas são emitidas — `streak_3`, `first_question`, `pdf_creator`, `simulado_finisher` — e o `DashboardView` as exibe como **texto puro**, sem ícone, raridade, progresso ou estado bloqueado.

O produto pediu uma evolução que motive conquistas: medalhas como ilustrações criativas, e um jogo de cartas com pontuação. O plano técnico completo está em `plans/gamificacao-medalhas-e-jogo-de-cards.md`, aprovado com ajustes pelo CTO.

O problema arquitetural central é que hoje **título e descrição vivem no banco**. Isso torna renomear ou ilustrar uma medalha uma migração de dados em todas as linhas de usuário, e impede que a UI saiba desenhar uma medalha que o usuário ainda não conquistou (sem linha no banco, sem informação).

## Decisão

1. **Catálogo é código, banco guarda só o desbloqueio.**
   Dados e tipos puros em `src/shared/gamification/catalog.ts`; avaliador e regras em `src/server/gamification/`. `achievements` permanece como registro de *quem desbloqueou o quê e quando*. A **UI nunca lê** `title`/`description` gravados: o catálogo é a fonte. O snapshot permanece apenas como histórico e fallback das quatro chaves legadas.

2. **Migração `0006` é estritamente aditiva em `achievements`:** `progress integer not null default 0`, `pinned boolean not null default false`, `seen_at timestamptz null`. Sem backfill bloqueante. A tabela `card_game_runs` e seu índice `(finished_at, user_id)` pertencem à migração `0007`, da 2ª entrega, para não acoplar as duas fases.

3. **Ilustração por composição, não por arquivo.** Cada medalha é moldura (4, por raridade) × glifo temático (12) × fita de categoria (4), montadas por `<MedalBadge />` com SVG inline e `currentColor`. Sem biblioteca nova. Estado bloqueado é silhueta em escala de cinza com barra de progresso; `role="img"` e `aria-label` completos; respeita `prefers-reduced-motion`.

4. **Critérios declarativos avaliados no servidor**, na mesma transação do crédito de XP, idempotentes pelo índice único existente. `userId` vem **sempre da sessão**, nunca do corpo da requisição, tanto na concessão quanto na fixação.

5. **Fixação limitada a 3 medalhas**, garantida em transação com `pg_advisory_xact_lock` por usuário (padrão já usado no repositório) e checagem de contagem. A quarta tentativa responde **409** em pt-BR. Álbum completo fica no perfil; a comunidade exibe só as fixadas.

6. **Progresso é calculado sob demanda** no `GET /gamification/achievements` na fase 1. As colunas existem para evitar segunda migração, mas a gravação por evento só entra após medir o custo com volume real.

7. **Arena de Cartas (2ª entrega): pontuação autoritativa no servidor.** `start` sorteia cinco questões aprovadas e devolve as cartas **sem gabarito**; `finish` recebe apenas `answers[]` e o servidor recalcula acertos, combo, multiplicador e XP. O cliente nunca envia `score`. Run de uso único, expira em 30 minutos, semente registrada para auditoria. Teto de **100 XP/dia e 60 XP/partida**, com o dia determinado por `now()` do servidor — nunca por `startedAt` do cliente.

8. **Sem power-ups no MVP.** Inventário de power-ups exige economia própria e decisão específica; fica fora.

9. **Ranking global por XP fica fora de escopo.** Nesta fase existe apenas o placar semanal da Arena, calculado de `card_game_runs`, sem tabela nova.

10. **Catálogo inicial de 12 medalhas**, três por categoria (constância, precisão, domínio, comunidade), preservando as quatro chaves legadas sem alterar `badgeKey`. A estrutura nasce preparada para 24; a expansão acontece depois de observar uso real.

## Consequências

**Positivas.** Renomear ou ilustrar uma medalha deixa de ser migração de dados e passa a ser diff de código, testável e revisável. A UI consegue exibir medalhas bloqueadas com progresso, o que é justamente o que motiva a conquista. A economia de XP da Arena nasce protegida: pontuação só existe no servidor, com teto diário e run de uso único. Nenhum histórico é perdido — as quatro chaves legadas seguem válidas.

**Negativas.** O catálogo passa a ser um contrato de código: remover uma `badgeKey` órfã no banco exige cuidado (o fallback do snapshot existe justamente para isso). O progresso sob demanda custa uma consulta agregada por leitura de tela; se o volume crescer, será preciso persistir e medir de novo. E existe uma janela em que as colunas novas existem sem serem usadas para escrita — custo aceito para não fazer duas migrações.

**Neutras.** A Arena sai numa entrega separada, em branch própria. Isso atrasa o jogo, mas evita misturar uma economia de XP nova com a fundação visual, e permite revisar cada peça isoladamente.

## Alternativas consideradas

- **Tabela `achievement_definitions` no banco.** Rejeitada: transforma conteúdo em dado, exige seed e migração para cada ajuste de texto ou arte, e não resolve o caso da medalha ainda não conquistada melhor do que um catálogo em código.
- **Pontuação calculada no cliente e enviada ao servidor.** Rejeitada: trivialmente forjável, e `xp` é moeda do produto.
- **Job em background para avaliar conquistas.** Rejeitada nesta fase: adiciona latência de desbloqueio e infraestrutura de fila sem necessidade, já que a avaliação cabe na transação do evento.
- **Biblioteca de ícones 3D ou pacote de medalhas.** Rejeitada: peso no bundle, dependência nova e menos controle sobre raridade e dark mode do que a composição de camadas SVG.
