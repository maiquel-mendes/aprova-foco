---
revisor: qa
autor: developer
resultado: APROVADO
branch: docs/readme-raiz
base: 78f0bf0
veredito_por_arquivo:
  - README.md: APROVADO
  - MANIFESTO_docs-readme-raiz.md: APROVADO
---

# Parecer do revisor — docs/readme-raiz

- Manifesto recebido: `MANIFESTO_docs-readme-raiz.md`, autor `developer`, branch `docs/readme-raiz`, base `78f0bf0`.
- Inventário git (`git diff 78f0bf0..HEAD --name-only`): 2 arquivos — `README.md`, `MANIFESTO_docs-readme-raiz.md`. Árvore de trabalho limpa, sem arquivos untracked relevantes.
- Manifesto declara: 1 arquivo em `arquivos_alterados` (apenas `README.md`). Divergência manifesto ↔ git: o manifesto não lista o próprio `MANIFESTO_docs-readme-raiz.md`.
- Revisor impedido? não — não participei da autoria da branch nem de qualquer arquivo revisado.

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `README.md` | APROVADO | — |
| `MANIFESTO_docs-readme-raiz.md` | APROVADO | `P2 — MANIFESTO_docs-readme-raiz.md:6-8` |

## Conferência do README contra as fontes de verdade

Toda afirmação do `README.md` foi comparada com `package.json`, `metadata.json`, `docs/agents/00-contexto-projeto.md`, `compose.yaml`, `.devcontainer/`, `.env.example`, `server.ts`, `scripts/dev-server.sh`, `vite.config.ts` e `tsconfig.json`:

- Produto `AprovaFoco`, v0.2.1, SemVer 0.x: confere com `package.json` (`version: 0.2.1`) e contexto seção 1.
- Stack (React 19, TypeScript 7, Vite 8, Tailwind CSS 4, Express 4, Drizzle ORM 0.45, `pg`, PostgreSQL 16, `ws`, `multer`, Better Auth, `@google/genai`, `pdf-parse`, `cheerio`, Biome 2.6, `tsc --noEmit` strict, Vitest 5, Husky, lint-staged, commitlint, GitHub Actions): confere com `package.json` e contexto seção 2.
- Backend único (ADR-0001), sem Firebase/Firestore/seleção de driver, API REST em `/api/v1/*`, auth em `/api/auth/*`, tempo real em `/ws`: confere com contexto seção 2 e `docs/adr/0001-backend-unico-better-auth.md`.
- Comandos locais: `npm ci`, `podman compose up -d db` (serviço `db` em `compose.yaml`), `cp .env.example .env`, `npx drizzle-kit migrate` (`drizzle-kit` dependência + `drizzle.config.ts`), `npm run dev` na porta 3000 (`scripts/dev-server.sh` + `server.ts` ouvem `PORT` padrão 3000), build em `dist/` (`vite build`, outDir padrão), `NODE_ENV=production npm run start` (`server.ts` serve `express.static(dist)` quando `NODE_ENV=production`): todos confere com os arquivos de origem.
- `AUTH_SECRET` e `AI_PROVIDER_ENCRYPTION_SECRET` obrigatórios (≥ 32 caracteres), geração com `openssl rand -hex 32`: confere com `.env.example` (linhas 11-13 e 66-67) e contexto seções 5 e 7.
- Tabela de scripts: confere um a um com `package.json` (`dev`, `build`, `start`, `typecheck`, `check`, `format`, `test`, `test:watch`, `agent:check`, `npx drizzle-kit migrate`).
- Mapa de `src/` e links internos: todos os 12 caminhos citados existem (`test -e`): `docs/PODMAN_LOCAL_DEV.md`, `.devcontainer/`, `docs/agents/00-contexto-projeto.md`, `docs/agents/README.md`, `docs/adr/`, `docs/data-model.md`, `docs/api/questions.md`, `docs/question-curation.md`, `docs/search-and-indexing.md`, `docs/runbooks/question-scale.md`, `AGENTS.md`, `CLAUDE.md`.
- ADR-0001 a 0013: 13 ADRs presentes em `docs/adr/`.
- Regras de contribuição (branch, merge `--no-ff` na `main`, CI verde + parecer `APROVADO` de revisor independente cobrindo 100% do diff, `MANIFESTO_<branch>.md` + `REVIEW_<branch>.md`, push só com autorização explícita): confere com `AGENTS.md` e contexto seções 11 e 12.
- Nenhuma contradição encontrada entre `README.md` e o código/configuração do repositório.

## Achados

- `P2 — MANIFESTO_docs-readme-raiz.md:6-8 — frontmatter declara arquivos_alterados: [README.md], mas git diff 78f0bf0..HEAD contém 2 arquivos (README.md e o próprio MANIFESTO_docs-readme-raiz.md). Divergência de inventário entre manifesto e git; não é defeito de segurança nem funcional. Corrigir o frontmatter listando ambos os arquivos antes de considerar a entrega completa.`

## Verificações do manifesto reexecutadas pelo revisor

- `git diff --check 78f0bf0..HEAD`: sem problemas de whitespace (exit 0).
- `npm run typecheck` (`tsc --noEmit`): passou (exit 0).
- `npm run check` (Biome): passou (exit 0, apenas infos pré-existentes, sem erros).
- `npm test` (Vitest): 25 arquivos, 186 testes passando (exit 0).
- Links internos do README: todos existem.

## Resumo

- P0: 0 | P1: 0 | P2: 1
- Resultado: APROVADO
- Próximo passo: autor corrige o frontmatter do manifesto (`arquivos_alterados` com ambos os arquivos) e reemite o parecer; o achado P2 não bloqueia o merge.
