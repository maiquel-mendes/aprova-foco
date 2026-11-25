# Contexto do Projeto — AprovaFoco (fonte de verdade)

Este arquivo é a referência comum a todos os agentes. **Leia-o antes de qualquer tarefa.** Ele consolida fatos observáveis do repositório; quando houver conflito entre este documento e o código, **o código prevalece** e este arquivo deve ser atualizado (com revisão, como qualquer outra alteração).

---

## 1. Identidade

| Item | Valor |
|---|---|
| Produto | AprovaFoco — plataforma de preparação para concursos (questões, simulados, diagnóstico adaptativo, comunidade, PWA offline) |
| Repositório | `https://github.com/maiquel-mendes/aprova-foco.git` |
| Branch padrão | `main`; toda alteração entra por branch e merge `--no-ff`; sem tags |
| Idioma da UI e da documentação | Português do Brasil (pt-BR) |
| Idioma dos commits | Inglês no assunto (`chore: remove firebase dual-driver`) |
| Nome no `package.json` | `react-example` (pendente de correção) |
| Versão no `package.json` | `0.0.0` (pendente de adoção de SemVer, proposta `0.1.0`) |
| Gerenciador de lockfile | npm + `package-lock.json` (ADR-0003; `bun.lock` removido) |

---

## 2. Stack e comandos

**Backend único (ADR-0001):** Express 4 + Drizzle ORM 0.45 + `pg` + PostgreSQL. API REST em `/api/v1/*`; autenticação própria por e-mail/senha (`localJwt.ts` + `LocalApiAuthAdapter`). Não existe Firebase, Firestore, `DATA_DRIVER` nem `VITE_DATA_DRIVER`.

**Runtime/build:** React 19, ReactDOM 19, Vite 8, `@vitejs/plugin-react` 6, TypeScript 7, Tailwind CSS 4 (`@tailwindcss/vite`), `vite-plugin-pwa` 2.

**Servidor:** Express 4, `tsx`, `ws`, `multer`, `dotenv`, Drizzle ORM 0.45 + drizzle-kit 0.31 + `pg`.

**Integrações:** `@google/genai` 3.6, `cheerio` 1.2, `lucide-react`, `motion`.

**Qualidade:** Biome 2.6.9 (`check`/`format`, lint com regras ruidosas desligadas até limpeza incremental) + `tsc --noEmit`; Vitest 5.1.2 com suíte inicial de `validateOfficialScrapeUrl`; CI em GitHub Actions (ADR-0002, ADR-0003).

| Comando | O que faz de fato |
|---|---|
| `npm run dev` | `tsx server.ts` — Express + Vite em middleware mode + WebSocket |
| `npm run build` | `vite build` |
| `npm run start` | `tsx server.ts` (produção serve `dist/`) |
| `npm run preview` | `vite preview` |
| `npm run clean` | remove `dist` e `server.js` |
| `npm run lint` | **`tsc --noEmit`** — é typecheck, não lint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run check` | `biome check .` (lint + format) |
| `npm test` | `vitest run` |
| `npx drizzle-kit push` | aplica o schema ao Postgres (não há diretório `drizzle/` versionado) |

---

## 3. Mapa de diretórios

```
src/
├── App.tsx                 # AppShell, sessão, navegação, ErrorBoundary
├── main.tsx / index.css / types.ts
├── assets/images/          # imagens copiadas para dist por plugin do Vite
├── components/             # componentes (*View, *Modal, *Button, *Dialog, *Screen, *Indicator)
├── hooks/                  # useOnlineStatus.ts, usePWAInstall.ts
├── lib/                    # api.ts, offlineDb.ts, seedQuestions.ts
├── middleware/auth.ts      # requireAuth, requireRole (sempre efetivos)
├── repositories/           # contracts.ts, BaseRepository.ts, index.ts (singletons)
│   ├── postgres/           # PostgresRepository + PostgresRepositoryAdapter (cliente HTTP)
│   └── api/                # HttpApiRepositories, LocalApiAuthAdapter
└── server/                 # auth/localJwt.ts, db/{client,schema,seed}.ts, gemini.ts, scraper.ts,
                            # repositories/{PostgresRepository,postgres}.ts, routes/v1.ts
