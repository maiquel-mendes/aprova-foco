# Contexto do Projeto — AprovaFoco (fonte de verdade)

Este arquivo é a referência comum a todos os agentes. **Leia-o antes de qualquer tarefa.** Ele consolida fatos observáveis do repositório; quando houver conflito entre este documento e o código, **o código prevalece** e este arquivo deve ser atualizado (com revisão, como qualquer outra alteração).

---

## 1. Identidade

| Item | Valor |
|---|---|
| Produto | AprovaFoco — plataforma de preparação para concursos (questões, simulados, diagnóstico adaptativo, comunidade, PWA offline) |
| Repositório | `https://github.com/maiquel-mendes/aprova-foco.git` |
| Branch padrão | `main`; branches locais de trabalho: `docs/ai-agents-specs`, `docs/adr-stack-target`, `tooling/biome-ci`; sem tags |
| Idioma da UI e da documentação | Português do Brasil (pt-BR) |
| Idioma dos commits atuais | Inglês no assunto (`feat: add support for PostgreSQL database driver`) |
| Nome no `package.json` | `react-example` (pendente de correção) |
| Versão no `package.json` | `0.0.0` (pendente de adoção de SemVer) |
| Gerenciador de lockfile | npm + `package-lock.json` (ADR-0003; `bun.lock` removido) |

---

## 2. Stack e comandos

**Runtime/build:** React 19, ReactDOM 19, Vite 8, `@vitejs/plugin-react` 6, TypeScript 7, Tailwind CSS 4 (`@tailwindcss/vite`), `vite-plugin-pwa` 2.

**Servidor:** Express 4, `tsx`, `ws`, `multer`, `dotenv`, Drizzle ORM 0.45 + drizzle-kit 0.31 + `pg`.

**Integrações:** Firebase client 13.4 + firebase-admin 14.5, `@google/genai` 3.6, `cheerio` 1.2, `lucide-react`, `motion`.

**Qualidade:** Biome 2.6.9 (`check`/`format`, lint com regras ruidosas desligadas até limpeza incremental) + `tsc --noEmit`; Vitest 5.1.2 com suíte inicial de `validateOfficialScrapeUrl`; CI em GitHub Actions (ADR-0002, ADR-0003).

| Comando | O que faz de fato |
|---|---|
| `npm run dev` | `tsx server.ts` — Express + Vite em middleware mode + WebSocket |
| `npm run build` | `vite build` |
| `npm run start` | `tsx server.ts` (produção serve `dist/`) |
| `npm run preview` | `vite preview` |
| `npm run clean` | remove `dist` e `server.js` |
| `npm run lint` | **`tsc --noEmit`** — é typecheck, não lint |
| `npx drizzle-kit push` | aplica o schema ao Postgres (não há diretório `drizzle/` versionado) |

---

## 3. Mapa de diretórios

```
src/
├── App.tsx                 # AppShell, sessão, navegação, ErrorBoundary
├── main.tsx / index.css / types.ts
├── assets/images/          # imagens copiadas para dist por plugin do Vite
├── components/             # 12 componentes (*View, *Modal, *Button, *Dialog, *Screen, *Indicator)
├── hooks/                  # useOnlineStatus.ts, usePWAInstall.ts
├── lib/                    # api.ts, firebase*.ts, firestoreDb.ts (2061 linhas), offlineDb.ts,
│                           # seedQuestions.ts (554), workspace.ts
├── middleware/auth.ts      # requireAuth, requireRole
├── repositories/           # contracts.ts (330), BaseRepository.ts, index.ts
│   ├── firebase/           # FirebaseAuthAdapter, FirebaseRepository (502), FirestoreRepositories
│   ├── postgres/           # PostgresRepository (555) — cliente HTTP
│   └── api/                # HttpApiRepositories, LocalApiAuthAdapter
└── server/                 # auth/localJwt.ts, db/{client,schema,seed}.ts, gemini.ts, scraper.ts,
                            # repositories/{PostgresRepository,postgres}.ts, routes/v1.ts
server.ts                   # Express + /api/* + /ws (379 linhas)
docs/PODMAN_LOCAL_DEV.md    # único guia operacional existente
firestore.rules             # 631 linhas de RBAC e validação
firebase-blueprint.json     # 12 entidades e 12 paths Firestore
```

