# ADRs — AprovaFoco

Decisões de arquitetura e infraestrutura. Cada ADR é curto e registra contexto → decisão → alternativas → consequências. A **decisão** é imutável após aceita; correções de conteúdo viram um novo ADR que referencia o anterior. A seção opcional **Estado de implementação** é o único trecho que pode ser atualizado conforme as branches entregam a decisão.

| # | Título | Status | Data |
|---|---|---|---|
| [0001](./0001-backend-unico-better-auth.md) | Backend único: Express + Drizzle + Postgres + Better Auth; fim do Firebase | Aceito | 2026-11-25 |
| [0002](./0002-biome-tooling.md) | Biome como linter e formatter único | Aceito | 2026-11-25 |
| [0003](./0003-lockfile-e-ci.md) | Lockfile determinístico com npm e CI gratuito | Aceito | 2026-11-25 |
| [0004](./0004-provedores-ia-e-fallback.md) | Provedores de IA configuráveis, prioridade gratuita e fallback | Supersetado por [0005](./0005-chaves-provedores-criptografadas.md) | 2026-11-26 |
| [0005](./0005-chaves-provedores-criptografadas.md) | Chaves de provedores criptografadas no banco e descoberta de modelos | Aceito | 2026-11-27 |
| [0006](./0006-local-base-urls-opt-in.md) | URLs locais de provedores por opt-in explícito | Supersetado por [0013](./0013-loopback-com-caminho-seguro.md) | 2026-11-27 |
| [0007](./0007-logs-dev-tempo-real.md) | Logs de front e backend em tempo real no desenvolvimento | Aceito | 2026-11-27 |
| [0008](./0008-escala-leitura-fts-cursor.md) | Escala de leitura: FTS nativo e paginação por cursor | Aceito | 2026-11-27 |
| [0009](./0009-curadoria-resposta-ia.md) | Curadoria editorial e autoridade da resposta | Supersetado por [0011](./0011-curadoria-propria-autoria.md) (item 3) | 2026-11-27 |
| [0010](./0010-estado-aluno-offline.md) | Estado do aluno e sincronização offline consistentes | Aceito | 2026-11-27 |
| [0011](./0011-curadoria-propria-autoria.md) | Curadoria da própria autoria | Aceito | 2026-11-27 |
| [0012](./0012-refazer-questao-como-treino.md) | Refazer questão como treino | Aceito | 2026-11-27 |
| [0013](./0013-loopback-com-caminho-seguro.md) | Loopback com caminho de API seguro | Aceito | 2026-11-28 |
| [0014](./0014-artefatos-entrega-por-branch.md) | Artefatos de entrega em `docs/deliveries/<branch>/` | Aceito | 2026-11-28 |
| [0015](./0015-gestao-provedores-ia.md) | Gestão de provedores de IA em área dedicada "Configurações > IA" | Aceito | 2026-11-28 |
| [0016](./0016-gamificacao-medalhas-e-arena-de-cards.md) | Gamificação: medalhas ilustradas, progresso e Arena de Cartas | Aceito | 2026-11-28 |
| [0017](./0017-arena-de-cards.md) | Arena de Cartas: pontuação no servidor e fronteiras de módulo | Aceito | 2026-11-29 |
| [0018](./0018-security-hardening.md) | Hardening de segurança P2: teto atômico, pool limitado e defesa perimetral | Aceito | 2026-11-29 |
| [0019](./0019-hub-de-jogos-e-trilha.md) | Hub de Jogos e Trilha do Concurso | Aceito | 2026-11-30 |
| [0020](./0020-jogo-da-memoria.md) | Jogo da Memória: pares pergunta → resposta | Aceito | 2026-11-30 |
| [0021](./0021-endurecimento-biome-em-estagios.md) | Endurecimento do Biome em estágios (tipagem forte, limpeza incremental) | Proposto | 2026-12-02 |
| [0022](./0022-resiliencia-coleta-oficial-ia.md) | Resiliência da coleta oficial com circuit breaker de provedores de IA | Aceito | 2026-12-02 |
| [0023](./0023-paralelismo-por-lanes.md) | Paralelismo por lanes: worktree, papel e isolamento de runtime | Aceito | 2026-12-13 |
| [0024](./0024-deploy-vercel-neon-chat-desabilitado.md) | Deploy MVP Vercel + Neon com chat desabilitado em produção | Aceito | 2026-12-14 |

## Convenção

- Nome: `NNNN-slug.md`, em pt-BR.
- Status: `Proposto` → `Aceito` → `Supersetado por NNNN` (nunca `Rejeitado` sem registrar o motivo).
- Uma decisão por ADR. As specs em `../agents/` descrevem o **estado atual** do repositório; os ADRs descrevem o **estado alvo**. Detalhes de implementação ficam nas specs e em PRs.
- Todo ADR entra no mesmo PR do código que o implementa, ou em PR documental anterior a ele — nunca depois da implementação.