server.ts                   # Express + /api/* + /ws
docs/PODMAN_LOCAL_DEV.md    # único guia operacional existente
docs/adr/                   # decisões arquiteturais (ADR-0001 a 0003)
docs/agents/                # especificações dos agentes
```

**Arquivos de maior acoplamento (cuidado em refactoring):** `src/server/repositories/postgres.ts`, `src/components/PdfAndScraperView.tsx`, `src/components/QuestionBankView.tsx`, `src/components/DashboardView.tsx`, `src/server/routes/v1.ts`.

---

## 4. Fronteira de dados — o contrato é sagrado

**Arquivos de verdade:** `src/repositories/contracts.ts`, `src/repositories/BaseRepository.ts`, `src/repositories/index.ts`, `src/types.ts`.

`contracts.ts` define `IAuthProvider`, sete repositórios (`IUserRepository`, `IQuestionRepository`, `IPdfImportRepository`, `IScraperRepository`, `IMockExamRepository`, `IDashboardRepository`, `ICommunityRepository`) e `IAppRepositories`. `BaseRepository<TEntity, TCreateInput, TUpdateInput, TFilter, TListResult>` padroniza `findById/findAll/create/update/delete`.

Modelos de domínio em `src/types.ts`: `QuestionItem`, `UserProfile`, `UserRole`, `StudyGoalProfile`, `AchievementBadge`, `PdfImportHistory`, `ScrapeJobHistory`, `MockExamRecord`, `RankingEntry`, `SubjectStat`, `AdaptiveDiagnosis`, `StudyScheduleItem`, `ForumPostItem`, `ChatMessageItem`.

### Camadas de uma feature

Uma mudança de contrato exige, no mínimo, alteração coerente em:

| Camada | Arquivo |
|---|---|
| Contrato | `src/repositories/contracts.ts` (+ `src/types.ts` se houver novo modelo) |
| Cliente | `src/repositories/postgres/PostgresRepository.ts` (`apiFetch('/api/v1/...')`) |
| Servidor | `src/server/routes/v1.ts`, `src/server/repositories/PostgresRepository.ts`, `src/server/repositories/postgres.ts` (`pg*`), `src/server/db/schema.ts` |
| Auth | `LocalApiAuthAdapter.ts`, `src/server/auth/localJwt.ts`, `src/middleware/auth.ts` |

Não existe mais implementação paralela: contrato, rota e adaptador Postgres são as únicas peças.

### Divergências já conhecidas (não são "bugs novos", são dívida conhecida)

1. `ICommunityRepository.createForumPost(user: UserProfile, ...)` e `saveChatMessage(user: UserProfile, ...)` no cliente, mas o adaptador do servidor recebe `userId`/`uid` e `authorName` separados (adaptador em `PostgresRepository.ts`, rotas em `routes/v1.ts`).
2. `MockExamSubmitPayload.questions[]` no cliente vs `questionIds[]` no servidor.
3. `WorkspaceSyncResult` e `syncWorkspace` são **hidratação da conta de estudo**, não integração com Google Workspace — não confundir com a feature removida (Calendar/Drive).

---

## 5. Autenticação

- `getAuthProvider()` e `getRepositories()` são singletons em `src/repositories/index.ts`; nunca instancie novos adaptadores dentro de componentes.
- **Único provedor:** `LocalApiAuthAdapter`; token mantido **apenas em memória** (nunca `localStorage`/`sessionStorage`).
- `localJwt.ts`: HMAC-SHA256 com prefixo `af_v1.`, expiração de 7 dias, scrypt com salt de 16 bytes e `timingSafeEqual`. `AUTH_SECRET` tem fallback efêmero se ausente (dívida registrada).
- `requireAuth` valida o token local, consulta o usuário no Postgres e preenche `req.user`. `requireRole(...)` em `src/middleware/auth.ts` vale para **todas** as rotas que o aplicam; não existe mais proteção dependente de driver.
- Login/registro por e-mail e senha; Google e Apple ficam para o Better Auth (Branch B, ADR-0001). Verificação de e-mail desligada no MVP por ausência de SMTP.

---

## 6. API HTTP, WebSocket e PWA

**`server.ts`:** `GET /api/health`, `app.use('/api/v1', createV1Router())`, `POST /api/pdfs/extract` (`requireAuth` + `requireRole('admin','editor')`, multer memory 15 MB, filtro MIME PDF), `GET /api/scraper/sources` e `POST /api/scraper/run` (`requireAuth` + `requireRole('admin')`), `POST /api/ai/adaptive-plan` e `POST /api/ai/explain-question` (`requireAuth`, **sem `requireRole`** — lacuna conhecida), WebSocket em `/ws`. CORS só é emitido quando `CORS_ORIGIN` está definido e diferente de `*`.

**`src/server/routes/v1.ts`:** auth (`/auth/register`, `/auth/login`), perfil (`/me`, `/me/preferences`, `/me/profiles`, `/workspace/sync`), admin (`/admin/users`), questões (CRUD + `/offline-pack` + `/attempt`), PDFs, scraper, simulados, analytics/schedules/backup, comunidade (`/forum`, `/chat/:room`). A antiga rota `/workspace/sync` continua existindo como hidratação de conta.

**WebSocket:** query params `room`, `token`, `name`, `level`; sala padrão `geral`; token inválido ⇒ cliente read-only; validação feita com `verifyLocalBearerToken`; eventos `room:switch`, `chat:send` (800 chars, nome 60), `chat:new`, `presence:update`. Cliente em `CommunityView.tsx`.

**PWA/offline:** `vite.config.ts` com `registerType: 'autoUpdate'`, Workbox, plugin `copy-unbundled-src-assets`; `src/lib/offlineDb.ts` IndexedDB v2 com stores `questions` e `pending_attempts`; sincronização ao voltar online em `App.tsx`.

---

## 7. Gemini e scraper

- `src/server/gemini.ts`: modelo `gemini-4-hydrogen`; `extractQuestionsFromPdf`, `generateAdaptiveDiagnosis`, `generateQuestionTutorReply` (máx. 180 palavras). `GEMINI_API_KEY` via env.
- `src/server/scraper.ts`: allowlist de hosts oficiais (Cebraspe, FGV, FCC, PCI, Cesgranrio, Vunesp e `www.gov.br` — `ALLOWED_SCRAPE_HOSTS`), bloqueio de localhost/IPs privados/`.local`/`.internal`, timeout de 8 s com `AbortController`, extração com Cheerio, 4 questões geradas via Gemini.
- `validateOfficialScrapeUrl` é a única função com testes unitários hoje (`tests/server/scraper.test.ts`).

---

## 8. Convenções de código

- **Imports:** código de servidor usa extensão `.ts` (`server.ts`); código de browser não usa extensão (`App.tsx`).
- **Componentes:** `export const NomeView: React.FC<NomeViewProps> = ({ ... }) => { ... }` com `interface NomeViewProps` acima. Arquivos PascalCase com sufixo semântico (`*View`, `*Modal`, `*Button`, `*Indicator`, `*Dialog`, `*Screen`). `ErrorBoundary` é a única classe.
- **Estilos:** Tailwind 4, dark mode (`@custom-variant dark` em `index.css`), fontes via CSS vars (`--font-display`, `--font-sans`, `--font-mono`), `prefers-reduced-motion`, ícones `lucide-react` com `w-4 h-4`, textos pt-BR.
- **Navegação:** `ActiveSection` em `App.tsx`; topbar com 3 zonas no desktop e bottom nav com altura ≤15% no mobile.
- **HTTP:** use `apiFetch<T>` de `src/lib/api.ts`; nunca monte `fetch` com Authorization na mão.
- **Validação:** use `clampStr` e limites numéricos em funções `pg*`; erros HTTP como `res.status(4xx/5xx).json({ error: mensagem })`; `console.error` com prefixo descritivo.
- **Gamificação:** XP +25 acerto / +10 erro; nível `floor(xp/250)+1`; streak e badges (`first_question`, `streak_3`) nas camadas de dados.

---

## 9. Estado atual de qualidade

| Item | Situação |
|---|---|
| Testes | Vitest 5.1.2; `tests/server/scraper.test.ts` com 7 casos de `validateOfficialScrapeUrl`. Ainda sem fixtures compartilhadas; sem testes de auth/sessão |
| Typecheck | `tsc --noEmit` (scripts `lint` e `typecheck`), mas `tsconfig.json` **sem `strict`** |
| Biome | `biome.json` substitui ESLint/Prettier; `src/**` passa a ser lintado. Regras `noExplicitAny`, `noNonNullAssertion`, `useImportType`, `noLabelWithoutControl` etc. estão desligadas até limpeza incremental |
| CI/CD | `.github/workflows/ci.yml`: `npm ci` → `biome check` → typecheck → `vitest run` → `vite build` → `git diff --check` |
| Git hooks | Apenas samples em `.git/hooks/`; sem Husky/lint-staged |
| Cobertura | `.gitignore` já ignora `coverage/`, mas não há ferramenta |
| Migrações | `drizzle.config.ts` aponta para `./drizzle`, diretório inexistente; fluxo atual é `drizzle-kit push` |
| Documentação | `docs/PODMAN_LOCAL_DEV.md`, `docs/agents/` (specs), `docs/adr/` (decisões), `metadata.json`, `.env.example` |
| `.env.example` | Não lista `AUTH_SECRET` nem as variáveis `POSTGRES_*` do compose |

---

## 10. Segurança — base existente e lacunas

**Base implementada:** `requireAuth`/`requireRole` no middleware Express; RBAC nas rotas que aplicam `requireRole`; scrypt + HMAC; queries parametrizadas via Drizzle; validação de e-mail em registro/login e de host no scraper; CORS restritivo quando configurado.

**Lacunas a tratar pelas specs (detalhes em `05-security.md`):**
1. `POST /api/ai/*` (`adaptive-plan` e `explain-question`) usa `requireAuth`, mas não `requireRole`.
2. Bootstrap admin por e-mail em `routes/v1.ts` + primeiro usuário vira admin no Postgres.
3. `AUTH_SECRET` com fallback silencioso; `.env.example` omite a variável; compose traz placeholders fracos.
4. WebSocket: token na query string, `room:switch` sem validação, `authorName`/`authorLevel` vindos do cliente (spoofing).
5. PDF: filtro por MIME/extensão sem verificação de magic bytes; até 15 MB em memória.
6. Scraper: `fetch` segue redirects e o allowlist valida apenas a URL original (SSRF); HTML/PDF interpolados em prompt Gemini (prompt injection).
7. `correctOption`/`commentary` enviados ao cliente em `GET /api/v1/questions` — decisão de produto, mas registrar.
8. `strict` desligado; Biome já cobre `src/**`, mas algumas regras seguem desligadas até limpeza incremental.

---

## 11. Histórico Git e fluxo de branch

- Convenção: Conventional Commits em inglês no assunto, corpo em pt-BR quando necessário.
- Toda alteração entra em `main` por **merge `--no-ff` de branch**; nunca commit direto na `main`.
- Gate de merge: CI verde **e** parecer `APROVADO` do revisor independente cobrindo 100% do diff `main..HEAD`. Um não substitui o outro.
- Nenhum push sem autorização explícita do operador. Histórico local pode estar à frente de `origin/main`.
- `.kilo/` segue fora do versionamento.

---

## 12. Checklist de invariantes (todo agente valida antes de entregar)

- [ ] Contratos em `contracts.ts` mantidos como única fronteira de dados?
- [ ] Contrato, rota `/api/v1/*`, adaptador Postgres e schema alinhados?
- [ ] Nenhuma variável de seleção de driver reintroduzida (`DATA_DRIVER`/`VITE_DATA_DRIVER`)?
- [ ] Token local nunca persistido em storage?
- [ ] Toda rota sensível com `requireAuth` + `requireRole` adequado?
- [ ] Validação de entrada e limites aplicados em novas funções `pg*`?
- [ ] UI em pt-BR, dark mode, responsiva, com estados de loading/erro/vazio?
- [ ] Testes cobrindo a mudança, sem rede e sem secrets?
- [ ] Manifesto emitido e revisão delegada (nunca auto-revisão)?