**Arquivos de maior acoplamento (cuidado em refactoring):** `src/lib/firestoreDb.ts`, `src/server/repositories/postgres.ts` (1776 linhas), `src/components/PdfAndScraperView.tsx`, `src/components/QuestionBankView.tsx`, `src/components/DashboardView.tsx`, `src/server/routes/v1.ts` (665 linhas).

---

## 4. Fronteira de dados — o contrato é sagrado

**Arquivos de verdade:** `src/repositories/contracts.ts`, `src/repositories/BaseRepository.ts`, `src/repositories/index.ts`, `src/types.ts`.

`contracts.ts` define `DataDriver = 'firebase' | 'postgres'`, `IAuthProvider`, sete repositórios (`IUserRepository`, `IQuestionRepository`, `IPdfImportRepository`, `IScraperRepository`, `IMockExamRepository`, `IDashboardRepository`, `ICommunityRepository`) e `IAppRepositories`. `BaseRepository<TEntity, TCreateInput, TUpdateInput, TFilter, TListResult>` padroniza `findById/findAll/create/update/delete`.

Modelos de domínio em `src/types.ts`: `QuestionItem`, `UserProfile`, `UserRole`, `StudyGoalProfile`, `AchievementBadge`, `PdfImportHistory`, `ScrapeJobHistory`, `MockExamRecord`, `RankingEntry`, `SubjectStat`, `AdaptiveDiagnosis`, `StudyScheduleItem`, `ForumPostItem`, `ChatMessageItem`.

### Matriz de implementação por feature

Uma mudança de contrato exige, no mínimo, alteração coerente em:

| Camada | Firebase | Postgres |
|---|---|---|
| Cliente | `src/repositories/firebase/FirebaseRepository.ts`, `FirestoreRepositories.ts`, `src/lib/firestoreDb.ts` | `src/repositories/postgres/PostgresRepository.ts` (`apiFetch('/api/v1/...')`) |
| Servidor | regras em `firestore.rules` (paths do `firebase-blueprint.json`) | `src/server/routes/v1.ts`, `src/server/repositories/PostgresRepository.ts`, `src/server/repositories/postgres.ts` (`pg*`), `src/server/db/schema.ts` |
| Auth | `src/lib/firebase.ts`, `FirebaseAuthAdapter.ts` | `LocalApiAuthAdapter.ts`, `src/server/auth/localJwt.ts`, `src/middleware/auth.ts` |

### Divergências já conhecidas (não são "bugs novos", são dívida conhecida)

1. `ICommunityRepository.createForumPost(user: UserProfile, ...)` e `saveChatMessage(user: UserProfile, ...)` no cliente, mas o adaptador do servidor recebe `userId`/`uid` e `authorName` separados (`pgCreateForumPost` em `src/server/repositories/postgres.ts:1514-1523` e `pgSaveChatMessage` em `:1644-1650`; adaptador em `PostgresRepository.ts:357-364`, rotas em `routes/v1.ts:591-657`).
2. `MockExamSubmitPayload.questions[]` no cliente (`contracts.ts:228-237`) vs `questionIds[]` no servidor (`PostgresRepository.ts:233-242`).
3. Cliente aceita `VITE_DATA_DRIVER="api"` como sinônimo de postgres (`repositories/index.ts:37-65`), mas o servidor só reconhece `DATA_DRIVER="postgres"` (`server/db/client.ts:8-10`). Divergência gera `503` em `routes/v1.ts:27-35`.

---

## 5. Seleção de driver e autenticação

- `getAuthProvider()` e `getRepositories()` são singletons em `src/repositories/index.ts`; nunca instancie novos adaptadores dentro de componentes.
- **Firebase:** scopes `calendar.events` e `drive.file` (`src/lib/firebase.ts:32-34`); token de workspace em memória.
- **Local/Postgres:** token mantido **apenas em memória** (`LocalApiAuthAdapter.ts:12-14` — nunca `localStorage`/`sessionStorage`).
- `localJwt.ts`: HMAC-SHA256 com prefixo `af_v1.`, expiração de 7 dias, scrypt com salt de 16 bytes e `timingSafeEqual`. `AUTH_SECRET` tem fallback efêmero se ausente (`localJwt.ts:4-8`).
- `requireRole(...)` em `src/middleware/auth.ts:86-94` **só aplica restrição no modo Postgres**; no modo Firebase a proteção de escrita está nas firestore rules, mas endpoints de IA/PDF/scraper do servidor não são filtrados por papel.

