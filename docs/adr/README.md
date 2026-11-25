# ADRs — AprovaFoco

Decisões de arquitetura e infraestrutura. Cada ADR é curto, imutável após aceito e registra contexto → decisão → alternativas → consequências. Correções viram um novo ADR que referencia o anterior; nunca reescrevem o antigo.

| # | Título | Status | Data |
|---|---|---|---|
| [0001](./0001-backend-unico-better-auth.md) | Backend único: Express + Drizzle + Postgres + Better Auth; fim do Firebase | Aceito | 2026-11-25 |
| [0002](./0002-biome-tooling.md) | Biome como linter e formatter único | Aceito | 2026-11-25 |
| [0003](./0003-lockfile-e-ci.md) | Lockfile determinístico com npm e CI gratuito | Aceito | 2026-11-25 |

## Convenção

- Nome: `NNNN-slug.md`, em pt-BR.
- Status: `Proposto` → `Aceito` → `Supersetado por NNNN` (nunca `Rejeitado` sem registrar o motivo).
- Uma decisão por ADR. As specs em `../agents/` descrevem o **estado atual** do repositório; os ADRs descrevem o **estado alvo**. Detalhes de implementação ficam nas specs e em PRs.
- Todo ADR entra no mesmo PR do código que o implementa, ou em PR documental anterior a ele — nunca depois da implementação.
