---
agente: developer
branch: docs/sync-context-and-adr-status
base: main
arquivos_alterados:
  - README.md
  - docs/adr/0014-artefatos-entrega-por-branch.md
  - docs/adr/0019-hub-de-jogos-e-trilha.md
  - docs/adr/0020-jogo-da-memoria.md
  - docs/adr/0022-resiliencia-coleta-oficial-ia.md
  - docs/adr/README.md
  - docs/agents/00-contexto-projeto.md
  - docs/refactor/decomposicao-arquivos-grandes.md
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npx vitest run tests/server/question-ingestion.test.ts
  - npm run agent:check
backend_afetado: nenhum
delegado_para_revisao: review
---

# Manifesto — docs/sync-context-and-adr-status

## Objetivo

Sincronizar a documentação com o código real depois da auditoria do projeto. A entrega
não altera código de produção, contrato, rota ou schema: corrige afirmações desatualizadas,
status de ADRs, índices e registra o plano de decomposição dos dois arquivos maiores.

## Mudanças

### `README.md`

- Intervalo de ADRs corrigido de `0001 a 0014` para `0001 a 0022`.
- Inclusão de `specs/`, `reports/` e `docs/refactor/` na lista de documentação e de
  `shared/` na árvore de estrutura.
- `plans/` documentado como diretório local ignorado pelo git.

### `docs/agents/00-contexto-projeto.md`

- Comandos `npm run dev` e `npm run start` agora refletem o script real
  (`bash scripts/dev-server.sh`, que executa `tsx server.ts`).
- Mapa de diretórios ampliado: `components/arena`, `components/games`, `shared/`,
  `server/gamification`, `server/pdf`, `server/routes` (incluindo `memory-routes` e
  `trilha-routes`) e `server/middleware`; `docs/refactor/`, `specs/`, `reports/` e
  `plans/` no mapa da raiz. `docs/PODMAN_LOCAL_DEV.md` deixou de ser descrito como
  "único guia operacional", pois `docs/runbooks/` também existe.
- Fronteira de dados corrigida: de "oito repositórios" para nove em `contracts.ts`
  (inclui `IGamificationRepository`) mais `ITrilhaRepository` e `IMemoryRepository` em
  `contracts/games.ts`. O texto deixa claro que `contracts.ts` **importa** os contratos de
  jogo para tipar `IAppRepositories` (não há reexport nominal) e inclui
  `contracts/games.ts` nos arquivos de verdade e na tabela de camadas.
- §6 ganhou o bloco **Jogos**, com a separação entre rotas de gamificação em `v1.ts` e
  routers próprios de Trilha e Memória.
- §7 e §9 atualizados: 54 suítes de teste (utilitários em `tests/helpers/`) e PGlite
  aplicando todas as migrações do journal (`0000`–`0009`), não apenas `0000`–`0002`.

### ADRs

- `0014`, `0019` e `0020`: status `Proposto` → `Aceito`, coerente com a implementação já
  presente. `0021` continua `Proposto` porque o endurecimento do Biome é incremental.
- `0014`: "Estado de implementação" atualizado — revisão independente aprovada e merge
  `--no-ff` já realizado (`6ad5259`).
- `0019`: "Estado de implementação" esclarece que as rotas antigas de gamificação
  permanecem em `v1.ts` e que Trilha/Memória usam routers próprios; o
  `gamification-routes.ts` citado na decisão 7 não foi criado.
- `0020`: "Estado de implementação" esclarece que `IMemoryRepository` é importado por
  `contracts.ts`, não reexportado.
- `0022`: a consequência agora registra a quarentena de até 1 minuto
  (`PROVIDER_UNHEALTHY_FOR_MS = 60 * 1000`), e o estado de implementação cita a branch
  `fix/question-list-general-fixes` que reduziu o valor e adicionou a sonda de recuperação.
- `docs/adr/README.md`: índice alinhado aos status reais (0014, 0017, 0019 e 0020 `Aceito`;
  0021 `Proposto`).

### `docs/refactor/decomposicao-arquivos-grandes.md` (novo)

- Plano em etapas para decompor `src/server/repositories/postgres.ts` (~2918 linhas) e
  `src/components/PdfAndScraperView.tsx` (~2402 linhas), seguindo o padrão já usado em
  `src/server/pdf/` e `src/server/gamification/`.
- Inventário corrigido após revisão: `postgres.ts` tem 48 funções `pg*` (usuários/perfis,
  questões, PDF, scraper, simulados, analytics, comunidade, finders e providers). Curadoria
  (`question-curation.ts`) e jogos/gamificação (`card-game-runs`, `trilha-runs`,
  `memory-runs`, `game-xp`, `game-pool-query`) já estão extraídos e ficam fora do recorte;
  `providers.ts` foi incluído. O recorte usa `finders.ts` (não `question-finders.ts`) e
  registra o destino dos exports não-`pg*` (`addXpAndCheckStreak` e
  `initStarterWorkspaceForUser`).
- Sem mudança de contrato, rota ou schema; cada etapa exige manifesto e parecer próprios.

## Verificações

- `npm run typecheck`: verde.
- `npm run check`: verde (apenas infos não bloqueantes já existentes).
- `npm test`: 52 de 54 suítes verdes; `tests/server/question-ingestion.test.ts` teve 2
  timeouts de 5 s sob carga paralela. Reexecutado isoladamente, passou 6/6. É flakiness
  pré-existente de timeout, não regressão desta entrega (que só altera documentação).
- `npm run agent:check`: executado após a gravação do `REVIEW.md` (resultado OK).

## Limitações declaradas

- O parecer `REVIEW.md` da entrega `fix-question-list-general-fixes` tem a tabela do
  corpo incompleta (lista 1 de 8 arquivos), embora o frontmatter cubra os 8. O artefato já
  foi mesclado e é imutável; fica registrado como exceção histórica.
- A flakiness de `question-ingestion.test.ts` sob carga não foi corrigida nesta entrega
  para manter o escopo documental.