---

## 6. API HTTP, WebSocket e PWA

**`server.ts`:** `GET /api/health`, `app.use('/api/v1', createV1Router())`, `POST /api/pdfs/extract` (`requireAuth` + `requireRole('admin','editor')`, multer memory 15 MB, filtro MIME PDF), `GET /api/scraper/sources` e `POST /api/scraper/run` (`requireAuth` + `requireRole('admin')`, linhas 117-160), `POST /api/ai/adaptive-plan` e `POST /api/ai/explain-question` (`requireAuth`, sem `requireRole`), WebSocket em `/ws`. CORS só é emitido quando `CORS_ORIGIN` está definido e diferente de `*`.

**`src/server/routes/v1.ts`:** auth (`/auth/register`, `/auth/login`), perfil (`/me`, `/me/preferences`, `/me/profiles`, `/workspace/sync`), admin (`/admin/users`), questões (CRUD + `/offline-pack` + `/attempt`), PDFs, scraper, simulados, analytics/schedules/backup, comunidade (`/forum`, `/chat/:room`).

**WebSocket (`server.ts:230-352`):** query params `room`, `token`, `name`, `level`; sala padrão `geral`; token inválido ⇒ cliente read-only; eventos `room:switch`, `chat:send` (800 chars, nome 60), `chat:new`, `presence:update`. Cliente em `CommunityView.tsx:94-158,193-215`.

**PWA/offline:** `vite.config.ts` com `registerType: 'autoUpdate'`, Workbox, plugin `copy-unbundled-src-assets` (linhas 89-103); `src/lib/offlineDb.ts` IndexedDB v2 com stores `questions` e `pending_attempts`; sincronização ao voltar online em `App.tsx:111-156`.

---

## 7. Gemini e scraper

- `src/server/gemini.ts`: modelo `gemini-4-hydrogen`; `extractQuestionsFromPdf`, `generateAdaptiveDiagnosis`, `generateQuestionTutorReply` (máx. 180 palavras). `GEMINI_API_KEY` via env.
- `src/server/scraper.ts`: allowlist de hosts oficiais (Cebraspe, FGV, FCC, PCI, Cesgranrio, Vunesp e `www.gov.br` — `ALLOWED_SCRAPE_HOSTS` em `:66-79`), bloqueio de localhost/IPs privados/`.local`/`.internal`, timeout de 8 s com `AbortController`, extração com Cheerio, 4 questões geradas via Gemini.
- `src/lib/workspace.ts`: sync com Google Calendar e upload de backup no Drive usando o access token do Google.

---

## 8. Convenções de código

- **Imports:** código de servidor usa extensão `.ts` (`server.ts:7-20`); código de browser não usa extensão (`App.tsx:14-40`).
- **Componentes:** `export const NomeView: React.FC<NomeViewProps> = ({ ... }) => { ... }` com `interface NomeViewProps` acima. Arquivos PascalCase com sufixo semântico (`*View`, `*Modal`, `*Button`, `*Indicator`, `*Dialog`, `*Screen`). `ErrorBoundary` é a única classe.
- **Estilos:** Tailwind 4, dark mode (`@custom-variant dark` em `index.css`), fontes via CSS vars (`--font-display`, `--font-sans`, `--font-mono`), `prefers-reduced-motion`, ícones `lucide-react` com `w-4 h-4`, textos pt-BR.
- **Navegação:** `ActiveSection` em `App.tsx:42`; topbar com 3 zonas no desktop e bottom nav com altura ≤15% no mobile (comentários em `App.tsx:228,330`).
- **HTTP:** use `apiFetch<T>` de `src/lib/api.ts`; nunca monte `fetch` com Authorization na mão.
- **Validação:** use `clampStr` e limites numéricos em funções `pg*`; erros HTTP como `res.status(4xx/5xx).json({ error: mensagem })`; `console.error` com prefixo descritivo.
- **Gamificação:** XP +25 acerto / +10 erro; nível `floor(xp/250)+1`; streak e badges (`first_question`, `streak_3`) nas camadas de dados.

---

## 9. Estado atual de qualidade

