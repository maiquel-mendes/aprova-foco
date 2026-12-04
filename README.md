# AprovaFoco

Plataforma inteligente de estudos para concursos públicos: banco de questões comentadas, simulados cronometrados, diagnóstico adaptativo, curadoria editorial, importação de PDFs e raspagem de provas com apoio de IA, comunidade e PWA com funcionamento offline.

Versão atual: `0.2.1` (SemVer, fase `0.x`).

---

## Funcionalidades

- **Questões e treino** — banco com filtros, comentários, XP (+25 acerto / +10 erro), streak, badges e "refazer como treino" sem creditar XP de novo.
- **Simulados cronometrados** — montagem por disciplina, correção e histórico.
- **Diagnóstico adaptativo** — plano de estudo e explicação de questões gerados por IA.
- **Curadoria editorial** — fila de revisão, decisões auditadas, deduplicação, lock otimista por versão e papéis `admin`/`editor`.
- **Importação de PDF** — extração de questões por IA com prévia editável em lote, gabarito opcional em PDF ou texto.
- **Scraper de provas** — fontes oficiais em allowlist (Cebraspe, FGV, FCC, PCI, Cesgranrio, Vunesp, `www.gov.br`).
- **Provedores de IA configuráveis** — cadastro no painel admin, chaves cifradas no banco, prioridade de provedores gratuitos, fallback e descoberta de modelos.
- **Comunidade** — fórum e chat em tempo real por WebSocket, com identidade lida do servidor.
- **PWA offline** — cache do app, banco local de questões e fila de tentativas pendentes sincronizadas ao voltar online.
- **Painel administrativo** — usuários, provedores de IA, curadoria e observabilidade de logs em desenvolvimento.

---

## Stack

| Camada | Tecnologia |
|---|---|
| Front-end | React 19, TypeScript 7, Vite 8, Tailwind CSS 4, `vite-plugin-pwa`, `motion`, `lucide-react` |
| Back-end | Express 4, Drizzle ORM 0.45, `pg`, PostgreSQL 16, WebSocket (`ws`), `multer` |
| Autenticação | Better Auth (e-mail/senha e Google OAuth opcional), sessão em cookie HttpOnly |
| IA | `@google/genai` e roteador próprio de provedores (gratuitos primeiro, com fallback) |
| Documentos | `pdf-parse`, `cheerio` |
| Qualidade | Biome 2.6, `tsc --noEmit` (strict), Vitest 5, Husky, lint-staged, commitlint |
| CI | GitHub Actions |

Arquitetura: **backend único** (ADR-0001). Não há Firebase, Firestore nem seleção de driver. A API REST fica em `/api/v1/*`, a autenticação em `/api/auth/*` e o tempo real em `/ws`.

---

## Como rodar localmente

Pré-requisitos: Node.js 22+, npm e Podman (ou Docker) para o PostgreSQL.

```bash
# 1. Dependências
npm ci

# 2. Banco de dados
podman compose up -d db

# 3. Variáveis de ambiente
cp .env.example .env
# edite .env com DATABASE_URL, AUTH_SECRET e AI_PROVIDER_ENCRYPTION_SECRET
openssl rand -hex 32   # use para gerar cada secret

# 4. Migrações
npx drizzle-kit migrate

# 5. Servidor de desenvolvimento (http://localhost:3000)
npm run dev
```

`AUTH_SECRET` e `AI_PROVIDER_ENCRYPTION_SECRET` são obrigatórios (mínimo 32 caracteres) — o servidor não sobe sem o primeiro, e o painel de provedores não funciona sem o segundo. Trocar o secret de cifragem torna as chaves já salvas ilegíveis e exige recolá-las no painel.

Guia detalhado de ambiente local: [`docs/PODMAN_LOCAL_DEV.md`](docs/PODMAN_LOCAL_DEV.md). Para GitHub Codespaces, há configuração pronta em [`.devcontainer/`](.devcontainer/).

### Produção

```bash
npm run build
NODE_ENV=production npm run start
```

O servidor Express serve o conteúdo de `dist/` e a API no mesmo processo.

---

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | Sobe Express + Vite em modo middleware + WebSocket na porta 3000 |
| `npm run build` | Gera o build de produção em `dist/` |
| `npm run start` | Inicia o servidor (serve `dist/` em produção) |
| `npm run typecheck` | `tsc --noEmit` com `strict` |
| `npm run check` | Biome (lint, formato e imports) |
| `npm run format` | Aplica formatação do Biome |
| `npm test` | Vitest (suítes sem rede e sem segredos reais) |
| `npm run test:watch` | Vitest em modo watch |
| `npm run agent:check` | Gates de engenharia: invariantes, manifesto e parecer do revisor |
| `npx drizzle-kit migrate` | Aplica as migrações versionadas de `drizzle/` |

---

## Estrutura

```
src/
├── App.tsx, main.tsx, index.css, types.ts   # shell, sessão, navegação, modelos de domínio
├── components/                               # *View, *Modal, *Button, *Dialog, *Screen, *Indicator
├── hooks/                                    # status online, instalação do PWA
├── lib/                                      # apiFetch, IndexedDB offline, conteúdo inicial
├── middleware/auth.ts                        # requireAuth e requireRole
├── repositories/                             # contrato único, adaptador HTTP e Postgres
├── shared/                                   # regras compartilhadas cliente/servidor (jogos, gamificação)
└── server/                                   # Express, Drizzle, auth, IA, scraper, PDF, jogos e rotas v1
server.ts                                     # entrypoint: bootstrap, Vite/estático e listen
drizzle/                                      # migrações SQL + journal e snapshots
tests/                                        # Vitest (PGlite quando precisa de banco)
docs/                                         # ADRs, specs de agentes, entregas, API, refactor e runbooks
docs/deliveries/                              # manifesto e parecer de cada entrega, por branch
specs/                                        # especificações de features versionadas
reports/                                      # relatórios de revisão versionados
scripts/                                      # dev-server e gate agentic
```

Regra de ouro: toda feature de domínio passa por `src/repositories/contracts.ts`. A UI usa `getRepositories()`, `getAuthProvider()` e `apiFetch`; nunca acessa Drizzle, IndexedDB ou `fetch` com token próprio diretamente.

---

## Documentação

- [`docs/agents/00-contexto-projeto.md`](docs/agents/00-contexto-projeto.md) — fonte de verdade sobre stack, contratos, comandos e invariantes.
- [`docs/agents/README.md`](docs/agents/README.md) — princípios e fluxo de orquestração dos agentes.
- [`docs/adr/`](docs/adr/) — decisões arquiteturais (ADR-0001 a 0022).
- [`specs/`](specs/) — especificações de features versionadas (Arena, gamificação, provedores, hub e memória).
- [`reports/`](reports/) — relatórios de revisão versionados.
- [`docs/refactor/`](docs/refactor/) — planos de decomposição de arquivos grandes.
- `plans/` — planos locais de trabalho (ignorados pelo git, não versionados).
- [`docs/data-model.md`](docs/data-model.md), [`docs/api/questions.md`](docs/api/questions.md), [`docs/question-curation.md`](docs/question-curation.md), [`docs/search-and-indexing.md`](docs/search-and-indexing.md).
- [`docs/runbooks/question-scale.md`](docs/runbooks/question-scale.md) — operação em escala.
- [`AGENTS.md`](AGENTS.md) e [`CLAUDE.md`](CLAUDE.md) — instruções para agentes de IA.

---

## Fluxo de contribuição

- Toda alteração entra por branch e merge `--no-ff` na `main`; nunca commit direto na `main`.
- Antes do merge: CI verde **e** parecer `APROVADO` de um revisor independente (read-only) cobrindo 100% do diff.
- Cada entrega traz `docs/deliveries/<branch-com-hifens>/MANIFESTO.md` e `docs/deliveries/<branch-com-hifens>/REVIEW.md`; `npm run agent:check` valida os dois.
- Commits em inglês no assunto (Conventional Commits); UI e documentação em pt-BR.
- Push apenas com autorização explícita do operador.

Validação mínima antes de entregar:

```bash
npm run typecheck && npm run check && npm test && npm run agent:check
```

---

## Estado do projeto

Projeto em desenvolvimento ativo (`0.x`), com CI, testes automatizados e gates de engenharia. Dívidas conhecidas e lacunas estão registradas em [`docs/agents/00-contexto-projeto.md`](docs/agents/00-contexto-projeto.md) (seções 4 e 10).