| Item | Situação |
|---|---|
| Testes | Vitest 5.1.2; `tests/server/scraper.test.ts` com 7 casos de `validateOfficialScrapeUrl`. Ainda sem fixtures compartilhadas |
| Typecheck | `tsc --noEmit` (scripts `lint` e `typecheck`), mas `tsconfig.json` **sem `strict`** |
| Biome | `biome.json` substitui ESLint/Prettier; `src/**` passa a ser lintado. Regras `noExplicitAny`, `noNonNullAssertion`, `useImportType`, `noLabelWithoutControl` etc. estão desligadas até limpeza incremental |
| CI/CD | `.github/workflows/ci.yml`: `npm ci` → `biome check` → typecheck → `vitest run` → `vite build` → `git diff --check` |
| Git hooks | Apenas samples em `.git/hooks/`; sem Husky/lint-staged |
| Cobertura | `.gitignore` já ignora `coverage/`, mas não há ferramenta |
| Migrações | `drizzle.config.ts` aponta para `./drizzle`, diretório inexistente; fluxo atual é `drizzle-kit push` |
| Documentação | `docs/PODMAN_LOCAL_DEV.md`, `docs/agents/` (specs), `docs/adr/` (decisões), `firebase-blueprint.json`, `metadata.json`, `.env.example` |
| `.env.example` | Não lista `AUTH_SECRET` nem as variáveis `POSTGRES_*` do compose |

---

## 10. Segurança — base existente e lacunas

**Base implementada:** default deny nas firestore rules; validadores por entidade com `hasAll/hasOnly` e limites; RBAC por coleção (questions só admin/editor, pdfImports editor/admin com estado `processed` travado, scrapeJobs admin com `completed` travado, chatMessages com salas fixas e `update: if false`, forumPosts com incremento controlado); scrypt + HMAC; queries parametrizadas via Drizzle; validação de entry em registro/login e de host no scraper; CORS restritivo quando configurado.

**Lacunas a tratar pelas specs (detalhes em `05-security.md`):**
1. `requireRole` só efetivo no Postgres.
2. Bootstrap admin por e-mail fixo em três lugares (`firestore.rules:38`, `firestoreDb.ts:37`, `routes/v1.ts:69-73`) + primeiro usuário vira admin no Postgres.
3. `AUTH_SECRET` com fallback silencioso; `.env.example` omite a variável; compose traz placeholders fracos.
4. WebSocket: token na query string, `room:switch` sem validação, `authorName`/`authorLevel` vindos do cliente (spoofing).
5. PDF: filtro por MIME/extensão sem verificação de magic bytes; até 15 MB em memória.
6. Scraper: `fetch` segue redirects e o allowlist valida apenas a URL original (SSRF); HTML/PDF interpolados em prompt Gemini (prompt injection).
7. `correctOption`/`commentary` enviados ao cliente em `GET /api/v1/questions` — decisão de produto, mas registrar.
8. `strict` desligado; Biome já cobre `src/**`, mas algumas regras seguem desligadas até limpeza incremental.

---

## 11. Histórico Git

```
0520b41 feat: add support for PostgreSQL database driver
5dd4b16 feat: initialize project structure and base app
e04cba9 Initial commit
```

Autor dos três: Maiquel Anderson C. Mendes. Convenção observada: Conventional Commits em inglês com corpo descritivo. Sem tags; além de `main` existem branches locais de trabalho e as refs remotas `origin/main`/`origin/HEAD`; sem proteção configurada; CI recém-adicionada em `.github/workflows/ci.yml`. `.kilo/` segue fora do versionamento.

---

## 12. Checklist de invariantes (todo agente valida antes de entregar)

- [ ] Contratos em `contracts.ts` mantidos como única fronteira de dados?
- [ ] Feature implementada nos dois drivers, com paridade de payload?
- [ ] `DATA_DRIVER` e `VITE_DATA_DRIVER` coerentes?
- [ ] Token local nunca persistido em storage?
- [ ] Nenhuma autorização dependente apenas do driver Firebase?
- [ ] Validação de entrada e limites aplicados em novas funções `pg*`?
- [ ] UI em pt-BR, dark mode, responsiva, com estados de loading/erro/vazio?
- [ ] Testes cobrindo a mudança, sem rede e sem secrets?
- [ ] Manifesto emitido e revisão delegada (nunca auto-revisão)?
